import { ImageAdjustments, ImageTransform, TextLayer, WatermarkConfig } from '../types';
import { hexToRgba } from './defaults';
import { getOutputDimensions, renderTransformedPhoto } from './imageTransform';
import { isWebPreviewMode, resolveWebImageUrl } from './webFallback';

export interface LayerMetrics {
  id: string;
  cx: number; // in image coordinates
  cy: number;
  width: number; // full visual box width (incl. bg padding if enabled)
  height: number; // full visual box height (incl. bg padding if enabled)
  textWidth: number;
  textHeight: number;
  padX: number;
  padY: number;
  fontSize: number;
  lineHeightPx: number;
  lines: string[];
  rotationRad: number;
}

export function buildAlbumImageUrl(
  filePath: string,
  version: number,
  preferBackup = false
): string {
  if (isWebPreviewMode()) {
    const webUrl = resolveWebImageUrl(filePath, preferBackup);
    if (webUrl) return webUrl;
  }
  const params = new URLSearchParams({
    path: filePath,
    backup: preferBackup ? '1' : '0',
    v: String(version),
  });
  return `album-img://local/?${params.toString()}`;
}

export function getMimeTypeForExt(ext: string): 'image/jpeg' | 'image/png' | 'image/webp' {
  const e = ext.toLowerCase();
  if (e === '.png') return 'image/png';
  if (e === '.webp') return 'image/webp';
  return 'image/jpeg';
}

function setCanvasFont(ctx: CanvasRenderingContext2D, layer: TextLayer, fontSize: number) {
  const style = layer.italic ? 'italic' : 'normal';
  const weight = layer.bold ? '700' : '400';
  const family = layer.fontFamily.includes(' ')
    ? `"${layer.fontFamily.replace(/"/g, '\\"')}"`
    : layer.fontFamily;
  ctx.font = `${style} ${weight} ${fontSize}px ${family}, "Segoe UI", Arial, sans-serif`;

  const lsPx = layer.letterSpacing * fontSize;
  const ctxAny = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in ctxAny) {
    ctxAny.letterSpacing = `${lsPx.toFixed(2)}px`;
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number | null
): string[] {
  const rawParagraphs = (text.length > 0 ? text : ' ').split(/\r?\n/);
  if (!maxWidth || maxWidth <= 20) {
    return rawParagraphs.map((p) => p);
  }

  const out: string[] = [];
  for (const para of rawParagraphs) {
    if (para === '') {
      out.push('');
      continue;
    }
    const words = para.split(/(\s+)/);
    let current = '';
    for (const part of words) {
      const candidate = current + part;
      if (ctx.measureText(candidate).width <= maxWidth || current.trim() === '') {
        current = candidate;
      } else {
        out.push(current.trimEnd());
        current = part.trimStart();
      }
    }
    if (current.length > 0) {
      out.push(current.trimEnd());
    }
  }
  return out.length > 0 ? out : [' '];
}

