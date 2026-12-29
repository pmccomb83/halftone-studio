import type {
  DrumTimeSignature,
  MasterSettings,
  PluginDefinition,
  PluginInstance,
  SongKey,
  TargetLufs,
  TrackMeta,
} from '../types';

const DB_NAME = 'halftone-studio';
const DB_VERSION = 4;
const SESSION_STORE = 'session';
const AUDIO_STORE = 'audio';
const PLUGIN_STORE = 'plugins';
const VERSION_STORE = 'versions';
const LEGACY_SESSION_KEY = 'current';
const SETTINGS_KEY = 'settings';
const SONG_PREFIX = 'song:';
const SONG_AUDIO_INDEX = 'songId';
const SONG_VERSION_INDEX = 'songId';

/** One song in the library. Past session versions are migrated when the app loads. */
export type StoredSong = {
  version: 3;
  id: string;
  title: string;
  /** Notes or lyrics for the song. Missing on songs saved before notes were added. */
  notes?: string;
  key: SongKey;
  tracks: TrackMeta[];
  armedTrackId: string | null;
  /** Song tempo in beats per minute. Drum clips follow it. */
  tempo: number;
  /** Time signature in the Studio header. Songs saved before this setting use 4/4. */
  timeSignature?: DrumTimeSignature;
  /** Metronome on or off for this song. Songs saved before this setting start off. */
  metronomeOn?: boolean;
  master: MasterSettings;
  masterInserts: PluginInstance[];
  target: TargetLufs;
  /** Number of the last saved version. Missing on songs saved before version history. */
  revision?: number;
  updatedAt: number;
};

/** One saved snapshot of a song, kept in its version history. */
export type StoredVersion = {
  id: string;
  songId: string;
  revision: number;
  savedAt: number;
  /** Optional note from the user about this saved version. */
  comment?: string;
  doc: StoredSong;
};

/** App-level settings for the library and the audio routing. */
export type LibrarySettings = {
  activeSongId: string | null;
  inputId: string;
  outputId: string;
  inputGainDb: number;
  /** Lower the input gain automatically when the input would clip. */
  inputAutoGain: boolean;
  /** Show the timeline ruler in time or in beats. */
  timelineMode?: 'time' | 'beats';
  /** Last selected track for each song, by song ID. */
  selectedTracks?: Record<string, string>;
};

/** Loose shape for reading saved data. Validate fields before use. */
export type LoadedStoredSession = {
  version?: unknown;
  id?: unknown;
  activeSongId?: unknown;
  title?: unknown;
  notes?: unknown;
  key?: unknown;
  tracks?: unknown;
  armedTrackId?: unknown;
  tempo?: unknown;
  timeSignature?: unknown;
  metronomeOn?: unknown;
  master?: unknown;
  masterInserts?: unknown;
  target?: unknown;
  revision?: unknown;
  inputId?: unknown;
  outputId?: unknown;
  inputGainDb?: unknown;
  inputAutoGain?: unknown;
  timelineMode?: unknown;
  selectedTracks?: unknown;
  updatedAt?: unknown;
};

export type StoredAudio = {
  id: string;
  /** The song that owns this audio. Missing on records from the single-session versions. */
  songId?: string;
  data: Float32Array;
  sampleRate: number;
};

export type LoadedSession = {
  session: LoadedStoredSession | null;
  audio: Map<string, StoredAudio>;
};

export type LibrarySnapshot = {
  songs: LoadedStoredSession[];
  settings: LoadedStoredSession | null;
  /** A single-session save from an older version, waiting to become a song. */
  legacy: LoadedSession | null;
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      const tx = request.transaction;
      if (!db.objectStoreNames.contains(SESSION_STORE)) db.createObjectStore(SESSION_STORE);
      if (!db.objectStoreNames.contains(AUDIO_STORE)) {
        const audio = db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
        audio.createIndex(SONG_AUDIO_INDEX, 'songId', { unique: false });
      } else if (tx) {
        const audio = tx.objectStore(AUDIO_STORE);
        if (!audio.indexNames.contains(SONG_AUDIO_INDEX)) {
          audio.createIndex(SONG_AUDIO_INDEX, 'songId', { unique: false });
        }
      }
      if (!db.objectStoreNames.contains(PLUGIN_STORE)) {
        db.createObjectStore(PLUGIN_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(VERSION_STORE)) {
        const versions = db.createObjectStore(VERSION_STORE, { keyPath: 'id' });
        versions.createIndex(SONG_VERSION_INDEX, 'songId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Could not open local storage.'));
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('Local storage is blocked by another tab.'));
    };
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Local storage request failed.'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Local storage transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('Local storage transaction was aborted.'));
  });
}

/** Read every song document, the app settings and any unsorted audio from older versions. */
export async function loadLibrary(): Promise<LibrarySnapshot> {
  const empty: LibrarySnapshot = { songs: [], settings: null, legacy: null };
  try {
    const db = await openDatabase();
    const tx = db.transaction([SESSION_STORE, AUDIO_STORE], 'readonly');
    const sessionStore = tx.objectStore(SESSION_STORE);
    const [keys, values, rawAudio] = await Promise.all([
      requestToPromise(sessionStore.getAllKeys()),
      requestToPromise(sessionStore.getAll()) as Promise<unknown[]>,
      requestToPromise(tx.objectStore(AUDIO_STORE).getAll()) as Promise<StoredAudio[]>,
    ]);

    const songs: LoadedStoredSession[] = [];
    let settings: LoadedStoredSession | null = null;
    let legacySession: LoadedStoredSession | null = null;

    keys.forEach((key, index) => {
      const value = values[index];
      if (typeof key !== 'string' || !value || typeof value !== 'object') return;
      if (key.startsWith(SONG_PREFIX)) {
        songs.push(value as LoadedStoredSession);
      } else if (key === SETTINGS_KEY) {
        settings = value as LoadedStoredSession;
      } else if (key === LEGACY_SESSION_KEY) {
        legacySession = value as LoadedStoredSession;
      }
    });

    // Audio with no song id comes from the single-session versions of the app.
    const legacyAudio = new Map<string, StoredAudio>();
    for (const item of rawAudio) {
      if (!item || typeof item.id !== 'string' || !(item.data instanceof Float32Array)) continue;
      if (typeof item.songId === 'string' && item.songId) continue;
      legacyAudio.set(item.id, item);
    }

    return {
      songs,
      settings,
      legacy: legacySession ? { session: legacySession, audio: legacyAudio } : null,
    };
  } catch (error) {
    console.warn('Could not load the song library.', error);
    return empty;
  }
}

