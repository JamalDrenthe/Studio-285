import { VocalAudio } from './vocal/audio';
import Studio from './vocal/Studio';
import type { VocalEntryCommand } from './components/shared/StudioMenu';
import {FloatingCopilot} from './components/ai/FloatingCopilot';
import { lazy, Suspense, useEffect, useState } from 'react';
import { takeHubLaunch, prepareHubSession, type PreparedHubSession } from './vocal/hubProjectLaunch';
import { dawAudioEngine } from './audio/DawAudioEngine';
import { useDawStore } from './store/useDawStore';

const Production = lazy(() => import('./Production'));

export default function App() {
  const [pitchId,requestPitch]=useState<string>()
  const [vocal, setVocal] = useState(!new URLSearchParams(location.search).has('production'));
  const [hubLaunch]=useState(takeHubLaunch);
  const [hubPhase,setHubPhase]=useState<'loading'|'error'|'ready'>(hubLaunch&&'error' in hubLaunch?'error':hubLaunch?'loading':'ready');
  const [hubError,setHubError]=useState(hubLaunch&&'error' in hubLaunch?hubLaunch.error:'');
  const [hubRetry,setHubRetry]=useState(0);
  const [hubSession,setHubSession]=useState<PreparedHubSession>();
  const [armedAudio, setArmedAudio] = useState<VocalAudio>();
  const [recorderCommand,setRecorderCommand]=useState<VocalEntryCommand | undefined>();
  const setSunoStatus = useDawStore((s) => s.setSunoStatus);
  const setLyriaStatus = useDawStore((s) => s.setLyriaStatus);
  const setAiAssets = useDawStore((s) => s.setAiAssets);
  const setAiJob = useDawStore((s) => s.setAiJob);
  const setTelemetry = useDawStore((s) => s.setTelemetry);
  const hydrateSavedProjects = useDawStore((s) => s.hydrateSavedProjects);

  // Restore saved browser arrangements and last active custom project on mount
  useEffect(() => {
    hydrateSavedProjects();
  }, [hydrateSavedProjects]);

  // Explicit Hub requests are consumed in the new tab before mounting either
  // editor. On failure the previous saved project is never replaced.
  useEffect(()=>{
    if(!hubLaunch||!('request' in hubLaunch))return;
    const request=hubLaunch.request;
    const controller=new AbortController();
    const active=()=>!controller.signal.aborted;
    setHubPhase('loading');setHubError('');
    void prepareHubSession(request,controller.signal).then(async prepared=>{
      const cloud=await import('./firebase/studioCloud');
      const {save,discardUnopenedSession}=await import('./vocal/storage');
      if(!active())return;
      cloud.assertStudioAccount(request.uid);
      // A new local ID preserves the existing session and its unsaved tab.
      await save(prepared.session,false);
      try {
        if(!active())throw Error('Project opening was cancelled.');
        cloud.assertStudioAccount(request.uid);
        if(request.mode==='production'){
          const {openLinkedProduction}=await import('./vocal/linkedProduction');
          if(!active())throw Error('Project opening was cancelled.');
          cloud.assertStudioAccount(request.uid);
          hydrateSavedProjects();
          openLinkedProduction(prepared.session,prepared.library);
        }else setHubSession(prepared);
        setHubPhase('ready');
      }catch(error){
        await discardUnopenedSession(prepared.session.id);
        throw error;
      }
    }).catch(error=>{
      if(!active())return;
      setHubError(error instanceof Error?error.message:'Project opening failed.');
      setHubPhase('error');
    });
    return()=>controller.abort();
  },[hubLaunch,hubRetry,hydrateSavedProjects]);

  // Keep the owner starter ready in Production without touching any active saved project.
  useEffect(() => {
    if (vocal || hubPhase!=='ready' || (hubLaunch&&'request' in hubLaunch)) return;
    let active = true;
    let stop = () => {};
    void import('./vocal/privateProductionStarter').then(({ watchPrivateProductionStarter }) => {
      if (active) stop = watchPrivateProductionStarter();
    }).catch(() => {});
    return () => { active = false; stop(); };
  }, [vocal,hubPhase,hubLaunch]);

  // Hydrate backend status (Lyria, Suno MCP discovered tools, cached audio assets) + WebSocket telemetry
  useEffect(() => {
    if (hubPhase!=='ready' || vocal || (!import.meta.env.DEV && location.hostname.endsWith('jamaldrenthe.com'))) return;
    let active = true;
    const loadInitial = async () => {
      try {
        const [healthRes, assetsRes] = await Promise.all([fetch('/api/health'), fetch('/api/assets')]);
        if (healthRes.ok && active) {
          const health = await healthRes.json();
          if (health.suno) setSunoStatus(health.suno);
          if (health.lyria) setLyriaStatus({ configured: Boolean(health.lyria.configured) });
        }
        if (assetsRes.ok && active) {
          const data = await assetsRes.json();
          if (Array.isArray(data.assets)) setAiAssets(data.assets);
        }
      } catch {
        // Server status remains honest offline state
      }
    };
    void loadInitial();

    // Live WebSocket telemetry for AI generation progress & round-trip latency
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket | null = null;
    let pingTimer: number | null = null;

    try {
      ws = new WebSocket(`${proto}//${window.location.host}/ws/telemetry`);
      ws.onopen = () => {
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          }
        }, 6000);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'pong' && typeof msg.ts === 'number') {
            setTelemetry({ apiLatencyMs: Date.now() - msg.ts });
          } else if (msg.type === 'suno_status' && msg.suno) {
            setSunoStatus(msg.suno);
          } else if (msg.type === 'ai_progress') {
            setAiJob({ progress: msg.progress, message: msg.message });
          }
        } catch {
          // ignore invalid frame
        }
      };
    } catch {
      // ignore websocket init error in offline preview
    }

    return () => {
      active = false;
      if (pingTimer !== null) window.clearInterval(pingTimer);
      ws?.close();
    };
  }, [setAiAssets, setAiJob, setLyriaStatus, setSunoStatus, setTelemetry, vocal, hubPhase]);

  if(hubPhase!=='ready')return <main className="min-h-screen flex items-center justify-center bg-[#080d1b] p-5 text-white">
    <section className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#111c2c] p-6 space-y-4">
      <h1 className="text-xl font-bold">{hubPhase==='loading'?'Opening selected Hub project…':'Could not open selected Hub project'}</h1>
      {hubPhase==='loading'?<p role="status">Restoring your account’s saved project in {vocal?'Vocal Studio':'Production'}. Your existing Studio tab stays open.</p>:<>
        <p role="alert">{hubError}</p>
        <div className="flex flex-wrap gap-3">
          {hubLaunch&&'request' in hubLaunch&&<button type="button" className="min-h-11 rounded-lg bg-cyan-600 px-4 font-semibold" onClick={()=>setHubRetry(n=>n+1)}>Retry project</button>}
          <a className="inline-flex min-h-11 items-center rounded-lg border border-white/20 px-4" href="/hub/">Return to Member Hub</a>
          <a className="inline-flex min-h-11 items-center rounded-lg border border-white/20 px-4" href={vocal?'/':'/?production'}>Open Studio without selected project</a>
        </div>
      </>}
    </section>
  </main>;
  return <>
    {vocal ? <Studio entryAudio={armedAudio} initialPitch={pitchId} initialHubSession={hubSession} produce={() => {setHubSession(undefined);setArmedAudio(undefined);setRecorderCommand(undefined);setVocal(false);}} initialCommand={recorderCommand} /> :
    <Suspense fallback={<p>Loading Production…</p>}>
      <Production
        vocal={(command,clipId) => {
          dawAudioEngine.stop();
          // Unlock the same VocalAudio instance inside the user gesture, before project sync.
          const entry = command && ['record','input','micCheck','monitor'].includes(command)
            ? new VocalAudio() : undefined;
          const ready = entry?.init().then(() => null, error => ({ error }));
          void import('./vocal/linkedProduction').then(async ({syncActiveProductionToVocal}) => {
            const synced=await syncActiveProductionToVocal(true);
            if(clipId&&!synced)throw Error('Save a project with a local audio clip before editing pitch.');
            const failed = await ready;
            if (failed) throw failed.error;
            setArmedAudio(entry);
            requestPitch(clipId);
            dawAudioEngine.releaseLinkedVocalAudio();
            setRecorderCommand(command);
            setVocal(true);
          }).catch(e => {
            void entry?.ctx?.close().catch(() => {});
            useDawStore.setState({samplePlaybackWarning:e instanceof Error ? e.message : 'Project sync failed.'});
          });
        }}
      />
    </Suspense>}
    <FloatingCopilot view={vocal ? 'Vocal Studio' : 'Production'}/>
  </>;
}
