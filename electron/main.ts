import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  protocol,
  shell,
} from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as os from 'os';
import * as crypto from 'crypto';
import { execFile } from 'child_process';
import { pathToFileURL } from 'url';
import { autoUpdater, type ProgressInfo, type UpdateInfo } from 'electron-updater';
import {
  ACS_FOOTER_SIZE,
  ACS_MAGIC,
  type AlbumDraftEntry,
  atomicCopyFileDurable,
  atomicWriteFileDurable,
  clearReorderJournal,
  DurableDraftStore,
  DurableLogger,
  DurableSettingsStore,
  DurableWorkspaceStore,
  type FullBackupBundle,
  isValidImageMagic,
  readJsonDurableWithBackup,
  scanAndCleanAlbumCrashArtifacts,
  validateEmbeddedImageBuffer,
  verifyJsonFile,
  writeReorderJournal,
} from './durableStorage';

const GITHUB_RELEASES_URL = 'https://github.com/dreamboyhdd/hado-album-caption/releases';

type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'dev';

interface UpdateStatusInfo {
  state: UpdateState;
  currentVersion: string;
  availableVersion?: string;
  progressPercent?: number;
  bytesPerSecond?: number;
  transferredBytes?: number;
  totalBytes?: number;
  message?: string;
  releaseNotes?: string;
  manual?: boolean;
}

const SUPPORTED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

let mainWindow: BrowserWindow | null = null;
let galleryWindow: BrowserWindow | null = null;
let videoWindow: BrowserWindow | null = null;
let currentAlbumDir: string | null = null;
let allowClose = false;
let isManualUpdateCheck = false;
let updateCheckInterval: NodeJS.Timeout | null = null;
let currentUpdateStatus: UpdateStatusInfo = {
  state: app.isPackaged ? 'idle' : 'dev',
  currentVersion: app.getVersion(),
  message: app.isPackaged ? undefined : 'Chế độ phát triển (không kiểm tra tự động)',
};

function emitUpdateStatus(patch: Partial<UpdateStatusInfo>) {
  currentUpdateStatus = {
    ...currentUpdateStatus,
    ...patch,
    currentVersion: app.getVersion(),
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:status', currentUpdateStatus);
  }
}

function formatReleaseNotes(notes: UpdateInfo['releaseNotes']): string | undefined {
  if (!notes) return undefined;
  const raw = Array.isArray(notes)
    ? notes.map((n) => n.note ?? '').filter(Boolean).join('\n')
    : String(notes);
  const plain = raw.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  return plain ? plain.slice(0, 260) : undefined;
}

function setupAutoUpdater() {
  if (!app.isPackaged) {
    currentUpdateStatus = {
      state: 'dev',
      currentVersion: app.getVersion(),
      message: 'Đang chạy bản dev — tính năng tự cập nhật hoạt động trên bản cài đặt.',
    };
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.autoRunAppAfterInstall = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => {
    emitUpdateStatus({
      state: 'checking',
      message: 'Đang kiểm tra bản cập nhật mới…',
      manual: isManualUpdateCheck,
    });
  });

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    emitUpdateStatus({
      state: 'available',
      availableVersion: info.version,
      releaseNotes: formatReleaseNotes(info.releaseNotes),
      progressPercent: 0,
      message: `Có bản mới v${info.version} — đang chuẩn bị tải…`,
      manual: isManualUpdateCheck,
    });
  });

  autoUpdater.on('update-not-available', (info: UpdateInfo) => {
    emitUpdateStatus({
      state: 'not-available',
      availableVersion: info.version,
      progressPercent: undefined,
      message: `Đang dùng phiên bản mới nhất (v${app.getVersion()}).`,
      manual: isManualUpdateCheck,
    });
    isManualUpdateCheck = false;
  });

  autoUpdater.on('download-progress', (p: ProgressInfo) => {
    emitUpdateStatus({
      state: 'downloading',
      progressPercent: Math.max(0, Math.min(100, Math.round(p.percent))),
      bytesPerSecond: p.bytesPerSecond,
      transferredBytes: p.transferred,
      totalBytes: p.total,
      message: `Đang tải bản cập nhật v${currentUpdateStatus.availableVersion ?? ''} (${Math.round(p.percent)}%)…`,
    });
  });

  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    emitUpdateStatus({
      state: 'downloaded',
      availableVersion: info.version,
      releaseNotes: formatReleaseNotes(info.releaseNotes),
      progressPercent: 100,
      message: `Đã tải xong v${info.version} — sẵn sàng khởi động lại để cập nhật.`,
      manual: true,
    });
    isManualUpdateCheck = false;
  });

  autoUpdater.on('error', (err: Error) => {
    const rawMsg = err?.message || String(err);
    const friendly = rawMsg.includes('404')
      ? 'Chưa có bản phát hành (Release) nào trên GitHub.'
      : rawMsg.includes('ENOTFOUND') || rawMsg.includes('ERR_INTERNET_DISCONNECTED')
        ? 'Không kết nối được mạng để kiểm tra cập nhật.'
        : `Không kiểm tra được cập nhật: ${rawMsg.slice(0, 140)}`;
    emitUpdateStatus({
      state: 'error',
      message: friendly,
      manual: isManualUpdateCheck,
    });
    getLogger().log('ERROR', 'auto-updater', rawMsg.slice(0, 300));
    isManualUpdateCheck = false;
  });

  // Silent initial check after startup + periodic check every 4 hours
  setTimeout(() => {
    isManualUpdateCheck = false;
    autoUpdater.checkForUpdates().catch(() => {});
  }, 4500);

  if (updateCheckInterval) clearInterval(updateCheckInterval);
  updateCheckInterval = setInterval(() => {
    isManualUpdateCheck = false;
    autoUpdater.checkForUpdates().catch(() => {});
  }, 4 * 60 * 60 * 1000);
}

interface PersistedEditEntry {
  fileName: string;
  backupFileName: string;
  layers: unknown[];
  savedAtMs: number;
}

interface PersistedProject {
  folderPath: string;
  updatedAtMs: number;
  items: Record<string, PersistedEditEntry>;
}

// Persistent backups stored cleanly inside app userData so users can reopen an album
// even weeks later and still edit/move/delete text layers without double-baking!
const sessionBackups = new Map<string, string>(); // normalized filePath -> backupPath

let workspaceStoreInstance: DurableWorkspaceStore | null = null;
function getWorkspaceStore(): DurableWorkspaceStore {
  if (!workspaceStoreInstance) {
    workspaceStoreInstance = new DurableWorkspaceStore(app.getPath('userData'));
  }
  return workspaceStoreInstance;
}

let draftStoreInstance: DurableDraftStore | null = null;
function getDraftStore(): DurableDraftStore {
  if (!draftStoreInstance) {
    draftStoreInstance = new DurableDraftStore(app.getPath('userData'));
  }
  return draftStoreInstance;
}

let settingsStoreInstance: DurableSettingsStore | null = null;
function getSettingsStore(): DurableSettingsStore {
  if (!settingsStoreInstance) {
    settingsStoreInstance = new DurableSettingsStore(app.getPath('userData'));
  }
  return settingsStoreInstance;
}

let loggerInstance: DurableLogger | null = null;
function getLogger(): DurableLogger {
  if (!loggerInstance) {
    loggerInstance = new DurableLogger(app.getPath('userData'));
  }
  return loggerInstance;
}

interface EmbeddedMeta {
  v: 1;
  mimeType: string;
  savedAtMs: number;
  layers: unknown[];
  adjustments?: unknown;
  transform?: unknown;
}

