import { Headphones, Lock, Power, Radio, Send, Sparkles, VolumeX } from 'lucide-react';
import {
  INTERVAL_SCALE_OPTIONS,
  harmonyTargetMidi,
  noteLabel,
  type HarmonyState,
  type HarmonyVoice,
  type TuneXMeter,
  type TuneXState,
} from '../tuneX';
import type { Track } from '../../model';
import { Knob } from './Knob';
import { PitchMeter } from './PitchMeter';

type HarmonyViewProps = {
  state: TuneXState;
  meter: TuneXMeter;
  held: boolean;
  tracks: Track[];
  hasSelection: boolean;
  hasHook: boolean;
  onChange: (next: TuneXState) => void;
  onHoldStart: () => void;
  onHoldEnd: () => void;
  onHarmonizeSelection: () => void;
  onHarmonyOnHook: () => void;
  onSendVoicesToTracks: (indices: number[], processed: boolean) => void;
};

export function HarmonyView({
  state,
  meter,
  held,
  tracks,
  hasSelection,
  hasHook,
  onChange,
  onHoldStart,
  onHoldEnd,
  onHarmonizeSelection,
  onHarmonyOnHook,
  onSendVoicesToTracks,
}: HarmonyViewProps) {
  const h = state.harmony;
  const classic = state.mode === 'classic';
  const leadMidi = meter.outputMidi || meter.targetMidi || 60 + state.key.root;

  const setH = (patch: Partial<HarmonyState>) =>
    onChange({ ...state, harmony: { ...h, ...patch } });

  const setVoice = (idx: number, patch: Partial<HarmonyVoice>) => {
    const voices = h.voices.map((v, i) => (i === idx ? { ...v, ...patch } : v)) as HarmonyState['voices'];
    setH({ enabled: true, voices });
  };

  const triggerAll = (down: boolean) => {
    const anyLatch = h.voices.some((v) => v.latch);
    if (anyLatch) {
      if (!down) return;
      const allOn = h.voices.every((v) => v.enabled);
      setH({
        enabled: true,
        voices: h.voices.map((v) => ({ ...v, enabled: !allOn, triggered: false })) as HarmonyState['voices'],
      });
    } else {
      setH({
        enabled: true,
        voices: h.voices.map((v) => ({ ...v, triggered: down })) as HarmonyState['voices'],
      });
    }
  };

  const allOff = () => {
    setH({
      voices: h.voices.map((v) => ({ ...v, enabled: false, triggered: false })) as HarmonyState['voices'],
    });
  };

  const sumPeak = Math.min(1, meter.voiceLevels.reduce((a, b) => a + b, 0));

  return (
    <div className="tx-harmony-layout">
      {/* Left column: compact pitch meter + 4 core Auto knobs */}
      <aside className="tx-harmony-left">
        <div className="tx-harmony-knobs-pair">
          <Knob
            label="Retune"
            size="sm"
            value={state.retuneSpeed}
            min={0}
            max={100}
            defaultValue={20}
            unit="ms"
            onChange={(v) => onChange({ ...state, retuneSpeed: v })}
          />
          <Knob
            label="Flex"
            size="sm"
            value={state.flex}
            min={0}
            max={100}
            defaultValue={0}
            disabled={classic}
            disabledReason="Uitgeschakeld in Classic Mode"
            onChange={(v) => onChange({ ...state, flex: v })}
          />
        </div>
        <PitchMeter
          meter={meter}
          range={state.meterRange}
          useFlats={state.useFlats}
          transpose={state.transpose}
          classic={classic}
          held={held}
          compact
          onToggleRange={() => onChange({ ...state, meterRange: state.meterRange === 100 ? 50 : 100 })}
          onHoldStart={onHoldStart}
          onHoldEnd={onHoldEnd}
        />
        <div className="tx-harmony-knobs-pair">
          <Knob
            label="Vibrato"
            size="sm"
            bipolar
            value={state.naturalVibrato}
            min={-12}
            max={12}
            step={0.5}
            defaultValue={0}
            onChange={(v) => onChange({ ...state, naturalVibrato: v })}
          />
          <Knob
            label="Humanize"
            size="sm"
            value={state.humanize}
            min={0}
            max={100}
            defaultValue={0}
            onChange={(v) => onChange({ ...state, humanize: v })}
          />
        </div>
      </aside>

      {/* Center column: 2x2 Voice Grid + Trigger All + Actions */}
      <section className="tx-harmony-center" aria-label="Harmony Player vier stemmen">
        <div className="tx-harmony-top">
          <button
            type="button"
            className={`tx-pill-toggle${h.enabled ? ' is-active' : ''}`}
            aria-pressed={h.enabled}
            onClick={() => setH({ enabled: !h.enabled })}
          >
            <Power size={13} /> Harmony {h.enabled ? 'Aan' : 'Uit'}
          </button>

          <div className="tx-seg">
            <button
              type="button"
              aria-pressed={h.intervalMode === 'scale'}
              onClick={() => setH({ intervalMode: 'scale' })}
              title="Diatonische schaaltrappen (C→E, D→F in C majeur)"
            >
              Scale
            </button>
            <button
              type="button"
              aria-pressed={h.intervalMode === 'fixed'}
              onClick={() => setH({ intervalMode: 'fixed' })}
              title="Vaste chromatische halve tonen (D +4 st → F♯)"
            >
              Fixed
            </button>
          </div>

          <div className="tx-seg">
            <button type="button" aria-pressed={h.panMode === 'pan'} onClick={() => setH({ panMode: 'pan' })}>
              L/R Pan
            </button>
            <button type="button" aria-pressed={h.panMode === 'width'} onClick={() => setH({ panMode: 'width' })}>
              Width
            </button>
          </div>

          <span className="tx-spacer" />

          <button type="button" className="tx-chip-btn" onClick={onHarmonizeSelection} title="Maak bewerkbare aan/uit-automation voor het geselecteerde woord of bereik">
            <Sparkles size={12} /> {hasSelection ? 'Harmonize Selection' : 'Harmonize Clip'}
          </button>
          <button type="button" className="tx-chip-btn" onClick={onHarmonyOnHook} title="Automatiseer harmonieën op de Hook-sectie (of huidige selectie)">
            {hasHook ? 'Harmony on Hook' : 'Harmony on Selection'}
          </button>
        </div>

        <div className="tx-voice-grid">
          {h.voices.map((v, idx) => {
            const targetMidi = harmonyTargetMidi(leadMidi, v, h.intervalMode, state.key.root, state.scaleId, state.key);
            const outOfRange = targetMidi < 36 || targetMidi > 90;
            const active = h.enabled && (v.enabled || v.triggered) && !v.mute;
            const lvl = Math.min(100, Math.round((meter.voiceLevels[idx] ?? 0) * 140));

            return (
              <div key={v.id} className={`tx-voice-card${active ? ' is-on' : ''}`}>
                <div className="tx-voice-head">
                  <button
                    type="button"
                    className={`tx-icon-btn${v.enabled ? ' is-active' : ''}`}
                    aria-label={`Stem ${idx + 1} aan/uit`}
                    aria-pressed={v.enabled}
                    onClick={() => setVoice(idx, { enabled: !v.enabled })}
                  >
                    <Power size={12} />
                  </button>
                  <button
                    type="button"
                    className={`tx-icon-btn${v.solo ? ' is-amber' : ''}`}
                    aria-label={`Solo stem ${idx + 1}`}
                    aria-pressed={v.solo}
                    onClick={() => setVoice(idx, { solo: !v.solo })}
                  >
                    <Headphones size={12} />
                  </button>
                  <button
                    type="button"
                    className={`tx-icon-btn${v.mute ? ' is-amber' : ''}`}
                    aria-label={`Mute stem ${idx + 1}`}
                    aria-pressed={v.mute}
                    onClick={() => setVoice(idx, { mute: !v.mute })}
                  >
                    <VolumeX size={12} />
                  </button>

                  {h.intervalMode === 'scale' ? (
                    <select
                      className="tx-voice-select"
                      aria-label={`Stem ${idx + 1} schaalinterval`}
                      value={v.interval}
                      onChange={(e) => setVoice(idx, { interval: Number(e.target.value) })}
                    >
                      {INTERVAL_SCALE_OPTIONS.map((opt) => (
                        <option key={opt.steps} value={opt.steps}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      className="tx-voice-select"
                      aria-label={`Stem ${idx + 1} vast interval`}
                      value={v.fixedSemi}
                      onChange={(e) => setVoice(idx, { fixedSemi: Number(e.target.value) })}
                    >
                      {Array.from({ length: 49 }, (_, k) => 24 - k).map((st) => (
                        <option key={st} value={st}>
                          {st > 0 ? `+${st} st` : `${st} st`}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    className={`tx-icon-btn${v.latch ? ' is-active' : ''}`}
                    aria-label={`Latch stem ${idx + 1}`}
                    aria-pressed={v.latch}
                    title={v.latch ? 'Latch actief (klik schakelt aan/uit)' : 'Momentary (klinkt zolang ingedrukt, gebruikt Envelope Attack/Release)'}
                    onClick={() => setVoice(idx, { latch: !v.latch })}
                  >
                    <Lock size={12} />
                  </button>
                </div>

                <div className="tx-voice-meta">
                  <span className="tx-voice-note">
                    {noteLabel(targetMidi, state.useFlats)}
                    {outOfRange && <em className="tx-range-warn"> · buiten bereik</em>}
                  </span>
                  <div className="tx-mini-bar" title={`Activiteit stem ${idx + 1}`}>
                    <div className="tx-mini-fill" style={{ width: `${lvl}%` }} />
                  </div>
                </div>

                <div className="tx-voice-knobs">
                  <Knob
                    label="Formant"
                    size="sm"
                    bipolar
                    value={v.formant}
                    min={-12}
                    max={12}
                    step={0.5}
                    defaultValue={0}
                    unit="st"
                    onChange={(val) => setVoice(idx, { formant: val })}
                  />
                  {h.panMode === 'pan' ? (
                    <Knob
                      label="Pan"
                      size="sm"
                      bipolar
                      value={v.pan}
                      min={-100}
                      max={100}
                      defaultValue={0}
                      format={(p) => (p === 0 ? 'C' : p < 0 ? `L${Math.abs(Math.round(p))}` : `R${Math.round(p)}`)}
                      onChange={(val) => setVoice(idx, { pan: val })}
                    />
                  ) : (
                    <Knob
                      label="Width"
                      size="sm"
                      value={v.width}
                      min={0}
                      max={100}
                      defaultValue={50}
                      unit="%"
                      onChange={(val) => setVoice(idx, { width: val })}
                    />
                  )}
                  <Knob
                    label="Level"
                    size="sm"
                    value={v.levelDb}
                    min={-36}
                    max={6}
                    step={0.5}
                    defaultValue={-7}
                    unit="dB"
                    onChange={(val) => setVoice(idx, { levelDb: val })}
                  />
                </div>

                <div className="tx-voice-foot">
                  <button
                    type="button"
                    className={`tx-trigger-btn${active ? ' is-triggered' : ''}`}
                    onPointerDown={() => {
                      if (v.latch) setVoice(idx, { enabled: !v.enabled, triggered: false });
                      else setVoice(idx, { triggered: true });
                    }}
                    onPointerUp={() => {
                      if (!v.latch) setVoice(idx, { triggered: false });
                    }}
                    onPointerLeave={() => {
                      if (!v.latch && v.triggered) setVoice(idx, { triggered: false });
                    }}
                  >
                    <Radio size={12} /> {v.latch ? (v.enabled ? 'Active' : 'Trigger') : 'Hold Trigger'}
                  </button>
                  <button
                    type="button"
                    className="tx-chip-btn"
                    title="Stuur alleen deze stem naar een los spoor"
                    onClick={() => onSendVoicesToTracks([idx], true)}
                  >
                    <Send size={11} /> Spoor
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="tx-harmony-bottom">
          <button
            type="button"
            className="tx-trigger-all"
            onPointerDown={() => triggerAll(true)}
            onPointerUp={() => triggerAll(false)}
          >
            Trigger All
          </button>
          <button type="button" className="tx-chip-btn" onClick={allOff}>
            All Off
          </button>
          <span className="tx-spacer" />
          <button
            type="button"
            className="tx-chip-btn"
            onClick={() => onSendVoicesToTracks([0, 1, 2, 3], false)}
            title="Voeg 4 droge harmoniepartijen toe als uitgelijnde sporen"
          >
            Send Dry Voices
          </button>
          <button
            type="button"
            className="tx-primary-btn"
            onClick={() => onSendVoicesToTracks([0, 1, 2, 3], true)}
            title="Stuur bewerkte harmonie-stems naar aparte sporen (dempt interne stemmen tegen dubbel afspelen)"
          >
            <Send size={12} /> Send Voices to Tracks
          </button>
        </div>
      </section>

      {/* Right column: Shared controls + Harmony Mix bus (Envelope, EQ, Gate, Width, Level) */}
      <aside className="tx-harmony-right" aria-label="Harmony Mix">
        <div className="tx-hmix-block">
          <div className="tx-hmix-title">Shared Timing &amp; Feel</div>
          <div className="tx-hmix-row">
            <Knob
              label="Naturalize"
              size="sm"
              value={h.naturalize}
              min={0}
              max={100}
              defaultValue={50}
              unit="%"
              onChange={(v) => setH({ naturalize: v })}
            />
            <Knob
              label="Transition"
              size="sm"
              value={h.transitionMs}
              min={0}
              max={500}
              defaultValue={125}
              unit="ms"
              onChange={(v) => setH({ transitionMs: v })}
            />
            <Knob
              label="Pitch Var"
              size="sm"
              value={h.pitchVar}
              min={0}
              max={50}
              defaultValue={8}
              unit="ct"
              onChange={(v) => setH({ pitchVar: v })}
            />
            <Knob
              label="Timing Var"
              size="sm"
              value={h.timingVar}
              min={0}
              max={50}
              defaultValue={12}
              unit="ms"
              disabled={!h.timingEnabled}
              disabledReason="Timing Variation uitgeschakeld"
              onChange={(v) => setH({ timingVar: v })}
            />
          </div>
          <label className="tx-inline-check">
            <input
              type="checkbox"
              checked={h.timingEnabled}
              onChange={(e) => setH({ timingEnabled: e.target.checked })}
            />
            Timing spread actief (live: positieve vertragingen)
          </label>
        </div>

        <div className="tx-hmix-block">
          <div className="tx-hmix-title">
            Envelope
            <button
              type="button"
              className="tx-mini-preset"
              onClick={() => setH({ envelope: { attackMs: 500, releaseMs: 250 } })}
            >
              Koor 500/250
            </button>
            <button
              type="button"
              className="tx-mini-preset"
              onClick={() => setH({ envelope: { attackMs: 25, releaseMs: 110 } })}
            >
              Kort 25/110
            </button>
          </div>
          <div className="tx-hmix-row">
            <Knob
              label="Attack"
              size="sm"
              value={h.envelope.attackMs}
              min={0}
              max={2000}
              defaultValue={45}
              unit="ms"
              onChange={(v) => setH({ envelope: { ...h.envelope, attackMs: v } })}
            />
            <Knob
              label="Release"
              size="sm"
              value={h.envelope.releaseMs}
              min={0}
              max={2000}
              defaultValue={180}
              unit="ms"
              onChange={(v) => setH({ envelope: { ...h.envelope, releaseMs: v } })}
            />
            <Knob
              label="Width"
              size="sm"
              value={h.width}
              min={0}
              max={100}
              defaultValue={50}
              format={(w) => (w === 0 ? 'Mono' : w === 50 ? '50%' : `${Math.round(w)}%`)}
              onChange={(v) => setH({ width: v })}
            />
            <Knob
              label="Level"
              size="sm"
              value={h.levelDb}
              min={-36}
              max={6}
              step={0.5}
              defaultValue={-3}
              unit="dB"
              onChange={(v) => setH({ levelDb: v })}
            />
          </div>
          <div className="tx-mini-bar" title="Harmony bus sommeter">
            <div className="tx-mini-fill" style={{ width: `${Math.round(sumPeak * 100)}%` }} />
          </div>
        </div>

        <div className="tx-hmix-block">
          <div className="tx-hmix-title">
            <label className="tx-inline-check">
              <input
                type="checkbox"
                checked={h.eq.enabled}
                onChange={(e) => setH({ eq: { ...h.eq, enabled: e.target.checked } })}
              />
              Equalizer
            </label>
            <div className="tx-seg">
              {(['highpass', 'peaking', 'lowpass'] as const).map((tp) => (
                <button
                  key={tp}
                  type="button"
                  aria-pressed={h.eq.type === tp}
                  onClick={() => setH({ eq: { ...h.eq, type: tp, enabled: true } })}
                >
                  {tp === 'highpass' ? 'HP' : tp === 'peaking' ? 'Bell' : 'LP'}
                </button>
              ))}
            </div>
          </div>
          <div className="tx-hmix-row">
            <Knob
              label="Freq"
              size="sm"
              value={h.eq.freq}
              min={18}
              max={16000}
              defaultValue={180}
              unit="Hz"
              disabled={!h.eq.enabled}
              onChange={(v) => setH({ eq: { ...h.eq, freq: v } })}
            />
            {h.eq.type === 'peaking' ? (
              <>
                <Knob
                  label="Q"
                  size="sm"
                  value={h.eq.q}
                  min={0.3}
                  max={8}
                  step={0.1}
                  defaultValue={1}
                  disabled={!h.eq.enabled}
                  onChange={(v) => setH({ eq: { ...h.eq, q: v } })}
                />
                <Knob
                  label="Gain"
                  size="sm"
                  bipolar
                  value={h.eq.gain}
                  min={-15}
                  max={15}
                  step={0.5}
                  defaultValue={0}
                  unit="dB"
                  disabled={!h.eq.enabled}
                  onChange={(v) => setH({ eq: { ...h.eq, gain: v } })}
                />
              </>
            ) : (
              <div className="tx-slope-grid" aria-label="Filterhelling dB per octaaf">
                {([6, 12, 18, 24] as const).map((sl) => (
                  <button
                    key={sl}
                    type="button"
                    className={`tx-chip-btn${h.eq.slope === sl ? ' is-active' : ''}`}
                    disabled={!h.eq.enabled}
                    onClick={() => setH({ eq: { ...h.eq, slope: sl } })}
                  >
                    {sl} dB
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="tx-hmix-block">
          <div className="tx-hmix-title">
            <label className="tx-inline-check">
              <input
                type="checkbox"
                checked={h.gate.enabled}
                onChange={(e) => setH({ gate: { ...h.gate, enabled: e.target.checked } })}
              />
              Gate
            </label>
            <div className="tx-seg">
              <button
                type="button"
                aria-pressed={h.gate.sidechain === 'internal'}
                onClick={() => setH({ gate: { ...h.gate, sidechain: 'internal' } })}
              >
                Int
              </button>
              <button
                type="button"
                aria-pressed={h.gate.sidechain === 'external'}
                onClick={() => setH({ gate: { ...h.gate, sidechain: 'external' } })}
              >
                Ext
              </button>
            </div>
          </div>
          <div className="tx-hmix-row">
            <Knob
              label="Threshold"
              size="sm"
              value={h.gate.thresholdDb}
              min={-80}
              max={0}
              defaultValue={-70}
              unit="dBFS"
              disabled={!h.gate.enabled}
              onChange={(v) => setH({ gate: { ...h.gate, thresholdDb: v } })}
            />
            {h.gate.sidechain === 'external' && (
              <select
                className="tx-voice-select"
                aria-label="External gate sidechain track"
                value={h.gate.externalTrackId ?? ''}
                onChange={(e) => setH({ gate: { ...h.gate, externalTrackId: e.target.value || undefined } })}
              >
                <option value="">Kies spoor…</option>
                {tracks.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
