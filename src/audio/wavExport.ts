/** Interleave stereo Web Audio samples as little-endian 16 bit PCM. */
export function encodeStereoWav(buffer: Pick<AudioBuffer, 'getChannelData' | 'length' | 'sampleRate'>): Blob {
  const size = buffer.length * 4;
  const bytes = new ArrayBuffer(44 + size);
  const view = new DataView(bytes);
  const tag = (offset: number, label: string) => {
    for (let i = 0; i < label.length; i++) view.setUint8(offset + i, label.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, size, true);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const pcm = (value: number) => {
    const sample = Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0;
    return Math.round(sample * (sample < 0 ? 32768 : 32767));
  };
  for (let i = 0; i < buffer.length; i++) {
    view.setInt16(44 + i * 4, pcm(left[i]), true);
    view.setInt16(46 + i * 4, pcm(right[i]), true);
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
