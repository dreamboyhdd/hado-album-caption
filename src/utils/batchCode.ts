import { TextLayer } from '../types';

export type BatchTokenId = 'brand' | 'day' | 'month' | 'year' | 'album' | 'seq';
export type BatchSeparator = '-' | '_' | '.' | ' ' | '';
export type BatchScope = 'all' | 'has-text' | 'no-text';
export type BatchSeqMode = 'filtered' | 'album';
export type BatchEffectMode = 'none' | 'stroke' | 'box';
export type BatchPositionId =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'mid-left'
  | 'mid-center'
  | 'mid-right'
  | 'bot-left'
  | 'bot-center'
  | 'bot-right';

export interface BatchTokenConfig {
  id: BatchTokenId;
  enabled: boolean;
}

export interface BatchStyleConfig {
  position: BatchPositionId;
  customX?: number; // normalized 0..1 from dragging on 16:9 preview
  customY?: number; // normalized 0..1 from dragging on 16:9 preview
  marginPct: number; // 2..15 (legacy fallback)
  fontSizeRatio: number; // 0.02..0.10
  color: string;
  opacity: number; // 0.3..1
  effect: BatchEffectMode;
  fontFamily: string;
  bold: boolean;
}

export interface BatchRuleConfig {
  id: string;
  name: string;
  isBuiltin?: boolean;
  tokens: BatchTokenConfig[];
  separator: BatchSeparator;
  brand: string;
  albumPrefix: string; // e.g. 'A', '', 'B'
  albumNumber: number; // 1, 2, 3...
  startNumber: number; // default 1
  padZero: boolean;
  seqMode: BatchSeqMode;
}

export interface BatchTextApplyPayload {
  orderedIds: string[];
  rule: BatchRuleConfig;
  dateStr: string; // YYYY-MM-DD
  scope: BatchScope;
  replaceExistingBatch: boolean;
  style: BatchStyleConfig;
}

export interface BatchTextDeletePayload {
  orderedIds: string[];
  scope: BatchScope;
  deleteAllLayers: boolean;
}

export const BATCH_LAYER_PREFIX = 'batch-';
const RULES_STORAGE_KEY = 'hado:batch-rules:v1';
const LAST_STATE_STORAGE_KEY = 'hado:batch-last-state:v1';

export function isBatchLayerId(id: string): boolean {
  return id.startsWith(BATCH_LAYER_PREFIX);
}

