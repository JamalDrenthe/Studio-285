import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const pin=JSON.parse(readFileSync(new URL('../studio-hub.pin.json',import.meta.url),'utf8'));
if(pin.repository!=='https://github.com/JamalDrenthe/Studio-285-Hub.git'||!/^[a-f0-9]{40}$/.test(pin.commit))throw Error('Invalid Studio Hub source pin');
const dir=mkdtempSync(join(tmpdir(),'studio285-hub-'));
const run=(file,args)=>execFileSync(file,args,{cwd:dir,stdio:'inherit',env:{...process.env,VITE_STUDIO_HUB_EMULATOR:'false',GIT_TERMINAL_PROMPT:'0'}});
try{
 run('git',['init','-q']);
 run('git',['fetch','--depth=1',pin.repository,pin.commit]);
 run('git',['checkout','--detach','FETCH_HEAD']);
 const actual=execFileSync('git',['rev-parse','HEAD'],{cwd:dir,encoding:'utf8'}).trim();
 if(actual!==pin.commit)throw Error('Studio Hub source verification failed');
 run('bun',['install','--frozen-lockfile','--ignore-scripts']);
 run('bun',['run','lint']);
 run('bun',['run','build']);
 const source=join(dir,'dist'),html=readFileSync(join(source,'index.html'),'utf8');
 if(!html.includes('/hub/assets/')||existsSync(join(source,'assets','aistudio')))throw Error('Unsafe Studio Hub bundle');
 for(const name of readdirSync(source)){
   if(!['index.html','assets'].includes(name))throw Error('Unexpected public Studio Hub asset: '+name);
 }
 cpSync(source,resolve('dist','hub'),{recursive:true,errorOnExist:true,force:false});
 console.log('Bundled Studio Hub '+pin.commit+' at /hub/');
}finally{rmSync(dir,{recursive:true,force:true});}
