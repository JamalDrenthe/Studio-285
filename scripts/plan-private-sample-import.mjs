import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,readdir,stat,writeFile} from 'node:fs/promises';
import {dirname,extname,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

export const MAX_SAMPLE_BYTES=64*1024*1024;
export const MAX_IMPORT_BYTES=7_000_000_000;
const audioTypes=new Set(['.wav','.aif','.aiff']);

async function* files(dir) {
  for(const entry of await readdir(dir,{withFileTypes:true})){
    if(entry.isSymbolicLink()) continue;
    const path=join(dir,entry.name);
    if(entry.isDirectory()) yield* files(path);
    else if(entry.isFile()&&audioTypes.has(extname(entry.name).toLowerCase())) yield path;
  }
}
async function inspectFile(path) {
  const sha=createHash('sha256');let head=Buffer.alloc(0),bytes=0;
  for await (const chunk of createReadStream(path)) {
    sha.update(chunk);bytes+=chunk.length;
    if(head.length<12)head=Buffer.concat([head,chunk.subarray(0,12-head.length)]);
    if(bytes>MAX_SAMPLE_BYTES)throw Error('An audio file exceeds 64 MiB.');
  }
  const id=head.toString('ascii',0,4),kind=head.toString('ascii',8,12),ext=extname(path).toLowerCase();
  if(ext==='.wav' ? !(bytes>=44&&id==='RIFF'&&kind==='WAVE') : !(bytes>=54&&id==='FORM'&&['AIFF','AIFC'].includes(kind))) {
    throw Error('A file extension does not match the audio container.');
  }
  return {bytes,sha256:sha.digest('hex'),format:ext==='.wav'?'wav':'aiff'};
}
export async function planImport(source) {
  const root=resolve(source), entries=[], packs=new Set();let bytes=0;
  for await (const full of files(root)) {
    const path=relative(root,full).split(sep).join('/');
    const parts=path.split('/');
    const group=parts.length>1 ? parts[0] : 'Unsorted';
    const before=await stat(full);
    const info=await inspectFile(full);
    const after=await stat(full);
    if(before.size!==info.bytes||after.size!==info.bytes||before.mtimeMs!==after.mtimeMs)throw Error('A source audio file changed during planning.');
    bytes+=info.bytes;
    if(bytes>MAX_IMPORT_BYTES)throw Error('This import exceeds 7.00 GB.');
    packs.add(group);
    const id=createHash('sha256').update(path+'\0'+info.sha256).digest('hex');
    entries.push({path,pack:group,id,...info});
  }
  if(!entries.length)throw Error('No supported source audio was found.');
  entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  return {version:1,totalBytes:bytes,files:entries.length,packs:packs.size,entries};
}

async function main(){
  const [sourceArg,outputArg]=process.argv.slice(2);
  if(!sourceArg||!outputArg)throw Error('Pass the pack root and a new local manifest path.');
  const source=resolve(sourceArg), output=resolve(outputArg);
  const local=relative(source,output);
  if(local===''||(!local.startsWith('..'+sep)&&local!=='..'&&!/^([A-Za-z]:|[/\\])/.test(local)))throw Error('Manifest must stay outside the source directory.');
  const plan=await planImport(source);
  await mkdir(dirname(output),{recursive:true});
  await writeFile(output,JSON.stringify(plan,null,2),{flag:'wx'});
  console.log(JSON.stringify({files:plan.files,packs:plan.packs,bytes:plan.totalBytes,mode:'local only'}));
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
