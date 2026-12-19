export type SpaceTelemetryFrame = {
  kind: 'jd-space';
  t: number;
  dryPeak: number;
  wetPeakL: number;
  wetPeakR: number;
  wetRmsL: number;
  wetRmsR: number;
  outPeak: number;
  correlation: number;
};

export type EchoTelemetryFrame = {
  kind: 'jd-echo';
  t: number;
  dryPeak: number;
  wetPeakL: number;
  wetPeakR: number;
  outPeak: number;
  leftMs: number;
  rightMs: number;
};

export type CleanTelemetryFrame = {
  kind: 'jd-clean';
  t: number;
  dryPeak: number;
  outPeak: number;
  reductionDb: number;
  gateOpen: boolean;
};

export type GridTelemetryFrame = {
  kind: 'jd-grid';
  t: number;
  phase: number;
  delayMs: number;
  vol: number;
  pattern: number;
  dryPeak: number;
  outPeak: number;
};

export type SuiteTelemetryFrame =
  | SpaceTelemetryFrame
  | EchoTelemetryFrame
  | CleanTelemetryFrame
  | GridTelemetryFrame;

export type SuiteTelemetryMap = Record<string, SuiteTelemetryFrame[]>;

/** Binary-search the latest telemetry frame at or before timestamp `seconds`. */
export function telemetryAtTime<T extends { t: number }>(frames: T[] | undefined, seconds: number): T | undefined {
  if (!frames || !frames.length) return undefined;
  if (seconds <= frames[0].t) return frames[0];
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= seconds) lo = mid;
    else hi = mid - 1;
  }
  return frames[lo];
}

/** Lookup the 30 Hz limiter meter frame `[inPeak, outPeak, grLin, worstT]` at playback time `seconds`. */
export function guardMeterAtTime(frames: number[][] | undefined, seconds: number): number[] | undefined {
  if (!frames || !frames.length) return undefined;
  const idx = Math.max(0, Math.min(frames.length - 1, Math.floor(Math.max(0, seconds) * 30)));
  return frames[idx];
}
