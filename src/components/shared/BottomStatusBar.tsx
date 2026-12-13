import React from 'react';
import { Radio } from 'lucide-react';
import { SamplePitchTool } from './SamplePitchTool';
import { SpliceLibrary } from './SpliceLibrary';
import { CloudPresets } from './CloudPresets';
import { DAW_BRAND } from '../../config/brand';
import { useDawStore } from '../../store/useDawStore';

export const BottomStatusBar: React.FC = () => {
  const telemetry = useDawStore((s) => s.telemetry);
  const sunoStatus = useDawStore((s) => s.sunoStatus);
  const lyriaStatus = useDawStore((s) => s.lyriaStatus);
  const setActiveModal = useDawStore((s) => s.setActiveModal);

  return (
    <footer className="w-full shrink-0 h-6 px-3 bg-[#090d14] border-t border-white/10 flex items-center justify-between text-[10px] text-slate-400 font-mono-tabular">
      <div className="flex items-center gap-2 truncate">
        <span className="text-slate-200 font-semibold">{DAW_BRAND.version}</span>
        <span>•</span>
        <span>{DAW_BRAND.statusEngine}</span>
        <span>•</span>
        <span>QPU Load: {telemetry.qpuLoad.toFixed(1)}%</span>
        <span>•</span>
        <span>Latency: {telemetry.audioLatencyMs.toFixed(2)}ms</span>
        <span>•</span>
        <span>Neural Sync: {telemetry.neuralSyncPct.toFixed(1)}%</span>
        <span>•</span>
        <span className="text-emerald-400">AI Co Pilot: Active</span>
        <span>•</span>
        <span>3D Spatial Soundfield</span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <SpliceLibrary />
        <SamplePitchTool />
        <CloudPresets />
        <button
          type="button"
          onClick={() => setActiveModal('mcpInspector')}
          className="flex items-center gap-1.5 text-[10px] hover:text-cyan-300 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Radio className={`w-3 h-3 ${sunoStatus.connected ? 'text-emerald-400' : 'text-amber-400'}`} />
          <span>
            Suno MCP: {sunoStatus.connected ? `${sunoStatus.tools.length} tools` : 'Offline'} | Lyria:{' '}
            {lyriaStatus.configured ? 'Ready' : 'Key Pending'}
          </span>
        </button>
      </div>
    </footer>
  );
};
