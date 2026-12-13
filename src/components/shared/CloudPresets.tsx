import { useEffect, useRef, useState } from 'react';
import { applyMixPreset, captureMixPreset, type PresetKind } from '../../firebase/mixPreset';
import { useDawStore } from '../../store/useDawStore';
import type { StudioPreset } from '../../firebase/studioCloud';

type Cloud = typeof import('../../firebase/studioCloud');
type User = {uid:string; email:string|null};
const button = 'rounded border border-white/15 px-2 py-1 text-slate-200 hover:bg-white/10 disabled:opacity-40';
const kindName = (kind: PresetKind) => kind === 'vocal' ? 'Vocal mix' : 'Master output';

export function CloudPresets() {
  const dlg = useRef<HTMLDialogElement>(null);
  const [cloud,setCloud] = useState<Cloud|null>(null);
  const [user,setUser] = useState<User|null>(null);
  const [rows,setRows] = useState<StudioPreset[]>([]);
  const [name,setName] = useState('');
  const [kind,setKind] = useState<PresetKind>('vocal');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const uid = useRef<string|null>(null);
  const selected = useDawStore(s=>s.mixerChannels.find(c=>c.id === s.selectedMixerChannelId)?.name);

  useEffect(()=>{
    if (!cloud) return;
    return cloud.watchStudioUser(u=>{
      uid.current = u?.uid ?? null;
      setUser(u);
      setRows([]);
      setNotice('');
      if (u) void cloud.listMixPresets().then(data=>{
        if(uid.current===u.uid) setRows(data);
      }).catch(()=>{if(uid.current===u.uid) setNotice('Could not load cloud presets. Try Refresh.');});
    });
  },[cloud]);

  async function open() {
    dlg.current?.showModal();
    if (cloud) return;
    try { setCloud(await import('../../firebase/studioCloud')); }
    catch { setNotice('Cloud sync could not start. Local mixing still works.'); }
  }

  async function run(action: (active: Cloud, account: User|null) => Promise<void>) {
    if (!cloud || busy) return;
    setBusy(true);
    setNotice('');
    try { await action(cloud,user); }
    catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      setNotice(code==='auth/popup-blocked' ? 'Allow the sign-in popup and try again.' : code==='permission-denied' ? 'Your account could not access the preset store.' : 'Cloud action failed. Your local settings were not changed.');
    } finally {setBusy(false);}
  }
  async function refresh(active: Cloud, who: User|null) {
    if (!who) return;
    const records = await active.listMixPresets();
    if (uid.current===who.uid) setRows(records);
  }

  return <>
    <button className="shrink-0 rounded px-2 py-0.5 text-cyan-300 hover:bg-cyan-300/10" onClick={()=>void open()}>Cloud presets</button>
    <dialog ref={dlg} onKeyDown={e=>e.stopPropagation()} aria-labelledby="cloud-preset-title"
      className="m-auto max-h-[85dvh] w-[min(94vw,34rem)] rounded-2xl border border-white/15 bg-[#111827] p-5 text-sm text-slate-100 backdrop:bg-black/70">
      <div className="flex items-center justify-between gap-3">
        <h2 id="cloud-preset-title" className="text-lg font-semibold">Cloud presets</h2>
        <form method="dialog"><button className={button}>Close</button></form>
      </div>
      <p className="my-3 text-slate-300">Save mixer settings to your account and apply them on another device. No recordings, projects or executable scripts are uploaded.</p>
      {!user && <button className={button} disabled={busy||!cloud} onClick={()=>void run(async c=>{await c.signInStudio();})}>Sign in with Google</button>}
      {user && <>
        <div className="flex items-center justify-between gap-2">
          <span className="truncate">{user.email ?? 'Signed in'}</span>
          <button className={button} disabled={busy} onClick={()=>void run(async c=>{await c.signOutStudio();})}>Sign out</button>
        </div>
        <form className="my-4 space-y-3" onSubmit={event=>{
          event.preventDefault();
          void run(async (c,u)=>{
            if (!u||!name.trim()) return;
            try { await c.saveMixPreset(name,kind,captureMixPreset(kind)); }
            catch(err) { if(err instanceof Error && !('code' in err)) {setNotice(err.message);return;} throw err; }
            if(uid.current===u.uid) {setName('');setNotice('Preset saved.');}
            try { await refresh(c,u); } catch { if(uid.current===u.uid) setNotice('Preset saved. Use Refresh to reload the list.'); }
          });
        }}>
          <label className="block">Preset type
            <select className="ml-2 rounded bg-[#0b0f17] p-1" value={kind} onChange={e=>setKind(e.target.value==='master'?'master':'vocal')}>
              <option value="vocal">Vocal mix • selected insert</option>
              <option value="master">Master output • gain only</option>
            </select>
          </label>
          <p className="text-slate-400">{kind==='vocal' ? 'Source: ' + (selected ?? 'Select a mixer insert') : 'Saves output gain, not a mastering render.'}</p>
          <label className="block">Preset name
            <input maxLength={64} required value={name} onChange={e=>setName(e.target.value)} className="ml-2 rounded bg-[#0b0f17] p-1 text-slate-100"/>
          </label>
          <button className={button} disabled={busy||!name.trim()}>Save to cloud</button>
        </form>
        <button className={button} disabled={busy} onClick={()=>void run(refresh)}>Refresh</button>
        <ul className="mt-2 space-y-2" aria-label="Recent cloud presets">
          {rows.map(p=><li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 p-2">
            <span className="break-all">{p.name} · {kindName(p.kind)}</span>
            <div className="flex gap-2">
              <button className={button} disabled={busy} onClick={()=>{
                try {applyMixPreset(p.kind,p.values);setNotice(p.kind==='vocal'?'Applied to the selected mixer insert.':'Applied to master output.');}
                catch {setNotice('Could not apply this preset. Select a mixer insert first.');}
              }}>Apply</button>
              <button className={button} disabled={busy} onClick={()=>void run(async(c,u)=>{
                if(!u||!window.confirm(`Delete preset “${p.name}” from your account?`)) return;
                await c.removeMixPreset(p.id);
                if(uid.current===u.uid) setRows(old=>old.filter(row=>row.id!==p.id));
              })}>Delete</button>
            </div>
          </li>)}
        </ul>
      </>}
      <p role="status" className="mt-2 min-h-5 text-cyan-200">{notice}</p>
    </dialog>
  </>;
}
