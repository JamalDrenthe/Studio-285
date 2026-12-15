import { getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { collection, collectionGroup, doc, documentId, getDoc, getDocs, getFirestore, limit, orderBy, query, serverTimestamp, startAfter, Timestamp, writeBatch, type QueryDocumentSnapshot } from 'firebase/firestore/lite';
import {initialMembership,isStudioPlan,validateMembership,type Membership,type StudioPlan} from './studioMembership';

const db = () => getFirestore(getApp());
const ent = (uid:string) => doc(db(),'studioUsers',uid,'access','membership');
const owner = (expected:string) => {
  const account = getAuth(getApp()).currentUser;
  if (!account || account.uid!==expected || account.email!=='info@jamaldrenthe.com' || !account.emailVerified) throw Error('Beheer vereist de geverifieerde eigenaar.');
  return account;
};
const dataText = (value:unknown) => typeof value==='string' ? value : '';
const readMembership = (data?:Record<string,unknown>):Membership => {
  if (!data) return {...initialMembership};
  return {
    decision: data.decision==='approved'||data.decision==='rejected' ? data.decision : 'pending',
    plan:isStudioPlan(data.plan)?data.plan:null,
    subscription:data.subscription==='active'||data.subscription==='suspended'?data.subscription:'none',
    expiresAt:data.expiresAt instanceof Timestamp ? data.expiresAt.toMillis() : null,
  };
};
export type AdminMember = {
  uid:string; username:string; name:string; email:string; artist:string; notes:string; requested:StudioPlan|null;
  createdAt:number|null; phone:string; billingType:string; company:string; country:string; role:string; membership:Membership;
};
export type AdminCursor = QueryDocumentSnapshot;
export async function listAdminMembers(expected:string, after?:AdminCursor) {
  owner(expected);
  const size=20;
  const result=await getDocs(query(collectionGroup(db(),'profile'),orderBy(documentId()),...(after?[startAfter(after)]:[]),limit(size)));
  const records = await Promise.all(result.docs.flatMap(snapshot => {
    const path = snapshot.ref.path.split('/');
    if (path.length!==4 || path[0]!=='studioUsers' || snapshot.id!=='account') return [];
    return [(async ():Promise<AdminMember> => {
      const row=snapshot.data();
      const membership=await getDoc(ent(path[1]));
      return {uid:path[1],username:dataText(row.username),name:[row.firstName,row.lastName].map(dataText).filter(Boolean).join(' '),
        email:dataText(row.email),artist:dataText(row.artistName),notes:dataText(row.notes),phone:dataText(row.phone),
        billingType:dataText(row.billingType),company:dataText(row.company),country:dataText(row.country),role:dataText(row.role),requested:isStudioPlan(row.plan)?row.plan:null,
        createdAt:row.createdAt instanceof Timestamp ? row.createdAt.toMillis() : null,membership:readMembership(membership.data())};
    })()];
  }));
  owner(expected);
  return {records,next:result.docs.length===size?result.docs.at(-1):undefined};
}
export async function myMembership(expected:string) {
  const check=()=>{if(getAuth(getApp()).currentUser?.uid!==expected)throw Error('Studio account gewijzigd.');};
  check();
  const result=await getDoc(ent(expected));
  check();
  return readMembership(result.data());
}
export type AuditRow = {id:string; at:number|null; membership:Membership};
export async function listMembershipHistory(expected:string, uid:string):Promise<AuditRow[]> {
  owner(expected);
  const rows=await getDocs(query(collection(db(),'studioUsers',uid,'membershipHistory'),orderBy('updatedAt','desc'),limit(15)));
  owner(expected);
  return rows.docs.map(item=>({id:item.id,at:item.data().updatedAt instanceof Timestamp?item.data().updatedAt.toMillis():null,membership:readMembership(item.data())}));
}
export async function saveMembership(expected:string, uid:string, m:Membership) {
  owner(expected);
  validateMembership(m);
  const audit=doc(collection(db(),'studioUsers',uid,'membershipHistory'));
  const entry={...m,expiresAt:m.expiresAt===null?null:Timestamp.fromMillis(m.expiresAt),updatedAt:serverTimestamp(),updatedBy:expected,auditId:audit.id};
  const batch=writeBatch(db());
  batch.set(ent(uid),entry);
  batch.set(audit,entry);
  await batch.commit();
  owner(expected);
}
