import { ImageAdjustments, ImageTransform, TextLayer } from '../types';
import { renderLayersToContext } from './canvasRenderer';
import { getOutputDimensions, renderTransformedPhoto } from './imageTransform';

export type VideoAspectRatio = '9:16' | '1:1' | '16:9' | 'original';
export type VideoFitMode = 'cover' | 'blur-fit';
export type VideoTransition = 'none' | 'fade' | 'zoom';
export type VideoExportFormat = 'mp4' | 'webm-vp9' | 'webm-vp8';
export type VideoExportQuality = '720p' | '1080p' | '1080p-hq';

export interface VideoFormatOption {
  id: VideoExportFormat;
  label: string;
  ext: 'mp4' | 'webm';
  desc: string;
  supported: boolean;
  mimeType: string;
}

const FORMAT_CANDIDATES: Record<VideoExportFormat, { label: string; ext: 'mp4' | 'webm'; desc: string; mimes: string[] }> = {
  mp4: {
    label: 'MP4 (H.264)',
    ext: 'mp4',
    desc: 'Phổ biến nhất — tải thẳng lên TikTok, Reels, Facebook, điện thoại',
    mimes: [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1.42001f,mp4a.40.2',
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4;codecs=avc1',
      'video/mp4',
    ],
  },
  'webm-vp9': {
    label: 'WebM (VP9)',
    ext: 'webm',
    desc: 'Chất lượng cao, dung lượng gọn — tốt cho YouTube / Web',
    mimes: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9', 'video/webm'],
  },
  'webm-vp8': {
    label: 'WebM (VP8)',
    ext: 'webm',
    desc: 'Nhanh & nhẹ, tương thích rộng trên trình duyệt',
    mimes: ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'],
  },
};

export function getAvailableExportFormats(): VideoFormatOption[] {
  const canCheck = typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function';
  return (['mp4', 'webm-vp9', 'webm-vp8'] as VideoExportFormat[]).map((id) => {
    const cfg = FORMAT_CANDIDATES[id];
    const match = canCheck ? cfg.mimes.find((m) => MediaRecorder.isTypeSupported(m)) : undefined;
    return {
      id,
      label: cfg.label,
      ext: cfg.ext,
      desc: cfg.desc,
      supported: Boolean(match),
      mimeType: match ?? cfg.mimes[cfg.mimes.length - 1],
    };
  });
}

export const QUALITY_PRESETS: Record<VideoExportQuality, { label: string; desc: string; scale: number; bitrate: number }> = {
  '720p': { label: 'HD 720p', desc: 'Nhẹ, xuất nhanh (5 Mbps)', scale: 2 / 3, bitrate: 5_000_000 },
  '1080p': { label: 'Full HD 1080p', desc: 'Chuẩn nét TikTok / Reels (8 Mbps)', scale: 1, bitrate: 8_000_000 },
  '1080p-hq': { label: '1080p Cao', desc: 'Sắc nét tối đa (12 Mbps)', scale: 1, bitrate: 12_000_000 },
};

export interface VideoPhotoSource {
  id: string;
  fileName: string;
  imageUrl: string;
  hasText: boolean;
  isDirty: boolean;
  layers: TextLayer[];
  adjustments: ImageAdjustments;
  transform: ImageTransform;
  preferBackup: boolean;
  backupUrl: string;
}

export interface VideoClip {
  clipId: string;
  photoId: string;
  duration: number; // seconds
}

export interface AudioTrackClip {
  name: string;
  buffer: AudioBuffer;
  peaks: number[];
  startTime: number; // offset on video timeline (seconds)
  trimStart: number; // offset inside source audio (seconds)
  duration: number; // visible/playable length on timeline (seconds)
  volume: number; // 0..1
  fadeIn: number; // seconds
  fadeOut: number; // seconds
}

export const ASPECT_DIMS: Record<Exclude<VideoAspectRatio, 'original'>, { w: number; h: number; label: string }> = {
  '9:16': { w: 1080, h: 1920, label: '9:16' },
  '1:1': { w: 1080, h: 1080, label: '1:1' },
  '16:9': { w: 1920, h: 1080, label: '16:9' },
};

export function resolveVideoDims(
  aspect: VideoAspectRatio,
  clips: VideoClip[],
  bakedMap: Map<string, HTMLCanvasElement>
): { w: number; h: number } {
  if (aspect !== 'original') return ASPECT_DIMS[aspect];
  const first = clips[0];
  const drawable = first ? bakedMap.get(first.photoId) : null;
  if (!drawable || drawable.width === 0 || drawable.height === 0) {
    return { w: 1080, h: 1920 };
  }
  const maxLong = 1920;
  const maxShort = 1080;
  const ratio = drawable.width / drawable.height;
  let w: number;
  let h: number;
  if (ratio >= 1) {
    w = Math.min(maxLong, Math.round(drawable.width));
    h = Math.round(w / ratio);
    if (h > maxShort) {
      h = maxShort;
      w = Math.round(h * ratio);
    }
  } else {
    h = Math.min(maxLong, Math.round(drawable.height));
    w = Math.round(h * ratio);
    if (w > maxShort) {
      w = maxShort;
      h = Math.round(w / ratio);
    }
  }
  // Ensure even dimensions for video encoders
  w = Math.max(2, w - (w % 2));
  h = Math.max(2, h - (h % 2));
  return { w, h };
}

