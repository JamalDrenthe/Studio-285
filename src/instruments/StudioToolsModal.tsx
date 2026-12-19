import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Mic, MicOff, Volume2, X } from 'lucide-react';
import { createInstrumentInstance } from './catalog';
import { startInstrumentVoice } from './engine';
import type { Key } from '../vocal/pitch/model';

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const FIFTHS_MAJOR = [
  { root: 0, label: 'C', minor: 'Am', sharpsFlats: '0' },
  { root: 7, label: 'G', minor: 'Em', sharpsFlats: '1♯' },
  { root: 2, label: 'D', minor: 'Bm', sharpsFlats: '2♯' },
  { root: 9, label: 'A', minor: 'F♯m', sharpsFlats: '3♯' },
  { root: 4, label: 'E', minor: 'C♯m', sharpsFlats: '4♯' },
  { root: 11, label: 'B', minor: 'G♯m', sharpsFlats: '5♯' },
  { root: 6, label: 'F♯', minor: 'D♯m', sharpsFlats: '6♯/6♭' },
  { root: 1, label: 'D♭', minor: 'B♭m', sharpsFlats: '5♭' },
  { root: 8, label: 'A♭', minor: 'Fm', sharpsFlats: '4♭' },
  { root: 3, label: 'E♭', minor: 'Cm', sharpsFlats: '3♭' },
  { root: 10, label: 'B♭', minor: 'Gm', sharpsFlats: '2♭' },
  { root: 5, label: 'F', minor: 'Dm', sharpsFlats: '1♭' },
];

const MAJOR_DEGREES = [
  { roman: 'I', semi: 0, quality: 'maj', intervals: [0, 4, 7] },
  { roman: 'ii', semi: 2, quality: 'min', intervals: [0, 3, 7] },
  { roman: 'iii', semi: 4, quality: 'min', intervals: [0, 3, 7] },
  { roman: 'IV', semi: 5, quality: 'maj', intervals: [0, 4, 7] },
  { roman: 'V', semi: 7, quality: 'maj', intervals: [0, 4, 7] },
  { roman: 'vi', semi: 9, quality: 'min', intervals: [0, 3, 7] },
  { roman: 'vii°', semi: 11, quality: 'dim', intervals: [0, 3, 6] },
];

const MINOR_DEGREES = [
  { roman: 'i', semi: 0, quality: 'min', intervals: [0, 3, 7] },
  { roman: 'ii°', semi: 2, quality: 'dim', intervals: [0, 3, 6] },
  { roman: 'III', semi: 3, quality: 'maj', intervals: [0, 4, 7] },
  { roman: 'iv', semi: 5, quality: 'min', intervals: [0, 3, 7] },
  { roman: 'v', semi: 7, quality: 'min', intervals: [0, 3, 7] },
  { roman: 'VI', semi: 8, quality: 'maj', intervals: [0, 4, 7] },
  { roman: 'VII', semi: 10, quality: 'maj', intervals: [0, 4, 7] },
];

/** Clean normalized autocorrelation pitch detector (local, zero external deps). */
export function detectPitchHz(samples: Float32Array, sampleRate: number): { hz: number; rms: number } | null {
  let sq = 0;
  for (let i = 0; i < samples.length; i++) sq += samples[i] * samples[i];
  const rms = Math.sqrt(sq / samples.length);
  if (rms < 0.008) return null;

  const minLag = Math.floor(sampleRate / 1200);
  const maxLag = Math.min(samples.length >> 1, Math.ceil(sampleRate / 65));
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let d1 = 0;
    let d2 = 0;
    const len = samples.length - lag;
    for (let i = 0; i < len; i += 2) {
      const a = samples[i];
      const b = samples[i + lag];
      num += a * b;
      d1 += a * a;
      d2 += b * b;
    }
    const corr = d1 > 1e-9 && d2 > 1e-9 ? num / Math.sqrt(d1 * d2) : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  if (bestLag < 0 || bestCorr < 0.72) return null;
  return { hz: sampleRate / bestLag, rms };
}

export function hzToNoteInfo(hz: number, a4 = 440): { note: string; octave: number; cents: number; midi: number } {
  const midiFloat = 69 + 12 * Math.log2(hz / a4);
  const midi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midi) * 100);
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return { note: NOTE_NAMES[pc], octave, cents, midi };
}

