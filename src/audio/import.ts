export type DecodedAudio = {
  data: Float32Array;
  sampleRate: number;
  duration: number;
};

/**
 * Decode a user-selected audio file and fold it to mono. The browser handles
 * WAV, MP3, M4A/AAC, OGG and anything else it can normally play.
 */
export async function decodeAudioFile(file: File): Promise<DecodedAudio> {
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) throw new Error('Audio decoding is not supported in this browser.');

  const arrayBuffer = await file.arrayBuffer();
  const ctx = new Ctor();
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(arrayBuffer);
  } catch {
    throw new Error('Could not decode that file. Try a WAV, MP3, M4A, OGG or FLAC file.');
  } finally {
    void ctx.close().catch(() => undefined);
  }

  const frames = buffer.length;
  if (frames === 0) throw new Error('That audio file is empty.');
  const mono = new Float32Array(frames);
  const channels = buffer.numberOfChannels;
  for (let c = 0; c < channels; c += 1) {
    const channel = buffer.getChannelData(c);
    for (let i = 0; i < frames; i += 1) mono[i] += channel[i];
  }
  if (channels > 1) {
    const scale = 1 / channels;
    for (let i = 0; i < frames; i += 1) mono[i] *= scale;
  }
  return { data: mono, sampleRate: buffer.sampleRate, duration: frames / buffer.sampleRate };
}
