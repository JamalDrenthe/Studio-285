import type { MixerChannel } from '../types/daw';
export type MixInput = {id:number;role:string;rms:number;peak:number;fader:number};
export type MixEdit = {id:number;level:number;low:number;mid:number;high:number;threshold:number;ratio:number;reverb:number;delay:number};
export type MixPlan = {edits:MixEdit[];summary:string};
const fields = {level:[-5,3],low:[-4,2],mid:[-4,2],high:[-4,2],threshold:[-30,-6],ratio:[1,4],reverb:[0,.18],delay:[0,.12]} as const;
const span = (x:unknown,a:number,b:number):x is number => typeof x==='number' && Number.isFinite(x) && x>=a && x<=b;
export function mixInput(body:unknown): {goal:string;channels:MixInput[]}|null {
  const x = body as {goal?:unknown;channels?:unknown}|null;
  if (!x || Object.keys(x).sort().join()!=='channels,goal' || typeof x.goal!=='string' || x.goal.length>240 ||
      !Array.isArray(x.channels) || x.channels.length<1 || x.channels.length>20) return null;
  const ids = new Set<number>();
  for (const c of x.channels) {
    if (!c || Object.keys(c).sort().join()!=='fader,id,peak,rms,role' || !Number.isInteger(c.id) || !span(c.id,1,20) ||
      ids.has(c.id) || typeof c.role!=='string' || !/^(vocal|bass|drums|perc|synth|lead|guitar|fx|ai|mixed)$/.test(c.role) ||
      !span(c.rms,-100,24) || !span(c.peak,c.rms,24) || !span(c.fader,-60,18)) return null;
    ids.add(c.id);
  }
  return {goal:x.goal,channels:x.channels};
}
export function mixPlan(value:unknown, ids:readonly number[]):MixPlan|null {
  const x=value as MixPlan|null;
  if (!x || typeof x.summary!=='string'||!x.summary.trim()||x.summary.length>350 ||
    !Array.isArray(x.edits)||x.edits.length<1||x.edits.length>ids.length) return null;
  const seen=new Set<number>();
  const edits:MixEdit[]=[];
  for(const e of x.edits) {
    if(!e||!ids.includes(e.id)||seen.has(e.id))return null;
    const clean:Record<string,number>={id:e.id};
    for(const k of Object.keys(fields) as (keyof typeof fields)[]) {
      const [a,b]=fields[k];if(!span(e[k],a,b))return null;clean[k]=e[k];
    }
    edits.push(clean as MixEdit);seen.add(e.id);
  }
  return {summary:x.summary,edits};
}
export function applyMixPlan(before:MixerChannel[],plan:MixPlan):MixerChannel[] {
  return before.map(ch=>{
    const e=plan.edits.find(x=>x.id===ch.id);
    if(!e||ch.muted||ch.jdBypass)return ch;
    const enable=[e.low!==0||e.mid!==0||e.high!==0,e.ratio>1];
    return {...ch,volumeDb:Math.max(-40,Math.min(10,ch.volumeDb+e.level)),
      eqBands:ch.eqBands.map((b,i)=>i<3&&enable[0]?{...b,gain:Math.max(-15,Math.min(15,b.gain+[e.low,e.mid,e.high][i]))}:b),
      compressor:enable[1]?{...ch.compressor,threshold:e.threshold,ratio:e.ratio}:ch.compressor,
      reverbWet:e.reverb>0?Math.max(ch.reverbWet,e.reverb):ch.reverbWet,
      delayWet:e.delay>0?Math.max(ch.delayWet,e.delay):ch.delayWet,
      fxSlots:ch.fxSlots.map((s,i)=>i===0&&enable[0]||i===1&&enable[1]||i===4&&e.reverb>0||i===6&&e.delay>0?{...s,enabled:true}:s),
    };
  });
}
export const planSchema={type:'OBJECT',required:['summary','edits'],properties:{
  summary:{type:'STRING'},edits:{type:'ARRAY',items:{type:'OBJECT',required:['id',...Object.keys(fields)],properties:{
    id:{type:'INTEGER'},...Object.fromEntries(Object.entries(fields).map(([k,[minimum,maximum]])=>[k,{type:'NUMBER',minimum,maximum}])),
  }}},
}};

export type MixChangeRow = {
  id: number;
  name: string;
  changes: string[];
};

export function describeMixChanges(before: MixerChannel[], after: MixerChannel[], plan: MixPlan): MixChangeRow[] {
  const rows: MixChangeRow[] = [];
  for (const edit of plan.edits) {
    const prev = before.find((c) => c.id === edit.id);
    const next = after.find((c) => c.id === edit.id);
    if (!prev || !next) continue;
    const changes: string[] = [];
    if (Math.abs(next.volumeDb - prev.volumeDb) >= 0.05) {
      changes.push(`Fader ${prev.volumeDb.toFixed(1)} → ${next.volumeDb.toFixed(1)} dB`);
    }
    if (edit.low !== 0 || edit.mid !== 0 || edit.high !== 0) {
      const prevEq = prev.eqBands.slice(0, 3).map((b) => b.gain.toFixed(1)).join('/');
      const nextEq = next.eqBands.slice(0, 3).map((b) => b.gain.toFixed(1)).join('/');
      changes.push(`EQ ${prevEq} → ${nextEq} dB`);
    }
    if (edit.ratio > 1) {
      changes.push(
        `Comp ${prev.compressor.ratio.toFixed(1)}:1 (${prev.compressor.threshold} dB) → ${next.compressor.ratio.toFixed(1)}:1 (${next.compressor.threshold} dB)`,
      );
    }
    if (edit.reverb > 0 && next.reverbWet !== prev.reverbWet) {
      changes.push(`Reverb ${Math.round(prev.reverbWet * 100)}% → ${Math.round(next.reverbWet * 100)}%`);
    }
    if (edit.delay > 0 && next.delayWet !== prev.delayWet) {
      changes.push(`Delay ${Math.round(prev.delayWet * 100)}% → ${Math.round(next.delayWet * 100)}%`);
    }
    if (!changes.length) {
      changes.push(prev.muted || prev.jdBypass ? 'Overgeslagen (mute/bypass)' : 'Ongewijzigd');
    }
    rows.push({ id: edit.id, name: prev.name, changes });
  }
  return rows;
}

/** Deterministic gain staging only. No classification or tonal guesses from RMS/peak alone. */
export function localMixPlan(channels:MixInput[]):MixPlan {
  const values=channels.map(c=>c.rms+c.fader).sort((a,b)=>a-b);
  const target=Math.min(-18,values[Math.floor(values.length/2)]??-24);
  const edits=channels.map(c=>{
    const goal=target+(c.role==='vocal'?1.5:c.role==='fx'?-2:0);
    const headroom=-4-(c.peak+c.fader);
    const level=Math.round(Math.max(-5,Math.min(3,headroom,goal-(c.rms+c.fader)))*10)/10;
    return {id:c.id,level,low:0,mid:0,high:0,threshold:-18,ratio:1,reverb:0,delay:0};
  });
  return {edits,summary:'Lokale Auto Mix: faders gebalanceerd op gemiddelde niveaus en pieken. Geen audio verzonden en geen plug-ins gewijzigd.'};
}
