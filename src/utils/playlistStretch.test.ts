import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitAudio, clipPlaybackBpm, resetAudioStretch, sourceSeconds, stretchAudio, stretchClipBars, visualAudioLength} from '../tempo/projectTempo';
import {TempoMap} from '../tempo/tempoMap';
import type {PlaylistClip} from '../types/daw';
const audio:PlaylistClip={id:'a',trackId:1,type:'audio',name:'test.wav',startBar:2,lengthBars:2,color:'#ddd',sourceDurationSeconds:4,sourceOffsetSeconds:.5,sourceBpm:120,stretchMode:'none'};
test('stretch keeps the source window and musical origin; length determines effective rate',()=>{
 const doubled=stretchAudio(audio,120,4);
 assert.equal(doubled.startBar,2);assert.equal(doubled.stretchMode,'stretch');
 assert.equal(sourceSeconds(doubled,120),4);assert.equal(doubled.sourceOffsetSeconds,.5);
 assert.equal(120/clipPlaybackBpm(doubled,120),.5);
 assert.equal(120/clipPlaybackBpm(stretchAudio({...audio,stretchMode:'resample'},120,1),120),2);
 assert.equal(stretchAudio({...audio,stretchMode:'slice'},120,4).stretchMode,'slice');
 assert.deepEqual(resetAudioStretch(doubled),{...audio,stretchReset:undefined});
});
test('fit uses supplied source BPM, stays locked across tempo changes, and can reset',()=>{
 const fitted=fitAudio(audio,new TempoMap(120),120,150);
 assert.equal(fitted.lengthBars,2.5);
 assert.equal(visualAudioLength(fitted,new TempoMap(200)),2.5);
 assert.equal(visualAudioLength(audio,new TempoMap(240)),4);
 assert.equal(sourceSeconds(audio,240),4);
 assert.equal(resetAudioStretch(fitted).sourceBpm,120);
});
test('edge drag is beat snapped, accepts fine movement and stays inside the playlist',()=>{
 assert.equal(stretchClipBars(2,8,32,1),2.25);
 assert.equal(stretchClipBars(2,-8,32,1),1.75);
 assert.equal(stretchClipBars(2,1,32,1,true),2.03125);
 assert.equal(stretchClipBars(1,100,32,90),1);
 assert.equal(stretchClipBars(2,-500,32,1),.25);
});
