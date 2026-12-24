// Canonical member backup entitlements are read using the signed-in user's
// Firebase bearer, so the existing Firestore rules also enforce UID ownership.
type Field={stringValue?:string;integerValue?:string;timestampValue?:string;booleanValue?:boolean};
type Document={fields?:Record<string,Field>};
type Result={success:boolean;meta?:{changes?:number}};
type Statement={bind(...values:(number|string)[]):Statement;run():Promise<Result>;first<T>():Promise<T|null>};
export type BackupLedger={prepare(sql:string):Statement};
export type MemberBackupEnv={STUDIO_MEMBER_BACKUPS_ENABLED?:string;STUDIO_MEMBER_BACKUP_MAX_BYTES?:string;STUDIO_MIX_BUDGET?:BackupLedger};
export type BackupAccess={active:boolean;quota:number};
type Fetcher=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>;
const project='jd-studio-285',maxAccountBytes=1_000_000_000_000;
const ownId=/^[A-Za-z0-9_-]{1,128}$/;
export function globalBackupCap(env:MemberBackupEnv){
 const value=Number(env.STUDIO_MEMBER_BACKUP_MAX_BYTES);
 return /^\d+$/.test(env.STUDIO_MEMBER_BACKUP_MAX_BYTES??'')&&Number.isSafeInteger(value)&&value>0&&value<=maxAccountBytes?value:0;
}
async function document(uid:string,name:'membership'|'addons',authorization:string,send:Fetcher):Promise<Document|null>{
 if(!ownId.test(uid))throw Error('Invalid studio UID');
 const path='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents/studioUsers/'+encodeURIComponent(uid)+'/access/'+name;
 const response=await send(path,{headers:{Authorization:authorization,Accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(response.status===404||response.status===403)return null;
 if(!response.ok)throw Error('Membership verification unavailable');
 return await response.json() as Document;
}
export async function readBackupAccess(uid:string,authorization:string,send:Fetcher=fetch):Promise<BackupAccess>{
 const [membership,addon]=await Promise.all([document(uid,'membership',authorization,send),document(uid,'addons',authorization,send)]);
 const m=membership?.fields??{},a=addon?.fields??{};
 const bytes=Number(a.backupBytes?.integerValue??'0');
 const quota=Number.isSafeInteger(bytes)&&bytes>0&&bytes<=maxAccountBytes&&a.schema?.integerValue==='1'?bytes:0;
 const plan=m.plan?.stringValue,expires=Date.parse(m.expiresAt?.timestampValue??'');
 const active=m.decision?.stringValue==='approved'&&m.subscription?.stringValue==='active'&&['starter','pro','studio'].includes(plan??'')&&Number.isFinite(expires)&&expires>Date.now();
 return {active,quota};
}
// The INSERT and both quota predicates are a single SQLite write statement,
// serialized by D1. Reserved and confirmed objects both count against limits.
export async function reserveBackup(db:BackupLedger,owner:string,id:string,bytes:number,cap:number,globalCap:number){
 if(!/^[a-f0-9]{64}$/.test(owner)||!Number.isSafeInteger(bytes)||bytes<=0||bytes>cap||bytes>globalCap)return false;
 const result=await db.prepare(`INSERT INTO studio_member_backup_objects(owner_key,object_id,bytes)
   SELECT ?,?,? WHERE
   COALESCE((SELECT SUM(bytes) FROM studio_member_backup_objects WHERE owner_key=?),0)+?<=?
   AND COALESCE((SELECT SUM(bytes) FROM studio_member_backup_objects),0)+?<=?`)
  .bind(owner,id,bytes,owner,bytes,cap,bytes,globalCap).run();
 if(!result.success)throw Error('Backup quota ledger unavailable');
 return result.meta?.changes===1;
}
export async function releaseBackup(db:BackupLedger,owner:string,id:string){
 const result=await db.prepare('DELETE FROM studio_member_backup_objects WHERE owner_key=? AND object_id=?').bind(owner,id).run();
 if(!result.success)throw Error('Backup quota release unavailable');
}
export async function backupUsage(db:BackupLedger,owner:string){
 const row=await db.prepare('SELECT COALESCE(SUM(bytes),0) AS bytes FROM studio_member_backup_objects WHERE owner_key=?').bind(owner).first<{bytes:number}>();
 const bytes=row?.bytes;
 if(typeof bytes!=='number'||!Number.isSafeInteger(bytes)||bytes<0)throw Error('Backup quota ledger unavailable');
 return bytes;
}
