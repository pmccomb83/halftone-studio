import type { DrumBars, DrumPattern, DrumTimeSignature } from '../types';

export const DEFAULT_DRUM_TIME_SIG: DrumTimeSignature = '4/4';

export type DrumTimeSigDef = {
  id: DrumTimeSignature;
  beats: number;
  /** Note value of one beat: 4 is a quarter note, 8 is an eighth note. */
  note: 4 | 8;
};

export const DRUM_TIME_SIGNATURES: DrumTimeSigDef[] = [
  { id: '4/4', beats: 4, note: 4 },
  { id: '3/4', beats: 3, note: 4 },
  { id: '2/4', beats: 2, note: 4 },
  { id: '5/4', beats: 5, note: 4 },
  { id: '6/8', beats: 6, note: 8 },
  { id: '7/8', beats: 7, note: 8 },
];

const TIME_SIG_BY_ID = new Map<DrumTimeSignature, DrumTimeSigDef>(
  DRUM_TIME_SIGNATURES.map((sig) => [sig.id, sig]),
);

export function sanitizeDrumTimeSig(input: unknown): DrumTimeSignature {
  return typeof input === 'string' && TIME_SIG_BY_ID.has(input as DrumTimeSignature)
    ? (input as DrumTimeSignature)
    : DEFAULT_DRUM_TIME_SIG;
}

export function getTimeSig(id: DrumTimeSignature): DrumTimeSigDef {
  return TIME_SIG_BY_ID.get(id) ?? DRUM_TIME_SIGNATURES[0];
}

/** Number of 16th-note steps in one beat of this time signature. */
export function stepsPerBeat(timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG): number {
  return getTimeSig(timeSig).note === 8 ? 2 : 4;
}

/** Number of 16th-note steps in one bar of this time signature. */
export function stepsPerBar(timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG): number {
  const sig = getTimeSig(timeSig);
  return sig.beats * (sig.note === 8 ? 2 : 4);
}

export function patternSteps(
  bars: DrumBars,
  timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG,
): number {
  return bars * stepsPerBar(timeSig);
}

/** Length of one grid step of a pattern, in seconds. */
export function drumStepSeconds(pattern: DrumPattern): number {
  const timeSig = sanitizeDrumTimeSig(pattern.timeSig);
  return 60 / pattern.bpm / stepsPerBeat(timeSig);
}

/** Snap a start time to the step grid of a drum pattern, in seconds. */
export function snapDrumStart(pattern: DrumPattern, start: number): number {
  const step = drumStepSeconds(pattern);
  if (!(step > 0) || !Number.isFinite(start)) return start;
  const snapped = Math.round(Math.round(start / step) * step * 1000) / 1000;
  return Math.max(0, snapped);
}

/** Musical length of the active pattern in seconds, without the ring-out tail. */
export function drumPatternDuration(pattern: DrumPattern): number {
  const timeSig = sanitizeDrumTimeSig(pattern.timeSig);
  const steps = patternSteps(pattern.bars, timeSig);
  const duration = (steps * 60) / pattern.bpm / stepsPerBeat(timeSig);
  return Math.round(duration * 1000) / 1000;
}
