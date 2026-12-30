import * as crypto from 'crypto';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';

export const ACS_MAGIC = 'ACSLAYR1';
export const ACS_FOOTER_SIZE = 16; // 4 (metaLen) + 4 (origLen) + 8 (magic)

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const DEFAULT_RENAME_DELAYS_MS = [40, 80, 140, 220, 320];

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isValidImageMagic(buf: Buffer, ext: string): boolean {
  const lower = ext.toLowerCase();
  if (lower === '.jpg' || lower === '.jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (lower === '.png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (lower === '.webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function validateEmbeddedImageBuffer(
  buf: Buffer,
  ext: string,
  expectEmbedded: boolean
): { ok: true } | { ok: false; error: string } {
  if (!buf || buf.length === 0) {
    return { ok: false, error: 'Dữ liệu ảnh rỗng (0 byte).' };
  }
  if (!isValidImageMagic(buf, ext)) {
    return { ok: false, error: `Header file ảnh không hợp lệ (${ext}).` };
  }
  if (!expectEmbedded) {
    return { ok: true };
  }
  if (buf.length <= ACS_FOOTER_SIZE + 16) {
    return { ok: false, error: 'Thiếu footer lớp chữ ACSLAYR1.' };
  }
  const magic = buf.subarray(buf.length - 8).toString('ascii');
  if (magic !== ACS_MAGIC) {
    return { ok: false, error: 'Footer ACSLAYR1 không hợp lệ.' };
  }
  const metaLen = buf.readUInt32LE(buf.length - ACS_FOOTER_SIZE);
  const origLen = buf.readUInt32LE(buf.length - ACS_FOOTER_SIZE + 4);
  if (
    metaLen === 0 ||
    origLen === 0 ||
    metaLen > 10 * 1024 * 1024 ||
    metaLen + origLen + ACS_FOOTER_SIZE >= buf.length
  ) {
    return { ok: false, error: 'Độ dài dữ liệu nhúng ACSLAYR1 không hợp lệ.' };
  }
  const origStart = buf.length - ACS_FOOTER_SIZE - origLen;
  const metaStart = origStart - metaLen;
  try {
    const meta = JSON.parse(buf.subarray(metaStart, origStart).toString('utf-8')) as {
      v?: number;
      layers?: unknown;
    };
    if (!meta || meta.v !== 1 || !Array.isArray(meta.layers)) {
      return { ok: false, error: 'Metadata lớp chữ nhúng không hợp lệ.' };
    }
  } catch {
    return { ok: false, error: 'Không giải mã được JSON metadata lớp chữ.' };
  }
  const origSlice = buf.subarray(origStart, origStart + origLen);
  if (!isValidImageMagic(origSlice, ext)) {
    return { ok: false, error: 'Bản gốc nhúng bên trong không có header ảnh hợp lệ.' };
  }
  return { ok: true };
}

export async function isImageFileHealthy(filePath: string): Promise<boolean> {
  let fh: fsp.FileHandle | null = null;
  try {
    const ext = path.extname(filePath).toLowerCase();
    fh = await fsp.open(filePath, 'r');
    const st = await fh.stat();
    if (!st.isFile() || st.size < 12) return false;
    const header = Buffer.allocUnsafe(12);
    const { bytesRead } = await fh.read(header, 0, 12, 0);
    if (bytesRead < 3) return false;
    return isValidImageMagic(header.subarray(0, bytesRead), ext);
  } catch {
    return false;
  } finally {
    await fh?.close().catch(() => {});
  }
}

async function writeAllToHandle(fh: fsp.FileHandle, data: Buffer): Promise<void> {
  let offset = 0;
  while (offset < data.length) {
    const { bytesWritten } = await fh.write(data, offset, data.length - offset, offset);
    if (bytesWritten <= 0) {
      throw new Error('Không thể ghi thêm dữ liệu vào file tạm.');
    }
    offset += bytesWritten;
  }
}

async function trySyncDir(dirPath: string): Promise<void> {
  let dirFh: fsp.FileHandle | null = null;
  try {
    dirFh = await fsp.open(dirPath, 'r');
    await dirFh.sync();
  } catch {
    // Windows/NTFS commonly rejects opening directories for fsync; ignore safely.
  } finally {
    await dirFh?.close().catch(() => {});
  }
}

export interface AtomicWriteOptions {
  /** Optional explicit temp file path in same directory */
  tmpPath?: string;
  /** Optional backup path to update with the current valid target before replacing */
  backupPath?: string;
  /** Optional validator executed on the written temp file before rename */
  verifyFile?: (tmpPath: string, expectedSize: number) => Promise<void>;
  /** Custom rename function (for unit testing lock/retry behavior) */
  renameFn?: (from: string, to: string) => Promise<void>;
  /** Backoff delays for retrying transient Windows file locks */
  renameDelaysMs?: number[];
  /** Custom prefix/ext for auto-generated temp files */
  tmpPrefix?: string;
}

export async function renameWithRetry(
  fromPath: string,
  toPath: string,
  renameFn: (from: string, to: string) => Promise<void> = fsp.rename,
  delaysMs: number[] = DEFAULT_RENAME_DELAYS_MS
): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= delaysMs.length; attempt++) {
    try {
      await renameFn(fromPath, toPath);
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException)?.code;
      if (!code || !RETRYABLE_RENAME_CODES.has(code) || attempt === delaysMs.length) {
        throw err;
      }
      await sleep(delaysMs[attempt]);
    }
  }
  throw lastErr;
}

