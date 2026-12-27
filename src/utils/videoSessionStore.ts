import {
  AudioLoopMode,
  VideoAspectRatio,
  VideoExportFormat,
  VideoExportQuality,
  VideoFitMode,
  VideoTransition,
} from './videoEngine';

export interface PersistedVideoClip {
  clipId: string;
  photoId: string;
  fileName: string;
  duration: number;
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
  transition: VideoTransition;
  transitionDuration?: number;
  mediaFilter: 'all' | 'has-text' | 'unused';
  binTab: 'photos' | 'audio';
  pxPerSec: number;
  globalClipDur: number;
  currentTime: number;
  isMuted: boolean;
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
    const req = indexedDB.open(AUDIO_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(AUDIO_STORE)) {
        req.result.createObjectStore(AUDIO_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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
