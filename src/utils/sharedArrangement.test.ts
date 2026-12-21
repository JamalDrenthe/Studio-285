import { vocalDetectors, vocalKeys } from '../suite/detector';
import { captureMidiOverlays } from './midiRows';

import { encodeStereoWav } from '../audio/wavExport';
import { Processor } from '../suite/dsp';
import { TempoMap } from '../tempo/tempoMap';
import type { Device } from '../suite/spec';
import { blank, device, rackDelay, latency } from '../suite/spec';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { session, track } from '../vocal/model';
import { attachVocalTrackIds, productionToVocal, vocalToProduction, toVocalAsset } from '../vocal/sharedArrangement';

function example() {
  const p = session();
  p.name = 'Knibbel test fixture';
  p.bpm = 128;
  p.tracks = [track('Lead',0,'Flat'), {...track('Drums',1,'Flat'),bus:'Music'}];
  p.clips = p.tracks.map((t,i)=>({id:'c'+i,asset:'a'+i,track:t.id,name:t.name,start:i*.012,offset:.019,
    length:135,fadeIn:.05,fadeOut:.12,trim:-2,muted:false}));
  return p;
}

test('round trip preserves audio references and timing without a render', () => {
  const p = example(), snap = vocalToProduction(p);
  assert.equal(snap.vocalSessionId,p.id);
  assert.equal(snap.loopEnabled,false);
  assert.equal(snap.playlistClips.length,2);
  assert.notEqual(snap.playlistTracks[0].mixerInsert,snap.playlistTracks[1].mixerInsert);
  const restored = productionToVocal(snap,p);
  for (const [i,c] of restored.clips.entries()) {
    assert.equal(c.asset,p.clips[i].asset);
    assert.ok(Math.abs(c.start-p.clips[i].start)<1e-8);
    assert.ok(Math.abs(c.offset-p.clips[i].offset)<1e-8);
    assert.ok(Math.abs(c.length-p.clips[i].length)<1e-8);
    assert.equal(c.fadeOut,p.clips[i].fadeOut);
  }
  assert.equal(restored.tracks[0].id,p.tracks[0].id);
});

test('both directions sync gain, timing, name and mute and retain native patterns', () => {
  const p=example(), snap=vocalToProduction(p);
  const row=snap.playlistTracks[0];
  const native={id:'native',type:'pattern' as const,startBar:1,lengthBars:1,trackId:row.id,color:row.color,name:'native'};
  snap.playlistClips.push(native);
  row.name='Lead revised'; row.muted=true;
  const strip=snap.mixerChannels.find(ch=>ch.id===row.mixerInsert)!;
  strip.volumeDb=-7;
  snap.playlistClips[0].startBar=3.5;
  const v=productionToVocal(snap,p);
  assert.equal(v.tracks[0].name,'Lead revised');
  assert.equal(v.tracks[0].mute,true);
  assert.equal(v.tracks[0].volume,-7);
  assert.equal(v.clips[0].start,4.6875);
  v.clips[0].start=3;
  const next=vocalToProduction(v,snap);
  assert.equal(next.playlistClips.filter(c=>c.type==='pattern').length,1);
  assert.ok(Math.abs(next.playlistClips.find(c=>c.id==='c0')!.startBar-2.6)<1e-8);
});

test('Production audio added on a new track does not duplicate on the next switch', () => {
  const p=example(), snap=vocalToProduction(p);
  const row={...snap.playlistTracks[0],id:99,numberLabel:99,name:'New',vocalTrackId:undefined,mixerInsert:20};
  snap.playlistTracks.push(row);
  snap.playlistClips.push({...snap.playlistClips[0],id:'spliced',trackId:99,audioAssetId:'playlist:local-id'});
  const mapped=attachVocalTrackIds(snap,p.id), v=productionToVocal(mapped,p);
  assert.equal(v.clips.find(c=>c.id==='spliced')?.asset,'rack:playlist:local-id');
  const next=vocalToProduction(v,mapped);
  assert.equal(next.playlistClips.filter(c=>c.id==='spliced').length,1);
  assert.equal(next.playlistClips.find(c=>c.id==='spliced')?.audioAssetId,'playlist:local-id');
  assert.throws(()=>toVocalAsset('missing-remote'));
});