async function copyFileDurable(srcPath: string, destPath: string): Promise<void> {
  const buf = await fsp.readFile(srcPath);
  const tmpBak = `${destPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  let fh: fsp.FileHandle | null = null;
  try {
    fh = await fsp.open(tmpBak, 'w');
    await writeAllToHandle(fh, buf);
    await fh.sync();
    await fh.close();
    fh = null;
    await renameWithRetry(tmpBak, destPath);
  } catch (err) {
    await fh?.close().catch(() => {});
    await fsp.unlink(tmpBak).catch(() => {});
    throw err;
  }
}

/**
 * Crash-safe atomic file write:
 * 1. Writes all bytes to a unique temp file in the same directory.
 * 2. Calls fsync() on the file handle BEFORE closing so NTFS/SSD flushes data blocks.
 * 3. Verifies exact file size on disk + optional content validator.
 * 4. Optionally refreshes a durable .bak copy of the previous valid target.
 * 5. Replaces the target atomically via rename() with short retry on transient Windows locks.
 * 6. NEVER falls back to non-atomic copyFile overwrite.
 */
export async function atomicWriteFileDurable(
  targetPath: string,
  data: Buffer | string,
  options: AtomicWriteOptions = {}
): Promise<void> {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf-8');
  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  await fsp.mkdir(dir, { recursive: true });

  const unique = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const prefix = options.tmpPrefix ?? '.acs-tmp';
  const tmpPath = options.tmpPath ?? path.join(dir, `${prefix}-${unique}${ext}`);

  let fh: fsp.FileHandle | null = null;
  try {
    fh = await fsp.open(tmpPath, 'w');
    await writeAllToHandle(fh, buf);
    await fh.sync();
    await fh.close();
    fh = null;

    const st = await fsp.stat(tmpPath);
    if (st.size !== buf.length) {
      throw new Error(
        `Kích thước file tạm không khớp (mong đợi ${buf.length} byte, thực tế ${st.size} byte).`
      );
    }

    if (options.verifyFile) {
      await options.verifyFile(tmpPath, buf.length);
    }

    if (options.backupPath && fs.existsSync(targetPath)) {
      await copyFileDurable(targetPath, options.backupPath).catch(() => {
        // Backup refresh failure should not block saving valid data unless target is missing
      });
    }

    await renameWithRetry(tmpPath, targetPath, options.renameFn, options.renameDelaysMs);
    await trySyncDir(dir);
  } catch (err) {
    await fh?.close().catch(() => {});
    await fsp.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

export async function atomicCopyFileDurable(
  srcPath: string,
  destPath: string
): Promise<void> {
  const buf = await fsp.readFile(srcPath);
  const ext = path.extname(destPath).toLowerCase();
  await atomicWriteFileDurable(destPath, buf, {
    verifyFile: async (tmpPath, expectedSize) => {
      const st = await fsp.stat(tmpPath);
      if (st.size !== expectedSize) {
        throw new Error('File sao chép bị thiếu byte.');
      }
      if (ext === '.jpg' || ext === '.jpeg' || ext === '.png' || ext === '.webp') {
        const healthy = await isImageFileHealthy(tmpPath);
        if (!healthy) {
          throw new Error('File ảnh sao chép không có header hợp lệ.');
        }
      }
    },
  });
}

export async function verifyJsonFile(filePath: string): Promise<void> {
  const raw = await fsp.readFile(filePath, 'utf-8');
  if (!raw || raw.trim().length === 0) {
    throw new Error('File JSON rỗng.');
  }
  JSON.parse(raw);
}

export async function readJsonDurableWithBackup<T>(
  targetPath: string,
  backupPath: string,
  validator?: (parsed: unknown) => parsed is T
): Promise<{ data: T | null; recoveredFrom?: 'backup' | 'tmp' }> {
  const tryParse = async (p: string): Promise<T | null> => {
    try {
      const raw = await fsp.readFile(p, 'utf-8');
      if (!raw || raw.charCodeAt(0) === 0 || !raw.trim()) return null;
      const parsed: unknown = JSON.parse(raw);
      if (validator && !validator(parsed)) return null;
      return parsed as T;
    } catch {
      return null;
    }
  };

  const primary = await tryParse(targetPath);
  if (primary !== null) return { data: primary };

  const backup = await tryParse(backupPath);
  if (backup !== null) {
    await atomicWriteFileDurable(targetPath, JSON.stringify(backup), {
      verifyFile: verifyJsonFile,
    }).catch(() => {});
    return { data: backup, recoveredFrom: 'backup' };
  }

  return { data: null };
}

export interface WorkspaceLikeRecord {
  id: string;
  folderPath?: string;
  folderName?: string;
  lastOpenedMs?: number;
  previewThumbs?: string[];
  [key: string]: unknown;
}

export interface WorkspaceNotice {
  type: 'recovered' | 'quarantined';
  id: string;
  message: string;
  timestampMs: number;
}

function isValidWorkspaceRecord(val: unknown): val is WorkspaceLikeRecord {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  return typeof obj.id === 'string' && obj.id.trim().length > 0;
}

function hashWorkspaceId(id: string): string {
  return crypto.createHash('sha1').update(id.toLowerCase()).digest('hex').slice(0, 20);
}

/**
 * Durable per-workspace store:
 * - Each workspace metadata record is stored in its own small file: workspaces/<hash>.json
 * - Preview thumbnails are stored separately: workspace-thumbs/<hash>.json
 *   so updating progress/index/listText never rewrites heavy base64 images.
 * - Serialized write queue (mutex) prevents concurrent temp-file races.
 * - fsync + JSON verification + rolling .bak + auto-recovery from .bak or .tmp.
 * - Corrupt files are quarantined (*.corrupt-<ts>.json) instead of silently overwritten.
 */
export class DurableWorkspaceStore {
  private readonly userDataDir: string;
  private readonly wsDir: string;
  private readonly thumbsDir: string;
  private readonly legacyFile: string;
  private readonly queues = new Map<string, Promise<void>>();
  private notices: WorkspaceNotice[] = [];
  private migrationPromise: Promise<void> | null = null;

  constructor(userDataDir: string) {
    this.userDataDir = path.resolve(userDataDir);
    this.wsDir = path.join(this.userDataDir, 'workspaces');
    this.thumbsDir = path.join(this.userDataDir, 'workspace-thumbs');
    this.legacyFile = path.join(this.userDataDir, 'workspaces.json');
  }

  private enqueue(key: string, task: () => Promise<void>): Promise<void> {
    const prev = this.queues.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    this.queues.set(key, next);
    return next.finally(() => {
      if (this.queues.get(key) === next) {
        this.queues.delete(key);
      }
    });
  }

  async flushAll(): Promise<void> {
    const pending = Array.from(this.queues.values());
    await Promise.allSettled(pending);
  }

  consumeNotices(): WorkspaceNotice[] {
    const out = this.notices;
    this.notices = [];
    return out;
  }

  private wsFilePath(hash: string): string {
    return path.join(this.wsDir, `${hash}.json`);
  }

  private wsBakPath(hash: string): string {
    return path.join(this.wsDir, `${hash}.json.bak`);
  }

  private thumbFilePath(hash: string): string {
    return path.join(this.thumbsDir, `${hash}.json`);
  }

  private thumbBakPath(hash: string): string {
    return path.join(this.thumbsDir, `${hash}.json.bak`);
  }

  private async tryReadJsonFile<T>(
    filePath: string,
    validator: (v: unknown) => v is T
  ): Promise<T | null> {
    try {
      const raw = await fsp.readFile(filePath, 'utf-8');
      if (!raw || raw.charCodeAt(0) === 0 || !raw.trim()) return null;
      const parsed: unknown = JSON.parse(raw);
      return validator(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  private async quarantineFile(filePath: string, label: string): Promise<string | null> {
    try {
      if (!fs.existsSync(filePath)) return null;
      const dir = path.dirname(filePath);
      const base = path.basename(filePath, '.json');
      const quarantined = path.join(dir, `${base}.corrupt-${Date.now()}.json`);
      await fsp.rename(filePath, quarantined);
      this.notices.push({
        type: 'quarantined',
        id: label,
        message: `Phát hiện dữ liệu workspace bị hỏng (${label}). Đã cách ly file lỗi để tránh ghi đè.`,
        timestampMs: Date.now(),
      });
      return quarantined;
    } catch {
      return null;
    }
  }

  private async ensureMigrated(): Promise<void> {
    if (!this.migrationPromise) {
      this.migrationPromise = this.migrateLegacyIfNeeded().catch(() => {});
    }
    return this.migrationPromise;
  }

  private async migrateLegacyIfNeeded(): Promise<void> {
    const hasLegacy = fs.existsSync(this.legacyFile);
    const hasLegacyBak = fs.existsSync(`${this.legacyFile}.bak`);
    const hasLegacyTmp = fs.existsSync(`${this.legacyFile}.tmp`);
    if (!hasLegacy && !hasLegacyBak && !hasLegacyTmp) return;

    const isArrayOfWs = (v: unknown): v is WorkspaceLikeRecord[] =>
      Array.isArray(v) && v.every((item) => isValidWorkspaceRecord(item));

    let list: WorkspaceLikeRecord[] | null = null;
    let recoveredFrom: string | null = null;

    if (hasLegacy) {
      list = await this.tryReadJsonFile(this.legacyFile, isArrayOfWs);
    }
    if (!list && hasLegacyBak) {
      list = await this.tryReadJsonFile(`${this.legacyFile}.bak`, isArrayOfWs);
      if (list) recoveredFrom = 'workspaces.json.bak';
    }
    if (!list && hasLegacyTmp) {
      list = await this.tryReadJsonFile(`${this.legacyFile}.tmp`, isArrayOfWs);
      if (list) recoveredFrom = 'workspaces.json.tmp';
    }

    if (list && list.length > 0) {
      await fsp.mkdir(this.wsDir, { recursive: true });
      for (const item of list) {
        const hash = hashWorkspaceId(item.id);
        // Do not overwrite an already-migrated newer per-workspace file
        if (!fs.existsSync(this.wsFilePath(hash))) {
          await this.saveInternal(item);
        }
      }
      if (recoveredFrom) {
        this.notices.push({
          type: 'recovered',
          id: 'legacy',
          message: `Đã tự động khôi phục ${list.length} workspace từ bản dự phòng ${recoveredFrom}.`,
          timestampMs: Date.now(),
        });
      }
      // Archive legacy file cleanly instead of deleting abruptly
      const migratedPath = path.join(this.userDataDir, 'workspaces.migrated.json');
      if (hasLegacy && !fs.existsSync(migratedPath)) {
        await fsp.rename(this.legacyFile, migratedPath).catch(() => {});
      }
      if (hasLegacyTmp) {
        await fsp.unlink(`${this.legacyFile}.tmp`).catch(() => {});
      }
    } else if (hasLegacy) {
      // Legacy file exists but is corrupt and no backup/tmp could recover it -> quarantine!
      await this.quarantineFile(this.legacyFile, 'workspaces.json');
    }
  }

  private async readThumbs(hash: string): Promise<string[] | undefined> {
    const isStringArray = (v: unknown): v is string[] =>
      Array.isArray(v) && v.every((item) => typeof item === 'string');
    const primary = await this.tryReadJsonFile(this.thumbFilePath(hash), isStringArray);
    if (primary) return primary;
    const backup = await this.tryReadJsonFile(this.thumbBakPath(hash), isStringArray);
    if (backup) return backup;
    return undefined;
  }

  private async findLatestValidTmpForHash(hash: string): Promise<WorkspaceLikeRecord | null> {
    try {
      const entries = await fsp.readdir(this.wsDir);
      const prefix = `.ws-tmp-${hash}-`;
      const candidates: Array<{ fullPath: string; mtimeMs: number }> = [];
      for (const name of entries) {
        if (!name.startsWith(prefix) || !name.endsWith('.json')) continue;
        const fullPath = path.join(this.wsDir, name);
        try {
          const st = await fsp.stat(fullPath);
          candidates.push({ fullPath, mtimeMs: st.mtimeMs });
        } catch {
          // ignore
        }
      }
      candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const c of candidates) {
        const parsed = await this.tryReadJsonFile(c.fullPath, isValidWorkspaceRecord);
        if (parsed) return parsed;
      }
      // Clean up invalid leftover tmp files
      for (const c of candidates) {
        await fsp.unlink(c.fullPath).catch(() => {});
      }
    } catch {
      // ignore
    }
    return null;
  }

  async list(): Promise<WorkspaceLikeRecord[]> {
    await this.ensureMigrated();
    await this.flushAll();

    if (!fs.existsSync(this.wsDir)) return [];

    const entries = await fsp.readdir(this.wsDir);
    const hashes = new Set<string>();
    for (const name of entries) {
      if (/^[a-f0-9]{20}\.json$/i.test(name)) {
        hashes.add(name.slice(0, 20).toLowerCase());
      } else if (/^[a-f0-9]{20}\.json\.bak$/i.test(name)) {
        hashes.add(name.slice(0, 20).toLowerCase());
      } else if (name.startsWith('.ws-tmp-') && name.endsWith('.json')) {
        const maybeHash = name.slice('.ws-tmp-'.length, '.ws-tmp-'.length + 20);
        if (/^[a-f0-9]{20}$/i.test(maybeHash)) {
          hashes.add(maybeHash.toLowerCase());
        }
      }
    }

    const results: WorkspaceLikeRecord[] = [];
    for (const hash of hashes) {
      const primaryPath = this.wsFilePath(hash);
      const bakPath = this.wsBakPath(hash);

      let rec = await this.tryReadJsonFile(primaryPath, isValidWorkspaceRecord);
      let recoveredFrom: string | null = null;

      if (!rec && fs.existsSync(bakPath)) {
        rec = await this.tryReadJsonFile(bakPath, isValidWorkspaceRecord);
        if (rec) recoveredFrom = 'bản sao lưu .bak';
      }

      if (!rec) {
        rec = await this.findLatestValidTmpForHash(hash);
        if (rec) recoveredFrom = 'file tạm .tmp';
      }

      if (rec) {
        if (recoveredFrom) {
          await atomicWriteFileDurable(primaryPath, JSON.stringify(rec), {
            tmpPrefix: `.ws-tmp-${hash}`,
            verifyFile: verifyJsonFile,
          }).catch(() => {});
          this.notices.push({
            type: 'recovered',
            id: rec.id,
            message: `Đã tự động khôi phục workspace "${rec.folderName || rec.id}" từ ${recoveredFrom}.`,
            timestampMs: Date.now(),
          });
        }
        const thumbs = await this.readThumbs(hash);
        results.push({
          ...rec,
          previewThumbs: thumbs ?? (Array.isArray(rec.previewThumbs) ? rec.previewThumbs : []),
        });
      } else if (fs.existsSync(primaryPath)) {
        await this.quarantineFile(primaryPath, hash);
      }
    }

    results.sort((a, b) => (b.lastOpenedMs ?? 0) - (a.lastOpenedMs ?? 0));
    return results.slice(0, 30);
  }

  private async saveInternal(ws: WorkspaceLikeRecord): Promise<void> {
    if (!isValidWorkspaceRecord(ws)) return;
    const hash = hashWorkspaceId(ws.id);
    const { previewThumbs, ...meta } = ws;

    await fsp.mkdir(this.wsDir, { recursive: true });
    await atomicWriteFileDurable(this.wsFilePath(hash), JSON.stringify(meta), {
      tmpPrefix: `.ws-tmp-${hash}`,
      backupPath: this.wsBakPath(hash),
      verifyFile: verifyJsonFile,
    });

    if (Array.isArray(previewThumbs) && previewThumbs.length > 0) {
      await fsp.mkdir(this.thumbsDir, { recursive: true });
      await atomicWriteFileDurable(this.thumbFilePath(hash), JSON.stringify(previewThumbs), {
        tmpPrefix: `.th-tmp-${hash}`,
        backupPath: this.thumbBakPath(hash),
        verifyFile: verifyJsonFile,
      });
    }
  }

  async save(ws: WorkspaceLikeRecord): Promise<void> {
    if (!isValidWorkspaceRecord(ws)) return;
    await this.ensureMigrated();
    const hash = hashWorkspaceId(ws.id);
    return this.enqueue(hash, () => this.saveInternal(ws));
  }

  async remove(id: string): Promise<void> {
    if (!id) return;
    await this.ensureMigrated();
    const hash = hashWorkspaceId(id);
    return this.enqueue(hash, async () => {
      await Promise.allSettled([
        fsp.unlink(this.wsFilePath(hash)),
        fsp.unlink(this.wsBakPath(hash)),
        fsp.unlink(this.thumbFilePath(hash)),
        fsp.unlink(this.thumbBakPath(hash)),
      ]);
    });
  }
}

export interface CrashArtifactReport {
  removedTempFiles: string[];
  corruptImageFiles: string[];
  recoveredReorderFiles: string[];
}

export const REORDER_JOURNAL_NAME = '.acs-reorder-journal.json';

interface ReorderJournalEntry {
  oldPath: string;
  tmpPath: string;
  newPath: string;
}

export async function writeReorderJournal(
  albumDir: string,
  entries: ReorderJournalEntry[]
): Promise<string> {
  const journalPath = path.join(albumDir, REORDER_JOURNAL_NAME);
  await atomicWriteFileDurable(
    journalPath,
    JSON.stringify({ v: 1, createdAtMs: Date.now(), entries }),
    { verifyFile: verifyJsonFile }
  );
  return journalPath;
}

export async function clearReorderJournal(albumDir: string): Promise<void> {
  const journalPath = path.join(albumDir, REORDER_JOURNAL_NAME);
  await fsp.unlink(journalPath).catch(() => {});
}

export async function recoverReorderJournalIfPresent(albumDir: string): Promise<string[]> {
  const journalPath = path.join(albumDir, REORDER_JOURNAL_NAME);
  if (!fs.existsSync(journalPath)) return [];
  const recovered: string[] = [];
  try {
    const raw = await fsp.readFile(journalPath, 'utf-8');
    const parsed = JSON.parse(raw) as { v?: number; entries?: ReorderJournalEntry[] };
    if (parsed && Array.isArray(parsed.entries)) {
      for (const entry of parsed.entries) {
        if (!entry?.tmpPath || !entry?.oldPath) continue;
        if (fs.existsSync(entry.tmpPath) && !fs.existsSync(entry.oldPath)) {
          await fsp.rename(entry.tmpPath, entry.oldPath).catch(() => {});
          recovered.push(path.basename(entry.oldPath));
        }
      }
    }
  } catch {
    // ignore corrupt journal
  } finally {
    await fsp.unlink(journalPath).catch(() => {});
  }
  return recovered;
}

export async function scanAndCleanAlbumCrashArtifacts(
  albumDir: string,
  imageFilePaths: string[]
): Promise<CrashArtifactReport> {
  const removedTempFiles: string[] = [];
  const corruptImageFiles: string[] = [];
  const recoveredReorderFiles = await recoverReorderJournalIfPresent(albumDir);

  try {
    const entries = await fsp.readdir(albumDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.startsWith('.acs-tmp-') || entry.name.startsWith('.acs-restore-')) {
        const full = path.join(albumDir, entry.name);
        try {
          await fsp.unlink(full);
          removedTempFiles.push(entry.name);
        } catch {
          // ignore if currently locked
        }
      }
    }
  } catch {
    // ignore
  }

  for (const imgPath of imageFilePaths) {
    const healthy = await isImageFileHealthy(imgPath);
    if (!healthy) {
      corruptImageFiles.push(path.basename(imgPath));
    }
  }

  return { removedTempFiles, corruptImageFiles, recoveredReorderFiles };
}

export interface AlbumDraftEntry {
  fileName: string;
  layers: unknown[];
  adjustments?: unknown;
  transform?: unknown;
  updatedAtMs: number;
}

export interface AlbumDraftRecord {
  v: 1;
  folderPath: string;
  updatedAtMs: number;
  items: Record<string, AlbumDraftEntry>;
}

function isValidDraftRecord(val: unknown): val is AlbumDraftRecord {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  return obj.v === 1 && typeof obj.items === 'object' && obj.items !== null;
}

/**
 * Durable per-album auto-draft store for unsaved (dirty) edits:
 * - Saves lightweight JSON metadata only (layers, adjustments, transform) in userData/drafts/<hash>.json.
 * - NEVER touches image files until the user explicitly saves.
 * - Uses write mutex + fsync + JSON verification + rolling .bak + auto-recovery.
 * - Deletes draft files cleanly once all changes in an album are saved/reverted.
 */
export class DurableDraftStore {
  private readonly draftsDir: string;
  private readonly queues = new Map<string, Promise<void>>();

  constructor(userDataDir: string) {
    this.draftsDir = path.join(path.resolve(userDataDir), 'drafts');
  }

  private hashFolder(folderPath: string): string {
    return crypto
      .createHash('sha1')
      .update(path.resolve(folderPath).toLowerCase())
      .digest('hex')
      .slice(0, 20);
  }

  private filePathFor(hash: string): string {
    return path.join(this.draftsDir, `${hash}.json`);
  }

  private bakPathFor(hash: string): string {
    return path.join(this.draftsDir, `${hash}.json.bak`);
  }

  private enqueue(key: string, task: () => Promise<void>): Promise<void> {
    const prev = this.queues.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    this.queues.set(key, next);
    return next.finally(() => {
      if (this.queues.get(key) === next) {
        this.queues.delete(key);
      }
    });
  }

  async flushAll(): Promise<void> {
    await Promise.allSettled(Array.from(this.queues.values()));
  }

  async load(folderPath: string): Promise<AlbumDraftRecord | null> {
    if (!folderPath) return null;
    await this.flushAll();
    const hash = this.hashFolder(folderPath);
    const primary = this.filePathFor(hash);
    const backup = this.bakPathFor(hash);
    if (!fs.existsSync(primary) && !fs.existsSync(backup)) return null;
    const { data } = await readJsonDurableWithBackup<AlbumDraftRecord>(
      primary,
      backup,
      isValidDraftRecord
    );
    if (!data || Object.keys(data.items).length === 0) return null;
    return data;
  }

  async save(folderPath: string, items: Record<string, AlbumDraftEntry>): Promise<void> {
    if (!folderPath) return;
    const hash = this.hashFolder(folderPath);
    const keys = Object.keys(items || {});
    return this.enqueue(hash, async () => {
      if (keys.length === 0) {
        await Promise.allSettled([
          fsp.unlink(this.filePathFor(hash)),
          fsp.unlink(this.bakPathFor(hash)),
        ]);
        return;
      }
      await fsp.mkdir(this.draftsDir, { recursive: true });
      const record: AlbumDraftRecord = {
        v: 1,
        folderPath: path.resolve(folderPath),
        updatedAtMs: Date.now(),
        items,
      };
      await atomicWriteFileDurable(this.filePathFor(hash), JSON.stringify(record), {
        tmpPrefix: `.draft-tmp-${hash}`,
        backupPath: this.bakPathFor(hash),
        verifyFile: verifyJsonFile,
      });
    });
  }

  async clear(folderPath: string): Promise<void> {
    if (!folderPath) return;
    const hash = this.hashFolder(folderPath);
    return this.enqueue(hash, async () => {
      await Promise.allSettled([
        fsp.unlink(this.filePathFor(hash)),
        fsp.unlink(this.bakPathFor(hash)),
      ]);
    });
  }
}

/**
 * Durable settings store for app settings, style presets, custom batch rules, and onboarding state.
 * Stored in userData/settings.json with fsync, rolling .bak, write mutex, and auto-recovery.
 */
export class DurableSettingsStore {
  private readonly filePath: string;
  private readonly bakPath: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(userDataDir: string) {
    const dir = path.resolve(userDataDir);
    this.filePath = path.join(dir, 'settings.json');
    this.bakPath = path.join(dir, 'settings.json.bak');
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const next = this.queue.catch(() => {}).then(task);
    this.queue = next;
    return next;
  }

  async flushAll(): Promise<void> {
    await this.queue.catch(() => {});
  }

  async load(): Promise<Record<string, unknown>> {
    await this.flushAll();
    const { data } = await readJsonDurableWithBackup<Record<string, unknown>>(
      this.filePath,
      this.bakPath,
      (v): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v))
    );
    return data ?? {};
  }

  async save(payload: Record<string, unknown>): Promise<void> {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
    return this.enqueue(async () => {
      await atomicWriteFileDurable(this.filePath, JSON.stringify(payload), {
        tmpPrefix: '.settings-tmp',
        backupPath: this.bakPath,
        verifyFile: verifyJsonFile,
      });
    });
  }
}

/**
 * Lightweight rotating diagnostic logger stored in userData/logs/app.log (max 512KB + .1 rotation).
 * Records save failures, crash recoveries, workspace quarantines, and updater errors only.
 */
export class DurableLogger {
  private readonly logsDir: string;
  private readonly logFile: string;
  private readonly rotatedFile: string;
  private readonly maxBytes: number;
  private queue: Promise<void> = Promise.resolve();

  constructor(userDataDir: string, maxBytes = 512 * 1024) {
    this.logsDir = path.join(path.resolve(userDataDir), 'logs');
    this.logFile = path.join(this.logsDir, 'app.log');
    this.rotatedFile = path.join(this.logsDir, 'app.1.log');
    this.maxBytes = maxBytes;
  }

  getLogsDir(): string {
    return this.logsDir;
  }

  log(level: 'INFO' | 'WARN' | 'ERROR', scope: string, message: string): void {
    const line = `[${new Date().toISOString()}] [${level}] [${scope}] ${message}\n`;
    this.queue = this.queue
      .catch(() => {})
      .then(async () => {
        await fsp.mkdir(this.logsDir, { recursive: true });
        try {
          const st = await fsp.stat(this.logFile);
          if (st.size >= this.maxBytes) {
            await fsp.rm(this.rotatedFile, { force: true }).catch(() => {});
            await fsp.rename(this.logFile, this.rotatedFile).catch(() => {});
          }
        } catch {
          // file does not exist yet
        }
        await fsp.appendFile(this.logFile, line, 'utf-8');
      })
      .catch(() => {});
  }

  async flushAll(): Promise<void> {
    await this.queue.catch(() => {});
  }
}

export interface FullBackupBundle {
  v: 1;
  exportedAtMs: number;
  appName: string;
  workspaces: WorkspaceLikeRecord[];
  settingsBundle: Record<string, unknown>;
}
