import {test} from 'node:test';
import assert from 'node:assert/strict';
import {legacyVocalParameters,renderLegacySlot} from '../src/audio/presets/legacyVocal.ts';
test('factory params and overrides',()=>{
 const p=legacyVocalParameters();
 assert.equal(p[1].dcAdjust,true);
 assert.deepEqual(p[2].points,[{x:0,y:80},{x:760,y:840},{x:1000,y:870}]);
 assert.equal(p[3].perception,0);assert.equal(p[4].window,'gaussian');
 assert.equal(p[5],null);assert.equal(p[6].bands[2].gainDb,6);
 assert.equal(p[7].mode,'passive');assert.equal(p[8].fftSize,6000);
 assert.equal(p[9].peakFraction,.7);
 assert.deepEqual(p[10],{limitDb:-6.5,boostDb:6,lookAheadMs:7,releaseMs:100,linkChannels:true});
});
test('normalize synthetic input non-destructively',async()=>{
 const x=Float32Array.from({length:4096},(_,i)=>.2*Math.sin(i*.1));
 const before=x.slice();const [y]=await renderLegacySlot(9,[x],44100);
 assert.deepEqual(x,before);assert.ok(Math.abs(Math.max(...y.map(Math.abs))-.7)<1e-5);
 await assert.rejects(renderLegacySlot(5,[x],44100),/SpitClear/);
 await assert.rejects(renderLegacySlot(10,[x],44100),/Confirm/);
});
