import { StereoCompressor } from '../suite/mixingDSP';
import type { Device } from '../suite/spec';

// Zero attack on a rising sweep gives the static response without waiting for the envelope.
// This local calculation never touches the audio graph or the stored time constants.
export function Transfer({ device }: { device: Device }) {
  const probe = new StereoCompressor(48000);
  const params = { ...device.params, attack: 0 };
  probe.configure(params);
  const points = Array.from({ length: 161 }, (_, i) => {
    const input = 10 ** ((i / 2 - 80) / 20);
    probe.process(input, input, params, device.enabled);
    const y = -20 * Math.log10(probe.l);
    return i / 2 + ',' + y.toFixed(3);
  });
  const knee = 80 + device.params.threshold;
  return (
    <figure style={{ margin: '8px auto', maxWidth: 215 }}>
      <svg viewBox="-4 -14 89 104" role="img" aria-label="Compressor static transfer" width="100%">
        <rect width={80} height={80} fill="#071325" rx={2} />
        {[0, 20, 40, 60, 80].map((x) => (
          <path key={x} stroke="#2a3a50" strokeWidth=".35" d={'M0 ' + x + 'h80 M' + x + ' 0v80'} />
        ))}
        <path d="M0 80L80 0" stroke="#688196" strokeDasharray="2 2" strokeWidth=".6" />
        <path d={'M' + knee + ' 0v80'} stroke="#cb9eff" strokeWidth=".6" />
        <polyline points={points.join(' ')} stroke="#66f7d8" strokeWidth="1.1" fill="none" />
        <g fill="#bed6eb" fontSize="5">
          <text y="-6">Out · dB</text>
          <text x="0" y="87">
            −80
          </text>
          <text x="80" y="87" textAnchor="end">
            Input · 0 dB
          </text>
        </g>
      </svg>
      <figcaption>
        Static response ·{' '}
        {device.enabled ? device.params.threshold + ' dB · ' + device.params.ratio + '∶1' : 'Bypass'}
      </figcaption>
    </figure>
  );
}
