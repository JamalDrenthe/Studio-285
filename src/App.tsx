import { VocalAudio } from './vocal/audio';
import Studio from './vocal/Studio';
import type { VocalEntryCommand } from './components/shared/StudioMenu';
import {FloatingCopilot} from './components/ai/FloatingCopilot';
import { lazy, Suspense, useEffect, useState } from 'react';
import { dawAudioEngine } from './audio/DawAudioEngine';
import { useDawStore } from './store/useDawStore';

const Production = lazy(() => import('./Production'));

export default function App() {
  const [pitchId,requestPitch]=useState<string>()
  const [vocal, setVocal] = useState(!new URLSearchParams(location.search).has('production'));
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

  // Keep the owner starter ready in Production without touching any active saved project.
  useEffect(() => {
    if (vocal) return;
    let active = true;
    let stop = () => {};
    void import('./vocal/privateProductionStarter').then(({ watchPrivateProductionStarter }) => {
      if (active) stop = watchPrivateProductionStarter();
    }).catch(() => {});
    return () => { active = false; stop(); };
  }, [vocal]);

  // Hydrate backend status (Lyria, Suno MCP discovered tools, cached audio assets) + WebSocket telemetry
  useEffect(() => {
    if (vocal || (!import.meta.env.DEV && location.hostname.endsWith('jamaldrenthe.com'))) return;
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
  }, [setAiAssets, setAiJob, setLyriaStatus, setSunoStatus, setTelemetry, vocal]);

  return <>
    {vocal ? <Studio entryAudio={armedAudio} initialPitch={pitchId} initialHubProject={new URLSearchParams(location.search).get('hubProject') ?? undefined} produce={() => {setArmedAudio(undefined);setRecorderCommand(undefined);setVocal(false);}} initialCommand={recorderCommand} /> :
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
