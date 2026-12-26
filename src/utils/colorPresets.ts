import { ImageAdjustments } from '../types';
import { clamp } from './defaults';

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  fade: 0,
  vignette: 0,
  sepia: 0,
  grayscale: 0,
};

export function normalizeAdjustments(adj?: Partial<ImageAdjustments> | null): ImageAdjustments {
  return {
    exposure: clamp(Number(adj?.exposure ?? 0), -100, 100),
    contrast: clamp(Number(adj?.contrast ?? 0), -100, 100),
    saturation: clamp(Number(adj?.saturation ?? 0), -100, 100),
    temperature: clamp(Number(adj?.temperature ?? 0), -100, 100),
    tint: clamp(Number(adj?.tint ?? 0), -100, 100),
    fade: clamp(Number(adj?.fade ?? 0), 0, 100),
    vignette: clamp(Number(adj?.vignette ?? 0), 0, 100),
    sepia: clamp(Number(adj?.sepia ?? 0), 0, 100),
    grayscale: clamp(Number(adj?.grayscale ?? 0), 0, 100),
  };
}

export function isDefaultAdjustments(adj?: ImageAdjustments | null): boolean {
  if (!adj) return true;
  return (
    adj.exposure === 0 &&
    adj.contrast === 0 &&
    adj.saturation === 0 &&
    adj.temperature === 0 &&
    adj.tint === 0 &&
    adj.fade === 0 &&
    adj.vignette === 0 &&
    adj.sepia === 0 &&
    adj.grayscale === 0
  );
}

export interface PhotoPreset {
  id: string;
  name: string;
  desc: string;
  swatch: string;
  adjustments: Partial<ImageAdjustments>;
}

export const PHOTO_COLOR_PRESETS: PhotoPreset[] = [
  {
    id: 'original',
    name: 'Gốc',
    desc: 'Ảnh nguyên bản',
    swatch: 'linear-gradient(135deg, #475569, #94a3b8)',
    adjustments: {},
  },
  {
    id: 'kodak-film',
    name: 'Film Kodak',
    desc: 'Ấm vàng cổ điển, tương phản đẹp',
    swatch: 'linear-gradient(135deg, #b45309, #fbbf24)',
    adjustments: {
      exposure: 6,
      contrast: 16,
      saturation: 14,
      temperature: 26,
      tint: 4,
      fade: 14,
      vignette: 18,
      sepia: 12,
    },
  },
  {
    id: 'vintage-matte',
    name: 'Vintage Mờ',
    desc: 'Màu hoài niệm, đen nâng mờ dịu',
    swatch: 'linear-gradient(135deg, #78350f, #d6b892)',
    adjustments: {
      exposure: 4,
      contrast: -10,
      saturation: -18,
      temperature: 22,
      tint: 6,
      fade: 34,
      vignette: 24,
      sepia: 28,
    },
  },
  {
    id: 'bright-portrait',
    name: 'Chân dung sáng',
    desc: 'Da sáng trong, nhẹ nhàng tự nhiên',
    swatch: 'linear-gradient(135deg, #f472b6, #fde68a)',
    adjustments: {
      exposure: 16,
      contrast: 8,
      saturation: 6,
      temperature: 10,
      tint: 8,
      fade: 8,
      vignette: 0,
    },
  },
  {
    id: 'crisp-vivid',
    name: 'Trong trẻo',
    desc: 'Sắc nét, màu tươi rực rỡ',
    swatch: 'linear-gradient(135deg, #0284c7, #38bdf8)',
    adjustments: {
      exposure: 8,
      contrast: 22,
      saturation: 26,
      temperature: -8,
      tint: 0,
      fade: 0,
      vignette: 6,
    },
  },
  {
    id: 'golden-hour',
    name: 'Hoàng hôn',
    desc: 'Nắng chiều vàng ấm áp',
    swatch: 'linear-gradient(135deg, #c2410c, #fb923c)',
    adjustments: {
      exposure: 4,
      contrast: 14,
      saturation: 20,
      temperature: 44,
      tint: 10,
      fade: 10,
      vignette: 20,
      sepia: 10,
    },
  },
  {
    id: 'cinema-teal',
    name: 'Điện ảnh',
    desc: 'Tương phản lạnh sâu, chất phim',
    swatch: 'linear-gradient(135deg, #0f766e, #334155)',
    adjustments: {
      exposure: -4,
      contrast: 26,
      saturation: -8,
      temperature: -28,
      tint: -6,
      fade: 12,
      vignette: 34,
    },
  },
  {
    id: 'korean-soft',
    name: 'Hàn Quốc dịu',
    desc: 'Pastel mềm, sáng thoáng',
    swatch: 'linear-gradient(135deg, #cbd5e1, #fce7f3)',
    adjustments: {
      exposure: 18,
      contrast: -12,
      saturation: -12,
      temperature: -6,
      tint: 8,
      fade: 24,
      vignette: 0,
    },
  },
  {
    id: 'classic-bw',
    name: 'Đen trắng',
    desc: 'Monochrome tương phản cổ điển',
    swatch: 'linear-gradient(135deg, #0f172a, #cbd5e1)',
    adjustments: {
      exposure: 4,
      contrast: 30,
      saturation: -100,
      grayscale: 100,
      fade: 12,
      vignette: 26,
    },
  },
  {
    id: 'moody-brown',
    name: 'Nâu trầm Moody',
    desc: 'Trầm lắng, sang trọng chiều sâu',
    swatch: 'linear-gradient(135deg, #292524, #78716c)',
    adjustments: {
      exposure: -10,
      contrast: 20,
      saturation: -28,
      temperature: 18,
      tint: 4,
      fade: 22,
      vignette: 42,
      sepia: 22,
    },
  },
];