test('linked Production keeps four suite inserts in order with automation, bypass and master', () => {
  const p = example();
  const inserts = [device('jd-clipper'), device('jd-stereo'), device('jd-tremolo'), device('jd-autopan')];
  inserts[1].automation = { width: { shape: 'linear', points: [[0, 100], [960, 125]] } };
  inserts[2].range = [240, 960];
  inserts[3].enabled = false;
  p.tracks[0].plugins = inserts;
  p.suite = { ...blank(), master: [device('jd-clipper', 'Soft Drive')] };
  const snap = JSON.parse(JSON.stringify(vocalToProduction(p))) as ReturnType<typeof vocalToProduction>;
  const strip = snap.mixerChannels.find(ch => ch.id === snap.playlistTracks[0].mixerInsert);
  assert.deepEqual(strip?.jdRack, inserts);
  assert.deepEqual(snap.mixerChannels[0].jdSuite, p.suite);
  const original = structuredClone(p);
  original.tracks[0].plugins = [];
  original.suite = blank();
  const restored = productionToVocal(snap, original);
  assert.deepEqual(restored.tracks[0].plugins, inserts);
  assert.deepEqual(restored.suite, p.suite);
});

test('linked insert presets retain stereo PCM through the editor WAV encoder', async () => {
  const p = example();
  const inserts = [
    device('jd-clipper', 'Soft Drive'), device('jd-stereo', 'Wide'),
    device('jd-tremolo', 'Deep Pulse'), device('jd-autopan', 'Full Sweep'),
    device('jd-eq', 'Vocal Clarity'), device('jd-compressor', 'Smooth Lead'),
    device('jd-transient', 'Soft Pick'), device('jd-dynamic-eq', 'Low Mid Control'),
    device('jd-formant', 'Light Resonance'), device('jd-vocal-transformer', 'Dark Lead'),
    device('jd-vocal-rider', 'Rap Control'), device('jd-doubler', 'Natural Double'),
    device('jd-channel-strip', 'Vocal Focus'), device('jd-multiband', 'Bass Control'),
    device('jd-gate', 'Vocal Pause'), device('jd-saturator', 'Warm Touch'),
  ];
  inserts[1].automation = { width: { shape: 'linear', points: [[0, 100], [480, 145]] } };
  inserts[2].range = [50, 180];
  p.tracks[0].plugins = inserts;
  const snapshot = JSON.parse(JSON.stringify(vocalToProduction(p))) as ReturnType<typeof vocalToProduction>;
  const linked = snapshot.mixerChannels.find(ch => ch.id === snapshot.playlistTracks[0].mixerInsert)?.jdRack;
  assert.ok(linked);
  for (const sampleRate of [44100, 48000, 96000]) {
    const length = Math.floor(sampleRate / 8);
    const render = async (rack: Device[]) => {
      // Automation updates runtime parameters. Keep both project snapshots untouched.
      const processors = structuredClone(rack).map(d => new Processor(d, sampleRate, new TempoMap(p.bpm)));
      const channels = [new Float32Array(length), new Float32Array(length)];
      const delay = rackDelay(rack, sampleRate);
      for (let i = 0; i < length + delay; i++) {
        const t = i / sampleRate;
        let l = 0.28 * Math.sin(2 * Math.PI * 440 * t);
        let r = 0.19 * Math.cos(2 * Math.PI * 330 * t);
        if (i >= length) l = r = 0;
        let offset = 0;
        for (const fx of processors) {
          fx.run(l, r, t - offset / sampleRate);
          offset += latency(fx.d, sampleRate);
          l = fx.l;
          r = fx.r;
        }
        assert.ok(Number.isFinite(l) && Number.isFinite(r));
        if (i >= delay) {
          channels[0][i - delay] = l;
          channels[1][i - delay] = r;
        }
      }
      const wav = encodeStereoWav({ length, sampleRate, getChannelData: ch => channels[ch] });
      return new Uint8Array(await wav.arrayBuffer());
    };
    const source = await render(inserts);
    const saved = await render(linked);
    const dry = await render([]);
    assert.equal(new DataView(saved.buffer).getUint32(24, true), sampleRate);
    assert.equal(saved.length, 44 + length * 4);
    assert.ok(saved.subarray(44).some(byte => byte !== 0));
    assert.ok(saved.some((byte, i) => byte !== dry[i]));
    assert.deepEqual(saved, source);
  }
});

