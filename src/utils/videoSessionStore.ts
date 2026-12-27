import {
  AudioLoopMode,
  VideoAspectRatio,
  VideoBgStyle,
  VideoExportFormat,
  VideoExportQuality,
  VideoFitMode,
  VideoMotion,
  VideoTransition,
} from './videoEngine';

export interface PersistedVideoClip {
  clipId: string;
  photoId: string;
  fileName: string;
  duration: number;
  motion?: VideoMotion | 'inherit';
}

export interface PersistedAudioMeta {
  name: string;
  startTime: number;
  trimStart: number;
  duration: number;
  loopMode?: AudioLoopMode;
  loopCount?: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}

export interface PersistedVideoSession {
  clips: PersistedVideoClip[];
  aspect: VideoAspectRatio;
  fitMode: VideoFitMode;
  bgStyle?: VideoBgStyle;
  bgBlur?: number;
  bgColor?: string;
  motion?: VideoMotion;
  transition: VideoTransition;
  transitionDuration?: number;
  mediaFilter: 'all' | 'has-text' | 'unused';
  binTab: 'photos' | 'audio';
  pxPerSec: number;
  globalClipDur: number;
  currentTime: number;
  isMuted: boolean;
  loopVideo?: boolean;
  exportFormat?: VideoExportFormat;
  exportQuality?: VideoExportQuality;
  exportFps?: 30 | 60;
  exportFileName?: string;
  audio: PersistedAudioMeta | null;
  updatedAtMs: number;
}

const SESSION_PREFIX = 'hado:vm-session:v1:';
const AUDIO_DB_NAME = 'hado-video-audio-db';
const AUDIO_STORE = 'audio';
const LIBRARY_STORE = 'library';

export interface AudioLibraryItem {
  id: string;
  name: string;
  size: number;
  duration: number;
  addedAt: number;
  blob: Blob;
}

function normalizeKey(workspaceKey: string): string {
  return (workspaceKey || 'default').trim().toLowerCase();
}

export function loadVideoSession(workspaceKey: string): PersistedVideoSession | null {
  try {
    const raw = localStorage.getItem(SESSION_PREFIX + normalizeKey(workspaceKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedVideoSession;
    if (!parsed || !Array.isArray(parsed.clips)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveVideoSession(workspaceKey: string, session: PersistedVideoSession): void {
  try {
    localStorage.setItem(SESSION_PREFIX + normalizeKey(workspaceKey), JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(AUDIO_DB_NAME, 2);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(AUDIO_STORE)) {
        req.result.createObjectStore(AUDIO_STORE);
      }
      if (!req.result.objectStoreNames.contains(LIBRARY_STORE)) {
        req.result.createObjectStore(LIBRARY_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listAudioLibraryItems(): Promise<AudioLibraryItem[]> {
  try {
    const db = await openAudioDb();
    const list = await new Promise<AudioLibraryItem[]>((resolve, reject) => {
      const tx = db.transaction(LIBRARY_STORE, 'readonly');
      const req = tx.objectStore(LIBRARY_STORE).getAll();
      req.onsuccess = () => resolve((req.result as AudioLibraryItem[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  } catch {
    return [];
  }
}

export async function saveAudioLibraryItem(item: AudioLibraryItem): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(LIBRARY_STORE, 'readwrite');
      tx.objectStore(LIBRARY_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IndexedDB errors
  }
}

export async function deleteAudioLibraryItem(id: string): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(LIBRARY_STORE, 'readwrite');
      tx.objectStore(LIBRARY_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IndexedDB errors
  }
}

export async function saveVideoAudioBlob(
  workspaceKey: string,
  name: string,
  blob: Blob
): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE, 'readwrite');
      tx.objectStore(AUDIO_STORE).put({ name, blob }, normalizeKey(workspaceKey));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IndexedDB errors
  }
}

export async function loadVideoAudioBlob(
  workspaceKey: string
): Promise<{ name: string; blob: Blob } | null> {
  try {
    const db = await openAudioDb();
    const result = await new Promise<{ name: string; blob: Blob } | null>((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_STORE).get(normalizeKey(workspaceKey));
      req.onsuccess = () => {
        const val = req.result as { name?: string; blob?: Blob } | undefined;
        if (val && val.blob && val.name) resolve({ name: val.name, blob: val.blob });
        else resolve(null);
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function clearVideoAudioBlob(workspaceKey: string): Promise<void> {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE, 'readwrite');
      tx.objectStore(AUDIO_STORE).delete(normalizeKey(workspaceKey));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IndexedDB errors
  }
}
