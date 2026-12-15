import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TempoMap,PPQN } from '../tempo/tempoMap';
import { Transport } from '../tempo/transport';
import { initClipTempo,visualAudioLength,fitAudio,sourceSeconds,metronomeBeatTicks } from '../tempo/projectTempo';
import type { PlaylistClip } from '../types/daw';

test('clock reanchors at the actual beat, so a change does not rewind or cluster timeline events',()=>{
  const t=new Transport();
  t.start(new TempoMap(120),10,0);
  assert.equal(t.timeAtTick(PPQN),10.5);
  assert.ok(Math.abs(t.updateMap(new TempoMap(240),10.3)-576)<1e-8);
  assert.ok(Math.abs(t.tickAt(10.3)-576)<1e-8);
  assert.ok(Math.abs(t.timeAtTick(PPQN)-10.4)<1e-8);
  assert.ok(Math.abs(t.timeAtTick(2*PPQN)-10.65)<1e-8);
  t.wrap(11,0);
  assert.ok(t.tickAt(10.99)>2*PPQN);
  assert.equal(t.tickAt(11),0);
});
test('a free WAV keeps exactly the same seconds, while its musical width changes',()=>{
  const clip:PlaylistClip={id:'a',trackId:1,type:'audio',name:'Synthetic',startBar:5,lengthBars:4,color:'#fff'};
  const free=initClipTempo(clip,120);
  assert.equal(sourceSeconds(free,120),8);
  assert.equal(sourceSeconds(free,240),8);
  assert.equal(visualAudioLength(free,new TempoMap(120)),4);
  assert.equal(visualAudioLength(free,new TempoMap(240)),8);
  const fit=fitAudio(free,new TempoMap(240),240,120);
  assert.equal(fit.lengthBars,4);
  assert.equal(fit.stretchMode,'stretch');
  assert.equal(sourceSeconds(fit,240),8);
  assert.equal(metronomeBeatTicks({numerator:7,denominator:8}),PPQN/2);
});

test('named musical loops default to pitch preservation without changing ordinary WAV behavior',()=>{
 const loop:PlaylistClip={id:'l',trackId:1,type:'audio',name:'Piano_loop_130bpm.wav',startBar:1,lengthBars:2,color:'#fff'};
 assert.equal(initClipTempo(loop,120).stretchMode,'stretch');
 assert.equal(initClipTempo(loop,120).sourceBpm,130);
 assert.equal(initClipTempo({...loop,name:'Vocals.wav'},120).stretchMode,'none');
 assert.equal(initClipTempo({...loop,stretchMode:'none'},120).stretchMode,'none');
});
