import { AlbumImageInfo, AlbumLoadResult, ElectronAPI, SavedEditRecord, WorkspaceRecord } from '../types';
import { extractEmbeddedEdit, getCleanOriginalBytes, packEmbeddedEdit } from './acsContainer';
import { RECOMMENDED_VI_FONTS } from './defaults';

// Browser shim for `http://localhost:5173` preview.
// In Chrome / Edge, supports REAL direct saving to local files via the
// File System Access API (`showDirectoryPicker`) AND persists directory handles
// in IndexedDB so clicking a Workspace card reopens the exact folder immediately!
// Completely inactive inside the Electron desktop app.

interface FileSystemWritableLike {
  write: (data: Blob | Uint8Array) => Promise<void>;
  close: () => Promise<void>;
}

interface FileSystemFileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<FileSystemWritableLike>;
}

interface FileSystemDirectoryHandleLike {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<FileSystemFileHandleLike | FileSystemDirectoryHandleLike>;
  queryPermission?: (opts: { mode: 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

const webBlobUrls = new Map<string, string>();
const webBlobs = new Map<string, Blob>();
const webBackupBlobs = new Map<string, Blob>();
const webFileHandles = new Map<string, FileSystemFileHandleLike>();
let currentWebAlbum: AlbumLoadResult | null = null;

const WEB_WORKSPACES_KEY = 'hado:workspaces:v1';
const IDB_NAME = 'hado-album-handles';
const IDB_STORE = 'handles';

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveDirHandle(key: string, handle: FileSystemDirectoryHandleLike): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore IndexedDB errors
  }
}

async function loadDirHandle(key: string): Promise<FileSystemDirectoryHandleLike | null> {
  try {
    const db = await openHandlesDb();
    const res = await new Promise<FileSystemDirectoryHandleLike | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandleLike) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

async function deleteDirHandle(key: string): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}

function readWebWorkspaces(): WorkspaceRecord[] {
  try {
    const raw = localStorage.getItem(WEB_WORKSPACES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Automatically strip old demo workspace entries if present
    return parsed.filter((w) => w && w.folderPath !== 'web://demo-album');
  } catch {
    return [];
  }
}

function writeWebWorkspaces(list: WorkspaceRecord[]) {
  try {
    localStorage.setItem(WEB_WORKSPACES_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export function isWebPreviewMode(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window as { __ACS_WEB_DEMO__?: boolean }).__ACS_WEB_DEMO__ === true
  );
}

export function resolveWebImageUrl(filePath: string, preferBackup: boolean): string | null {
  if (preferBackup && webBackupBlobs.has(filePath)) {
    const key = `__backup__:${filePath}`;
    if (!webBlobUrls.has(key)) {
      webBlobUrls.set(key, URL.createObjectURL(webBackupBlobs.get(filePath)!));
    }
    return webBlobUrls.get(key)!;
  }
  return webBlobUrls.get(filePath) ?? null;
}

function registerVirtualFile(filePath: string, blob: Blob, isBackup = false) {
  if (isBackup) {
    webBackupBlobs.set(filePath, blob);
    const key = `__backup__:${filePath}`;
    const prev = webBlobUrls.get(key);
    if (prev) URL.revokeObjectURL(prev);
    webBlobUrls.set(key, URL.createObjectURL(blob));
    return;
  }
  webBlobs.set(filePath, blob);
  const prev = webBlobUrls.get(filePath);
  if (prev) URL.revokeObjectURL(prev);
  webBlobUrls.set(filePath, URL.createObjectURL(blob));
}

function clearWebCaches() {
  for (const url of webBlobUrls.values()) {
    URL.revokeObjectURL(url);
  }
  webBlobUrls.clear();
  webBlobs.clear();
  webBackupBlobs.clear();
  webFileHandles.clear();
}

async function loadFilesIntoAlbum(
  folderName: string,
  entries: Array<{ file: File; handle?: FileSystemFileHandleLike }>
): Promise<AlbumLoadResult | null> {
  const valid = entries.filter((e) => /\.(jpe?g|png|webp)$/i.test(e.file.name));
  if (valid.length === 0) return null;

  clearWebCaches();
  valid.sort((a, b) =>
    a.file.name.localeCompare(b.file.name, 'vi', { numeric: true, sensitivity: 'base' })
  );

  const images: AlbumImageInfo[] = [];
  const savedEdits: Record<string, SavedEditRecord> = {};

  for (let idx = 0; idx < valid.length; idx++) {
    const { file, handle } = valid[idx];
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    const virtualPath = `web://${folderName}/${file.name}`;
    registerVirtualFile(virtualPath, file);
    if (handle) {
      webFileHandles.set(virtualPath, handle);
    }

    // Read embedded ACSLAYR1 trailer so reopening restores editable layers + color grading!
    try {
      const ab = await file.arrayBuffer();
      const parsed = extractEmbeddedEdit(new Uint8Array(ab));
      if (parsed.hasEmbeddedEdit && parsed.meta) {
        const mimeType = file.type || parsed.meta.mimeType || 'image/jpeg';
        const origBlob = new Blob([new Uint8Array(parsed.originalBytes)], { type: mimeType });
        registerVirtualFile(virtualPath, origBlob, true);
        savedEdits[file.name.toLowerCase()] = {
          fileName: file.name,
          layers: parsed.meta.layers,
          adjustments: parsed.meta.adjustments,
          transform: parsed.meta.transform,
          savedAtMs: parsed.meta.savedAtMs || Date.now(),
          hasBackup: true,
        };
      }
    } catch {
      // ignore trailer parse errors
    }

    images.push({
      id: `web-${idx}-${file.name}`,
      filePath: virtualPath,
      fileName: file.name,
      ext,
      sizeBytes: file.size,
      modifiedMs: file.lastModified,
    });
  }

  currentWebAlbum = {
    folderPath: `web://${folderName}`,
    folderName,
    images,
    savedEdits,
  };
  return currentWebAlbum;
}

async function readDirectoryHandle(
  dirHandle: FileSystemDirectoryHandleLike
): Promise<AlbumLoadResult | null> {
  const entries: Array<{ file: File; handle: FileSystemFileHandleLike }> = [];
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file' && /\.(jpe?g|png|webp)$/i.test(entry.name)) {
      const file = await entry.getFile();
      entries.push({ file, handle: entry });
    }
  }
  const result = await loadFilesIntoAlbum(dirHandle.name, entries);
  if (result) {
    await saveDirHandle(result.folderPath.toLowerCase(), dirHandle);
  }
  return result;
}

async function pickLocalImagesInBrowser(): Promise<AlbumLoadResult | null> {
  const winAny = window as unknown as {
    showDirectoryPicker?: (opts: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandleLike>;
  };

  if (typeof winAny.showDirectoryPicker === 'function') {
    try {
      const dirHandle = await winAny.showDirectoryPicker({ mode: 'readwrite' });
      return readDirectoryHandle(dirHandle);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
    }
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/jpeg,image/png,image/webp';
    input.setAttribute('webkitdirectory', '');

    let settled = false;
    const finish = (val: AlbumLoadResult | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) {
        finish(null);
        return;
      }
      const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const folderName = firstRel.split('/')[0] || 'Web Album';
      const result = await loadFilesIntoAlbum(
        folderName,
        files.map((file) => ({ file }))
      );
      finish(result);
    };

    input.oncancel = () => finish(null);
    input.click();
  });
}

