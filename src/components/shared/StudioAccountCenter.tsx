import { uiEn, accountEn as labels } from '../../i18n/en';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { inclusiveDate,studioPlans,subscriptionStatus,type Membership } from '../../firebase/studioMembership';
import { Cloud, LogIn, ShieldCheck, UserRound } from 'lucide-react';
import type { StudioAccount, StudioAdmin } from '../../firebase/studioCloud';

const StudioAdminDashboard = lazy(async () => ({default:(await import('./StudioAdminDashboard')).StudioAdminDashboard}));
type CloudModule = typeof import('../../firebase/studioCloud');
const button = 'inline-flex min-h-9 items-center gap-2 rounded-lg border border-white/15 px-3 py-1.5 text-slate-100 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-50';

function AccountDetails({ account, cloud, signOut, busy }: { account: StudioAccount; cloud: CloudModule; signOut: () => void; busy: boolean }) {
  const [admin, setAdmin] = useState<StudioAdmin | null>(null);
  const [access, setAccess] = useState<'checking' | 'member' | 'owner' | 'unavailable'>('checking');
  const [section, setSection] = useState<'account' | 'admin'>('account');
  const [presetCount, setPresetCount] = useState<number | null>(null);
  const [presetsUnavailable, setPresetsUnavailable] = useState(false);
  const [membership,setMembership]=useState<Membership | null>(null);
  const [check, setCheck] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const active = () => !controller.signal.aborted;
    setAdmin(null);
    setMembership(null);
    setAccess('checking');
    setPresetCount(null);
    setPresetsUnavailable(false);
    void cloud.checkStudioAdmin(account.uid, controller.signal).then(result => {
      if (!active()) return;
      setAdmin(result);
      setAccess(result ? 'owner' : 'member');
      if (!result) void import('../../firebase/studioAdminDirectory').then(module=>module.myMembership(account.uid)).then(value=>{if(active())setMembership(value);}).catch(()=>{});
    }).catch(() => { if (active()) setAccess('unavailable'); });
    void cloud.listMixPresets().then(result => {
      if (active()) setPresetCount(result.length);
    }).catch(() => { if (active()) setPresetsUnavailable(true); });
    return () => controller.abort();
  }, [account.uid, cloud, check]);

  const handle = account.email?.endsWith('@users.studio285.app') ? account.email.split('@')[0] : null;
  const username = account.displayName === handle ? account.displayName : handle;
  const presetStatus = presetCount !== null ? labels.connected : presetsUnavailable ? labels.offline : labels.checking;
  return <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
      <div className="min-w-0">
        <p className="font-semibold">{username ? '@' + username : account.displayName || 'Studio account'}</p>
        <p className="break-all text-slate-300">{username ? 'Studio 285' : account.email}</p>
      </div>
      <button type="button" className={button} disabled={busy} onClick={signOut}>{labels.signOut}</button>
    </div>
    <nav aria-label={labels.navigation} className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={section === 'account'} className={button} onClick={() => setSection('account')}>{labels.account}</button>
      {admin && <button type="button" aria-pressed={section === 'admin'} className={button} onClick={() => setSection('admin')}><ShieldCheck size={16}/> {labels.admin}</button>}
    </nav>
    {section === 'admin' && admin ? (
      <Suspense fallback={<p role="status">{labels.loading}</p>}><StudioAdminDashboard ownerUid={account.uid}/></Suspense>
    ) : (
      <section aria-label={labels.account} className="mt-4 space-y-2">
        <p>{labels.role} {access === 'owner' ? labels.owner : access === 'member' ? (membership?.decision==='approved'?labels.member:'Studio account') : access === 'checking' ? labels.checking : labels.unverified}</p>
        {access==='member'&&<p>{membership?<>{labels.application} {labels.decision[membership.decision]}. {labels.subscription} {labels.status[subscriptionStatus(membership)]}{membership.plan?' · '+studioPlans[membership.plan].name:''}{membership.expiresAt?' · '+labels.expires+' '+inclusiveDate(membership.expiresAt):''}.</>:labels.unknown}</p>}
        <p className="flex items-center gap-2"><Cloud size={16}/> {labels.presets} {presetStatus}{presetCount !== null ? ' · ' + presetCount + ' '+labels.recent : ''}</p>
        <a className={button} href="https://studio285.jamaldrenthe.com/account.html">{labels.drive}</a>
        <p className="text-slate-400">{labels.local}</p>
        <p><strong>{labels.backup} · Off</strong> {access==='owner'?labels.manual:access==='member'?labels.restricted:labels.unverified}</p>
        {access === 'unavailable' && <button type="button" className={button} onClick={() => setCheck(c => c + 1)}>{labels.retry}</button>}
      </section>
    )}
  </>;
}

export function StudioAccountCenter({ compact = false }: { compact?: boolean } = {}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [cloud, setCloud] = useState<CloudModule | null>(null);
  const [account, setAccount] = useState<StudioAccount | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!cloud) return;
    return cloud.watchStudioAccount(setAccount);
  }, [cloud]);

  async function open() {
    dialog.current?.showModal();
    setVisible(true);
    setMessage('');
    if (!cloud) {
      try { setCloud(await import('../../firebase/studioCloud')); }
      catch { setMessage(labels.unavailable); }
    }
  }

  async function authenticate(signIn: boolean) {
    if (!cloud || busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (signIn) await cloud.signInStudio();
      else await cloud.signOutStudio();
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
      setMessage(code === 'auth/popup-blocked' ? labels.popup : labels.failed);
    } finally { setBusy(false); }
  }

  return <>
    <button type="button" aria-label={labels.title} title={labels.title} onClick={() => void open()} className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-cyan-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300"><UserRound size={compact ? 16 : 13} aria-hidden="true"/>{!compact && " Account"}</button>
    <dialog ref={dialog} onClose={() => setVisible(false)} onKeyDown={event => event.stopPropagation()} aria-labelledby="studio-account-title" className="m-auto max-h-[85dvh] w-[min(94vw,64rem)] overflow-auto rounded-2xl border border-white/15 bg-[#111827] p-5 text-sm text-slate-100 backdrop:bg-black/70">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id="studio-account-title" className="text-lg font-semibold">{labels.title}</h2>
        <form method="dialog"><button className={button}>{uiEn.close}</button></form>
      </div>
      {visible && account === undefined && !message && <p role="status">{labels.verifying}</p>}
      {visible && account === null && <div className="space-y-3">
        <p className="text-slate-300">{labels.signInHelp}</p>
        <p><strong>{labels.backup} · Off</strong> {labels.guest}</p>
        <a className={button} href="https://studio285.jamaldrenthe.com/inloggen.html">{labels.username}</a>
        <button type="button" disabled={!cloud || busy} className={button} onClick={() => void authenticate(true)}><LogIn size={16}/> {labels.google}</button>
      </div>}
      {visible && account && cloud && <AccountDetails key={account.uid} account={account} cloud={cloud} signOut={() => void authenticate(false)} busy={busy}/>}
      {message && <p role="status" className="mt-3 text-cyan-200">{message}</p>}
    </dialog>
  </>;
}
