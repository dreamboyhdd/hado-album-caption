import { ImageAdjustments, ImageCrop, ImageTransform } from '../types';
import { drawImageWithAdjustments } from './colorPresets';
import { clamp } from './defaults';

export const DEFAULT_CROP: ImageCrop = { x: 0, y: 0, w: 1, h: 1 };

export const DEFAULT_TRANSFORM: ImageTransform = {
  rotate90: 0,
  straighten: 0,
  flipX: false,
  flipY: false,
  crop: { ...DEFAULT_CROP },
};

export function normalizeCrop(crop?: Partial<ImageCrop> | null): ImageCrop {
  const x = clamp(Number(crop?.x ?? 0), 0, 0.95);
  const y = clamp(Number(crop?.y ?? 0), 0, 0.95);
  const w = clamp(Number(crop?.w ?? 1), 0.05, 1 - x);
  const h = clamp(Number(crop?.h ?? 1), 0.05, 1 - y);
  return { x, y, w, h };
}

export function normalizeTransform(t?: Partial<ImageTransform> | null): ImageTransform {
  const r = Number(t?.rotate90 ?? 0);
  const rotate90: 0 | 90 | 180 | 270 =
    r === 90 || r === 180 || r === 270 ? r : 0;
  return {
    rotate90,
    straighten: clamp(Number(t?.straighten ?? 0), -45, 45),
    flipX: Boolean(t?.flipX),
    flipY: Boolean(t?.flipY),
    crop: normalizeCrop(t?.crop),
  };
}

export function isFullCrop(crop?: ImageCrop | null): boolean {
  if (!crop) return true;
  return (
    Math.abs(crop.x) < 0.002 &&
    Math.abs(crop.y) < 0.002 &&
    Math.abs(crop.w - 1) < 0.002 &&
    Math.abs(crop.h - 1) < 0.002
  );
}

export function isDefaultTransform(t?: ImageTransform | null): boolean {
  if (!t) return true;
  return (
    t.rotate90 === 0 &&
    Math.abs(t.straighten) < 0.05 &&
    !t.flipX &&
    !t.flipY &&
    isFullCrop(t.crop)
  );
}

export function getRotatedDimensions(
  srcW: number,
  srcH: number,
  transform?: ImageTransform | null
): { rotW: number; rotH: number } {
  const r = transform?.rotate90 ?? 0;
  if (r === 90 || r === 270) {
    return { rotW: srcH, rotH: srcW };
  }
  return { rotW: srcW, rotH: srcH };
}

export function getOutputDimensions(
  srcW: number,
  srcH: number,
  transform?: ImageTransform | null,
  includeCrop = true
): { width: number; height: number } {
  const { rotW, rotH } = getRotatedDimensions(srcW, srcH, transform);
  if (!includeCrop || !transform) {
    return { width: rotW, height: rotH };
  }
  const c = normalizeCrop(transform.crop);
  return {
    width: Math.max(16, Math.round(c.w * rotW)),
    height: Math.max(16, Math.round(c.h * rotH)),
  };
}

/**
 * Compute centered crop rectangle matching target width/height aspect ratio
 * inside the rotated image frame.
 */
export function computeCropForAspectRatio(
  rotW: number,
  rotH: number,
  aspectRatio: number | null // e.g. 1 for 1:1, 4/3, 3/4, null for full free
): ImageCrop {
  if (!aspectRatio || !Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  const imgAspect = rotW / rotH;
  if (aspectRatio > imgAspect) {
    const h = clamp(imgAspect / aspectRatio, 0.05, 1);
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }
  const w = clamp(aspectRatio / imgAspect, 0.05, 1);
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

export interface AspectPreset {
  id: string;
  label: string;
  ratio: number | null; // null = free, -1 = original photo ratio
}

export const CROP_ASPECT_PRESETS: AspectPreset[] = [
  { id: 'free', label: 'Tự do', ratio: null },
  { id: 'original', label: 'Gốc', ratio: -1 },
  { id: '1-1', label: '1:1', ratio: 1 },
  { id: '4-5', label: '4:5', ratio: 4 / 5 },
  { id: '3-4', label: '3:4', ratio: 3 / 4 },
  { id: '4-3', label: '4:3', ratio: 4 / 3 },
  { id: '3-2', label: '3:2', ratio: 3 / 2 },
  { id: '16-9', label: '16:9', ratio: 16 / 9 },
  { id: '9-16', label: '9:16', ratio: 9 / 16 },
];

/**
 * Draw image onto destination context with rotation (90° steps), fine straighten
 * (auto-zoomed to eliminate dark corners just like Windows Photos), flipX/flipY,
 * color adjustments, and optional crop!
 * Uses EXACTLY the same math in both CanvasStage preview and full-res export.
 */
export function renderTransformedPhoto(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  rawTransform?: ImageTransform | null,
  adjustments?: ImageAdjustments | null,
  applyCrop = true
): { outW: number; outH: number; rotW: number; rotH: number } {
  const t = normalizeTransform(rawTransform);
  const { rotW, rotH } = getRotatedDimensions(srcW, srcH, t);

  // Fast path: neutral transform
  if (isDefaultTransform(t)) {
    drawImageWithAdjustments(ctx, source, srcW, srcH, adjustments);
    return { outW: srcW, outH: srcH, rotW: srcW, rotH: srcH };
  }

  // Step 1: render rotated / straightened / flipped / color-graded image to offscreen canvas
  const rad = (t.straighten * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  // Auto zoom-to-fill when straightening so corners never turn black
  const zoomFill =
    Math.abs(t.straighten) > 0.05
      ? Math.max((rotW * cos + rotH * sin) / rotW, (rotW * sin + rotH * cos) / rotH)
      : 1;

  const isSwap = t.rotate90 === 90 || t.rotate90 === 270;
  const outW = applyCrop ? Math.max(16, Math.round(t.crop.w * rotW)) : rotW;
  const outH = applyCrop ? Math.max(16, Math.round(t.crop.h * rotH)) : rotH;
  const cropX = applyCrop ? t.crop.x * rotW : 0;
  const cropY = applyCrop ? t.crop.y * rotH : 0;

  ctx.save();
  // Clip to final output viewport [0, 0, outW, outH]
  ctx.beginPath();
  ctx.rect(0, 0, outW, outH);
  ctx.clip();

  // Offset by crop origin, center inside rotated frame, apply straighten/flip/rotate
  ctx.translate(rotW / 2 - cropX, rotH / 2 - cropY);
  if (Math.abs(t.straighten) > 0.05) {
    ctx.rotate(rad);
    ctx.scale(zoomFill, zoomFill);
  }
  if (t.flipX || t.flipY) {
    ctx.scale(t.flipX ? -1 : 1, t.flipY ? -1 : 1);
  }
  if (t.rotate90 !== 0) {
    ctx.rotate((t.rotate90 * Math.PI) / 180);
  }
  ctx.translate(-srcW / 2, -srcH / 2);
  drawImageWithAdjustments(ctx, source, srcW, srcH, adjustments);
  ctx.restore();

  return { outW, outH, rotW, rotH };
}