function parseEmbeddedFooterFromBuffer(buf: Buffer): {
  hasEmbedded: boolean;
  meta: EmbeddedMeta | null;
  originalBytes: Buffer;
} {
  if (buf.length <= ACS_FOOTER_SIZE + 16) {
    return { hasEmbedded: false, meta: null, originalBytes: buf };
  }
  const magic = buf.subarray(buf.length - 8).toString('ascii');
  if (magic !== ACS_MAGIC) {
    return { hasEmbedded: false, meta: null, originalBytes: buf };
  }
  const metaLen = buf.readUInt32LE(buf.length - ACS_FOOTER_SIZE);
  const origLen = buf.readUInt32LE(buf.length - ACS_FOOTER_SIZE + 4);
  if (
    metaLen === 0 ||
    origLen === 0 ||
    metaLen > 10 * 1024 * 1024 ||
    metaLen + origLen + ACS_FOOTER_SIZE >= buf.length
  ) {
    return { hasEmbedded: false, meta: null, originalBytes: buf };
  }
  const origStart = buf.length - ACS_FOOTER_SIZE - origLen;
  const metaStart = origStart - metaLen;
  try {
    const parsed = JSON.parse(buf.subarray(metaStart, origStart).toString('utf-8')) as EmbeddedMeta;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.layers)) {
      return { hasEmbedded: false, meta: null, originalBytes: buf };
    }
    return {
      hasEmbedded: true,
      meta: parsed,
      originalBytes: Buffer.from(buf.subarray(origStart, origStart + origLen)),
    };
  } catch {
    return { hasEmbedded: false, meta: null, originalBytes: buf };
  }
}

async function readEmbeddedMetaFast(filePath: string): Promise<EmbeddedMeta | null> {
  let fh: fsp.FileHandle | null = null;
  try {
    fh = await fsp.open(filePath, 'r');
    const st = await fh.stat();
    if (st.size <= ACS_FOOTER_SIZE + 16) return null;
    const footer = Buffer.allocUnsafe(ACS_FOOTER_SIZE);
    await fh.read(footer, 0, ACS_FOOTER_SIZE, st.size - ACS_FOOTER_SIZE);
    if (footer.subarray(8, 16).toString('ascii') !== ACS_MAGIC) return null;
    const metaLen = footer.readUInt32LE(0);
    const origLen = footer.readUInt32LE(4);
    if (
      metaLen === 0 ||
      origLen === 0 ||
      metaLen > 10 * 1024 * 1024 ||
      metaLen + origLen + ACS_FOOTER_SIZE >= st.size
    ) {
      return null;
    }
    const metaStart = st.size - ACS_FOOTER_SIZE - origLen - metaLen;
    const metaBuf = Buffer.allocUnsafe(metaLen);
    await fh.read(metaBuf, 0, metaLen, metaStart);
    const parsed = JSON.parse(metaBuf.toString('utf-8')) as EmbeddedMeta;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.layers)) return null;
    return parsed;
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => {});
  }
}

function packEmbeddedBuffer(
  flattenedBytes: Buffer,
  cleanOriginalBytes: Buffer,
  mimeType: string,
  layers: unknown[],
  adjustments?: unknown,
  transform?: unknown
): Buffer {
  const meta: EmbeddedMeta = {
    v: 1,
    mimeType,
    savedAtMs: Date.now(),
    layers,
    adjustments,
    transform,
  };
  const metaBuf = Buffer.from(JSON.stringify(meta), 'utf-8');
  const footer = Buffer.allocUnsafe(ACS_FOOTER_SIZE);
  footer.writeUInt32LE(metaBuf.length, 0);
  footer.writeUInt32LE(cleanOriginalBytes.length, 4);
  footer.write(ACS_MAGIC, 8, 8, 'ascii');
  return Buffer.concat([flattenedBytes, metaBuf, cleanOriginalBytes, footer]);
}

function getAlbumHistoryDir(folderPath: string): string {
  const hash = crypto.createHash('sha1').update(normalizeKey(folderPath)).digest('hex').slice(0, 16);
  return path.join(app.getPath('userData'), 'album-history', hash);
}

function getAlbumOriginalsDir(folderPath: string): string {
  return path.join(getAlbumHistoryDir(folderPath), 'originals');
}

function getAlbumProjectPath(folderPath: string): string {
  return path.join(getAlbumHistoryDir(folderPath), 'project.json');
}

async function readPersistedProject(folderPath: string): Promise<PersistedProject | null> {
  const target = getAlbumProjectPath(folderPath);
  const { data } = await readJsonDurableWithBackup<PersistedProject>(
    target,
    `${target}.bak`,
    (v): v is PersistedProject =>
      Boolean(v && typeof v === 'object' && typeof (v as PersistedProject).items === 'object')
  );
  return data;
}

async function writePersistedProject(folderPath: string, project: PersistedProject): Promise<void> {
  const target = getAlbumProjectPath(folderPath);
  await atomicWriteFileDurable(target, JSON.stringify(project), {
    tmpPrefix: '.proj-tmp',
    backupPath: `${target}.bak`,
    verifyFile: verifyJsonFile,
  });
}

// Temp session-only fallback if user disables persistent backup
let sessionBackupDir: string | null = null;

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'album-img',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

function normalizeKey(filePath: string): string {
  return path.resolve(filePath).toLowerCase();
}

