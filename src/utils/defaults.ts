import { AppSettings, LayerStyleTemplate, TextLayer } from '../types';
import { BUILTIN_BATCH_RULES } from './batchCode';

export const DEFAULT_SETTINGS: AppSettings = {
  jpegQuality: 0.95,
  autoSaveOnNavigate: false,
  rememberStyleForNext: true,
  showSnapGuides: true,
  autoFocusNewText: true,
  keepEditableBackup: true,
  defaultText: 'Nhập chữ ở đây',
  albumRenameMode: 'prefix',
  albumRenameRule: {
    ...BUILTIN_BATCH_RULES[0],
    tokens: BUILTIN_BATCH_RULES[0].tokens.map((t) => ({ ...t })),
  },
  albumRenameDate: '',
  usedAlbumPrefixes: [],
};

export const DEFAULT_STYLE_TEMPLATE: LayerStyleTemplate = {
  x: 0.5,
  y: 0.85,
  rotation: 0,
  fontFamily: 'Segoe UI',
  fontSizeRatio: 0.055,
  bold: true,
  italic: false,
  underline: false,
  align: 'center',
  color: '#ffffff',
  opacity: 1,
  lineHeight: 1.25,
  letterSpacing: 0,
  stroke: {
    enabled: true,
    color: '#000000',
    width: 6,
  },
  shadow: {
    enabled: true,
    color: '#000000',
    opacity: 0.55,
    blur: 14,
    offsetX: 0,
    offsetY: 4,
  },
  background: {
    enabled: false,
    color: '#000000',
    opacity: 0.55,
    paddingX: 36,
    paddingY: 18,
    borderRadius: 20,
  },
  maxWidthRatio: null,
};

export interface StylePreset {
  id: string;
  name: string;
  previewBg: string;
  style: Partial<LayerStyleTemplate>;
}

export const QUICK_STYLE_PRESETS: StylePreset[] = [
  {
    id: 'clean-white',
    name: 'Trắng viền đen',
    previewBg: '#3a4252',
    style: {
      color: '#ffffff',
      bold: true,
      italic: false,
      stroke: { enabled: true, color: '#000000', width: 6 },
      shadow: { enabled: true, color: '#000000', opacity: 0.5, blur: 12, offsetX: 0, offsetY: 3 },
      background: { enabled: false, color: '#000000', opacity: 0.55, paddingX: 36, paddingY: 18, borderRadius: 20 },
    },
  },
  {
    id: 'pill-dark',
    name: 'Nền mờ tối',
    previewBg: '#5c6678',
    style: {
      color: '#ffffff',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.35, blur: 18, offsetX: 0, offsetY: 6 },
      background: { enabled: true, color: '#000000', opacity: 0.62, paddingX: 42, paddingY: 20, borderRadius: 24 },
    },
  },
  {
    id: 'pill-light',
    name: 'Nền trắng',
    previewBg: '#2b303a',
    style: {
      color: '#111827',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.25, blur: 14, offsetX: 0, offsetY: 4 },
      background: { enabled: true, color: '#ffffff', opacity: 0.9, paddingX: 42, paddingY: 20, borderRadius: 18 },
    },
  },
  {
    id: 'warm-gold',
    name: 'Vàng nổi bật',
    previewBg: '#2d2618',
    style: {
      color: '#ffd166',
      bold: true,
      italic: false,
      stroke: { enabled: true, color: '#1a1204', width: 7 },
      shadow: { enabled: true, color: '#000000', opacity: 0.65, blur: 16, offsetX: 0, offsetY: 5 },
      background: { enabled: false, color: '#000000', opacity: 0.55, paddingX: 36, paddingY: 18, borderRadius: 20 },
    },
  },
  {
    id: 'minimal-shadow',
    name: 'Tối giản bóng',
    previewBg: '#475569',
    style: {
      color: '#ffffff',
      bold: false,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.78, blur: 18, offsetX: 0, offsetY: 3 },
      background: { enabled: false, color: '#000000', opacity: 0.55, paddingX: 36, paddingY: 18, borderRadius: 20 },
    },
  },
  {
    id: 'red-badge',
    name: 'Nhãn đỏ',
    previewBg: '#3f1d24',
    style: {
      color: '#ffffff',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.4, blur: 12, offsetX: 0, offsetY: 4 },
      background: { enabled: true, color: '#e11d48', opacity: 0.94, paddingX: 38, paddingY: 18, borderRadius: 14 },
    },
  },
  {
    id: 'luxury-black',
    name: 'Nhãn đen',
    previewBg: '#09090b',
    style: {
      color: '#ffffff',
      bold: true,
      italic: false,
      letterSpacing: 0.04,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.35, blur: 14, offsetX: 0, offsetY: 4 },
      background: { enabled: true, color: '#111111', opacity: 0.92, paddingX: 44, paddingY: 20, borderRadius: 8 },
    },
  },
  {
    id: 'shop-cream',
    name: 'Shop Kem',
    previewBg: '#fef3c7',
    style: {
      color: '#292524',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.2, blur: 12, offsetX: 0, offsetY: 3 },
      background: { enabled: true, color: '#fef3c7', opacity: 0.94, paddingX: 42, paddingY: 20, borderRadius: 18 },
    },
  },
  {
    id: 'sale-yellow',
    name: 'Nhãn vàng',
    previewBg: '#facc15',
    style: {
      color: '#111827',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.28, blur: 12, offsetX: 0, offsetY: 4 },
      background: { enabled: true, color: '#facc15', opacity: 0.95, paddingX: 40, paddingY: 18, borderRadius: 12 },
    },
  },
  {
    id: 'vintage-brown',
    name: 'Be Vintage',
    previewBg: '#78350f',
    style: {
      color: '#fff7ed',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.35, blur: 14, offsetX: 0, offsetY: 4 },
      background: { enabled: true, color: '#78350f', opacity: 0.88, paddingX: 42, paddingY: 20, borderRadius: 22 },
    },
  },
  {
    id: 'pastel-pink',
    name: 'Hồng Pastel',
    previewBg: '#fce7f3',
    style: {
      color: '#831843',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.18, blur: 12, offsetX: 0, offsetY: 3 },
      background: { enabled: true, color: '#fce7f3', opacity: 0.94, paddingX: 42, paddingY: 20, borderRadius: 24 },
    },
  },
  {
    id: 'navy-tag',
    name: 'Xanh Navy',
    previewBg: '#1e3a8a',
    style: {
      color: '#ffffff',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.35, blur: 12, offsetX: 0, offsetY: 4 },
      background: { enabled: true, color: '#1e3a8a', opacity: 0.92, paddingX: 42, paddingY: 20, borderRadius: 14 },
    },
  },
  {
    id: 'sage-green',
    name: 'Xanh Rêu',
    previewBg: '#14532d',
    style: {
      color: '#f0fdf4',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.35, blur: 12, offsetX: 0, offsetY: 4 },
      background: { enabled: true, color: '#14532d', opacity: 0.9, paddingX: 42, paddingY: 20, borderRadius: 18 },
    },
  },
  {
    id: 'teal-badge',
    name: 'Xanh Ngọc',
    previewBg: '#0f766e',
    style: {
      color: '#ffffff',
      bold: true,
      italic: false,
      stroke: { enabled: false, color: '#000000', width: 0 },
      shadow: { enabled: true, color: '#000000', opacity: 0.32, blur: 12, offsetX: 0, offsetY: 4 },
      background: { enabled: true, color: '#0f766e', opacity: 0.92, paddingX: 42, paddingY: 20, borderRadius: 16 },
    },
  },
  {
    id: 'clean-black',
    name: 'Đen tối giản',
    previewBg: '#e2e8f0',
    style: {
      color: '#0f172a',
      bold: true,
      italic: false,
      stroke: { enabled: true, color: '#ffffff', width: 5 },
      shadow: { enabled: false, color: '#000000', opacity: 0.25, blur: 8, offsetX: 0, offsetY: 2 },
      background: { enabled: false, color: '#000000', opacity: 0.55, paddingX: 36, paddingY: 18, borderRadius: 20 },
    },
  },
];

