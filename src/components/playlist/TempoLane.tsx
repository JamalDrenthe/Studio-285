import { MAX_PRODUCTION_BARS } from '../../tempo/productionBounds';
import React, { useRef } from 'react';
import { clampBpm, type TempoAutomation, type TempoPoint } from '../../tempo/tempoMap';
import { GRID_BAR_TICKS } from '../../tempo/projectTempo';
import { useDawStore } from '../../store/useDawStore';

export const TEMPO_LANE_HEIGHT=64;
const GRAPH_TOP=8, GRAPH_HEIGHT=44;
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
export function TempoLaneHeader({automation}:{automation:TempoAutomation}){
  const apply=(kind:'minBpm'|'maxBpm',input:HTMLInputElement)=>{
    const val=clampBpm(input.value);
    const invalid=val===undefined||(kind==='minBpm'?val>automation.maxBpm:val<automation.minBpm);
    if(invalid){input.value=String(automation[kind]);return;}
    input.value=String(val);
    if(val!==automation[kind])useDawStore.getState().setTempoAutomation({...automation,[kind]:val});
  };
  return <div style={{height:TEMPO_LANE_HEIGHT}} className="shrink-0 flex flex-col gap-1 justify-center border-b border-teal-300/30 bg-teal-950/30 px-1.5">
    <strong className="text-[9px] text-teal-200">Tempo automation</strong>
    <div className="flex flex-wrap gap-1">
      {(['minBpm','maxBpm'] as const).map((kind,i)=><input key={kind+automation[kind]} type="number" step="any"
        aria-label={i?'Maximum automation BPM':'Minimum automation BPM'} min={10} max={522} defaultValue={automation[kind]}
        onBlur={e=>apply(kind,e.currentTarget)} onKeyDown={e=>{if(e.key==='Enter'||e.key==='Escape'){if(e.key==='Escape')e.currentTarget.value=String(automation[kind]);e.currentTarget.blur();}}}
        className="w-12 rounded bg-slate-950 text-[10px] text-white px-1 focus-visible:outline focus-visible:outline-teal-300"/>)}
      <button type="button" aria-label="Add tempo point at playhead" title="Add tempo point at playhead"
        className="px-1 text-[10px] text-teal-200 focus-visible:outline" onClick={()=>{
          const s=useDawStore.getState(),current=s.tempoAutomation;
          if(!current)return;
          const tick=Math.max(0,Math.min(MAX_PRODUCTION_BARS*GRID_BAR_TICKS-1,Math.round((s.currentBar-1)*GRID_BAR_TICKS)));
          if(!current.points.some(p=>p.tick===tick))s.setTempoAutomation({...current,
            points:[...current.points,{tick,value:.5}].sort((a,b)=>a.tick-b.tick)});
        }}>+</button>
      <button type="button" aria-label="Remove tempo automation" title="Remove tempo automation" onClick={()=>useDawStore.getState().setTempoAutomation(undefined)}
        className="px-1 text-[10px] text-slate-300 focus-visible:outline">×</button>
    </div>
  </div>;
}
export function TempoLane({automation,width,barWidth}:{automation:TempoAutomation;width:number;barWidth:number}) {
  const box=useRef<HTMLDivElement>(null);
  const dragged=useRef<{index:number;pointer:number}|null>(null);
  const pixelsPerTick=barWidth/GRID_BAR_TICKS;
  const maxTick=Math.floor(width/pixelsPerTick)-1;
  const pos=(event:{clientX:number;clientY:number})=>{
    const rect=box.current!.getBoundingClientRect();
    return {tick:clamp(Math.round((event.clientX-rect.left)/pixelsPerTick),0,maxTick),
      value:clamp(1-(event.clientY-rect.top-GRAPH_TOP)/GRAPH_HEIGHT,0,1)};
  };
  const bpmAt=(p:TempoPoint)=>automation.minBpm+p.value*(automation.maxBpm-automation.minBpm);
  const update=(index:number,next:TempoPoint)=>{
    const s=useDawStore.getState(),current=s.tempoAutomation;
    if(!current?.points[index])return;
    const points=[...current.points];
    points[index]={tick:clamp(next.tick,index?points[index-1].tick+1:0,index+1<points.length?points[index+1].tick-1:maxTick),
      value:clamp(next.value,0,1)};
    s.setTempoAutomation({...current,points});
  };
  const insert=(p:TempoPoint)=>{
    const s=useDawStore.getState(),current=s.tempoAutomation;
    if(current) s.setTempoAutomation({...current,points:[...current.points.filter(q=>q.tick!==p.tick),p].sort((a,b)=>a.tick-b.tick)});
  };
  const addAtPlayhead=()=>{
    const s=useDawStore.getState();
    const tick=clamp(Math.round((s.currentBar-1)*GRID_BAR_TICKS),0,maxTick);
    insert({tick,value:.5});
  };
  const x=(p:TempoPoint)=>p.tick*pixelsPerTick;
  const y=(p:TempoPoint)=>GRAPH_TOP+(1-p.value)*GRAPH_HEIGHT;
  const last=automation.points.at(-1);
  const path=automation.points.map((p,i)=>(i?'L':'M')+x(p)+','+y(p)).join(' ')+(last?` L${width},${y(last)}`:'');
  return <div ref={box} data-tempo-automation-clip role="group" aria-label="Tempo automation clip"
    tabIndex={0} style={{width,height:TEMPO_LANE_HEIGHT}}
    className="relative select-none border-b border-teal-300/30 bg-teal-950/40 focus-visible:outline focus-visible:outline-teal-300"
    title="Right-click to insert a tempo point; focus this lane and use Enter to add at the playhead"
    onContextMenu={e=>{e.preventDefault();e.stopPropagation();insert(pos(e));}}
    onKeyDown={e=>{if(e.currentTarget===e.target&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.stopPropagation();addAtPlayhead();}}}>
    <svg aria-hidden className="pointer-events-none absolute inset-0 w-full h-full" viewBox={`0 0 ${width} ${TEMPO_LANE_HEIGHT}`}>
      <path d={path} fill="none" stroke="#5fead4" strokeWidth="1.75"/>
      <line x1="0" x2={width} y1={GRAPH_TOP+GRAPH_HEIGHT/2} y2={GRAPH_TOP+GRAPH_HEIGHT/2}
        stroke="#35a49466" strokeDasharray="3 5"/>
    </svg>
    {automation.points.map((p,i)=><button type="button" key={i} role="slider" aria-label={`Tempo point ${i+1}`}
      aria-valuenow={Math.round(bpmAt(p)*100)/100} aria-valuemin={automation.minBpm} aria-valuemax={automation.maxBpm}
      aria-valuetext={`${bpmAt(p).toFixed(2)} BPM, bar ${(1+p.tick/GRID_BAR_TICKS).toFixed(2)}`}
      style={{left:clamp(x(p)-6,0,width-12),top:y(p)-6,touchAction:'none'}}
      className="absolute size-3 rounded-full border border-teal-100 bg-teal-400 focus-visible:ring-2 focus-visible:ring-white"
      onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();dragged.current={index:i,pointer:e.pointerId};
        e.currentTarget.setPointerCapture(e.pointerId);useDawStore.getState().beginTempoGesture();}}
      onPointerMove={e=>{if(dragged.current?.pointer===e.pointerId)update(i,pos(e));}}
      onLostPointerCapture={()=>{if(dragged.current){dragged.current=null;useDawStore.getState().endTempoGesture();}}}
      onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}
      onKeyDown={e=>{
        if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Delete','Backspace'].includes(e.key))return;
        e.preventDefault();e.stopPropagation();
        if(e.key==='Delete'||e.key==='Backspace'){
          const s=useDawStore.getState();
          s.setTempoAutomation({...automation,points:automation.points.filter((_,idx)=>idx!==i)});
        }else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
          update(i,{...p,tick:p.tick+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?960:240)});
        }else{
          const span=automation.maxBpm-automation.minBpm;
          update(i,{...p,value:p.value+(e.key==='ArrowUp'?1:-1)*(e.shiftKey?10:1)/Math.max(span,1)});
        }
      }}/>)}
  </div>;
}
