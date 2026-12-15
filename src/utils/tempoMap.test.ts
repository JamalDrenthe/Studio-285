import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TempoMap,PPQN,clampBpm,tapTempo,validateTimeSignature,validateTempoAutomation} from '../tempo/tempoMap';
const close=(a:number,b:number,e=1e-8)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
test('tempo changes preserve exact beat boundaries and invert across segments',()=>{
 const map=new TempoMap(120,[{startTick:PPQN*16,bpm:140},{startTick:PPQN*23,bpm:100}]);
 close(map.ticksToSeconds(PPQN*16),8);
 close(map.ticksToSeconds(PPQN*23),11);
 close(map.ticksToSeconds(PPQN*24),11.6);
 for(let tick=0;tick<PPQN*30;tick+=317.83)close(map.secondsToTicks(map.ticksToSeconds(tick)),tick);
});
test('analytic normalized linear ramp and inverse remain continuous',()=>{
 const map=TempoMap.fromAutomation(120,{minBpm:100,maxBpm:160,points:[{tick:0,value:1/3},{tick:PPQN*4,value:1},{tick:PPQN*8,value:0}]});
 close(map.bpmAtTick(PPQN*2),140);
 close(map.ticksToSeconds(4*PPQN),6*Math.log(4/3));
 for(let tick=0;tick<=PPQN*12;tick+=151.7)close(map.secondsToTicks(map.ticksToSeconds(tick)),tick);
});
test('editing leaves old map and serialized values intact',()=>{
 const raw=[{startTick:PPQN,bpm:90}], old=new TempoMap(100,raw), next=old.withSegment({startTick:PPQN,bpm:140});
 raw[0].bpm=110;
 assert.equal(old.bpmAtTick(PPQN),90);
 assert.equal(next.bpmAtTick(PPQN),140);
 assert.deepEqual(new TempoMap(old.baseBpm,JSON.parse(JSON.stringify(old))).toJSON(),old.toJSON());
 assert.throws(()=>new TempoMap(120,[{startTick:20,bpm:60},{startTick:10,bpm:70}]),RangeError);
});
test('invalid input preserves incumbent; legal ranges clamp; tap resists one outlier',()=>{
 for(const bad of ['', ' ', NaN, Infinity, null, false, {}, '0x80'])assert.equal(clampBpm(bad),undefined);
 assert.equal(clampBpm('-7'),10);assert.equal(clampBpm(900),522);assert.equal(clampBpm('135.5'),135.5);
 assert.equal(tapTempo([0,500,1000,1450,1950,2450]),120);
 assert.equal(tapTempo([0,500,9000]),undefined);
 assert.deepEqual(validateTimeSignature({numerator:7,denominator:8}),{numerator:7,denominator:8});
 assert.equal(validateTimeSignature({numerator:4,denominator:3}),undefined);
 assert.equal(validateTempoAutomation({minBpm:100,maxBpm:110,points:[{tick:0,value:1.02}]}),undefined);
});