function getBackupDir(albumDir?: string | null, persistent = true): string {
  if (persistent && albumDir) {
    const dir = getAlbumOriginalsDir(albumDir);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  if (!sessionBackupDir) {
    const id = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    sessionBackupDir = path.join(os.tmpdir(), 'album-caption-studio-backups', id);
    fs.mkdirSync(sessionBackupDir, { recursive: true });
  }
  return sessionBackupDir;
}

async function clearSessionBackups(): Promise<void> {
  sessionBackups.clear();
  if (sessionBackupDir) {
    const dir = sessionBackupDir;
    sessionBackupDir = null;
    try {
      await fsp.rm(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  }
}

function isInsideDir(targetPath: string, rootDir: string): boolean {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedRoot = path.resolve(rootDir);
  if (process.platform === 'win32') {
    const t = resolvedTarget.toLowerCase();
    const r = resolvedRoot.toLowerCase();
    return t === r || t.startsWith(r + path.sep);
  }
  return resolvedTarget === resolvedRoot || resolvedTarget.startsWith(resolvedRoot + path.sep);
}

function naturalSortCompare(a: string, b: string): number {
  return a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
}

function makeFileId(filePath: string): string {
  return crypto.createHash('sha1').update(normalizeKey(filePath)).digest('hex').slice(0, 16);
}

async function scanAlbumFolder(folderPath: string) {
  const resolved = path.resolve(folderPath);
  const stat = await fsp.stat(resolved);
  if (!stat.isDirectory()) return null;

  const entries = await fsp.readdir(resolved, { withFileTypes: true });
  const images = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) continue;
    const fullPath = path.join(resolved, entry.name);
    try {
      const fstat = await fsp.stat(fullPath);
      images.push({
        id: makeFileId(fullPath),
        filePath: fullPath,
        fileName: entry.name,
        ext,
        sizeBytes: fstat.size,
        modifiedMs: fstat.mtimeMs,
      });
    } catch {
      // skip unreadable file
    }
  }

  images.sort((a, b) => naturalSortCompare(a.fileName, b.fileName));

  // Scan for leftover crash temp files, interrupted reorder journals, or 0-byte/corrupt images
  const crashReport = await scanAndCleanAlbumCrashArtifacts(
    resolved,
    images.map((im) => im.filePath)
  );
  if (
    crashReport.corruptImageFiles.length > 0 ||
    crashReport.removedTempFiles.length > 0 ||
    crashReport.recoveredReorderFiles.length > 0
  ) {
    getLogger().log(
      crashReport.corruptImageFiles.length > 0 ? 'WARN' : 'INFO',
      'album-scan',
      `Folder="${resolved}" corrupt=${crashReport.corruptImageFiles.length} tmpRemoved=${crashReport.removedTempFiles.length} reorderRecovered=${crashReport.recoveredReorderFiles.length}`
    );
  }

  // Clear temp session backups when switching to a different folder, then restore any persisted backups
  if (!currentAlbumDir || normalizeKey(currentAlbumDir) !== normalizeKey(resolved)) {
    await clearSessionBackups();
  }
  currentAlbumDir = resolved;

  const project = await readPersistedProject(resolved);
  const savedEdits: Record<
    string,
    {
      fileName: string;
      layers: unknown[];
      adjustments?: unknown;
      transform?: unknown;
      savedAtMs: number;
      hasBackup: boolean;
    }
  > = {};
  const origDir = getAlbumOriginalsDir(resolved);

  for (const img of images) {
    // Priority 1: self-contained editable layers + color + crop/rotate embedded directly inside the image file!
    const embedded = await readEmbeddedMetaFast(img.filePath);
    if (embedded) {
      savedEdits[img.fileName.toLowerCase()] = {
        fileName: img.fileName,
        layers: embedded.layers,
        adjustments: embedded.adjustments,
        transform: embedded.transform,
        savedAtMs: embedded.savedAtMs || Date.now(),
        hasBackup: true,
      };
      continue;
    }

    // Priority 2: legacy AppData backup (if saved before embedded container support)
    if (project) {
      const entry = project.items[img.fileName.toLowerCase()];
      if (!entry) continue;
      const backupPath = path.join(origDir, entry.backupFileName);
      if (fs.existsSync(backupPath)) {
        sessionBackups.set(normalizeKey(img.filePath), backupPath);
        savedEdits[img.fileName.toLowerCase()] = {
          fileName: img.fileName,
          layers: Array.isArray(entry.layers) ? entry.layers : [],
          savedAtMs: entry.savedAtMs || Date.now(),
          hasBackup: true,
        };
      }
    }
  }

  const draftRecord = await getDraftStore().load(resolved);
  const savedDrafts = draftRecord?.items ?? {};

  let folderCreatedMs: number | undefined;
  try {
    const dirStat = await fsp.stat(resolved);
    const created = dirStat.birthtimeMs || dirStat.mtimeMs;
    if (Number.isFinite(created) && created > 0) {
      folderCreatedMs = created;
    }
  } catch {
    // ignore stat errors
  }

  return {
    folderPath: resolved,
    folderName: path.basename(resolved),
    folderCreatedMs,
    images,
    savedEdits,
    savedDrafts,
    crashReport,
  };
}

function queryRegFonts(regKey: string): Promise<string[]> {
  return new Promise((resolve) => {
    execFile('reg.exe', ['query', regKey], { maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout) {
        resolve([]);
        return;
      }
      const names: string[] = [];
      const lines = stdout.split(/\r?\n/);
      for (const line of lines) {
        const match = line.match(/^\s+(.+?)\s+REG_(?:SZ|EXPAND_SZ)\s+(.+)$/);
        if (!match) continue;
        let name = match[1].trim();
        // Remove format suffix e.g. (TrueType), (OpenType), (All res)
        name = name.replace(/\s*\((?:TrueType|OpenType|All res|Type 1)\)\s*$/i, '').trim();
        // Split combined font entries like "Arial & Arial Bold" or "Segoe UI & Segoe UI Historic"
        for (let part of name.split(/\s*&\s*/)) {
          part = part
            .replace(/\s+(?:Regular|Bold|Italic|Bold Italic|Light|Light Italic|Semilight|Semilight Italic|Semibold|SemiBold|SemiBold Italic|Medium|Medium Italic|Black|Black Italic|ExtraBold|Extra Bold|Thin|ExtraLight|Heavy|Oblique|Bold Oblique)$/i, '')
            .trim();
          // Skip internal/bitmap/system symbol fonts that start with @ or look like raster sizes
          if (!part || part.startsWith('@') || /\d+\s*,\s*\d+/.test(part)) continue;
          if (/^(?:System|Terminal|Fixedsys|Modern|Roman|Script|Small Fonts|MS Serif|MS Sans Serif|Courier|Marlett|Webdings|Wingdings|Symbol)$/i.test(part)) {
            continue;
          }
          names.push(part);
        }
      }
      resolve(names);
    });
  });
}