async function writeToDiskIfHandleExists(filePath: string, bytes: Uint8Array): Promise<void> {
  const handle = webFileHandles.get(filePath);
  if (!handle) return;
  const writable = await handle.createWritable();
  await writable.write(new Uint8Array(bytes));
  await writable.close();
}

export function installWebFallbackIfNeeded(): void {
  if (typeof window === 'undefined' || window.electronAPI) return;

  (window as { __ACS_WEB_DEMO__?: boolean }).__ACS_WEB_DEMO__ = true;

  const shim: ElectronAPI = {
    openAlbumDialog: () => pickLocalImagesInBrowser(),
    loadAlbumFolder: async (folderPath: string) => {
      // Restore persisted FileSystemDirectoryHandle directly from IndexedDB!
      const handle = await loadDirHandle(folderPath.toLowerCase());
      if (handle) {
        try {
          let perm = handle.queryPermission
            ? await handle.queryPermission({ mode: 'readwrite' })
            : 'granted';
          if (perm !== 'granted' && handle.requestPermission) {
            perm = await handle.requestPermission({ mode: 'readwrite' });
          }
          if (perm === 'granted') {
            return await readDirectoryHandle(handle);
          }
        } catch {
          return null;
        }
      }
      return null;
    },
    getInitialAlbumFolder: async () => null,
    getSystemFonts: async () => [...RECOMMENDED_VI_FONTS],
    saveImageDirect: async (req) => {
      try {
        const embedEditable = req.keepEditableBackup !== false;
        const flatBytes = new Uint8Array(req.data);

        let cleanOriginal: Uint8Array | null = null;
        if (webBackupBlobs.has(req.filePath)) {
          cleanOriginal = new Uint8Array(await webBackupBlobs.get(req.filePath)!.arrayBuffer());
        } else if (webBlobs.has(req.filePath)) {
          const existing = new Uint8Array(await webBlobs.get(req.filePath)!.arrayBuffer());
          cleanOriginal = getCleanOriginalBytes(existing);
          registerVirtualFile(
            req.filePath,
            new Blob([new Uint8Array(cleanOriginal)], { type: req.mimeType }),
            true
          );
        }

        const hasAnyEdit =
          (Array.isArray(req.layers) && req.layers.length > 0) ||
          Boolean(req.adjustments) ||
          Boolean(req.transform);
        const finalBytes =
          embedEditable && cleanOriginal && hasAnyEdit
            ? packEmbeddedEdit(
                flatBytes,
                cleanOriginal,
                req.mimeType,
                Array.isArray(req.layers) ? req.layers : [],
                req.adjustments,
                req.transform
              )
            : flatBytes;

        await writeToDiskIfHandleExists(req.filePath, finalBytes);

        const outBlob = new Blob([new Uint8Array(finalBytes)], { type: req.mimeType });
        registerVirtualFile(req.filePath, outBlob, false);

        return {
          ok: true,
          modifiedMs: Date.now(),
          sizeBytes: outBlob.size,
          hasSessionBackup: embedEditable && hasAnyEdit,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    restoreOriginalImage: async (filePath) => {
      try {
        let origBytes: Uint8Array | null = null;
        let mimeType = 'image/jpeg';

        if (webBackupBlobs.has(filePath)) {
          const b = webBackupBlobs.get(filePath)!;
          mimeType = b.type || mimeType;
          origBytes = new Uint8Array(await b.arrayBuffer());
        } else if (webBlobs.has(filePath)) {
          const b = webBlobs.get(filePath)!;
          mimeType = b.type || mimeType;
          const parsed = extractEmbeddedEdit(new Uint8Array(await b.arrayBuffer()));
          if (parsed.hasEmbeddedEdit) origBytes = parsed.originalBytes;
        }

        if (!origBytes) {
          return { ok: false, error: 'Ảnh này không có dữ liệu bản gốc để khôi phục.' };
        }

        await writeToDiskIfHandleExists(filePath, origBytes);
        registerVirtualFile(filePath, new Blob([new Uint8Array(origBytes)], { type: mimeType }), false);
        webBackupBlobs.delete(filePath);
        return {
          ok: true,
          modifiedMs: Date.now(),
          sizeBytes: origBytes.byteLength,
          hasSessionBackup: false,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    readImageBytes: async (filePath, preferBackup) => {
      const blob =
        preferBackup && webBackupBlobs.has(filePath)
          ? webBackupBlobs.get(filePath)!
          : webBlobs.get(filePath);
      if (!blob) return null;
      const ab = await blob.arrayBuffer();
      const rawBytes = new Uint8Array(ab);
      if (preferBackup) {
        return {
          bytes: getCleanOriginalBytes(rawBytes),
          mimeType: blob.type || 'image/jpeg',
        };
      }
      return { bytes: rawBytes, mimeType: blob.type || 'image/jpeg' };
    },
    revealInExplorer: async () => {},
    getAlbumHistoryInfo: async () => ({ fileCount: webBackupBlobs.size, totalBytes: 0 }),
    clearAlbumHistory: async () => {
      webBackupBlobs.clear();
      return { ok: true };
    },
    listWorkspaces: async () => {
      return readWebWorkspaces().sort((a, b) => b.lastOpenedMs - a.lastOpenedMs);
    },
    saveWorkspace: async (ws) => {
      const list = readWebWorkspaces().filter((item) => item.id !== ws.id);
      writeWebWorkspaces([ws, ...list].slice(0, 20));
    },
    removeWorkspace: async (id) => {
      await deleteDirHandle(id);
      writeWebWorkspaces(readWebWorkspaces().filter((item) => item.id !== id));
    },
    setWindowTitle: (title: string) => {
      document.title = title;
    },
    confirmCloseReady: () => {},
    onRequestClose: () => () => {},
    getPathForFile: () => '',
    inspectPath: async () => ({ exists: false, isDirectory: false, folderPath: '' }),
    getUpdateStatus: async () => ({
      state: 'dev',
      currentVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.0',
      message: 'Đang xem thử trên trình duyệt — tính năng tự cập nhật chạy trên bản cài đặt Windows.',
    }),
    checkForUpdates: async () => ({
      state: 'dev',
      currentVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.0',
      message: 'Đang xem thử trên trình duyệt — hãy mở bản cài đặt Windows để kiểm tra cập nhật.',
      manual: true,
    }),
    downloadUpdate: async () => ({ ok: false, error: 'Chỉ hỗ trợ trên ứng dụng Windows.' }),
    installUpdate: async () => {},
    openReleasesPage: async () => {
      window.open('https://github.com/dreamboyhdd/hado-album-caption/releases', '_blank', 'noopener');
    },
    onUpdateStatus: () => () => {},
  };

  window.electronAPI = shim;
}
