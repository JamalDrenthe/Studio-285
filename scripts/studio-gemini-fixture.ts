import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {cipher,seal,type GeminiEnv} from '../server-support/studioGeminiVault';
export const fixtureKey='AQ.'+'k'.repeat(30);
const secret=btoa('h'.repeat(32));
export async function makeFixture(uid?:string){
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../cloudflare/studio-gemini-vault/0001_vault.sql',import.meta.url),'utf8'));
  const env:GeminiEnv={STUDIO_PERSONAL_GEMINI:'true',STUDIO_GEMINI_VAULT_KEY:secret,STUDIO_GEMINI_VAULT:{
    prepare:(sql:string)=>{
      const statement=sqlite.prepare(sql);
      let bound:(string|number)[]=[];
      const ref={
        bind:(...values:(string|number)[])=>{bound=values;return ref;},
        first:async<T>()=>(statement.get(...bound) as T|undefined)??null,
        run:async()=>({success:true,meta:{changes:Number(statement.run(...bound).changes)}}),
      };
      return ref;
    }
  }};
  if(uid)sqlite.prepare('INSERT INTO studio_gemini_keys(uid,sealed) VALUES(?,?)').run(uid,await seal((await cipher(secret))!,uid,fixtureKey));
  return {env,sqlite};
}
