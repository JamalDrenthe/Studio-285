export type SampleInfo = {
  star?: boolean;
  bpm?: number;
  seconds?: number;
  key?: string;
  tags?: string;
  kind?: '' | 'loop' | 'one shot';
};
export type Index = Record<string, SampleInfo>;
export const indexKey = (uid: string) => 'studio285.samples.v1.' + uid;
export function readIndex(json: string): Index {
  try {
    const obj = JSON.parse(json);
    return Object.fromEntries(
      Object.entries<SampleInfo>(obj).filter(
        ([id, m]) =>
          /^[0-9a-f]{64}$/.test(id) &&
          m &&
          typeof m === 'object' &&
          [m.tags, m.key].every((v) => v === undefined || (typeof v === 'string' && v.length <= 128)) &&
          [m.bpm, m.seconds].every((v) => v === undefined || (Number.isFinite(v) && v >= 0)) &&
          (m.kind === undefined || ['', 'loop', 'one shot'].includes(m.kind)) &&
          (m.star === undefined || typeof m.star === 'boolean'),
      ),
    );
  } catch {
    return {};
  }
}
export function sampleLabel(m: SampleInfo = {}) {
  return [
    m.star ? '★ favoriet' : '',
    m.kind,
    m.bpm ? m.bpm + ' BPM' : '',
    m.key,
    m.tags,
    m.seconds ? m.seconds.toFixed(2) + ' s' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
export function previewRate(m: SampleInfo, project: number) {
  if (m.kind !== 'loop' || !m.bpm || !Number.isFinite(project)) return;
  const ratio = project / m.bpm;
  return ratio >= 0.5 && ratio <= 2 ? ratio : undefined;
}
