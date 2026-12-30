import {
  AlbumImageInfo,
  AlbumLoadResult,
  ElectronAPI,
  GallerySyncMessage,
  ReorderImagesItem,
  SavedEditRecord,
  VideoSyncMessage,
  WorkspaceRecord,
} from '../types';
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
  getFileHandle?: (name: string, options?: { create?: boolean }) => Promise<FileSystemFileHandleLike>;
  removeEntry?: (name: string) => Promise<void>;
  queryPermission?: (opts: { mode: 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

const webBlobUrls = new Map<string, string>();
const webBlobs = new Map<string, Blob>();
const webBackupBlobs = new Map<string, Blob>();
const webFileHandles = new Map<string, FileSystemFileHandleLike>();
const webExportDirHandles = new Map<string, FileSystemDirectoryHandleLike>();
let currentWebAlbum: AlbumLoadResult | null = null;
let currentWebDirHandle: FileSystemDirectoryHandleLike | null = null;
let webGalleryChannel: BroadcastChannel | null = null;
function getWebGalleryChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!webGalleryChannel) {
    webGalleryChannel = new BroadcastChannel('hado-gallery-sync');
  }
  return webGalleryChannel;
}
let webVideoChannel: BroadcastChannel | null = null;
function getWebVideoChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!webVideoChannel) {
    webVideoChannel = new BroadcastChannel('hado-video-sync');
  }
  return webVideoChannel;
}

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
    currentWebDirHandle = dirHandle;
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
    addImagesToAlbum: async () => [],
    reorderImages: async (items: ReorderImagesItem[]) => {
      if (!currentWebAlbum) {
        return { ok: false, renamed: [], error: 'Chưa mở album để sắp xếp.' };
      }
      try {
        // CRITICAL: Read EVERY file's raw bytes into independent in-memory Blobs BEFORE
        // touching any file on disk! Otherwise, calling removeEntry() invalidates the
        // live File handle backing oldBlob and causes NotFoundError / empty files.
        const staged: Array<{
          item: ReorderImagesItem;
          newPath: string;
          memBlob: Blob | null;
          memBytes: Uint8Array | null;
          memBackup: Blob | null;
          mimeType: string;
          oldHandle?: FileSystemFileHandleLike;
          oldFileName: string;
          changed: boolean;
        }> = [];

        for (const item of items) {
          const oldImg = currentWebAlbum.images.find((i) => i.id === item.id);
          const oldFileName = oldImg?.fileName ?? item.filePath.split('/').pop() ?? item.newFileName;
          const newPath = `${currentWebAlbum.folderPath}/${item.newFileName}`;
          const changed = item.filePath !== newPath || oldFileName !== item.newFileName;

          const srcBlob = webBlobs.get(item.filePath);
          let memBytes: Uint8Array | null = null;
          let memBlob: Blob | null = null;
          let mimeType = 'image/jpeg';

          if (srcBlob) {
            mimeType = srcBlob.type || mimeType;
            if (changed) {
              const ab = await srcBlob.arrayBuffer();
              if (ab.byteLength === 0) {
                return {
                  ok: false,
                  renamed: [],
                  error: `File "${oldFileName}" đang trống hoặc không đọc được dữ liệu (0 byte). Đã huỷ đổi tên để tránh mất ảnh.`,
                };
              }
              memBytes = new Uint8Array(ab);
              memBlob = new Blob([ab], { type: mimeType });
            } else {
              memBlob = srcBlob;
            }
          } else if (changed) {
            return {
              ok: false,
              renamed: [],
              error: `Không tìm thấy dữ liệu ảnh "${oldFileName}" trong bộ nhớ.`,
            };
          }

          const srcBackup = webBackupBlobs.get(item.filePath);
          let memBackup: Blob | null = null;
          if (srcBackup) {
            if (changed) {
              const bab = await srcBackup.arrayBuffer();
              memBackup = new Blob([new Uint8Array(bab)], { type: srcBackup.type || mimeType });
            } else {
              memBackup = srcBackup;
            }
          }

          staged.push({
            item,
            newPath,
            memBlob,
            memBytes,
            memBackup,
            mimeType,
            oldHandle: webFileHandles.get(item.filePath),
            oldFileName,
            changed,
          });
        }

        // Write renamed files to disk folder if we have readwrite handle permission
        const canDiskRename = Boolean(
          currentWebDirHandle &&
            typeof currentWebDirHandle.getFileHandle === 'function' &&
            typeof currentWebDirHandle.removeEntry === 'function'
        );

        if (canDiskRename && currentWebDirHandle) {
          const toRename = staged.filter((s) => s.changed && s.memBytes);
          const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

          // Phase 1: write every changing file to a temp name and verify size > 0
          const tmpWritten: Array<{ s: (typeof staged)[number]; tmpName: string }> = [];
          try {
            for (let i = 0; i < toRename.length; i++) {
              const s = toRename[i];
              const tmpName = `.acs-ren-${stamp}-${i}-${s.item.newFileName}`;
              const fh = await currentWebDirHandle.getFileHandle!(tmpName, { create: true });
              const w = await fh.createWritable();
              await w.write(new Uint8Array(s.memBytes!));
              await w.close();
              const writtenFile = await fh.getFile();
              if (writtenFile.size !== s.memBytes!.byteLength) {
                throw new Error(`Ghi file tạm thất bại cho "${s.oldFileName}" (sai kích thước).`);
              }
              tmpWritten.push({ s, tmpName });
            }
          } catch (err) {
            // Clean up any temp files created before failure; originals are completely untouched!
            for (const { tmpName } of tmpWritten) {
              await currentWebDirHandle.removeEntry!(tmpName).catch(() => {});
            }
            return {
              ok: false,
              renamed: [],
              error: err instanceof Error ? err.message : String(err),
            };
          }

          // Phase 2: write final prefixed names from in-memory bytes and verify size BEFORE deleting anything
          const finalWritten: Array<{
            s: (typeof staged)[number];
            tmpName: string;
            finalHandle: FileSystemFileHandleLike;
          }> = [];
          // First delete old names only after Phase 1 backups are verified on disk
          for (const { s } of tmpWritten) {
            await currentWebDirHandle.removeEntry!(s.oldFileName).catch(() => {});
          }
          try {
            for (const { s, tmpName } of tmpWritten) {
              const fh = await currentWebDirHandle.getFileHandle!(s.item.newFileName, { create: true });
              const w = await fh.createWritable();
              await w.write(new Uint8Array(s.memBytes!));
              await w.close();
              const verified = await fh.getFile();
              if (verified.size !== s.memBytes!.byteLength) {
                throw new Error(`Ghi file mới thất bại cho "${s.item.newFileName}".`);
              }
              s.oldHandle = fh;
              finalWritten.push({ s, tmpName, finalHandle: fh });
            }
          } catch (err) {
            // Rollback failed final files only; keep temp files intact so user never loses data!
            return {
              ok: false,
              renamed: [],
              error: `Lỗi khi ghi file đổi tên (đã giữ file tạm .acs-ren-* để bảo vệ ảnh): ${
                err instanceof Error ? err.message : String(err)
              }`,
            };
          }

          // Phase 3: ONLY delete temp files after EVERY final file is written and verified!
          for (const { tmpName } of finalWritten) {
            await currentWebDirHandle.removeEntry!(tmpName).catch(() => {});
          }
        }

        // Collect old URLs to revoke AFTER new ones are registered
        const oldUrlsToRevoke: string[] = [];
        for (const s of staged) {
          if (s.changed) {
            const oldUrl = webBlobUrls.get(s.item.filePath);
            if (oldUrl) {
              oldUrlsToRevoke.push(oldUrl);
              webBlobUrls.delete(s.item.filePath);
            }
            const oldBKey = `__backup__:${s.item.filePath}`;
            const oldBUrl = webBlobUrls.get(oldBKey);
            if (oldBUrl) {
              oldUrlsToRevoke.push(oldBUrl);
              webBlobUrls.delete(oldBKey);
            }
            webBlobs.delete(s.item.filePath);
            webBackupBlobs.delete(s.item.filePath);
            webFileHandles.delete(s.item.filePath);
          }
        }

        const renamed: Array<{
          id: string;
          oldFilePath: string;
          newFilePath: string;
          newFileName: string;
        }> = [];
        for (const s of staged) {
          if (s.memBlob) registerVirtualFile(s.newPath, s.memBlob, false);
          if (s.memBackup) registerVirtualFile(s.newPath, s.memBackup, true);
          if (s.oldHandle) webFileHandles.set(s.newPath, s.oldHandle);
          renamed.push({
            id: s.item.id,
            oldFilePath: s.item.filePath,
            newFilePath: s.newPath,
            newFileName: s.item.newFileName,
          });
        }

        // Revoke old URLs on next tick so currently-mounted <img> tags swap cleanly without flicker
        window.setTimeout(() => {
          for (const u of oldUrlsToRevoke) URL.revokeObjectURL(u);
        }, 1000);

        // Update currentWebAlbum.images in new order
        const byId = new Map(currentWebAlbum.images.map((i) => [i.id, i]));
        currentWebAlbum.images = renamed
          .map((r) => {
            const prev = byId.get(r.id);
            if (!prev) return null;
            return { ...prev, filePath: r.newFilePath, fileName: r.newFileName };
          })
          .filter((x): x is AlbumImageInfo => x !== null);

        return { ok: true, renamed };
      } catch (err) {
        return {
          ok: false,
          renamed: [],
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    openGalleryWindow: async () => {
      const url = new URL(window.location.href);
      url.searchParams.set('gallery', '1');
      window.open(url.toString(), 'hado-album-gallery', 'width=1280,height=820');
    },
    sendGallerySync: (msg: GallerySyncMessage) => {
      getWebGalleryChannel()?.postMessage(msg);
    },
    onGallerySync: (cb: (msg: GallerySyncMessage) => void) => {
      const ch = getWebGalleryChannel();
      if (!ch) return () => {};
      const handler = (ev: MessageEvent<GallerySyncMessage>) => {
        cb(ev.data);
      };
      ch.addEventListener('message', handler);
      return () => ch.removeEventListener('message', handler);
    },
    openVideoWindow: async () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('gallery');
      url.searchParams.set('video', '1');
      window.open(url.toString(), 'hado-video-maker', 'width=1360,height=860');
    },
    sendVideoSync: (msg: VideoSyncMessage) => {
      getWebVideoChannel()?.postMessage(msg);
    },
    onVideoSync: (cb: (msg: VideoSyncMessage) => void) => {
      const ch = getWebVideoChannel();
      if (!ch) return () => {};
      const handler = (ev: MessageEvent<VideoSyncMessage>) => {
        cb(ev.data);
      };
      ch.addEventListener('message', handler);
      return () => ch.removeEventListener('message', handler);
    },
    addBrowserFilesToAlbum: async (files: File[]) => {
      if (!currentWebAlbum || !files || files.length === 0) return [];
      const existingNames = new Set(currentWebAlbum.images.map((i) => i.fileName.toLowerCase()));
      const added: AlbumImageInfo[] = [];

      for (const file of files) {
        if (!/\.(jpe?g|png|webp)$/i.test(file.name)) continue;
        const dotIdx = file.name.lastIndexOf('.');
        const base = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
        const ext = dotIdx > 0 ? file.name.slice(dotIdx).toLowerCase() : '.jpg';

        let candidate = file.name;
        let counter = 1;
        while (existingNames.has(candidate.toLowerCase())) {
          candidate = `${base} (${counter})${ext}`;
          counter += 1;
        }
        existingNames.add(candidate.toLowerCase());

        const virtualPath = `${currentWebAlbum.folderPath}/${candidate}`;
        registerVirtualFile(virtualPath, file);

        // If we have readwrite folder permission on disk, write the new file straight into the album folder!
        if (currentWebDirHandle && typeof currentWebDirHandle.getFileHandle === 'function') {
          try {
            const fh = await currentWebDirHandle.getFileHandle(candidate, { create: true });
            const writable = await fh.createWritable();
            await writable.write(file);
            await writable.close();
            webFileHandles.set(virtualPath, fh);
          } catch {
            // keep virtual blob even if disk write was denied
          }
        }

        const info: AlbumImageInfo = {
          id: `web-add-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${candidate}`,
          filePath: virtualPath,
          fileName: candidate,
          ext,
          sizeBytes: file.size,
          modifiedMs: file.lastModified || Date.now(),
        };
        currentWebAlbum.images.push(info);
        added.push(info);
      }

      return added;
    },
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
    chooseExportFolder: async () => {
      const winAny = window as unknown as {
        showDirectoryPicker?: (opts: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandleLike>;
      };
      if (typeof winAny.showDirectoryPicker !== 'function') {
        throw new Error('Trình duyệt này không hỗ trợ chọn thư mục lưu trực tiếp. Hãy dùng Chrome hoặc Edge.');
      }
      try {
        const dirHandle = await winAny.showDirectoryPicker({ mode: 'readwrite' });
        const key = `web-export://${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        webExportDirHandles.set(key, dirHandle);
        return { folderPath: key, folderName: dirHandle.name };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
        throw err;
      }
    },
    saveImageCopy: async (req) => {
      try {
        const dirHandle = webExportDirHandles.get(req.targetDir);
        if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') {
          return { ok: false, error: 'Chưa chọn thư mục lưu hợp lệ.' };
        }
        const safeName = req.fileName.replace(/[\\/]/g, '_');
        let outBytes: Uint8Array;
        const hasAnyEdit =
          (Array.isArray(req.layers) && req.layers.length > 0) ||
          Boolean(req.adjustments) ||
          Boolean(req.transform);

        if (!req.data) {
          const srcBlob = webBlobs.get(req.sourceFilePath);
          if (!srcBlob) {
            return { ok: false, error: `Không tìm thấy dữ liệu ảnh gốc ${req.fileName}.` };
          }
          outBytes = new Uint8Array(await srcBlob.arrayBuffer());
        } else {
          const embedEditable = req.keepEditableBackup !== false;
          const flatBytes = new Uint8Array(req.data);
          const mimeType = req.mimeType || 'image/jpeg';

          let cleanOriginal: Uint8Array | null = null;
          if (embedEditable) {
            if (webBackupBlobs.has(req.sourceFilePath)) {
              cleanOriginal = new Uint8Array(await webBackupBlobs.get(req.sourceFilePath)!.arrayBuffer());
            } else if (webBlobs.has(req.sourceFilePath)) {
              const existing = new Uint8Array(await webBlobs.get(req.sourceFilePath)!.arrayBuffer());
              cleanOriginal = getCleanOriginalBytes(existing);
            }
          }

          outBytes =
            embedEditable && cleanOriginal && hasAnyEdit
              ? packEmbeddedEdit(
                  flatBytes,
                  cleanOriginal,
                  mimeType,
                  Array.isArray(req.layers) ? req.layers : [],
                  req.adjustments,
                  req.transform
                )
              : flatBytes;
        }

        const fileHandle = await dirHandle.getFileHandle(safeName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(new Uint8Array(outBytes));
        await writable.close();

        return {
          ok: true,
          modifiedMs: Date.now(),
          sizeBytes: outBytes.byteLength,
          hasSessionBackup: req.keepEditableBackup !== false && hasAnyEdit,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    deleteImageFile: async (filePath: string) => {
      try {
        const img = currentWebAlbum?.images.find((i) => i.filePath === filePath);
        if (img && currentWebDirHandle && typeof currentWebDirHandle.removeEntry === 'function') {
          await currentWebDirHandle.removeEntry(img.fileName);
        }
        const url = webBlobUrls.get(filePath);
        if (url) {
          URL.revokeObjectURL(url);
          webBlobUrls.delete(filePath);
        }
        const backupKey = `__backup__:${filePath}`;
        const backupUrl = webBlobUrls.get(backupKey);
        if (backupUrl) {
          URL.revokeObjectURL(backupUrl);
          webBlobUrls.delete(backupKey);
        }
        webBlobs.delete(filePath);
        webBackupBlobs.delete(filePath);
        webFileHandles.delete(filePath);
        if (currentWebAlbum) {
          currentWebAlbum.images = currentWebAlbum.images.filter((i) => i.filePath !== filePath);
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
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
      const existingList = readWebWorkspaces();
      const prev = existingList.find((item) => item.id === ws.id);
      const merged = {
        ...ws,
        previewThumbs:
          Array.isArray(ws.previewThumbs) && ws.previewThumbs.length > 0
            ? ws.previewThumbs
            : prev?.previewThumbs ?? [],
      };
      const rest = existingList.filter((item) => item.id !== ws.id);
      writeWebWorkspaces([merged, ...rest].slice(0, 20));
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