export function measureLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  imgW: number,
  imgH: number
): LayerMetrics {
  const baseDim = Math.min(imgW, imgH);
  const fontSize = Math.max(8, layer.fontSizeRatio * baseDim);
  const lineHeightPx = fontSize * Math.max(0.8, layer.lineHeight);
  const maxWidth =
    layer.maxWidthRatio && layer.maxWidthRatio > 0.05
      ? layer.maxWidthRatio * imgW
      : null;

  ctx.save();
  setCanvasFont(ctx, layer, fontSize);
  const lines = wrapLines(ctx, layer.text, maxWidth);

  let maxLineW = fontSize * 0.6;
  for (const line of lines) {
    const w = ctx.measureText(line || ' ').width;
    if (w > maxLineW) maxLineW = w;
  }
  ctx.restore();

  const textWidth = maxLineW;
  const textHeight = Math.max(lineHeightPx, lines.length * lineHeightPx);

  const scale = fontSize / 100;
  const padX = layer.background.enabled ? Math.max(0, layer.background.paddingX * scale) : 0;
  const padY = layer.background.enabled ? Math.max(0, layer.background.paddingY * scale) : 0;
  const strokePad = layer.stroke.enabled ? Math.max(0, layer.stroke.width * scale) : 0;

  const width = Math.max(24, textWidth + padX * 2 + strokePad);
  const height = Math.max(20, textHeight + padY * 2 + strokePad);

  return {
    id: layer.id,
    cx: layer.x * imgW,
    cy: layer.y * imgH,
    width,
    height,
    textWidth,
    textHeight,
    padX,
    padY,
    fontSize,
    lineHeightPx,
    lines,
    rotationRad: (layer.rotation * Math.PI) / 180,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function renderLayersToContext(
  ctx: CanvasRenderingContext2D,
  layers: TextLayer[],
  imgW: number,
  imgH: number
): LayerMetrics[] {
  const allMetrics: LayerMetrics[] = [];

  for (const layer of layers) {
    if (!layer.visible) continue;
    const m = measureLayer(ctx, layer, imgW, imgH);
    allMetrics.push(m);

    if (!layer.text) continue;

    const scale = m.fontSize / 100;
    const strokeWidthPx = layer.stroke.enabled ? Math.max(0, layer.stroke.width * scale) : 0;
    const shadowBlurPx = layer.shadow.blur * scale;
    const shadowX = layer.shadow.offsetX * scale;
    const shadowY = layer.shadow.offsetY * scale;

    ctx.save();
    ctx.translate(m.cx, m.cy);
    ctx.rotate(m.rotationRad);
    ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));

    // 1) Background box (if enabled)
    if (layer.background.enabled) {
      const boxW = m.textWidth + m.padX * 2 + strokeWidthPx;
      const boxH = m.textHeight + m.padY * 2 + strokeWidthPx;
      const bx = -boxW / 2;
      const by = -boxH / 2;
      const radius = layer.background.borderRadius * scale;

      ctx.save();
      if (layer.shadow.enabled) {
        ctx.shadowColor = hexToRgba(layer.shadow.color, layer.shadow.opacity);
        ctx.shadowBlur = shadowBlurPx;
        ctx.shadowOffsetX = shadowX;
        ctx.shadowOffsetY = shadowY;
      }
      ctx.fillStyle = hexToRgba(layer.background.color, layer.background.opacity);
      drawRoundedRect(ctx, bx, by, boxW, boxH, radius);
      ctx.fill();
      ctx.restore();
    }

    // 2) Typography setup
    setCanvasFont(ctx, layer, m.fontSize);
    ctx.textBaseline = 'middle';
    ctx.textAlign = layer.align;

    let anchorX = 0;
    if (layer.align === 'left') anchorX = -m.textWidth / 2;
    else if (layer.align === 'right') anchorX = m.textWidth / 2;

    const firstLineY = -m.textHeight / 2 + m.lineHeightPx / 2;

    // 3) Shadow on text (only when no background box, so text stays super crisp inside boxes)
    const applyTextShadow = layer.shadow.enabled && !layer.background.enabled;

    // 4) Stroke pass
    if (layer.stroke.enabled && strokeWidthPx > 0) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = layer.stroke.color;
      ctx.lineWidth = strokeWidthPx * 2;
      if (applyTextShadow) {
        ctx.shadowColor = hexToRgba(layer.shadow.color, layer.shadow.opacity);
        ctx.shadowBlur = shadowBlurPx;
        ctx.shadowOffsetX = shadowX;
        ctx.shadowOffsetY = shadowY;
      }
      m.lines.forEach((line, idx) => {
        if (!line) return;
        ctx.strokeText(line, anchorX, firstLineY + idx * m.lineHeightPx);
      });
      ctx.restore();
    }

    // 5) Fill pass
    ctx.save();
    ctx.fillStyle = layer.color;
    if (applyTextShadow && !(layer.stroke.enabled && strokeWidthPx > 0)) {
      ctx.shadowColor = hexToRgba(layer.shadow.color, layer.shadow.opacity);
      ctx.shadowBlur = shadowBlurPx;
      ctx.shadowOffsetX = shadowX;
      ctx.shadowOffsetY = shadowY;
    }
    m.lines.forEach((line, idx) => {
      if (!line) return;
      ctx.fillText(line, anchorX, firstLineY + idx * m.lineHeightPx);
    });
    ctx.restore();

    // 6) Underline pass
    if (layer.underline) {
      const underlineThickness = Math.max(1, m.fontSize * 0.06);
      const underlineOffset = m.fontSize * 0.42;
      ctx.save();
      m.lines.forEach((line, idx) => {
        if (!line.trim()) return;
        const lw = ctx.measureText(line).width;
        let lx = -lw / 2;
        if (layer.align === 'left') lx = anchorX;
        else if (layer.align === 'right') lx = anchorX - lw;
        const ly = firstLineY + idx * m.lineHeightPx + underlineOffset;

        if (layer.stroke.enabled && strokeWidthPx > 0) {
          ctx.fillStyle = layer.stroke.color;
          ctx.fillRect(
            lx - strokeWidthPx * 0.5,
            ly - strokeWidthPx * 0.5,
            lw + strokeWidthPx,
            underlineThickness + strokeWidthPx
          );
        }
        ctx.fillStyle = layer.color;
        ctx.fillRect(lx, ly, lw, underlineThickness);
      });
      ctx.restore();
    }

    ctx.restore();
  }

  return allMetrics;
}

