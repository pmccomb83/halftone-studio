import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioLines,
  Check,
  CloudCheck,
  Download,
  FolderDown,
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
  exportBufferChannels,
  renderMasteredMix,
  renderTrackStem,
  StudioEngine,
  syncPluginDefinitions,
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
import { Arrangement, type SelectedClip } from './components/Arrangement';
import { AboutPage } from './components/AboutPage';
import { ChangelogPage } from './components/ChangelogPage';
import { DeviceSelect } from './components/DeviceSelect';
import { DownloadPage } from './components/DownloadPage';
import { DrumEditor } from './components/DrumEditor';
import { ExportModal } from './components/ExportModal';
import { FxRack } from './components/FxRack';
import { Knob } from './components/Knob';
import { Library } from './components/Library';
import { NotesPanel } from './components/NotesPanel';
import { SaveCommentDialog } from './components/SaveCommentDialog';
import { TransportBar } from './components/TransportBar';
import { VersionHistory } from './components/VersionHistory';
import { Meter } from './components/Meter';
import { canShowInstallButton, isNativeDesktopApp } from './lib/device';
import {
  desktopBridge,
  type UpdateCheckResult,
  type UpdateProgress,
} from './lib/updates';
import { mapDevices } from './lib/devices';
import { parseRoute, pushRoute, replaceRoute } from './lib/router';
import {
  PRESETS,
  SONG_KEY_GROUPS,
  TARGETS,
  clamp,
  countClips,
  defaultMaster,
  formatClock,
  formatDuration,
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
  deletePlugin,
  deleteSong,
  loadLibrary,
  loadPlugins,
  loadSong,
  loadVersions,
  saveAudio,
  savePlugin,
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
  ExportOptions,
  LibrarySong,
  LoopRange,
  MasterMetrics,
  MasterSettings,
  PermissionState,
  PluginDefinition,
  PluginInstance,
  PluginParamDef,
  PresetId,
  RecordedTake,
  SongKey,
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

type SaveStatus = 'loading' | 'saving' | 'saved' | 'error';

type LeaveChoice = 'save' | 'discard' | 'cancel';

type FinishedTake = {
  trackId: string;
  clip: AudioClip;
  trackName: string;
  startedAt: number;
};

type LegacyTrackShape = {
  id?: unknown;
  name?: unknown;
  offset?: unknown;
  volume?: unknown;
  pan?: unknown;
  muted?: unknown;
  soloed?: unknown;
  color?: unknown;
  sampleRate?: unknown;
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
  };
}

/** Keep only well-formed insert records from saved data or imported files. */
function sanitizeInserts(raw: unknown): PluginInstance[] {
  if (!Array.isArray(raw)) return [];
  const list: PluginInstance[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (
      typeof record.id !== 'string' ||
      !record.id ||
      typeof record.pluginId !== 'string' ||
      !record.pluginId ||
      typeof record.processor !== 'string' ||
      !record.processor
    ) {
      continue;
    }
    const params: Record<string, number> = {};
    if (record.params && typeof record.params === 'object') {
      for (const [key, value] of Object.entries(record.params as Record<string, unknown>)) {
        if (typeof value === 'number' && Number.isFinite(value)) params[key] = value;
      }
    }
    list.push({
      id: record.id,
      pluginId: record.pluginId,
      processor: record.processor,
      bypassed: Boolean(record.bypassed),
      params,
    });
  }
  return list;
}

