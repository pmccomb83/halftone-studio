export type TargetLufs = -14 | -11 | -9;

export type PresetId = 'streaming' | 'tape' | 'club' | 'vinyl' | 'clean';

export type ActivePresetId = PresetId | 'custom';

export type MasterSettings = {
  bypass: boolean;
  preset: ActivePresetId;
  low: number;
  mid: number;
  high: number;
  warmth: number;
  glue: number;
  level: number;
  ceiling: number;
};

/** A placed region of audio on a track. Clips can share one audio source. */
export type AudioClip = {
  id: string;
  audioId: string;
  name: string;
  /** Timeline position in seconds. */
  start: number;
  /** Trim offset into the source audio in seconds. */
  offset: number;
  /** Played length in seconds. */
  duration: number;
  gainDb: number;
  sampleRate: number;
  data: Float32Array;
  peaks: number[];
};

export type Track = {
  id: string;
  name: string;
  color: string;
  volume: number;
  pan: number;
  muted: boolean;
  soloed: boolean;
  clips: AudioClip[];
};

/** Timeline loop range in seconds. */
export type LoopRange = {
  start: number;
  end: number;
};

export type ClipMeta = Omit<AudioClip, 'data' | 'peaks'>;

export type TrackMeta = Omit<Track, 'clips'> & {
  clips: ClipMeta[];
};

/** Row in the song library, built from a saved song document. */
export type LibrarySong = {
  id: string;
  title: string;
  trackCount: number;
  clipCount: number;
  duration: number;
  updatedAt: number;
  colors: string[];
};

export type AudioDeviceInfo = {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  unnamed: boolean;
};

export type PermissionState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unavailable';

export type MasterMetrics = {
  lufs: number | null;
  peak: number | null;
  before: number | null;
  analyzing: boolean;
};

export type ToastTone = 'default' | 'success' | 'error';

export type ToastAction = {
  label: string;
  run: () => void;
};

export type ToastMessage = {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
};

export type ExportOptions = {
  bitDepth: 16 | 24;
  sampleRate: 44100 | 48000;
  matchTarget: boolean;
};

export type RecordedTake = {
  data: Float32Array;
  sampleRate: number;
  duration: number;
  offset: number;
  rawPeaks: number[];
};

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}