async function getInstalledFonts(): Promise<string[]> {
  const recommended = [
    'Segoe UI',
    'Arial',
    'Tahoma',
    'Times New Roman',
    'Calibri',
    'Verdana',
    'Georgia',
    'Trebuchet MS',
    'Cambria',
    'Consolas',
    'Courier New',
    'Impact',
    'Comic Sans MS',
    'Be Vietnam Pro',
    'Roboto',
    'Inter',
    'Montserrat',
    'Open Sans',
    'Noto Sans',
    'Merriweather',
    'Playfair Display',
    'Oswald',
    'Lora',
  ];

  if (process.platform === 'win32') {
    const [hklm, hkcu] = await Promise.all([
      queryRegFonts('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'),
      queryRegFonts('HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'),
    ]);
    const unique = new Map<string, string>();
    for (const f of [...hklm, ...hkcu]) {
      const k = f.toLowerCase();
      if (!unique.has(k)) unique.set(k, f);
    }
    const list = Array.from(unique.values()).sort((a, b) =>
      a.localeCompare(b, 'en', { sensitivity: 'base' })
    );
    if (list.length > 0) return list;
  }

  return recommended.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

function createWindow() {
  const iconPath = path.join(__dirname, '../build/icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 810,
    minWidth: 1152,
    minHeight: 648,
    backgroundColor: '#0e1014',
    title: 'Hado Album Caption',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#11141a',
      symbolColor: '#94a3b8',
      height: 37,
    },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.removeMenu();
  mainWindow.setMenu(null);
  mainWindow.setMenuBarVisibility(false);
  mainWindow.setAspectRatio(16 / 9);
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      (input.key === 'Alt' || input.key === 'AltGraph') &&
      !input.control &&
      !input.meta &&
      !input.shift
    ) {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('close', (e) => {
    if (!allowClose && mainWindow) {
      e.preventDefault();
      mainWindow.webContents.send('app:request-close');
    }
  });

  mainWindow.on('closed', () => {
    if (galleryWindow && !galleryWindow.isDestroyed()) {
      galleryWindow.close();
    }
    if (videoWindow && !videoWindow.isDestroyed()) {
      videoWindow.close();
    }
    galleryWindow = null;
    videoWindow = null;
    mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

function registerProtocol() {
const THUMB_CACHE_MAX = 320;
const thumbCache = new Map<string, Buffer>();
const inFlightThumbs = new Map<string, Promise<Buffer | null>>();

function getCachedThumb(key: string): Buffer | null {
  const hit = thumbCache.get(key);
  if (!hit) return null;
  // Promote to MRU position
  thumbCache.delete(key);
  thumbCache.set(key, hit);
  return hit;
}

function setCachedThumb(key: string, buf: Buffer): void {
  if (thumbCache.has(key)) thumbCache.delete(key);
  thumbCache.set(key, buf);
  while (thumbCache.size > THUMB_CACHE_MAX) {
    const oldestKey = thumbCache.keys().next().value;
    if (oldestKey === undefined) break;
    thumbCache.delete(oldestKey);
  }
}

async function generateThumbnailBuffer(
  servePath: string,
  thumbSize: number,
  preferFreshDecode: boolean
): Promise<Buffer | null> {
  try {
    let img: Electron.NativeImage | null = null;
    if (!preferFreshDecode) {
      // Fast non-blocking OS thumbnail cache (respects EXIF orientation)
      try {
        const osThumb = await nativeImage.createThumbnailFromPath(servePath, {
          width: thumbSize,
          height: thumbSize,
        });
        if (osThumb && !osThumb.isEmpty()) {
          img = osThumb;
        }
      } catch {
        img = null;
      }
    }

    if (!img || img.isEmpty()) {
      const fileBuf = await fsp.readFile(servePath);
      const full = nativeImage.createFromBuffer(fileBuf);
      if (full.isEmpty()) return null;
      const sz = full.getSize();
      if (sz.width > thumbSize || sz.height > thumbSize) {
        const opts =
          sz.width >= sz.height
            ? { width: thumbSize, quality: 'good' as const }
            : { height: thumbSize, quality: 'good' as const };
        img = full.resize(opts);
      } else {
        img = full;
      }
    }

    const jpeg = img.toJPEG(80);
    return jpeg.length > 0 ? jpeg : null;
  } catch {
    return null;
  }
}

async function getOrCreateThumb(
  servePath: string,
  mtimeMs: number,
  sizeBytes: number,
  thumbSize: number,
  versionNum: number
): Promise<Buffer | null> {
  const key = `${normalizeKey(servePath)}|${mtimeMs}|${sizeBytes}|${thumbSize}|${versionNum}`;
  const cached = getCachedThumb(key);
  if (cached) return cached;

  const existing = inFlightThumbs.get(key);
  if (existing) return existing;

  // If version > 1, image may have just been overwritten in-place; decode fresh bytes
  // so Windows Shell thumbnail cache never serves a stale pre-caption preview.
  const preferFreshDecode = versionNum > 1;
  const task = generateThumbnailBuffer(servePath, thumbSize, preferFreshDecode)
    .then((buf) => {
      if (buf) setCachedThumb(key, buf);
      return buf;
    })
    .finally(() => {
      inFlightThumbs.delete(key);
    });

  inFlightThumbs.set(key, task);
  return task;
}

  protocol.handle('album-img', async (request) => {
    try {
      const url = new URL(request.url);
      const rawPath = url.searchParams.get('path');
      const preferBackup = url.searchParams.get('backup') === '1';
      const thumbParam = Number(url.searchParams.get('thumb')) || 0;
      const versionNum = Number(url.searchParams.get('v')) || 1;
      if (!rawPath) {
        return new Response('Missing path', { status: 400 });
      }
      const resolved = path.resolve(rawPath);
      const allowedInAlbum = currentAlbumDir && isInsideDir(resolved, currentAlbumDir);
      if (!allowedInAlbum) {
        return new Response('Forbidden', { status: 403 });
      }

      let servePath = resolved;
      const ext = path.extname(resolved).toLowerCase();
      const mimeType = MIME_BY_EXT[ext] ?? 'application/octet-stream';

      if (preferBackup) {
        // First check embedded original inside the image file itself
        if (fs.existsSync(resolved)) {
          const fullBuf = await fsp.readFile(resolved);
          const parsed = parseEmbeddedFooterFromBuffer(fullBuf);
          if (parsed.hasEmbedded) {
            return new Response(new Uint8Array(parsed.originalBytes), {
              status: 200,
              headers: {
                'Content-Type': mimeType,
                'Cache-Control': 'no-store',
              },
            });
          }
        }
        const backupPath = sessionBackups.get(normalizeKey(resolved));
        if (backupPath && fs.existsSync(backupPath)) {
          servePath = backupPath;
        }
      }

      if (!fs.existsSync(servePath)) {
        return new Response('Not found', { status: 404 });
      }

      // Serve fast cached JPEG thumbnail when requested by Gallery/Filmstrip
      if (!preferBackup && thumbParam >= 64 && thumbParam <= 1024) {
        const thumbSize = Math.round(thumbParam);
        const stat = await fsp.stat(servePath);
        const thumbBuf = await getOrCreateThumb(
          servePath,
          stat.mtimeMs,
          stat.size,
          thumbSize,
          versionNum
        );
        if (thumbBuf) {
          return new Response(new Uint8Array(thumbBuf), {
            status: 200,
            headers: {
              'Content-Type': 'image/jpeg',
              'Cache-Control': 'private, max-age=3600',
            },
          });
        }
      }

      const fileUrl = pathToFileURL(servePath).toString();
      const res = await net.fetch(fileUrl);
      return new Response(res.body, {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      return new Response(String(err), { status: 500 });
    }
  });
}

function registerIpcHandlers() {
  ipcMain.handle('album:open-dialog', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Chọn thư mục Album ảnh',
      buttonLabel: 'Mở Album',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const folderPath = path.resolve(result.filePaths[0]);
    return await scanAlbumFolder(folderPath);
  });

  ipcMain.handle('album:load-folder', async (_e, folderPath: string) => {
    if (!folderPath) return null;
    try {
      return await scanAlbumFolder(folderPath);
    } catch {
      return null;
    }
  });

  ipcMain.handle('album:add-images', async (_e, filePaths: string[]) => {
    if (!currentAlbumDir || !Array.isArray(filePaths) || filePaths.length === 0) return [];
    const added: Array<{
      id: string;
      filePath: string;
      fileName: string;
      ext: string;
      sizeBytes: number;
      modifiedMs: number;
    }> = [];

    for (const rawPath of filePaths) {
      try {
        const src = path.resolve(rawPath);
        if (!fs.existsSync(src)) continue;
        const srcStat = await fsp.stat(src);
        if (!srcStat.isFile()) continue;
        const ext = path.extname(src).toLowerCase();
        if (!SUPPORTED_EXTENSIONS.has(ext)) continue;

        const baseName = path.basename(src, ext);
        let candidateName = path.basename(src);
        let destPath = path.join(currentAlbumDir, candidateName);

        // Avoid copying over an already-loaded file in the same album
        if (isInsideDir(src, currentAlbumDir)) {
          continue;
        }

        let counter = 1;
        while (fs.existsSync(destPath)) {
          candidateName = `${baseName} (${counter})${ext}`;
          destPath = path.join(currentAlbumDir, candidateName);
          counter += 1;
        }

        await fsp.copyFile(src, destPath);
        const destStat = await fsp.stat(destPath);
        added.push({
          id: `${normalizeKey(destPath)}:${destStat.size}:${destStat.mtimeMs}`,
          filePath: destPath,
          fileName: candidateName,
          ext,
          sizeBytes: destStat.size,
          modifiedMs: destStat.mtimeMs,
        });
      } catch {
        // skip unreadable files
      }
    }
    return added;
  });

  ipcMain.handle('album:get-initial-folder', async () => {
    const args = process.argv.slice(app.isPackaged ? 1 : 2);
    for (const raw of args) {
      if (!raw || raw.startsWith('-')) continue;
      try {
        const candidate = path.resolve(raw);
        if (fs.existsSync(candidate)) {
          const stat = fs.statSync(candidate);
          if (stat.isDirectory()) return candidate;
          if (stat.isFile()) return path.dirname(candidate);
        }
      } catch {
        // ignore invalid arg
      }
    }
    return null;
  });

  ipcMain.handle('fonts:list', async () => {
    return getInstalledFonts();
  });

  ipcMain.handle('image:read-bytes', async (_e, filePath: string, preferBackup: boolean) => {
    try {
      const resolved = path.resolve(filePath);
      if (!currentAlbumDir || !isInsideDir(resolved, currentAlbumDir)) return null;
      const ext = path.extname(resolved).toLowerCase();
      const mimeType = MIME_BY_EXT[ext] ?? 'image/jpeg';

      if (preferBackup) {
        if (fs.existsSync(resolved)) {
          const fullBuf = await fsp.readFile(resolved);
          const parsed = parseEmbeddedFooterFromBuffer(fullBuf);
          if (parsed.hasEmbedded) {
            return {
              bytes: new Uint8Array(
                parsed.originalBytes.buffer,
                parsed.originalBytes.byteOffset,
                parsed.originalBytes.byteLength
              ),
              mimeType,
            };
          }
        }
        const backup = sessionBackups.get(normalizeKey(resolved));
        if (backup && fs.existsSync(backup)) {
          const buf = await fsp.readFile(backup);
          return {
            bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
            mimeType,
          };
        }
      }
      const buf = await fsp.readFile(resolved);
      return {
        bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
        mimeType,
      };
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    'image:save-direct',
    async (
      _e,
      req: {
        filePath: string;
        mimeType: string;
        data: Uint8Array;
        layers?: unknown[];
        adjustments?: unknown;
        transform?: unknown;
        keepEditableBackup?: boolean;
      }
    ) => {
      try {
        const resolved = path.resolve(req.filePath);
        if (!currentAlbumDir || !isInsideDir(resolved, currentAlbumDir)) {
          return { ok: false, error: 'Đường dẫn ảnh không nằm trong album đang mở.' };
        }
        const ext = path.extname(resolved).toLowerCase();
        if (!SUPPORTED_EXTENSIONS.has(ext)) {
          return { ok: false, error: `Định dạng ${ext} không được hỗ trợ.` };
        }

        const embedEditable = req.keepEditableBackup !== false;
        const key = normalizeKey(resolved);
        const flatBuffer = Buffer.from(req.data.buffer, req.data.byteOffset, req.data.byteLength);

        // Resolve untouched clean original bytes (prefer embedded trailer -> AppData backup -> current file)
        let cleanOriginal: Buffer | null = null;
        if (embedEditable && fs.existsSync(resolved)) {
          const existingBuf = await fsp.readFile(resolved);
          const parsed = parseEmbeddedFooterFromBuffer(existingBuf);
          if (parsed.hasEmbedded) {
            cleanOriginal = parsed.originalBytes;
          } else {
            const legacyBackup = sessionBackups.get(key);
            if (legacyBackup && fs.existsSync(legacyBackup)) {
              cleanOriginal = await fsp.readFile(legacyBackup);
            } else {
              cleanOriginal = existingBuf;
            }
          }
        }

        // Write rendered image with self-contained editable layers + color + crop/rotate embedded right inside!
        const hasAnyEdit =
          (Array.isArray(req.layers) && req.layers.length > 0) ||
          Boolean(req.adjustments) ||
          Boolean(req.transform);
        const shouldEmbed = Boolean(embedEditable && cleanOriginal && hasAnyEdit);
        const finalBuffer = shouldEmbed
          ? packEmbeddedBuffer(
              flatBuffer,
              cleanOriginal!,
              req.mimeType,
              Array.isArray(req.layers) ? req.layers : [],
              req.adjustments,
              req.transform
            )
          : flatBuffer;

        // Validate image header (and ACSLAYR1 trailer if embedded) BEFORE touching disk
        const preCheck = validateEmbeddedImageBuffer(finalBuffer, ext, shouldEmbed);
        if (!preCheck.ok) {
          return { ok: false, error: `Dữ liệu ảnh trước khi lưu không hợp lệ: ${preCheck.error}` };
        }

        // Crash-safe durable atomic write: write tmp -> fsync -> verify -> renameWithRetry
        // Never falls back to non-atomic copyFile overwrite.
        await atomicWriteFileDurable(resolved, finalBuffer, {
          verifyFile: async (tmpPath, expectedSize) => {
            const diskBuf = await fsp.readFile(tmpPath);
            if (diskBuf.length !== expectedSize) {
              throw new Error('Kích thước file ảnh tạm trên ổ cứng không khớp.');
            }
            const diskCheck = validateEmbeddedImageBuffer(diskBuf, ext, shouldEmbed);
            if (!diskCheck.ok) {
              throw new Error(diskCheck.error);
            }
          },
        });

        // If embedded directly inside the file, no redundant AppData copy is needed
        if (embedEditable && sessionBackups.has(key)) {
          const oldBackup = sessionBackups.get(key)!;
          sessionBackups.delete(key);
          await fsp.unlink(oldBackup).catch(() => {});
          const project = await readPersistedProject(currentAlbumDir);
          if (project) {
            delete project.items[path.basename(resolved).toLowerCase()];
            await writePersistedProject(currentAlbumDir, project);
          }
        }

        const fstat = await fsp.stat(resolved);
        return {
          ok: true,
          modifiedMs: fstat.mtimeMs,
          sizeBytes: fstat.size,
          hasSessionBackup: embedEditable && hasAnyEdit,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        getLogger().log('ERROR', 'save-direct', `${req.filePath} :: ${msg}`);
        return {
          ok: false,
          error: msg,
        };
      }
    }
  );

  ipcMain.handle('dialog:choose-export-folder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Chọn thư mục lưu Album (Save As)',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const folderPath = path.resolve(res.filePaths[0]);
    return {
      folderPath,
      folderName: path.basename(folderPath) || folderPath,
    };
  });

  ipcMain.handle(
    'image:save-copy',
    async (
      _e,
      req: {
        targetDir: string;
        fileName: string;
        sourceFilePath: string;
        mimeType?: string;
        data?: Uint8Array;
        layers?: unknown[];
        adjustments?: unknown;
        transform?: unknown;
        keepEditableBackup?: boolean;
      }
    ) => {
      try {
        const targetDir = path.resolve(req.targetDir);
        const safeFileName = path.basename(req.fileName);
        if (!safeFileName) {
          return { ok: false, error: 'Tên file không hợp lệ.' };
        }
        const ext = path.extname(safeFileName).toLowerCase();
        if (!SUPPORTED_EXTENSIONS.has(ext)) {
          return { ok: false, error: `Định dạng ${ext} không được hỗ trợ.` };
        }
        await fsp.mkdir(targetDir, { recursive: true });
        const destPath = path.join(targetDir, safeFileName);
        const srcResolved = path.resolve(req.sourceFilePath);

        if (!req.data) {
          // Untouched photo: copy durably (tmp -> fsync -> verify -> renameWithRetry)
          if (srcResolved.toLowerCase() !== destPath.toLowerCase()) {
            await atomicCopyFileDurable(srcResolved, destPath);
          }
          const st = await fsp.stat(destPath);
          return { ok: true, modifiedMs: st.mtimeMs, sizeBytes: st.size };
        }

        const embedEditable = req.keepEditableBackup !== false;
        const flatBuffer = Buffer.from(req.data.buffer, req.data.byteOffset, req.data.byteLength);
        const mimeType = req.mimeType || MIME_BY_EXT[ext] || 'image/jpeg';

        let cleanOriginal: Buffer | null = null;
        if (embedEditable && fs.existsSync(srcResolved)) {
          const existingBuf = await fsp.readFile(srcResolved);
          const parsed = parseEmbeddedFooterFromBuffer(existingBuf);
          if (parsed.hasEmbedded) {
            cleanOriginal = parsed.originalBytes;
          } else {
            const legacyBackup = sessionBackups.get(normalizeKey(srcResolved));
            if (legacyBackup && fs.existsSync(legacyBackup)) {
              cleanOriginal = await fsp.readFile(legacyBackup);
            } else {
              cleanOriginal = existingBuf;
            }
          }
        }

        const hasAnyEdit =
          (Array.isArray(req.layers) && req.layers.length > 0) ||
          Boolean(req.adjustments) ||
          Boolean(req.transform);
        const shouldEmbed = Boolean(embedEditable && cleanOriginal && hasAnyEdit);
        const finalBuffer = shouldEmbed
          ? packEmbeddedBuffer(
              flatBuffer,
              cleanOriginal!,
              mimeType,
              Array.isArray(req.layers) ? req.layers : [],
              req.adjustments,
              req.transform
            )
          : flatBuffer;

        const preCheck = validateEmbeddedImageBuffer(finalBuffer, ext, shouldEmbed);
        if (!preCheck.ok) {
          return { ok: false, error: `Dữ liệu ảnh trước khi lưu không hợp lệ: ${preCheck.error}` };
        }

        await atomicWriteFileDurable(destPath, finalBuffer, {
          verifyFile: async (tmpPath, expectedSize) => {
            const diskBuf = await fsp.readFile(tmpPath);
            if (diskBuf.length !== expectedSize) {
              throw new Error('Kích thước file ảnh tạm trên ổ cứng không khớp.');
            }
            const diskCheck = validateEmbeddedImageBuffer(diskBuf, ext, shouldEmbed);
            if (!diskCheck.ok) {
              throw new Error(diskCheck.error);
            }
          },
        });

        const fstat = await fsp.stat(destPath);
        return {
          ok: true,
          modifiedMs: fstat.mtimeMs,
          sizeBytes: fstat.size,
          hasSessionBackup: embedEditable && hasAnyEdit,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        getLogger().log('ERROR', 'save-copy', `${req.sourceFilePath} -> ${req.fileName} :: ${msg}`);
        return {
          ok: false,
          error: msg,
        };
      }
    }
  );

  ipcMain.handle(
    'album:reorder-images',
    async (
      _e,
      items: Array<{ id: string; filePath: string; newFileName: string }>
    ) => {
      try {
        if (!currentAlbumDir || !Array.isArray(items) || items.length === 0) {
          return { ok: false, renamed: [], error: 'Chưa mở album để sắp xếp.' };
        }

        const plan: Array<{
          id: string;
          oldPath: string;
          tmpPath: string;
          newPath: string;
          newFileName: string;
          changed: boolean;
        }> = [];

        const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const oldPath = path.resolve(item.filePath);
          if (!isInsideDir(oldPath, currentAlbumDir)) {
            return { ok: false, renamed: [], error: 'Phát hiện đường dẫn ảnh ngoài album.' };
          }
          const safeNewName = path.basename(item.newFileName);
          if (!safeNewName) {
            return { ok: false, renamed: [], error: 'Tên file mới không hợp lệ.' };
          }
          const newPath = path.join(currentAlbumDir, safeNewName);
          const changed = oldPath.toLowerCase() !== newPath.toLowerCase() || path.basename(oldPath) !== safeNewName;
          const ext = path.extname(oldPath);
          const tmpPath = path.join(currentAlbumDir, `.acs-ren-${stamp}-${i}${ext}`);
          plan.push({ id: item.id, oldPath, tmpPath, newPath, newFileName: safeNewName, changed });
        }

        // Persist durable journal so abrupt power loss mid-reorder can roll back on reopen
        await writeReorderJournal(
          currentAlbumDir,
          plan
            .filter((p) => p.changed)
            .map((p) => ({ oldPath: p.oldPath, tmpPath: p.tmpPath, newPath: p.newPath }))
        );

        // Phase 1: move all changing files to unique temp names to avoid collisions on swaps
        const movedToTmp: typeof plan = [];
        try {
          for (const p of plan) {
            if (!p.changed) continue;
            if (!fs.existsSync(p.oldPath)) continue;
            await fsp.rename(p.oldPath, p.tmpPath);
            movedToTmp.push(p);
          }
          // Phase 2: move from temp names to final prefixed names
          for (const p of movedToTmp) {
            await fsp.rename(p.tmpPath, p.newPath);
          }
          await clearReorderJournal(currentAlbumDir);
        } catch (renErr) {
          // Best-effort rollback of temp renames
          for (const p of movedToTmp) {
            if (fs.existsSync(p.tmpPath) && !fs.existsSync(p.oldPath)) {
              await fsp.rename(p.tmpPath, p.oldPath).catch(() => {});
            }
          }
          await clearReorderJournal(currentAlbumDir);
          throw renErr;
        }

        // Update legacy AppData backup map + project items if filenames changed
        const project = await readPersistedProject(currentAlbumDir);
        let projectDirty = false;
        const renamed: Array<{
          id: string;
          oldFilePath: string;
          newFilePath: string;
          newFileName: string;
        }> = [];
        for (const p of plan) {
          if (p.changed) {
            const oldKey = normalizeKey(p.oldPath);
            const newKey = normalizeKey(p.newPath);
            if (sessionBackups.has(oldKey)) {
              const bp = sessionBackups.get(oldKey)!;
              sessionBackups.delete(oldKey);
              sessionBackups.set(newKey, bp);
            }
            if (project) {
              const oldBase = path.basename(p.oldPath).toLowerCase();
              const newBase = p.newFileName.toLowerCase();
              if (project.items[oldBase] && oldBase !== newBase) {
                project.items[newBase] = {
                  ...project.items[oldBase],
                  fileName: p.newFileName,
                };
                delete project.items[oldBase];
                projectDirty = true;
              }
            }
          }
          renamed.push({
            id: p.id,
            oldFilePath: p.oldPath,
            newFilePath: p.newPath,
            newFileName: p.newFileName,
          });
        }
        if (project && projectDirty) {
          await writePersistedProject(currentAlbumDir, project);
        }

        return { ok: true, renamed };
      } catch (err) {
        return {
          ok: false,
          renamed: [],
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle('gallery:open-window', async () => {
    if (galleryWindow && !galleryWindow.isDestroyed()) {
      galleryWindow.focus();
      return;
    }
    const iconPath = path.join(__dirname, '../build/icon.ico');
    galleryWindow = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 780,
      minHeight: 520,
      backgroundColor: '#0e1014',
      title: 'Sắp xếp ảnh — Hado Album Caption',
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      autoHideMenuBar: true,
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: '#11141a',
        symbolColor: '#94a3b8',
        height: 37,
      },
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    galleryWindow.removeMenu();
    galleryWindow.setMenu(null);
    galleryWindow.setMenuBarVisibility(false);
    galleryWindow.webContents.on('before-input-event', (event, input) => {
      if (
        input.type === 'keyDown' &&
        (input.key === 'Alt' || input.key === 'AltGraph') &&
        !input.control &&
        !input.meta &&
        !input.shift
      ) {
        event.preventDefault();
      }
    });
    galleryWindow.on('closed', () => {
      galleryWindow = null;
    });

    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl) {
      const sep = devUrl.includes('?') ? '&' : '?';
      galleryWindow.loadURL(`${devUrl}${sep}gallery=1`);
    } else {
      galleryWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
        query: { gallery: '1' },
      });
    }
  });

  ipcMain.on('gallery:sync', (e, msg: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed() && e.sender !== mainWindow.webContents) {
      mainWindow.webContents.send('gallery:sync', msg);
    }
    if (galleryWindow && !galleryWindow.isDestroyed() && e.sender !== galleryWindow.webContents) {
      galleryWindow.webContents.send('gallery:sync', msg);
    }
  });

  ipcMain.handle('video:open-window', async () => {
    if (videoWindow && !videoWindow.isDestroyed()) {
      videoWindow.focus();
      return;
    }
    const iconPath = path.join(__dirname, '../build/icon.ico');
    videoWindow = new BrowserWindow({
      width: 1360,
      height: 860,
      minWidth: 960,
      minHeight: 620,
      backgroundColor: '#0b0d11',
      title: 'Tạo video nhanh — Hado Album Caption',
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      autoHideMenuBar: true,
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: '#11141a',
        symbolColor: '#94a3b8',
        height: 37,
      },
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    videoWindow.removeMenu();
    videoWindow.setMenu(null);
    videoWindow.setMenuBarVisibility(false);
    videoWindow.webContents.on('before-input-event', (event, input) => {
      if (
        input.type === 'keyDown' &&
        (input.key === 'Alt' || input.key === 'AltGraph') &&
        !input.control &&
        !input.meta &&
        !input.shift
      ) {
        event.preventDefault();
      }
    });
    videoWindow.on('closed', () => {
      videoWindow = null;
    });

    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl) {
      const sep = devUrl.includes('?') ? '&' : '?';
      videoWindow.loadURL(`${devUrl}${sep}video=1`);
    } else {
      videoWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
        query: { video: '1' },
      });
    }
  });

  ipcMain.on('video:sync', (e, msg: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed() && e.sender !== mainWindow.webContents) {
      mainWindow.webContents.send('video:sync', msg);
    }
    if (videoWindow && !videoWindow.isDestroyed() && e.sender !== videoWindow.webContents) {
      videoWindow.webContents.send('video:sync', msg);
    }
  });

  ipcMain.handle('image:delete-file', async (_e, filePath: string) => {
    try {
      const resolved = path.resolve(filePath);
      if (!currentAlbumDir || !isInsideDir(resolved, currentAlbumDir)) {
        return { ok: false, error: 'Đường dẫn ảnh không nằm trong album đang mở.' };
      }
      if (!fs.existsSync(resolved)) {
        return { ok: true };
      }
      await shell.trashItem(resolved);

      const key = normalizeKey(resolved);
      if (sessionBackups.has(key)) {
        const oldBackup = sessionBackups.get(key)!;
        sessionBackups.delete(key);
        await fsp.unlink(oldBackup).catch(() => {});
        const project = await readPersistedProject(currentAlbumDir);
        if (project) {
          delete project.items[path.basename(resolved).toLowerCase()];
          await writePersistedProject(currentAlbumDir, project);
        }
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('image:restore-original', async (_e, filePath: string) => {
    try {
      const resolved = path.resolve(filePath);
      if (!currentAlbumDir || !isInsideDir(resolved, currentAlbumDir)) {
        return { ok: false, error: 'Đường dẫn ảnh không hợp lệ.' };
      }
      const key = normalizeKey(resolved);
      const ext = path.extname(resolved).toLowerCase();
      let cleanBytes: Buffer | null = null;

      // Priority 1: extract embedded original directly from inside the image file!
      if (fs.existsSync(resolved)) {
        const currentBuf = await fsp.readFile(resolved);
        const parsed = parseEmbeddedFooterFromBuffer(currentBuf);
        if (parsed.hasEmbedded) {
          cleanBytes = parsed.originalBytes;
        }
      }

      // Priority 2: legacy AppData backup
      const backupPath = sessionBackups.get(key);
      if (!cleanBytes && backupPath && fs.existsSync(backupPath)) {
        cleanBytes = await fsp.readFile(backupPath);
      }

      if (!cleanBytes) {
        return { ok: false, error: 'Ảnh này không có dữ liệu bản gốc để khôi phục.' };
      }

      if (!isValidImageMagic(cleanBytes, ext)) {
        return { ok: false, error: 'Dữ liệu bản gốc bên trong không hợp lệ (header ảnh lỗi).' };
      }

      await atomicWriteFileDurable(resolved, cleanBytes, {
        tmpPrefix: '.acs-restore',
        verifyFile: async (tmpPath, expectedSize) => {
          const diskBuf = await fsp.readFile(tmpPath);
          if (diskBuf.length !== expectedSize || !isValidImageMagic(diskBuf, ext)) {
            throw new Error('Kiểm tra file ảnh khôi phục thất bại.');
          }
        },
      });

      if (backupPath) {
        await fsp.unlink(backupPath).catch(() => {});
        sessionBackups.delete(key);
      }

      const project = await readPersistedProject(currentAlbumDir);
      if (project) {
        delete project.items[path.basename(resolved).toLowerCase()];
        project.updatedAtMs = Date.now();
        await writePersistedProject(currentAlbumDir, project);
      }

      const fstat = await fsp.stat(resolved);
      return {
        ok: true,
        modifiedMs: fstat.mtimeMs,
        sizeBytes: fstat.size,
        hasSessionBackup: false,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle('history:get-info', async () => {
    if (!currentAlbumDir) return { fileCount: 0, totalBytes: 0 };
    try {
      const origDir = getAlbumOriginalsDir(currentAlbumDir);
      if (!fs.existsSync(origDir)) return { fileCount: 0, totalBytes: 0 };
      const files = await fsp.readdir(origDir);
      let totalBytes = 0;
      let fileCount = 0;
      for (const f of files) {
        try {
          const st = await fsp.stat(path.join(origDir, f));
          if (st.isFile()) {
            fileCount += 1;
            totalBytes += st.size;
          }
        } catch {
          // ignore
        }
      }
      return { fileCount, totalBytes };
    } catch {
      return { fileCount: 0, totalBytes: 0 };
    }
  });

  ipcMain.handle('history:clear-album', async () => {
    if (!currentAlbumDir) return { ok: true };
    try {
      const histDir = getAlbumHistoryDir(currentAlbumDir);
      await fsp.rm(histDir, { recursive: true, force: true });
      sessionBackups.clear();
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  // Recent Workspaces (durable per-workspace store with fsync, .bak, write queue, and auto-recovery)
  ipcMain.handle('workspaces:list', async () => {
    const list = await getWorkspaceStore().list();
    return Promise.all(
      list.map(async (ws) => {
        const folderPath = typeof ws.folderPath === 'string' ? ws.folderPath : '';
        if (!folderPath || folderPath.startsWith('web://')) {
          return ws;
        }
        try {
          const st = await fsp.stat(folderPath);
          const created = st.birthtimeMs || st.mtimeMs;
          if (Number.isFinite(created) && created > 0) {
            return { ...ws, folderCreatedMs: created };
          }
        } catch {
          // Folder may be offline/moved; keep existing stored folderCreatedMs if any
        }
        return ws;
      })
    );
  });

  ipcMain.handle('workspaces:save', async (_e, ws: { id: string; lastOpenedMs?: number }) => {
    if (!ws || !ws.id) return;
    await getWorkspaceStore().save(ws);
  });

  ipcMain.handle('workspaces:remove', async (_e, id: string) => {
    if (!id) return;
    await getWorkspaceStore().remove(id);
  });

  ipcMain.handle('workspaces:get-notices', async () => {
    return getWorkspaceStore().consumeNotices();
  });

  // Auto-Draft crash recovery (unsaved dirty edits stored as tiny JSON outside image files)
  ipcMain.handle(
    'drafts:save',
    async (_e, folderPath: string, items: Record<string, AlbumDraftEntry>) => {
      if (!folderPath) return;
      await getDraftStore().save(folderPath, items ?? {});
    }
  );

  ipcMain.handle('drafts:clear', async (_e, folderPath: string) => {
    if (!folderPath) return;
    await getDraftStore().clear(folderPath);
  });

  // Durable Settings Store (settings, presets, custom batch rules, used album prefixes, onboarding)
  ipcMain.handle('settings:load', async () => {
    return getSettingsStore().load();
  });

  ipcMain.handle('settings:save', async (_e, payload: Record<string, unknown>) => {
    await getSettingsStore().save(payload ?? {});
  });

  // Diagnostic Logs
  ipcMain.handle('logs:open-folder', async () => {
    const dir = getLogger().getLogsDir();
    await fsp.mkdir(dir, { recursive: true });
    await shell.openPath(dir);
    return { ok: true, dir };
  });

  ipcMain.on('logs:write', (_e, level: 'INFO' | 'WARN' | 'ERROR', scope: string, message: string) => {
    getLogger().log(level || 'INFO', String(scope || 'renderer'), String(message || '').slice(0, 600));
  });

  // Pick a PNG/WEBP/JPG logo image for batch watermark
  ipcMain.handle('dialog:choose-logo-image', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Chọn file Logo / Watermark (khuyến nghị PNG nền trong suốt)',
      filters: [{ name: 'Ảnh Logo', extensions: ['png', 'webp', 'jpg', 'jpeg'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const buf = await fsp.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_BY_EXT[ext] ?? 'image/png';
    return {
      fileName: path.basename(filePath),
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
    };
  });

  // Backup & Restore Workspace + Settings bundle
  ipcMain.handle('backup:export', async (_e, settingsBundle?: Record<string, unknown>) => {
    if (!mainWindow) return { ok: false, error: 'Cửa sổ chưa sẵn sàng.' };
    try {
      const today = new Date();
      const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Sao lưu Workspace & Cấu hình Hado Album Caption',
        defaultPath: `hado-backup-${stamp}.json`,
        filters: [{ name: 'Hado Backup JSON', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };

      const workspaces = await getWorkspaceStore().list();
      const storedSettings = await getSettingsStore().load();
      const bundle: FullBackupBundle = {
        v: 1,
        exportedAtMs: Date.now(),
        appName: 'Hado Album Caption',
        workspaces,
        settingsBundle: { ...storedSettings, ...(settingsBundle ?? {}) },
      };
      await atomicWriteFileDurable(res.filePath, JSON.stringify(bundle, null, 2), {
        verifyFile: verifyJsonFile,
      });
      getLogger().log('INFO', 'backup-export', `Exported ${workspaces.length} workspaces to ${res.filePath}`);
      return { ok: true, filePath: res.filePath, workspaceCount: workspaces.length };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      getLogger().log('ERROR', 'backup-export', msg);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('backup:import', async () => {
    if (!mainWindow) return { ok: false, error: 'Cửa sổ chưa sẵn sàng.' };
    try {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Chọn file sao lưu Workspace & Cấu hình (.json)',
        filters: [{ name: 'Hado Backup JSON', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };

      const raw = await fsp.readFile(res.filePaths[0], 'utf-8');
      const parsed = JSON.parse(raw) as Partial<FullBackupBundle>;
      if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.workspaces)) {
        return { ok: false, error: 'File sao lưu không đúng định dạng Hado Backup.' };
      }

      let restoredWorkspaces = 0;
      for (const ws of parsed.workspaces) {
        if (ws && typeof ws.id === 'string' && ws.id.trim()) {
          await getWorkspaceStore().save(ws);
          restoredWorkspaces += 1;
        }
      }
      if (parsed.settingsBundle && typeof parsed.settingsBundle === 'object') {
        await getSettingsStore().save(parsed.settingsBundle);
      }

      const workspaces = await getWorkspaceStore().list();
      getLogger().log('INFO', 'backup-import', `Imported ${restoredWorkspaces} workspaces from ${res.filePaths[0]}`);
      return {
        ok: true,
        workspaceCount: restoredWorkspaces,
        workspaces,
        settingsBundle: parsed.settingsBundle ?? {},
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      getLogger().log('ERROR', 'backup-import', msg);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('shell:reveal', async (_e, filePath: string) => {
    if (!filePath) return;
    shell.showItemInFolder(path.resolve(filePath));
  });

  ipcMain.handle('path:inspect', async (_e, targetPath: string) => {
    try {
      const resolved = path.resolve(targetPath);
      const stat = await fsp.stat(resolved);
      if (stat.isDirectory()) {
        return { exists: true, isDirectory: true, folderPath: resolved };
      }
      return {
        exists: true,
        isDirectory: false,
        folderPath: path.dirname(resolved),
        fileName: path.basename(resolved),
      };
    } catch {
      return { exists: false, isDirectory: false, folderPath: '' };
    }
  });

  ipcMain.on('window:set-title', (_e, title: string) => {
    if (mainWindow && typeof title === 'string') {
      mainWindow.setTitle(title);
    }
  });

  ipcMain.on('app:confirm-close-ready', (_e, canClose: boolean) => {
    if (canClose && mainWindow) {
      allowClose = true;
      mainWindow.close();
    }
  });

  // Auto-update IPC handlers (GitHub Releases via electron-updater)
  ipcMain.handle('update:get-status', async () => currentUpdateStatus);

  ipcMain.handle('update:check', async () => {
    if (!app.isPackaged) {
      emitUpdateStatus({
        state: 'dev',
        message: 'Đang chạy bản dev — hãy cài bản Setup (.exe) để kiểm tra cập nhật thực tế.',
        manual: true,
      });
      return currentUpdateStatus;
    }
    if (currentUpdateStatus.state === 'checking' || currentUpdateStatus.state === 'downloading') {
      return currentUpdateStatus;
    }
    isManualUpdateCheck = true;
    emitUpdateStatus({
      state: 'checking',
      message: 'Đang kiểm tra bản cập nhật mới…',
      manual: true,
    });
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      emitUpdateStatus({
        state: 'error',
        message: `Không kiểm tra được cập nhật: ${(err instanceof Error ? err.message : String(err)).slice(0, 140)}`,
        manual: true,
      });
      isManualUpdateCheck = false;
    }
    return currentUpdateStatus;
  });

  ipcMain.handle('update:download', async () => {
    if (!app.isPackaged) {
      return { ok: false, error: 'Không hỗ trợ tải cập nhật trong chế độ dev.' };
    }
    try {
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('update:install', async () => {
    if (!app.isPackaged) return;
    allowClose = true;
    if (updateCheckInterval) {
      clearInterval(updateCheckInterval);
      updateCheckInterval = null;
    }
    await clearSessionBackups();
    setImmediate(() => {
      autoUpdater.quitAndInstall(true, true);
    });
  });

  ipcMain.handle('update:open-releases', async () => {
    await shell.openExternal(GITHUB_RELEASES_URL);
  });
}

app.whenReady().then(() => {
  // Completely disable default Electron menu bar so pressing Alt never shows File/Edit/View/Window/Help
  Menu.setApplicationMenu(null);
  registerProtocol();
  registerIpcHandlers();
  createWindow();
  setupAutoUpdater();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (updateCheckInterval) {
    clearInterval(updateCheckInterval);
    updateCheckInterval = null;
  }
  if (process.platform !== 'darwin') {
    Promise.allSettled([
      workspaceStoreInstance?.flushAll() ?? Promise.resolve(),
      draftStoreInstance?.flushAll() ?? Promise.resolve(),
      settingsStoreInstance?.flushAll() ?? Promise.resolve(),
      loggerInstance?.flushAll() ?? Promise.resolve(),
      clearSessionBackups(),
    ]).finally(() => {
      app.quit();
    });
  }
});

app.on('before-quit', () => {
  if (sessionBackupDir) {
    try {
      fs.rmSync(sessionBackupDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});
