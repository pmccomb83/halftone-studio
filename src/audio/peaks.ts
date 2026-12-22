/** Normalised waveform peaks (0..1) for a single channel. */
export function computePeaks(samples: Float32Array, bins = 96): number[] {
  const result = new Array<number>(bins).fill(0);
  if (samples.length === 0) return result;

  const blockSize = samples.length / bins;
  let highest = 0;

  for (let bin = 0; bin < bins; bin += 1) {
    const start = Math.floor(bin * blockSize);
    const end = Math.max(start + 1, Math.floor((bin + 1) * blockSize));
    let peak = 0;
    for (let i = start; i < end && i < samples.length; i += 1) {
      const magnitude = Math.abs(samples[i]);
      if (magnitude > peak) peak = magnitude;
    }
    result[bin] = peak;
    if (peak > highest) highest = peak;
  }

  if (highest <= 0) return result;
  return result.map((peak) => Math.min(1, Math.pow(peak / highest, 0.8)));
}

export function mixPeakBuckets(peaks: number[], count: number): number[] {
  if (peaks.length === 0) return new Array<number>(count).fill(0);
  const out = new Array<number>(count).fill(0);
  for (let i = 0; i < count; i += 1) {
    const start = Math.floor((i / count) * peaks.length);
    const end = Math.max(start + 1, Math.floor(((i + 1) / count) * peaks.length));
    let peak = 0;
    for (let j = start; j < end && j < peaks.length; j += 1) {
      if (peaks[j] > peak) peak = peaks[j];
    }
    out[i] = peak;
  }
  return out;
}

/** Peaks for the trimmed part of a clip, resampled into `count` bars. */
export function clipPeakBuckets(
  peaks: number[],
  sourceSeconds: number,
  offsetSeconds: number,
  durationSeconds: number,
  count: number,
): number[] {
  const out = new Array<number>(count).fill(0);
  if (peaks.length === 0 || sourceSeconds <= 0 || durationSeconds <= 0) return out;

  const rangeStart = Math.max(0, offsetSeconds / sourceSeconds);
  const rangeEnd = Math.min(1, (offsetSeconds + durationSeconds) / sourceSeconds);
  for (let i = 0; i < count; i += 1) {
    const relStart = rangeStart + (rangeEnd - rangeStart) * (i / count);
    const relEnd = rangeStart + (rangeEnd - rangeStart) * ((i + 1) / count);
    const start = Math.floor(relStart * peaks.length);
    const end = Math.max(start + 1, Math.ceil(relEnd * peaks.length));
    let peak = 0;
    for (let j = start; j < end && j < peaks.length; j += 1) {
      if (peaks[j] > peak) peak = peaks[j];
    }
    out[i] = peak;
  }
  return out;
}
