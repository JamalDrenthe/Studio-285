import { useEffect } from 'react';
import { dawAudioEngine } from './audio/DawAudioEngine';
import { AiCommandModal } from './components/ai/AiCommandModal';
import { ChannelRackView } from './components/channelRack/ChannelRackView';
import { MixerView } from './components/mixer/MixerView';
import { PianoRollView } from './components/pianoRoll/PianoRollView';
import { PlaylistView } from './components/playlist/PlaylistView';
import { ProjectManagerModal } from './components/projects/ProjectManagerModal';
import { BottomStatusBar } from './components/shared/BottomStatusBar';
import { TopTransportBar } from './components/shared/TopTransportBar';
import { useDawStore } from './store/useDawStore';

export default function App() {
  const samplePlaybackWarning = useDawStore((s) => s.samplePlaybackWarning);
  const activeView = useDawStore((s) => s.activeView);
  const setActiveView = useDawStore((s) => s.setActiveView);
  const setActiveModal = useDawStore((s) => s.setActiveModal);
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

  // Hydrate backend status (Lyria, Suno MCP discovered tools, cached audio assets) + WebSocket telemetry
  useEffect(() => {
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
  }, [setAiAssets, setAiJob, setLyriaStatus, setSunoStatus, setTelemetry]);

  // Global DAW Keyboard Shortcuts (F5, F6, F7, F9, Space, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const st = useDawStore.getState();
        if (st.activeProjectId) {
          st.saveCurrentProject(st.activeProjectName, false);
        } else {
          st.setActiveModal('projects');
        }
        return;
      }

      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'F5') {
        e.preventDefault();
        setActiveView('playlist');
      } else if (e.key === 'F6') {
        e.preventDefault();
        setActiveView('channelRack');
      } else if (e.key === 'F7') {
        e.preventDefault();
        setActiveView('pianoRoll');
      } else if (e.key === 'F9') {
        e.preventDefault();
        setActiveView('mixer');
      } else if (e.code === 'Space') {
        e.preventDefault();
        dawAudioEngine.togglePlay();
      } else if (e.key === 'Escape') {
        setActiveModal(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setActiveModal, setActiveView]);

  return (
    <div
      data-active-view={activeView}
      className="h-screen w-screen flex flex-col bg-[#0b0f17] text-slate-100 overflow-hidden"
    >
      <TopTransportBar />
      {samplePlaybackWarning && <p role="status" className="shrink-0 bg-amber-950/60 px-3 py-1 text-[11px] text-amber-200">{samplePlaybackWarning}</p>}
      <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {activeView === 'playlist' && <PlaylistView />}
        {activeView === 'channelRack' && <ChannelRackView />}
        {activeView === 'pianoRoll' && <PianoRollView />}
        {activeView === 'mixer' && <MixerView />}
      </main>
      <BottomStatusBar />
      <AiCommandModal />
      <ProjectManagerModal />
    </div>
  );
}
