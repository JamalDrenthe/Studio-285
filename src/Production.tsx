import {PlaylistBlocks} from './booth/Blocks';
import {Host} from "./booth/Host";
import { PlaylistLane } from './booth/Routes';
import { ProductionShortcuts } from './components/shared/ProductionShortcuts';
import { MixCopilot } from './components/ai/MixCopilot';
import { AiCommandModal } from './components/ai/AiCommandModal';
import { ChannelRackView } from './components/channelRack/ChannelRackView';
import { MixerView } from './components/mixer/MixerView';
import { PianoRollView } from './components/pianoRoll/PianoRollView';
import { PlaylistView } from './components/playlist/PlaylistView';
import { ProjectManagerModal } from './components/projects/ProjectManagerModal';
import { BottomStatusBar } from './components/shared/BottomStatusBar';
import { TopTransportBar } from './components/shared/TopTransportBar';
import type { VocalEntryCommand } from './components/shared/StudioMenu';
import { useDawStore } from './store/useDawStore';

export default function Production({ vocal }: { vocal: (command?:VocalEntryCommand,clipId?:string) => void }) {
  const samplePlaybackWarning = useDawStore((s) => s.samplePlaybackWarning);
  const activeView = useDawStore((s) => s.activeView);
  return (
    <div
      data-active-view={activeView}
      data-studio-production
      tabIndex={-1}
      className="studio-production flex flex-col bg-[#0b0f17] text-slate-100 overflow-hidden"
    >
      <ProductionShortcuts vocal={vocal}/>
      <TopTransportBar vocal={vocal} />
      <Host />
      {samplePlaybackWarning && (
        <p role="status" className="shrink-0 bg-amber-950/60 px-3 py-1 text-[11px] text-amber-200">
          {samplePlaybackWarning}
        </p>
      )}
      <main className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">
        {activeView === 'playlist' && <PlaylistBlocks />}
        {activeView === 'playlist' && <PlaylistLane />}
        {activeView === 'playlist' && <PlaylistView editPitch={id=>vocal(undefined,id)} />}
        {activeView === 'channelRack' && <ChannelRackView />}
        {activeView === 'pianoRoll' && <PianoRollView />}
        {activeView === 'mixer' && <MixerView />}
      </main>
      <BottomStatusBar />
      <AiCommandModal />
      <MixCopilot />
      <ProjectManagerModal />
    </div>
  );
}
