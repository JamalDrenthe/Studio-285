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
    <footer className="production-status font-mono-tabular" aria-label="Production status and utilities">
      <details className="production-status-details">
        <summary>{DAW_BRAND.version} · Studio status</summary>
        <div className="production-status-data">
          <span>{DAW_BRAND.statusEngine}</span>
          <span>QPU Load: {telemetry.qpuLoad.toFixed(1)}%</span>
          <span>Latency: {telemetry.audioLatencyMs.toFixed(2)}ms</span>
          <span>Neural Sync: {telemetry.neuralSyncPct.toFixed(1)}%</span>
          <span className="text-emerald-400">AI Co Pilot: Active</span>
          <span>3D Spatial Soundfield</span>
          <span>Suno MCP: {sunoStatus.connected ? `${sunoStatus.tools.length} tools` : 'Offline'}</span>
          <span>Lyria: {lyriaStatus.configured ? 'Ready' : 'Key Pending'}</span>
        </div>
      </details>
      <div className="production-status-actions">
        <SpliceLibrary />
        <SamplePitchTool />
        <CloudPresets />
        <button
          type="button"
          onClick={() => setActiveModal('mcpInspector')}
          className="production-status-services"
          aria-label="Suno and Lyria services"
        >
          <Radio aria-hidden="true" className={`w-3 h-3 ${sunoStatus.connected ? 'text-emerald-400' : 'text-amber-400'}`} />
          <span>Services</span>
        </button>
      </div>
    </footer>
  );
};