/** Create a fresh insert with the processor's default parameter values. */
function createInsertInstance(def: PluginDefinition, processor: string): PluginInstance {
  const params: Record<string, number> = {};
  for (const param of def.params[processor] ?? []) params[param.name] = param.defaultValue;
  return { id: makeId(), pluginId: def.id, processor, bypassed: false, params };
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

/**
 * Make every drum clip follow a song tempo. Each clip is rendered again at the
 * new tempo, and its start time scales so it stays on the same musical beat.
 */
function retimeDrumTracks(tracks: Track[], nextTempo: number): { tracks: Track[]; changed: boolean } {
  const target = sanitizeTempo(nextTempo);
  let changed = false;
  const next = tracks.map((track) => {
    let trackChanged = false;
    const clips = track.clips.map((clip) => {
      if (!clip.drum) return clip;
      const clipTempo = sanitizeTempo(clip.drum.bpm);
      if (clipTempo === target) return clip;
      const pattern: DrumPattern = { ...clip.drum, bpm: target };
      const rendered = renderDrumPattern(pattern, DRUM_SAMPLE_RATE);
      trackChanged = true;
      changed = true;
      return {
        ...clip,
        audioId: makeId(),
        start: roundTo(clip.start * (clipTempo / target), 3),
        offset: 0,
        duration: rendered.duration,
        sampleRate: DRUM_SAMPLE_RATE,
        drum: pattern,
        data: rendered.data,
        peaks: rendered.peaks,
      };
    });
    return trackChanged ? { ...track, clips } : track;
  });
  return { tracks: changed ? next : tracks, changed };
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
  metronomeOn: boolean;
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

/** Keep a version comment as trimmed text, capped at the size limit. */
function sanitizeComment(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_COMMENT) : '';
}

function pickArmedTrack(tracks: Track[], rawArmed: unknown): string | null {
  const armed = typeof rawArmed === 'string' ? rawArmed : null;
  if (armed && tracks.some((track) => track.id === armed)) return armed;
  return tracks[0]?.id ?? null;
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
    metronomeOn: state.metronomeOn,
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
    metronomeOn: false,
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
    armedTrackId: draft.armedTrackId,
    tempo: draft.tempo,
    metronomeOn: draft.metronomeOn,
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
  'metronomeOn',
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

/** Rebuild live tracks from a saved song or a single-session save from an older version. */
function restoreTracksFromSession(
  session: LoadedStoredSession,
  audioRecords: Map<string, StoredAudio>,
): Track[] {
  const restoredTracks: Track[] = [];
  if ((session.version === 2 || session.version === 3) && Array.isArray(session.tracks)) {
    const rawTracks = session.tracks as Array<Record<string, unknown>>;
    rawTracks.forEach((rawTrack, index) => {
      if (!rawTrack || typeof rawTrack !== 'object') return;
      const rawClips = Array.isArray(rawTrack.clips)
        ? (rawTrack.clips as Array<Record<string, unknown>>)
        : [];
      const clips: AudioClip[] = [];
      for (const rawClip of rawClips) {
        if (!rawClip || typeof rawClip.id !== 'string' || typeof rawClip.audioId !== 'string') {
          continue;
        }
        const audio = audioRecords.get(rawClip.audioId);
        if (!audio || !(audio.data instanceof Float32Array) || audio.data.length === 0) continue;
        const sampleRate =
          isFiniteNumber(audio.sampleRate) && audio.sampleRate > 0
            ? audio.sampleRate
            : isFiniteNumber(rawClip.sampleRate) && rawClip.sampleRate > 0
              ? rawClip.sampleRate
              : 48000;
        const sourceSeconds = audio.data.length / sampleRate;
        const offset = isFiniteNumber(rawClip.offset)
          ? clamp(rawClip.offset, 0, Math.max(0, sourceSeconds - 0.05))
          : 0;
        const maxDuration = Math.max(0.05, sourceSeconds - offset);
        const duration = isFiniteNumber(rawClip.duration)
          ? clamp(rawClip.duration, 0.05, maxDuration)
          : maxDuration;
        clips.push({
          id: rawClip.id,
          audioId: rawClip.audioId,
          name:
            typeof rawClip.name === 'string' && rawClip.name.trim()
              ? rawClip.name.trim().slice(0, 40)
              : `Clip ${clips.length + 1}`,
          start: isFiniteNumber(rawClip.start) ? Math.max(0, rawClip.start) : 0,
          offset,
          duration,
          gainDb: isFiniteNumber(rawClip.gainDb) ? clamp(rawClip.gainDb, -12, 12) : 0,
          sampleRate,
          drum: sanitizeDrumPattern(rawClip.drum),
          data: audio.data,
          peaks: computePeaks(audio.data),
        });
      }
      restoredTracks.push({
        id: typeof rawTrack.id === 'string' && rawTrack.id ? rawTrack.id : makeId(),
        name:
          typeof rawTrack.name === 'string' && rawTrack.name.trim()
            ? rawTrack.name.slice(0, 28)
            : `Track ${String(index + 1).padStart(2, '0')}`,
        kind: rawTrack.kind === 'drum' ? 'drum' : 'audio',
        color:
          typeof rawTrack.color === 'string' && rawTrack.color
            ? rawTrack.color
            : nextTrackColor(index),
        volume: isFiniteNumber(rawTrack.volume) ? clamp(rawTrack.volume, 0, 1.5) : 1,
        pan: isFiniteNumber(rawTrack.pan) ? clamp(rawTrack.pan, -1, 1) : 0,
        muted: Boolean(rawTrack.muted),
        soloed: Boolean(rawTrack.soloed),
        clips,
        inserts: sanitizeInserts(rawTrack.inserts),
      });
    });
  } else if (session.version === 1 && Array.isArray(session.tracks)) {
    const legacyTracks = session.tracks as LegacyTrackShape[];
    restoredTracks.push(
      ...legacyTracks.flatMap<Track>((meta, index) => {
        const metaId = typeof meta.id === 'string' ? meta.id : '';
        const audio = metaId ? audioRecords.get(metaId) : undefined;
        if (!audio || !(audio.data instanceof Float32Array) || audio.data.length === 0) return [];
        const sampleRate =
          isFiniteNumber(audio.sampleRate) && audio.sampleRate > 0
            ? audio.sampleRate
            : isFiniteNumber(meta.sampleRate) && meta.sampleRate > 0
              ? meta.sampleRate
              : 48000;
        const data = audio.data;
        const name =
          typeof meta.name === 'string' && meta.name.trim()
            ? meta.name.trim().slice(0, 28)
            : `Take ${String(index + 1).padStart(2, '0')}`;
        const clip: AudioClip = {
          id: `${metaId}-clip`,
          audioId: metaId,
          name,
          start: isFiniteNumber(meta.offset) ? Math.max(0, meta.offset) : 0,
          offset: 0,
          duration: data.length / sampleRate,
          gainDb: 0,
          sampleRate,
          data,
          peaks: computePeaks(data),
        };
        return [
          {
            id: makeId(),
            name,
            kind: 'audio',
            color:
              typeof meta.color === 'string' && meta.color ? meta.color : nextTrackColor(index),
            volume: isFiniteNumber(meta.volume) ? clamp(meta.volume, 0, 1.5) : 1,
            pan: isFiniteNumber(meta.pan) ? clamp(meta.pan, -1, 1) : 0,
            muted: Boolean(meta.muted),
            soloed: Boolean(meta.soloed),
            clips: [clip],
            inserts: [],
          },
        ];
      }),
    );
  }
  return restoredTracks;
}

type ImportedSong = {
  doc: StoredSong;
  versions: StoredVersion[];
  audio: Map<string, { data: Float32Array; sampleRate: number }>;
};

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
      metronomeOn: item.doc.metronomeOn === true,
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
  const doc: StoredSong = {
    version: 3,
    id: songId,
    title: validTitle(project.title),
    notes: projectNotes || notesFallback,
    key: sanitizeSongKey(project.key),
    tracks,
    armedTrackId,
    tempo: tempoFromImportedDoc(project.tempo, tracks),
    metronomeOn: project.metronomeOn === true,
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

export default function App() {
  const engineRef = useRef<StudioEngine | null>(null);
  if (!engineRef.current) engineRef.current = new StudioEngine();
  const engine = engineRef.current;

  const [hydrated, setHydrated] = useState(false);
  const [view, setView] = useState<'library' | 'studio' | 'download' | 'changelog' | 'about'>('library');
  const [songId, setSongId] = useState<string | null>(null);
  const [library, setLibrary] = useState<LibrarySong[]>([]);
  const [openingSongId, setOpeningSongId] = useState<string | null>(null);
  const [title, setTitle] = useState('Untitled session');
  const [notes, setNotes] = useState('');
  const [songKey, setSongKey] = useState<SongKey>('');
  const [tracks, setTracks] = useState<Track[]>([]);
  const [tempo, setTempo] = useState(DEFAULT_DRUM_BPM);
  const [master, setMaster] = useState<MasterSettings>(defaultMaster);
  const [masterInserts, setMasterInserts] = useState<PluginInstance[]>([]);
  const [plugins, setPlugins] = useState<PluginDefinition[]>([]);
  const [fxTarget, setFxTarget] = useState('master');
  const [importingPlugin, setImportingPlugin] = useState(false);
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
  const [loopWholeSong, setLoopWholeSong] = useState(false);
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
  const [studioMenuOpen, setStudioMenuOpen] = useState(false);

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
  const pluginInputRef = useRef<HTMLInputElement>(null);
  const studioMenuRef = useRef<HTMLDivElement>(null);
  const studioMenuButtonRef = useRef<HTMLButtonElement>(null);
  const masteringDialogRef = useRef<HTMLDivElement>(null);
  const setupDialogRef = useRef<HTMLDivElement>(null);
  const keyboardActionsRef = useRef<{
    togglePlay: () => void;
    deleteSelected: () => void;
    resetPlayhead: () => void;
  }>({
    togglePlay: () => undefined,
    deleteSelected: () => undefined,
    resetPlayhead: () => undefined,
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
  const viewRef = useRef(view);
  viewRef.current = view;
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
    metronomeOn,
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
    metronomeOn,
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
    setMetronomeOn(state.metronomeOn);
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
    setFxTarget((previous) =>
      previous === 'master' || state.tracks.some((track) => track.id === previous)
        ? previous
        : state.armedTrackId ?? 'master',
    );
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
      let restoredArmed = pickArmedTrack(restoredTracks, doc.armedTrackId);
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
      const nextMetronomeOn = doc.metronomeOn === true;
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
        metronomeOn: nextMetronomeOn,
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
      setMetronomeOn(nextMetronomeOn);
      setSongKey(nextKey);
      setMaster(nextMaster);
      setMasterInserts(nextInserts);
      setFxTarget(restoredTracks[0]?.id ?? 'master');
      setTarget(nextTarget);
      engine.setMasterSettings(nextMaster);
      setArmedTrackId(restoredArmed);
      armedTrackIdRef.current = restoredArmed;
      selectedClipRef.current = null;
      setSelectedClip(null);
      setDrumEditor(null);
      setLoopRange(null);
      setLoopEnabled(false);
      setLoopWholeSong(false);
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
      setMetronomeOn(blank.metronomeOn);
      setMaster(blank.master);
      setMasterInserts(blank.masterInserts);
      setFxTarget(blank.tracks[0]?.id ?? 'master');
      setTarget(blank.target);
      engine.setMasterSettings(blank.master);
      setArmedTrackId(blank.armedTrackId);
      armedTrackIdRef.current = blank.armedTrackId;
      selectedClipRef.current = null;
      setSelectedClip(null);
      setDrumEditor(null);
      setLoopRange(null);
      setLoopEnabled(false);
      setLoopWholeSong(false);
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
      const [snapshot, storedPlugins] = await Promise.all([
        loadLibrary(),
        loadPlugins(),
        drumSamplesLoad,
      ]);
      if (cancelled) return;
      setPlugins(storedPlugins);
      syncPluginDefinitions(storedPlugins);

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
          metronomeOn: legacyDoc.metronomeOn === true,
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
              ? clamp(legacyDoc.inputGainDb, -12, 12)
              : 0,
            inputAutoGain:
              typeof legacyDoc.inputAutoGain === 'boolean' ? legacyDoc.inputAutoGain : true,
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
        ? clamp(settings.inputGainDb, -12, 12)
        : 0;
      const savedAutoGain =
        typeof settings?.inputAutoGain === 'boolean' ? settings.inputAutoGain : true;
      setSelectedInputId(savedInputId);
      setSelectedOutputId(savedOutputId);
      setInputGainDb(savedGain);
      setInputGainEffectiveDb(savedGain);
      setInputAutoGain(savedAutoGain);
      initialInputIdRef.current = savedInputId;
      initialOutputIdRef.current = savedOutputId;
      engine.setInputAutoGain(savedAutoGain);
      engine.setInputGain(savedGain);
      setLibrary(songs);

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
    syncPluginDefinitions(plugins);
  }, [plugins]);

  useEffect(() => {
    void engine.setMasterInserts(masterInserts).catch((error) => {
      console.warn('Could not apply the master inserts.', error);
    });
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

  const duration = useMemo(() => mixDuration(tracks), [tracks]);
  const effectiveLoopRange = useMemo<LoopRange | null>(() => {
    if (loopWholeSong) {
      return duration > 0.05 ? { start: 0, end: duration } : null;
    }
    return loopRange;
  }, [loopWholeSong, loopRange, duration]);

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
          metronomeOn,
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
      metronomeOn,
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
      metronomeOn,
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
    metronomeOn,
    master,
    masterInserts,
    target,
  ]);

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
      }).catch((error) => console.warn('Could not save the settings.', error));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [hydrated, songId, selectedInputId, selectedOutputId, inputGainDb, inputAutoGain]);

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
      analyzeMix(tracks, master, 48000, masterInserts)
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
  }, [hydrated, tracks, master, masterInserts]);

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
  const armedTrack = useMemo(
    () => tracks.find((track) => track.id === armedTrackId) ?? null,
    [tracks, armedTrackId],
  );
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
    if (transportBusy || autoBusy || exporting) return;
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
      if (songIdRef.current === id) resetStudioDraft();
      notify('Song deleted.');
    } catch (error) {
      notify(errorText(error, 'Could not delete the song.'), 'error');
    } finally {
      busySwitchRef.current = false;
    }
  };

  // Import a song export ZIP into the library. Its audio, song and versions are saved together.
  const handleImportSong = async (file: File) => {
    if (busySwitchRef.current || savingRef.current) return;
    busySwitchRef.current = true;
    setOpeningSongId('import');
    try {
      const imported = await importSongFromZip(file);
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
      setLoopWholeSong(false);
      return;
    }
    const start = Math.max(0, roundTo(range.start, 3));
    const end = Math.max(start + 0.05, roundTo(range.end, 3));
    setLoopWholeSong(false);
    setLoopRange({ start, end });
    setLoopEnabled(true);
    if (!engine.isPlaying()) {
      engine.setPosition(start);
      setPosition(start);
    }
  };

  const handleLoopWholeSong = () => {
    if (duration <= 0.05) return;
    if (loopWholeSong && loopEnabled) {
      setLoopEnabled(false);
      return;
    }
    setLoopWholeSong(true);
    setLoopRange(null);
    setLoopEnabled(true);
    if (!engine.isPlaying()) {
      engine.setPosition(0);
      setPosition(0);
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

  const updateTrack = (id: string, patch: Partial<Track>) => {
    const safePatch = { ...patch };
    if (safePatch.volume !== undefined) safePatch.volume = clamp(safePatch.volume, 0, 1.5);
    if (safePatch.pan !== undefined) safePatch.pan = clamp(safePatch.pan, -1, 1);
    applyTracks((previous) =>
      previous.map((track) => (track.id === id ? { ...track, ...safePatch } : track)),
    );
  };

  const resolveFxTarget = (target: string): string =>
    target === 'master' || tracksRef.current.some((track) => track.id === target) ? target : 'master';

  const describeFxTarget = (target: string): string => {
    if (target === 'master') return 'the master bus';
    const index = tracksRef.current.findIndex((track) => track.id === target);
    const track = index >= 0 ? tracksRef.current[index] : null;
    return track ? `“${track.name.trim() || `Track ${index + 1}`}”` : 'the master bus';
  };

  const updateInsertList = (
    target: string,
    updater: (list: PluginInstance[]) => PluginInstance[],
  ) => {
    const resolved = resolveFxTarget(target);
    if (resolved === 'master') {
      setMasterInserts((previous) => updater(previous));
      return;
    }
    applyTracks((previous) =>
      previous.map((track) =>
        track.id === resolved ? { ...track, inserts: updater(track.inserts ?? []) } : track,
      ),
    );
  };

  const handleImportPluginClick = () => {
    if (importingPlugin || isRecording || autoBusy || exporting) return;
    pluginInputRef.current?.click();
  };

  const handleImportPluginFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || importingPlugin || isRecording || autoBusy || exporting) return;
    if (/\.(vst3?|dll|dylib|so|component|au|aaxplugin)$/i.test(file.name)) {
      notify(
        'Native VST/VST3 plug-ins cannot run in a browser. Import a Web Audio plug-in (.js) instead.',
        'error',
      );
      return;
    }
    if (!/\.(js|mjs)$/i.test(file.name)) {
      notify('Choose a Web Audio plug-in file (.js).', 'error');
      return;
    }
    setImportingPlugin(true);
    try {
      const source = await file.text();
      const processors = Array.from(
        new Set(
          Array.from(source.matchAll(/registerProcessor\s*\(\s*(['"`])([^'"`]+)\1/g), (match) => match[2]),
        ),
      );
      if (processors.length === 0) {
        throw new Error(
          'No AudioWorklet processor was found. The file must call registerProcessor with a processor name.',
        );
      }
      const baseName = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 40) || processors[0];
      const def: PluginDefinition = {
        id: makeId(),
        name: baseName,
        fileName: file.name,
        source,
        processors,
        params: {},
        importedAt: Date.now(),
      };
      syncPluginDefinitions([...plugins, def]);
      let params: Record<string, PluginParamDef[]>;
      try {
        params = await engine.probePlugin(def);
      } catch (error) {
        syncPluginDefinitions(plugins);
        throw error;
      }
      const saved: PluginDefinition = { ...def, params };
      try {
        await savePlugin(saved);
      } catch (error) {
        console.warn('Could not save the plug-in.', error);
        notify('The plug-in loaded, but it could not be saved for later visits.', 'default');
      }
      const nextPlugins = [...plugins, saved];
      setPlugins(nextPlugins);
      syncPluginDefinitions(nextPlugins);
      const target = resolveFxTarget(fxTarget);
      updateInsertList(target, (list) => [
        ...list,
        createInsertInstance(saved, saved.processors[0]),
      ]);
      notify(`Plug-in “${saved.name}” imported and added to ${describeFxTarget(target)}.`, 'success');
    } catch (error) {
      notify(errorText(error, 'Could not import that plug-in.'), 'error');
    } finally {
      setImportingPlugin(false);
    }
  };

  const handleAddInsert = (target: string, pluginId: string, processor: string) => {
    if (isRecording || autoBusy || exporting) return;
    const def = plugins.find((item) => item.id === pluginId);
    if (!def || !def.processors.includes(processor)) return;
    const resolved = resolveFxTarget(target);
    updateInsertList(resolved, (list) => [...list, createInsertInstance(def, processor)]);
    notify(`“${def.name}” added to ${describeFxTarget(resolved)}.`, 'success');
  };

  const handleRemoveInsert = (target: string, instanceId: string) => {
    if (isRecording || autoBusy || exporting) return;
    updateInsertList(target, (list) => list.filter((item) => item.id !== instanceId));
  };

  const handleUpdateInsert = (
    target: string,
    instanceId: string,
    patch: { bypassed?: boolean; params?: Record<string, number> },
  ) => {
    updateInsertList(target, (list) =>
      list.map((item) => {
        if (item.id !== instanceId) return item;
        if (patch.params) return { ...item, params: { ...item.params, ...patch.params } };
        return { ...item, ...patch };
      }),
    );
  };

  const handleDeletePlugin = (pluginId: string) => {
    if (isRecording || autoBusy || exporting) return;
    const def = plugins.find((item) => item.id === pluginId);
    const nextPlugins = plugins.filter((item) => item.id !== pluginId);
    setPlugins(nextPlugins);
    syncPluginDefinitions(nextPlugins);
    void deletePlugin(pluginId).catch((error) => console.warn('Could not delete the plug-in.', error));
    setMasterInserts((previous) => previous.filter((item) => item.pluginId !== pluginId));
    applyTracks((previous) =>
      previous.map((track) => {
        const inserts = track.inserts ?? [];
        const nextInserts = inserts.filter((item) => item.pluginId !== pluginId);
        return nextInserts.length === inserts.length ? track : { ...track, inserts: nextInserts };
      }),
    );
    if (def) notify(`Plug-in “${def.name}” removed.`);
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
    setFxTarget(track.id);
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

  const handleTempoChange = (value: number) => {
    if (isRecording || transportBusy || autoBusy || exporting) return;
    const next = sanitizeTempo(value);
    const previous = tempoRef.current;
    if (next === previous) return;
    const result = retimeDrumTracks(tracksRef.current, next);
    tempoRef.current = next;
    setTempo(next);
    if (!result.changed) return;

    tracksRef.current = result.tracks;
    setTracks(result.tracks);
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
  };

  const handleApplyDrum = (pattern: DrumPattern) => {
    if (!drumEditor) return;
    const nextTempo = sanitizeTempo(pattern.bpm);
    const previous = tracksRef.current;
    const baseTracks = retimeDrumTracks(previous, nextTempo).tracks;
    if (nextTempo !== tempoRef.current) {
      tempoRef.current = nextTempo;
      setTempo(nextTempo);
    }
    const nextPattern: DrumPattern = { ...pattern, bpm: nextTempo };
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
    setFxTarget(track.id);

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
    if (fxTarget === trackId) setFxTarget(nextArmed ?? 'master');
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
        const available = Math.max(0.05, sourceSeconds - next.offset);
        next.duration = clamp(roundTo(patch.duration, 3), 0.05, available);
      }
      return next;
    });
  };

  const handleMoveClip = (trackId: string, clipId: string, start: number) => {
    if (isRecording || autoBusy || exporting) return;
    handleUpdateClip(trackId, clipId, { start });
  };

  const handleTrimClip = (
    trackId: string,
    clipId: string,
    patch: { start: number; offset: number; duration: number },
  ) => {
    if (isRecording || autoBusy || exporting) return;
    replaceClip(trackId, clipId, (clip) => {
      const sourceSeconds = clip.sampleRate > 0 ? clip.data.length / clip.sampleRate : clip.duration;
      const offset = clamp(roundTo(patch.offset, 3), 0, Math.max(0, sourceSeconds - 0.05));
      const duration = clamp(roundTo(patch.duration, 3), 0.05, Math.max(0.05, sourceSeconds - offset));
      return {
        ...clip,
        start: Math.max(0, roundTo(patch.start, 3)),
        offset,
        duration,
      };
    });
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
    const movedClip =
      start !== undefined && Number.isFinite(start) ? { ...clip, start: Math.max(0, roundTo(start, 3)) } : clip;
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
      const existing = tracksRef.current;
      let targetTrack = armedTrackIdRef.current
        ? existing.find((track) => track.id === armedTrackIdRef.current)
        : undefined;
      let baseTracks = existing;
      if (!targetTrack) {
        targetTrack = createDefaultTrack(existing);
        baseTracks = [...existing, targetTrack];
      }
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
      const result = await autoMaster(tracks, master, target, 48000, masterInserts);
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
        const result = await autoMaster(tracks, master, target, options.sampleRate, masterInserts);
        buffer = result.buffer;
        matchedSettings = result.settings;
      } else {
        buffer = await renderMasteredMix(tracks, master, options.sampleRate, masterInserts);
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
        const buffer = await renderTrackStem(tracks, track.id, master, 48000);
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
      const buffer = await renderTrackStem(tracks, trackId, master, 48000);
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
      if (document.querySelector('.modal-backdrop')) return;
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
      if (document.querySelector('.modal-backdrop')) return;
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
      if (document.querySelector('.modal-backdrop:not(.notes-backdrop)')) return;
      saveActionRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view]);

  useEffect(() => {
    if (!leavePrompt) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') answerLeavePrompt('cancel');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [leavePrompt, answerLeavePrompt]);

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

  const closeStudioMenu = useCallback(() => {
    setStudioMenuOpen(false);
  }, []);

  useEffect(() => {
    if (!masteringOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMasteringOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    masteringDialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [masteringOpen]);

  useEffect(() => {
    if (!setupOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSetupOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    setupDialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [setupOpen]);

  useEffect(() => {
    if (!studioMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!studioMenuRef.current?.contains(event.target as Node)) closeStudioMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeStudioMenu();
        studioMenuButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [studioMenuOpen, closeStudioMenu]);

  return (
    <div className="app">
      <div className="grain" aria-hidden="true" />
      <h1 className="sr-only">Halftone Studio — record and master music</h1>

      {view === 'library' ? (
        <Library
          songs={library}
          loading={!hydrated}
          openingId={openingSongId}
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
      <header className="topbar shell">
        <div className="brand">
          <img src="/icon.svg" alt="" width={42} height={42} className="brand-mark" />
          <span className="brand-text">
            <span className="brand-name">halftone</span>
            <span className="brand-tag">studio</span>
          </span>
        </div>

        <div className="project">
          <input
            className="project-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => {
              if (!title.trim()) setTitle('Untitled session');
            }}
            onFocus={(event) => event.currentTarget.select()}
            maxLength={MAX_TITLE}
            spellCheck={false}
            aria-label="Session title"
          />
          <div className="project-lower">
            <div
              className="project-meta"
              aria-label={`${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}, ${clipCount} ${clipCount === 1 ? 'clip' : 'clips'}, ${formatDuration(duration)} long`}
            >
              <span>{tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}</span>
              <span className="dot-sep" aria-hidden="true" />
              <span>{clipCount} {clipCount === 1 ? 'clip' : 'clips'}</span>
              <span className="dot-sep" aria-hidden="true" />
              <span>{formatDuration(duration)}</span>
            </div>
            <label className="project-key">
              <span>Key</span>
              <select
                value={songKey}
                onChange={(event) => handleSongKeyChange(event.target.value as SongKey)}
                disabled={isRecording || autoBusy || exporting}
                aria-label="Song key"
                title="Song key. Changing between keys transposes audio clips."
              >
                <option value="">Not set</option>
                {SONG_KEY_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.keys.map((key) => (
                      <option key={key} value={key}>
                        {key}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="topbar-actions">
          <div className="save-cluster">
            <div className={`save-state save-${saveTone}`} role="status" aria-live="polite">
              {saveTone === 'saved' ? (
                <CloudCheck size={15} strokeWidth={1.9} aria-hidden="true" />
              ) : saveTone === 'error' ? (
                <TriangleAlert size={14} strokeWidth={1.9} aria-hidden="true" />
              ) : saveTone === 'unsaved' ? (
                <span className="unsaved-dot" aria-hidden="true" />
              ) : (
                <LoaderCircle size={14} className="spin" aria-hidden="true" />
              )}
              <span>{saveText}</span>
            </div>
          </div>

          {offlineReady ? (
            <span className="offline-pill" title="The app is cached and ready to use offline.">
              <WifiOff size={13} strokeWidth={1.9} aria-hidden="true" />
              Offline ready
            </span>
          ) : null}

          <div className="studio-menu" ref={studioMenuRef}>
            <button
              type="button"
              className={`studio-menu-btn${studioMenuOpen ? ' is-open' : ''}`}
              ref={studioMenuButtonRef}
              onClick={() => {
                setStudioMenuOpen((open) => !open);
              }}
              aria-label="Studio menu"
              aria-haspopup="menu"
              aria-expanded={studioMenuOpen}
              title="Studio menu"
            >
              <Menu size={17} strokeWidth={2} aria-hidden="true" />
            </button>
            {studioMenuOpen ? (
              <div className="studio-menu-panel" role="menu" aria-label="Studio menu">
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item"
                  onClick={() => {
                    closeStudioMenu();
                    undoAction();
                  }}
                  disabled={!historyState.canUndo || isRecording}
                >
                  <Undo2 size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span className="studio-menu-label">Undo</span>
                  <span className="studio-menu-shortcut" aria-hidden="true">Ctrl+Z</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item"
                  onClick={() => {
                    closeStudioMenu();
                    redoAction();
                  }}
                  disabled={!historyState.canRedo || isRecording}
                >
                  <Redo2 size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span className="studio-menu-label">Redo</span>
                  <span className="studio-menu-shortcut" aria-hidden="true">Ctrl+Shift+Z</span>
                </button>
                <div className="studio-menu-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item notes-btn"
                  onClick={() => {
                    closeStudioMenu();
                    setNotesOpen(true);
                  }}
                >
                  <StickyNote size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span className="studio-menu-label">Notes</span>
                  {notes.trim() ? <span className="notes-dot" aria-hidden="true" /> : null}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item"
                  onClick={() => {
                    closeStudioMenu();
                    setHistoryOpen(true);
                  }}
                  title="Version history"
                >
                  <History size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span className="studio-menu-label">History</span>
                  {baseline.revision > 0 ? (
                    <span className="history-count">{baseline.revision}</span>
                  ) : null}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item"
                  onClick={() => {
                    closeStudioMenu();
                    setSetupOpen(true);
                  }}
                  title="Open the audio setup"
                >
                  <SlidersHorizontal size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span className="studio-menu-label">Audio setup</span>
                  <span className={`setup-state is-${inputStatus}`}>
                    <span className="status-dot" aria-hidden="true" />
                    {inputStatusLabel}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item"
                  onClick={() => {
                    closeStudioMenu();
                    setMasteringOpen(true);
                  }}
                  title="Open the mastering controls"
                >
                  <AudioLines size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span className="studio-menu-label">Mastering</span>
                  <span className="studio-menu-shortcut">{master.bypass ? 'Bypassed' : 'On'}</span>
                </button>
                <div className="studio-menu-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item studio-menu-save"
                  onClick={() => {
                    closeStudioMenu();
                    requestSave();
                  }}
                  disabled={saveDisabled}
                  title={
                    isRecording
                      ? 'Stop recording first'
                      : dirty || songId === null
                        ? 'Save song (Ctrl+S)'
                        : 'No unsaved changes'
                  }
                >
                  {saveStatus === 'saving' ? (
                    <LoaderCircle size={14} className="spin" aria-hidden="true" />
                  ) : (
                    <Save size={14} strokeWidth={2} aria-hidden="true" />
                  )}
                  <span className="studio-menu-label">Save</span>
                  <span className="studio-menu-shortcut" aria-hidden="true">Ctrl+S</span>
                </button>
                <div className="studio-menu-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item"
                  onClick={() => {
                    closeStudioMenu();
                    openExport();
                  }}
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
                  <span className="studio-menu-label">Export master</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item"
                  onClick={() => {
                    closeStudioMenu();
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
                    <LoaderCircle size={14} className="spin" aria-hidden="true" />
                  ) : (
                    <FolderDown size={14} strokeWidth={1.9} aria-hidden="true" />
                  )}
                  <span className="studio-menu-label">Export song</span>
                </button>
                <div className="studio-menu-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="studio-menu-item"
                  onClick={() => {
                    closeStudioMenu();
                    void handleGoLibrary();
                  }}
                >
                  <X size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span className="studio-menu-label">Close</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <main className="shell studio-shell">
        <TransportBar
          engine={engine}
          isPlaying={isPlaying}
          isRecording={isRecording}
          transportBusy={transportBusy}
          disabled={autoBusy || exporting}
          hasAudio={hasAudio}
          loopWholeSong={loopWholeSong}
          loopEnabled={loopEnabled}
          armedTrackName={armedTrack?.name.trim() ?? ''}
          totalDuration={duration}
          tempo={tempo}
          tempoDisabled={isRecording || transportBusy || autoBusy || exporting}
          metronomeOn={metronomeOn}
          metronomeVolume={metronomeVolume}
          metronomeSound={metronomeSound}
          metronomePreviewing={metronomePreviewing}
          metronomeMenuOpen={metronomeMenuOpen}
          countInBars={countInBars}
          countingIn={countingIn}
          monitorOn={monitorOn}
          inputOpen={inputOpen}
          onPlayPause={() => {
            void handlePlayPause();
          }}
          onResetPlayhead={() => {
            void handleSeek(0);
          }}
          onStop={() => {
            void handleStop();
          }}
          onLoopWholeSong={handleLoopWholeSong}
          onRecordToggle={() => {
            void handleRecordToggle();
          }}
          onTempoChange={handleTempoChange}
          onMetronomeToggle={() => setMetronomeOn((on) => !on)}
          onMetronomeMenuChange={(open) => {
            setMetronomeMenuOpen(open);
            if (!open) setMetronomePreviewing(false);
          }}
          onMetronomeVolumeChange={setMetronomeVolume}
          onMetronomeSoundChange={setMetronomeSound}
          onMetronomePreviewToggle={() => setMetronomePreviewing((on) => !on)}
          onCountInChange={setCountInBars}
          onMonitorToggle={() => {
            void handleMonitorToggle();
          }}
        />

        {setupOpen
          ? createPortal(
              <div
                className="modal-backdrop setup-backdrop"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) setSetupOpen(false);
                }}
              >
                <div
                  className="setup-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="setup-title"
                  tabIndex={-1}
                  ref={setupDialogRef}
                >
                  <button
                    type="button"
                    className="modal-close setup-close"
                    onClick={() => setSetupOpen(false)}
                    aria-label="Close audio setup"
                  >
                    <X size={18} />
                  </button>
                  <div className="master-head setup-head">
                    <div>
                      <span className="eyebrow on-dark">
                        <span className="accent-dot" aria-hidden="true" />
                        Audio routing
                      </span>
                      <h2 className="master-title" id="setup-title">
                        Audio setup
                      </h2>
                    </div>
                  </div>
        <section className="io-row io-setup" id="audio-setup" aria-label="Audio routing">
          <article className="io-card">
            <div className="io-head">
              <span className="eyebrow">
                <span className="io-step">01</span> Input
              </span>
              <span className={`io-status tone-${inputStatusTone}`}>
                <span className="status-dot" aria-hidden="true" />
                {inputStatusLabel}
              </span>
            </div>
            <div className="io-main">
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
              <div className="gain-control io-gain">
                <div className="gain-control-head">
                  <span className="mini-label">
                    Input gain{' '}
                    <b>
                      {formatSigned(inputAutoGain ? inputGainEffectiveDb : inputGainDb, 1, ' dB')}
                    </b>
                  </span>
                  <button
                    type="button"
                    className={`auto-gain-toggle${inputAutoGain ? ' is-on' : ''}`}
                    onClick={() => setInputAutoGain((on) => !on)}
                    aria-pressed={inputAutoGain}
                    aria-label={`Auto gain ${inputAutoGain ? 'on' : 'off'}`}
                    title={
                      inputAutoGain
                        ? inputGainEffectiveDb < inputGainDb - 0.05
                          ? 'Auto gain is lowering the input to avoid clipping. Click to turn it off.'
                          : 'Auto gain is on. It lowers the input when it would clip. Click to turn it off.'
                        : 'Auto gain is off. Click to lower the input automatically when it would clip.'
                    }
                  >
                    Auto
                  </button>
                </div>
                <input
                  type="range"
                  className="dark-range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={inputGainDb}
                  disabled={inputAutoGain}
                  onChange={(event) => setInputGainDb(Number(event.target.value))}
                  aria-label="Input gain"
                  title={
                    inputAutoGain
                      ? 'Auto gain is on. Turn it off to set the input gain.'
                      : 'Input gain setting'
                  }
                  style={{ '--fill': `${((inputGainDb + 12) / 24) * 100}%` } as CSSProperties}
                />
              </div>
            </div>
            <div className="io-foot">
              <Meter getLevel={getInputLevel} ariaLabel="Input level" />
              {!inputOpen ? (
                <button
                  type="button"
                  className="io-enable"
                  onClick={() => {
                    void openInput(selectedInputId);
                  }}
                  disabled={inputBusy || permission === 'unavailable'}
                >
                  {inputBusy ? (
                    <LoaderCircle size={14} className="spin" aria-hidden="true" />
                  ) : (
                    <Mic size={14} strokeWidth={1.9} aria-hidden="true" />
                  )}
                  <span>
                    {inputBusy ? 'Connecting…' : permission === 'denied' ? 'Try again' : 'Enable input'}
                  </span>
                </button>
              ) : (
                <span className="io-foot-note">Ready to record</span>
              )}
            </div>
          </article>

          <article className="io-card">
            <div className="io-head">
              <span className="eyebrow">
                <span className="io-step">02</span> Output
              </span>
              <div className="io-head-right">
                <span className={`io-status tone-${outputSinkSupported ? 'good' : 'idle'}`}>
                  <span className="status-dot" aria-hidden="true" />
                  {outputSinkSupported ? 'Routable' : 'System routed'}
                </span>
                <button
                  type="button"
                  className="refresh-btn"
                  onClick={() => {
                    void refreshDevices(true);
                  }}
                  aria-label="Refresh audio devices"
                  title="Refresh audio devices"
                >
                  <RefreshCw size={14} strokeWidth={1.9} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="io-main">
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
            </div>
            <div className="io-foot">
              <Meter getLevel={getOutputLevel} ariaLabel="Master output level" />
              <span className="io-foot-note">
                {outputSinkSupported ? 'Speakers · headphones · Bluetooth' : 'Pick output in your system settings'}
              </span>
            </div>
          </article>
        </section>
                </div>
              </div>,
              document.body,
            )
          : null}

        <div className="workspace">
          <div className="studio-main">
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
            onLoopRangeChange={handleLoopRangeChange}
            onLoopEnabledChange={handleLoopEnabledChange}
            onAddTrack={handleAddTrack}
            onAddDrumTrack={handleAddDrumTrack}
            onOpenDrumEditor={handleOpenDrumEditor}
            onImportClick={handleImportClick}
            onSeek={(seconds) => {
              void handleSeek(seconds);
            }}
            onSelectClip={setSelectedClip}
            onArmTrack={handleArmTrack}
            onUpdateTrack={updateTrack}
            onDeleteTrack={handleDeleteTrack}
            onDuplicateTrack={handleDuplicateTrack}
            onReorderTrack={handleReorderTrack}
            onExportTrack={(trackId) => {
              void handleExportTrack(trackId);
            }}
            onMoveClip={handleMoveClip}
            onTrimClip={handleTrimClip}
            onUpdateClip={handleUpdateClip}
            onMoveClipToTrack={handleMoveClipToTrack}
            onDeleteClip={handleDeleteClip}
            onDuplicateClip={handleDuplicateClip}
            onSplitClip={handleSplitClip}
          />

          <FxRack
            tracks={tracks}
            target={fxTarget}
            masterInserts={masterInserts}
            plugins={plugins}
            importing={importingPlugin}
            disabled={isRecording || autoBusy || exporting}
            onTargetChange={setFxTarget}
            onAddInsert={handleAddInsert}
            onRemoveInsert={handleRemoveInsert}
            onUpdateInsert={handleUpdateInsert}
            onDeletePlugin={handleDeletePlugin}
            onImportClick={handleImportPluginClick}
          />
          </div>

          {masteringOpen
            ? createPortal(
                <div
                  className="modal-backdrop mastering-backdrop"
                  onMouseDown={(event) => {
                    if (event.target === event.currentTarget) setMasteringOpen(false);
                  }}
                >
                  <div
                    className="mastering-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="mastering-title"
                    tabIndex={-1}
                    ref={masteringDialogRef}
                  >
                    <button
                      type="button"
                      className="modal-close mastering-close"
                      onClick={() => setMasteringOpen(false)}
                      aria-label="Close mastering"
                    >
                      <X size={18} />
                    </button>
          <aside className="master-panel" aria-label="Mastering chain">
            <div className="master-head">
              <div>
                <span className="eyebrow on-dark">
                  <span className="accent-dot" aria-hidden="true" />
                  Master bus
                </span>
                <h2 className="master-title" id="mastering-title">Master</h2>
              </div>
              <button
                type="button"
                className={`master-power${master.bypass ? ' is-bypassed' : ''}`}
                onClick={toggleBypass}
                aria-pressed={!master.bypass}
                title="Toggle the whole master chain"
              >
                <span className="power-dot" aria-hidden="true" />
                {master.bypass ? 'Bypassed' : 'On'}
              </button>
            </div>

            <div className="master-out">
              <span className="panel-label">Output</span>
              <Meter getLevel={getOutputLevel} ariaLabel="Master output level" />
            </div>

            <div className="preset-block">
              <div className="preset-head">
                <span className="panel-label">Preset</span>
                <span className="preset-current">
                  {master.preset === 'custom' ? 'Custom settings' : getPreset(master.preset).description}
                </span>
              </div>
              <div className="preset-row" role="group" aria-label="Mastering presets">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`preset-chip${master.preset === preset.id ? ' is-active' : ''}`}
                    onClick={() => applyPreset(preset.id)}
                    aria-pressed={master.preset === preset.id}
                    title={preset.description}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="knob-grid">
              <Knob
                label="Low"
                hint="100 Hz"
                value={master.low}
                min={-6}
                max={6}
                step={0.5}
                defaultValue={0}
                formatValue={(value) => formatSigned(value, 1, ' dB')}
                onChange={(value) => updateMaster({ low: value })}
                ariaLabel="Low shelf gain"
              />
              <Knob
                label="Mid"
                hint="1 kHz"
                value={master.mid}
                min={-6}
                max={6}
                step={0.5}
                defaultValue={0}
                formatValue={(value) => formatSigned(value, 1, ' dB')}
                onChange={(value) => updateMaster({ mid: value })}
                ariaLabel="Mid-range gain"
              />
              <Knob
                label="High"
                hint="9 kHz"
                value={master.high}
                min={-6}
                max={6}
                step={0.5}
                defaultValue={0}
                formatValue={(value) => formatSigned(value, 1, ' dB')}
                onChange={(value) => updateMaster({ high: value })}
                ariaLabel="High shelf gain"
              />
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
                formatValue={(value) => formatSigned(value, 1, ' dB')}
                onChange={(value) => updateMaster({ level: value })}
                ariaLabel="Master output gain"
              />
            </div>

            <div className={`readout${metrics.analyzing ? ' is-analyzing' : ''}`}>
              <div className="readout-top">
                <div className="loudness-block">
                  <span className="panel-label">Integrated loudness</span>
                  <div className="loudness-value">
                    <strong>{!hasAudio || metrics.lufs === null ? '—' : formatLufs(metrics.lufs)}</strong>
                    <span>LUFS</span>
                  </div>
                </div>
                <div className="readout-stats">
                  <div>
                    <span className="stat-label">Peak</span>
                    <span className="stat-value">
                      {metrics.peak === null ? '—' : `${formatPeak(metrics.peak)} dB`}
                    </span>
                  </div>
                  <div>
                    <span className="stat-label">Before master</span>
                    <span className="stat-value">
                      {metrics.before === null ? '—' : `${formatLufs(metrics.before)} LUFS`}
                    </span>
                  </div>
                </div>
              </div>

              <div className="loudness-scale" aria-hidden="true">
                <div className="scale-rail">
                  <div className="scale-fill" style={{ width: `${lufsPercent(metrics.lufs)}%` }} />
                  <div className="scale-target" style={{ left: `${lufsPercent(target)}%` }}>
                    <span />
                  </div>
                </div>
                <div className="scale-legend">
                  <span>−30</span>
                  <span className={`scale-status${masterOnTarget ? ' is-on-target' : ''}`}>{targetStatus}</span>
                  <span>−5</span>
                </div>
              </div>
            </div>

            <div className="target-block">
              <div className="target-head">
                <span className="panel-label">Loudness target</span>
                <span className="target-note">{TARGETS.find((item) => item.value === target)?.hint}</span>
              </div>
              <div className="target-row" role="group" aria-label="Loudness target">
                {TARGETS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`target-option${target === item.value ? ' is-active' : ''}`}
                    onClick={() => handleTargetChange(item.value)}
                    aria-pressed={target === item.value}
                    title={`${item.hint} — ${item.value} LUFS`}
                  >
                    <strong>−{Math.abs(item.value)}</strong>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>

              <label className="ceiling-row">
                <span className="panel-label">Ceiling</span>
                <input
                  type="range"
                  className="dark-range ceiling-range"
                  min={-3}
                  max={-0.1}
                  step={0.1}
                  value={master.ceiling}
                  onChange={(event) => updateMaster({ ceiling: Number(event.target.value) })}
                  aria-label="Peak ceiling"
                  style={{ '--fill': `${((master.ceiling + 3) / 2.9) * 100}%` } as CSSProperties}
                />
                <span className="ceiling-value">{formatSigned(master.ceiling, 1, ' dB')}</span>
              </label>
            </div>

            <button
              type="button"
              className="auto-btn"
              onClick={() => {
                void handleAutoMaster();
              }}
              disabled={autoBusy || !hasAudio || exporting || isRecording}
              title={!hasAudio ? 'Record or import audio first' : isRecording ? 'Stop recording first' : 'Match the loudness target and keep peaks under the ceiling'}
            >
              {autoBusy ? (
                <LoaderCircle size={18} className="spin" aria-hidden="true" />
              ) : (
                <Sparkles size={18} strokeWidth={1.9} aria-hidden="true" />
              )}
              <span>{autoBusy ? 'Polishing your master…' : 'Auto master'}</span>
              <span className="auto-target">to −{Math.abs(target)} LUFS</span>
            </button>
          </aside>
                  </div>
                </div>,
                document.body,
              )
            : null}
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

        <input
          ref={pluginInputRef}
          type="file"
          className="sr-only"
          tabIndex={-1}
          accept=".js,.mjs,text/javascript,application/javascript"
          aria-hidden="true"
          onChange={(event) => {
            void handleImportPluginFile(event);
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
              : defaultDrumPattern(tempo)
          }
          mode={drumEditorClip ? 'edit' : 'create'}
          onClose={closeDrumEditor}
          onApply={handleApplyDrum}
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

      {leavePrompt ? (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) answerLeavePrompt('cancel');
          }}
        >
          <div
            className="export-modal leave-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="leave-title"
            aria-describedby="leave-copy"
            tabIndex={-1}
          >
            <div className="export-heading">
              <div className="export-badge leave-badge" aria-hidden="true">
                <TriangleAlert size={24} strokeWidth={1.8} />
              </div>
              <div>
                <span className="eyebrow">Unsaved changes</span>
                <h2 id="leave-title">Save before you leave?</h2>
              </div>
            </div>
            <p className="export-copy" id="leave-copy">
              <strong>{title.trim() || 'Untitled session'}</strong> has changes that are not saved.
              If you discard them, they are lost.
            </p>
            <div className="export-footer">
              <span className="version-note">Changes stay only after you press Save.</span>
              <div className="export-buttons">
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => answerLeavePrompt('cancel')}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="ghost-btn leave-discard"
                  onClick={() => answerLeavePrompt('discard')}
                >
                  Discard
                </button>
                <button
                  type="button"
                  className="export-submit"
                  onClick={() => answerLeavePrompt('save')}
                >
                  <Save size={16} aria-hidden="true" />
                  <span>Save</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? (
        <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          <span className="toast-icon" aria-hidden="true">
            {toast.tone === 'success' ? (
              <Check size={15} strokeWidth={2.2} />
            ) : toast.tone === 'error' ? (
              <TriangleAlert size={15} strokeWidth={2} />
            ) : (
              <Info size={15} strokeWidth={2} />
            )}
          </span>
          <span className="toast-text">{toast.message}</span>
          {toast.action ? (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                const run = toast.action?.run;
                setToast(null);
                if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
                run?.();
              }}
            >
              {toast.action.label}
            </button>
          ) : null}
          <button
            type="button"
            className="toast-close"
            onClick={() => setToast(null)}
            aria-label="Dismiss message"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