export function createBatchLayerId(): string {
  return `${BATCH_LAYER_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const TOKEN_LABELS: Record<BatchTokenId, string> = {
  brand: 'Brand',
  day: 'Ngày',
  month: 'Tháng',
  year: 'Năm cuối',
  album: 'Album',
  seq: 'STT',
};

export const BUILTIN_BATCH_RULES: BatchRuleConfig[] = [
  {
    id: 'builtin-std',
    name: 'Chuẩn dễ tìm',
    isBuiltin: true,
    tokens: [
      { id: 'day', enabled: true },
      { id: 'month', enabled: true },
      { id: 'year', enabled: true },
      { id: 'album', enabled: true },
      { id: 'seq', enabled: true },
      { id: 'brand', enabled: false },
    ],
    separator: '-',
    brand: '',
    albumPrefix: 'A',
    albumNumber: 1,
    startNumber: 1,
    padZero: true,
    seqMode: 'filtered',
  },
  {
    id: 'builtin-short',
    name: 'Gọn số',
    isBuiltin: true,
    tokens: [
      { id: 'day', enabled: true },
      { id: 'month', enabled: true },
      { id: 'year', enabled: true },
      { id: 'album', enabled: true },
      { id: 'seq', enabled: true },
      { id: 'brand', enabled: false },
    ],
    separator: '-',
    brand: '',
    albumPrefix: '',
    albumNumber: 1,
    startNumber: 1,
    padZero: true,
    seqMode: 'filtered',
  },
  {
    id: 'builtin-brand-code',
    name: 'Brand + Mã',
    isBuiltin: true,
    tokens: [
      { id: 'brand', enabled: true },
      { id: 'day', enabled: true },
      { id: 'month', enabled: true },
      { id: 'year', enabled: true },
      { id: 'album', enabled: true },
      { id: 'seq', enabled: true },
    ],
    separator: '-',
    brand: 'HADO',
    albumPrefix: 'A',
    albumNumber: 1,
    startNumber: 1,
    padZero: true,
    seqMode: 'filtered',
  },
  {
    id: 'builtin-brand-only',
    name: 'Chỉ Brand',
    isBuiltin: true,
    tokens: [
      { id: 'brand', enabled: true },
      { id: 'day', enabled: false },
      { id: 'month', enabled: false },
      { id: 'year', enabled: false },
      { id: 'album', enabled: false },
      { id: 'seq', enabled: false },
    ],
    separator: ' ',
    brand: '@HadoShop',
    albumPrefix: 'A',
    albumNumber: 1,
    startNumber: 1,
    padZero: true,
    seqMode: 'filtered',
  },
];

export const DEFAULT_BATCH_STYLE: BatchStyleConfig = {
  position: 'top-right',
  customX: 0.86,
  customY: 0.12,
  marginPct: 4,
  fontSizeRatio: 0.036,
  color: '#ffffff',
  opacity: 0.92,
  effect: 'box',
  fontFamily: 'Segoe UI',
  bold: true,
};

export function getTodayDateStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function generateBatchCode(
  rule: BatchRuleConfig,
  dateStr: string,
  seqNumber: number,
  totalCount: number
): string {
  const parts = dateStr.split('-');
  const yearFull = Number(parts[0]) || new Date().getFullYear();
  const monthStr = (parts[1] || String(new Date().getMonth() + 1).padStart(2, '0')).padStart(2, '0');
  const dayStr = (parts[2] || String(new Date().getDate()).padStart(2, '0')).padStart(2, '0');
  const yearLast = String(yearFull % 10);

  const padLen = totalCount >= 1000 ? 4 : totalCount >= 100 ? 3 : 2;
  const seqStr = rule.padZero ? String(seqNumber).padStart(padLen, '0') : String(seqNumber);
  const albumStr = `${rule.albumPrefix || ''}${Math.max(1, rule.albumNumber || 1)}`;

  // Smart compact grouping: consecutive enabled date tokens (day/month/year) join directly without separators!
  const segments: string[] = [];
  let dateRun = '';
  const isDateToken = (id: BatchTokenId) => id === 'day' || id === 'month' || id === 'year';

  for (const tok of rule.tokens) {
    if (!tok.enabled) continue;
    if (isDateToken(tok.id)) {
      dateRun += tok.id === 'day' ? dayStr : tok.id === 'month' ? monthStr : yearLast;
      continue;
    }
    if (dateRun) {
      segments.push(dateRun);
      dateRun = '';
    }
    if (tok.id === 'brand') {
      const b = rule.brand.trim();
      if (b) segments.push(b);
    } else if (tok.id === 'album') {
      segments.push(albumStr);
    } else if (tok.id === 'seq') {
      segments.push(seqStr);
    }
  }
  if (dateRun) segments.push(dateRun);

  return segments.join(rule.separator);
}

export function resolvePositionCoords(
  position: BatchPositionId,
  marginPct: number
): { x: number; y: number; align: 'left' | 'center' | 'right' } {
  const m = Math.max(0.02, Math.min(0.2, marginPct / 100));
  const x = position.endsWith('left') ? m + 0.06 : position.endsWith('right') ? 1 - m - 0.06 : 0.5;
  const y = position.startsWith('top') ? m + 0.02 : position.startsWith('bot') ? 1 - m - 0.02 : 0.5;
  const align: 'left' | 'center' | 'right' = position.endsWith('left')
    ? 'left'
    : position.endsWith('right')
      ? 'right'
      : 'center';
  return { x, y, align };
}

export function buildBatchTextLayer(text: string, style: BatchStyleConfig): TextLayer {
  const fallbackPos = resolvePositionCoords(style.position, style.marginPct);
  const x = typeof style.customX === 'number' ? style.customX : fallbackPos.x;
  const y = typeof style.customY === 'number' ? style.customY : fallbackPos.y;
  const align: 'left' | 'center' | 'right' = 'center';
  return {
    id: createBatchLayerId(),
    text,
    x,
    y,
    rotation: 0,
    visible: true,
    fontFamily: style.fontFamily || 'Segoe UI',
    fontSizeRatio: style.fontSizeRatio,
    bold: style.bold,
    italic: false,
    underline: false,
    align,
    color: style.color,
    opacity: style.opacity,
    lineHeight: 1.2,
    letterSpacing: 0.02,
    stroke: {
      enabled: style.effect === 'stroke',
      color: '#000000',
      width: 14,
    },
    shadow: {
      enabled: style.effect === 'none',
      color: '#000000',
      opacity: 0.55,
      blur: 8,
      offsetX: 0,
      offsetY: 2,
    },
    background: {
      enabled: style.effect === 'box',
      color: '#000000',
      opacity: 0.58,
      paddingX: 28,
      paddingY: 14,
      borderRadius: 18,
    },
    maxWidthRatio: null,
  };
}

export function loadSavedBatchRules(): BatchRuleConfig[] {
  try {
    const raw = localStorage.getItem(RULES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomBatchRules(rules: BatchRuleConfig[]): void {
  try {
    localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // ignore
  }
}

export interface PersistedBatchLastState {
  rule: BatchRuleConfig;
  scope: BatchScope;
  replaceExistingBatch: boolean;
  style: BatchStyleConfig;
}

export function loadLastBatchState(): PersistedBatchLastState | null {
  try {
    const raw = localStorage.getItem(LAST_STATE_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedBatchLastState;
  } catch {
    return null;
  }
}

export function saveLastBatchState(state: PersistedBatchLastState): void {
  try {
    localStorage.setItem(LAST_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function sanitizeFileNamePart(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '').trim();
}

export function buildRuleFileName(
  rule: BatchRuleConfig,
  dateStr: string,
  ext: string,
  seqNumber: number,
  totalCount: number
): string {
  const effectiveDate = dateStr || getTodayDateStr();
  const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
  const raw = generateBatchCode(rule, effectiveDate, seqNumber, totalCount);
  const cleaned = sanitizeFileNamePart(raw);
  return `${cleaned || String(seqNumber).padStart(2, '0')}${safeExt}`;
}

export function getAlbumPrefixCode(rule: BatchRuleConfig, dateStr: string): string {
  const effectiveDate = dateStr || getTodayDateStr();
  const withoutSeq: BatchRuleConfig = {
    ...rule,
    tokens: rule.tokens.map((t) => (t.id === 'seq' ? { ...t, enabled: false } : t)),
  };
  return sanitizeFileNamePart(generateBatchCode(withoutSeq, effectiveDate, 1, 1));
}

export function findNextUnusedAlbumNumber(
  rule: BatchRuleConfig,
  dateStr: string,
  usedPrefixes: string[]
): number {
  const usedSet = new Set(usedPrefixes.map((p) => p.toLowerCase()));
  for (let n = 1; n <= 999; n++) {
    const candidate = getAlbumPrefixCode({ ...rule, albumNumber: n }, dateStr).toLowerCase();
    if (!candidate || !usedSet.has(candidate)) return n;
  }
  return (rule.albumNumber || 1) + 1;
}
