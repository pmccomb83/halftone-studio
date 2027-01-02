import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AudioLines,
  Check,
  CloudCheck,
  Download,
  FolderDown,
  Headphones,
  History,
  Info,
  LoaderCircle,
  Menu,
  Mic,
  Redo2,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  TriangleAlert,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  analyzeMix,
  autoMaster,
  bounceTrackEffects,
  exportBufferChannels,
  INPUT_GAIN_MAX_DB,
  INPUT_GAIN_MIN_DB,
  renderMasteredMix,
  renderTrackStem,
  StudioEngine,
  type MetronomeSound,
} from './audio/engine';
import {
  DEFAULT_DRUM_BPM,
  DRUM_SAMPLE_RATE,
  defaultDrumPattern,
  loadDrumSamples,
  renderDrumPattern,
  sanitizeDrumPattern,
  sanitizeTempo,
} from './audio/drums';
import { decodeAudioFile } from './audio/import';
import { computePeaks } from './audio/peaks';
import { transposeAudio } from './audio/transpose';
import { downloadBlob, encodeWav } from './audio/wav';
import { createZip, readZip, type ZipEntry } from './audio/zip';
import { Arrangement, type SelectedClip, type TimelineDisplayMode } from './components/Arrangement';
import { AutomationDialog } from './components/AutomationDialog';
import { AboutPage } from './components/AboutPage';
import { ChangelogPage } from './components/ChangelogPage';
import { DeviceSelect } from './components/DeviceSelect';
import { DownloadPage } from './components/DownloadPage';
import { DrumEditor } from './components/DrumEditor';
import { ExportModal } from './components/ExportModal';
import { Knob } from './components/Knob';
import { Library } from './components/Library';
import { NotesPanel } from './components/NotesPanel';
import { PlayerBar } from './components/PlayerBar';
import { PlaylistDialog } from './components/PlaylistDialog';
import { SaveCommentDialog } from './components/SaveCommentDialog';
import { MasterEffectsDialog, TrackEffectsDialog } from './components/TrackEffectsDialog';
import { TransportBar } from './components/TransportBar';
import { VersionHistory } from './components/VersionHistory';
import { Meter } from './components/Meter';
import { Alert } from './components/ui/alert';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from './components/ui/dropdown-menu';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { Slider } from './components/ui/slider';
import { Switch } from './components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from './components/ui/toggle-group';
import { canShowInstallButton, isNativeDesktopApp } from './lib/device';
import {
  changeDrumTimeSignature,
  isJoinedEnd,
  retimeDrumTracks,
  shiftJoinedDrumFollowers,
} from './lib/drumEdits';
import { drumPatternDuration, snapDrumStart } from './lib/drumTiming';
import { getEffectDefinition } from './lib/effects';
import {
  desktopBridge,
  type UpdateCheckResult,
  type UpdateProgress,
} from './lib/updates';
import { mapDevices } from './lib/devices';
import { blankPlaylist, sanitizePlaylists, sortPlaylists } from './lib/playlists';
import { parseRoute, pushRoute, replaceRoute } from './lib/router';
import { restoreTracksFromSession, sanitizeInserts } from './lib/session';
import { retimeAudioTracks } from './lib/tempoEdits';
import { useMusicPlayer } from './lib/useMusicPlayer';
import { cn } from './lib/utils';
import {
  PRESETS,
  TARGETS,
  clamp,
  countClips,
  defaultMaster,
  formatClock,
  formatHz,
  formatLufs,
  formatPeak,
  formatSigned,
  getPreset,
  isFiniteNumber,
  makeId,
  mixDuration,
  nextBeatName,
  nextDrumTrackName,
  nextSongName,
  nextTakeName,
  nextTrackColor,
  nextTrackName,
  roundTo,
  sanitizeMaster,
  sanitizeSongKey,
  sanitizeTarget,
  slugify,
  songKeyTransposeSteps,
  sortSongs,
  summarizeSong,
} from './lib/presets';
import {
  deleteLegacySession,
  deletePlaylist,
  deleteSong,
  loadLibrary,
  loadPlaylists,
  loadSong,
  loadVersions,
  saveAudio,
  savePlaylist,
  saveSettings,
  saveSong,
  saveVersion,
  type LibrarySettings,
  type LoadedStoredSession,
  type StoredAudio,
  type StoredSong,
  type StoredVersion,
} from './lib/storage';
import type {
  AudioClip,
  AudioDeviceInfo,
  ClipMeta,
  BeforeInstallPromptEvent,
  DrumPattern,
  DrumTimeSignature,
  ExportOptions,
  LibrarySong,
  LoopRange,
  MasterMetrics,
  MasterSettings,
  PermissionState,
  Playlist,
  PluginInstance,
  PresetId,
  RecordedTake,
  SongKey,
  StoredLoop,
  TargetLufs,
  ToastAction,
  ToastMessage,
  ToastTone,
  Track,
  TrackMeta,
} from './types';

const MAX_TITLE = 56;
const MAX_NOTES = 20000;
const MAX_COMMENT = 200;
const ZERO_METRICS: MasterMetrics = { lufs: null, peak: null, before: null, analyzing: false };

const PANEL_LABEL_CLASS =
  'font-mono text-[8.5px] leading-none font-medium tracking-[0.13em] whitespace-nowrap text-muted-foreground uppercase';
const STAT_LABEL_CLASS =
  'font-mono text-[8px] tracking-[0.08em] whitespace-nowrap text-muted-foreground uppercase';
const STAT_VALUE_CLASS =
  'font-mono text-[10.5px] font-medium whitespace-nowrap text-foreground tabular-nums';
const TONE_TEXT: Record<'good' | 'warn' | 'bad' | 'idle', string> = {
  good: 'text-[#86cdb4]',
  warn: 'text-[#e6b566]',
  bad: 'text-[#ff9c8a]',
  idle: 'text-muted-foreground',
};
const TONE_DOT: Record<'good' | 'warn' | 'bad' | 'idle', string> = {
  good: 'bg-[#4bb392] shadow-[0_0_0_3px_rgba(75,179,146,0.16)]',
  warn: 'animate-pulse bg-gold shadow-[0_0_0_3px_rgba(210,145,47,0.16)]',
  bad: 'bg-destructive shadow-[0_0_0_3px_rgba(224,90,68,0.16)]',
  idle: 'bg-muted-foreground/60 shadow-[0_0_0_3px_rgba(148,154,164,0.1)]',
};

type MasterEqKey =
  | 'lowCut'
  | 'lowFreq'
  | 'low'
  | 'lowMidFreq'
  | 'lowMid'
  | 'lowMidQ'
  | 'midFreq'
  | 'mid'
  | 'midQ'
  | 'highMidFreq'
  | 'highMid'
  | 'highMidQ'
  | 'highFreq'
  | 'high'
  | 'highCut';

const formatDb = (value: number) => formatSigned(value, 1, ' dB');
const formatQ = (value: number) => value.toFixed(1);

/** Full master EQ controls, in signal order like the track EQ effect. */
const MASTER_FULL_EQ_KNOBS: {
  key: MasterEqKey;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  format: (value: number) => string;
}[] = [
  { key: 'lowCut', label: 'Low Cut', hint: 'High-pass', min: 20, max: 500, step: 5, defaultValue: 20, format: formatHz },
  { key: 'lowFreq', label: 'Low Freq', hint: 'Shelf', min: 40, max: 400, step: 5, defaultValue: 100, format: formatHz },
  { key: 'low', label: 'Low', hint: 'dB', min: -6, max: 6, step: 0.5, defaultValue: 0, format: formatDb },
  { key: 'lowMidFreq', label: 'Low-Mid Freq', min: 150, max: 900, step: 10, defaultValue: 300, format: formatHz },
  { key: 'lowMid', label: 'Low-Mid', hint: 'dB', min: -6, max: 6, step: 0.5, defaultValue: 0, format: formatDb },
  { key: 'lowMidQ', label: 'Low-Mid Q', hint: 'Width', min: 0.3, max: 4, step: 0.1, defaultValue: 1, format: formatQ },
  { key: 'midFreq', label: 'Mid Freq', min: 400, max: 3000, step: 20, defaultValue: 1000, format: formatHz },
  { key: 'mid', label: 'Mid', hint: 'dB', min: -6, max: 6, step: 0.5, defaultValue: 0, format: formatDb },
  { key: 'midQ', label: 'Mid Q', hint: 'Width', min: 0.3, max: 4, step: 0.1, defaultValue: 0.8, format: formatQ },
  { key: 'highMidFreq', label: 'High-Mid Freq', min: 1500, max: 8000, step: 50, defaultValue: 3200, format: formatHz },
  { key: 'highMid', label: 'High-Mid', hint: 'dB', min: -6, max: 6, step: 0.5, defaultValue: 0, format: formatDb },
  { key: 'highMidQ', label: 'High-Mid Q', hint: 'Width', min: 0.3, max: 4, step: 0.1, defaultValue: 1, format: formatQ },
  { key: 'highFreq', label: 'High Freq', hint: 'Shelf', min: 3000, max: 14000, step: 100, defaultValue: 9000, format: formatHz },
  { key: 'high', label: 'High', hint: 'dB', min: -6, max: 6, step: 0.5, defaultValue: 0, format: formatDb },
  { key: 'highCut', label: 'High Cut', hint: 'Low-pass', min: 2000, max: 20000, step: 100, defaultValue: 20000, format: formatHz },
];

// The input gain slider uses a curved scale with 0 dB at the middle.
// Below 0 dB, small cuts get more travel and the deepest cuts compress.
const INPUT_GAIN_SLIDER_MAX = 240;
const INPUT_GAIN_SLIDER_ZERO = INPUT_GAIN_SLIDER_MAX / 2;

/** Convert an input gain slider position to dB. */
function sliderToInputGain(position: number): number {
  const pos = clamp(position, 0, INPUT_GAIN_SLIDER_MAX);
  if (pos >= INPUT_GAIN_SLIDER_ZERO) {
    return (
      ((pos - INPUT_GAIN_SLIDER_ZERO) / (INPUT_GAIN_SLIDER_MAX - INPUT_GAIN_SLIDER_ZERO)) *
      INPUT_GAIN_MAX_DB
    );
  }
  const u = (INPUT_GAIN_SLIDER_ZERO - pos) / INPUT_GAIN_SLIDER_ZERO;
  return INPUT_GAIN_MIN_DB * (0.5 * u + 0.5 * u * u);
}

/** Convert an input gain in dB to a slider position. */
function inputGainToSlider(db: number): number {
  const value = clamp(Number.isFinite(db) ? db : 0, INPUT_GAIN_MIN_DB, INPUT_GAIN_MAX_DB);
  if (value >= 0) {
    return (
      INPUT_GAIN_SLIDER_ZERO +
      (value / INPUT_GAIN_MAX_DB) * (INPUT_GAIN_SLIDER_MAX - INPUT_GAIN_SLIDER_ZERO)
    );
  }
  const cut = value / INPUT_GAIN_MIN_DB;
  const u = (-1 + Math.sqrt(1 + 8 * cut)) / 2;
  return INPUT_GAIN_SLIDER_ZERO * (1 - u);
}

/** True when a modal dialog is open. */
function hasOpenDialog(): boolean {
  return (
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
    ) !== null
  );
}

type SaveStatus = 'loading' | 'saving' | 'saved' | 'error';

type LeaveChoice = 'save' | 'discard' | 'cancel';

type FinishedTake = {
  trackId: string;
  clip: AudioClip;
  trackName: string;
  startedAt: number;
};

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function lufsPercent(value: number | null): number {
  if (value === null || !Number.isFinite(value)) return 0;
  return clamp(((value + 30) / 25) * 100, 0, 100);
}

function createEmptyTrack(
  name: string,
  colorIndex: number,
  kind: Track['kind'] = 'audio',
): Track {
  return {
    id: makeId(),
    name,
    kind,
    color: nextTrackColor(colorIndex),
    volume: 1,
    pan: 0,
    muted: false,
    soloed: false,
    clips: [],
    inserts: [],
    automation: [],
  };
}

function createDefaultTrack(existing: Track[]): Track {
  return createEmptyTrack(nextTrackName(existing), existing.length);
}

function createDrumTrack(existing: Track[]): Track {
  return createEmptyTrack(nextDrumTrackName(existing), existing.length, 'drum');
}

function describeAddedClip(done: FinishedTake): string {
  const start = done.startedAt > 0.05 ? `, starting at ${formatClock(done.startedAt, true)}` : '';
  return `“${done.clip.name}” added to ${done.trackName.trim() || 'the armed track'}${start}.`;
}

function stripTrack(track: Track): TrackMeta {
  return {
    id: track.id,
    name: track.name,
    kind: track.kind,
    color: track.color,
    volume: track.volume,
    pan: track.pan,
    muted: track.muted,
    soloed: track.soloed,
    inserts: track.inserts ?? [],
    automation: track.automation ?? [],
    clips: track.clips.map((clip) => ({
      id: clip.id,
      audioId: clip.audioId,
      name: clip.name,
      start: clip.start,
      offset: clip.offset,
      duration: clip.duration,
      gainDb: clip.gainDb,
      sampleRate: clip.sampleRate,
      ...(clip.drum ? { drum: clip.drum } : {}),
    })),
  };
}

/** Use the saved song tempo, or the tempo of the first drum clip in older songs. */
function inferSongTempo(doc: LoadedStoredSession, tracks: Track[]): number {
  if (isFiniteNumber(doc.tempo)) return sanitizeTempo(doc.tempo);
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (clip.drum) return sanitizeTempo(clip.drum.bpm);
    }
  }
  return DEFAULT_DRUM_BPM;
}

function overlapsClip(track: Track, start: number, duration: number): boolean {
  return track.clips.some(
    (clip) => start < clip.start + clip.duration - 0.01 && start + duration > clip.start + 0.01,
  );
}

/** Keep a new clip at the preferred spot, or append it if that spot is taken. */
function placeClipStart(track: Track, preferred: number, duration: number): number {
  const safePreferred = Math.max(0, roundTo(preferred, 3));
  if (!overlapsClip(track, safePreferred, duration)) return safePreferred;
  const lastEnd = track.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
  return Math.max(0, roundTo(lastEnd, 3));
}

/** Content of the open song while it is being edited. */
type SongDraftState = {
  title: string;
  notes: string;
  key: SongKey;
  tracks: Track[];
  armedTrackId: string | null;
  tempo: number;
  timeSignature: DrumTimeSignature;
  metronomeOn: boolean;
  loopRange: LoopRange | null;
  loopEnabled: boolean;
  master: MasterSettings;
  masterInserts: PluginInstance[];
  target: TargetLufs;
};

function validTitle(value: unknown): string {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, MAX_TITLE)
    : 'Untitled session';
}

/** Keep notes or lyrics as text, capped at the size limit. */
function sanitizeNotes(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, MAX_NOTES) : '';
}

const TIME_SIGNATURES: DrumTimeSignature[] = ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8'];

/** Read a song time signature. Unknown values use 4/4. */
function sanitizeTimeSignature(value: unknown): DrumTimeSignature {
  return typeof value === 'string' && TIME_SIGNATURES.includes(value as DrumTimeSignature)
    ? (value as DrumTimeSignature)
    : '4/4';
}

/** Read a saved loop setting. Invalid loop data means no loop. */
function sanitizeLoop(value: unknown): { range: LoopRange | null; enabled: boolean } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { range: null, enabled: false };
  }
  const record = value as Record<string, unknown>;
  if (!isFiniteNumber(record.start) || !isFiniteNumber(record.end)) {
    return { range: null, enabled: false };
  }
  const start = Math.max(0, roundTo(record.start, 3));
  const end = roundTo(record.end, 3);
  if (!(end > start)) return { range: null, enabled: false };
  return { range: { start, end }, enabled: record.enabled === true };
}

/** Convert a saved loop value to the song document field. Empty loop data gives undefined. */
function storedLoopFromRaw(value: unknown): StoredLoop | undefined {
  const loop = sanitizeLoop(value);
  if (!loop.range) return undefined;
  return { start: loop.range.start, end: loop.range.end, enabled: loop.enabled };
}

/** Keep a version comment as trimmed text, capped at the size limit. */
function sanitizeComment(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_COMMENT) : '';
}

function pickArmedTrack(tracks: Track[], rawArmed: unknown): string | null {
  const armed = typeof rawArmed === 'string' ? rawArmed : null;
  if (armed && tracks.some((track) => track.id === armed)) return armed;
  return tracks[0]?.id ?? null;
}

/** Keep the saved track selection as a map from song ID to track ID. */
function sanitizeSelectedTracks(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const selected: Record<string, string> = {};
  for (const [songId, trackId] of Object.entries(value as Record<string, unknown>)) {
    if (songId && typeof trackId === 'string' && trackId) selected[songId] = trackId;
  }
  return selected;
}

type SongDraft = Omit<StoredSong, 'updatedAt' | 'revision'>;

function makeSongDraft(id: string, state: SongDraftState): SongDraft {
  return {
    version: 3,
    id,
    title: validTitle(state.title),
    notes: sanitizeNotes(state.notes),
    key: sanitizeSongKey(state.key),
    tracks: state.tracks.map(stripTrack),
    armedTrackId: state.armedTrackId,
    tempo: state.tempo,
    timeSignature: state.timeSignature,
    metronomeOn: state.metronomeOn,
    ...(state.loopRange
      ? {
          loop: {
            start: state.loopRange.start,
            end: state.loopRange.end,
            enabled: state.loopEnabled,
          },
        }
      : {}),
    master: state.master,
    masterInserts: state.masterInserts,
    target: state.target,
  };
}

/** Last saved version number of a stored song. Older songs start at zero. */
function storedRevision(doc: { revision?: unknown }): number {
  return isFiniteNumber(doc.revision) && doc.revision > 0 ? Math.floor(doc.revision) : 0;
}

/** Blank Studio content for a new or cleared song. */
function blankSongState(title = 'Untitled session'): SongDraftState {
  const first = createDefaultTrack([]);
  return {
    title,
    notes: '',
    key: '',
    tracks: [first],
    armedTrackId: first.id,
    tempo: DEFAULT_DRUM_BPM,
    timeSignature: '4/4',
    metronomeOn: false,
    loopRange: null,
    loopEnabled: false,
    master: defaultMaster(),
    masterInserts: [],
    target: -14,
  };
}

/** Compare only the content, so the app knows when there are unsaved changes. */
function songSignature(draft: SongDraft): string {
  return JSON.stringify({
    title: draft.title,
    notes: draft.notes,
    key: draft.key,
    tracks: draft.tracks,
    tempo: draft.tempo,
    timeSignature: draft.timeSignature,
    metronomeOn: draft.metronomeOn,
    loop: draft.loop ?? null,
    master: draft.master,
    masterInserts: draft.masterInserts,
    target: draft.target,
  });
}

type HistoryEntry = {
  state: SongDraftState;
  sig: string;
};

type HistoryChangeInfo = {
  keys: string[];
  token: string;
};

const HISTORY_LIMIT = 100;
const HISTORY_COALESCE_MS = 700;
const HISTORY_FIELDS: Array<keyof SongDraftState> = [
  'title',
  'notes',
  'key',
  'tracks',
  'armedTrackId',
  'tempo',
  'timeSignature',
  'metronomeOn',
  'loopRange',
  'loopEnabled',
  'master',
  'masterInserts',
  'target',
];

function draftStateSignature(state: SongDraftState): string {
  return songSignature(makeSongDraft('draft', state));
}

/** Identify a single track or clip control change, so slider drags undo as one step. */
function continuousTrackToken(previous: Track[], next: Track[]): string | null {
  if (previous === next || previous.length !== next.length) return null;
  let changedIndex = -1;
  for (let index = 0; index < previous.length; index += 1) {
    if (previous[index] === next[index]) continue;
    if (previous[index].id !== next[index].id) return null;
    if (changedIndex >= 0) return null;
    changedIndex = index;
  }
  if (changedIndex < 0) return null;
  const before = previous[changedIndex];
  const after = next[changedIndex];
  if (before.clips.length !== after.clips.length) return null;
  for (let index = 0; index < before.clips.length; index += 1) {
    if (before.clips[index].id !== after.clips[index].id) return null;
  }
  if (before.clips === after.clips) return `track:${before.id}`;
  let clipIndex = -1;
  for (let index = 0; index < before.clips.length; index += 1) {
    const a = before.clips[index];
    const b = after.clips[index];
    if (a === b) continue;
    if (clipIndex >= 0) return null;
    if (
      a.start !== b.start ||
      a.offset !== b.offset ||
      a.duration !== b.duration ||
      a.audioId !== b.audioId ||
      a.data !== b.data ||
      a.drum !== b.drum
    ) {
      return null;
    }
    clipIndex = index;
  }
  if (clipIndex < 0) return `track:${before.id}`;
  return `clip:${before.clips[clipIndex].id}`;
}

function historyChangeInfo(previous: SongDraftState, next: SongDraftState): HistoryChangeInfo {
  const keys: string[] = [];
  for (const field of HISTORY_FIELDS) {
    if (previous[field] !== next[field]) keys.push(field);
  }
  let token = keys.join(',');
  if (keys.length === 1 && keys[0] === 'tracks') {
    const trackToken = continuousTrackToken(previous.tracks, next.tracks);
    if (trackToken) token = `tracks:${trackToken}`;
  }
  return { keys, token };
}

/** Rapid changes to one text field or slider coalesce into one undo step. */
function isContinuousHistoryChange(keys: string[], token: string): boolean {
  if (keys.length !== 1) return false;
  const key = keys[0];
  if (key === 'tracks') return token !== 'tracks';
  return (
    key === 'title' ||
    key === 'notes' ||
    key === 'tempo' ||
    key === 'master' ||
    key === 'target' ||
    key === 'masterInserts'
  );
}

/** Text fields keep their own undo. Other controls use the song history. */
function isTextEntryTarget(target: HTMLElement | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag !== 'INPUT') return false;
  const type = (target as HTMLInputElement).type.toLowerCase();
  return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'image'].includes(type);
}

type ImportedSong = {
  doc: StoredSong;
  versions: StoredVersion[];
  audio: Map<string, { data: Float32Array; sampleRate: number }>;
  /** Audio files in an imported folder that could not be decoded. */
  skipped?: number;
};

const IMPORT_AUDIO_EXTENSIONS = new Set([
  'wav',
  'wave',
  'mp3',
  'm4a',
  'aac',
  'ogg',
  'oga',
  'opus',
  'flac',
  'aif',
  'aiff',
  'weba',
  'webm',
]);

/** True when a file picked with a folder input is an audio file we can try to decode. */
function isImportableAudioFile(file: File): boolean {
  const relative = file.webkitRelativePath || file.name;
  const parts = relative.split('/');
  if (parts.some((part) => part.startsWith('.') || part === '__MACOSX')) return false;
  const name = file.name.toLowerCase();
  if (name.startsWith('.')) return false;
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1) : '';
  return IMPORT_AUDIO_EXTENSIONS.has(ext) || file.type.startsWith('audio/');
}

function audioFileBaseName(file: File): string {
  return file.name.replace(/\.[^.]+$/, '').trim();
}

/** Find a file in a ZIP by its path, or by its file name when the folder moved. */
function zipEntryByPath(entries: ZipEntry[], path: string): ZipEntry | undefined {
  const clean = path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\//, '');
  const exact = entries.find((entry) => entry.name.replace(/\\/g, '/') === clean);
  if (exact) return exact;
  const base = clean.split('/').pop();
  if (!base) return undefined;
  return entries.find((entry) => entry.name.replace(/\\/g, '/').split('/').pop() === base);
}

/** Decode a WAV stem from a song export to mono audio. */
async function decodeZipAudio(entry: ZipEntry): Promise<{ data: Float32Array; sampleRate: number }> {
  const name = entry.name.split('/').pop() || 'stem.wav';
  const file = new File([entry.data], name, { type: 'audio/wav' });
  const decoded = await decodeAudioFile(file);
  return { data: decoded.data, sampleRate: decoded.sampleRate };
}

