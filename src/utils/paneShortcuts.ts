import type { PianoRollNote } from '../types/daw';

export function acceptsPaneKey(event: KeyboardEvent, pane: string) {
  const target=event.target;
  return !event.defaultPrevented && !event.isComposing && event.key!=='Process' &&
    target instanceof Element && target.closest('[data-studio-shortcuts]')?.getAttribute('data-studio-shortcuts')===pane &&
    !target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="slider"],[role="spinbutton"],dialog,[role="dialog"],[role="menu"]') &&
    !document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]');
}

export function paneCode(event: KeyboardEvent) {
  if (event.ctrlKey&&event.metaKey) return '';
  const digit=/^Digit([0-9])$/.exec(event.code)?.[1];
  return (event.ctrlKey||event.metaKey?'mod+':'')+(event.altKey?'alt+':'')+(event.shiftKey?'shift+':'')+(digit??event.key.toLowerCase());
}
export type NoteCommand='quantize'|'legato'|'chop'|'mute'|'unmute'|'up'|'down'|'octaveUp'|'octaveDown'|'left'|'right';
const commands:Record<string,NoteCommand>={
  'shift+q':'quantize','mod+l':'legato','mod+u':'chop','alt+m':'mute','alt+shift+m':'unmute',
  'shift+arrowup':'up','shift+arrowdown':'down','mod+arrowup':'octaveUp','mod+arrowdown':'octaveDown',
  'shift+arrowleft':'left','shift+arrowright':'right',
};
export const pianoCommand=(key:string)=>Object.hasOwn(commands,key)?commands[key]:undefined;
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
const voiceKey=(n:PianoRollNote)=>[n.midiClipId,n.midiChannel,n.voice].join(':');

export function editSelectedNotes(all:PianoRollNote[], ids:ReadonlySet<string>, command:NoteCommand,
  grid:number, bound:number, nextId:()=>string=()=>crypto.randomUUID()) {
  const selected=all.filter(n=>ids.has(n.id));
  const nextSelection=new Set(selected.map(n=>n.id));
  if(!selected.length)return {notes:all,selection:nextSelection};
  const timed=selected.filter(n=>n.startStep>=0&&n.startStep+n.durationSteps<=bound+.00001);
  const delta=command==='up'?1:command==='down'?-1:command==='octaveUp'?12:command==='octaveDown'?-12:0;
  const pitchValues=selected.flatMap(n=>n.slideTo===undefined?[n.pitch]:[n.pitch,n.slideTo]);
  const transposition=clamp(delta,-Math.min(...pitchValues),127-Math.max(...pitchValues));
  const move=timed.length===selected.length?clamp(command==='left'?-grid:command==='right'?grid:0,
    -Math.min(...timed.map(n=>n.startStep)),bound-Math.max(...timed.map(n=>n.startStep+n.durationSteps))):0;
  const startsByVoice=new Map<string,number[]>();
  const selectedVoices=new Set(selected.map(voiceKey));
  if(command==='legato')for(const n of all)if(selectedVoices.has(voiceKey(n))){
    const group=startsByVoice.get(voiceKey(n))??[];
    group.push(n.startStep);startsByVoice.set(voiceKey(n),group);
  }
  for(const [key,starts] of startsByVoice) startsByVoice.set(key,[...new Set(starts)].sort((a,b)=>a-b));
  let changed=false;
  const next=all.flatMap(n=>{
    if(!ids.has(n.id))return [n];
    let updated=n;
    if(delta&&transposition)updated={...n,pitch:n.pitch+transposition,...(n.slideTo===undefined?{}:{slideTo:n.slideTo+transposition})};
    if(move)updated={...n,startStep:n.startStep+move};
    if(command==='mute'&&!n.muted)updated={...n,muted:true};
    if(command==='unmute'&&n.muted)updated={...n,muted:false};
    if(command==='quantize'&&n.durationSteps<=bound){
      const startStep=clamp(Math.round(n.startStep/grid)*grid,0,Math.floor((bound-n.durationSteps)/grid)*grid);
      if(startStep!==n.startStep) updated={...n,startStep};
    }
    if(command==='legato'){
      const following=startsByVoice.get(voiceKey(n))?.find(s=>s>n.startStep+.00001&&s<=bound);
      if(following!==undefined&&following-n.startStep!==n.durationSteps) updated={...n,durationSteps:following-n.startStep};
    }
    if(command==='chop'&&n.durationSteps>grid+.00001){
      const count=Math.ceil(n.durationSteps/grid-.000001);
      // Avoid unexpectedly generating thousands of notes from long MIDI files.
      if(count<=256){
        changed=true;
        const {slideTo,...simple}=n;
        return Array.from({length:count},(_,i)=>{
          const id=i===0?n.id:nextId();nextSelection.add(id);
          return {...simple,id,startStep:n.startStep+i*grid,durationSteps:Math.min(grid,n.durationSteps-i*grid),...(i===count-1&&slideTo!==undefined?{slideTo}:{})};
        });
      }
    }
    changed ||=updated!==n;return [updated];
  });
  return {notes:changed?next:all,selection:nextSelection};
}
