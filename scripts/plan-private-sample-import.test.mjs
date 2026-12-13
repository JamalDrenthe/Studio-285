import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {planImport} from './plan-private-sample-import.mjs';

function wav(){
 const b=Buffer.alloc(48);
 b.write('RIFF',0);b.write('WAVE',8);
 return b;
}
test('records grouping and byte counts, id remains stable and follows name plus data',async()=>{
 const root=await mkdtemp(join(tmpdir(),'studio-catalog-'));
 await mkdir(join(root,'Pack A'));await mkdir(join(root,'Pack B'));
 const a=join(root,'Pack A','Loop.wav'),b=join(root,'Pack B','Loop.wav');
 await writeFile(a,wav());await writeFile(b,wav());await writeFile(join(root,'metadata.txt'),'not audio');
 const first=await planImport(root), second=await planImport(root);
 assert.deepEqual(first,second);
 assert.equal(first.packs,2);assert.equal(first.totalBytes,96);
 assert.notEqual(first.entries[0].id,first.entries[1].id);
 const changed=wav();changed[46]=5;await writeFile(a,changed);
 assert.notEqual((await planImport(root)).entries[0].id,first.entries[0].id);
});
test('refuses a renamed non-audio file instead of queuing it',async()=>{
 const root=await mkdtemp(join(tmpdir(),'studio-catalog-reject-'));
 await writeFile(join(root,'Fake.wav'),Buffer.alloc(70));
 await assert.rejects(planImport(root),/audio container/);
});
