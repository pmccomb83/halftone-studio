type BiquadCoefficients = {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
};

/**
 * K-weighting filters from ITU-R BS.1770-4, rebuilt for any sample rate
 * with the bilinear transform (the same approach used by pyloudnorm).
 */
function kWeighting(fs: number): [BiquadCoefficients, BiquadCoefficients] {
  // Stage 1: high shelf (+4 dB above ~1.7 kHz)
  const shelfGainDb = 3.999843853973347;
  const shelfQ = 0.7071752369554196;
  const shelfFc = 1681.974450955533;
  const k1 = Math.tan((Math.PI * shelfFc) / fs);
  const vh = 10 ** (shelfGainDb / 20);
  const vb = vh ** 0.4996667741545416;
  const a0 = 1 + k1 / shelfQ + k1 * k1;
  const shelf: BiquadCoefficients = {
    b0: (vh + (vb * k1) / shelfQ + k1 * k1) / a0,
    b1: (2 * (k1 * k1 - vh)) / a0,
    b2: (vh - (vb * k1) / shelfQ + k1 * k1) / a0,
    a1: (2 * (k1 * k1 - 1)) / a0,
    a2: (1 - k1 / shelfQ + k1 * k1) / a0,
  };

  // Stage 2: high-pass (RLB weighting, ~38 Hz)
  const hpQ = 0.5003270373238773;
  const hpFc = 38.13547087602444;
  const k2 = Math.tan((Math.PI * hpFc) / fs);
  const hpA0 = 1 + k2 / hpQ + k2 * k2;
  const highPass: BiquadCoefficients = {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (k2 * k2 - 1)) / hpA0,
    a2: (1 - k2 / hpQ + k2 * k2) / hpA0,
  };

  return [shelf, highPass];
}

function filterInPlace(samples: Float32Array, coefficients: BiquadCoefficients): void {
  const { b0, b1, b2, a1, a2 } = coefficients;
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    samples[i] = y;
  }
}

/**
 * Integrated loudness in LUFS with 400 ms blocks, 75% overlap and
 * absolute (-70 LUFS) plus relative (-10 LU) gating.
 */
export function integratedLoudness(channels: Float32Array[], sampleRate: number): number {
  if (channels.length === 0 || sampleRate <= 0) return -Infinity;
  const length = channels.reduce((max, channel) => Math.max(max, channel.length), 0);
  if (length === 0) return -Infinity;

  const [shelf, highPass] = kWeighting(sampleRate);
  const weighted = channels.map((channel) => {
    const copy = new Float32Array(channel.length);
    copy.set(channel);
    filterInPlace(copy, shelf);
    filterInPlace(copy, highPass);
    return copy;
  });

  const blockSize = Math.round(0.4 * sampleRate);
  const hopSize = Math.round(0.1 * sampleRate);

  if (length < blockSize) {
    // Gating needs at least one 400 ms block. Short clips use the ungated
    // K-weighted mean over the frames that exist.
    let sum = 0;
    for (const channel of weighted) {
      for (let i = 0; i < channel.length; i += 1) sum += channel[i] * channel[i];
    }
    const energy = sum / length;
    return energy > 0 ? -0.691 + 10 * Math.log10(energy) : -Infinity;
  }

  const energies: number[] = [];
  for (let start = 0; start + blockSize <= length; start += hopSize) {
    let sum = 0;
    for (const channel of weighted) {
      const end = Math.min(start + blockSize, channel.length);
      for (let i = start; i < end; i += 1) sum += channel[i] * channel[i];
    }
    // Missing tail frames (when one channel is shorter) count as silence.
    const energy = sum / blockSize;
    if (energy <= 0) continue;
    const blockLoudness = -0.691 + 10 * Math.log10(energy);
    if (blockLoudness > -70) energies.push(energy);
  }

  if (energies.length === 0) return -Infinity;

  const absoluteMean = energies.reduce((sum, energy) => sum + energy, 0) / energies.length;
  const relativeGate = -0.691 + 10 * Math.log10(absoluteMean) - 10;
  const gated = energies.filter((energy) => -0.691 + 10 * Math.log10(energy) > relativeGate);
  if (gated.length === 0) return -Infinity;
  const gatedMean = gated.reduce((sum, energy) => sum + energy, 0) / gated.length;
  return -0.691 + 10 * Math.log10(gatedMean);
}

export function integratedLoudnessOfBuffer(buffer: AudioBuffer): number {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    channels.push(buffer.getChannelData(c));
  }
  return integratedLoudness(channels, buffer.sampleRate);
}

/** Sample peak in dBFS across all channels. Returns -Infinity for silence. */
export function peakDbOfChannels(channels: Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      const value = channel[i];
      const magnitude = value < 0 ? -value : value;
      if (magnitude > peak) peak = magnitude;
    }
  }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}

export function peakDbOfBuffer(buffer: AudioBuffer): number {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    channels.push(buffer.getChannelData(c));
  }
  return peakDbOfChannels(channels);
}

export function bufferChannels(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    // Copy so a Web Audio buffer never aliases an encoded or edited copy.
    channels.push(new Float32Array(buffer.getChannelData(c)));
  }
  return channels;
}
