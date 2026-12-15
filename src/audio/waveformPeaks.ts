/** Peak envelope from the actual source, including both sides of stereo. */
export function sourceWaveformPeaks(wave: AudioBuffer, bins = 512): number[] {
  const channels = Array.from({ length: wave.numberOfChannels }, (_, i) => wave.getChannelData(i));
  const result = Array.from({ length: Math.min(bins, wave.length) }, () => 0);
  for (let bin = 0; bin < result.length; bin++) {
    const first = Math.floor(bin * wave.length / result.length);
    const end = Math.floor((bin + 1) * wave.length / result.length);
    let peak = 0;
    for (const data of channels) {
      for (let i = first; i < end; i++) peak = Math.max(peak, Math.abs(data[i]));
    }
    result[bin] = Math.min(1, Math.round(peak * 1000) / 1000);
  }
  return result;
}
