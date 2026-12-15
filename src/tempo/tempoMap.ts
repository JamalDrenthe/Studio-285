export const BPM_MIN=10, BPM_MAX=522, PPQN=960, TICKS_PER_STEP=PPQN/4;
const RATE=60/PPQN;
export type TempoSegment={startTick:number;bpm:number;curve?:'step'|'linear'};
export type TimeSignature={numerator:number;denominator:number};
export type TempoPoint={tick:number;value:number};
export type TempoAutomation={minBpm:number;maxBpm:number;points:TempoPoint[]};
export const DEFAULT_TIME_SIGNATURE:Readonly<TimeSignature>=Object.freeze({numerator:4,denominator:4});
const integer=(x:unknown,lo:number,hi:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=lo&&x<=hi;
export function clampBpm(input:unknown):number|undefined {
 const n=typeof input==='number'?input:typeof input==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(input.trim())?Number(input):NaN;
 return Number.isFinite(n)?Math.min(BPM_MAX,Math.max(BPM_MIN,n)):undefined;
}
const isObject=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validBpm=(v:unknown):v is number=>typeof v==='number'&&v===clampBpm(v);
const validTick=(v:unknown):v is number=>integer(v,0,Number.MAX_SAFE_INTEGER);
export function validateTimeSignature(input:unknown):TimeSignature|undefined{
 if(!isObject(input)||!integer(input.numerator,1,32)||typeof input.denominator!=='number'||![1,2,4,8,16,32].includes(input.denominator))return;
 return {numerator:input.numerator,denominator:input.denominator};
}
export function validateTempoAutomation(input:unknown):TempoAutomation|undefined{
 if(!isObject(input)||!validBpm(input.minBpm)||!validBpm(input.maxBpm)||input.maxBpm<input.minBpm||!Array.isArray(input.points)||input.points.length>4096)return;
 const points:TempoPoint[]=[];let prior=-1;
 for(const p of input.points){
  if(!isObject(p)||!validTick(p.tick)||p.tick<=prior||typeof p.value!=='number'||!Number.isFinite(p.value)||p.value<0||p.value>1)return;
  prior=p.tick;points.push({tick:p.tick,value:p.value});
 }
 return {minBpm:input.minBpm,maxBpm:input.maxBpm,points};
}
export function validateTempoSegments(input:unknown):TempoSegment[]|undefined{
 if(!Array.isArray(input)||input.length>4096)return;
 const result:TempoSegment[]=[];let prior=-1;
 for(const s of input){
  if(!isObject(s)||!validTick(s.startTick)||s.startTick<=prior||!validBpm(s.bpm)||(s.curve!==undefined&&s.curve!=='step'&&s.curve!=='linear'))return;
  prior=s.startTick;result.push({startTick:s.startTick,bpm:s.bpm,curve:s.curve});
 }
 return result;
}
type Indexed=Readonly<TempoSegment>&{seconds:number;slope:number};
const elapsed=(s:Indexed,delta:number)=>s.slope===0?RATE*delta/s.bpm:RATE/s.slope*Math.log1p(s.slope*delta/s.bpm);
function previous<T>(list:readonly T[],value:number,read:(row:T)=>number):number{
 let lo=0,hi=list.length;
 while(lo+1<hi){const m=(lo+hi)>>>1;if(read(list[m])<=value)lo=m;else hi=m;}
 return lo;
}
function position(value:number):number{
 if(!Number.isFinite(value)||value<0)throw new RangeError('Timeline positions must be finite and nonnegative.');
 return value;
}
export class TempoMap {
 readonly baseBpm:number;
 readonly segments:ReadonlyArray<Readonly<TempoSegment>>;
 private readonly table:readonly Indexed[];
 constructor(baseBpm:number,segments:ReadonlyArray<Readonly<TempoSegment>>=[]){
  const valid=validateTempoSegments(segments);
  if(!validBpm(baseBpm)||!valid)throw new RangeError('Invalid tempo map.');
  this.baseBpm=baseBpm;
  this.segments=Object.freeze(valid.map(s=>Object.freeze(s)));
  const effective=valid[0]?.startTick===0?valid:[{startTick:0,bpm:baseBpm},...valid];
  let seconds=0;
  this.table=Object.freeze(effective.map((s,i)=>{
   const next=effective[i+1];
   const slope=next&&s.curve==='linear'?(next.bpm-s.bpm)/(next.startTick-s.startTick):0;
   const row=Object.freeze({...s,seconds,slope});
   if(next)seconds+=elapsed(row,next.startTick-s.startTick);
   return row;
  }));
  Object.freeze(this);
 }
 static fromAutomation(baseBpm:number,automation?:TempoAutomation|null){
  if(!automation)return new TempoMap(baseBpm);
  const a=validateTempoAutomation(automation);
  if(!a)throw new RangeError('Invalid tempo automation.');
  return new TempoMap(baseBpm,a.points.map(p=>({startTick:p.tick,bpm:a.minBpm+p.value*(a.maxBpm-a.minBpm),curve:'linear'})));
 }
 private at(tick:number){return this.table[previous(this.table,position(tick),s=>s.startTick)];}
 bpmAtTick(tick:number){const s=this.at(tick);return s.bpm+s.slope*(tick-s.startTick);}
 ticksToSeconds(tick:number){const s=this.at(tick);return s.seconds+elapsed(s,tick-s.startTick);}
 secondsToTicks(seconds:number){
  const s=this.table[previous(this.table,position(seconds),row=>row.seconds)],dt=seconds-s.seconds;
  return s.startTick+(s.slope===0?dt*s.bpm/RATE:s.bpm/s.slope*Math.expm1(dt*s.slope/RATE));
 }
 withSegment(segment:TempoSegment){return new TempoMap(this.baseBpm,[...this.segments.filter(s=>s.startTick!==segment.startTick),segment].sort((a,b)=>a.startTick-b.startTick));}
 withBaseBpm(baseBpm:number){return new TempoMap(baseBpm,this.segments);}
 toJSON(){return this.segments.map(s=>({...s}));}
}
export const ticksToSeconds=(ticks:number,map:TempoMap)=>map.ticksToSeconds(ticks);
export const secondsToTicks=(seconds:number,map:TempoMap)=>map.secondsToTicks(seconds);
export function tapTempo(timestampsMs:readonly number[]):number|undefined {
 const recent=timestampsMs.slice(-9);
 const gaps:number[]=[];
 for(let i=1;i<recent.length;i++){
  const gap=recent[i]-recent[i-1];
  if(!Number.isFinite(gap)||gap<60_000/BPM_MAX||gap>60_000/BPM_MIN){gaps.length=0;continue;}
  gaps.push(gap);
 }
 if(!gaps.length)return;
 const sorted=gaps.sort((a,b)=>a-b),mid=sorted.length>>>1;
 const median=sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
 return clampBpm(Math.round(60000/median));
}
