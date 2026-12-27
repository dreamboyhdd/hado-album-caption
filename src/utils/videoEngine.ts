import { ImageAdjustments, ImageTransform, TextLayer } from '../types';
import { renderLayersToContext } from './canvasRenderer';
import { getOutputDimensions, renderTransformedPhoto } from './imageTransform';

export type VideoAspectRatio = '9:16' | '1:1' | '16:9' | 'original';
export type VideoFitMode = 'cover' | 'blur-fit';
export type VideoTransition =
  | 'none'
  | 'fade'
  | 'zoom'
  | 'zoom-out'
  | 'slide-left'
  | 'slide-right';
export type AudioLoopMode = 'once' | 'count' | 'auto-loop' | 'auto-trim';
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
  duration: number; // length of ONE cycle inside source audio (seconds)
  loopMode: AudioLoopMode; // once | count | auto-loop | auto-trim
  loopCount: number; // used when loopMode === 'count' (2, 3, 4...)
  volume: number; // 0..1
  fadeIn: number; // seconds
  fadeOut: number; // seconds
}

export const DEFAULT_TRANSITION_DURATION = 0.35;

/**
 * Total effective playback duration of the audio track on the timeline,
 * accounting for loop mode (once / repeat N× / auto-loop / auto-trim).
 */
export function computeEffectiveAudioDuration(
  audio: AudioTrackClip | null,
  totalVideoDuration: number
): number {
  if (!audio) return 0;
  const cycleDur = Math.max(0.1, audio.duration);
  const availFromStart = Math.max(0, totalVideoDuration - audio.startTime);
  if (audio.loopMode === 'count') {
    return cycleDur * Math.max(1, Math.min(30, Math.round(audio.loopCount || 2)));
  }
  if (audio.loopMode === 'auto-loop') {
    return availFromStart > 0 ? availFromStart : cycleDur;
  }
  if (audio.loopMode === 'auto-trim') {
    return availFromStart > 0 ? Math.min(cycleDur, availFromStart) : cycleDur;
  }
  return cycleDur;
}

/**
 * Number of cycles needed to span `effectiveDuration` (may be fractional for auto-loop).
 */
export function computeAudioCycleCount(
  audio: AudioTrackClip | null,
  effectiveDuration: number
): number {
  if (!audio || audio.duration <= 0) return 0;
  return Math.max(0.01, effectiveDuration / audio.duration);
}

/**
 * CapCut-style smart balance between audio cycle length and photo count.
 * Guarantees every photo gets a comfortable visible duration (>= minComfortDur)
 * so transitions never stall or rush too fast, even with 50+ photos & a 12s track!
 */
export function computeSmartSync(
  cycleDuration: number,
  clipCount: number,
  minComfortDur = 1.0,
  maxComfortDur = 4.0
): { loopCount: number; loopMode: AudioLoopMode; perPhoto: number; totalAudioDur: number } {
  if (clipCount <= 0 || cycleDuration <= 0) {
    return { loopCount: 1, loopMode: 'once', perPhoto: 2.5, totalAudioDur: cycleDuration };
  }
  const rawPerPhoto = cycleDuration / clipCount;
  if (rawPerPhoto < minComfortDur) {
    // Track is too short for the number of photos -> auto-repeat N times cleanly
    const targetMinTotal = clipCount * minComfortDur;
    const neededLoops = Math.min(30, Math.max(2, Math.ceil(targetMinTotal / cycleDuration)));
    const total = cycleDuration * neededLoops;
    const perPhoto = Math.max(0.2, Math.min(15, Math.round((total / clipCount) * 100) / 100));
    return { loopCount: neededLoops, loopMode: 'count', perPhoto, totalAudioDur: total };
  }
  if (rawPerPhoto > maxComfortDur) {
    // Track is longer than needed -> cap per-photo gently & trim audio to fit photos
    const total = clipCount * maxComfortDur;
    return { loopCount: 1, loopMode: 'auto-trim', perPhoto: maxComfortDur, totalAudioDur: total };
  }
  const perPhoto = Math.max(0.2, Math.min(15, Math.round(rawPerPhoto * 100) / 100));
  return { loopCount: 1, loopMode: 'once', perPhoto, totalAudioDur: cycleDuration };
}

/**
 * Schedule seamless multi-cycle Web Audio playback starting at timeline time `startT`.
 * Works identically for both Live Preview and Export MediaStream!
 */