export function hitTestLayer(
  metrics: LayerMetrics[],
  imgX: number,
  imgY: number
): LayerMetrics | null {
  // Check top-most layer first (end of array)
  for (let i = metrics.length - 1; i >= 0; i--) {
    const m = metrics[i];
    const dx = imgX - m.cx;
    const dy = imgY - m.cy;
    const cos = Math.cos(-m.rotationRad);
    const sin = Math.sin(-m.rotationRad);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    const pad = 8; // generous click padding
    if (
      Math.abs(lx) <= m.width / 2 + pad &&
      Math.abs(ly) <= m.height / 2 + pad
    ) {
      return m;
    }
  }
  return null;
}

export async function renderWatermarkToContext(
  ctx: CanvasRenderingContext2D,
  watermark: WatermarkConfig | null | undefined,
  imgW: number,
  imgH: number
): Promise<void> {
  if (!watermark || !watermark.enabled || !watermark.dataUrl) return;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Không tải được ảnh logo watermark.'));
      img.src = watermark.dataUrl;
    });
    const natW = img.naturalWidth || 1;
    const natH = img.naturalHeight || 1;
    const base = Math.min(imgW, imgH);
    const targetMax = Math.max(16, base * Math.max(0.05, Math.min(0.6, watermark.sizeRatio || 0.16)));
    const scale = targetMax / Math.max(natW, natH);
    const w = Math.round(natW * scale);
    const h = Math.round(natH * scale);
    const margin = Math.round(base * Math.max(0, Math.min(0.18, watermark.marginRatio ?? 0.03)));

    let x = imgW - w - margin;
    let y = imgH - h - margin;
    if (watermark.position === 'top-left') {
      x = margin;
      y = margin;
    } else if (watermark.position === 'top-right') {
      x = imgW - w - margin;
      y = margin;
    } else if (watermark.position === 'bottom-left') {
      x = margin;
      y = imgH - h - margin;
    } else if (watermark.position === 'center') {
      x = Math.round((imgW - w) / 2);
      y = Math.round((imgH - h) / 2);
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, watermark.opacity ?? 0.85));
    ctx.drawImage(img, x, y, w, h);
    ctx.restore();
  } catch {
    // skip broken watermark silently so image export still succeeds
  }
}

export async function renderAndEncodeImage(
  filePath: string,
  ext: string,
  preferBackup: boolean,
  layers: TextLayer[],
  jpegQuality: number,
  adjustments?: ImageAdjustments | null,
  transform?: ImageTransform | null,
  options?: {
    maxEdgePx?: number | null;
    watermark?: WatermarkConfig | null;
  }
): Promise<{ ok: true; data: Uint8Array; mimeType: string; width: number; height: number } | { ok: false; error: string }> {
  try {
    const raw = await window.electronAPI.readImageBytes(filePath, preferBackup);
    if (!raw) {
      return { ok: false, error: 'Không đọc được dữ liệu ảnh gốc từ ổ đĩa.' };
    }
    const safeBytes = new Uint8Array(raw.bytes);
    const sourceBlob = new Blob([safeBytes], { type: raw.mimeType });
    const bitmap = await createImageBitmap(sourceBlob, {
      imageOrientation: 'from-image',
    });

    const { width, height } = getOutputDimensions(bitmap.width, bitmap.height, transform, true);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return { ok: false, error: 'Không khởi tạo được Canvas xuất ảnh.' };
    }

    renderTransformedPhoto(ctx, bitmap, bitmap.width, bitmap.height, transform, adjustments, true);
    bitmap.close();

    // Ensure fonts are loaded before rendering
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    renderLayersToContext(ctx, layers, width, height);
    await renderWatermarkToContext(ctx, options?.watermark, width, height);

    let outCanvas = canvas;
    let outW = width;
    let outH = height;
    const maxEdge = options?.maxEdgePx ?? null;
    if (maxEdge && maxEdge >= 320 && Math.max(width, height) > maxEdge) {
      const ratio = maxEdge / Math.max(width, height);
      outW = Math.max(1, Math.round(width * ratio));
      outH = Math.max(1, Math.round(height * ratio));
      const resized = document.createElement('canvas');
      resized.width = outW;
      resized.height = outH;
      const rctx = resized.getContext('2d');
      if (rctx) {
        rctx.imageSmoothingEnabled = true;
        rctx.imageSmoothingQuality = 'high';
        rctx.drawImage(canvas, 0, 0, outW, outH);
        outCanvas = resized;
      }
    }

    const mimeType = getMimeTypeForExt(ext);
    const outBlob = await new Promise<Blob | null>((resolve) => {
      if (mimeType === 'image/png') {
        outCanvas.toBlob(resolve, mimeType);
      } else {
        outCanvas.toBlob(resolve, mimeType, Math.max(0.5, Math.min(1, jpegQuality)));
      }
    });

    if (!outBlob) {
      return { ok: false, error: 'Không thể nén ảnh đầu ra.' };
    }

    const arrayBuffer = await outBlob.arrayBuffer();
    return {
      ok: true,
      data: new Uint8Array(arrayBuffer),
      mimeType,
      width: outW,
      height: outH,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
