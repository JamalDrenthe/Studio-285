import {test} from 'node:test';
import assert from 'node:assert/strict';
import {indexSpliceSamples} from '../src/utils/spliceSamples.ts';
function file(path, size=1) {
  return {name:path.split('/').at(-1),webkitRelativePath:path,size};
}
test('indexes audio, retains separate pack paths, deduplicates paths and sorts naturally',()=>{
  const results=indexSpliceSamples([
    file('Splice/Sounds/Pack 10/kick_2.wav'), file('Splice/Sounds/Pack 2/kick_2.wav'),
    file('Splice/Sounds/Pack 2/kick_2.wav'),file('Splice/Sounds/Pack 2/kick_12.wav'),
    file('Splice/Sounds/Pack 2/license.pdf'),file('Splice/Sounds/Pack 2/empty.wav',0),
  ]);
  assert.deepEqual(results.map(x=>[x.pack,x.file.name]),[['Pack 2','kick_2.wav'],['Pack 2','kick_12.wav'],['Pack 10','kick_2.wav']]);
});
test('filename tags are hints and unknown BPM or key are not invented',()=>{
  const results=indexSpliceSamples([file('Splice/Pack/01_loop_120BPM_F#_minor.WAV'),
    file('Splice/Pack/02_one-shot.wav'),file('Splice/Pack/03_900bpm.wav')]);
  assert.deepEqual(results.map(x=>[x.kind,x.bpm,x.key]),[['Loop',120,'F# minor'],['One shot',null,null],['Unspecified',null,null]]);
});

test('indexes the selected pack root and recognizes tags in loose files', () => {
  const results = indexSpliceSamples([
    file('My pack/kick.wav'),
    file('voice_loop_98bpm_D_major.wav'),
  ]);
  assert.equal(results.find(x => x.name === 'kick.wav').pack, 'My pack');
  const loose = results.find(x => x.name === 'voice_loop_98bpm_D_major.wav');
  assert.deepEqual([loose.pack, loose.kind, loose.bpm, loose.key], ['Loose samples', 'Loop', 98, 'D major']);
});
