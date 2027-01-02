export type TargetLufs = -14 | -11 | -9;

export type PresetId = 'streaming' | 'tape' | 'club' | 'vinyl' | 'clean';

export type ActivePresetId = PresetId | 'custom';

export type MasterSettings = {
  bypass: boolean;
  preset: ActivePresetId;
  lowCut: number;
  lowFreq: number;
  low: number;
  lowMidFreq: number;
  lowMid: number;
  lowMidQ: number;
  midFreq: number;
  mid: number;
  midQ: number;
  highMidFreq: number;
  highMid: number;
  highMidQ: number;
  highFreq: number;
  high: number;
  highCut: number;
  warmth: number;
  glue: number;
  level: number;
  ceiling: number;
};

/** One insert effect in a track chain or the master chain. */
export type PluginInstance = {
  id: string;
  pluginId: string;
  processor: string;
  bypassed: boolean;
  params: Record<string, number>;
};

export type SongKey =
  | ''
  | 'C major'
  | 'Db major'
  | 'D major'
  | 'Eb major'
  | 'E major'
  | 'F major'
  | 'F# major'
  | 'G major'
  | 'Ab major'
  | 'A major'
  | 'Bb major'
  | 'B major'
  | 'C minor'
  | 'C# minor'
  | 'D minor'
  | 'Eb minor'
  | 'E minor'
  | 'F minor'
  | 'F# minor'
  | 'G minor'
  | 'G# minor'
  | 'A minor'
  | 'Bb minor'
  | 'B minor';

export type TrackKind = 'audio' | 'drum';

export type DrumVoiceId =
  | 'kick'
  | 'snare'
  | 'clap'
  | 'closedHat'
  | 'openHat'
  | 'rimshot'
  | 'highTom'
  | 'midTom'
  | 'floorTom'
  | 'crash'
  | 'ride'
  | 'rideBell'
  | 'splash'
  | 'china'
  | 'cowbell';

export type DrumKitId =
  | 'electric'
  | '808'
  | '909'
  | 'lofi'
  | 'acoustic'
  | 'jazz'
  | 'blues'
  | 'rock'
  | 'classicRock'
  | 'punk'
  | 'indie'
  | 'crocell';

/** Pattern length in bars. */
export type DrumBars = 1 | 2 | 4;

/** Time signature of a drum pattern, shown as beats per bar over note value. */
export type DrumTimeSignature = '2/4' | '3/4' | '4/4' | '5/4' | '6/8' | '7/8';

/** Step velocities for each voice. 0 is off, 1 is full velocity. */
export type DrumVoiceGrid = Record<DrumVoiceId, number[]>;

/** One named pattern (A, B, C...) in a drum clip. */
export type DrumPatternSection = {
  voices: DrumVoiceGrid;
};

export type DrumPattern = {
  bpm: number;
  /** Length of every pattern in the bank, in bars. */
  bars: DrumBars;
  /** Time signature of every pattern in the bank. Defaults to 4/4. */
  timeSig: DrumTimeSignature;
  /** Preset kit that sets the sound of each drum voice. */
  kit: DrumKitId;
  /** Preview volume from 0 to 1. */
  volume: number;
  /** Id of the active pattern that plays. */
  active: string;
  /** Rows shown and played in the step grid. Voices can be added or removed. */
  voiceIds: DrumVoiceId[];
  /** Pattern bank: A, B, C and more. */
  patterns: Record<string, DrumPatternSection>;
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
  /** Pattern for drum clips created in the drum machine. */
  drum?: DrumPattern;
  data: Float32Array;
  peaks: number[];
};

/** One automation point: a value at a timeline time in seconds. */
export type AutomationPoint = {
  time: number;
  value: number;
};

/** Automation for one target. Target is 'volume', 'pan' or 'fx:<instanceId>:<param>'. */
export type AutomationLane = {
  target: string;
  points: AutomationPoint[];
};

export type Track = {
  id: string;
  name: string;
  kind: TrackKind;
  color: string;
  volume: number;
  pan: number;
  muted: boolean;
  soloed: boolean;
  clips: AudioClip[];
  inserts: PluginInstance[];
  automation?: AutomationLane[];
};

/** Timeline loop range in seconds. */
export type LoopRange = {
  start: number;
  end: number;
};

/** Saved loop setting of a song: the range and whether the loop is on. */
export type StoredLoop = LoopRange & {
  enabled: boolean;
};

export type ClipMeta = Omit<AudioClip, 'data' | 'peaks'>;

export type TrackMeta = Omit<Track, 'clips'> & {
  clips: ClipMeta[];
};

/** Row in the song library, built from a saved song document. */
export type LibrarySong = {
  id: string;
  title: string;
  /** True when the song has notes or lyrics. */
  hasNotes: boolean;
  key: SongKey;
  trackCount: number;
  clipCount: number;
  duration: number;
  updatedAt: number;
  colors: string[];
};

/** A named set of songs that the music player plays in order. */
export type Playlist = {
  id: string;
  name: string;
  songIds: string[];
  createdAt: number;
  updatedAt: number;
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
