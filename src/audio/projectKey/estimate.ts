import {defaultKey,type Key} from '../../vocal/pitch/model';
export type KeyEvidence={histogram:number[];sources:number;missing:number;audio:boolean;midi:boolean};
const profiles={major:[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],minor:[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17]} as const;
const sum=(values:number[])=>values.reduce((a,b)=>a+b,0);
export const noteHistogram=()=>Array<number>(12).fill(0);
export function addNote(histogram:number[],pitch:number,weight:number){if(Number.isFinite(pitch)&&weight>0)histogram[((Math.round(pitch)%12)+12)%12]+=Math.min(16,weight);}
export function normalize(histogram:number[]){const total=sum(histogram);return total>0?histogram.map(x=>x/total):noteHistogram();}
function correlation(a:number[],b:readonly number[]){
 const am=sum(a)/12,bm=sum([...b])/12;let num=0,aa=0,bb=0;
 for(let i=0;i<12;i++){const x=a[i]-am,y=b[i]-bm;num+=x*y;aa+=x*x;bb+=y*y;}
 return aa&&bb?num/Math.sqrt(aa*bb):0;
}
export function estimateKey(e:KeyEvidence,fingerprint:string):Key{
 const h=normalize(e.histogram);
 const sorted=h.slice().sort((a,b)=>b-a);
 const strong=sorted.filter(x=>x>=Math.max(.032,sorted[0]*.15)).length;
 const scores=Object.entries(profiles).flatMap(([mode,profile])=>h.map((_,root)=>({root,mode:mode as 'major'|'minor',score:correlation(h.map((_,i)=>h[(i+root)%12]),profile)}))).sort((a,b)=>b.score-a.score);
 const first=scores[0],margin=first.score-scores[1].score;
 // A tonic is not identifiable from a single chord, note, flat/noisy
 // spectrum, or near-tied major/minor candidates. A score is heuristic
 // separation, not a calibrated probability of musicological correctness.
 const reliable=strong>=4&&sorted[0]>=.13&&sorted[0]<.72&&first.score>=.64&&margin>=.055;
 const confidence=reliable?Math.round(Math.max(0,Math.min(1,(first.score-.45)*1.25+margin))*100):0;
 return {...defaultKey,root:reliable?first.root:0,mode:reliable?first.mode:'chromatic',source:'Project analysis',locked:false,
   analysis:{fingerprint,confidence,sources:e.sources,missing:e.missing,kind:e.audio?(e.midi?'both':'audio'):e.midi?'midi':'none'}};
}
