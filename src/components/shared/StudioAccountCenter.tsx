import { uiEn } from '../../i18n/en';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { decisionLabel,inclusiveDate,statusLabel,studioPlans,subscriptionStatus,type Membership } from '../../firebase/studioMembership';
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
  const presetStatus = presetCount !== null ? 'Verbonden' : presetsUnavailable ? 'Niet bereikbaar' : 'Wordt gecontroleerd';
  return <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
      <div className="min-w-0">
        <p className="font-semibold">{username ? '@' + username : account.displayName || 'Studio account'}</p>
        <p className="break-all text-slate-300">{username ? 'Studio 285' : account.email}</p>
      </div>
      <button type="button" className={button} disabled={busy} onClick={signOut}>Uitloggen</button>
    </div>
    <nav aria-label="Accountcentrum navigatie" className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={section === 'account'} className={button} onClick={() => setSection('account')}>Mijn account</button>
      {admin && <button type="button" aria-pressed={section === 'admin'} className={button} onClick={() => setSection('admin')}><ShieldCheck size={16}/> Beheerdashboard</button>}
    </nav>
    {section === 'admin' && admin ? (
      <Suspense fallback={<p role="status">Beheer laden…</p>}><StudioAdminDashboard ownerUid={account.uid}/></Suspense>
    ) : (
      <section aria-label="Mijn account" className="mt-4 space-y-2">
        <p>Rol: {access === 'owner' ? 'Eigenaar' : access === 'member' ? (membership?.decision==='approved'?'Studiolid':'Studio account') : access === 'checking' ? 'Wordt gecontroleerd' : 'Niet bevestigd'}</p>
        {access==='member'&&<p>{membership?<>Aanvraag: {decisionLabel[membership.decision]}. Abonnement: {statusLabel[subscriptionStatus(membership)]}{membership.plan?' · '+studioPlans[membership.plan].name:''}{membership.expiresAt?' · geldig t/m '+inclusiveDate(membership.expiresAt):''}.</>:'Aanvraagstatus niet bevestigd.'}</p>}
        <p className="flex items-center gap-2"><Cloud size={16}/> Privéopslag voor mixerpresets: {presetStatus}{presetCount !== null ? ' · ' + presetCount + ' recente presets' : ''}</p>
        <a className={button} href="https://studio285.jamaldrenthe.com/account.html">Muziekdrive &amp; artiestennetwerk</a>
        <p className="text-slate-400">Projecten in Project Manager blijven in deze browser. Bekijk Cloud presets in de mixer om je opgeslagen presets te beheren.</p>
        {access === 'unavailable' && <button type="button" className={button} onClick={() => setCheck(c => c + 1)}>Beheerrechten opnieuw controleren</button>}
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
      catch { setMessage('Aanmelden is niet beschikbaar. Probeer het opnieuw.'); }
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
      setMessage(code === 'auth/popup-blocked' ? 'Sta het aanmeldvenster toe en probeer opnieuw.' : 'Deze aanmeldactie is niet gelukt. Probeer opnieuw.');
    } finally { setBusy(false); }
  }

  return <>
    <button type="button" aria-label="Accountcentrum" title="Accountcentrum" onClick={() => void open()} className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-cyan-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300"><UserRound size={compact ? 16 : 13} aria-hidden="true"/>{!compact && " Account"}</button>
    <dialog ref={dialog} onClose={() => setVisible(false)} onKeyDown={event => event.stopPropagation()} aria-labelledby="studio-account-title" className="m-auto max-h-[85dvh] w-[min(94vw,64rem)] overflow-auto rounded-2xl border border-white/15 bg-[#111827] p-5 text-sm text-slate-100 backdrop:bg-black/70">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id="studio-account-title" className="text-lg font-semibold">Accountcentrum</h2>
        <form method="dialog"><button className={button}>{uiEn.close}</button></form>
      </div>
      {visible && account === undefined && !message && <p role="status">Aanmelding controleren…</p>}
      {visible && account === null && <div className="space-y-3">
        <p className="text-slate-300">Log in om je privépresets op te halen. Zonder account kun je lokaal blijven werken.</p>
        <a className={button} href="https://studio285.jamaldrenthe.com/inloggen.html">Inloggen met gebruikersnaam</a>
        <button type="button" disabled={!cloud || busy} className={button} onClick={() => void authenticate(true)}><LogIn size={16}/> Inloggen met Google</button>
      </div>}
      {visible && account && cloud && <AccountDetails key={account.uid} account={account} cloud={cloud} signOut={() => void authenticate(false)} busy={busy}/>}
      {message && <p role="status" className="mt-3 text-cyan-200">{message}</p>}
    </dialog>
  </>;
}
