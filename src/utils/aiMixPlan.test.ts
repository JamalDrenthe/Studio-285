import {test} from 'node:test';
import assert from 'node:assert/strict';
import { applyMixPlan,describeMixChanges,localMixPlan,mixInput,mixPlan } from './aiMixPlan';
import type {MixerChannel} from '../types/daw';
const edit={id:3,level:2,low:-2,mid:0,high:0,threshold:-20,ratio:2,reverb:.08,delay:.1};
const inputs={goal:'Lead vocal',channels:[{id:3,role:'vocal',rms:-24,peak:-10,fader:-3}]};
test('only local numeric measurements and known track categories are accepted',()=>{
  assert.deepEqual(mixInput(inputs),inputs);
  assert.equal(mixInput({...inputs,audio:'raw'}),null);
  assert.equal(mixInput({goal:'',channels:[{...inputs.channels[0],name:'private file'}]}),null);
  assert.equal(mixInput({goal:'',channels:[...inputs.channels,...inputs.channels]}),null);
});
test('unknown, extreme, incomplete and duplicate mix instructions fail closed',()=>{
  const example={summary:'Stem vooraan',edits:[edit]};
  assert.deepEqual(mixPlan(example,[3]),example);
  assert.equal(mixPlan(example,[1]),null);
  assert.equal(mixPlan({...example,edits:[edit,edit]},[1,3]),null);
  assert.equal(mixPlan({...example,edits:[{...edit,level:100}]},[3]),null);
  assert.equal(mixPlan({...example,edits:[{...edit,ratio:null}]},[3]),null);
  assert.equal(mixPlan({...example,edits:[{...edit,low:NaN}]},[3]),null);
});
test('edits target real faders and processors without mutating snapshot or replacing existing slots',()=>{
  const channel={id:3,volumeDb:-3,pan:-.1,muted:false,solo:false,routedToMaster:true,reverbWet:0,delayWet:0,
    compressor:{threshold:-18,ratio:1,attack:.01,release:.1},
    fxSlots:Array.from({length:8},(_,slotIndex)=>({id:String(slotIndex),name:'FX',slotIndex,enabled:slotIndex===2})),
    eqBands:[{freq:100,gain:0},{freq:900,gain:2},{freq:6000,gain:1}],jdRack:[{id:'unchanged'}],
  } as unknown as MixerChannel;
  const other={...channel,id:4,muted:true};
  const before=[channel,other];
  const after=applyMixPlan(before,{summary:'Mix',edits:[edit,{...edit,id:4}]});
  assert.equal(after[0].volumeDb,-1);
  assert.equal(after[0].eqBands[0].gain,-2);
  assert.equal(after[0].compressor.ratio,2);
  assert.equal(after[0].reverbWet,.08);
  assert.equal(after[0].delayWet,.1);
  assert.deepEqual(after[0].fxSlots.map(x=>x.enabled),[true,true,true,false,true,false,true,false]);
  assert.strictEqual(after[0].jdRack,channel.jdRack);
  assert.strictEqual(after[1],other);
  assert.equal(before[0].volumeDb,-3);
  assert.equal(before[0].eqBands[0].gain,0);
});

test('local mixer balances levels without inventing tone or changing plugins',()=>{
  const plan=localMixPlan([{id:1,role:'drums',rms:-30,peak:-1,fader:0},{id:2,role:'vocal',rms:-20,peak:-12,fader:0}]);
  assert.ok(mixPlan(plan,[1,2]));
  assert.equal(plan.edits[0].level,-3);
  assert.ok(plan.edits.every(e=>e.low===0&&e.mid===0&&e.high===0&&e.ratio===1&&e.reverb===0&&e.delay===0));
});

test('describeMixChanges formats explicit Before -> After values per channel',()=>{
  const before=[{id:3,name:'Lead Vocal',volumeDb:-3,muted:false,solo:false,pan:0,stereoSeparation:0,
    eqBands:[{frequency:100,gain:0,q:1,type:'lowshelf'},{frequency:1000,gain:0,q:1,type:'peaking'},{frequency:8000,gain:0,q:1,type:'highshelf'}],
    compressor:{threshold:-18,ratio:1,attack:10,release:100,makeupGain:0},reverbWet:0,delayWet:0,
    fxSlots:Array.from({length:8},(_,i)=>({id:`s${i}`,name:`Slot ${i}`,type:'eq',enabled:false}))} as unknown as MixerChannel];
  const plan={summary:'Lead vocal vooraan',edits:[edit]};
  const after=applyMixPlan(before,plan);
  const rows=describeMixChanges(before,after,plan);
  assert.equal(rows.length,1);
  assert.equal(rows[0].name,'Lead Vocal');
  assert.ok(rows[0].changes.some(c=>c.includes('Fader -3.0 → -1.0 dB')));
  assert.ok(rows[0].changes.some(c=>c.includes('EQ 0.0/0.0/0.0 → -2.0/0.0/0.0 dB')));
  assert.ok(rows[0].changes.some(c=>c.includes('Comp 1.0:1 (-18 dB) → 2.0:1 (-20 dB)')));
  assert.ok(rows[0].changes.some(c=>c.includes('Reverb 0% → 8%')));
  assert.ok(rows[0].changes.some(c=>c.includes('Delay 0% → 10%')));
});