export function buildCssFilterString(adj: ImageAdjustments): string {
  const brightness = clamp(1 + adj.exposure * 0.0065, 0.25, 2.0);
  const contrast = clamp(1 + adj.contrast * 0.0075, 0.25, 2.2);
  const saturate = clamp(1 + adj.saturation * 0.01, 0, 2.5);
  const sepia = clamp(adj.sepia / 100, 0, 1);
  const grayscale = clamp(adj.grayscale / 100, 0, 1);

  const parts: string[] = [];
  if (Math.abs(brightness - 1) > 0.002) parts.push(`brightness(${brightness.toFixed(3)})`);
  if (Math.abs(contrast - 1) > 0.002) parts.push(`contrast(${contrast.toFixed(3)})`);
  if (Math.abs(saturate - 1) > 0.002) parts.push(`saturate(${saturate.toFixed(3)})`);
  if (sepia > 0.002) parts.push(`sepia(${sepia.toFixed(3)})`);
  if (grayscale > 0.002) parts.push(`grayscale(${grayscale.toFixed(3)})`);

  return parts.length > 0 ? parts.join(' ') : 'none';
}

/**
 * Draw an image with full WYSIWYG color grading adjustments (shared identically
 * between live CanvasStage preview and full-resolution direct export!).
 */
export function drawImageWithAdjustments(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
  rawAdj?: ImageAdjustments | null
): void {
  const adj = rawAdj ?? DEFAULT_ADJUSTMENTS;
  ctx.save();
  ctx.filter = buildCssFilterString(adj);
  ctx.drawImage(source, 0, 0, width, height);
  ctx.filter = 'none';

  // Temperature wash (warm amber / cool blue)
  if (adj.temperature !== 0) {
    const t = Math.abs(adj.temperature) / 100;
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      adj.temperature > 0
        ? `rgba(255, 168, 68, ${(t * 0.42).toFixed(3)})`
        : `rgba(80, 155, 255, ${(t * 0.42).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Tint wash (magenta / green)
  if (adj.tint !== 0) {
    const t = Math.abs(adj.tint) / 100;
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      adj.tint > 0
        ? `rgba(255, 92, 195, ${(t * 0.34).toFixed(3)})`
        : `rgba(74, 222, 128, ${(t * 0.34).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Matte Fade (lifts pure blacks gently like film stock)
  if (adj.fade > 0) {
    const f = clamp(adj.fade / 100, 0, 1);
    ctx.save();
    ctx.globalCompositeOperation = 'lighten';
    ctx.fillStyle = `rgba(52, 48, 46, ${(f * 0.65).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Vignette (smooth radial edge darkening)
  if (adj.vignette > 0) {
    const v = clamp(adj.vignette / 100, 0, 1);
    const cx = width / 2;
    const cy = height / 2;
    const innerR = Math.min(width, height) * 0.32;
    const outerR = Math.hypot(cx, cy) * 1.04;
    const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.55, `rgba(0,0,0,${(v * 0.16).toFixed(3)})`);
    grad.addColorStop(1, `rgba(0,0,0,${(v * 0.82).toFixed(3)})`);
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  ctx.restore();
}
