import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateKey} from '../audio/projectKey/estimate';
import {productionEvidence,vocalEvidence,automatic} from '../audio/projectKey/project';
import {defaultKey,validKey} from '../vocal/pitch/model';
import {session} from '../vocal/model';
import {createBlankArrangementSnapshot} from './projectStorage';
import {attachVocalTrackIds,productionToVocal,vocalToProduction} from '../vocal/sharedArrangement';
const evidence=(histogram:number[])=>({histogram,sources:1,missing:0,audio:false,midi:true});
test('weighted note-class evidence distinguishes stable major/minor and refuses silence, single note, triad and ambiguous distribution',()=>{
 const major=estimateKey(evidence([10,0,3,0,6,3,0,8,0,3,0,2]),'major');
 assert.equal(major.root,0);assert.equal(major.mode,'major');assert.ok(major.analysis!.confidence>0);assert.ok(validKey(major));
 const rotation=[10,0,3,6,0,3,0,8,3,0,2,0];
 const minor=estimateKey(evidence(rotation),'minor');
 assert.equal(minor.root,0);assert.equal(minor.mode,'minor');
 for(const hist of [Array(12).fill(0),Array(12).fill(1),[1,0,0,0,0,0,0,0,0,0,0,0],[1,0,0,0,1,0,0,1,0,0,0,0]])
   assert.equal(estimateKey(evidence(hist),'weak').mode,'chromatic');
});
test('MIDI extraction excludes muted/percussion notes, manual choice and estimate survive roundtrip',()=>{
 const p=session();
 p.midiOverlays=[{name:'Tonal',notes:[[60,0,100,0,1000],[62,0,100,0,500],[64,9,100,0,1000],[65,0,100,0,1000,1]]},{name:'Drums',notes:[[42,0,100,0,500]]}];
 const e=vocalEvidence(p);
 assert.ok(e.midi[0]>e.midi[2]);assert.equal(e.midi[4],0);assert.equal(e.midi[5],0);assert.equal(e.midi[6],0);
 p.pitchKey={...defaultKey,mode:'minor',root:3,locked:true,source:'Manual'};
 const snap=vocalToProduction(p);assert.deepEqual(snap.pitchKey,p.pitchKey);assert.deepEqual(productionToVocal(snap,p).pitchKey,p.pitchKey);
 assert.equal(automatic(p.pitchKey),false);
 const n=createBlankArrangementSnapshot();
 const native=productionEvidence(n);
 assert.deepEqual(native.midi,Array(12).fill(0));assert.equal(native.sources.length,0);
 const estimate=estimateKey(evidence([10,0,3,0,6,3,0,8,0,3,0,2]),'valid');
 const auto=productionToVocal(attachVocalTrackIds({...n,pitchKey:estimate},p.id),p);
 assert.deepEqual(auto.pitchKey,estimate);assert.deepEqual(JSON.parse(JSON.stringify(vocalToProduction(auto))).pitchKey,estimate);
});