export function scheduleLoopedAudioPlayback(
  actx: AudioContext,
  dest: AudioNode,
  audio: AudioTrackClip,
  totalVideoDuration: number,
  startT: number,
  volumeOverride?: number
): { sources: AudioBufferSourceNode[]; gain: GainNode } {
  const sources: AudioBufferSourceNode[] = [];
  const gain = actx.createGain();
  gain.connect(dest);

  const effectiveDur = computeEffectiveAudioDuration(audio, totalVideoDuration);
  const trackEnd = Math.min(totalVideoDuration > 0 ? totalVideoDuration : Infinity, audio.startTime + effectiveDur);
  const totalRemaining = trackEnd - Math.max(startT, audio.startTime);
  if (totalRemaining <= 0.02 || audio.buffer.duration <= 0.02) {
    return { sources, gain };
  }

  const cycleLen = Math.max(0.1, Math.min(audio.duration, audio.buffer.duration - audio.trimStart));
  const targetVol = Math.max(0.0001, Math.min(1, volumeOverride ?? audio.volume));
  const baseDelay = Math.max(0, audio.startTime - startT);
  const firstNow = actx.currentTime + baseDelay;
  const elapsedIntoTrack = Math.max(0, startT - audio.startTime);

  // Smooth fade-in only if starting near the beginning of the audio track
  const fiRemaining = Math.max(0, audio.fadeIn - elapsedIntoTrack);
  const fi = Math.min(fiRemaining, totalRemaining * 0.45);
  const fo = Math.min(audio.fadeOut, totalRemaining * 0.45);

  if (fi > 0.01) {
    const startRatio = elapsedIntoTrack / Math.max(0.01, audio.fadeIn);
    gain.gain.setValueAtTime(Math.max(0.0001, targetVol * startRatio), firstNow);
    gain.gain.linearRampToValueAtTime(targetVol, firstNow + fi);
  } else {
    gain.gain.setValueAtTime(targetVol, firstNow);
  }

  if (fo > 0.01 && totalRemaining > fo) {
    gain.gain.setValueAtTime(targetVol, firstNow + totalRemaining - fo);
    gain.gain.linearRampToValueAtTime(0.0001, firstNow + totalRemaining);
  }

  // Schedule each cycle segment cleanly with zero gap
  let cursorTimeline = Math.max(startT, audio.startTime);
  let safety = 0;
  while (cursorTimeline < trackEnd - 0.01 && safety < 60) {
    safety += 1;
    const posInTrack = cursorTimeline - audio.startTime;
    const posInCycle = posInTrack % cycleLen;
    const segDur = Math.min(cycleLen - posInCycle, trackEnd - cursorTimeline);
    if (segDur <= 0.01) break;

    const when = actx.currentTime + Math.max(0, cursorTimeline - startT);
    const offset = Math.max(0, Math.min(audio.buffer.duration - 0.01, audio.trimStart + posInCycle));
    const clampedDur = Math.min(segDur, Math.max(0.01, audio.buffer.duration - offset));

    const src = actx.createBufferSource();
    src.buffer = audio.buffer;
    src.connect(gain);
    src.start(when, offset, clampedDur);
    sources.push(src);

    cursorTimeline += segDur;
  }

  return { sources, gain };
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

function easeOutCubic(t: number): number {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function drawFittedImageOffset(
  ctx: CanvasRenderingContext2D,
  drawable: HTMLCanvasElement,
  canvasW: number,
  canvasH: number,
  fitMode: VideoFitMode,
  offsetX: number,
  zoomScale = 1,
  alpha = 1
) {
  ctx.save();
  ctx.translate(offsetX, 0);
  drawFittedImage(ctx, drawable, canvasW, canvasH, fitMode, zoomScale, alpha);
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
  transition: VideoTransition,
  transitionDuration = DEFAULT_TRANSITION_DURATION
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
  const zoomScale =
    transition === 'zoom'
      ? 1 + progress * 0.08
      : transition === 'zoom-out'
        ? 1.08 - progress * 0.08
        : 1;

  // Safe auto-clamped transition length (never exceeds 30% of either adjacent clip!)
  if (activeIdx > 0 && (transition === 'fade' || transition === 'slide-left' || transition === 'slide-right')) {
    const prevClip = clips[activeIdx - 1];
    const safeTrans = Math.min(
      Math.max(0.03, transitionDuration),
      clip.duration * 0.3,
      prevClip.duration * 0.3
    );
    if (localTime < safeTrans) {
      const prevDrawable = bakedMap.get(prevClip.photoId);
      const t = easeOutCubic(localTime / safeTrans);
      if (transition === 'fade') {
        if (prevDrawable) {
          drawFittedImage(ctx, prevDrawable, canvasW, canvasH, fitMode, 1, 1);
        }
        drawFittedImage(ctx, drawable, canvasW, canvasH, fitMode, zoomScale, t);
        return;
      }
      if (transition === 'slide-left') {
        if (prevDrawable) {
          drawFittedImageOffset(ctx, prevDrawable, canvasW, canvasH, fitMode, -canvasW * t, 1, 1);
        }
        drawFittedImageOffset(ctx, drawable, canvasW, canvasH, fitMode, canvasW * (1 - t), 1, 1);
        return;
      }
      if (transition === 'slide-right') {
        if (prevDrawable) {
          drawFittedImageOffset(ctx, prevDrawable, canvasW, canvasH, fitMode, canvasW * t, 1, 1);
        }
        drawFittedImageOffset(ctx, drawable, canvasW, canvasH, fitMode, -canvasW * (1 - t), 1, 1);
        return;
      }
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
  transitionDuration?: number;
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
  const transDur = opts.transitionDuration ?? DEFAULT_TRANSITION_DURATION;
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
  let audioSources: AudioBufferSourceNode[] = [];

  const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

  if (opts.audioClip) {
    audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    const scheduled = scheduleLoopedAudioPlayback(
      audioCtx,
      dest,
      opts.audioClip,
      totalDuration,
      0
    );
    audioSources = scheduled.sources;
    if (audioSources.length > 0) {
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
      for (const s of audioSources) {
        try {
          s.stop();
        } catch {
          // ignore
        }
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
    renderVideoFrame(ctx, w, h, opts.clips, 0, opts.bakedMap, opts.fitMode, opts.transition, transDur);
    recorder.start(200);
    const startWall = performance.now();

    const tick = () => {
      if (settled) return;
      const elapsed = (performance.now() - startWall) / 1000;
      const t = Math.min(totalDuration, elapsed);
      renderVideoFrame(ctx, w, h, opts.clips, t, opts.bakedMap, opts.fitMode, opts.transition, transDur);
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