export const RECOMMENDED_VI_FONTS = [
  'Segoe UI',
  'Arial',
  'Tahoma',
  'Times New Roman',
  'Calibri',
  'Verdana',
  'Georgia',
  'Be Vietnam Pro',
  'Roboto',
  'Inter',
  'Montserrat',
  'Open Sans',
  'Noto Sans',
  'Playfair Display',
  'Merriweather',
  'Oswald',
  'Lora',
];

export function createLayerId(): string {
  return `txt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function extractStyleTemplate(layer: TextLayer): LayerStyleTemplate {
  return {
    x: layer.x,
    y: layer.y,
    rotation: layer.rotation,
    fontFamily: layer.fontFamily,
    fontSizeRatio: layer.fontSizeRatio,
    bold: layer.bold,
    italic: layer.italic,
    underline: layer.underline,
    align: layer.align,
    color: layer.color,
    opacity: layer.opacity,
    lineHeight: layer.lineHeight,
    letterSpacing: layer.letterSpacing,
    stroke: { ...layer.stroke },
    shadow: { ...layer.shadow },
    background: { ...layer.background },
    maxWidthRatio: layer.maxWidthRatio,
  };
}

export function createTextLayerFromTemplate(
  template: LayerStyleTemplate,
  text: string,
  offset?: { dx: number; dy: number }
): TextLayer {
  return {
    id: createLayerId(),
    text,
    visible: true,
    x: clamp(template.x + (offset?.dx ?? 0), 0.05, 0.95),
    y: clamp(template.y + (offset?.dy ?? 0), 0.05, 0.95),
    rotation: template.rotation,
    fontFamily: template.fontFamily,
    fontSizeRatio: template.fontSizeRatio,
    bold: template.bold,
    italic: template.italic,
    underline: template.underline,
    align: template.align,
    color: template.color,
    opacity: template.opacity,
    lineHeight: template.lineHeight,
    letterSpacing: template.letterSpacing,
    stroke: { ...template.stroke },
    shadow: { ...template.shadow },
    background: { ...template.background },
    maxWidthRatio: template.maxWidthRatio,
  };
}

export function cloneLayers(layers: TextLayer[]): TextLayer[] {
  return layers.map((l) => ({
    ...l,
    stroke: { ...l.stroke },
    shadow: { ...l.shadow },
    background: { ...l.background },
  }));
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  let r = 0;
  let g = 0;
  let b = 0;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  }
  const a = clamp(alpha, 0, 1);
  return `rgba(${Number.isFinite(r) ? r : 0}, ${Number.isFinite(g) ? g : 0}, ${Number.isFinite(b) ? b : 0}, ${a})`;
}

export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}