test('linked classic slots preserve order and reserve space under the 16 slot cap',()=>{
  const p=example();
  const classic={id:'vocal-de-esser',enabled:true} as const;
  const a=device('jd-declick'),b=device('jd-breath');
  p.tracks[0].plugins=[a,classic,b];
  const snap=vocalToProduction(p);
  const channel=snap.mixerChannels.find(ch=>ch.jdSourceId===p.tracks[0].id)!;
  assert.equal(channel.jdClassicSlots,1);
  assert.deepEqual(productionToVocal(snap,p).tracks[0].plugins,[a,classic,b]);
  channel.jdRack=Array.from({length:16},()=>device('jd-filter'));
  assert.throws(()=>productionToVocal(snap,p),/16 slots/);
});

test('Shared key has a single label, blocks indirect cycles and detaches when ungrouped',()=>{
  const p=example();
  p.tracks.push(track('Backing',2,'Flat'),track('Bus',3,'Flat'));
  const snap=vocalToProduction(p);
  const [a,b,c,d]=snap.playlistTracks;
  const originalInsert=c.mixerInsert;
  c.mixerInsert=a.mixerInsert;
  const strip=(id:number)=>snap.mixerChannels.find(ch=>ch.id===id)!;
  delete strip(a.mixerInsert).jdSourceId;
  const key='insert:'+a.mixerInsert;
  strip(b.mixerInsert).jdRack=[{...device('jd-compressor'),sidechain:key}];
  strip(d.mixerInsert).jdRack=[{...device('jd-compressor'),sidechain:p.tracks[1].id}];
  const mapped=productionToVocal(snap,p);
  assert.equal(vocalDetectors(mapped).get(key),'Lead + Backing');
  for(const t of [mapped.tracks[0],mapped.tracks[2]]) {
    assert.equal(vocalKeys(mapped.tracks,t.id).size,0);
  }
  assert.deepEqual([...vocalKeys(mapped.tracks,mapped.tracks[1].id)],[key]);
  const restored=vocalToProduction(JSON.parse(JSON.stringify(mapped)));
  assert.equal(restored.playlistTracks[0].mixerInsert,restored.playlistTracks[2].mixerInsert);
  c.mixerInsert=originalInsert;
  const split=productionToVocal(snap,mapped);
  assert.ok(split.tracks.every(t=>!t.sharedSource));
  assert.equal(vocalDetectors(split).size,4);
  assert.deepEqual(split.tracks[1].plugins,[{...strip(b.mixerInsert).jdRack![0],sidechain:p.tracks[0].id}]);
});

test('Audio and MIDI share a detector with no pre-existing folder or stack',()=>{
  const p=example(),snap=vocalToProduction(p);
  const [a,b]=snap.playlistTracks;
  const strip=snap.mixerChannels.find(ch=>ch.id===a.mixerInsert)!;
  delete strip.jdSourceId;
  const key='insert:'+strip.id;
  const midi={...a,id:80,vocalTrackId:undefined};
  snap.playlistTracks.push(midi);
  snap.playlistClips.push({type:'pattern',midi:{},name:'Keys',trackId:midi.id,startBar:1,lengthBars:1,id:'m',color:a.color});
  snap.pianoRollNotes.push({id:'n',pitch:60,midiClipId:'m',startStep:0,durationSteps:2,velocity:1,pan:0,release:.5,pitchFine:0,cutoff:.5,resonance:0,color:a.color});
  snap.mixerChannels.find(ch=>ch.id===b.mixerInsert)!.jdRack=[{...device('jd-compressor'),sidechain:key}];
  const linked=productionToVocal(snap,p);
  linked.midiOverlays=captureMidiOverlays(snap);
  assert.equal(linked.midiOverlays[0].stackSource,key);
  assert.equal(vocalDetectors(linked).get(key),'Lead + Keys');
  assert.equal(vocalKeys(linked.tracks,linked.tracks[0].id,linked.midiOverlays).has(key),false);
  assert.ok(vocalKeys(linked.tracks,linked.tracks[1].id,linked.midiOverlays).has(key));
});