export function formatTimecode(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export function extractWaveformPeaks(buffer: AudioBuffer, bars = 260): number[] {
  const channel = buffer.getChannelData(0);
  const total = channel.length;
  if (total === 0) return [];
  const blockSize = Math.max(1, Math.floor(total / bars));
  const peaks: number[] = new Array(bars).fill(0);
  let maxPeak = 0.001;

  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    const end = Math.min(total, start + blockSize);
    let peak = 0;
    const step = Math.max(1, Math.floor((end - start) / 48));
    for (let j = start; j < end; j += step) {
      const v = Math.abs(channel[j]);
      if (v > peak) peak = v;
    }
    peaks[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => Math.max(0.06, p / maxPeak));
}

function loadImgElement(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// Bake a photo source (with any unsaved text/color/crop) once into a crisp offscreen canvas
export async function bakePhotoSourceCanvas(
  src: VideoPhotoSource,
  maxSide = 1440
): Promise<HTMLCanvasElement | null> {
  const useBackup = src.isDirty && src.preferBackup;
  const img = await loadImgElement(useBackup ? src.backupUrl : src.imageUrl);
  if (!img || img.naturalWidth === 0) return null;

  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const out = src.isDirty
    ? getOutputDimensions(iw, ih, src.transform, true)
    : { width: iw, height: ih };

  const scale = Math.min(1, maxSide / Math.max(out.width, out.height));
  const cw = Math.max(1, Math.round(out.width * scale));
  const ch = Math.max(1, Math.round(out.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.scale(scale, scale);
  if (src.isDirty) {
    renderTransformedPhoto(ctx, img, iw, ih, src.transform, src.adjustments, true);
    if (src.layers.length > 0) {
      renderLayersToContext(ctx, src.layers, out.width, out.height);
    }
  } else {
    ctx.drawImage(img, 0, 0, iw, ih);
  }
  ctx.restore();
  return canvas;
}

function drawFittedImage(
  ctx: CanvasRenderingContext2D,
  drawable: HTMLCanvasElement,
  canvasW: number,
  canvasH: number,
  fitMode: VideoFitMode,
  zoomScale = 1,
  alpha = 1
) {
  const sw = drawable.width;
  const sh = drawable.height;
  if (sw === 0 || sh === 0) return;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  if (fitMode === 'blur-fit') {
    // Draw soft blurred backdrop filling the entire frame
    const bgScale = Math.max(canvasW / sw, canvasH / sh) * 1.12;
    const bw = sw * bgScale;
    const bh = sh * bgScale;
    ctx.save();
    ctx.filter = 'blur(26px) brightness(0.62)';
    ctx.drawImage(drawable, (canvasW - bw) / 2, (canvasH - bh) / 2, bw, bh);
    ctx.restore();

    // Draw crisp foreground photo fitted inside frame
    const fgScale = Math.min(canvasW / sw, canvasH / sh) * zoomScale;
    const fw = sw * fgScale;
    const fh = sh * fgScale;
    ctx.drawImage(drawable, (canvasW - fw) / 2, (canvasH - fh) / 2, fw, fh);
  } else {
    // Cover full frame cleanly
    const scale = Math.max(canvasW / sw, canvasH / sh) * zoomScale;
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.drawImage(drawable, (canvasW - dw) / 2, (canvasH - dh) / 2, dw, dh);
  }

  ctx.restore();
}

export function renderVideoFrame(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  clips: VideoClip[],
  currentTime: number,
  bakedMap: Map<string, HTMLCanvasElement>,
  fitMode: VideoFitMode,
  transition: VideoTransition
) {
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, canvasW, canvasH);

  if (clips.length === 0) return;

  let cursor = 0;
  let activeIdx = clips.length - 1;
  let localTime = 0;

  for (let i = 0; i < clips.length; i++) {
    const end = cursor + clips[i].duration;
    if (currentTime < end || i === clips.length - 1) {
      activeIdx = i;
      localTime = Math.max(0, Math.min(clips[i].duration, currentTime - cursor));
      break;
    }
    cursor = end;
  }

  const clip = clips[activeIdx];
  const drawable = bakedMap.get(clip.photoId);
  if (!drawable) return;

  const progress = clip.duration > 0 ? localTime / clip.duration : 0;
  const zoomScale = transition === 'zoom' ? 1 + progress * 0.08 : 1;

  if (transition === 'fade' && activeIdx > 0) {
    const fadeLen = Math.min(0.45, clip.duration * 0.35);
    if (localTime < fadeLen) {
      const prevClip = clips[activeIdx - 1];
      const prevDrawable = bakedMap.get(prevClip.photoId);
      const t = localTime / fadeLen;
      if (prevDrawable) {
        drawFittedImage(ctx, prevDrawable, canvasW, canvasH, fitMode, 1, 1);
      }
      drawFittedImage(ctx, drawable, canvasW, canvasH, fitMode, zoomScale, t);
      return;
    }
  }

  drawFittedImage(ctx, drawable, canvasW, canvasH, fitMode, zoomScale, 1);
}

export async function exportVideoWebM(opts: {
  clips: VideoClip[];
  audioClip: AudioTrackClip | null;
  bakedMap: Map<string, HTMLCanvasElement>;
  aspect: VideoAspectRatio;
  fitMode: VideoFitMode;
  transition: VideoTransition;
  format?: VideoExportFormat;
  quality?: VideoExportQuality;
  fps?: number;
  onProgress: (ratio: number) => void;
  signal: AbortSignal;
}): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
  const baseDims = resolveVideoDims(opts.aspect, opts.clips, opts.bakedMap);
  const qPreset = QUALITY_PRESETS[opts.quality ?? '1080p'];
  let w = Math.round(baseDims.w * qPreset.scale);
  let h = Math.round(baseDims.h * qPreset.scale);
  w = Math.max(2, w - (w % 2));
  h = Math.max(2, h - (h % 2));
  const fps = opts.fps ?? 30;
  const totalDuration = opts.clips.reduce((sum, c) => sum + c.duration, 0);
  if (totalDuration <= 0) {
    throw new Error('Timeline chưa có ảnh nào để xuất video.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không khởi tạo được canvas xuất video.');

  const canvasStream = canvas.captureStream(fps);
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;

  const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

  if (opts.audioClip) {
    audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    const gain = audioCtx.createGain();
    audioSource = audioCtx.createBufferSource();
    audioSource.buffer = opts.audioClip.buffer;
    audioSource.connect(gain);
    gain.connect(dest);

    const a = opts.audioClip;
    const now = audioCtx.currentTime;
    const startAt = now + Math.max(0, a.startTime);
    const maxAvail = Math.max(0.05, a.buffer.duration - a.trimStart);
    const playDur = Math.min(a.duration, maxAvail, Math.max(0.05, totalDuration - a.startTime));

    if (a.startTime < totalDuration && playDur > 0.02) {
      const targetVol = Math.max(0.001, Math.min(1, a.volume));
      const fi = Math.min(a.fadeIn, playDur * 0.45);
      const fo = Math.min(a.fadeOut, playDur * 0.45);

      gain.gain.setValueAtTime(fi > 0 ? 0.0001 : targetVol, startAt);
      if (fi > 0) {
        gain.gain.linearRampToValueAtTime(targetVol, startAt + fi);
      }
      if (fo > 0) {
        gain.gain.setValueAtTime(targetVol, startAt + playDur - fo);
        gain.gain.linearRampToValueAtTime(0.0001, startAt + playDur);
      }
      audioSource.start(startAt, a.trimStart, playDur);
      combinedTracks.push(...dest.stream.getAudioTracks());
    }
  }

  const stream = new MediaStream(combinedTracks);
  const formats = getAvailableExportFormats();
  const chosenFmt =
    formats.find((f) => f.id === (opts.format ?? 'webm-vp9') && f.supported) ??
    formats.find((f) => f.supported) ??
    formats[1];

  const recorder = new MediaRecorder(stream, {
    mimeType: chosenFmt.mimeType,
    videoBitsPerSecond: qPreset.bitrate,
    audioBitsPerSecond: chosenFmt.ext === 'mp4' ? 128_000 : 128_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  return new Promise<{ blob: Blob; ext: 'mp4' | 'webm' }>((resolve, reject) => {
    let rafId = 0;
    let settled = false;
    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      try {
        audioSource?.stop();
      } catch {
        // ignore
      }
      audioCtx?.close().catch(() => {});
      stream.getTracks().forEach((t) => t.stop());
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore
      }
      cleanup();
      reject(new DOMException('Đã huỷ xuất video.', 'AbortError'));
    };

    opts.signal.addEventListener('abort', onAbort, { once: true });

    recorder.onstop = () => {
      opts.signal.removeEventListener('abort', onAbort);
      cleanup();
      if (settled) return;
      settled = true;
      resolve({
        blob: new Blob(chunks, { type: chosenFmt.ext === 'mp4' ? 'video/mp4' : 'video/webm' }),
        ext: chosenFmt.ext,
      });
    };

    recorder.onerror = () => {
      opts.signal.removeEventListener('abort', onAbort);
      cleanup();
      if (settled) return;
      settled = true;
      reject(new Error('Lỗi khi ghi video bằng MediaRecorder.'));
    };

    // Draw first frame immediately before starting recorder
    renderVideoFrame(ctx, w, h, opts.clips, 0, opts.bakedMap, opts.fitMode, opts.transition);
    recorder.start(200);
    const startWall = performance.now();

    const tick = () => {
      if (settled) return;
      const elapsed = (performance.now() - startWall) / 1000;
      const t = Math.min(totalDuration, elapsed);
      renderVideoFrame(ctx, w, h, opts.clips, t, opts.bakedMap, opts.fitMode, opts.transition);
      opts.onProgress(Math.min(1, t / totalDuration));

      if (elapsed >= totalDuration) {
        opts.onProgress(1);
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 120);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  });
}
