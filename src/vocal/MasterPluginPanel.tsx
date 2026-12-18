import { useEffect, useRef, type RefObject } from 'react';
import { X } from 'lucide-react';
import { Range } from './Controls';
import type { MasterParams, StereoAnalysers } from './masterPlugin';

function StereoPeakMeter({ source }: { source: () => StereoAnalysers | undefined }) {
  const current = useRef(source);
  current.current = source;
  const left = useRef<HTMLMeterElement>(null);
  const right = useRef<HTMLMeterElement>(null);
  const leftLabel = useRef<HTMLElement>(null);
  const rightLabel = useRef<HTMLElement>(null);
  useEffect(() => {
    const samples = new Float32Array(2048);
    let frame = 0;
    let last = 0;
    const draw = (now: number) => {
      if (document.hidden) {
        frame = 0;
        return;
      }
      if (now - last >= 50) {
        last = now;
        const nodes = current.current();
        for (const [i, meter, label] of [[0, left.current, leftLabel.current], [1, right.current, rightLabel.current]] as const) {
          let peak = 0;
          if (nodes?.[i]) {
            nodes[i].getFloatTimeDomainData(samples);
            for (const n of samples) peak = Math.max(peak, Math.abs(n));
          }
          if (meter && label) {
            const dbfs = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
            meter.value = Math.min(0, Math.max(-60, dbfs));
            meter.setAttribute('aria-valuetext', dbfs < -60 ? 'Below −60 dBFS' : dbfs.toFixed(1) + ' dBFS');
            label.textContent = dbfs < -60 ? '−∞' : dbfs.toFixed(1);
          }
        }
      }
      frame = requestAnimationFrame(draw);
    };
    const onVis = () => {
      if (document.hidden) {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      } else if (!frame) {
        frame = requestAnimationFrame(draw);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    if (!document.hidden) frame = requestAnimationFrame(draw);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return <section className="v-master-meter" aria-label="Stereo output meter">
    <h4>STEREO OUT <small>PEAK dBFS (−60 tot 0)</small></h4>
    <div><b>L</b><meter ref={left} aria-label="Left output peak" min={-60} max={0} value={-60} /><span ref={leftLabel} aria-hidden="true">−∞</span></div>
    <div><b>R</b><meter ref={right} aria-label="Right output peak" min={-60} max={0} value={-60} /><span ref={rightLabel} aria-hidden="true">−∞</span></div>
  </section>;
}

export function MasterPluginPanel({ values, update, source, heading, open, onClose, guard }: {
  guard?:import('../suite/spec').Device;
  values: MasterParams;
  update: (key: keyof MasterParams, value: number) => void;
  source: () => StereoAnalysers | undefined;
  heading: RefObject<HTMLHeadingElement | null>;
  open: boolean;
  onClose: () => void;
}) {
  return <section className="v-master-plugin" id="v-master-panel" aria-labelledby="v-master-title" hidden={!open}>
    <header className="v-rack-header">
      <div><small>STUDIO 285 · BUILT-IN PLUGIN</small><h3 id="v-master-title" ref={heading} tabIndex={-1}>Master · {guard?'JD PeakGuard':'Glue & Limiter'}</h3></div>
      <button type="button" aria-label="Hide Master controls" onClick={onClose}><X size={15} /></button>
    </header>
    {open && <div className="v-master-modules">
      <section>
        <h4>01 · Stage level</h4>
        <Range param={['Master level dB', -2, -60, 10, 0.5]} value={values.level} set={n => update('level', n)} />
      </section>
      {guard?<p>{guard.enabled?(guard.params.detector?'True Peak · '+guard.params.ceiling+' dBTP':'Sample Peak · '+guard.params.ceiling+' dBFS'):'Bypassed · protection off'}</p>:<><section>
        <h4>02 · Glue compressor</h4>
        <Range param={['Threshold dB', -9, -60, 0, 0.1]} value={values.threshold} set={n => update('threshold', n)} />
        <Range param={['Compression ratio', 2, 1, 20, 0.1]} value={values.ratio} set={n => update('ratio', n)} />
      </section>
      <section>
        <h4>03 · Peak limiter</h4>
        <Range param={['Ceiling dBFS', -1, -20, 0, 0.1]} value={values.ceiling} set={n => update('ceiling', n)} />
        <p className="v-meter-disclosure">Gain reduction: niet beschikbaar uit de klassieke Glue &amp; Limiter DSP-engine (open JD PeakGuard voor echte gain-reduction meting).</p>
      </section>
      </>}
      <StereoPeakMeter source={source} />
    </div>}
  </section>;
}
