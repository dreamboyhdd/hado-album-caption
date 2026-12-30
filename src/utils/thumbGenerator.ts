import { AlbumImageInfo } from '../types';
import { buildAlbumImageUrl } from './canvasRenderer';

/**
 * Sample up to 4 evenly spaced photos across the album and generate tiny
 * lightweight JPEG Data URLs (~8-15KB each) so the Workspace Hub can show a
 * crisp 2×2 visual preview mosaic for every saved album immediately.
 */
export async function generateWorkspaceThumbs(
  images: AlbumImageInfo[],
  maxThumbs = 4
): Promise<string[]> {
  if (images.length === 0) return [];

  const indices: number[] = [];
  if (images.length <= maxThumbs) {
    for (let i = 0; i < images.length; i++) indices.push(i);
  } else {
    for (let i = 0; i < maxThumbs; i++) {
      const idx = Math.round((i * (images.length - 1)) / (maxThumbs - 1));
      if (!indices.includes(idx)) indices.push(idx);
    }
  }

  const settled = await Promise.all(
    indices.map(async (idx) => {
      const imgInfo = images[idx];
      if (!imgInfo) return null;
      try {
        return await makeMiniThumb(buildAlbumImageUrl(imgInfo.filePath, 1, false), 240);
      } catch {
        return null;
      }
    })
  );
  return settled.filter((u): u is string => Boolean(u));
}

function makeMiniThumb(url: string, maxWidth: number): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (!w || !h) {
          resolve(null);
          return;
        }
        const scale = Math.min(1, maxWidth / Math.max(w, h));
        const tw = Math.max(1, Math.round(w * scale));
        const th = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, tw, th);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function formatDateVi(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

export function formatRelativeTimeVi(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} ngày trước`;
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}
