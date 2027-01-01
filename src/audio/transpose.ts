const FFT_SIZE = 2048;
const HALF = FFT_SIZE / 2;
const SYNTH_HOP = 512;
const TWO_PI = Math.PI * 2;

const WINDOW = (() => {
  const window = new Float64Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i += 1) {
    window[i] = 0.5 - 0.5 * Math.cos((TWO_PI * i) / FFT_SIZE);
  }
  return window;
})();

function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tempRe = re[i];
      re[i] = re[j];
      re[j] = tempRe;
      const tempIm = im[i];
      im[i] = im[j];
      im[j] = tempIm;
    }
  }

  for (let length = 2; length <= n; length <<= 1) {
    const angle = ((inverse ? 1 : -1) * TWO_PI) / length;
    const stepRe = Math.cos(angle);
    const stepIm = Math.sin(angle);
    const half = length >> 1;
    for (let start = 0; start < n; start += length) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j += 1) {
        const a = start + j;
        const b = a + half;
        const bRe = re[b] * wRe - im[b] * wIm;
        const bIm = re[b] * wIm + im[b] * wRe;
        re[b] = re[a] - bRe;
        im[b] = im[a] - bIm;
        re[a] += bRe;
        im[a] += bIm;
        const nextRe = wRe * stepRe - wIm * stepIm;
        wIm = wRe * stepIm + wIm * stepRe;
        wRe = nextRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i += 1) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/** Resample to change pitch and speed together. */
function resampleLinear(input: Float32Array, factor: number): Float32Array {
  const length = Math.max(1, Math.round(input.length / factor));
  const output = new Float32Array(length);
  const step = input.length / length;
  for (let i = 0; i < length; i += 1) {
    const position = i * step;
    const index = Math.floor(position);
    const fraction = position - index;
    const current = input[Math.min(index, input.length - 1)];
    const next = index + 1 < input.length ? input[index + 1] : 0;
    output[i] = current + (next - current) * fraction;
  }
  return output;
}

/** Time-stretch with a phase vocoder so pitch and speed are independent. */
function timeStretch(input: Float32Array, stretch: number, targetLength: number): Float32Array {
  const analysisHop = SYNTH_HOP / stretch;
  const frameCount = Math.ceil(input.length / analysisHop) + 2;
  const output = new Float32Array(targetLength);
  const weights = new Float32Array(targetLength);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const previousPhase = new Float64Array(HALF + 1);
  const synthesisPhase = new Float64Array(HALF + 1);

  for (let frame = 0; frame < frameCount; frame += 1) {
    const center = frame * analysisHop;
    const start = center - HALF;
    for (let i = 0; i < FFT_SIZE; i += 1) {
      const position = start + i;
      let value = 0;
      if (position >= 0 && position < input.length) {
        const index = Math.floor(position);
        const fraction = position - index;
        const current = input[index];
        const next = index + 1 < input.length ? input[index + 1] : 0;
        value = current + (next - current) * fraction;
      }
      re[i] = value * WINDOW[i];
      im[i] = 0;
    }

    fft(re, im, false);

    const firstFrame = frame === 0;
    for (let k = 1; k < HALF; k += 1) {
      const real = re[k];
      const imag = im[k];
      const magnitude = Math.hypot(real, imag);
      const phase = Math.atan2(imag, real);
      if (firstFrame) {
        synthesisPhase[k] = phase;
      } else {
        const expected = (TWO_PI * k * analysisHop) / FFT_SIZE;
        let delta = phase - previousPhase[k] - expected;
        delta -= TWO_PI * Math.round(delta / TWO_PI);
        synthesisPhase[k] +=
          (TWO_PI * k * SYNTH_HOP) / FFT_SIZE + delta * (SYNTH_HOP / analysisHop);
      }
      previousPhase[k] = phase;
      const nextReal = magnitude * Math.cos(synthesisPhase[k]);
      const nextImag = magnitude * Math.sin(synthesisPhase[k]);
      re[k] = nextReal;
      im[k] = nextImag;
      re[FFT_SIZE - k] = nextReal;
      im[FFT_SIZE - k] = -nextImag;
    }
    re[0] = Math.abs(re[0]);
    im[0] = 0;
    re[HALF] = Math.abs(re[HALF]);
    im[HALF] = 0;

    fft(re, im, true);

    const outputStart = frame * SYNTH_HOP - HALF;
    for (let i = 0; i < FFT_SIZE; i += 1) {
      const index = outputStart + i;
      if (index < 0 || index >= targetLength) continue;
      const weight = WINDOW[i];
      output[index] += re[i] * weight;
      weights[index] += weight * weight;
    }
  }

  for (let i = 0; i < targetLength; i += 1) {
    if (weights[i] > 1e-8) output[i] /= weights[i];
  }
  return output;
}

/**
 * Change the length of the audio by a factor and keep the pitch.
 * A factor above 1 makes it longer and slower; below 1 makes it shorter and faster.
 */
export function stretchAudio(data: Float32Array, factor: number): Float32Array {
  if (data.length === 0 || factor === 1 || !Number.isFinite(factor) || factor <= 0) return data;
  const targetLength = Math.max(1, Math.round(data.length * factor));
  return timeStretch(data, factor, targetLength);
}

/**
 * Shift pitch by a number of semitones and keep the original length.
 * Positive values transpose up; negative values transpose down.
 */
export function transposeAudio(data: Float32Array, semitones: number): Float32Array {
  if (data.length === 0 || semitones === 0 || !Number.isFinite(semitones)) return data;
  const factor = 2 ** (semitones / 12);
  const resampled = resampleLinear(data, factor);
  return timeStretch(resampled, factor, data.length);
}
