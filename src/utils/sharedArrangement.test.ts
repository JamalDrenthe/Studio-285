import { blank, device } from '../suite/spec';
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
