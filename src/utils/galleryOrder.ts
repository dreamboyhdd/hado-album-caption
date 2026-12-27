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

export function formatFileSizeShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
