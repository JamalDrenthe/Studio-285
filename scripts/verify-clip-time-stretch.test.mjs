import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { detectClipTransients } from '../src/audio/clipTimeStretch.ts';

const sampleRate=48000;
const workletFile=new URL('../public/worklets/clip-time-stretch.js', import.meta.url);
const js=readFileSync(workletFile,'utf8');
let Processor;
const isolate=vm.createContext({
  sampleRate, currentFrame:0,
  AudioWorkletProcessor:class{port={postMessage:s=>{this.status=s;}};},
  registerProcessor(name,implementation){Processor=implementation;},
});
vm.runInContext(js,isolate);
function render(channels, mode, frames, rates, boundaries, options={}) {
  const voice=new Processor({processorOptions:{channels,sourceRate:options.sourceRate??sampleRate,mode,boundaries}});
  voice.port.onmessage({data:{type:'start',frame:options.start??0,sourceOffset:options.offset??0,sourceEnd:options.end??channels[0].length}});
  const output=channels.map(()=>new Float32Array(frames));
  for(let at=0; at<frames; at+=128) {
    isolate.currentFrame=at;
    const block=channels.map(()=>new Float32Array(Math.min(128,frames-at)));
    const blockRates=block[0].map((_,i)=>rates(at+i));
    const active=voice.process([], [block], {rate:blockRates});
    block.forEach((v,c)=>output[c].set(v,at));
    if(!active)break;
  }
  return output;
}
const tone=(frequency,frames=sampleRate,rate=sampleRate)=>Float32Array.from({length:frames},(_,i)=>
  .7*Math.sin(i*2*Math.PI*frequency/rate));
function pitch(signal, from=.12, duration=.24) {
  const start=Math.floor(from*sampleRate), length=Math.floor(duration*sampleRate);
  // A three-point interpolation around the dominant spectral power in 5 Hz increments
  // is sufficient to distinguish real pitch preservation from native resampling.
  function power(freq) {
    let a=0,b=0;
    for(let i=0;i<length;i+=2){
      const theta=(i/sampleRate)*2*Math.PI*freq;
      const weight=.5-.5*Math.cos(Math.PI*2*i/length);
      a+=signal[start+i]*Math.cos(theta)*weight;
      b+=signal[start+i]*Math.sin(theta)*weight;
    }
    return a*a+b*b;
  }
  let f=0, p=0;
  for(let freq=100;freq<1100;freq+=5){
    const e=power(freq);
    if(e>p){p=e;f=freq;}
  }
  const a=power(f-5),b=power(f+5);
  return f+5*.5*(a-b)/(a-2*p+b);
}
const peak=(arr,from,to)=>arr.subarray(from,to).reduce((p,v)=>Math.max(p,Math.abs(v)),0);
function fakeBuffer(channels) {
  return {sampleRate,numberOfChannels:channels.length,length:channels[0].length,getChannelData:i=>channels[i]};
}

test('WSOLA preserves source pitch while accelerating and slowing, unlike resample',()=>{
  const input=tone(440,sampleRate*2);
  const fast=render([input],'stretch',sampleRate,()=>1.65)[0];
  const slow=render([input],'stretch',sampleRate,()=>.58)[0];
  const native=tone(440*1.65,sampleRate);
  const got=[pitch(fast),pitch(slow),pitch(native)].map(n=>Number(n.toFixed(2)));
  assert.ok(Math.abs(got[0]-440)<4,got.join(', '));
  assert.ok(Math.abs(got[1]-440)<4,got.join(', '));
  assert.ok(Math.abs(got[2]-726)<4,got.join(', '));
  console.log({stretchFastHz:got[0],stretchSlowHz:got[1],resampleHz:got[2]});
});

test('sample-frame rate change preserves pitch and advances source time without restarting',()=>{
  const input=tone(440);
  const out=render([input],'stretch',sampleRate*2,frame=>frame<.25*sampleRate?.5:1.75)[0];
  assert.ok(Math.abs(pitch(out,.06,.12)-440)<4);
  assert.ok(Math.abs(pitch(out,.36,.25)-440)<4);
  const expected=Math.round((.25+(1-.25*.5)/1.75)*sampleRate);
  assert.ok(peak(out,expected-600,expected-200)>.15);
  assert.equal(peak(out,expected+2,expected+500),0);
  let edge=0;
  for(let i=12000-64;i<12000+64;i++)edge=Math.max(edge,Math.abs(out[i]-out[i-1]));
  assert.ok(edge<.12,'discontinuity: '+edge);
});

test('stereo slice maps detect and correctly relocate transient attacks at half and double speed',()=>{
  const left=new Float32Array(sampleRate),right=new Float32Array(sampleRate);
  for(const time of [.10,.40,.70])for(let i=0;i<900;i++){
    const at=Math.round(time*sampleRate)+i;
    right[at]=Math.sin(i/8)*Math.exp(-i/400);
  }
  const boundaries=detectClipTransients(fakeBuffer([left,right]));
  assert.equal(boundaries.length,4);
  for(let i=1;i<boundaries.length;i++)assert.ok(Math.abs(boundaries[i]/sampleRate-[0,.10,.40,.70][i])<.005);
  for(const ratio of [.5,2]){
    const [silent,signal]=render([left,right],'slice',sampleRate*2,()=>ratio,boundaries);
    assert.equal(peak(silent,0,signal.length),0);
    for(const time of [.10,.40,.70]){
      const target=time*sampleRate/ratio;
      assert.ok(peak(signal,Math.floor(target-200),Math.ceil(target+600))>.3,'missing attack at '+time+' ratio '+ratio);
    }
    assert.equal(peak(signal,Math.floor(.26*sampleRate/ratio),Math.floor(.30*sampleRate/ratio)),0);
  }
});

test('scheduled offset and explicit source window remain correct with 44.1 kHz source',()=>{
  const input=tone(330,44100,44100);
  const [out]=render([input],'stretch',sampleRate,()=>1,undefined,{sourceRate:44100,start:4800,offset:22050,end:33075});
  assert.equal(peak(out,0,4800),0);
  assert.ok(peak(out,4900,11000)>.45);
  assert.equal(peak(out,16801,20000),0);
  assert.ok(Math.abs(pitch(out,.13,.16)-330)<4);
});
