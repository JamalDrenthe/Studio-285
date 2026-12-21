import { uiEn } from '../../i18n/en';
import { useState, type ReactNode } from 'react';
import { Cable, ChevronDown, Download, Headphones, MessageCircle, Mic2, Plug, Settings2, Timer, Wrench } from 'lucide-react';
import { StudioAccountCenter } from './StudioAccountCenter';
import { StudioRecordings } from './StudioRecordings';

export type VocalEntryCommand = 'record' | 'input' | 'count' | 'plugins' | 'sessionTools' | 'micCheck' | 'monitor';
type AudioInput = Pick<MediaDeviceInfo, 'deviceId' | 'label'>;
type Props = {
  id: string;
  input: string;
  devices: readonly AudioInput[];
  onInput: (id: string) => void;
  inputBlocked?: boolean;
  meter?: ReactNode;
  onDismiss: () => void;
  onPlugins: () => void;
  onSessionTools: () => void;
  sessionBlocked?: boolean;
  countIn: boolean;
  onCountIn: () => void;
  countBlocked?: boolean;
  onExport: () => void;
  exportBlocked?: boolean;
  exportStatus?: string;
  onConnections: () => void;
  checking?: boolean;
  onMicCheck: () => void;
  calibration?: ReactNode;
  checkBlocked?: boolean;
  monitoring?: boolean;
  onMonitor: () => void;
  monitorBlocked?: boolean;
};

export function StudioMenu({
  id, input, devices, onInput, inputBlocked, meter, onDismiss, onPlugins, onSessionTools, sessionBlocked,
  countIn, onCountIn, countBlocked, onExport, exportBlocked, exportStatus, onConnections,
  calibration, checking, onMicCheck, checkBlocked, monitoring, onMonitor, monitorBlocked,
}: Props) {
  const [settings, setSettings] = useState(false);
  return <>
    <StudioAccountCenter />
    <StudioRecordings menuItem />
    {["Studio Booth","Node Matrix"].map((label,i)=><button type="button" key={label} aria-haspopup="dialog" onClick={()=>{onDismiss();window.dispatchEvent(new CustomEvent("jd-booth",{detail:{nodes:!!i}}))}}><Plug size={18} aria-hidden="true"/>{label}</button>)}
    <button type="button" aria-haspopup="dialog" onClick={() => { onDismiss(); onPlugins(); }}><Plug size={18} aria-hidden="true" /> Plug-ins</button>
    <button type="button" aria-pressed={countIn} disabled={countBlocked} onClick={onCountIn}><Timer size={18} aria-hidden="true" /> Count-in</button>
    <div className="studio-menu-device v-device">
      <Mic2 size={17} aria-hidden="true" />
      <select aria-label="Input device" disabled={inputBlocked} value={input} onChange={(e) => onInput(e.target.value)}>
        <option value="">Default Mic</option>
        {input && !devices.some(d => d.deviceId === input) && <option value={input}>Selected Mic</option>}
        {devices.filter(d => d.deviceId).map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Input ' + (i + 1)}</option>)}
      </select>
      {meter}
    </div>
    <button type="button" disabled={sessionBlocked} onClick={() => { onDismiss(); onSessionTools(); }}><Wrench size={17} aria-hidden="true" /> Session tools</button>
    <button type="button" disabled={exportBlocked} onClick={() => { onDismiss(); onExport(); }}><Download size={18} aria-hidden="true" /> Export WAV</button>
    <button type="button" onClick={() => { onDismiss(); window.dispatchEvent(new CustomEvent('jd-studio:open-chat')); }}><MessageCircle size={18} aria-hidden="true" /> Co-Pilot chat</button>
    <button type="button" onClick={() => { onDismiss(); onConnections(); }}><Cable size={17} aria-hidden="true" /> Connections</button>
    <button className="v-menu-settings" type="button" aria-expanded={settings} aria-controls={id} onClick={() => setSettings(!settings)}>
      <Settings2 size={18} aria-hidden="true" /> {uiEn.settings} <ChevronDown size={14} aria-hidden="true" />
    </button>
    <div className="v-menu-options studio-menu-options" id={id} hidden={!settings}>
      <button type="button" aria-pressed={Boolean(checking)} title="Check input level for 8 seconds without recording" disabled={checkBlocked} onClick={onMicCheck}>
        <Mic2 size={14} aria-hidden="true" /> {checking ? 'End check' : 'Mic check'}
      </button>
      <button type="button" aria-pressed={Boolean(monitoring)} title="Use headphones to prevent feedback" disabled={monitorBlocked} onClick={onMonitor}>
        <Headphones size={16} aria-hidden="true" /> {monitoring ? 'Monitor on' : 'Monitor'}
      </button>
      {calibration}
    </div>
    {exportStatus && <p role="status">{exportStatus}</p>}
  </>;
}

export function readStudioInputDevice() {
  try { return localStorage.getItem('studio.inputDevice') || ''; } catch { return ''; }
}
export function writeStudioInputDevice(id: string) {
  try { if (id) localStorage.setItem('studio.inputDevice', id); else localStorage.removeItem('studio.inputDevice'); } catch { /* browser storage unavailable */ }
}
