import { useEffect, useState, type FormEvent } from 'react';
import { listAdminMembers,listMembershipHistory,saveMembership,type AdminMember,type AdminCursor,type AuditRow } from '../../firebase/studioAdminDirectory';
import { decisionLabel,inclusiveDate,statusLabel,studioExpiry,studioPlans,subscriptionStatus,type Membership } from '../../firebase/studioMembership';

const control='min-h-10 rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-300';
const surface='rounded-xl border border-white/10 bg-white/5 p-3';
const dateText=(value:number|null)=>value===null?'Onbekend':new Date(value).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'medium',timeStyle:'short'});
type Filter='all'|'pending'|'approved'|'rejected'|'active'|'expired'|'suspended';

function EditMember({member,ownerUid,onSaved}:{member:AdminMember;ownerUid:string;onSaved:(m:Membership)=>void}) {
  const [decision,setDecision]=useState(member.membership.decision);
  const [subscription,setSubscription]=useState(member.membership.subscription);
  const [plan,setPlan]=useState(member.membership.plan||member.requested||'starter');
  const [day,setDay]=useState(inclusiveDate(member.membership.expiresAt));
  const [history,setHistory]=useState<AuditRow[]|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);setMessage('');
    try {
      const current:Membership=subscription==='none'||decision!=='approved'
        ?{decision,subscription:'none',plan:null,expiresAt:null}
        :{decision,subscription,plan,expiresAt:studioExpiry(day)};
      await saveMembership(ownerUid,member.uid,current);
      onSaved(current);
      setMessage('Opgeslagen. Er is geen betaling verwerkt of bericht verstuurd.');
      setHistory(null);
    } catch (e) {setMessage(e instanceof Error && !('code' in e)?e.message:'Niet opgeslagen. Controleer je verbinding en probeer opnieuw.');}
    finally {setBusy(false);}
  }
  return <section aria-label="Gebruiker beheren" className={surface+' min-w-0 space-y-3'}>
    <header>
      <h4 className="font-semibold">{member.name||member.username} <span className="font-normal text-cyan-200">@{member.username}</span></h4>
      <p className="break-all text-slate-300">{member.email}{member.artist?' · '+member.artist:''}</p>
    </header>
    <dl className="grid gap-2 sm:grid-cols-2">
      <div><dt className="text-slate-400">Aangevraagd pakket</dt><dd>{member.requested?studioPlans[member.requested].name:'Onbekend'}</dd></div>
      <div><dt className="text-slate-400">Aanvraag ontvangen</dt><dd>{dateText(member.createdAt)}</dd></div>
    </dl>
    <details className="text-slate-300"><summary className="cursor-pointer">Aanvraagdetails</summary>
      <dl className="mt-2 grid gap-2 sm:grid-cols-2">
        {[[ 'Telefoon',member.phone],['Land',member.country],['Accounttype',member.billingType==='business'?'Zakelijk':member.billingType==='personal'?'Particulier':''],['Bedrijf',member.company],['Rol',member.role]].filter(([,value])=>value).map(([field,value])=><div key={field}><dt className="text-slate-400">{field}</dt><dd className="break-all">{value}</dd></div>)}
      </dl>
    </details>
    {member.notes&&<p className="whitespace-pre-wrap break-words text-slate-300"><strong>Toelichting:</strong> {member.notes}</p>}
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1">Aanvraagstatus<select className={control} value={decision} onChange={e=>{const value=e.target.value as Membership['decision'];setDecision(value);if(value!=='approved')setSubscription('none');}}><option value="pending">In afwachting</option><option value="approved">Goedgekeurd</option><option value="rejected">Afgewezen</option></select></label>
        <label className="grid gap-1">Abonnement<select disabled={decision!=='approved'} className={control} value={subscription} onChange={e=>setSubscription(e.target.value as Membership['subscription'])}><option value="none">Geen abonnement</option><option value="active">Actief</option><option value="suspended">Gepauzeerd</option></select></label>
        {decision==='approved'&&subscription!=='none'&&<>
          <label className="grid gap-1">Pakket<select className={control} value={plan} onChange={e=>setPlan(e.target.value as typeof plan)}>{Object.entries(studioPlans).map(([id,tier])=><option key={id} value={id}>{tier.name} · €{tier.monthlyEuro} per maand</option>)}</select></label>
          <label className="grid gap-1">Geldig tot en met<input className={control} type="date" required value={day} onChange={e=>setDay(e.target.value)}/></label>
        </>}
      </fieldset>
      <div className="flex flex-wrap gap-2"><button className={control} disabled={busy}>Wijzigingen opslaan</button>
        <button className={control} type="button" onClick={()=>{void listMembershipHistory(ownerUid,member.uid).then(setHistory).catch(()=>setMessage('De wijzigingsgeschiedenis is niet beschikbaar.'));}}>Geschiedenis ophalen</button></div>
      <p role="status" className="text-cyan-200">{message}</p>
    </form>
    {history&&<section aria-label="Wijzigingsgeschiedenis"><h5 className="font-medium">Laatste 15 wijzigingen</h5>
      {history.length?<ul className="space-y-1 text-slate-300">{history.map(({id,at,membership:m})=><li key={id}>{dateText(at)} · {decisionLabel[m.decision]} · {m.subscription==='none'?'Geen abonnement':statusLabel[m.subscription]}{m.plan?' · '+studioPlans[m.plan].name:''}{m.expiresAt?' · t/m '+inclusiveDate(m.expiresAt):''}</li>)}</ul>:<p className="text-slate-400">Nog geen wijzigingen.</p>}
    </section>}
  </section>;
}
export function StudioAdminDashboard({ ownerUid }: { ownerUid:string }) {
  const [members,setMembers]=useState<AdminMember[]>([]);
  const [next,setNext]=useState<AdminCursor>();
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState(false);
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState<Filter>('all');
  const [selected,setSelected]=useState('');
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let current=true;
    setBusy(true);setError(false);
    void listAdminMembers(ownerUid).then(result=>{if(current){setMembers(result.records);setNext(result.next);setBusy(false);}}).catch(()=>{if(current){setError(true);setBusy(false);}});
    return ()=>{current=false;};
  },[ownerUid,refresh]);
  async function loadMore() {
    if (!next||busy) return;
    setBusy(true);setError(false);
    try {const result=await listAdminMembers(ownerUid,next);setMembers(old=>[...old,...result.records]);setNext(result.next);}
    catch {setError(true);}
    finally {setBusy(false);}
  }
  const visible=members.filter(m=>(filter==='all'||filter===m.membership.decision||filter===subscriptionStatus(m.membership))&&
    [m.username,m.email,m.name,m.artist].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const active=members.find(m=>m.uid===selected);
  return <section aria-label="Beheerdashboard" className="mt-4 space-y-3">
    <header><h3 className="text-base font-semibold">Beheerdashboard</h3><p className="text-slate-300">Beheer aanmeldingen en abonnementen. Alleen toegankelijk voor de geverifieerde eigenaar.</p></header>
    <dl aria-label="Overzicht van geladen gebruikers" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {[['Geladen',members.length],['In afwachting',members.filter(m=>m.membership.decision==='pending').length],['Actief',members.filter(m=>subscriptionStatus(m.membership)==='active').length],['Verlopen',members.filter(m=>subscriptionStatus(m.membership)==='expired').length]].map(([label,count])=><div key={label} className={surface}><dt className="text-slate-300">{label}</dt><dd className="text-lg font-semibold text-cyan-200">{count}</dd></div>)}
    </dl>
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid min-w-0 flex-1 gap-1">Zoeken in geladen gebruikers<input className={control} type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Naam, gebruikersnaam of e-mailadres"/></label>
      <label className="grid gap-1">Filter<select className={control} value={filter} onChange={e=>setFilter(e.target.value as Filter)}><option value="all">Alle statussen</option>{Object.entries({...decisionLabel,active:'Actief',expired:'Verlopen',suspended:'Gepauzeerd'}).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
      <button type="button" className={control} disabled={busy} onClick={()=>setRefresh(c=>c+1)}>Vernieuwen</button>
    </div>
    <div role="status">{busy?'Gegevens laden…':error?'Gebruikers konden niet worden geladen. Probeer opnieuw.':visible.length+' zichtbaar'}</div>
    <ul className="grid gap-2 sm:grid-cols-2" aria-label="Gebruikers">
      {visible.map(m=><li key={m.uid}><button type="button" aria-pressed={selected===m.uid} onClick={()=>setSelected(m.uid)} className={control+' block w-full break-words text-left aria-pressed:border-cyan-300'}>
        <strong>{m.name||m.username}</strong> · @{m.username}<br/><span className="text-slate-300">{decisionLabel[m.membership.decision]} · {statusLabel[subscriptionStatus(m.membership)]}{m.membership.plan?' · '+studioPlans[m.membership.plan].name:''}{m.membership.expiresAt?' · t/m '+inclusiveDate(m.membership.expiresAt):''}</span>
      </button></li>)}
    </ul>
    {next&&<button type="button" className={control} disabled={busy} onClick={()=>void loadMore()}>Meer gebruikers laden</button>}
    {active&&<EditMember key={active.uid+':'+refresh} member={active} ownerUid={ownerUid} onSaved={membership=>setMembers(list=>list.map(m=>m.uid===active.uid?{...m,membership}:m))}/>}
  </section>;
}