function tempoFromImportedDoc(rawTempo: unknown, tracks: TrackMeta[]): number {
  if (isFiniteNumber(rawTempo)) return sanitizeTempo(rawTempo);
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (clip.drum) return sanitizeTempo(clip.drum.bpm);
    }
  }
  return DEFAULT_DRUM_BPM;
}

/**
 * Read a song export ZIP: project.json, the WAV track stems, notes.txt and
 * versions/version-<n>.json. The stems are the rendered mix of each track, so
 * every audio clip reads its part of the stem at the same timeline position.
 * Drum tracks with a saved pattern render their pattern again instead.
 */
async function importSongFromZip(file: File): Promise<ImportedSong> {
  const entries = await readZip(await file.arrayBuffer());
  const projectEntry = entries
    .filter((entry) => entry.name.split('/').pop() === 'project.json')
    .sort((a, b) => a.name.length - b.name.length)[0];
  if (!projectEntry) {
    throw new Error(
      'That ZIP has no song project. Export a song from Halftone Studio and import that ZIP.',
    );
  }
  let project: Record<string, unknown>;
  try {
    project = JSON.parse(new TextDecoder().decode(projectEntry.data)) as Record<string, unknown>;
  } catch {
    throw new Error('The song project in this ZIP is not valid JSON.');
  }
  if (!project || typeof project !== 'object' || !Array.isArray(project.tracks)) {
    throw new Error('The song project in this ZIP is not a Halftone Studio export.');
  }
  if (project.tracks.length === 0) {
    throw new Error('The song project in this ZIP has no tracks.');
  }

  const slash = projectEntry.name.lastIndexOf('/');
  const folder = slash >= 0 ? projectEntry.name.slice(0, slash) : '';
  const notesPath = folder ? `${folder}/notes.txt` : 'notes.txt';
  const notesEntry = zipEntryByPath(entries, notesPath);
  const notesFallback = notesEntry
    ? sanitizeNotes(new TextDecoder().decode(notesEntry.data))
    : '';

  // Each track stem is listed in project.json. Fall back to a matching file name.
  const stemEntries = new Map<string, ZipEntry>();
  for (const rawStem of Array.isArray(project.stems) ? project.stems : []) {
    if (!rawStem || typeof rawStem !== 'object') continue;
    const stem = rawStem as Record<string, unknown>;
    if (typeof stem.trackId !== 'string' || !stem.trackId || typeof stem.file !== 'string') continue;
    const entry = zipEntryByPath(entries, stem.file);
    if (entry) stemEntries.set(stem.trackId, entry);
  }

  const songId = makeId();
  const trackIds = new Map<string, string>();
  const clipIds = new Map<string, string>();
  const audio = new Map<string, { data: Float32Array; sampleRate: number }>();
  const stemAudioIds = new Map<string, string>();
  const stemCache = new Map<
    string,
    Promise<{ data: Float32Array; sampleRate: number } | null>
  >();
  let stemRequested = false;
  let stemDecoded = 0;

  const mapTrackId = (oldId: string): string => {
    let id = trackIds.get(oldId);
    if (!id) {
      id = makeId();
      trackIds.set(oldId, id);
    }
    return id;
  };
  const mapClipId = (oldId: string): string => {
    let id = clipIds.get(oldId);
    if (!id) {
      id = makeId();
      clipIds.set(oldId, id);
    }
    return id;
  };

  const loadStem = (oldTrackId: string) => {
    if (!stemCache.has(oldTrackId)) {
      stemRequested = true;
      const entry = stemEntries.get(oldTrackId);
      stemCache.set(
        oldTrackId,
        entry
          ? decodeZipAudio(entry)
              .then((decoded) => {
                stemDecoded += 1;
                return decoded;
              })
              .catch((error) => {
                console.warn('Could not decode a track stem.', error);
                return null;
              })
          : Promise.resolve(null),
      );
    }
    return stemCache.get(oldTrackId) ?? Promise.resolve(null);
  };

  const ensureStemAudio = async (
    oldTrackId: string,
  ): Promise<{ audioId: string; sourceSeconds: number; sampleRate: number } | null> => {
    if (!stemEntries.has(oldTrackId)) return null;
    const decoded = await loadStem(oldTrackId);
    if (!decoded || decoded.data.length === 0 || decoded.sampleRate <= 0) return null;
    let audioId = stemAudioIds.get(oldTrackId);
    if (!audioId) {
      audioId = makeId();
      stemAudioIds.set(oldTrackId, audioId);
      audio.set(audioId, decoded);
    }
    return {
      audioId,
      sourceSeconds: decoded.data.length / decoded.sampleRate,
      sampleRate: decoded.sampleRate,
    };
  };

  const buildTracks = async (rawTracks: unknown): Promise<TrackMeta[]> => {
    if (!Array.isArray(rawTracks)) return [];
    const built: TrackMeta[] = [];
    for (let index = 0; index < rawTracks.length; index += 1) {
      const rawTrack = rawTracks[index];
      if (!rawTrack || typeof rawTrack !== 'object') continue;
      const record = rawTrack as Record<string, unknown>;
      const oldTrackId =
        typeof record.id === 'string' && record.id ? record.id : `__track-${index}`;
      const rawClips = Array.isArray(record.clips) ? (record.clips as unknown[]) : [];
      const candidates: Array<{
        oldClipId: string;
        name: string;
        start: number;
        duration: number;
        gainDb: number;
        drum?: DrumPattern;
      }> = [];
      for (const rawClip of rawClips) {
        if (!rawClip || typeof rawClip !== 'object') continue;
        const clip = rawClip as Record<string, unknown>;
        if (typeof clip.id !== 'string' || !clip.id) continue;
        candidates.push({
          oldClipId: clip.id,
          name:
            typeof clip.name === 'string' && clip.name.trim()
              ? clip.name.trim().slice(0, 40)
              : `Clip ${candidates.length + 1}`,
          start: isFiniteNumber(clip.start) ? Math.max(0, clip.start) : 0,
          duration: isFiniteNumber(clip.duration) ? Math.max(0.05, clip.duration) : 0,
          gainDb: isFiniteNumber(clip.gainDb) ? clamp(clip.gainDb, -12, 12) : 0,
          drum: sanitizeDrumPattern(clip.drum),
        });
      }

      const clips: ClipMeta[] = [];
      const allDrums = candidates.length > 0 && candidates.every((clip) => clip.drum);
      if (allDrums) {
        for (const candidate of candidates) {
          const pattern = candidate.drum;
          if (!pattern) continue;
          const rendered = renderDrumPattern(pattern, DRUM_SAMPLE_RATE);
          const audioId = makeId();
          audio.set(audioId, { data: rendered.data, sampleRate: DRUM_SAMPLE_RATE });
          clips.push({
            id: mapClipId(candidate.oldClipId),
            audioId,
            name: candidate.name,
            start: candidate.start,
            offset: 0,
            duration: candidate.duration || rendered.duration,
            gainDb: candidate.gainDb,
            sampleRate: DRUM_SAMPLE_RATE,
            drum: pattern,
          });
        }
      } else if (candidates.length > 0) {
        const stem = await ensureStemAudio(oldTrackId);
        if (stem) {
          for (const candidate of candidates) {
            const offset = clamp(candidate.start, 0, Math.max(0, stem.sourceSeconds - 0.05));
            const maxDuration = Math.max(0.05, stem.sourceSeconds - offset);
            clips.push({
              id: mapClipId(candidate.oldClipId),
              audioId: stem.audioId,
              name: candidate.name,
              start: candidate.start,
              offset,
              duration: clamp(candidate.duration || maxDuration, 0.05, maxDuration),
              gainDb: candidate.gainDb,
              sampleRate: stem.sampleRate,
            });
          }
        }
      }

      built.push({
        id: mapTrackId(oldTrackId),
        name:
          typeof record.name === 'string' && record.name.trim()
            ? record.name.slice(0, 28)
            : `Track ${String(index + 1).padStart(2, '0')}`,
        kind: record.kind === 'drum' ? 'drum' : 'audio',
        color:
          typeof record.color === 'string' && record.color
            ? record.color
            : nextTrackColor(index),
        volume: isFiniteNumber(record.volume) ? clamp(record.volume, 0, 1.5) : 1,
        pan: isFiniteNumber(record.pan) ? clamp(record.pan, -1, 1) : 0,
        muted: Boolean(record.muted),
        soloed: Boolean(record.soloed),
        clips,
        inserts: sanitizeInserts(record.inserts),
      });
    }
    return built;
  };

  const tracks = await buildTracks(project.tracks);
  if (stemRequested && stemDecoded === 0 && tracks.every((track) => track.clips.length === 0)) {
    throw new Error('Could not decode the track audio in this ZIP.');
  }

  const projectNotes = sanitizeNotes(project.notes);
  const armedOldId = typeof project.armedTrackId === 'string' ? project.armedTrackId : '';
  const armedTrackId = (armedOldId && trackIds.get(armedOldId)) || tracks[0]?.id || null;

  // Saved versions stay in the same import so History can restore them later.
  const versionEntries = new Map<string, ZipEntry>();
  const versionPrefix = folder ? `${folder}/versions/` : 'versions/';
  for (const entry of entries) {
    const name = entry.name.replace(/\\/g, '/');
    if (name.startsWith(versionPrefix) && name.toLowerCase().endsWith('.json')) {
      versionEntries.set(name, entry);
    }
  }
  for (const rawVersion of Array.isArray(project.versions) ? project.versions : []) {
    if (!rawVersion || typeof rawVersion !== 'object') continue;
    const file = (rawVersion as Record<string, unknown>).file;
    if (typeof file !== 'string') continue;
    const entry = zipEntryByPath(entries, file);
    if (entry) versionEntries.set(entry.name, entry);
  }

  const parsedVersions: Array<{
    revision: number;
    savedAt: number;
    comment: string;
    doc: Record<string, unknown>;
  }> = [];
  const seenRevisions = new Set<number>();
  const orderedVersionEntries = [...versionEntries.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { numeric: true }),
  );
  for (const entry of orderedVersionEntries) {
    try {
      const raw = JSON.parse(new TextDecoder().decode(entry.data)) as Record<string, unknown>;
      if (!raw || typeof raw !== 'object') continue;
      const docRaw =
        raw.doc && typeof raw.doc === 'object' && !Array.isArray(raw.doc)
          ? (raw.doc as Record<string, unknown>)
          : raw;
      if (!Array.isArray(docRaw.tracks)) continue;
      const rawRevision = isFiniteNumber(raw.revision)
        ? raw.revision
        : isFiniteNumber(docRaw.revision)
          ? docRaw.revision
          : 0;
      const revision = Math.floor(rawRevision);
      if (revision <= 0 || seenRevisions.has(revision)) continue;
      seenRevisions.add(revision);
      parsedVersions.push({
        revision,
        savedAt: isFiniteNumber(raw.savedAt) ? raw.savedAt : Date.now(),
        comment: sanitizeComment(raw.comment),
        doc: docRaw,
      });
    } catch (error) {
      console.warn('Skipped an unreadable version file in the song ZIP.', error);
    }
  }
  parsedVersions.sort((a, b) => a.revision - b.revision);

  const versions: StoredVersion[] = [];
  for (const item of parsedVersions) {
    const versionTracks = await buildTracks(item.doc.tracks);
    const versionArmedOld =
      typeof item.doc.armedTrackId === 'string' ? item.doc.armedTrackId : '';
    const versionLoop = storedLoopFromRaw(item.doc.loop);
    const versionDoc: StoredSong = {
      version: 3,
      id: songId,
      title: validTitle(item.doc.title ?? project.title),
      notes: sanitizeNotes(item.doc.notes),
      key: sanitizeSongKey(item.doc.key ?? project.key),
      tracks: versionTracks,
      armedTrackId:
        (versionArmedOld && trackIds.get(versionArmedOld)) || versionTracks[0]?.id || null,
      tempo: tempoFromImportedDoc(item.doc.tempo, versionTracks),
      timeSignature: sanitizeTimeSignature(item.doc.timeSignature),
      metronomeOn: item.doc.metronomeOn === true,
      ...(versionLoop ? { loop: versionLoop } : {}),
      master: sanitizeMaster(item.doc.master),
      masterInserts: sanitizeInserts(item.doc.masterInserts),
      target: sanitizeTarget(item.doc.target),
      revision: item.revision,
      updatedAt: item.savedAt,
    };
    versions.push({
      id: `${songId}:${item.revision}`,
      songId,
      revision: item.revision,
      savedAt: item.savedAt,
      ...(item.comment ? { comment: item.comment } : {}),
      doc: versionDoc,
    });
  }

  const exportedRevision =
    isFiniteNumber(project.revision) && project.revision > 0 ? Math.floor(project.revision) : 0;
  const revision = Math.max(exportedRevision, ...versions.map((version) => version.revision), 1);
  const updatedAt = Date.now();
  const importedLoop = storedLoopFromRaw(project.loop);
  const doc: StoredSong = {
    version: 3,
    id: songId,
    title: validTitle(project.title),
    notes: projectNotes || notesFallback,
    key: sanitizeSongKey(project.key),
    tracks,
    armedTrackId,
    tempo: tempoFromImportedDoc(project.tempo, tracks),
    timeSignature: sanitizeTimeSignature(project.timeSignature),
    metronomeOn: project.metronomeOn === true,
    ...(importedLoop ? { loop: importedLoop } : {}),
    master: sanitizeMaster(project.master),
    masterInserts: sanitizeInserts(project.masterInserts),
    target: sanitizeTarget(project.target),
    revision,
    updatedAt,
  };
  if (!versions.some((version) => version.revision === revision)) {
    versions.push({
      id: `${songId}:${revision}`,
      songId,
      revision,
      savedAt: updatedAt,
      doc,
    });
  }

  return { doc, versions, audio };
}

/**
 * Build a song from a folder of audio files. Each audio file becomes its own
 * track with one clip at the start of the timeline.
 */
async function importSongFromFolder(files: File[]): Promise<ImportedSong> {
  const audioFiles = files
    .filter(isImportableAudioFile)
    .sort((a, b) =>
      (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, 'en', {
        numeric: true,
      }),
    );
  if (audioFiles.length === 0) {
    throw new Error(
      'That folder has no audio files. Pick a folder with WAV, MP3, M4A, OGG or FLAC files.',
    );
  }

  const folderName = (audioFiles[0].webkitRelativePath || '').split('/')[0]?.trim() ?? '';
  const songId = makeId();
  const updatedAt = Date.now();
  const tracks: TrackMeta[] = [];
  const audio = new Map<string, { data: Float32Array; sampleRate: number }>();
  let skipped = 0;

  for (const file of audioFiles) {
    let decoded: { data: Float32Array; sampleRate: number; duration: number };
    try {
      decoded = await decodeAudioFile(file);
    } catch (error) {
      console.warn('Skipped an audio file in the imported folder.', error);
      skipped += 1;
      continue;
    }
    if (decoded.duration <= 0 || decoded.data.length === 0) {
      skipped += 1;
      continue;
    }
    const baseName = audioFileBaseName(file);
    const fallbackName = `Track ${String(tracks.length + 1).padStart(2, '0')}`;
    const track = createEmptyTrack((baseName || fallbackName).slice(0, 28), tracks.length);
    const audioId = makeId();
    audio.set(audioId, { data: decoded.data, sampleRate: decoded.sampleRate });
    track.clips = [
      {
        id: makeId(),
        audioId,
        name: (baseName || `Take ${String(tracks.length + 1).padStart(2, '0')}`).slice(0, 40),
        start: 0,
        offset: 0,
        duration: roundTo(decoded.duration, 3),
        gainDb: 0,
        sampleRate: decoded.sampleRate,
        data: decoded.data,
        peaks: computePeaks(decoded.data),
      },
    ];
    tracks.push(stripTrack(track));
  }

  if (tracks.length === 0) {
    throw new Error('Could not decode any audio files in that folder.');
  }

  const doc: StoredSong = {
    version: 3,
    id: songId,
    title: validTitle(folderName || 'Imported song'),
    notes: '',
    key: '',
    tracks,
    armedTrackId: tracks[0]?.id ?? null,
    tempo: DEFAULT_DRUM_BPM,
    timeSignature: '4/4',
    metronomeOn: false,
    master: defaultMaster(),
    masterInserts: [],
    target: -14,
    revision: 1,
    updatedAt,
  };
  const versions: StoredVersion[] = [
    { id: `${songId}:1`, songId, revision: 1, savedAt: updatedAt, doc },
  ];
  return { doc, versions, audio, skipped };
}

