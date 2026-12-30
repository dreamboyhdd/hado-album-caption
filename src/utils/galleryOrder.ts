export type PrefixSeparator = '_' | '-' | ' ';

const LEADING_NUM_PREFIX_RE = /^\d{1,4}[\s_-]+/;

export function stripLeadingPrefix(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';
  const stripped = base.replace(LEADING_NUM_PREFIX_RE, '').trim();
  return `${stripped || base}${ext}`;
}

export function getPadLength(total: number): number {
  if (total >= 1000) return 4;
  if (total >= 100) return 3;
  return 2;
}

export function buildPrefixedName(
  fileName: string,
  index: number,
  total: number,
  separator: PrefixSeparator
): string {
  const clean = stripLeadingPrefix(fileName);
  const pad = getPadLength(total);
  const prefix = String(index + 1).padStart(pad, '0');
  return `${prefix}${separator}${clean}`;
}

export function ensureUniqueFileNames(desiredNames: string[]): string[] {
  const used = new Set<string>();
  return desiredNames.map((raw) => {
    let candidate = raw;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
    const dotIdx = raw.lastIndexOf('.');
    const base = dotIdx > 0 ? raw.slice(0, dotIdx) : raw;
    const ext = dotIdx > 0 ? raw.slice(dotIdx) : '';
    let counter = 1;
    while (used.has(`${base} (${counter})${ext}`.toLowerCase())) {
      counter += 1;
    }
    candidate = `${base} (${counter})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

const CANONICAL_NAME_RE = /^(\d{2}-\d{2}-\d{4})-([A-Z0-9]{5})-(\d{2,4})(\.[a-z0-9]+)$/i;

/**
 * Deterministic 5-character uppercase base36 code derived from folderPath
 * so different workspaces never collide, while re-sorting the same workspace stays stable.
 */
export function getWorkspaceUniqueCode(folderPath: string): string {
  const normalized = (folderPath || 'workspace').replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 60466176).toString(36).toUpperCase().padStart(5, '0').slice(-5);
}

export function getTodayDDMMYYYY(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export function isCanonicalFileName(fileName: string, folderPath: string): boolean {
  const match = fileName.match(CANONICAL_NAME_RE);
  if (!match) return false;
  return match[2].toUpperCase() === getWorkspaceUniqueCode(folderPath);
}

/**
 * Single canonical album photo filename syntax:
 *   DD-MM-YYYY-<WORKSPACE_CODE>-<STT>.<ext>
 * Example: 30-12-2026-K8F2M-01.jpg
 * Preserves the original date if already renamed for the same workspace.
 */
export function buildCanonicalFileName(
  folderPath: string,
  existingFileName: string,
  index: number,
  total: number,
  dateOverride?: string
): string {
  const dotIdx = existingFileName.lastIndexOf('.');
  const ext = dotIdx > 0 ? existingFileName.slice(dotIdx).toLowerCase() : '.jpg';
  const code = getWorkspaceUniqueCode(folderPath);
  const existingMatch = existingFileName.match(CANONICAL_NAME_RE);
  const datePart =
    dateOverride ||
    (existingMatch && existingMatch[2].toUpperCase() === code ? existingMatch[1] : getTodayDDMMYYYY());
  const pad = getPadLength(total);
  const stt = String(index + 1).padStart(pad, '0');
  return `${datePart}-${code}-${stt}${ext}`;
}

export function formatFileSizeShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