export type StudioToolsModalProps = {
  initialTab?: 'tuner' | 'fifths';
  projectKey?: Key;
  getAudioHost: () => Promise<{ ctx: AudioContext; dest: AudioNode }>;
  onApplyProjectKey?: (key: Key) => void;
  onClose: () => void;
};

export const StudioToolsModal: React.FC<StudioToolsModalProps> = ({
  initialTab = 'tuner',
  projectKey,
  getAudioHost,
  onApplyProjectKey,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<'tuner' | 'fifths'>(initialTab);

  // Chromatic Tuner state
  const [a4, setA4] = useState(440);
  const [micActive, setMicActive] = useState(false);
  const [micPending, setMicPending] = useState(false);
  const micAttempt = useRef(0);
  const pendingRef = useRef(false);
  const [tunerError, setTunerError] = useState('');
  const [tunerReading, setTunerReading] = useState<{
    note: string;
    octave: number;
    cents: number;
    hz: number;
  } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const tunerCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef(0);
  const a4Ref = useRef(a4);
  a4Ref.current = a4;

  // Circle of Fifths state
  const [selectedRoot, setSelectedRoot] = useState<number>(projectKey?.root ?? 0);
  const [selectedMode, setSelectedMode] = useState<'major' | 'minor'>(
    projectKey?.mode === 'minor' ? 'minor' : 'major',
  );
  const [statusMsg, setStatusMsg] = useState('Klaar · lokale analyse- en harmoniehulpmiddelen');

  const stopTuner = () => {
    micAttempt.current++;
    pendingRef.current = false;
    setMicPending(false);
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    if (tunerCtxRef.current) {
      void tunerCtxRef.current.close().catch(()=>{});
      tunerCtxRef.current = null;
    }
    setMicActive(false);
    setTunerReading(null);
  };

  useEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open) el.showModal();
    const onVis = () => {
      if (document.hidden) stopTuner();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      stopTuner();
      if (el?.open) el.close();
    };
  }, []);

  const toggleMicTuner = async () => {
    setTunerError('');
    if (pendingRef.current) return;
    if (micActive) {
      stopTuner();
      setStatusMsg('Chromatische tuner gestopt.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setTunerError('Microfooninvoer is niet beschikbaar in deze browser.');
      return;
    }
    const attempt = ++micAttempt.current;
    pendingRef.current = true;
    setMicPending(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      if (attempt !== micAttempt.current || !dialogRef.current?.open || document.hidden) {
        stream.getTracks().forEach(track=>track.stop());
        return;
      }
      streamRef.current = stream;
      const ctx = new AudioContext();
      tunerCtxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();
      if (attempt !== micAttempt.current) return;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      setMicActive(true);
      setStatusMsg(`Chromatische tuner actief (A4 = ${a4Ref.current} Hz)`);

      let last = 0;
      const poll = (now: number) => {
        if (!streamRef.current || document.hidden) {
          rafRef.current = 0;
          return;
        }
        if (now - last >= 60) {
          last = now;
          analyser.getFloatTimeDomainData(buf);
          const detected = detectPitchHz(buf, ctx.sampleRate);
          if (detected) {
            const info = hzToNoteInfo(detected.hz, a4Ref.current);
            setTunerReading({ ...info, hz: detected.hz });
          } else {
            setTunerReading(null);
          }
        }
        rafRef.current = requestAnimationFrame(poll);
      };
      rafRef.current = requestAnimationFrame(poll);
    } catch (e) {
      if (attempt === micAttempt.current) {
        stopTuner();
        setTunerError(e instanceof Error ? e.message : 'Microfoontoegang geweigerd.');
      }
    } finally {
      if (attempt === micAttempt.current) {
        pendingRef.current = false;
        setMicPending(false);
      }
    }
  };

  const auditionRefTone = async (hz: number) => {
    const { ctx, dest } = await getAudioHost();
    if (ctx.state === 'suspended') await ctx.resume();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = hz;
    const t = ctx.currentTime + 0.01;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 0.9);
    setStatusMsg(`Referentietoon ${hz.toFixed(1)} Hz afgespeeld.`);
  };

  const auditionChord = async (rootSemi: number, intervals: number[], label: string) => {
    const { ctx, dest } = await getAudioHost();
    if (ctx.state === 'suspended') await ctx.resume();
    const ep = createInstrumentInstance('jd-electrik-piano', 'Velvet Suitcase');
    const base = 60 + ((selectedRoot + rootSemi) % 12);
    const t = ctx.currentTime + 0.01;
    intervals.forEach((iv, idx) => {
      startInstrumentVoice(ctx, dest, ep, base + iv, t + idx * 0.022, 0.72, 0.9);
    });
    setStatusMsg(`Akkoord ${label} voorgeluisterd.`);
  };

  const degreesList = selectedMode === 'major' ? MAJOR_DEGREES : MINOR_DEGREES;
  const activeKeyName = `${NOTE_NAMES[selectedRoot]} ${selectedMode === 'major' ? 'Major' : 'Minor'}`;

  const fifthsItems = useMemo(() => FIFTHS_MAJOR, []);
  const cents = tunerReading?.cents ?? 0;
  const needleAngle = Math.max(-50, Math.min(50, cents)) * 1.1; // -55..+55 deg

  return (
    <dialog
      ref={dialogRef}
      className="jdi-dialog"
      style={{ width: 'min(95vw, 760px)' }}
      aria-label="JD Analyse en Hulpmiddelen"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="jdi-header">
        <strong>
          JD <span style={{ color: '#5eead4' }}>285</span> · ANALYSE &amp; HULPMIDDELEN
        </strong>
        <span className="jdi-grow" />
        <div className="jdi-row" role="tablist" aria-label="Hulpmiddel tabbladen">
          <button
            type="button"
            role="tab"
            className="jdi-btn"
            aria-selected={tab === 'tuner'}
            aria-pressed={tab === 'tuner'}
            onClick={() => setTab('tuner')}
          >
            <Mic size={14} /> Chromatische Tuner
          </button>
          <button
            type="button"
            role="tab"
            className="jdi-btn"
            aria-selected={tab === 'fifths'}
            aria-pressed={tab === 'fifths'}
            onClick={() => { stopTuner(); setTab('fifths'); }}
          >
            <Compass size={14} /> Kwintencirkel
          </button>
        </div>
        <button type="button" className="jdi-btn" onClick={onClose} aria-label="Sluit hulpmiddelen">
          <X size={15} /> Sluiten
        </button>
      </header>

      <div className="jdi-body">
        {tab === 'tuner' && (
          <section className="jdi-panel" aria-label="JD Chromatische Tuner">
            <div className="jdi-row">
              <div>
                <h2 style={{ margin: 0, fontSize: 19, color: '#5eead4' }}>JD Chromatische Tuner</h2>
                <small style={{ color: '#94a3b8' }}>
                  Echte microfoon-toonhoogtedetectie met instelbare A4-referentie, noot en cents.
                </small>
              </div>
              <span className="jdi-grow" />
              <label style={{ fontSize: 12, color: '#cbd5e1' }}>
                A4 referentie{' '}
                <input
                  type="number"
                  min={415}
                  max={466}
                  step={0.5}
                  value={a4}
                  onChange={(e) => setA4(Math.max(415, Math.min(466, Number(e.target.value) || 440)))}
                  style={{ width: 72, padding: '4px 6px', borderRadius: 6, background: '#0b1220', border: '1px solid #334155', color: '#f8fafc' }}
                />{' '}
                Hz
              </label>
              <button type="button" className="jdi-btn" onClick={() => void auditionRefTone(a4)}>
                <Volume2 size={13} /> A4 toon
              </button>
              <button
                type="button"
                className={`jdi-btn${micActive ? ' is-active' : ' is-primary'}`}
                aria-pressed={micActive}
                disabled={micPending}
                onClick={() => void toggleMicTuner()}
              >
                {micActive ? <MicOff size={14} /> : <Mic size={14} />} {micPending ? 'Wacht op microfoon' : micActive ? 'Stop Tuner' : 'Start Microfoon'}
              </button>
            </div>

            {tunerError && (
              <p role="alert" style={{ color: '#fde68a', margin: 0, fontSize: 12 }}>
                {tunerError}
              </p>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '8px 0' }}>
              <svg
                viewBox="0 0 360 175"
                style={{ width: 'min(100%, 380px)', height: 175 }}
                role="img"
                aria-label={
                  tunerReading
                    ? `Gedetecteerde noot ${tunerReading.note}${tunerReading.octave}, ${tunerReading.cents} cents, ${tunerReading.hz.toFixed(1)} Hz`
                    : 'Chromatische tuner: geen signaal'
                }
              >
                <path d="M 40 150 A 140 140 0 0 1 320 150" fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="10" strokeLinecap="round" />
                {[-50, -25, 0, 25, 50].map((ct) => {
                  const rad = ((ct * 1.1 - 90) * Math.PI) / 180;
                  const x1 = 180 + Math.cos(rad) * 126;
                  const y1 = 150 + Math.sin(rad) * 126;
                  const x2 = 180 + Math.cos(rad) * 146;
                  const y2 = 150 + Math.sin(rad) * 146;
                  return (
                    <g key={ct}>
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={ct === 0 ? '#5eead4' : '#64748b'} strokeWidth={ct === 0 ? 3 : 1.5} />
                      <text x={180 + Math.cos(rad) * 108} y={150 + Math.sin(rad) * 108 + 4} textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="ui-monospace, monospace">
                        {ct > 0 ? `+${ct}` : ct}
                      </text>
                    </g>
                  );
                })}
                {/* Needle */}
                <g transform={`rotate(${tunerReading ? needleAngle : 0} 180 150)`}>
                  <line
                    x1="180"
                    y1="150"
                    x2="180"
                    y2="28"
                    stroke={tunerReading ? (Math.abs(cents) <= 5 ? '#5eead4' : '#fbbf24') : '#475569'}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                </g>
                <circle cx="180" cy="150" r="8" fill="#5eead4" />
              </svg>

              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 44, fontWeight: 800, lineHeight: 1, color: tunerReading ? '#f8fafc' : '#64748b' }}>
                  {tunerReading ? `${tunerReading.note}${tunerReading.octave}` : '—'}
                </div>
                <div style={{ marginTop: 6, fontFamily: 'ui-monospace, monospace', fontSize: 13, color: tunerReading ? (Math.abs(cents) <= 5 ? '#5eead4' : '#fbbf24') : '#94a3b8' }}>
                  {tunerReading
                    ? `${cents >= 0 ? '+' : ''}${cents} cents · ${tunerReading.hz.toFixed(1)} Hz (A4=${a4} Hz)`
                    : micActive
                      ? 'Geen signaal · speel of zing een toon'
                      : 'Tuner in rust · klik Start Microfoon'}
                </div>
              </div>
            </div>
          </section>
        )}

        {tab === 'fifths' && (
          <section className="jdi-panel" aria-label="JD Kwintencirkel voor toonsoorten en akkoorden">
            <div className="jdi-row">
              <div>
                <h2 style={{ margin: 0, fontSize: 19, color: '#38bdf8' }}>JD Kwintencirkel · {activeKeyName}</h2>
                <small style={{ color: '#94a3b8' }}>
                  Kies een toonsoort op de cirkel, luister diatonische akkoorden voor en stel direct in als projecttoonsoort.
                </small>
              </div>
              <span className="jdi-grow" />
              <div className="jdi-row">
                <button
                  type="button"
                  className="jdi-btn"
                  aria-pressed={selectedMode === 'major'}
                  onClick={() => setSelectedMode('major')}
                >
                  Major
                </button>
                <button
                  type="button"
                  className="jdi-btn"
                  aria-pressed={selectedMode === 'minor'}
                  onClick={() => setSelectedMode('minor')}
                >
                  Minor
                </button>
                {onApplyProjectKey && (
                  <button
                    type="button"
                    className="jdi-btn is-primary"
                    onClick={() => {
                      onApplyProjectKey({
                        root: selectedRoot,
                        mode: selectedMode,
                        allowed: selectedMode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10],
                        source: 'JD Kwintencirkel',
                        locked: false,
                      });
                      setStatusMsg(`Projecttoonsoort ingesteld op ${activeKeyName}.`);
                    }}
                  >
                    Gebruik als projecttoonsoort
                  </button>
                )}
              </div>
            </div>

            <div className="jdi-fifths-layout">
              <svg viewBox="0 0 280 280" style={{ width: '100%', maxWidth: 280, margin: 'auto' }} role="group" aria-label="Kwintencirkel 12 toonsoorten">
                <circle cx="140" cy="140" r="122" fill="rgba(15,23,42,0.75)" stroke="rgba(148,163,184,0.22)" strokeWidth="1.5" />
                <circle cx="140" cy="140" r="78" fill="rgba(10,16,28,0.85)" stroke="rgba(148,163,184,0.18)" strokeWidth="1" />
                {fifthsItems.map((item, idx) => {
                  const angle = (idx / 12) * Math.PI * 2 - Math.PI / 2;
                  const ox = 140 + Math.cos(angle) * 100;
                  const oy = 140 + Math.sin(angle) * 100;
                  const ix = 140 + Math.cos(angle) * 60;
                  const iy = 140 + Math.sin(angle) * 60;
                  const minorRoot = (item.root + 9) % 12;
                  const majSelected = selectedMode === 'major' && selectedRoot === item.root;
                  const minSelected = selectedMode === 'minor' && selectedRoot === minorRoot;
                  return (
                    <g key={item.label}>
                      <g
                        role="button"
                        tabIndex={0}
                        aria-label={`${item.label} Major (${item.sharpsFlats})`}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                          setSelectedRoot(item.root);
                          setSelectedMode('major');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedRoot(item.root);
                            setSelectedMode('major');
                          }
                        }}
                      >
                        <circle cx={ox} cy={oy} r="17" fill={majSelected ? '#5eead4' : '#1e293b'} stroke={majSelected ? '#99f6e4' : '#334155'} />
                        <text x={ox} y={oy + 4} textAnchor="middle" fill={majSelected ? '#082f2b' : '#f8fafc'} fontSize="11" fontWeight="700">
                          {item.label}
                        </text>
                      </g>
                      <g
                        role="button"
                        tabIndex={0}
                        aria-label={`${item.minor} (${item.sharpsFlats})`}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                          setSelectedRoot(minorRoot);
                          setSelectedMode('minor');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedRoot(minorRoot);
                            setSelectedMode('minor');
                          }
                        }}
                      >
                        <circle cx={ix} cy={iy} r="13.5" fill={minSelected ? '#fbbf24' : '#0f172a'} stroke={minSelected ? '#fde68a' : '#263447'} />
                        <text x={ix} y={iy + 3.5} textAnchor="middle" fill={minSelected ? '#1f1604' : '#94a3b8'} fontSize="9" fontWeight="600">
                          {item.minor}
                        </text>
                      </g>
                    </g>
                  );
                })}
                <text x="140" y="137" textAnchor="middle" fill="#5eead4" fontSize="14" fontWeight="800">
                  {NOTE_NAMES[selectedRoot]}
                </text>
                <text x="140" y="152" textAnchor="middle" fill="#94a3b8" fontSize="10">
                  {selectedMode}
                </text>
              </svg>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <strong style={{ fontSize: 12, color: '#cbd5e1' }}>
                  Diatonische akkoorden in {activeKeyName} (klik om te beluisteren):
                </strong>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: 6 }}>
                  {degreesList.map((deg) => {
                    const noteName = NOTE_NAMES[(selectedRoot + deg.semi) % 12];
                    const suffix = deg.quality === 'min' ? 'm' : deg.quality === 'dim' ? '°' : '';
                    const chordLabel = `${noteName}${suffix}`;
                    return (
                      <button
                        key={deg.roman}
                        type="button"
                        className="jdi-btn"
                        style={{ flexDirection: 'column', padding: '8px 6px', height: 'auto' }}
                        onClick={() => void auditionChord(deg.semi, deg.intervals, `${deg.roman} · ${chordLabel}`)}
                      >
                        <small style={{ color: '#94a3b8', fontSize: 10 }}>{deg.roman}</small>
                        <strong style={{ fontSize: 13 }}>{chordLabel}</strong>
                      </button>
                    );
                  })}
                </div>
                <small style={{ color: '#94a3b8' }}>
                  Toonladder:{' '}
                  {degreesList.map((d) => NOTE_NAMES[(selectedRoot + d.semi) % 12]).join(' · ')}
                </small>
              </div>
            </div>
          </section>
        )}
      </div>

      <footer className="jdi-footer">
        <span className="jdi-grow" role="status" style={{ color: '#94a3b8', fontSize: 12 }}>
          {statusMsg}
        </span>
        <button type="button" className="jdi-btn is-primary" onClick={onClose}>
          Sluiten
        </button>
      </footer>
    </dialog>
  );
};