export default function App() {
  const engineRef = useRef<StudioEngine | null>(null);
  if (!engineRef.current) engineRef.current = new StudioEngine();
  const engine = engineRef.current;

  const [hydrated, setHydrated] = useState(false);
  const [view, setView] = useState<'library' | 'studio' | 'download' | 'changelog' | 'about'>('library');
  const [songId, setSongId] = useState<string | null>(null);
  const [library, setLibrary] = useState<LibrarySong[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [playlistDialog, setPlaylistDialog] = useState<Playlist | null>(null);
  const [openingSongId, setOpeningSongId] = useState<string | null>(null);
  const [title, setTitle] = useState('Untitled session');
  const [notes, setNotes] = useState('');
  const [songKey, setSongKey] = useState<SongKey>('');
  const [tracks, setTracks] = useState<Track[]>([]);
  const [tempo, setTempo] = useState(DEFAULT_DRUM_BPM);
  const [timeSignature, setTimeSignature] = useState<DrumTimeSignature>('4/4');
  const [timelineMode, setTimelineMode] = useState<TimelineDisplayMode>('time');
  const [master, setMaster] = useState<MasterSettings>(defaultMaster);
  const [masterInserts, setMasterInserts] = useState<PluginInstance[]>([]);
  const [effectsTrackId, setEffectsTrackId] = useState<string | null>(null);
  const [masterEffectsOpen, setMasterEffectsOpen] = useState(false);
  const [automationTrackId, setAutomationTrackId] = useState<string | null>(null);
  const [bouncingTrackId, setBouncingTrackId] = useState<string | null>(null);
  const [target, setTarget] = useState<TargetLufs>(-14);

  const [selectedInputId, setSelectedInputId] = useState('');
  const [selectedOutputId, setSelectedOutputId] = useState('default');
  const [inputDevices, setInputDevices] = useState<AudioDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<AudioDeviceInfo[]>([]);
  const [permission, setPermission] = useState<PermissionState>('unknown');
  const [inputOpen, setInputOpen] = useState(false);
  const [inputBusy, setInputBusy] = useState(false);
  const [inputGainDb, setInputGainDb] = useState(0);
  const [inputAutoGain, setInputAutoGain] = useState(true);
  const [inputGainEffectiveDb, setInputGainEffectiveDb] = useState(0);
  const [monitorOn, setMonitorOn] = useState(false);
  const [outputSinkSupported] = useState(() => engine.sinkSupported());

  const [armedTrackId, setArmedTrackId] = useState<string | null>(null);
  const [selectedClip, setSelectedClip] = useState<SelectedClip>(null);
  const [drumEditor, setDrumEditor] = useState<{
    trackId: string | null;
    clipId: string | null;
  } | null>(null);
  const [loopRange, setLoopRange] = useState<LoopRange | null>(null);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [clipClipboard, setClipClipboard] = useState<{
    clip: AudioClip;
    sourceTrackId: string;
  } | null>(null);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [metronomeVolume, setMetronomeVolume] = useState(0.8);
  const [metronomeSound, setMetronomeSound] = useState<MetronomeSound>('default');
  const [metronomeMenuOpen, setMetronomeMenuOpen] = useState(false);
  const [metronomePreviewing, setMetronomePreviewing] = useState(false);
  const [countInBars, setCountInBars] = useState<0 | 1 | 2>(0);
  const [countingIn, setCountingIn] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [transportBusy, setTransportBusy] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [position, setPosition] = useState(0);
  const [recordStartOffset, setRecordStartOffset] = useState(0);
  const [recordingElapsed, setRecordingElapsed] = useState(0);
  const [importing, setImporting] = useState(false);

  const [metrics, setMetrics] = useState<MasterMetrics>(ZERO_METRICS);
  const [autoBusy, setAutoBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updatePhase, setUpdatePhase] = useState<'idle' | 'downloading' | 'opened' | 'error'>('idle');
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updateError, setUpdateError] = useState('');
  const [updateCheckState, setUpdateCheckState] = useState<
    'idle' | 'checking' | 'up-to-date' | 'error'
  >('idle');
  const [updateCheckError, setUpdateCheckError] = useState('');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [offlineReady, setOfflineReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('loading');
  const [baseline, setBaseline] = useState<{ sig: string; revision: number }>({
    sig: '',
    revision: 0,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saveCommentOpen, setSaveCommentOpen] = useState(false);
  const [saveComment, setSaveComment] = useState('');
  const [notesOpen, setNotesOpen] = useState(false);
  const [masteringOpen, setMasteringOpen] = useState(false);
  const [masterEqOpen, setMasterEqOpen] = useState(false);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [leavePrompt, setLeavePrompt] = useState(false);

  const inputBusyRef = useRef(false);
  const initialInputIdRef = useRef('');
  const initialOutputIdRef = useRef('default');
  const audioSavedIdsRef = useRef<Set<string>>(new Set());
  const analysisSeqRef = useRef(0);
  const toastCounterRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const monitorHintShownRef = useRef(false);
  const tracksRef = useRef<Track[]>([]);
  const tempoRef = useRef(DEFAULT_DRUM_BPM);
  const armedTrackIdRef = useRef<string | null>(null);
  const selectedClipRef = useRef<SelectedClip>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const clipClipboardRef = useRef<{ clip: AudioClip; sourceTrackId: string } | null>(null);
  const keyboardActionsRef = useRef<{
    togglePlay: () => void;
    deleteSelected: () => void;
    resetPlayhead: () => void;
    copySelected: () => void;
    pasteClip: () => void;
  }>({
    togglePlay: () => undefined,
    deleteSelected: () => undefined,
    resetPlayhead: () => undefined,
    copySelected: () => undefined,
    pasteClip: () => undefined,
  });
  const historyRef = useRef<{ past: HistoryEntry[]; present: HistoryEntry | null; future: HistoryEntry[] }>({
    past: [],
    present: null,
    future: [],
  });
  const historyMetaRef = useRef<{ sig: string; token: string; time: number }>({
    sig: '',
    token: '',
    time: 0,
  });
  const applyingHistoryRef = useRef(false);
  const undoActionRef = useRef<() => void>(() => undefined);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const isRecordingRef = useRef(false);
  const countingInRef = useRef(false);
  const countInCancelRef = useRef(false);
  const inputEndedHandlerRef = useRef<() => Promise<void>>(async () => undefined);
  const songIdRef = useRef<string | null>(null);
  const selectedTracksRef = useRef<Record<string, string>>({});
  const viewRef = useRef(view);
  viewRef.current = view;
  const playlistsRef = useRef<Playlist[]>([]);
  playlistsRef.current = playlists;
  const busySwitchRef = useRef(false);
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const savingRef = useRef(false);
  const pendingSongIdRef = useRef<string | null>(null);
  const leaveResolverRef = useRef<((choice: LeaveChoice) => void) | null>(null);
  const saveCommentResolverRef = useRef<((comment: string | null) => void) | null>(null);
  const saveActionRef = useRef<() => void>(() => undefined);
  const docStateRef = useRef<SongDraftState>({
    title,
    notes,
    key: songKey,
    tracks,
    armedTrackId,
    tempo,
    timeSignature,
    metronomeOn,
    loopRange,
    loopEnabled,
    master,
    masterInserts,
    target,
  });
  docStateRef.current = {
    title,
    notes,
    key: songKey,
    tracks,
    armedTrackId,
    tempo,
    timeSignature,
    metronomeOn,
    loopRange,
    loopEnabled,
    master,
    masterInserts,
    target,
  };

  const resetHistory = useCallback((state: SongDraftState) => {
    const entry: HistoryEntry = { state, sig: draftStateSignature(state) };
    historyRef.current = { past: [], present: entry, future: [] };
    historyMetaRef.current = { sig: entry.sig, token: '', time: 0 };
    applyingHistoryRef.current = false;
    setHistoryState({ canUndo: false, canRedo: false });
  }, []);

  const restoreHistory = useCallback((entry: HistoryEntry) => {
    const state = entry.state;
    applyingHistoryRef.current = true;
    historyRef.current.present = entry;
    historyMetaRef.current = { sig: entry.sig, token: '', time: 0 };
    tracksRef.current = state.tracks;
    tempoRef.current = state.tempo;
    armedTrackIdRef.current = state.armedTrackId;
    docStateRef.current = state;
    setTracks(state.tracks);
    setTitle(state.title);
    setNotes(state.notes);
    setSongKey(state.key);
    setTempo(state.tempo);
    setTimeSignature(state.timeSignature);
    setMetronomeOn(state.metronomeOn);
    setLoopRange(state.loopRange);
    setLoopEnabled(state.loopEnabled);
    setMaster(state.master);
    setMasterInserts(state.masterInserts);
    setTarget(state.target);
    setArmedTrackId(state.armedTrackId);
    const selection = selectedClipRef.current;
    if (
      selection &&
      !state.tracks.some(
        (track) =>
          track.id === selection.trackId && track.clips.some((clip) => clip.id === selection.clipId),
      )
    ) {
      selectedClipRef.current = null;
      setSelectedClip(null);
    }
    setDrumEditor((previous) => {
      if (!previous || previous.trackId === null) return previous;
      const track = state.tracks.find((item) => item.id === previous.trackId);
      if (!track) return null;
      if (previous.clipId && !track.clips.some((clip) => clip.id === previous.clipId)) return null;
      return previous;
    });
  }, []);

  const undoAction = useCallback(() => {
    if (isRecordingRef.current) return;
    const history = historyRef.current;
    const previous = history.past.pop();
    if (!previous) return;
    if (history.present) history.future.push(history.present);
    restoreHistory(previous);
    setHistoryState({ canUndo: history.past.length > 0, canRedo: history.future.length > 0 });
  }, [restoreHistory]);

  const redoAction = useCallback(() => {
    if (isRecordingRef.current) return;
    const history = historyRef.current;
    const next = history.future.pop();
    if (!next) return;
    if (history.present) history.past.push(history.present);
    restoreHistory(next);
    setHistoryState({ canUndo: history.past.length > 0, canRedo: history.future.length > 0 });
  }, [restoreHistory]);
  undoActionRef.current = undoAction;

  const applyTracks = useCallback((updater: (previous: Track[]) => Track[]) => {
    setTracks((previous) => {
      const next = updater(previous);
      tracksRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);

  useEffect(() => {
    armedTrackIdRef.current = armedTrackId;
  }, [armedTrackId]);

  useEffect(() => {
    selectedClipRef.current = selectedClip;
  }, [selectedClip]);

  useEffect(() => {
    clipClipboardRef.current = clipClipboard;
  }, [clipClipboard]);

  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  const notify = useCallback((message: string, tone: ToastTone = 'default', action?: ToastAction) => {
    const id = toastCounterRef.current + 1;
    toastCounterRef.current = id;
    setToast({ id, message, tone, action });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast((current) => (current && current.id === id ? null : current));
      },
      action ? 7000 : tone === 'error' ? 5600 : 3800,
    );
  }, []);

  const player = useMusicPlayer({
    onError: (message) => notify(message, 'error'),
  });

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!isNativeDesktopApp()) return;
    const bridge = desktopBridge();
    if (!bridge) return;
    let cancelled = false;
    const stopProgress = bridge.onUpdateProgress((progress) => {
      if (!cancelled) setUpdateProgress(progress);
    });
    bridge
      .checkForUpdates()
      .then((result) => {
        if (!cancelled && result.status === 'available') setUpdateInfo(result);
      })
      .catch((error) => {
        console.warn('Could not check for desktop updates.', error);
      });
    return () => {
      cancelled = true;
      stopProgress();
    };
  }, []);

  const handleCheckUpdates = useCallback(async () => {
    const bridge = desktopBridge();
    if (!bridge) return;
    setUpdateCheckState('checking');
    setUpdateCheckError('');
    try {
      const result = await bridge.checkForUpdates();
      if (result.status === 'available') {
        setUpdateInfo(result);
        setUpdateCheckState('idle');
      } else {
        setUpdateInfo(null);
        setUpdateCheckState('up-to-date');
      }
    } catch (error) {
      console.warn('Could not check for desktop updates.', error);
      setUpdateCheckState('error');
      setUpdateCheckError(errorText(error, 'The update check failed.'));
    }
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    if (!updateInfo) return;
    const bridge = desktopBridge();
    if (!bridge) return;
    if (!updateInfo.downloadUrl) {
      window.open(updateInfo.releaseUrl, '_blank', 'noreferrer');
      return;
    }
    setUpdatePhase('downloading');
    setUpdateProgress(null);
    setUpdateError('');
    try {
      await bridge.downloadUpdate(updateInfo.downloadUrl);
      setUpdatePhase('opened');
    } catch (error) {
      setUpdatePhase('error');
      setUpdateError(errorText(error, 'The update could not be downloaded.'));
    }
  }, [updateInfo]);

  const getInputLevel = useCallback(() => engine.getInputLevel(), [engine]);
  const isInputClipping = useCallback(() => engine.isInputClipping(), [engine]);
  const getOutputLevel = useCallback(() => engine.getOutputLevel(), [engine]);

  const refreshDevices = useCallback(
    async (announce = false) => {
      if (!navigator.mediaDevices?.enumerateDevices) {
        setPermission('unavailable');
        if (announce) notify('This browser does not list audio devices.', 'error');
        return;
      }
      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        const inputs = mapDevices(list, 'audioinput');
        const outputs = mapDevices(list, 'audiooutput');
        setInputDevices(inputs);
        setOutputDevices(outputs);
        setSelectedInputId((previous) => {
          if (previous && (previous === 'default' || inputs.some((device) => device.deviceId === previous))) {
            return previous;
          }
          return inputs.length > 0 ? 'default' : '';
        });
        setSelectedOutputId((previous) => {
          if (previous && (previous === 'default' || outputs.some((device) => device.deviceId === previous))) {
            return previous;
          }
          return 'default';
        });
        if (announce) notify('Device list refreshed.');
      } catch (error) {
        console.warn('Could not enumerate audio devices.', error);
        if (announce) notify('Could not read the audio devices. Try again.', 'error');
      }
    },
    [notify],
  );

  const inputOptions = useMemo<AudioDeviceInfo[]>(() => {
    if (inputDevices.length === 0 || inputDevices.some((device) => device.deviceId === 'default')) {
      return inputDevices;
    }
    return [
      { deviceId: 'default', label: 'System default input', kind: 'audioinput', unnamed: false },
      ...inputDevices,
    ];
  }, [inputDevices]);

  const outputOptions = useMemo<AudioDeviceInfo[]>(() => {
    if (outputDevices.some((device) => device.deviceId === 'default')) return outputDevices;
    return [
      { deviceId: 'default', label: 'System default output', kind: 'audiooutput', unnamed: false },
      ...outputDevices,
    ];
  }, [outputDevices]);

  const openInput = useCallback(
    async (deviceId: string, options: { silent?: boolean } = {}) => {
      if (inputBusyRef.current) return null;
      inputBusyRef.current = true;
      setInputBusy(true);
      try {
        const result = await engine.enableInput(deviceId);
        setInputOpen(true);
        setMonitorOn(false);
        setPermission('granted');
        await refreshDevices(false);
        return result;
      } catch (error) {
        const message = errorText(error, 'Could not open the microphone.');
        setInputOpen(false);
        setMonitorOn(false);
        if (/blocked/i.test(message)) setPermission('denied');
        if (!options.silent) notify(message, 'error');
        return null;
      } finally {
        inputBusyRef.current = false;
        setInputBusy(false);
      }
    },
    [engine, notify, refreshDevices],
  );

  // Signature of the live Studio content, used to find unsaved changes.
  const currentDraftSignature = useCallback(
    () => songSignature(makeSongDraft(songIdRef.current ?? 'draft', docStateRef.current)),
    [],
  );

  const isDirtyNow = useCallback(
    () => currentDraftSignature() !== baselineRef.current.sig,
    [currentDraftSignature],
  );

  // Save the open song only when the user asks. Each save adds a version snapshot.
  const handleSave = useCallback(async (comment = ''): Promise<boolean> => {
    if (savingRef.current) return false;
    const state = docStateRef.current;
    const signature = currentDraftSignature();
    if (songIdRef.current && signature === baselineRef.current.sig) {
      setSaveStatus('saved');
      return true;
    }
    savingRef.current = true;
    setSaveStatus('saving');
    const existingId = songIdRef.current;
    try {
      const id = existingId ?? (pendingSongIdRef.current ??= makeId());
      const draft = makeSongDraft(id, state);

      // Store the audio of new clips first. Old audio stays so older versions can be restored.
      const needed = new Map<string, { data: Float32Array; sampleRate: number }>();
      for (const track of state.tracks) {
        for (const clip of track.clips) {
          if (!needed.has(clip.audioId)) {
            needed.set(clip.audioId, { data: clip.data, sampleRate: clip.sampleRate });
          }
        }
      }
      const writtenAudio: string[] = [];
      for (const [audioId, audio] of needed) {
        if (audioSavedIdsRef.current.has(audioId)) continue;
        await saveAudio(audioId, id, audio.data, audio.sampleRate);
        writtenAudio.push(audioId);
      }

      const revision = (existingId ? baselineRef.current.revision : 0) + 1;
      const savedAt = Date.now();
      const doc: StoredSong = { ...draft, revision, updatedAt: savedAt };
      await saveSong(doc);
      const note = sanitizeComment(comment);
      await saveVersion({
        id: `${id}:${revision}`,
        songId: id,
        revision,
        savedAt,
        ...(note ? { comment: note } : {}),
        doc,
      });

      for (const audioId of writtenAudio) audioSavedIdsRef.current.add(audioId);
      if (!existingId) {
        pendingSongIdRef.current = null;
        songIdRef.current = id;
        setSongId(id);
        replaceRoute({ name: 'song', songId: id });
      }
      baselineRef.current = { sig: signature, revision };
      setBaseline({ sig: signature, revision });
      setSaveStatus('saved');
      setHistoryRefresh((value) => value + 1);
      const summary = summarizeSong(doc);
      if (summary) {
        setLibrary((previous) =>
          sortSongs([summary, ...previous.filter((song) => song.id !== summary.id)]),
        );
      }
      notify(`Saved “${doc.title}” as version ${revision}.`, 'success');
      return true;
    } catch (error) {
      console.warn('Could not save the song.', error);
      setSaveStatus('error');
      notify(errorText(error, 'Could not save the song.'), 'error');
      return false;
    } finally {
      savingRef.current = false;
    }
  }, [currentDraftSignature, notify]);

  // Ask for an optional comment, then save the song as a new version.
  const askSaveComment = useCallback(
    () =>
      new Promise<string | null>((resolve) => {
        saveCommentResolverRef.current = resolve;
        setSaveComment('');
        setSaveCommentOpen(true);
      }),
    [],
  );

  const closeSaveComment = useCallback((comment: string | null) => {
    const resolve = saveCommentResolverRef.current;
    saveCommentResolverRef.current = null;
    setSaveCommentOpen(false);
    setSaveComment('');
    resolve?.(comment);
  }, []);

  const submitSaveComment = useCallback(() => {
    closeSaveComment(saveComment);
  }, [closeSaveComment, saveComment]);

  const cancelSaveComment = useCallback(() => {
    closeSaveComment(null);
  }, [closeSaveComment]);

  const requestSave = useCallback(() => {
    if (savingRef.current) return;
    if (songIdRef.current && !isDirtyNow()) {
      void handleSave();
      return;
    }
    void askSaveComment().then((comment) => {
      if (comment === null) return;
      void handleSave(comment);
    });
  }, [askSaveComment, handleSave, isDirtyNow]);

  // Load a song document into the Studio and make it the open song.
  // keepBaseline is for version restore: the saved baseline stays on the latest save.
  const applyLoadedSong = useCallback(
    (
      id: string,
      doc: LoadedStoredSession,
      audioRecords: Map<string, StoredAudio>,
      options: { keepBaseline?: boolean } = {},
    ) => {
      let restoredTracks = restoreTracksFromSession(doc, audioRecords);
      let restoredArmed = pickArmedTrack(
        restoredTracks,
        selectedTracksRef.current[id] ?? doc.armedTrackId,
      );
      if (restoredTracks.length === 0) {
        const first = createDefaultTrack([]);
        restoredTracks = [first];
        restoredArmed = first.id;
      } else if (!restoredArmed) {
        restoredArmed = restoredTracks[0].id;
      }
      const nextTitle = validTitle(doc.title);
      const nextNotes = sanitizeNotes(doc.notes);
      const nextTempo = inferSongTempo(doc, restoredTracks);
      const nextTimeSignature = sanitizeTimeSignature(doc.timeSignature);
      const nextMetronomeOn = doc.metronomeOn === true;
      const nextLoop = sanitizeLoop(doc.loop);
      restoredTracks = retimeDrumTracks(restoredTracks, nextTempo).tracks;
      const nextKey = sanitizeSongKey(doc.key);
      const nextMaster = sanitizeMaster(doc.master);
      const nextInserts = sanitizeInserts(doc.masterInserts);
      const nextTarget = sanitizeTarget(doc.target);
      const restoredState: SongDraftState = {
        title: nextTitle,
        notes: nextNotes,
        key: nextKey,
        tracks: restoredTracks,
        armedTrackId: restoredArmed,
        tempo: nextTempo,
        timeSignature: nextTimeSignature,
        metronomeOn: nextMetronomeOn,
        loopRange: nextLoop.range,
        loopEnabled: nextLoop.enabled,
        master: nextMaster,
        masterInserts: nextInserts,
        target: nextTarget,
      };

      engine.stopPlayback();
      tracksRef.current = restoredTracks;
      setTracks(restoredTracks);
      setTitle(nextTitle);
      setNotes(nextNotes);
      tempoRef.current = nextTempo;
      setTempo(nextTempo);
      setTimeSignature(nextTimeSignature);
      setMetronomeOn(nextMetronomeOn);
      setLoopRange(nextLoop.range);
      setLoopEnabled(nextLoop.enabled);
      setSongKey(nextKey);
      setMaster(nextMaster);
      setMasterInserts(nextInserts);
      setTarget(nextTarget);
      engine.setMasterSettings(nextMaster);
      setArmedTrackId(restoredArmed);
      armedTrackIdRef.current = restoredArmed;
      selectedClipRef.current = null;
      setSelectedClip(null);
      setDrumEditor(null);
      setNotesOpen(false);
      audioSavedIdsRef.current = new Set(audioRecords.keys());
      if (!options.keepBaseline) {
        const sig = songSignature(makeSongDraft(id, restoredState));
        const revision = storedRevision(doc);
        baselineRef.current = { sig, revision };
        setBaseline({ sig, revision });
        pendingSongIdRef.current = null;
      }
      docStateRef.current = restoredState;
      resetHistory(restoredState);
      songIdRef.current = id;
      setSongId(id);
      setPosition(0);
      setRecordStartOffset(0);
      setRecordingElapsed(0);
      setIsPlaying(false);
      setIsRecording(false);
      isRecordingRef.current = false;
      setMetrics(ZERO_METRICS);
    },
    [engine, resetHistory],
  );

  // Put blank, unsaved content in the Studio. The song enters the library only on Save.
  const applyBlankDraft = useCallback(
    (nextTitle: string) => {
      engine.stopPlayback();
      const blank = blankSongState(nextTitle);
      docStateRef.current = blank;
      tracksRef.current = blank.tracks;
      setTracks(blank.tracks);
      setTitle(blank.title);
      setNotes(blank.notes);
      setSongKey(blank.key);
      tempoRef.current = blank.tempo;
      setTempo(blank.tempo);
      setTimeSignature(blank.timeSignature);
      setMetronomeOn(blank.metronomeOn);
      setMaster(blank.master);
      setMasterInserts(blank.masterInserts);
      setTarget(blank.target);
      engine.setMasterSettings(blank.master);
      setArmedTrackId(blank.armedTrackId);
      armedTrackIdRef.current = blank.armedTrackId;
      selectedClipRef.current = null;
      setSelectedClip(null);
      setDrumEditor(null);
      setLoopRange(null);
      setLoopEnabled(false);
      setNotesOpen(false);
      audioSavedIdsRef.current = new Set();
      songIdRef.current = null;
      setSongId(null);
      pendingSongIdRef.current = null;
      resetHistory(blank);
      const sig = songSignature(makeSongDraft('draft', blank));
      baselineRef.current = { sig, revision: 0 };
      setBaseline({ sig, revision: 0 });
      setPosition(0);
      setRecordStartOffset(0);
      setRecordingElapsed(0);
      setIsPlaying(false);
      setIsRecording(false);
      isRecordingRef.current = false;
      setMetrics(ZERO_METRICS);
      setSaveStatus('saved');
    },
    [engine, resetHistory],
  );

  // Clear the Studio when the open song is deleted. Nothing is saved until a new song is made.
  const resetStudioDraft = useCallback(() => {
    applyBlankDraft('Untitled session');
  }, [applyBlankDraft]);

  // Restore the song library and the last opened song from IndexedDB.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const drumSamplesLoad = loadDrumSamples().catch((error) => {
        console.warn('Could not load the bundled drum samples.', error);
      });
      const [snapshot, storedPlaylists] = await Promise.all([
        loadLibrary(),
        loadPlaylists(),
        drumSamplesLoad,
      ]);
      if (cancelled) return;

      let songs: LibrarySong[] = [];
      let settings = snapshot.settings;
      let loadedSong: {
        id: string;
        doc: LoadedStoredSession;
        audio: Map<string, StoredAudio>;
      } | null = null;
      let migratedLegacy = false;

      for (const raw of snapshot.songs) {
        const summary = summarizeSong(raw);
        if (summary) songs.push(summary);
      }
      songs = sortSongs(songs);

      const legacy = snapshot.legacy;
      if (!settings && legacy && legacy.session) {
        // Move the single-session save from older versions into the library as the first song.
        const legacyDoc = legacy.session;
        let legacyTracks = restoreTracksFromSession(legacyDoc, legacy.audio);
        let legacyArmed = pickArmedTrack(legacyTracks, null);
        if (legacyTracks.length === 0) {
          const first = createDefaultTrack([]);
          legacyTracks = [first];
          legacyArmed = first.id;
        }
        const id = makeId();
        const legacyTempo = inferSongTempo(legacyDoc, legacyTracks);
        legacyTracks = retimeDrumTracks(legacyTracks, legacyTempo).tracks;
        const draft = makeSongDraft(id, {
          title: validTitle(legacyDoc.title),
          notes: sanitizeNotes(legacyDoc.notes),
          key: sanitizeSongKey(legacyDoc.key),
          tracks: legacyTracks,
          armedTrackId: legacyArmed,
          tempo: legacyTempo,
          timeSignature: sanitizeTimeSignature(legacyDoc.timeSignature),
          metronomeOn: legacyDoc.metronomeOn === true,
          loopRange: null,
          loopEnabled: false,
          master: sanitizeMaster(legacyDoc.master),
          masterInserts: sanitizeInserts(legacyDoc.masterInserts),
          target: sanitizeTarget(legacyDoc.target),
        });
        const doc: StoredSong = { ...draft, updatedAt: Date.now() };
        try {
          await saveSong(doc);
          for (const [audioId, record] of legacy.audio) {
            await saveAudio(audioId, id, record.data, record.sampleRate);
          }
          await deleteLegacySession();
          const legacySettings: LibrarySettings = {
            activeSongId: id,
            inputId: typeof legacyDoc.inputId === 'string' ? legacyDoc.inputId : '',
            outputId:
              typeof legacyDoc.outputId === 'string' && legacyDoc.outputId
                ? legacyDoc.outputId
                : 'default',
            inputGainDb: isFiniteNumber(legacyDoc.inputGainDb)
              ? clamp(legacyDoc.inputGainDb, INPUT_GAIN_MIN_DB, INPUT_GAIN_MAX_DB)
              : 0,
            inputAutoGain:
              typeof legacyDoc.inputAutoGain === 'boolean' ? legacyDoc.inputAutoGain : true,
            timelineMode: legacyDoc.timelineMode === 'beats' ? 'beats' : 'time',
            selectedTracks: sanitizeSelectedTracks(legacyDoc.selectedTracks),
          };
          settings = legacySettings;
          await saveSettings(legacySettings);
          const summary = summarizeSong(doc);
          if (summary) songs = sortSongs([summary, ...songs]);
          loadedSong = { id, doc, audio: legacy.audio };
          migratedLegacy = true;
        } catch (error) {
          console.warn('Could not move the saved session into the library.', error);
        }
      }

      // Deep links go straight to the song page, or to a new song page.
      const initialRoute = parseRoute(window.location.pathname);
      if (initialRoute) replaceRoute(initialRoute);
      else replaceRoute({ name: 'library' });
      let missingRouteSong = false;
      if (initialRoute?.name === 'song') {
        loadedSong = null;
        if (songs.some((song) => song.id === initialRoute.songId)) {
          const loaded = await loadSong(initialRoute.songId);
          if (cancelled) return;
          if (loaded.session && (loaded.session.version === 3 || loaded.session.version === 2)) {
            loadedSong = { id: initialRoute.songId, doc: loaded.session, audio: loaded.audio };
          }
        }
        if (!loadedSong) missingRouteSong = true;
      } else if (
        initialRoute?.name === 'new' ||
        initialRoute?.name === 'download' ||
        initialRoute?.name === 'changelog'
      ) {
        loadedSong = null;
      } else if (!migratedLegacy && settings) {
        const activeId = typeof settings.activeSongId === 'string' ? settings.activeSongId : null;
        if (activeId && songs.some((song) => song.id === activeId)) {
          const loaded = await loadSong(activeId);
          if (cancelled) return;
          if (loaded.session && (loaded.session.version === 3 || loaded.session.version === 2)) {
            loadedSong = { id: activeId, doc: loaded.session, audio: loaded.audio };
          }
        }
      }

      if (cancelled) return;

      const savedInputId = typeof settings?.inputId === 'string' ? settings.inputId : '';
      const savedOutputId =
        typeof settings?.outputId === 'string' && settings.outputId ? settings.outputId : 'default';
      const savedGain = isFiniteNumber(settings?.inputGainDb)
        ? clamp(settings.inputGainDb, INPUT_GAIN_MIN_DB, INPUT_GAIN_MAX_DB)
        : 0;
      const savedAutoGain =
        typeof settings?.inputAutoGain === 'boolean' ? settings.inputAutoGain : true;
      const savedTimelineMode: TimelineDisplayMode =
        settings?.timelineMode === 'beats' ? 'beats' : 'time';
      selectedTracksRef.current = sanitizeSelectedTracks(settings?.selectedTracks);
      setTimelineMode(savedTimelineMode);
      setSelectedInputId(savedInputId);
      setSelectedOutputId(savedOutputId);
      setInputGainDb(savedGain);
      setInputGainEffectiveDb(savedAutoGain ? 0 : savedGain);
      setInputAutoGain(savedAutoGain);
      initialInputIdRef.current = savedInputId;
      initialOutputIdRef.current = savedOutputId;
      engine.setInputAutoGain(savedAutoGain);
      engine.setInputGain(savedGain);
      setLibrary(songs);
      setPlaylists(sortPlaylists(sanitizePlaylists(storedPlaylists)));

      if (missingRouteSong) {
        replaceRoute({ name: 'library' });
        applyBlankDraft('Untitled session');
        setView('library');
        notify('That song could not be found on this device.', 'error');
      } else if (initialRoute?.name === 'new') {
        applyBlankDraft(nextSongName(songs));
        setView('studio');
      } else if (initialRoute?.name === 'download') {
        applyBlankDraft('Untitled session');
        setView('download');
      } else if (initialRoute?.name === 'changelog') {
        applyBlankDraft('Untitled session');
        setView('changelog');
      } else if (initialRoute?.name === 'about') {
        applyBlankDraft('Untitled session');
        setView('about');
      } else if (loadedSong) {
        applyLoadedSong(loadedSong.id, loadedSong.doc, loadedSong.audio);
        setView(initialRoute?.name === 'song' ? 'studio' : 'library');
      } else {
        // No open song yet: keep a blank draft in memory until a song is opened or created.
        applyBlankDraft('Untitled session');
        setView('library');
      }

      setSaveStatus('saved');
      setHydrated(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [engine, applyLoadedSong, applyBlankDraft, notify]);

  // After restore: list devices and open the input automatically if access was granted before.
  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;

    void (async () => {
      await refreshDevices(false);

      // Re-apply a saved output route. A fresh AudioContext starts on the
      // system default, so the picker and the real route would drift apart.
      const savedOutputId = initialOutputIdRef.current;
      if (outputSinkSupported && savedOutputId && savedOutputId !== 'default') {
        try {
          await engine.setOutputDevice(savedOutputId);
        } catch {
          if (!cancelled) {
            setSelectedOutputId('default');
            notify('The saved output is not available now. Using the default output.', 'default');
          }
        }
      }

      let nextPermission: PermissionState = 'prompt';
      if (!navigator.mediaDevices?.getUserMedia) {
        nextPermission = 'unavailable';
      } else if (navigator.permissions?.query) {
        try {
          const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          nextPermission = status.state === 'granted' ? 'granted' : status.state === 'denied' ? 'denied' : 'prompt';
        } catch {
          nextPermission = 'prompt';
        }
      }
      if (cancelled) return;
      setPermission(nextPermission);
      if (nextPermission === 'granted') {
        const opened = await openInput(initialInputIdRef.current, { silent: true });
        if (cancelled && opened) engine.closeInput();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hydrated, refreshDevices, openInput, engine, outputSinkSupported, notify]);

  useEffect(() => {
    if (!hydrated) return;
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const onChange = () => {
      void refreshDevices(false);
    };
    mediaDevices.addEventListener('devicechange', onChange);
    return () => mediaDevices.removeEventListener('devicechange', onChange);
  }, [hydrated, refreshDevices]);

  // Keep the audio graph in step with React state.
  useEffect(() => {
    engine.setMasterSettings(master);
  }, [engine, master]);

  useEffect(() => {
    engine.setMasterInserts(masterInserts);
  }, [engine, masterInserts]);

  useEffect(() => {
    engine.setInputGain(inputGainDb);
  }, [engine, inputGainDb]);

  useEffect(() => {
    engine.setInputAutoGain(inputAutoGain);
  }, [engine, inputAutoGain]);

  useEffect(() => {
    engine.syncMix(tracks);
  }, [engine, tracks]);

  // The armed track's effects also process the live input while monitoring.
  useEffect(() => {
    const armed = armedTrackId ? tracks.find((track) => track.id === armedTrackId) ?? null : null;
    engine.setInputEffects(armed);
  }, [engine, tracks, armedTrackId]);

  const duration = useMemo(() => mixDuration(tracks), [tracks]);
  const effectsTrack = useMemo(
    () => (effectsTrackId ? tracks.find((item) => item.id === effectsTrackId) ?? null : null),
    [effectsTrackId, tracks],
  );
  const automationTrack = useMemo(
    () => (automationTrackId ? tracks.find((item) => item.id === automationTrackId) ?? null : null),
    [automationTrackId, tracks],
  );
  const effectiveLoopRange = loopRange;

  useEffect(() => {
    engine.setLoop(loopEnabled ? effectiveLoopRange : null);
  }, [engine, effectiveLoopRange, loopEnabled]);

  useEffect(() => {
    engine.setMetronome(metronomeOn, tempo);
  }, [engine, metronomeOn, tempo]);

  useEffect(() => {
    engine.setMetronomeVolume(metronomeVolume);
  }, [engine, metronomeVolume]);

  useEffect(() => {
    engine.setMetronomeSound(metronomeSound);
  }, [engine, metronomeSound]);

  // The menu preview plays only while the settings menu is open.
  useEffect(() => {
    if (metronomePreviewing && metronomeMenuOpen) {
      void engine.startMetronomeAudition();
    } else {
      engine.stopMetronomeAudition();
    }
  }, [engine, metronomePreviewing, metronomeMenuOpen]);

  useEffect(
    () => () => {
      engine.dispose();
    },
    [engine],
  );

  // There is no auto save. Warn before the tab closes with unsaved changes.
  const dirty = useMemo(
    () =>
      hydrated &&
      songSignature(
        makeSongDraft(songId ?? 'draft', {
          title,
          notes,
          key: songKey,
          tracks,
          armedTrackId,
          tempo,
          timeSignature,
          metronomeOn,
          loopRange,
          loopEnabled,
          master,
          masterInserts,
          target,
        }),
      ) !== baseline.sig,
    [
      hydrated,
      songId,
      title,
      notes,
      songKey,
      tracks,
      armedTrackId,
      tempo,
      timeSignature,
      metronomeOn,
      loopRange,
      loopEnabled,
      master,
      masterInserts,
      target,
      baseline.sig,
    ],
  );

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Keep a snapshot of each song edit for undo and redo.
  useEffect(() => {
    if (!hydrated) return;
    const state: SongDraftState = {
      title,
      notes,
      key: songKey,
      tracks,
      armedTrackId,
      tempo,
      timeSignature,
      metronomeOn,
      loopRange,
      loopEnabled,
      master,
      masterInserts,
      target,
    };
    const sig = draftStateSignature(state);
    const history = historyRef.current;
    if (applyingHistoryRef.current) {
      applyingHistoryRef.current = false;
      history.present = { state, sig };
      historyMetaRef.current = { sig, token: '', time: 0 };
      setHistoryState({ canUndo: history.past.length > 0, canRedo: history.future.length > 0 });
      return;
    }
    if (!history.present) {
      history.present = { state, sig };
      historyMetaRef.current = { sig, token: '', time: 0 };
      return;
    }
    if (sig === history.present.sig) return;
    const previous = history.present;
    const info = historyChangeInfo(previous.state, state);
    if (info.keys.length === 1 && info.keys[0] === 'armedTrackId') {
      history.present = { state, sig };
      return;
    }
    const now = performance.now();
    const coalesce =
      isContinuousHistoryChange(info.keys, info.token) &&
      historyMetaRef.current.sig === previous.sig &&
      historyMetaRef.current.token === info.token &&
      now - historyMetaRef.current.time < HISTORY_COALESCE_MS;
    if (!coalesce) {
      history.past.push(previous);
      if (history.past.length > HISTORY_LIMIT) {
        history.past.splice(0, history.past.length - HISTORY_LIMIT);
      }
    }
    history.present = { state, sig };
    history.future = [];
    historyMetaRef.current = { sig, token: info.token, time: now };
    setHistoryState({ canUndo: history.past.length > 0, canRedo: false });
  }, [
    hydrated,
    title,
    notes,
    songKey,
    tracks,
    armedTrackId,
    tempo,
    timeSignature,
    metronomeOn,
    loopRange,
    loopEnabled,
    master,
    masterInserts,
    target,
  ]);

  // Remember the selected track for each song.
  useEffect(() => {
    if (!hydrated) return;
    const activeSongId = songIdRef.current;
    if (!activeSongId || !armedTrackId) return;
    if (!tracks.some((track) => track.id === armedTrackId)) return;
    selectedTracksRef.current = { ...selectedTracksRef.current, [activeSongId]: armedTrackId };
  }, [hydrated, songId, armedTrackId, tracks]);

  // Remember the audio routing and the open song between visits.
  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      saveSettings({
        activeSongId: songIdRef.current,
        inputId: selectedInputId,
        outputId: selectedOutputId,
        inputGainDb,
        inputAutoGain,
        timelineMode,
        selectedTracks: selectedTracksRef.current,
      }).catch((error) => console.warn('Could not save the settings.', error));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    songId,
    armedTrackId,
    selectedInputId,
    selectedOutputId,
    inputGainDb,
    inputAutoGain,
    timelineMode,
  ]);

  // Measure loudness and peak after the mix or the master settles.
  useEffect(() => {
    if (!hydrated) return;
    if (countClips(tracks) === 0) {
      analysisSeqRef.current += 1;
      setMetrics(ZERO_METRICS);
      return;
    }
    let cancelled = false;
    const seq = analysisSeqRef.current + 1;
    analysisSeqRef.current = seq;
    setMetrics((previous) => (previous.analyzing ? previous : { ...previous, analyzing: true }));

    const timer = window.setTimeout(() => {
      analyzeMix(tracks, master, 48000, masterInserts, tempo)
        .then((result) => {
          if (cancelled || seq !== analysisSeqRef.current) return;
          setMetrics({
            lufs: Number.isFinite(result.lufs) ? result.lufs : null,
            peak: Number.isFinite(result.peak) ? result.peak : null,
            before: Number.isFinite(result.before) ? result.before : null,
            analyzing: false,
          });
        })
        .catch((error) => {
          console.warn('Could not measure the mix.', error);
          if (cancelled || seq !== analysisSeqRef.current) return;
          setMetrics((previous) => ({ ...previous, analyzing: false }));
        });
    }, 420);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hydrated, tracks, master, masterInserts, tempo]);

  const finishRecording = useCallback(async (): Promise<FinishedTake | null> => {
    try {
      const take: RecordedTake = await engine.stopRecording();
      const existing = tracksRef.current;
      let targetTrack = armedTrackIdRef.current
        ? existing.find((track) => track.id === armedTrackIdRef.current)
        : undefined;
      let baseTracks = existing;
      if (!targetTrack) {
        targetTrack = createDefaultTrack(existing);
        baseTracks = [...existing, targetTrack];
      }
      const clip: AudioClip = {
        id: makeId(),
        audioId: makeId(),
        name: nextTakeName(existing),
        start: roundTo(take.offset, 3),
        offset: 0,
        duration: roundTo(take.duration, 3),
        gainDb: 0,
        sampleRate: take.sampleRate,
        data: take.data,
        peaks: computePeaks(take.data),
      };
      const updatedTrack: Track = { ...targetTrack, clips: [...targetTrack.clips, clip] };
      const nextTracks = baseTracks.map((track) =>
        track.id === updatedTrack.id ? updatedTrack : track,
      );
      tracksRef.current = nextTracks;
      docStateRef.current = { ...docStateRef.current, tracks: nextTracks, armedTrackId: updatedTrack.id };
      setTracks(nextTracks);
      setArmedTrackId(updatedTrack.id);
      armedTrackIdRef.current = updatedTrack.id;
      selectedClipRef.current = { trackId: updatedTrack.id, clipId: clip.id };
      setSelectedClip(selectedClipRef.current);
      if (!engine.isPlaying()) {
        const endPosition = roundTo(take.offset + clip.duration, 3);
        engine.setPosition(endPosition);
        setPosition(endPosition);
      }
      setIsRecording(false);
      isRecordingRef.current = false;
      setRecordingElapsed(0);
      return {
        trackId: updatedTrack.id,
        clip,
        trackName: updatedTrack.name,
        startedAt: roundTo(take.offset, 3),
      };
    } catch (error) {
      setIsRecording(false);
      isRecordingRef.current = false;
      setRecordingElapsed(0);
      notify(errorText(error, 'Could not save the take.'), 'error');
      return null;
    }
  }, [engine, notify]);

  const startRecordingFlow = useCallback(async () => {
    setTransportBusy(true);
    let startedPlayback = false;
    try {
      if (!engine.isInputOpen()) {
        const opened = await openInput(selectedInputId, { silent: false });
        if (!opened) return;
      }

      const existing = tracksRef.current;
      let targetTrack = armedTrackIdRef.current
        ? existing.find((track) => track.id === armedTrackIdRef.current)
        : undefined;
      if (!targetTrack) {
        targetTrack = createDefaultTrack(existing);
        const nextTracks = [...existing, targetTrack];
        tracksRef.current = nextTracks;
        docStateRef.current = { ...docStateRef.current, tracks: nextTracks, armedTrackId: targetTrack.id };
        setTracks(nextTracks);
        setArmedTrackId(targetTrack.id);
        armedTrackIdRef.current = targetTrack.id;
      }

      // Count in with the metronome before the take and playback start.
      if (metronomeOn && countInBars > 0) {
        engine.stopMetronomeAudition();
        setMetronomePreviewing(false);
        countInCancelRef.current = false;
        countingInRef.current = true;
        setCountingIn(true);
        await engine.playCountIn(countInBars, tempoRef.current);
        const cancelled = countInCancelRef.current;
        countingInRef.current = false;
        setCountingIn(false);
        if (cancelled) return;
      }

      let startPos = Math.max(0, engine.getPosition());
      const total = mixDuration(existing);
      if (!engine.isPlaying() && total > startPos + 0.01) {
        const actual = await engine.play(existing, startPos);
        startPos = actual;
        setPosition(actual);
        setIsPlaying(true);
        startedPlayback = true;
      }

      const info = await engine.startRecording(startPos);
      setRecordStartOffset(info.offset);
      setRecordingElapsed(0);
      setIsRecording(true);
      isRecordingRef.current = true;
      setPosition(info.offset);
    } catch (error) {
      if (startedPlayback) {
        const pausedAt = engine.pause();
        setPosition(pausedAt);
        setIsPlaying(false);
      }
      notify(errorText(error, 'Could not start recording.'), 'error');
    } finally {
      setTransportBusy(false);
    }
  }, [engine, notify, openInput, selectedInputId, metronomeOn, countInBars]);

  useEffect(() => {
    engine.callbacks.onPlaybackEnd = () => {
      setIsPlaying(false);
      setPosition(engine.getPosition());
    };
    engine.callbacks.onInputEnded = () => {
      void inputEndedHandlerRef.current();
    };
    engine.callbacks.onInputGainAdjusted = (db) => {
      setInputGainEffectiveDb(Number(db.toFixed(1)));
    };
    return () => {
      engine.callbacks.onPlaybackEnd = undefined;
      engine.callbacks.onInputEnded = undefined;
      engine.callbacks.onInputGainAdjusted = undefined;
    };
  }, [engine]);

  useEffect(() => {
    inputEndedHandlerRef.current = async () => {
      setInputOpen(false);
      setMonitorOn(false);
      if (isRecordingRef.current) {
        setTransportBusy(true);
        const done = await finishRecording();
        engine.stopPlayback();
        engine.closeInput();
        setIsPlaying(false);
        setPosition(0);
        setTransportBusy(false);
        if (done) notify(`Input disconnected. “${done.clip.name}” was saved up to that point.`, 'default');
        else notify('Input disconnected before the take could be saved.', 'error');
      } else {
        engine.closeInput();
        notify('Input disconnected. Reconnect it or choose another microphone.', 'error');
      }
      void refreshDevices(false);
    };
  });

  const handleInputChange = async (deviceId: string) => {
    if (isRecording || inputBusyRef.current) return;
    const previous = selectedInputId;
    setSelectedInputId(deviceId);
    if (!inputOpen) return;
    const opened = await openInput(deviceId, { silent: false });
    if (!opened && previous && previous !== deviceId) {
      const restored = await openInput(previous, { silent: true });
      setSelectedInputId(restored ? previous : deviceId);
    }
  };

  const handleOutputChange = async (deviceId: string) => {
    const previous = selectedOutputId;
    setSelectedOutputId(deviceId);
    if (!outputSinkSupported) return;
    try {
      await engine.setOutputDevice(deviceId);
      const label = outputOptions.find((device) => device.deviceId === deviceId)?.label ?? 'default output';
      notify(`Output routed to ${label}.`);
    } catch (error) {
      setSelectedOutputId(previous);
      notify(errorText(error, 'Could not switch the output device.'), 'error');
    }
  };

  const handleMonitorToggle = async () => {
    if (!inputOpen) {
      notify('Enable your input first, then turn on monitoring.', 'default');
      return;
    }
    const next = !monitorOn;
    try {
      await engine.setMonitor(next);
      setMonitorOn(next);
      if (next && !monitorHintShownRef.current) {
        monitorHintShownRef.current = true;
        notify('Monitoring is on. Wear headphones to avoid feedback.');
      }
    } catch (error) {
      notify(errorText(error, 'Could not change monitoring.'), 'error');
    }
  };

  const clipCount = useMemo(() => countClips(tracks), [tracks]);
  const hasAudio = clipCount > 0;
  const drumEditorTrack = drumEditor
    ? tracks.find((track) => track.id === drumEditor.trackId) ?? null
    : null;
  const drumEditorClip =
    drumEditor?.clipId && drumEditorTrack
      ? drumEditorTrack.clips.find((clip) => clip.id === drumEditor.clipId) ?? null
      : null;
  const closeDrumEditor = useCallback(() => setDrumEditor(null), []);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);
  const recordingEnd = recordStartOffset + recordingElapsed;
  const visibleDuration = useMemo(() => {
    const contentEnd = Math.max(duration, isRecording ? recordingEnd : 0);
    return Math.max(20, Math.ceil((contentEnd + 4) / 5) * 5);
  }, [duration, isRecording, recordingEnd]);

  useEffect(() => {
    if (!isRecording) return;
    const update = () => setRecordingElapsed(engine.getRecordingElapsed());
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [engine, isRecording]);

  const handleRecordToggle = async () => {
    if (autoBusy || exporting) return;
    if (countingInRef.current) {
      countInCancelRef.current = true;
      engine.cancelCountIn();
      return;
    }
    if (transportBusy) return;
    if (isRecording) {
      setTransportBusy(true);
      const done = await finishRecording();
      setTransportBusy(false);
      if (done) notify(describeAddedClip(done), 'success');
      return;
    }
    await startRecordingFlow();
  };

  const handleStop = async () => {
    if (countingInRef.current) {
      countInCancelRef.current = true;
      engine.cancelCountIn();
      return;
    }
    if (transportBusy) return;
    if (isRecording) {
      setTransportBusy(true);
      const done = await finishRecording();
      engine.stopPlayback();
      setIsPlaying(false);
      setPosition(0);
      setTransportBusy(false);
      if (done) notify(describeAddedClip(done), 'success');
      return;
    }
    engine.stopPlayback();
    setIsPlaying(false);
    setPosition(0);
  };

  const answerLeavePrompt = useCallback((choice: LeaveChoice) => {
    setLeavePrompt(false);
    const resolve = leaveResolverRef.current;
    leaveResolverRef.current = null;
    resolve?.(choice);
  }, []);

  // Ask what to do with unsaved changes before the Studio is left or replaced.
  const confirmLeave = useCallback(async (): Promise<boolean> => {
    if (!isDirtyNow()) return true;
    const choice = await new Promise<LeaveChoice>((resolve) => {
      leaveResolverRef.current = resolve;
      setLeavePrompt(true);
    });
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      const comment = await askSaveComment();
      if (comment === null) return false;
      return handleSave(comment);
    }
    return true;
  }, [askSaveComment, handleSave, isDirtyNow]);

  // Drop unsaved edits and put the last saved song back into the Studio.
  const discardUnsavedChanges = useCallback(async () => {
    const id = songIdRef.current;
    if (!id) {
      applyBlankDraft('Untitled session');
      return;
    }
    const loaded = await loadSong(id);
    if (loaded.session && (loaded.session.version === 3 || loaded.session.version === 2)) {
      applyLoadedSong(id, loaded.session, loaded.audio);
      setSaveStatus('saved');
    } else {
      applyBlankDraft('Untitled session');
    }
  }, [applyBlankDraft, applyLoadedSong]);

  // Load a saved version into the Studio. It stays unsaved until the user presses Save.
  const handleRestoreVersion = async (version: StoredVersion) => {
    const id = songIdRef.current;
    if (!id || busySwitchRef.current || savingRef.current) return;
    if (isRecordingRef.current) {
      notify('Stop recording before you restore a version.', 'default');
      return;
    }
    busySwitchRef.current = true;
    try {
      const loaded = await loadSong(id);
      if (!loaded.session || (loaded.session.version !== 3 && loaded.session.version !== 2)) {
        notify('Could not find the song audio for this version.', 'error');
        return;
      }
      applyLoadedSong(id, version.doc, loaded.audio, { keepBaseline: true });
      setSaveStatus('saved');
      setHistoryOpen(false);
      notify(`Version ${version.revision} loaded into the Studio. Press Save to keep it.`, 'success');
    } catch (error) {
      notify(errorText(error, 'Could not restore that version.'), 'error');
    } finally {
      busySwitchRef.current = false;
    }
  };

  // Put the address bar back on the open page when a back/forward move is stopped.
  const restoreCurrentRoute = useCallback(() => {
    const id = songIdRef.current;
    if (viewRef.current === 'studio') {
      replaceRoute(id ? { name: 'song', songId: id } : { name: 'new' });
    } else if (viewRef.current === 'download') {
      replaceRoute({ name: 'download' });
    } else if (viewRef.current === 'changelog') {
      replaceRoute({ name: 'changelog' });
    } else if (viewRef.current === 'about') {
      replaceRoute({ name: 'about' });
    } else {
      replaceRoute({ name: 'library' });
    }
  }, []);

  const handleNewSong = async (fromHistory = false) => {
    if (busySwitchRef.current) {
      if (fromHistory) restoreCurrentRoute();
      return;
    }
    if (isRecordingRef.current) {
      if (fromHistory) restoreCurrentRoute();
      notify('Stop recording before you start a new song.', 'default');
      return;
    }
    busySwitchRef.current = true;
    setOpeningSongId('new');
    try {
      if (!(await confirmLeave())) {
        if (fromHistory) restoreCurrentRoute();
        return;
      }
      player.stop();
      applyBlankDraft(nextSongName(library));
      if (fromHistory) replaceRoute({ name: 'new' });
      else pushRoute({ name: 'new' });
      setView('studio');
    } finally {
      busySwitchRef.current = false;
      setOpeningSongId(null);
    }
  };

  const handleOpenSong = async (targetId: string, fromHistory = false) => {
    if (busySwitchRef.current || isRecordingRef.current) {
      if (fromHistory) restoreCurrentRoute();
      return;
    }
    if (songIdRef.current === targetId) {
      player.stop();
      if (fromHistory) replaceRoute({ name: 'song', songId: targetId });
      else pushRoute({ name: 'song', songId: targetId });
      setView('studio');
      return;
    }
    busySwitchRef.current = true;
    setOpeningSongId(targetId);
    try {
      if (!(await confirmLeave())) {
        if (fromHistory) restoreCurrentRoute();
        return;
      }
      player.stop();
      engine.stopPlayback();
      setIsPlaying(false);
      const loaded = await loadSong(targetId);
      if (!loaded.session || (loaded.session.version !== 3 && loaded.session.version !== 2)) {
        setLibrary((previous) => previous.filter((song) => song.id !== targetId));
        notify('That song could not be found on this device.', 'error');
        if (fromHistory) restoreCurrentRoute();
        return;
      }
      applyLoadedSong(targetId, loaded.session, loaded.audio);
      setSaveStatus('saved');
      if (fromHistory) replaceRoute({ name: 'song', songId: targetId });
      else pushRoute({ name: 'song', songId: targetId });
      setView('studio');
    } catch (error) {
      notify(errorText(error, 'Could not open that song.'), 'error');
      if (fromHistory) restoreCurrentRoute();
    } finally {
      busySwitchRef.current = false;
      setOpeningSongId(null);
    }
  };

  const handleGoLibrary = async (fromHistory = false) => {
    if (busySwitchRef.current || savingRef.current) {
      if (fromHistory) restoreCurrentRoute();
      return;
    }
    busySwitchRef.current = true;
    try {
      if (isRecordingRef.current) {
        setTransportBusy(true);
        const done = await finishRecording();
        setTransportBusy(false);
        if (done) notify(describeAddedClip(done), 'success');
      }
      if (!(await confirmLeave())) {
        if (fromHistory) restoreCurrentRoute();
        return;
      }
      if (isDirtyNow()) {
        // The user chose to discard: reload the last save, or clear a new draft.
        await discardUnsavedChanges();
      }
      if (engine.isPlaying()) {
        engine.stopPlayback();
        setIsPlaying(false);
        setPosition(0);
      }
      setExportOpen(false);
      selectedClipRef.current = null;
      setSelectedClip(null);
      setDrumEditor(null);
      if (fromHistory) replaceRoute({ name: 'library' });
      else pushRoute({ name: 'library' });
      setView('library');
    } catch (error) {
      notify(errorText(error, 'Could not open the song library.'), 'error');
      if (fromHistory) restoreCurrentRoute();
    } finally {
      busySwitchRef.current = false;
    }
  };

  const handleGoDownload = async (fromHistory = false) => {
    if (busySwitchRef.current || savingRef.current) {
      if (fromHistory) restoreCurrentRoute();
      return;
    }
    busySwitchRef.current = true;
    try {
      if (isRecordingRef.current) {
        setTransportBusy(true);
        const done = await finishRecording();
        setTransportBusy(false);
        if (done) notify(describeAddedClip(done), 'success');
      }
      if (!(await confirmLeave())) {
        if (fromHistory) restoreCurrentRoute();
        return;
      }
      if (isDirtyNow()) {
        await discardUnsavedChanges();
      }
      if (engine.isPlaying()) {
        engine.stopPlayback();
        setIsPlaying(false);
        setPosition(0);
      }
      setExportOpen(false);
      selectedClipRef.current = null;
      setSelectedClip(null);
      setDrumEditor(null);
      if (fromHistory) replaceRoute({ name: 'download' });
      else pushRoute({ name: 'download' });
      setView('download');
    } catch (error) {
      notify(errorText(error, 'Could not open the download page.'), 'error');
      if (fromHistory) restoreCurrentRoute();
    } finally {
      busySwitchRef.current = false;
    }
  };

  const handleGoChangelog = async (fromHistory = false) => {
    if (busySwitchRef.current || savingRef.current) {
      if (fromHistory) restoreCurrentRoute();
      return;
    }
    busySwitchRef.current = true;
    try {
      if (isRecordingRef.current) {
        setTransportBusy(true);
        const done = await finishRecording();
        setTransportBusy(false);
        if (done) notify(describeAddedClip(done), 'success');
      }
      if (!(await confirmLeave())) {
        if (fromHistory) restoreCurrentRoute();
        return;
      }
      if (isDirtyNow()) {
        await discardUnsavedChanges();
      }
      if (engine.isPlaying()) {
        engine.stopPlayback();
        setIsPlaying(false);
        setPosition(0);
      }
      setExportOpen(false);
      selectedClipRef.current = null;
      setSelectedClip(null);
      setDrumEditor(null);
      if (fromHistory) replaceRoute({ name: 'changelog' });
      else pushRoute({ name: 'changelog' });
      setView('changelog');
    } catch (error) {
      notify(errorText(error, 'Could not open the changelog.'), 'error');
      if (fromHistory) restoreCurrentRoute();
    } finally {
      busySwitchRef.current = false;
    }
  };

  const handleGoAbout = async (fromHistory = false) => {
    if (busySwitchRef.current || savingRef.current) {
      if (fromHistory) restoreCurrentRoute();
      return;
    }
    busySwitchRef.current = true;
    try {
      if (isRecordingRef.current) {
        setTransportBusy(true);
        const done = await finishRecording();
        setTransportBusy(false);
        if (done) notify(describeAddedClip(done), 'success');
      }
      if (!(await confirmLeave())) {
        if (fromHistory) restoreCurrentRoute();
        return;
      }
      if (isDirtyNow()) {
        await discardUnsavedChanges();
      }
      if (engine.isPlaying()) {
        engine.stopPlayback();
        setIsPlaying(false);
        setPosition(0);
      }
      setExportOpen(false);
      selectedClipRef.current = null;
      setSelectedClip(null);
      setDrumEditor(null);
      if (fromHistory) replaceRoute({ name: 'about' });
      else pushRoute({ name: 'about' });
      setView('about');
    } catch (error) {
      notify(errorText(error, 'Could not open the about page.'), 'error');
      if (fromHistory) restoreCurrentRoute();
    } finally {
      busySwitchRef.current = false;
    }
  };

  const handleDeleteSong = async (id: string) => {
    if (busySwitchRef.current) return;
    busySwitchRef.current = true;
    try {
      await deleteSong(id);
      setLibrary((previous) => previous.filter((song) => song.id !== id));
      const changedPlaylists = playlistsRef.current
        .filter((playlist) => playlist.songIds.includes(id))
        .map((playlist) => ({
          ...playlist,
          songIds: playlist.songIds.filter((songId) => songId !== id),
          updatedAt: Date.now(),
        }));
      if (changedPlaylists.length > 0) {
        const changedIds = new Set(changedPlaylists.map((playlist) => playlist.id));
        setPlaylists((previous) =>
          previous.map((playlist) =>
            changedIds.has(playlist.id)
              ? changedPlaylists.find((item) => item.id === playlist.id) ?? playlist
              : playlist,
          ),
        );
        await Promise.all(changedPlaylists.map((playlist) => savePlaylist(playlist))).catch(
          (error) => {
            console.warn('Could not update the playlists.', error);
          },
        );
      }
      if (player.currentSongId === id) player.stop();
      if (songIdRef.current === id) resetStudioDraft();
      notify('Song deleted.');
    } catch (error) {
      notify(errorText(error, 'Could not delete the song.'), 'error');
    } finally {
      busySwitchRef.current = false;
    }
  };

  const handlePlaySong = (song: LibrarySong) => {
    if (player.context?.kind === 'song' && player.currentSongId === song.id) {
      player.toggle();
      return;
    }
    player.playSong({ songId: song.id, title: song.title });
  };

  const handlePlayPlaylist = (playlist: Playlist) => {
    if (player.context?.kind === 'playlist' && player.context.id === playlist.id) {
      player.toggle();
      return;
    }
    const tracks = playlist.songIds
      .map((songId) => library.find((song) => song.id === songId))
      .filter((song): song is LibrarySong => Boolean(song))
      .map((song) => ({ songId: song.id, title: song.title }));
    if (tracks.length === 0) {
      notify('Add songs to this playlist before you play it.', 'error');
      return;
    }
    player.playPlaylist(playlist.id, tracks);
  };

  const handleSavePlaylist = async (playlist: Playlist) => {
    try {
      await savePlaylist(playlist);
      setPlaylists((previous) =>
        sortPlaylists([...previous.filter((item) => item.id !== playlist.id), playlist]),
      );
      setPlaylistDialog(null);
      notify(`Playlist “${playlist.name}” saved.`, 'success');
    } catch (error) {
      notify(errorText(error, 'Could not save the playlist.'), 'error');
    }
  };

  const handleDeletePlaylist = async (id: string) => {
    try {
      await deletePlaylist(id);
      setPlaylists((previous) => previous.filter((playlist) => playlist.id !== id));
      if (player.context?.kind === 'playlist' && player.context.id === id) player.stop();
      notify('Playlist deleted.');
    } catch (error) {
      notify(errorText(error, 'Could not delete the playlist.'), 'error');
    }
  };

  // Save an imported song, its audio and its versions together, then add it to the library list.
  const saveImportedSong = async (imported: ImportedSong) => {
    try {
      for (const [audioId, audioRecord] of imported.audio) {
        await saveAudio(audioId, imported.doc.id, audioRecord.data, audioRecord.sampleRate);
      }
      await saveSong(imported.doc);
      for (const version of imported.versions) await saveVersion(version);
    } catch (error) {
      await deleteSong(imported.doc.id).catch(() => undefined);
      throw error;
    }
    const summary = summarizeSong(imported.doc);
    if (summary) {
      setLibrary((previous) =>
        sortSongs([summary, ...previous.filter((song) => song.id !== summary.id)]),
      );
    }
  };

  // Import a song export ZIP into the library. Its audio, song and versions are saved together.
  const handleImportSong = async (file: File) => {
    if (busySwitchRef.current || savingRef.current) return;
    busySwitchRef.current = true;
    setOpeningSongId('import');
    try {
      const imported = await importSongFromZip(file);
      await saveImportedSong(imported);
      const trackCount = imported.doc.tracks.length;
      const extras: string[] = [];
      if (imported.doc.notes?.trim()) extras.push('notes');
      if (imported.versions.length > 0) {
        extras.push(
          imported.versions.length === 1
            ? '1 version'
            : `${imported.versions.length} versions`,
        );
      }
      notify(
        `Imported “${imported.doc.title}” with ${trackCount} ${trackCount === 1 ? 'track' : 'tracks'}${extras.length > 0 ? `, ${extras.join(', ')}` : ''}.`,
        'success',
      );
    } catch (error) {
      notify(errorText(error, 'Could not import that song.'), 'error');
    } finally {
      busySwitchRef.current = false;
      setOpeningSongId(null);
    }
  };

  // Import a folder of audio files into the library. Each file becomes a separate track.
  const handleImportFolder = async (files: File[]) => {
    if (busySwitchRef.current || savingRef.current) return;
    busySwitchRef.current = true;
    setOpeningSongId('import');
    try {
      const imported = await importSongFromFolder(files);
      await saveImportedSong(imported);
      const trackCount = imported.doc.tracks.length;
      const skipped = imported.skipped ?? 0;
      const skippedText =
        skipped > 0
          ? ` Skipped ${skipped} ${skipped === 1 ? 'file' : 'files'} that could not be decoded.`
          : '';
      notify(
        `Imported “${imported.doc.title}” with ${trackCount} ${trackCount === 1 ? 'track' : 'tracks'}.${skippedText}`,
        'success',
      );
    } catch (error) {
      notify(errorText(error, 'Could not import that folder.'), 'error');
    } finally {
      busySwitchRef.current = false;
      setOpeningSongId(null);
    }
  };

  const handlePlayPause = async () => {
    if (transportBusy || autoBusy || exporting || clipCount === 0) return;
    if (isPlaying) {
      const pausedAt = engine.pause();
      setPosition(pausedAt);
      setIsPlaying(false);
      return;
    }
    try {
      const total = mixDuration(tracks);
      let from = engine.getPosition();
      if (from < 0 || from >= total - 0.02) from = 0;
      const actual = await engine.play(tracks, from);
      setPosition(actual);
      setIsPlaying(true);
    } catch (error) {
      notify(errorText(error, 'Playback could not start.'), 'error');
    }
  };

  const handleLoopRangeChange = (range: LoopRange | null) => {
    if (!range) {
      setLoopRange(null);
      setLoopEnabled(false);
      return;
    }
    const start = Math.max(0, roundTo(range.start, 3));
    const end = Math.max(start + 0.05, roundTo(range.end, 3));
    setLoopRange({ start, end });
    setLoopEnabled(true);
    if (!engine.isPlaying()) {
      engine.setPosition(start);
      setPosition(start);
    }
  };

  const handleLoopEnabledChange = (enabled: boolean) => {
    setLoopEnabled(enabled);
    if (enabled && effectiveLoopRange && !engine.isPlaying()) {
      const current = engine.getPosition();
      if (current < effectiveLoopRange.start - 0.01 || current >= effectiveLoopRange.end - 0.01) {
        engine.setPosition(effectiveLoopRange.start);
        setPosition(effectiveLoopRange.start);
      }
    }
  };

  const handleSeek = async (targetTime: number) => {
    if (isRecording || transportBusy) return;
    const target = clamp(targetTime, 0, Math.max(0, visibleDuration - 0.02));
    if (isPlaying) {
      const total = mixDuration(tracks);
      if (total <= 0.02 || target >= total - 0.02) {
        engine.stopPlayback();
        engine.setPosition(target);
        setIsPlaying(false);
        setPosition(target);
        return;
      }
      try {
        const actual = await engine.play(tracks, target);
        setPosition(actual);
      } catch (error) {
        notify(errorText(error, 'Playback could not restart from there.'), 'error');
      }
      return;
    }
    engine.setPosition(target);
    setPosition(target);
  };

  const handleBounceTrack = async (trackId: string) => {
    if (bouncingTrackId || autoBusy || exporting) return;
    const track = tracksRef.current.find((item) => item.id === trackId);
    if (!track || track.clips.length === 0) return;
    setBouncingTrackId(trackId);
    try {
      const bounced = await bounceTrackEffects(track, tempoRef.current, 48000);
      if (!bounced) throw new Error('Add audio to this track first.');
      const latest = tracksRef.current.find((item) => item.id === trackId);
      if (!latest) return;
      const clip: AudioClip = {
        id: makeId(),
        audioId: makeId(),
        name: `${latest.name.trim() || 'Track'} (effects)`.slice(0, 40),
        start: 0,
        offset: 0,
        duration: bounced.data.length / bounced.sampleRate,
        gainDb: 0,
        sampleRate: bounced.sampleRate,
        data: bounced.data,
        peaks: computePeaks(bounced.data),
      };
      const nextTracks = tracksRef.current.map((item) =>
        item.id === trackId ? { ...item, clips: [clip], inserts: [] } : item,
      );
      tracksRef.current = nextTracks;
      setTracks(nextTracks);
      setEffectsTrackId(null);
      notify(
        `Wrote the effects into “${clip.name}” on ${latest.name.trim() || 'the track'}.`,
        'success',
      );
    } catch (error) {
      notify(errorText(error, 'Could not bounce the track effects.'), 'error');
    } finally {
      setBouncingTrackId(null);
    }
  };

  const updateTrack = (id: string, patch: Partial<Track>) => {
    const safePatch = { ...patch };
    if (safePatch.volume !== undefined) safePatch.volume = clamp(safePatch.volume, 0, 1.5);
    if (safePatch.pan !== undefined) safePatch.pan = clamp(safePatch.pan, -1, 1);
    applyTracks((previous) =>
      previous.map((track) => (track.id === id ? { ...track, ...safePatch } : track)),
    );
  };

  const handleAddTrack = () => {
    if (isRecording || transportBusy || autoBusy || exporting) return;
    const previous = tracksRef.current;
    const track = createDefaultTrack(previous);
    const next = [...previous, track];
    tracksRef.current = next;
    setTracks(next);
    setArmedTrackId(track.id);
    armedTrackIdRef.current = track.id;
  };

  const handleAddDrumTrack = () => {
    if (isRecording || transportBusy || autoBusy || exporting) return;
    // Wait for the beat to be added before the new drum track is created, so
    // cancelling the dialog leaves the song unchanged.
    setDrumEditor({ trackId: null, clipId: null });
  };

  const handleOpenDrumEditor = (trackId: string, clipId: string | null) => {
    if (isRecording || autoBusy || exporting) return;
    const track = tracksRef.current.find((item) => item.id === trackId);
    if (!track || track.kind !== 'drum') return;
    const clip = clipId ? track.clips.find((item) => item.id === clipId) : null;
    if (clipId && (!clip || !clip.drum)) return;
    setArmedTrackId(track.id);
    armedTrackIdRef.current = track.id;
    setDrumEditor({ trackId: track.id, clipId: clip ? clip.id : null });
  };

  const handleTimeSignatureChange = (value: DrumTimeSignature) => {
    if (isRecording || transportBusy || autoBusy || exporting) return;
    const next = sanitizeTimeSignature(value);
    if (next === timeSignature) return;
    const result = changeDrumTimeSignature(tracksRef.current, next);
    setTimeSignature(next);
    if (!result.changed) return;
    tracksRef.current = result.tracks;
    setTracks(result.tracks);
  };

  const handleTempoChange = (value: number) => {
    if (isRecording || transportBusy || autoBusy || exporting) return;
    const next = sanitizeTempo(value);
    const previous = tempoRef.current;
    if (next === previous) return;
    const drumResult = retimeDrumTracks(tracksRef.current, next);
    const audioResult = retimeAudioTracks(drumResult.tracks, previous, next);
    tempoRef.current = next;
    setTempo(next);
    if (!drumResult.changed && !audioResult.changed) return;

    const nextTracks = audioResult.tracks;
    tracksRef.current = nextTracks;
    setTracks(nextTracks);
    const ratio = previous / next;
    if (loopRange) {
      setLoopRange({
        start: roundTo(loopRange.start * ratio, 3),
        end: roundTo(loopRange.end * ratio, 3),
      });
    }
    if (!engine.isPlaying()) {
      const nextPosition = roundTo(engine.getPosition() * ratio, 3);
      engine.setPosition(nextPosition);
      setPosition(nextPosition);
    }
    if (audioResult.clipCount > 0) {
      const count = audioResult.clipCount;
      notify(
        `Adjusted ${count} recorded ${count === 1 ? 'clip' : 'clips'} to ${next} BPM.`,
        'success',
      );
    }
  };

  const handleApplyDrum = (pattern: DrumPattern) => {
    if (!drumEditor) return;
    const nextTempo = sanitizeTempo(pattern.bpm);
    const nextSig = sanitizeTimeSignature(pattern.timeSig);
    const previous = tracksRef.current;
    const previousTempo = tempoRef.current;
    const drumResult = retimeDrumTracks(previous, nextTempo);
    let baseTracks =
      nextTempo !== previousTempo
        ? retimeAudioTracks(drumResult.tracks, previousTempo, nextTempo).tracks
        : drumResult.tracks;
    if (nextSig !== timeSignature) {
      baseTracks = changeDrumTimeSignature(baseTracks, nextSig).tracks;
      setTimeSignature(nextSig);
    }
    if (nextTempo !== tempoRef.current) {
      tempoRef.current = nextTempo;
      setTempo(nextTempo);
    }
    const nextPattern: DrumPattern = { ...pattern, bpm: nextTempo, timeSig: nextSig };
    let workingTracks = baseTracks;
    let track = drumEditor.trackId
      ? baseTracks.find((item) => item.id === drumEditor.trackId) ?? null
      : null;
    if (!track) {
      if (drumEditor.trackId) {
        if (baseTracks !== previous) {
          tracksRef.current = baseTracks;
          setTracks(baseTracks);
        }
        setDrumEditor(null);
        return;
      }
      // The drum track is only created when the beat is applied.
      track = createDrumTrack(workingTracks);
      workingTracks = [...workingTracks, track];
    }
    const rendered = renderDrumPattern(nextPattern, DRUM_SAMPLE_RATE);
    setArmedTrackId(track.id);
    armedTrackIdRef.current = track.id;

    if (drumEditor.clipId) {
      const existing = track.clips.find((item) => item.id === drumEditor.clipId);
      if (!existing) {
        setDrumEditor(null);
        return;
      }
      const updated: AudioClip = {
        ...existing,
        audioId: makeId(),
        offset: 0,
        duration: rendered.duration,
        drum: nextPattern,
        data: rendered.data,
        peaks: rendered.peaks,
      };
      const nextTracks = workingTracks.map((item) =>
        item.id === track.id
          ? { ...item, clips: item.clips.map((clip) => (clip.id === updated.id ? updated : clip)) }
          : item,
      );
      tracksRef.current = nextTracks;
      setTracks(nextTracks);
      const selection = { trackId: track.id, clipId: updated.id };
      selectedClipRef.current = selection;
      setSelectedClip(selection);
      setDrumEditor(null);
      notify(`“${updated.name.trim() || 'Beat'}” updated.`, 'success');
      return;
    }

    const clip: AudioClip = {
      id: makeId(),
      audioId: makeId(),
      name: nextBeatName(workingTracks),
      start: placeClipStart(track, Math.max(0, engine.getPosition()), rendered.duration),
      offset: 0,
      duration: rendered.duration,
      gainDb: 0,
      sampleRate: DRUM_SAMPLE_RATE,
      drum: nextPattern,
      data: rendered.data,
      peaks: rendered.peaks,
    };
    const nextTracks = workingTracks.map((item) =>
      item.id === track.id ? { ...item, clips: [...item.clips, clip] } : item,
    );
    tracksRef.current = nextTracks;
    setTracks(nextTracks);
    const selection = { trackId: track.id, clipId: clip.id };
    selectedClipRef.current = selection;
    setSelectedClip(selection);
    setDrumEditor(null);
    notify(`“${clip.name}” added to ${track.name.trim() || 'the drum track'}.`, 'success');
  };

  const handleArmTrack = (trackId: string) => {
    if (isRecording) return;
    if (!tracksRef.current.some((track) => track.id === trackId)) return;
    setArmedTrackId(trackId);
    armedTrackIdRef.current = trackId;
  };

  const handleSongKeyChange = (nextKey: SongKey) => {
    const safeNext = sanitizeSongKey(nextKey);
    if (safeNext === songKey) return;
    if (isRecording || autoBusy || exporting) return;

    const steps = songKeyTransposeSteps(songKey, safeNext);
    if (steps === 0) {
      docStateRef.current = { ...docStateRef.current, key: safeNext };
      setSongKey(safeNext);
      return;
    }

    const shifted = new Map<string, { audioId: string; data: Float32Array; peaks: number[] }>();
    let clipCount = 0;
    const nextTracks = tracksRef.current.map((track) => {
      let changed = false;
      const clips = track.clips.map((clip) => {
        if (clip.drum || clip.data.length === 0) return clip;
        let source = shifted.get(clip.audioId);
        if (!source) {
          const data = transposeAudio(clip.data, steps);
          source = { audioId: makeId(), data, peaks: computePeaks(data) };
          shifted.set(clip.audioId, source);
        }
        changed = true;
        clipCount += 1;
        return {
          ...clip,
          audioId: source.audioId,
          data: source.data,
          peaks: source.peaks,
        };
      });
      return changed ? { ...track, clips } : track;
    });

    if (clipCount > 0) {
      tracksRef.current = nextTracks;
      docStateRef.current = { ...docStateRef.current, key: safeNext, tracks: nextTracks };
      setTracks(nextTracks);
      const amount = Math.abs(steps);
      const direction = steps > 0 ? 'up' : 'down';
      notify(
        `Transposed ${clipCount} ${clipCount === 1 ? 'clip' : 'clips'} ${direction} ${amount} ${amount === 1 ? 'semitone' : 'semitones'} to ${safeNext}.`,
        'success',
      );
    }
    docStateRef.current = { ...docStateRef.current, key: safeNext };
    setSongKey(safeNext);
  };

  const handleDuplicateTrack = (trackId: string) => {
    if (isRecording || autoBusy || exporting) return;
    const previous = tracksRef.current;
    const index = previous.findIndex((track) => track.id === trackId);
    if (index < 0) return;
    const source = previous[index];
    const baseName = source.name.trim() || `Track ${String(index + 1).padStart(2, '0')}`;
    const copy: Track = {
      ...source,
      id: makeId(),
      name: `${baseName} copy`.slice(0, 28),
      clips: source.clips.map((clip) => ({ ...clip, id: makeId() })),
      inserts: (source.inserts ?? []).map((item) => ({
        ...item,
        id: makeId(),
        params: { ...item.params },
      })),
    };
    const next = [...previous];
    next.splice(index + 1, 0, copy);
    tracksRef.current = next;
    setTracks(next);
    setArmedTrackId(copy.id);
    armedTrackIdRef.current = copy.id;
    notify(`Track “${baseName}” duplicated.`, 'default', {
      label: 'Undo',
      run: () => undoActionRef.current(),
    });
  };

  const handleReorderTrack = (trackId: string, toIndex: number) => {
    if (isRecording || transportBusy || autoBusy || exporting) return;
    const previous = tracksRef.current;
    const fromIndex = previous.findIndex((track) => track.id === trackId);
    if (fromIndex < 0) return;
    const targetIndex = clamp(Math.round(toIndex), 0, previous.length - 1);
    if (targetIndex === fromIndex) return;
    const next = [...previous];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(targetIndex, 0, moved);
    tracksRef.current = next;
    setTracks(next);
    notify(`Track “${moved.name.trim() || `Track ${targetIndex + 1}`}” moved to position ${targetIndex + 1}.`, 'default', {
      label: 'Undo',
      run: () => undoActionRef.current(),
    });
  };

  const handleDeleteTrack = (trackId: string) => {
    if (isRecording || autoBusy || exporting) return;
    if (drumEditor?.trackId === trackId) setDrumEditor(null);
    if (effectsTrackId === trackId) setEffectsTrackId(null);
    if (automationTrackId === trackId) setAutomationTrackId(null);
    const previousTracks = tracksRef.current;
    const index = previousTracks.findIndex((track) => track.id === trackId);
    if (index < 0) return;
    const removed = previousTracks[index];
    const previousArmed = armedTrackIdRef.current;
    const previousSelection = selectedClipRef.current;

    let nextTracks = previousTracks.filter((track) => track.id !== trackId);
    if (nextTracks.length === 0) nextTracks = [createDefaultTrack([])];
    let nextArmed = previousArmed === trackId ? null : previousArmed;
    if (!nextArmed || !nextTracks.some((track) => track.id === nextArmed)) {
      nextArmed = nextTracks[Math.min(index, nextTracks.length - 1)]?.id ?? null;
    }

    tracksRef.current = nextTracks;
    setTracks(nextTracks);
    setArmedTrackId(nextArmed);
    armedTrackIdRef.current = nextArmed;
    if (previousSelection?.trackId === trackId) {
      selectedClipRef.current = null;
      setSelectedClip(null);
    }

    notify(`Track “${removed.name.trim() || 'Track'}” deleted.`, 'default', {
      label: 'Undo',
      run: () => undoActionRef.current(),
    });
  };

  const replaceClip = (trackId: string, clipId: string, updater: (clip: AudioClip) => AudioClip) => {
    applyTracks((previous) =>
      previous.map((track) => {
        if (track.id !== trackId) return track;
        return {
          ...track,
          clips: track.clips.map((clip) => (clip.id === clipId ? updater(clip) : clip)),
        };
      }),
    );
  };

  const handleUpdateClip = (
    trackId: string,
    clipId: string,
    patch: Partial<Pick<AudioClip, 'name' | 'start' | 'duration' | 'gainDb'>>,
  ) => {
    if (isRecording || autoBusy || exporting) return;
    replaceClip(trackId, clipId, (clip) => {
      const sourceSeconds = clip.sampleRate > 0 ? clip.data.length / clip.sampleRate : clip.duration;
      const next = { ...clip };
      if (patch.name !== undefined) next.name = patch.name.slice(0, 40);
      if (patch.gainDb !== undefined) next.gainDb = clamp(roundTo(patch.gainDb, 1), -12, 12);
      if (patch.start !== undefined) next.start = Math.max(0, roundTo(patch.start, 3));
      if (patch.duration !== undefined) {
        const limit = clip.drum ? drumPatternDuration(clip.drum) : sourceSeconds;
        const available = Math.max(0.05, limit - next.offset);
        next.duration = clamp(roundTo(patch.duration, 3), 0.05, available);
      }
      return next;
    });
  };

  const handleMoveClip = (trackId: string, clipId: string, start: number) => {
    if (isRecording || autoBusy || exporting) return;
    const clip = tracksRef.current
      .find((track) => track.id === trackId)
      ?.clips.find((item) => item.id === clipId);
    handleUpdateClip(trackId, clipId, {
      start: clip?.drum ? snapDrumStart(clip.drum, start) : start,
    });
  };

  const handleTrimClip = (
    trackId: string,
    clipId: string,
    patch: { start: number; offset: number; duration: number },
  ) => {
    if (isRecording || autoBusy || exporting) return;
    applyTracks((previous) =>
      previous.map((track) => {
        if (track.id !== trackId) return track;
        const clip = track.clips.find((item) => item.id === clipId);
        if (!clip) return track;
        const sourceSeconds = clip.sampleRate > 0 ? clip.data.length / clip.sampleRate : clip.duration;
        // A beat trims up to the end of its pattern. The ring-out tail is extra.
        const limit = clip.drum ? drumPatternDuration(clip.drum) : sourceSeconds;
        const oldEnd = roundTo(clip.start + clip.duration, 3);
        let offset = clamp(roundTo(patch.offset, 3), 0, Math.max(0, limit - 0.05));
        let duration = clamp(roundTo(patch.duration, 3), 0.05, Math.max(0.05, limit - offset));
        let start = Math.max(0, roundTo(patch.start, 3));
        if (
          clip.drum &&
          start > clip.start + 0.0005 &&
          track.clips.some((other) => other.drum && isJoinedEnd(other, clip))
        ) {
          // Joined beats stay joined. Move the beat first to trim its start.
          start = clip.start;
          offset = clip.offset;
          duration = clip.duration;
        }
        const trimmed: AudioClip = { ...clip, start, offset, duration };
        let clips = track.clips.map((item) => (item.id === clipId ? trimmed : item));
        if (clip.drum) {
          // Beats that touch the trimmed end move with it, so no gap opens.
          clips = shiftJoinedDrumFollowers(clips, clipId, oldEnd, roundTo(start + duration, 3));
        }
        return { ...track, clips };
      }),
    );
  };

  const handleMoveClipToTrack = (
    fromTrackId: string,
    clipId: string,
    toTrackId: string,
    start?: number,
  ) => {
    if (isRecording || autoBusy || exporting || fromTrackId === toTrackId) return;
    const previous = tracksRef.current;
    const fromTrack = previous.find((track) => track.id === fromTrackId);
    const clip = fromTrack?.clips.find((item) => item.id === clipId);
    const toTrack = previous.find((track) => track.id === toTrackId);
    if (!fromTrack || !clip || !toTrack) return;
    if (clip.drum && toTrack.kind !== 'drum') return;
    const movedStart =
      start !== undefined && Number.isFinite(start)
        ? Math.max(0, roundTo(clip.drum ? snapDrumStart(clip.drum, start) : start, 3))
        : clip.start;
    const movedClip = { ...clip, start: movedStart };
    const next = previous.map((track) => {
      if (track.id === fromTrackId) return { ...track, clips: track.clips.filter((item) => item.id !== clipId) };
      if (track.id === toTrackId) return { ...track, clips: [...track.clips, movedClip] };
      return track;
    });
    tracksRef.current = next;
    setTracks(next);
    const selection = { trackId: toTrackId, clipId };
    selectedClipRef.current = selection;
    setSelectedClip(selection);
  };

  const handleDeleteClip = (trackId: string, clipId: string) => {
    if (isRecording || autoBusy || exporting) return;
    if (drumEditor?.clipId === clipId) setDrumEditor(null);
    const previousTracks = tracksRef.current;
    const track = previousTracks.find((item) => item.id === trackId);
    const index = track?.clips.findIndex((clip) => clip.id === clipId) ?? -1;
    if (!track || index < 0) return;
    const removed = track.clips[index];
    const nextTracks = previousTracks.map((item) =>
      item.id === trackId ? { ...item, clips: item.clips.filter((clip) => clip.id !== clipId) } : item,
    );
    tracksRef.current = nextTracks;
    setTracks(nextTracks);
    if (selectedClipRef.current?.clipId === clipId) {
      selectedClipRef.current = null;
      setSelectedClip(null);
    }
    notify(`Clip “${removed.name.trim() || 'Clip'}” deleted.`, 'default', {
      label: 'Undo',
      run: () => undoActionRef.current(),
    });
  };

  const handleDuplicateClip = (trackId: string, clipId: string) => {
    if (isRecording || autoBusy || exporting) return;
    const previous = tracksRef.current;
    const track = previous.find((item) => item.id === trackId);
    const clip = track?.clips.find((item) => item.id === clipId);
    if (!track || !clip) return;
    const copy: AudioClip = {
      ...clip,
      id: makeId(),
      start: placeClipStart(track, clip.start + clip.duration, clip.duration),
    };
    const nextTracks = previous.map((item) =>
      item.id === trackId ? { ...item, clips: [...item.clips, copy] } : item,
    );
    tracksRef.current = nextTracks;
    setTracks(nextTracks);
    const selection = { trackId, clipId: copy.id };
    selectedClipRef.current = selection;
    setSelectedClip(selection);
    notify(`“${copy.name.trim() || 'Clip'}” duplicated.`);
  };

  const handleCopyClip = (trackId: string, clipId: string) => {
    const track = tracksRef.current.find((item) => item.id === trackId);
    const clip = track?.clips.find((item) => item.id === clipId);
    if (!track || !clip) return;
    const next = { clip: { ...clip }, sourceTrackId: trackId };
    clipClipboardRef.current = next;
    setClipClipboard(next);
    notify(`“${clip.name.trim() || 'Clip'}” copied.`);
  };

  const handlePasteClip = () => {
    if (isRecording || autoBusy || exporting) return;
    const copied = clipClipboardRef.current;
    if (!copied) {
      notify('Copy a clip first, then paste it at the playhead.', 'default');
      return;
    }
    const previous = tracksRef.current;
    const fits = (track: Track | undefined): track is Track =>
      Boolean(track) && (!copied.clip.drum || track?.kind === 'drum');
    const selectedTrack = previous.find((track) => track.id === armedTrackIdRef.current);
    const sourceTrack = previous.find((track) => track.id === copied.sourceTrackId);
    const target = fits(selectedTrack) ? selectedTrack : fits(sourceTrack) ? sourceTrack : null;
    if (!target) {
      notify(
        copied.clip.drum ? 'Select a drum track to paste this beat.' : 'Select a track to paste this clip.',
        'default',
      );
      return;
    }
    const rawStart = Math.max(0, engine.getPosition());
    const start = copied.clip.drum
      ? snapDrumStart(copied.clip.drum, rawStart)
      : roundTo(rawStart, 3);
    const pasted: AudioClip = { ...copied.clip, id: makeId(), start };
    const nextTracks = previous.map((track) =>
      track.id === target.id ? { ...track, clips: [...track.clips, pasted] } : track,
    );
    tracksRef.current = nextTracks;
    setTracks(nextTracks);
    const selection = { trackId: target.id, clipId: pasted.id };
    selectedClipRef.current = selection;
    setSelectedClip(selection);
    notify(`“${pasted.name.trim() || 'Clip'}” pasted at ${formatClock(start, true)}.`, 'success');
  };

  const handleSplitClip = (trackId: string, clipId: string) => {
    if (isRecording || autoBusy || exporting) return;
    const previous = tracksRef.current;
    const track = previous.find((item) => item.id === trackId);
    const clip = track?.clips.find((item) => item.id === clipId);
    if (!track || !clip) return;
    const playhead = roundTo(Math.max(0, engine.getPosition()), 3);
    const rel = playhead - clip.start;
    if (rel < 0.05 || rel > clip.duration - 0.05) {
      notify('Move the playhead inside the clip to split it.', 'default');
      return;
    }
    const leftClip: AudioClip = { ...clip, duration: roundTo(rel, 3) };
    const rightClip: AudioClip = {
      ...clip,
      id: makeId(),
      name: clip.name,
      start: roundTo(clip.start + rel, 3),
      offset: roundTo(clip.offset + rel, 3),
      duration: roundTo(clip.duration - rel, 3),
    };
    const nextClips = [...track.clips];
    nextClips.splice(nextClips.findIndex((item) => item.id === clipId), 1, leftClip, rightClip);
    const nextTracks = previous.map((item) =>
      item.id === trackId ? { ...item, clips: nextClips } : item,
    );
    tracksRef.current = nextTracks;
    setTracks(nextTracks);
    const selection = { trackId, clipId: rightClip.id };
    selectedClipRef.current = selection;
    setSelectedClip(selection);
    notify(`Clip split at ${formatClock(playhead, true)}.`, 'success');
  };

  const handleImportClick = () => {
    if (isRecording || autoBusy || exporting || importing) return;
    importInputRef.current?.click();
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || importing || isRecording || autoBusy || exporting) return;
    setImporting(true);
    try {
      const decoded = await decodeAudioFile(file);
      if (decoded.duration < 0.1) throw new Error('That audio file is too short to use as a clip.');
      // Add track > Import always makes a new track for the file.
      const existing = tracksRef.current;
      const targetTrack = createDefaultTrack(existing);
      const baseTracks = [...existing, targetTrack];
      const baseName =
        file.name.replace(/\.[^.]+$/, '').trim().slice(0, 40) || nextTakeName(baseTracks);
      const playhead = Math.max(0, engine.getPosition());
      const start = placeClipStart(targetTrack, playhead, decoded.duration);
      const clip: AudioClip = {
        id: makeId(),
        audioId: makeId(),
        name: baseName,
        start,
        offset: 0,
        duration: roundTo(decoded.duration, 3),
        gainDb: 0,
        sampleRate: decoded.sampleRate,
        data: decoded.data,
        peaks: computePeaks(decoded.data),
      };
      const updatedTrack: Track = { ...targetTrack, clips: [...targetTrack.clips, clip] };
      const nextTracks = baseTracks.map((track) =>
        track.id === updatedTrack.id ? updatedTrack : track,
      );
      tracksRef.current = nextTracks;
      setTracks(nextTracks);
      setArmedTrackId(updatedTrack.id);
      armedTrackIdRef.current = updatedTrack.id;
      const selection = { trackId: updatedTrack.id, clipId: clip.id };
      selectedClipRef.current = selection;
      setSelectedClip(selection);
      notify(`“${clip.name}” imported to ${updatedTrack.name.trim() || 'the armed track'}.`, 'success');
    } catch (error) {
      notify(errorText(error, 'Could not import that audio file.'), 'error');
    } finally {
      setImporting(false);
    }
  };

  const updateMaster = (patch: Partial<MasterSettings>) => {
    setMaster((previous) => ({ ...previous, ...patch, preset: patch.preset ?? 'custom' }));
  };

  const applyPreset = (id: PresetId) => {
    const preset = getPreset(id);
    setMaster((previous) => ({ ...previous, ...preset.values, preset: id, bypass: false }));
    setTarget(preset.target);
  };

  const handleTargetChange = (value: TargetLufs) => {
    setTarget(value);
    setMaster((previous) => {
      if (previous.preset === 'custom') return previous;
      return getPreset(previous.preset).target === value ? previous : { ...previous, preset: 'custom' };
    });
  };

  const toggleBypass = () => {
    setMaster((previous) => ({ ...previous, bypass: !previous.bypass }));
  };

  const handleAutoMaster = async () => {
    if (autoBusy || isRecording) return;
    if (clipCount === 0) {
      notify('Record or import audio first, then let auto master finish it.', 'default');
      return;
    }
    setAutoBusy(true);
    try {
      const result = await autoMaster(tracks, master, target, 48000, masterInserts, tempo);
      setMaster(result.settings);
      setMetrics({
        lufs: result.lufs,
        peak: result.peak,
        before: result.before,
        analyzing: false,
      });
      if (result.onTarget) {
        notify(`Master matched −${Math.abs(target)} LUFS at ${formatPeak(result.peak)} dB peak.`, 'success');
      } else {
        notify(
          `Closest match: ${formatLufs(result.lufs)} LUFS. The target needs more gain than the ceiling and gain range allow.`,
          'default',
        );
      }
    } catch (error) {
      notify(errorText(error, 'Auto master could not finish this mix.'), 'error');
    } finally {
      setAutoBusy(false);
    }
  };

  const filename = useMemo(
    () => `${slugify(title) || 'halftone-session'}-master.wav`,
    [title],
  );

  const openExport = () => {
    if (isRecording) {
      notify('Stop recording before exporting your master.', 'default');
      return;
    }
    if (clipCount === 0) {
      notify('Record or import audio first, then export your master.', 'default');
      return;
    }
    if (autoBusy || exporting) return;
    setExportOpen(true);
  };

  const closeExport = useCallback(() => setExportOpen(false), []);

  const handleExport = async (options: ExportOptions) => {
    if (exporting || clipCount === 0) return;
    setExporting(true);
    try {
      let buffer: AudioBuffer;
      let matchedSettings: MasterSettings | null = null;
      if (options.matchTarget && !master.bypass) {
        const result = await autoMaster(tracks, master, target, options.sampleRate, masterInserts, tempo);
        buffer = result.buffer;
        matchedSettings = result.settings;
      } else {
        buffer = await renderMasteredMix(tracks, master, options.sampleRate, masterInserts, tempo);
      }
      const wav = encodeWav(exportBufferChannels(buffer), options.sampleRate, options.bitDepth);
      downloadBlob(wav, filename);
      if (matchedSettings) setMaster(matchedSettings);
      setExportOpen(false);
      notify(`Exported ${filename}. Check your downloads.`, 'success');
    } catch (error) {
      notify(errorText(error, 'Export failed. Please try again.'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportSong = async () => {
    if (exporting || autoBusy || isRecording) return;
    if (clipCount === 0) {
      notify('Record or import audio first, then export the song.', 'default');
      return;
    }
    setExporting(true);
    try {
      const encoder = new TextEncoder();
      const id = songIdRef.current;
      const draft = makeSongDraft(id ?? '', docStateRef.current);
      const base = slugify(draft.title) || 'halftone-session';
      const notesText = draft.notes ?? '';
      const folder = `${base}-tracks`;
      const entries: ZipEntry[] = [];
      const tracksWithClips = tracks.filter((track) => track.clips.length > 0);
      const stems: { trackId: string; trackName: string; file: string }[] = [];

      for (const [index, track] of tracks.entries()) {
        if (track.clips.length === 0) continue;
        const buffer = await renderTrackStem(tracks, track.id, master, 48000, tempo);
        const wav = encodeWav(exportBufferChannels(buffer), 48000, 24);
        const trackName = slugify(track.name) || `track-${index + 1}`;
        const file = `${folder}/${base}-${trackName}.wav`;
        entries.push({
          name: file,
          data: new Uint8Array(await wav.arrayBuffer()),
        });
        stems.push({ trackId: track.id, trackName: track.name, file });
      }

      // Saved versions hold the song document (tracks, notes, master) for each save.
      const versions = id ? await loadVersions(id) : [];
      const versionFiles = versions.map((version) => ({
        revision: version.revision,
        savedAt: version.savedAt,
        ...(version.comment ? { comment: version.comment } : {}),
        file: `${folder}/versions/version-${version.revision}.json`,
      }));
      for (let index = 0; index < versions.length; index += 1) {
        const version = versions[index];
        entries.push({
          name: versionFiles[index].file,
          data: new Uint8Array(
            encoder.encode(
              JSON.stringify(
                {
                  revision: version.revision,
                  savedAt: version.savedAt,
                  ...(version.comment ? { comment: version.comment } : {}),
                  doc: version.doc,
                },
                null,
                2,
              ),
            ),
          ),
        });
      }

      if (notesText.trim()) {
        entries.unshift({
          name: `${folder}/notes.txt`,
          data: new Uint8Array(encoder.encode(notesText)),
        });
      }

      const project = {
        app: 'Halftone Studio',
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        ...draft,
        id: id ?? null,
        revision: id ? baselineRef.current.revision : 0,
        stems,
        versions: versionFiles,
      };
      entries.unshift({
        name: `${folder}/project.json`,
        data: new Uint8Array(encoder.encode(JSON.stringify(project, null, 2))),
      });

      downloadBlob(createZip(entries), `${folder}.zip`);
      setExportOpen(false);
      const extras = ['project'];
      if (notesText.trim()) extras.push('notes');
      if (versions.length > 0) {
        extras.push(versions.length === 1 ? '1 version' : `${versions.length} versions`);
      }
      notify(
        `Exported ${tracksWithClips.length === 1 ? '1 track' : `${tracksWithClips.length} tracks`}, ${extras.join(', ')} in ${folder}.zip. Check your downloads.`,
        'success',
      );
    } catch (error) {
      notify(errorText(error, 'Export failed. Please try again.'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportTrack = async (trackId: string) => {
    if (exporting || autoBusy || isRecording) return;
    const index = tracks.findIndex((track) => track.id === trackId);
    const track = index >= 0 ? tracks[index] : undefined;
    if (!track) return;
    if (track.clips.length === 0) {
      notify('Add audio to this track first, then export it.', 'default');
      return;
    }
    setExporting(true);
    try {
      const buffer = await renderTrackStem(tracks, trackId, master, 48000, tempo);
      const base = slugify(title) || 'halftone-session';
      const trackName = slugify(track.name) || `track-${index + 1}`;
      const name = `${base}-${trackName}.wav`;
      downloadBlob(encodeWav(exportBufferChannels(buffer), 48000, 24), name);
      notify(`Exported ${name}. Check your downloads.`, 'success');
    } catch (error) {
      notify(errorText(error, 'Export failed. Please try again.'), 'error');
    } finally {
      setExporting(false);
    }
  };

  // PWA install prompt and offline-ready state.
  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      notify('Halftone is installed. It works offline too.', 'success');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [notify]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let cancelled = false;
    navigator.serviceWorker.ready
      .then(() => {
        if (!cancelled) setOfflineReady(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    setInstallPrompt(null);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') notify('Installing Halftone…', 'success');
    } catch {
      notify('The install prompt could not open. Use your browser menu to install the app.', 'default');
    }
  };

  keyboardActionsRef.current = {
    togglePlay: () => {
      void handlePlayPause();
    },
    deleteSelected: () => {
      const selection = selectedClipRef.current;
      if (selection) handleDeleteClip(selection.trackId, selection.clipId);
    },
    resetPlayhead: () => {
      void handleSeek(0);
    },
    copySelected: () => {
      const selection = selectedClipRef.current;
      if (selection) handleCopyClip(selection.trackId, selection.clipId);
    },
    pasteClip: () => {
      handlePasteClip();
    },
  };
  saveActionRef.current = () => {
    if (isRecordingRef.current) {
      notify('Stop recording before you save.', 'default');
      return;
    }
    requestSave();
  };

  useEffect(() => {
    if (view !== 'studio') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (hasOpenDialog()) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const typing =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);
      if (typing) return;

      if (event.code === 'Space') {
        event.preventDefault();
        keyboardActionsRef.current.togglePlay();
        return;
      }
      if (event.key === 'Home') {
        event.preventDefault();
        keyboardActionsRef.current.resetPlayhead();
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedClipRef.current) {
        event.preventDefault();
        keyboardActionsRef.current.deleteSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view]);

  // Ctrl/Cmd+C copies the selected clip, and Ctrl/Cmd+V pastes it at the playhead.
  useEffect(() => {
    if (view !== 'studio') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key !== 'c' && key !== 'v') return;
      if (isTextEntryTarget(event.target as HTMLElement | null)) return;
      if (hasOpenDialog()) return;
      event.preventDefault();
      if (key === 'c') keyboardActionsRef.current.copySelected();
      else keyboardActionsRef.current.pasteClip();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view]);

  // Ctrl/Cmd+Z undoes, and Ctrl/Cmd+Shift+Z or Ctrl+Y redoes.
  useEffect(() => {
    if (view !== 'studio') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      const isUndo = key === 'z' && !event.shiftKey;
      const isRedo = (key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey);
      if (!isUndo && !isRedo) return;
      if (isTextEntryTarget(event.target as HTMLElement | null)) return;
      if (hasOpenDialog()) return;
      if (isRecordingRef.current) return;
      event.preventDefault();
      if (event.repeat) return;
      if (isUndo) undoAction();
      else redoAction();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, undoAction, redoAction]);

  // Ctrl/Cmd+S is the only save shortcut. Nothing saves on a timer.
  useEffect(() => {
    if (view !== 'studio') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (event.repeat) return;
      if (hasOpenDialog() && !notesOpen) return;
      saveActionRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, notesOpen]);

  // Browser back and forward move between the library and song pages.
  useEffect(() => {
    if (!hydrated) return;
    const onPopState = () => {
      const route = parseRoute(window.location.pathname);
      if (!route) {
        restoreCurrentRoute();
        return;
      }
      if (route.name === 'library') void handleGoLibrary(true);
      else if (route.name === 'new') void handleNewSong(true);
      else if (route.name === 'download') void handleGoDownload(true);
      else if (route.name === 'changelog') void handleGoChangelog(true);
      else if (route.name === 'about') void handleGoAbout(true);
      else void handleOpenSong(route.songId, true);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [
    hydrated,
    handleGoLibrary,
    handleGoDownload,
    handleGoChangelog,
    handleGoAbout,
    handleNewSong,
    handleOpenSong,
    restoreCurrentRoute,
  ]);

  const loudnessDelta = metrics.lufs !== null ? metrics.lufs - target : null;
  const targetStatus = metrics.analyzing
    ? 'Measuring…'
    : clipCount === 0
      ? 'Waiting for audio'
      : metrics.lufs === null
        ? 'No audio in mix'
        : master.bypass
          ? 'Bypassed'
          : loudnessDelta !== null && Math.abs(loudnessDelta) <= 0.4
            ? 'On target'
            : `${formatSigned(loudnessDelta ?? 0, 1, '')} vs target`;

  let inputStatusLabel = 'Mic off';
  let inputStatusTone: 'good' | 'warn' | 'bad' | 'idle' = 'idle';
  if (inputBusy) {
    inputStatusLabel = 'Connecting…';
    inputStatusTone = 'warn';
  } else if (inputOpen) {
    inputStatusLabel = 'Live';
    inputStatusTone = 'good';
  } else if (permission === 'denied') {
    inputStatusLabel = 'Blocked';
    inputStatusTone = 'bad';
  } else if (permission === 'unavailable') {
    inputStatusLabel = 'Unsupported';
    inputStatusTone = 'bad';
  }
  const inputStatus = inputBusy
    ? 'busy'
    : inputOpen
      ? 'live'
      : permission === 'denied'
        ? 'blocked'
        : permission === 'unavailable'
          ? 'unavailable'
          : 'off';

  const inputRate = engine.getInputSampleRate();
  const inputDetail = inputOpen && inputRate > 0 ? `${(inputRate / 1000).toFixed(1).replace(/\.0$/, '')} kHz live` : undefined;
  const outputDetail = outputSinkSupported ? 'Selectable output' : 'Chosen in system settings';

  const unsaved = dirty || songId === null;
  const saveTone =
    saveStatus === 'loading' || saveStatus === 'saving'
      ? 'saving'
      : saveStatus === 'error'
        ? 'error'
        : unsaved
          ? 'unsaved'
          : 'saved';
  const saveText =
    saveStatus === 'loading'
      ? 'Loading session'
      : saveStatus === 'saving'
        ? 'Saving…'
        : saveStatus === 'error'
          ? 'Save failed'
          : unsaved
            ? 'Unsaved changes'
            : baseline.revision > 0
              ? `Saved · v${baseline.revision}`
              : 'Saved locally';
  const saveDisabled =
    !hydrated ||
    saveStatus === 'saving' ||
    isRecording ||
    autoBusy ||
    exporting ||
    (!dirty && songId !== null);

  const masterOnTarget = loudnessDelta !== null && Math.abs(loudnessDelta) <= 0.4 && !master.bypass;
  const updateProgressPercent = updateProgress?.total
    ? clamp(Math.round((updateProgress.received / updateProgress.total) * 100), 0, 100)
    : null;

  return (
    <div
      className={cn(
        'relative min-h-svh overflow-x-clip pb-[env(safe-area-inset-bottom)]',
        view === 'studio' && 'flex h-dvh min-h-0 flex-col overflow-hidden select-none',
        view !== 'studio' && player.queue.length > 0 && 'pb-40',
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 opacity-40"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.2'/%3E%3C/svg%3E\")",
        }}
      />
      <h1 className="sr-only">Halftone Studio — record and master music</h1>

      {view === 'library' ? (
        <Library
          songs={library}
          playlists={playlists}
          loading={!hydrated}
          openingId={openingSongId}
          currentSongId={player.currentSongId}
          playerPlaying={player.playing}
          playerLoading={player.loading}
          playerContext={player.context}
          onPlaySong={handlePlaySong}
          onPlayPlaylist={handlePlayPlaylist}
          onNewPlaylist={() => setPlaylistDialog(blankPlaylist())}
          onEditPlaylist={(playlist) => setPlaylistDialog(playlist)}
          onDeletePlaylist={(id) => {
            void handleDeletePlaylist(id);
          }}
          onOpenSong={(id) => {
            void handleOpenSong(id);
          }}
          onNewSong={() => {
            void handleNewSong();
          }}
          onDeleteSong={(id) => {
            void handleDeleteSong(id);
          }}
          onImportSong={(file) => {
            void handleImportSong(file);
          }}
          onImportFolder={(files) => {
            void handleImportFolder(files);
          }}
          onOpenDownload={() => {
            void handleGoDownload();
          }}
          onOpenAbout={() => {
            void handleGoAbout();
          }}
          canInstall={canShowInstallButton() && installPrompt !== null}
          showDownload={!isNativeDesktopApp()}
          onInstall={() => {
            void handleInstall();
          }}
        />
      ) : view === 'download' ? (
        <DownloadPage
          onOpenLibrary={() => {
            void handleGoLibrary();
          }}
          onOpenAbout={() => {
            void handleGoAbout();
          }}
          onOpenDownload={() => {
            void handleGoDownload();
          }}
          canInstall={canShowInstallButton() && installPrompt !== null}
          showDownload={!isNativeDesktopApp()}
          onInstall={() => {
            void handleInstall();
          }}
        />
      ) : view === 'changelog' ? (
        <ChangelogPage
          onOpenLibrary={() => {
            void handleGoLibrary();
          }}
          onOpenAbout={() => {
            void handleGoAbout();
          }}
          onOpenDownload={() => {
            void handleGoDownload();
          }}
          canInstall={canShowInstallButton() && installPrompt !== null}
          showDownload={!isNativeDesktopApp()}
          onInstall={() => {
            void handleInstall();
          }}
        />
      ) : view === 'about' ? (
        <AboutPage
          canCheckUpdates={isNativeDesktopApp() && desktopBridge() !== null}
          updateInfo={updateInfo}
          updatePhase={updatePhase}
          updateProgressPercent={updateProgressPercent}
          updateError={updateError}
          updateCheckState={updateCheckState}
          updateCheckError={updateCheckError}
          onCheckUpdates={() => {
            void handleCheckUpdates();
          }}
          onInstallUpdate={() => {
            void handleInstallUpdate();
          }}
          onOpenLibrary={() => {
            void handleGoLibrary();
          }}
          onOpenChangelog={() => {
            void handleGoChangelog();
          }}
          onOpenAbout={() => {
            void handleGoAbout();
          }}
          onOpenDownload={() => {
            void handleGoDownload();
          }}
          canInstall={canShowInstallButton() && installPrompt !== null}
          showDownload={!isNativeDesktopApp()}
          onInstall={() => {
            void handleInstall();
          }}
        />
      ) : (
        <>
          <header className="relative z-40 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-surface px-4 pt-[calc(8px+env(safe-area-inset-top))] pb-2 shadow-[0_1px_0_rgba(0,0,0,0.4)] max-[760px]:px-2 md:grid md:grid-cols-[1fr_auto_1fr] lg:px-7">
            <div className="relative z-[1] flex min-w-0 items-center gap-2.5 justify-self-start max-[760px]:flex-1 md:col-start-1 md:row-start-1">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    className="size-[34px] shrink-0 rounded-[9px] border-border bg-surface text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:bg-surface-strong hover:text-foreground max-[760px]:size-10"
                    aria-label="Studio menu"
                    title="Studio menu"
                  >
                    <Menu size={17} strokeWidth={2} aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  sideOffset={8}
                  aria-label="Studio menu"
                  className="w-[218px] min-w-[218px] gap-0.5 rounded-[10px] border-border bg-surface p-1.5"
                >
                  <DropdownMenuItem
                    disabled={!historyState.canUndo || isRecording}
                    onSelect={() => undoAction()}
                  >
                    <Undo2 size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span className="flex-1">Undo</span>
                    <DropdownMenuShortcut className="font-mono text-[9px] tracking-[0.03em]">
                      Ctrl+Z
                    </DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!historyState.canRedo || isRecording}
                    onSelect={() => redoAction()}
                  >
                    <Redo2 size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span className="flex-1">Redo</span>
                    <DropdownMenuShortcut className="font-mono text-[9px] tracking-[0.03em]">
                      Ctrl+Shift+Z
                    </DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => setNotesOpen(true)}
                    title="Notes and lyrics"
                  >
                    <StickyNote size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span className="flex-1">Notes</span>
                    {notes.trim() ? (
                      <span className="size-1.5 rounded-full bg-orange" aria-hidden="true" />
                    ) : null}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setHistoryOpen(true)} title="Version history">
                    <History size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span className="flex-1">History</span>
                    {baseline.revision > 0 ? (
                      <Badge
                        variant="secondary"
                        className="h-4 min-w-5 rounded-[5px] bg-muted px-1 font-mono text-[9px] font-medium text-muted-foreground"
                      >
                        {baseline.revision}
                      </Badge>
                    ) : null}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setSetupOpen(true)}
                    title="Open the audio setup"
                  >
                    <SlidersHorizontal size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span className="flex-1">Audio setup</span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 font-mono text-[8.5px] font-medium uppercase tracking-[0.08em] text-muted-foreground',
                        inputStatus === 'live' && 'text-[#86cdb4]',
                        inputStatus === 'busy' && 'text-[#e6b566]',
                        (inputStatus === 'blocked' || inputStatus === 'unavailable') &&
                          'text-[#ff9c8a]',
                      )}
                    >
                      <span
                        className={cn(
                          'size-1.5 rounded-full bg-muted-foreground/60',
                          inputStatus === 'live' && 'bg-[#4bb392] shadow-[0_0_0_3px_rgba(75,179,146,0.16)]',
                          inputStatus === 'busy' && 'animate-pulse bg-gold',
                          (inputStatus === 'blocked' || inputStatus === 'unavailable') &&
                            'bg-orange-bright',
                        )}
                        aria-hidden="true"
                      />
                      {inputStatusLabel}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setMasteringOpen(true)}
                    title="Open the mastering controls"
                  >
                    <AudioLines size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span className="flex-1">Mastering</span>
                    <DropdownMenuShortcut className="font-mono text-[9px] tracking-[0.03em]">
                      {master.bypass ? 'Bypassed' : 'On'}
                    </DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => requestSave()}
                    disabled={saveDisabled}
                    title={
                      isRecording
                        ? 'Stop recording first'
                        : dirty || songId === null
                          ? 'Save song (Ctrl+S)'
                          : 'No unsaved changes'
                    }
                    className="text-[#ffd0bf] focus:bg-[#f26b45]/18 focus:text-[#ffe2d8] [&_svg]:text-orange-bright"
                  >
                    {saveStatus === 'saving' ? (
                      <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Save size={14} strokeWidth={2} aria-hidden="true" />
                    )}
                    <span className="flex-1">Save</span>
                    <DropdownMenuShortcut className="font-mono text-[9px] tracking-[0.03em] text-[#ffd0bf]/70">
                      Ctrl+S
                    </DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => {
                      void handleExportSong();
                    }}
                    disabled={!hasAudio || autoBusy || exporting || isRecording}
                    title={
                      !hasAudio
                        ? 'Record or import audio first'
                        : isRecording
                          ? 'Stop recording first'
                          : 'Export every track as a WAV file, with the project file, notes, and version history'
                    }
                  >
                    {exporting ? (
                      <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <FolderDown size={14} strokeWidth={1.9} aria-hidden="true" />
                    )}
                    <span className="flex-1">Export song</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => openExport()}
                    disabled={!hasAudio || autoBusy || exporting || isRecording}
                    title={
                      !hasAudio
                        ? 'Record or import audio first'
                        : isRecording
                          ? 'Stop recording first'
                          : 'Export your mastered mix'
                    }
                  >
                    <Download size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span className="flex-1">Export master</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => {
                      void handleGoLibrary();
                    }}
                  >
                    <X size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span className="flex-1">Close</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Input
                className="h-auto w-full min-w-0 rounded-lg border-transparent bg-transparent px-2 py-0.5 font-sans text-base font-semibold tracking-[-0.025em] text-foreground shadow-none transition-colors placeholder:text-muted-foreground hover:border-border focus-visible:border-input focus-visible:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/20 max-[760px]:min-h-10 max-[760px]:py-2 md:max-w-[230px] md:text-[15px]"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.blur();
                  }
                }}
                onBlur={() => {
                  if (!title.trim()) setTitle('Untitled session');
                }}
                onFocus={(event) => event.currentTarget.select()}
                maxLength={MAX_TITLE}
                spellCheck={false}
                aria-label="Session title"
              />
            </div>

            <div className="order-6 flex w-full min-w-0 basis-full items-center justify-center md:order-none md:col-start-2 md:row-start-1 md:w-auto md:basis-auto md:justify-self-center">
              <TransportBar
                engine={engine}
                isPlaying={isPlaying}
                isRecording={isRecording}
                transportBusy={transportBusy}
                disabled={autoBusy || exporting}
                hasAudio={hasAudio}
                loopRange={effectiveLoopRange}
                loopEnabled={loopEnabled}
                songKey={songKey}
                songKeyDisabled={isRecording || autoBusy || exporting}
                onSongKeyChange={handleSongKeyChange}
                tempo={tempo}
                tempoDisabled={isRecording || transportBusy || autoBusy || exporting}
                timeSignature={timeSignature}
                metronomeOn={metronomeOn}
                metronomeVolume={metronomeVolume}
                metronomeSound={metronomeSound}
                metronomePreviewing={metronomePreviewing}
                metronomeMenuOpen={metronomeMenuOpen}
                countInBars={countInBars}
                countingIn={countingIn}
                onPlayPause={() => {
                  void handlePlayPause();
                }}
                onResetPlayhead={() => {
                  void handleSeek(0);
                }}
                onStop={() => {
                  void handleStop();
                }}
                onLoopToggle={() => handleLoopEnabledChange(!loopEnabled)}
                onRecordToggle={() => {
                  void handleRecordToggle();
                }}
                onTempoChange={handleTempoChange}
                onTimeSignatureChange={handleTimeSignatureChange}
                onMetronomeToggle={() => setMetronomeOn((on) => !on)}
                onMetronomeMenuChange={(open) => {
                  setMetronomeMenuOpen(open);
                  if (!open) setMetronomePreviewing(false);
                }}
                onMetronomeVolumeChange={setMetronomeVolume}
                onMetronomeSoundChange={setMetronomeSound}
                onMetronomePreviewToggle={() => setMetronomePreviewing((on) => !on)}
                onCountInChange={setCountInBars}
              />
            </div>

            <div className="order-3 ml-auto flex shrink-0 items-center gap-1.5 md:order-none md:col-start-3 md:row-start-1 md:ml-0 md:justify-self-end">
              <div
                role="status"
                aria-live="polite"
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap text-muted-foreground',
                  saveTone === 'error' && 'text-destructive',
                )}
              >
                {saveTone === 'saved' ? (
                  <CloudCheck size={15} strokeWidth={1.9} className="text-green" aria-hidden="true" />
                ) : saveTone === 'error' ? (
                  <TriangleAlert size={14} strokeWidth={1.9} aria-hidden="true" />
                ) : saveTone === 'unsaved' ? (
                  <span className="size-1.5 rounded-full bg-orange" aria-hidden="true" />
                ) : (
                  <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                )}
                <span>{saveText}</span>
              </div>

              {offlineReady ? (
                <Badge
                  variant="outline"
                  className="gap-1.5 rounded-full border-green/25 bg-green/12 px-2.5 py-1.5 font-mono text-[9px] font-medium tracking-[0.07em] text-green uppercase max-[760px]:hidden"
                  title="The app is cached and ready to use offline."
                >
                  <WifiOff size={13} strokeWidth={1.9} aria-hidden="true" />
                  Offline ready
                </Badge>
              ) : null}
            </div>
          </header>

          <main className="relative z-[1] flex min-h-0 w-full flex-1 flex-col overflow-hidden pr-[env(safe-area-inset-right)] pb-1.5 pl-[env(safe-area-inset-left)]">
            <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
              <DialogContent
                showCloseButton={false}
                className="max-h-[calc(100svh-44px)] w-[min(880px,100%)] max-w-[calc(100%-2rem)] gap-3 overflow-y-auto rounded-[10px] border-border bg-surface p-4 text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[880px]"
              >
                <DialogHeader
                  data-modal-drag-handle
                  className="flex-row items-start justify-between gap-3 pr-9 text-left"
                >
                  <div>
                    <span className="inline-flex items-center gap-2 font-mono text-[9.5px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase">
                      <span
                        className="size-1.5 rounded-full bg-orange-bright shadow-[0_0_0_3px_rgba(242,92,51,0.18)]"
                        aria-hidden="true"
                      />
                      Audio routing
                    </span>
                    <DialogTitle
                      id="setup-title"
                      className="mt-1 font-sans text-lg font-bold tracking-[-0.02em] text-foreground"
                    >
                      Audio setup
                    </DialogTitle>
                  </div>
                </DialogHeader>
                <DialogDescription className="sr-only">
                  Choose the input and output devices for recording and playback.
                </DialogDescription>

                <section
                  id="audio-setup"
                  aria-label="Audio routing"
                  className="mt-2 grid grid-cols-1 items-stretch gap-2.5 sm:grid-cols-2 sm:gap-4"
                >
                  <Card className="relative min-w-0 gap-2 rounded-lg border-border bg-surface px-3 py-2.5 text-foreground shadow-none sm:gap-2">
                    <div className="flex min-h-5 items-center justify-between gap-2.5">
                      <span className="inline-flex items-center gap-2 font-mono text-[9.5px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase">
                        <span className="inline-grid h-[17px] w-[21px] place-items-center rounded-[5px] bg-muted text-[8.5px] tracking-[0.02em] text-foreground">
                          01
                        </span>{' '}
                        Input
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 font-mono text-[9px] font-medium tracking-[0.08em] whitespace-nowrap uppercase',
                          TONE_TEXT[inputStatusTone],
                        )}
                      >
                        <span
                          className={cn('size-1.5 rounded-full', TONE_DOT[inputStatusTone])}
                          aria-hidden="true"
                        />
                        {inputStatusLabel}
                      </span>
                    </div>
                    <CardContent className="flex min-w-0 flex-col gap-2 px-0">
                      <DeviceSelect
                        kind="audioinput"
                        devices={inputOptions}
                        value={selectedInputId}
                        onChange={(deviceId) => {
                          void handleInputChange(deviceId);
                        }}
                        disabled={isRecording || inputBusy}
                        placeholder={inputBusy ? 'Connecting microphone…' : 'Choose a microphone'}
                        detail={inputDetail}
                        ariaLabel="Input device"
                      />
                      <div className="mt-2 flex w-full max-w-none flex-col gap-1.5">
                        <div className="flex min-w-0 items-center justify-between gap-1.5">
                          <span className="text-[11.5px] text-muted-foreground">
                            Input gain{' '}
                            <b className="font-semibold text-foreground">
                              {formatSigned(
                                inputAutoGain ? inputGainEffectiveDb : inputGainDb,
                                1,
                                ' dB',
                              )}
                            </b>
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Label
                              htmlFor="input-auto-gain"
                              className="font-mono text-[8.5px] font-medium tracking-[0.09em] text-muted-foreground uppercase"
                            >
                              Auto
                            </Label>
                            <Switch
                              id="input-auto-gain"
                              checked={inputAutoGain}
                              onCheckedChange={setInputAutoGain}
                              aria-label={`Auto gain ${inputAutoGain ? 'on' : 'off'}`}
                              title={
                                inputAutoGain
                                  ? 'Auto gain is on. It sets the input gain for you, and the slider is ignored. Click to turn it off.'
                                  : 'Auto gain is off. Click to let the app set the input gain for you.'
                              }
                            />
                          </div>
                        </div>
                        <Slider
                          min={0}
                          max={INPUT_GAIN_SLIDER_MAX}
                          step={1}
                          value={[Math.round(inputGainToSlider(inputGainDb))]}
                          disabled={inputAutoGain}
                          onValueChange={([position]) =>
                            setInputGainDb(sliderToInputGain(position))
                          }
                          aria-label="Input gain"
                          aria-valuetext={formatSigned(inputGainDb, 1, ' dB')}
                          title={
                            inputAutoGain
                              ? 'Auto gain is on. Turn it off to set the input gain.'
                              : 'Input gain setting'
                          }
                          className="py-1"
                        />
                      </div>
                    </CardContent>
                    <div className="mt-auto flex min-h-[27px] items-center justify-between gap-3">
                      <Meter
                        getLevel={getInputLevel}
                        getClip={isInputClipping}
                        ariaLabel="Input level"
                        clipLabel="Clip"
                        clipHint={
                          inputAutoGain
                            ? 'The input hit its ceiling. Auto gain is lowering it. Turn auto gain off to set a lower input gain.'
                            : 'The input hit its ceiling. Lower the input gain.'
                        }
                      />
                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={cn(
                            'h-7 justify-center gap-1.5 rounded-md border-border bg-surface-strong px-2.5 text-[11px] font-semibold whitespace-nowrap text-muted-foreground hover:border-border-strong hover:bg-accent hover:text-foreground disabled:opacity-45',
                            monitorOn &&
                              'border-orange/50 bg-orange/16 text-[#ffc7b3] hover:bg-orange/16 hover:text-[#ffc7b3]',
                          )}
                          onClick={() => {
                            void handleMonitorToggle();
                          }}
                          disabled={!inputOpen}
                          aria-pressed={monitorOn}
                          aria-label={`Monitor ${monitorOn ? 'on' : 'off'}`}
                          title={
                            !inputOpen
                              ? 'Enable input first, then turn on monitoring'
                              : monitorOn
                                ? 'Monitoring is on. Click to turn it off.'
                                : 'Hear your input through the selected output, with the armed track\'s effects'
                          }
                        >
                          <Headphones size={14} strokeWidth={1.9} aria-hidden="true" />
                          <span>{monitorOn ? 'Monitoring' : 'Monitor'}</span>
                        </Button>
                        {!inputOpen ? (
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 gap-1.5 rounded-md border border-transparent bg-gradient-to-b from-[#ff7a4d] to-[#ef5a32] px-2.5 text-[11px] font-semibold text-[#1d0e08] shadow-none hover:from-[#ff8b60] hover:to-[#f26b45] disabled:opacity-40"
                            onClick={() => {
                              void openInput(selectedInputId);
                            }}
                            disabled={inputBusy || permission === 'unavailable'}
                          >
                            {inputBusy ? (
                              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Mic size={14} strokeWidth={1.9} aria-hidden="true" />
                            )}
                            <span>
                              {inputBusy
                                ? 'Connecting…'
                                : permission === 'denied'
                                  ? 'Try again'
                                  : 'Enable input'}
                            </span>
                          </Button>
                        ) : (
                          <span className="shrink-0 text-[10.5px] text-muted-foreground">
                            Ready to record
                          </span>
                        )}
                      </div>
                    </div>
                  </Card>

                  <Card className="relative min-w-0 gap-2 rounded-lg border-border bg-surface px-3 py-2.5 text-foreground shadow-none sm:gap-2">
                    <div className="flex min-h-5 items-center justify-between gap-2.5">
                      <span className="inline-flex items-center gap-2 font-mono text-[9.5px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase">
                        <span className="inline-grid h-[17px] w-[21px] place-items-center rounded-[5px] bg-muted text-[8.5px] tracking-[0.02em] text-foreground">
                          02
                        </span>{' '}
                        Output
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 font-mono text-[9px] font-medium tracking-[0.08em] whitespace-nowrap uppercase',
                            TONE_TEXT[outputSinkSupported ? 'good' : 'idle'],
                          )}
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              TONE_DOT[outputSinkSupported ? 'good' : 'idle'],
                            )}
                            aria-hidden="true"
                          />
                          {outputSinkSupported ? 'Routable' : 'System routed'}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-[25px] rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground active:rotate-90"
                          onClick={() => {
                            void refreshDevices(true);
                          }}
                          aria-label="Refresh audio devices"
                          title="Refresh audio devices"
                        >
                          <RefreshCw size={14} strokeWidth={1.9} aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                    <CardContent className="flex min-w-0 flex-col gap-2 px-0">
                      <DeviceSelect
                        kind="audiooutput"
                        devices={outputOptions}
                        value={selectedOutputId}
                        onChange={(deviceId) => {
                          void handleOutputChange(deviceId);
                        }}
                        disabled={!outputSinkSupported || exporting}
                        placeholder="System default output"
                        detail={outputDetail}
                        ariaLabel="Output device"
                      />
                    </CardContent>
                    <div className="mt-auto flex min-h-[27px] items-center justify-between gap-3">
                      <Meter getLevel={getOutputLevel} ariaLabel="Master output level" />
                      <span className="hidden shrink-0 truncate text-[10.5px] text-muted-foreground sm:block">
                        {outputSinkSupported
                          ? 'Speakers · headphones · Bluetooth'
                          : 'Pick output in your system settings'}
                      </span>
                    </div>
                  </Card>
                </section>
              </DialogContent>
            </Dialog>

            <div className="mt-2 flex min-h-0 flex-1 flex-col gap-3 md:gap-3">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
                <Arrangement
                  engine={engine}
                  tracks={tracks}
                  visibleDuration={visibleDuration}
                  armedTrackId={armedTrackId}
                  selectedClip={selectedClip}
                  isRecording={isRecording}
                  transportBusy={transportBusy}
                  position={position}
                  recordStartOffset={recordStartOffset}
                  recordingElapsed={recordingElapsed}
                  importing={importing}
                  disabled={autoBusy || exporting}
                  loopRange={effectiveLoopRange}
                  loopEnabled={loopEnabled}
                  hasClipboard={clipClipboard !== null}
                  tempo={tempo}
                  timeSignature={timeSignature}
                  timelineMode={timelineMode}
                  onTimelineModeChange={setTimelineMode}
                  onLoopRangeChange={handleLoopRangeChange}
                  onAddTrack={handleAddTrack}
                  onAddDrumTrack={handleAddDrumTrack}
                  onOpenDrumEditor={handleOpenDrumEditor}
                  onImportClick={handleImportClick}
                  onSeek={(seconds) => {
                    void handleSeek(seconds);
                  }}
                  onSelectClip={setSelectedClip}
                  onSelectTrack={handleArmTrack}
                  onUpdateTrack={updateTrack}
                  onDeleteTrack={handleDeleteTrack}
                  onDuplicateTrack={handleDuplicateTrack}
                  onReorderTrack={handleReorderTrack}
                  onExportTrack={(trackId) => {
                    void handleExportTrack(trackId);
                  }}
                  onOpenEffects={(trackId) => setEffectsTrackId(trackId)}
                  onOpenAutomation={(trackId) => setAutomationTrackId(trackId)}
                  onMoveClip={handleMoveClip}
                  onTrimClip={handleTrimClip}
                  onUpdateClip={handleUpdateClip}
                  onMoveClipToTrack={handleMoveClipToTrack}
                  onDeleteClip={handleDeleteClip}
                  onDuplicateClip={handleDuplicateClip}
                  onSplitClip={handleSplitClip}
                  onCopyClip={handleCopyClip}
                  onPasteClip={handlePasteClip}
                />
              </div>

              <Dialog open={masteringOpen} onOpenChange={setMasteringOpen}>
                <DialogContent
                  showCloseButton={false}
                  className="max-h-[calc(100svh-44px)] w-[min(380px,100%)] max-w-[calc(100%-2rem)] gap-0 overflow-y-auto rounded-[10px] border-border bg-surface p-0 text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[380px]"
                >
                  <aside
                    aria-label="Mastering chain"
                    className="relative flex flex-col gap-2.5 overflow-hidden rounded-[10px] bg-surface p-3 text-foreground"
                  >
                    <div data-modal-drag-handle className="flex items-start justify-between gap-3">
                      <div>
                        <span className="inline-flex items-center gap-2 font-mono text-[9.5px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase">
                          <span
                            className="size-1.5 rounded-full bg-orange-bright shadow-[0_0_0_3px_rgba(242,92,51,0.18)]"
                            aria-hidden="true"
                          />
                          Master bus
                        </span>
                        <DialogTitle
                          id="mastering-title"
                          className="mt-1 font-sans text-lg font-bold tracking-[-0.02em] text-foreground"
                        >
                          Master
                        </DialogTitle>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className={cn(
                            'h-7 gap-1.5 rounded-md border-border bg-surface-strong px-2.5 font-mono text-[8.5px] font-medium tracking-[0.1em] whitespace-nowrap text-muted-foreground uppercase hover:bg-accent hover:text-foreground',
                            master.bypass &&
                              'border-orange/35 bg-orange/10 text-[#ffb193] hover:bg-orange/15 hover:text-[#ffb193]',
                          )}
                          onClick={toggleBypass}
                          aria-pressed={!master.bypass}
                          title="Toggle the whole master chain"
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              master.bypass
                                ? 'bg-[#ff8458] shadow-[0_0_0_3px_rgba(242,92,51,0.16)]'
                                : 'bg-green shadow-[0_0_0_3px_rgba(102,183,149,0.15)]',
                            )}
                            aria-hidden="true"
                          />
                          {master.bypass ? 'Bypassed' : 'On'}
                        </Button>
                        <DialogClose asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-7 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                            aria-label="Close mastering"
                          >
                            <X size={16} aria-hidden="true" />
                          </Button>
                        </DialogClose>
                      </div>
                    </div>
                    <DialogDescription className="sr-only">
                      Adjust the master EQ, warmth, glue, and output gain, then match the loudness
                      target.
                    </DialogDescription>

                    <div className="flex items-center justify-between gap-2.5 rounded-md border border-border bg-surface-strong px-2.5 py-1.5">
                      <div className="min-w-0">
                        <span className={PANEL_LABEL_CLASS}>Master effects</span>
                        <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                          {masterInserts.length === 0
                            ? 'No effects on the master bus'
                            : masterInserts
                                .map(
                                  (item) =>
                                    getEffectDefinition(item.pluginId, item.processor)?.name ?? 'Effect',
                                )
                                .join(' → ')}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-auto shrink-0 rounded-md border-border bg-surface-strong px-2 py-1.5 text-[10px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                        onClick={() => setMasterEffectsOpen(true)}
                        disabled={autoBusy || exporting}
                      >
                        <SlidersHorizontal size={12} strokeWidth={1.9} aria-hidden="true" />
                        Effects{masterInserts.length > 0 ? ` (${masterInserts.length})` : ''}
                      </Button>
                    </div>

                    <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface-strong px-2.5 py-1.5">
                      <span className={PANEL_LABEL_CLASS}>Output</span>
                      <Meter getLevel={getOutputLevel} ariaLabel="Master output level" />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex min-h-[13px] items-baseline justify-between gap-2.5">
                        <span className={PANEL_LABEL_CLASS}>Preset</span>
                        <span className="truncate text-right text-[10px] text-muted-foreground">
                          {master.preset === 'custom'
                            ? 'Custom settings'
                            : getPreset(master.preset).description}
                        </span>
                      </div>
                      <ToggleGroup
                        type="single"
                        value={master.preset}
                        onValueChange={(value) => {
                          if (value) applyPreset(value as PresetId);
                        }}
                        aria-label="Mastering presets"
                        className="w-full flex-wrap justify-start gap-1.5 rounded-none"
                      >
                        {PRESETS.map((preset) => (
                          <ToggleGroupItem
                            key={preset.id}
                            value={preset.id}
                            title={preset.description}
                            className="h-auto min-w-0 rounded-md border border-border bg-transparent px-2.5 py-1 text-[10.5px] font-medium whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground data-[state=on]:border-[#f0ede7] data-[state=on]:bg-[#f0ede7] data-[state=on]:font-semibold data-[state=on]:text-[#17181b]"
                          >
                            {preset.label}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    </div>

                    <div className="flex flex-col gap-2 border-y border-border py-2">
                      <div className="flex items-center justify-between gap-2.5">
                        <span className={PANEL_LABEL_CLASS}>Tone</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-auto gap-1 rounded-md border-border bg-surface-strong px-2 py-1 text-[10px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                          onClick={() => setMasterEqOpen((open) => !open)}
                          aria-expanded={masterEqOpen}
                          aria-controls="master-eq-controls"
                          title="Show or hide all master EQ controls"
                        >
                          <SlidersHorizontal size={11} strokeWidth={1.9} aria-hidden="true" />
                          {masterEqOpen ? 'Simple tone' : 'Full EQ'}
                        </Button>
                      </div>
                      {masterEqOpen ? (
                        <div
                          id="master-eq-controls"
                          className="grid grid-cols-3 justify-items-center gap-x-1 gap-y-2.5"
                        >
                          {MASTER_FULL_EQ_KNOBS.map((knob) => (
                            <Knob
                              key={knob.key}
                              label={knob.label}
                              hint={knob.hint}
                              value={master[knob.key]}
                              min={knob.min}
                              max={knob.max}
                              step={knob.step}
                              defaultValue={knob.defaultValue}
                              formatValue={knob.format}
                              onChange={(value) =>
                                updateMaster({ [knob.key]: value } as Partial<MasterSettings>)
                              }
                              ariaLabel={`Master ${knob.label}`}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 justify-items-center gap-x-1 gap-y-2.5">
                          <Knob
                            label="Low"
                            hint={formatHz(master.lowFreq)}
                            value={master.low}
                            min={-6}
                            max={6}
                            step={0.5}
                            defaultValue={0}
                            formatValue={formatDb}
                            onChange={(value) => updateMaster({ low: value })}
                            ariaLabel="Low shelf gain"
                          />
                          <Knob
                            label="Mid"
                            hint={formatHz(master.midFreq)}
                            value={master.mid}
                            min={-6}
                            max={6}
                            step={0.5}
                            defaultValue={0}
                            formatValue={formatDb}
                            onChange={(value) => updateMaster({ mid: value })}
                            ariaLabel="Mid-range gain"
                          />
                          <Knob
                            label="High"
                            hint={formatHz(master.highFreq)}
                            value={master.high}
                            min={-6}
                            max={6}
                            step={0.5}
                            defaultValue={0}
                            formatValue={formatDb}
                            onChange={(value) => updateMaster({ high: value })}
                            ariaLabel="High shelf gain"
                          />
                        </div>
                      )}
                      <div className="grid grid-cols-3 justify-items-center gap-x-1 gap-y-2.5">
                        <Knob
                          label="Warmth"
                          hint="Saturation"
                          value={master.warmth}
                          min={0}
                          max={100}
                          step={1}
                          defaultValue={0}
                          formatValue={(value) => `${Math.round(value)}%`}
                          onChange={(value) => updateMaster({ warmth: value })}
                          ariaLabel="Warmth saturation"
                        />
                        <Knob
                          label="Glue"
                          hint="Compressor"
                          value={master.glue}
                          min={0}
                          max={100}
                          step={1}
                          defaultValue={0}
                          formatValue={(value) => `${Math.round(value)}%`}
                          onChange={(value) => updateMaster({ glue: value })}
                          ariaLabel="Glue compression"
                        />
                        <Knob
                          label="Output"
                          hint="Gain"
                          value={master.level}
                          min={-12}
                          max={12}
                          step={0.5}
                          defaultValue={0}
                          formatValue={formatDb}
                          onChange={(value) => updateMaster({ level: value })}
                          ariaLabel="Master output gain"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-2.5 rounded-md border border-border bg-surface-strong p-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-col gap-1">
                          <span className={PANEL_LABEL_CLASS}>Integrated loudness</span>
                          <div className="flex items-baseline gap-1.5">
                            <strong
                              className={cn(
                                'font-mono text-3xl leading-none font-medium tracking-[-0.02em] text-foreground tabular-nums transition-opacity',
                                metrics.analyzing && 'opacity-50',
                              )}
                            >
                              {!hasAudio || metrics.lufs === null
                                ? '—'
                                : formatLufs(metrics.lufs)}
                            </strong>
                            <span className="font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase">
                              LUFS
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col gap-1 text-right">
                          <div className="flex items-baseline justify-end gap-2">
                            <span className={STAT_LABEL_CLASS}>Peak</span>
                            <span className={STAT_VALUE_CLASS}>
                              {metrics.peak === null ? '—' : `${formatPeak(metrics.peak)} dB`}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-end gap-2">
                            <span className={STAT_LABEL_CLASS}>Before master</span>
                            <span className={STAT_VALUE_CLASS}>
                              {metrics.before === null
                                ? '—'
                                : `${formatLufs(metrics.before)} LUFS`}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5" aria-hidden="true">
                        <div className="relative h-1.5 rounded-full bg-muted">
                          <div
                            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#548f7a] via-[#d7a445] to-[#f25c33] transition-[width] duration-500 ease-out"
                            style={{ width: `${lufsPercent(metrics.lufs)}%` }}
                          />
                          <div
                            className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_0_3px_rgba(251,242,230,0.14)] transition-[left] duration-300"
                            style={{ left: `${lufsPercent(target)}%` }}
                          >
                            <span className="absolute -top-0.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-foreground" />
                          </div>
                        </div>
                        <div className="flex items-center justify-between font-mono text-[8px] tracking-[0.04em] text-muted-foreground">
                          <span>−30</span>
                          <span className={cn(masterOnTarget && 'text-[#8fd0b2]')}>
                            {targetStatus}
                          </span>
                          <span>−5</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex min-h-[13px] items-baseline justify-between gap-2.5">
                        <span className={PANEL_LABEL_CLASS}>Loudness target</span>
                        <span className="text-[10px] text-muted-foreground">
                          {TARGETS.find((item) => item.value === target)?.hint}
                        </span>
                      </div>
                      <ToggleGroup
                        type="single"
                        value={String(target)}
                        onValueChange={(value) => {
                          if (value) handleTargetChange(Number(value) as TargetLufs);
                        }}
                        aria-label="Loudness target"
                        className="grid w-full grid-cols-3 gap-1.5 rounded-none"
                      >
                        {TARGETS.map((item) => (
                          <ToggleGroupItem
                            key={item.value}
                            value={String(item.value)}
                            title={`${item.hint} — ${item.value} LUFS`}
                            className="group flex h-auto min-w-0 items-baseline justify-center gap-1.5 rounded-md border border-border bg-transparent px-1.5 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground data-[state=on]:border-orange/55 data-[state=on]:bg-orange/18 data-[state=on]:text-[#ffd9c8]"
                          >
                            <strong className="font-mono text-[11.5px] font-medium tracking-[-0.01em] group-data-[state=on]:text-[#ff9c76]">
                              −{Math.abs(item.value)}
                            </strong>
                            <span className="font-mono text-[8px] tracking-[0.08em] uppercase">
                              {item.label}
                            </span>
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>

                      <div className="mt-0.5 grid grid-cols-[auto_1fr_54px] items-center gap-2.5">
                        <span className="font-mono text-[8px] font-medium tracking-[0.13em] whitespace-nowrap text-muted-foreground uppercase">
                          Ceiling
                        </span>
                        <Slider
                          min={-3}
                          max={-0.1}
                          step={0.1}
                          value={[master.ceiling]}
                          onValueChange={([value]) => updateMaster({ ceiling: value })}
                          aria-label="Peak ceiling"
                          className="py-1"
                        />
                        <span className="text-right font-mono text-[10px] font-medium text-foreground tabular-nums whitespace-nowrap">
                          {formatSigned(master.ceiling, 1, ' dB')}
                        </span>
                      </div>
                    </div>

                    <Button
                      type="button"
                      className="mt-0.5 h-10 w-full rounded-md border border-white/24 bg-gradient-to-b from-[#ff7a4d] to-[#f0582f] px-3 text-[13px] font-bold tracking-[-0.005em] text-[#1e0e08] shadow-[0_12px_24px_-12px_rgba(242,92,51,0.75),inset_0_1px_0_rgba(255,255,255,0.32)] hover:brightness-105 disabled:opacity-40"
                      onClick={() => {
                        void handleAutoMaster();
                      }}
                      disabled={autoBusy || !hasAudio || exporting || isRecording}
                      title={
                        !hasAudio
                          ? 'Record or import audio first'
                          : isRecording
                            ? 'Stop recording first'
                            : 'Match the loudness target and keep peaks under the ceiling'
                      }
                    >
                      {autoBusy ? (
                        <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles size={18} strokeWidth={1.9} aria-hidden="true" />
                      )}
                      <span>{autoBusy ? 'Polishing your master…' : 'Auto master'}</span>
                      <span className="ml-0.5 rounded-full bg-[#1e0e08]/12 px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-[0.02em] whitespace-nowrap">
                        to −{Math.abs(target)} LUFS
                      </span>
                    </Button>
                  </aside>
                </DialogContent>
              </Dialog>
            </div>

            <input
              ref={importInputRef}
              type="file"
              className="sr-only"
              tabIndex={-1}
              accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac"
              aria-hidden="true"
              onChange={(event) => {
                void handleImportFile(event);
              }}
            />
          </main>
        </>
      )}

      {drumEditor && (drumEditor.trackId === null || drumEditorTrack) ? (
        <DrumEditor
          key={`${drumEditor.trackId ?? 'pending'}:${drumEditor.clipId ?? 'new'}`}
          engine={engine}
          trackName={
            drumEditorTrack
              ? drumEditorTrack.name.trim() || 'Drum track'
              : nextDrumTrackName(tracks)
          }
          initialPattern={
            drumEditorClip?.drum
              ? { ...drumEditorClip.drum, bpm: tempo }
              : defaultDrumPattern(tempo, undefined, 1, timeSignature)
          }
          mode={drumEditorClip ? 'edit' : 'create'}
          onClose={closeDrumEditor}
          onApply={handleApplyDrum}
        />
      ) : null}

      {effectsTrack ? (
        <TrackEffectsDialog
          track={effectsTrack}
          disabled={autoBusy || exporting}
          onClose={() => setEffectsTrackId(null)}
          onUpdateInserts={(trackId, inserts) => updateTrack(trackId, { inserts })}
          engine={engine}
          onBounce={(trackId) => {
            void handleBounceTrack(trackId);
          }}
          bouncing={bouncingTrackId === effectsTrack.id}
        />
      ) : null}

      <MasterEffectsDialog
        open={masterEffectsOpen}
        inserts={masterInserts}
        engine={engine}
        disabled={autoBusy || exporting}
        onClose={() => setMasterEffectsOpen(false)}
        onUpdateInserts={(inserts) => setMasterInserts(inserts)}
      />

      {automationTrack ? (
        <AutomationDialog
          track={automationTrack}
          duration={duration}
          engine={engine}
          disabled={autoBusy || exporting}
          onClose={() => setAutomationTrackId(null)}
          onUpdateAutomation={(trackId, automation) => updateTrack(trackId, { automation })}
        />
      ) : null}

      {notesOpen ? (
        <NotesPanel
          songTitle={title.trim() || 'Untitled session'}
          value={notes}
          maxLength={MAX_NOTES}
          onChange={setNotes}
          onClose={() => setNotesOpen(false)}
        />
      ) : null}

      {exportOpen ? (
        <ExportModal
          title={title.trim() || 'Untitled session'}
          filename={filename}
          clipCount={clipCount}
          duration={duration}
          target={target}
          metrics={metrics}
          bypassed={master.bypass}
          exporting={exporting}
          onClose={closeExport}
          onExport={(options) => {
            void handleExport(options);
          }}
        />
      ) : null}

      {historyOpen ? (
        <VersionHistory
          songId={songId}
          currentRevision={baseline.revision}
          hasUnsavedChanges={dirty}
          refreshKey={historyRefresh}
          onClose={closeHistory}
          onRestore={(version) => {
            void handleRestoreVersion(version);
          }}
        />
      ) : null}

      {saveCommentOpen ? (
        <SaveCommentDialog
          songTitle={title.trim() || 'Untitled session'}
          nextRevision={baseline.revision + 1}
          comment={saveComment}
          maxLength={MAX_COMMENT}
          onCommentChange={setSaveComment}
          onSubmit={submitSaveComment}
          onCancel={cancelSaveComment}
        />
      ) : null}

      <Dialog
        open={leavePrompt}
        onOpenChange={(open) => {
          if (!open) answerLeavePrompt('cancel');
        }}
      >
        <DialogContent
          showCloseButton={false}
          role="alertdialog"
          className="max-h-[calc(100svh-44px)] w-[min(600px,100%)] max-w-[calc(100%-2rem)] gap-0 overflow-y-auto rounded-[10px] border-border bg-surface p-5 text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[600px]"
        >
          <DialogHeader data-modal-drag-handle className="flex-row items-center gap-3.5 pr-2 text-left">
            <div
              className="flex size-[54px] shrink-0 items-center justify-center rounded-lg border border-border bg-surface-strong text-foreground"
              aria-hidden="true"
            >
              <TriangleAlert size={24} strokeWidth={1.8} />
            </div>
            <div>
              <span className="font-mono text-[9.5px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase">
                Unsaved changes
              </span>
              <DialogTitle
                id="leave-title"
                className="mt-1 font-sans text-2xl font-bold tracking-[-0.025em] text-foreground"
              >
                Save before you leave?
              </DialogTitle>
            </div>
          </DialogHeader>
          <DialogDescription
            id="leave-copy"
            className="mt-3.5 max-w-[500px] text-[13px] leading-relaxed text-muted-foreground"
          >
            <strong className="font-semibold text-foreground">
              {title.trim() || 'Untitled session'}
            </strong>{' '}
            has changes that are not saved. If you discard them, they are lost.
          </DialogDescription>
          <DialogFooter className="mt-4 flex-col-reverse flex-wrap items-stretch justify-between gap-3 sm:flex-row sm:items-center">
            <span className="text-xs text-muted-foreground">
              Changes stay only after you press Save.
            </span>
            <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
              <Button
                type="button"
                variant="ghost"
                className="h-9 rounded-md px-3.5 text-[13px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => answerLeavePrompt('cancel')}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-9 rounded-md px-3.5 text-[13px] font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => answerLeavePrompt('discard')}
              >
                Discard
              </Button>
              <Button
                type="button"
                className="h-9 flex-1 rounded-md border border-transparent bg-gradient-to-b from-[#ff7447] to-[#ef5229] px-4 text-[13px] font-bold text-[#200e07] shadow-[0_12px_22px_-12px_rgba(242,92,51,0.8),inset_0_1px_0_rgba(255,255,255,0.35)] hover:brightness-105 sm:flex-none"
                onClick={() => answerLeavePrompt('save')}
              >
                <Save size={16} aria-hidden="true" />
                <span>Save</span>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {playlistDialog ? (
        <PlaylistDialog
          playlist={playlistDialog}
          songs={library}
          onSave={(playlist) => {
            void handleSavePlaylist(playlist);
          }}
          onCancel={() => setPlaylistDialog(null)}
        />
      ) : null}

      {view !== 'studio' && player.queue.length > 0 ? <PlayerBar player={player} /> : null}

      {toast ? (
        <Alert
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-4 left-4 z-50 flex max-w-none grid-cols-none items-start gap-2 rounded-xl border-white/10 bg-[#1f1d19] px-3 py-2.5 text-[12.5px] leading-[1.45] text-[#f8efe3] shadow-[0_20px_40px_-20px_rgba(0,0,0,0.75)] sm:left-auto sm:max-w-[min(370px,calc(100vw-32px))]"
        >
          <span
            className={cn(
              'grid size-[22px] shrink-0 place-items-center rounded-full bg-[#f7efe4]/10 text-[#f8efe3]',
              toast.tone === 'success' && 'bg-[#66b795]/20 text-[#9fe0c2]',
              toast.tone === 'error' && 'bg-orange/22 text-[#ffab8c]',
            )}
            aria-hidden="true"
          >
            {toast.tone === 'success' ? (
              <Check size={15} strokeWidth={2.2} />
            ) : toast.tone === 'error' ? (
              <TriangleAlert size={15} strokeWidth={2} />
            ) : (
              <Info size={15} strokeWidth={2} />
            )}
          </span>
          <span className="flex-1 pt-px">{toast.message}</span>
          {toast.action ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-auto shrink-0 self-center rounded-lg border-[#f7efe4]/22 bg-[#f7efe4]/8 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-[#ffd1bd] hover:bg-[#f7efe4]/15 hover:text-[#ffd1bd]"
              onClick={() => {
                const run = toast.action?.run;
                setToast(null);
                if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
                run?.();
              }}
            >
              {toast.action.label}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-[22px] shrink-0 rounded-full text-[#f7efe4]/55 hover:bg-[#f7efe4]/10 hover:text-white"
            onClick={() => setToast(null)}
            aria-label="Dismiss message"
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
          </Button>
        </Alert>
      ) : null}
    </div>
  );
}