export async function loadSong(songId: string): Promise<LoadedSession> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([SESSION_STORE, AUDIO_STORE], 'readonly');
    const [doc, rawAudio] = await Promise.all([
      requestToPromise(tx.objectStore(SESSION_STORE).get(SONG_PREFIX + songId)) as Promise<
        LoadedStoredSession | undefined
      >,
      requestToPromise(
        tx.objectStore(AUDIO_STORE).index(SONG_AUDIO_INDEX).getAll(IDBKeyRange.only(songId)),
      ) as Promise<StoredAudio[]>,
    ]);
    const audio = new Map<string, StoredAudio>();
    for (const item of rawAudio) {
      if (!item || typeof item.id !== 'string' || !(item.data instanceof Float32Array)) continue;
      audio.set(item.id, item);
    }
    return { session: doc ?? null, audio };
  } catch (error) {
    console.warn('Could not load the song.', error);
    return { session: null, audio: new Map() };
  }
}

export async function saveSong(song: StoredSong): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(SESSION_STORE, 'readwrite');
  tx.objectStore(SESSION_STORE).put(song, SONG_PREFIX + song.id);
  await transactionDone(tx);
}

function deleteByIndex(
  store: IDBObjectStore,
  indexName: string,
  value: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = store.index(indexName).getAllKeys(IDBKeyRange.only(value));
    request.onsuccess = () => {
      for (const key of request.result) store.delete(key);
      resolve();
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Could not read the song records.'));
  });
}

export async function deleteSong(songId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([SESSION_STORE, AUDIO_STORE, VERSION_STORE], 'readwrite');
  tx.objectStore(SESSION_STORE).delete(SONG_PREFIX + songId);
  await Promise.all([
    deleteByIndex(tx.objectStore(AUDIO_STORE), SONG_AUDIO_INDEX, songId),
    deleteByIndex(tx.objectStore(VERSION_STORE), SONG_VERSION_INDEX, songId),
  ]);
  await transactionDone(tx);
}

/** Write one version snapshot of a song. */
export async function saveVersion(version: StoredVersion): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(VERSION_STORE, 'readwrite');
  tx.objectStore(VERSION_STORE).put(version);
  await transactionDone(tx);
}

/** Read the saved versions of one song, newest first. */
export async function loadVersions(songId: string): Promise<StoredVersion[]> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(VERSION_STORE, 'readonly');
    const items = (await requestToPromise(
      tx.objectStore(VERSION_STORE).index(SONG_VERSION_INDEX).getAll(IDBKeyRange.only(songId)),
    )) as StoredVersion[];
    return items
      .filter(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          item.doc &&
          typeof item.doc === 'object' &&
          typeof item.revision === 'number' &&
          typeof item.savedAt === 'number',
      )
      .sort((a, b) => b.revision - a.revision);
  } catch (error) {
    console.warn('Could not load the version history.', error);
    return [];
  }
}

export async function saveSettings(settings: LibrarySettings): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(SESSION_STORE, 'readwrite');
  tx.objectStore(SESSION_STORE).put(settings, SETTINGS_KEY);
  await transactionDone(tx);
}

export async function saveAudio(
  id: string,
  songId: string,
  data: Float32Array,
  sampleRate: number,
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(AUDIO_STORE, 'readwrite');
  const record: StoredAudio = { id, songId, data, sampleRate };
  tx.objectStore(AUDIO_STORE).put(record);
  await transactionDone(tx);
}

export async function deleteAudio(id: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(AUDIO_STORE, 'readwrite');
  tx.objectStore(AUDIO_STORE).delete(id);
  await transactionDone(tx);
}

/** Read every imported plug-in from IndexedDB. */
export async function loadPlugins(): Promise<PluginDefinition[]> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(PLUGIN_STORE, 'readonly');
    const items = (await requestToPromise(
      tx.objectStore(PLUGIN_STORE).getAll(),
    )) as PluginDefinition[];
    return items.filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.source === 'string' &&
        Array.isArray(item.processors),
    );
  } catch (error) {
    console.warn('Could not load the imported plug-ins.', error);
    return [];
  }
}

export async function savePlugin(plugin: PluginDefinition): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(PLUGIN_STORE, 'readwrite');
  tx.objectStore(PLUGIN_STORE).put(plugin);
  await transactionDone(tx);
}

export async function deletePlugin(id: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(PLUGIN_STORE, 'readwrite');
  tx.objectStore(PLUGIN_STORE).delete(id);
  await transactionDone(tx);
}

/** Remove the single-session record after it has been moved into the library. */
export async function deleteLegacySession(): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(SESSION_STORE, 'readwrite');
  tx.objectStore(SESSION_STORE).delete(LEGACY_SESSION_KEY);
  await transactionDone(tx);
}
