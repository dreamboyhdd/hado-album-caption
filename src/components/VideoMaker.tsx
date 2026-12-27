import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CopyPlus,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Music,
  Pause,
  Play,
  Plus,
  Scissors,
  SkipBack,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { DEFAULT_ADJUSTMENTS } from '../utils/colorPresets';
import { DEFAULT_TRANSFORM } from '../utils/imageTransform';
import {
  clearVideoAudioBlob,
  loadVideoAudioBlob,
  loadVideoSession,
  saveVideoAudioBlob,
  saveVideoSession,
} from '../utils/videoSessionStore';
import {
  AudioLoopMode,
  AudioTrackClip,
  bakePhotoSourceCanvas,
  computeAudioCycleCount,
  computeEffectiveAudioDuration,
  computeSmartSync,
  DEFAULT_TRANSITION_DURATION,
  exportVideoWebM,
  extractWaveformPeaks,
  formatTimecode,
  getAvailableExportFormats,
  QUALITY_PRESETS,
  renderVideoFrame,
  resolveVideoDims,
  scheduleLoopedAudioPlayback,
  VideoAspectRatio,
  VideoClip,
  VideoExportFormat,
  VideoExportQuality,
  VideoFitMode,
  VideoPhotoSource,
  VideoTransition,
} from '../utils/videoEngine';

interface VideoMakerProps {
  mode?: 'inline' | 'standalone';
  workspaceKey: string;
  folderName: string;
  photos: VideoPhotoSource[];
  onPopOut?: () => void;
  onClose: () => void;
}

type MediaFilter = 'all' | 'has-text' | 'unused';
type BinTab = 'photos' | 'audio';

const DEFAULT_CLIP_DURATION = 2.5;
const MIN_CLIP_DURATION = 0.2;
const MAX_CLIP_DURATION = 15;
const TRACK_HEADER_WIDTH = 96;
const VM_LAYOUT_KEY = 'hado:vm-layout:v1';

interface VmLayout {
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
}

const DEFAULT_VM_LAYOUT: VmLayout = {
  leftWidth: 340,
  rightWidth: 264,
  timelineHeight: 264,
};

function loadVmLayout(): VmLayout {
  try {
    const raw = localStorage.getItem(VM_LAYOUT_KEY);
    if (!raw) return DEFAULT_VM_LAYOUT;
    const p = JSON.parse(raw);
    return {
      leftWidth: typeof p.leftWidth === 'number' ? Math.max(220, Math.min(560, p.leftWidth)) : DEFAULT_VM_LAYOUT.leftWidth,
      rightWidth: typeof p.rightWidth === 'number' ? Math.max(210, Math.min(420, p.rightWidth)) : DEFAULT_VM_LAYOUT.rightWidth,
      timelineHeight: typeof p.timelineHeight === 'number' ? Math.max(190, Math.min(460, p.timelineHeight)) : DEFAULT_VM_LAYOUT.timelineHeight,
    };
  } catch {
    return DEFAULT_VM_LAYOUT;
  }
}

type VmContextMenu =
  | { kind: 'photo'; x: number; y: number; photoId: string }
  | { kind: 'clip'; x: number; y: number; clipId: string }
  | { kind: 'audio'; x: number; y: number }
  | { kind: 'video-empty'; x: number; y: number };

export const VideoMaker: React.FC<VideoMakerProps> = ({
  mode = 'inline',
  workspaceKey,
  folderName,
  photos,
  onPopOut,
  onClose,
}) => {
  const initialSessionRef = useRef(loadVideoSession(workspaceKey));
  const initS = initialSessionRef.current;

  const [binTab, setBinTab] = useState<BinTab>(initS?.binTab ?? 'photos');
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>(
    initS?.mediaFilter ?? (photos.some((p) => p.hasText) ? 'has-text' : 'all')
  );
  const [aspect, setAspect] = useState<VideoAspectRatio>(initS?.aspect ?? '9:16');
  const [fitMode, setFitMode] = useState<VideoFitMode>(initS?.fitMode ?? 'blur-fit');
  const [transition, setTransition] = useState<VideoTransition>(initS?.transition ?? 'fade');
  const [transitionDuration, setTransitionDuration] = useState<number>(
    initS?.transitionDuration ?? DEFAULT_TRANSITION_DURATION
  );
  const [pxPerSec, setPxPerSec] = useState<number>(initS?.pxPerSec ?? 88);
  const [layout, setLayout] = useState<VmLayout>(loadVmLayout);
  const [resizingHandle, setResizingHandle] = useState<'left' | 'right' | 'bottom' | null>(null);
  const [ctxMenu, setCtxMenu] = useState<VmContextMenu | null>(null);

  // Restore saved clips for this workspace (match by photoId first, then fileName fallback)
  const [clips, setClips] = useState<VideoClip[]>(() => {
    if (initS && initS.clips.length > 0) {
      const byId = new Map(photos.map((p) => [p.id, p]));
      const byName = new Map(photos.map((p) => [p.fileName.toLowerCase(), p]));
      const restored: VideoClip[] = [];
      for (const c of initS.clips) {
        const match = byId.get(c.photoId) ?? byName.get((c.fileName || '').toLowerCase());
        if (match) {
          restored.push({
            clipId: c.clipId,
            photoId: match.id,
            duration: Math.max(MIN_CLIP_DURATION, Math.min(MAX_CLIP_DURATION, c.duration || DEFAULT_CLIP_DURATION)),
          });
        }
      }
      if (restored.length > 0) return restored;
    }
    const withText = photos.filter((p) => p.hasText);
    const seed = withText.length > 0 ? withText : photos.slice(0, 10);
    return seed.map((p, idx) => ({
      clipId: `vc-${idx}-${p.id}`,
      photoId: p.id,
      duration: DEFAULT_CLIP_DURATION,
    }));
  });

  const [audioClip, setAudioClip] = useState<AudioTrackClip | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [extraPhotos, setExtraPhotos] = useState<VideoPhotoSource[]>([]);
  const [extDragZone, setExtDragZone] = useState<'bin' | 'video' | 'audio' | null>(null);
  const [tlScrollState, setTlScrollState] = useState<{ left: number; clientW: number; scrollW: number }>({
    left: 0,
    clientW: 800,
    scrollW: 800,
  });
  const extraBlobUrlsRef = useRef<string[]>([]);
  const sbTrackRef = useRef<HTMLDivElement>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedAudio, setSelectedAudio] = useState<boolean>(false);
  const [globalClipDur, setGlobalClipDur] = useState<number>(
    initS?.globalClipDur ?? DEFAULT_CLIP_DURATION
  );
  const [currentTime, setCurrentTime] = useState<number>(initS?.currentTime ?? 0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(initS?.isMuted ?? false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const exportFormats = useMemo(() => getAvailableExportFormats(), []);
  const [showExportDialog, setShowExportDialog] = useState<boolean>(false);
  const [exportFormat, setExportFormat] = useState<VideoExportFormat>(() => {
    const avail = getAvailableExportFormats();
    if (initS?.exportFormat && avail.some((f) => f.id === initS.exportFormat && f.supported)) {
      return initS.exportFormat;
    }
    return avail.find((f) => f.id === 'mp4' && f.supported)?.id ?? avail.find((f) => f.supported)?.id ?? 'webm-vp9';
  });
  const [exportQuality, setExportQuality] = useState<VideoExportQuality>(initS?.exportQuality ?? '1080p');
  const [exportFps, setExportFps] = useState<30 | 60>(initS?.exportFps ?? 30);
  const [exportFileName, setExportFileName] = useState<string>(() => {
    if (initS?.exportFileName) return initS.exportFileName;
    const safe = (folderName || 'album').replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();
    return `hado-video-${safe}`;
  });
  const [dragClipId, setDragClipId] = useState<string | null>(null);
  const [dropClipId, setDropClipId] = useState<string | null>(null);
  const [bakedTick, setBakedTick] = useState<number>(0);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const bakedMapRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const playRafRef = useRef<number | null>(null);
  const playStartWallRef = useRef<number>(0);
  const playStartTimeRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSrcsRef = useRef<AudioBufferSourceNode[]>([]);
  const exportAbortRef = useRef<AbortController | null>(null);

  const allPhotos = useMemo(() => [...photos, ...extraPhotos], [photos, extraPhotos]);

  const photoById = useMemo(() => {
    const m = new Map<string, VideoPhotoSource>();
    for (const p of allPhotos) m.set(p.id, p);
    return m;
  }, [allPhotos]);

  const usedPhotoIds = useMemo(() => new Set(clips.map((c) => c.photoId)), [clips]);

  const totalVideoDuration = useMemo(
    () => clips.reduce((sum, c) => sum + c.duration, 0),
    [clips]
  );

  const effectiveAudioDuration = useMemo(
    () => computeEffectiveAudioDuration(audioClip, totalVideoDuration),
    [audioClip, totalVideoDuration]
  );

  const audioCycleCount = useMemo(
    () => computeAudioCycleCount(audioClip, effectiveAudioDuration),
    [audioClip, effectiveAudioDuration]
  );

  const totalTimelineDuration = useMemo(() => {
    const audioEnd = audioClip ? audioClip.startTime + effectiveAudioDuration : 0;
    return Math.max(totalVideoDuration, audioEnd, 5);
  }, [totalVideoDuration, audioClip, effectiveAudioDuration]);

  const smartSuggestion = useMemo(() => {
    if (!audioClip || clips.length === 0) return null;
    const rawPerPhoto = effectiveAudioDuration / clips.length;
    if (rawPerPhoto >= 0.8) return null;
    return computeSmartSync(audioClip.duration, clips.length, 1.0, 4.0);
  }, [audioClip, clips.length, effectiveAudioDuration]);

  const filteredPhotos = useMemo(() => {
    if (mediaFilter === 'has-text') return allPhotos.filter((p) => p.hasText);
    if (mediaFilter === 'unused') return allPhotos.filter((p) => !usedPhotoIds.has(p.id));
    return allPhotos;
  }, [allPhotos, mediaFilter, usedPhotoIds]);

  const textCount = useMemo(() => allPhotos.filter((p) => p.hasText).length, [allPhotos]);

  const selectedClip = selectedClipId
    ? clips.find((c) => c.clipId === selectedClipId) ?? null
    : null;

  // Bake all timeline photo sources lazily into cached offscreen canvases for 60fps preview & export
  useEffect(() => {
    let cancelled = false;
    const needed = clips
      .map((c) => photoById.get(c.photoId))
      .filter((p): p is VideoPhotoSource => Boolean(p && !bakedMapRef.current.has(p.id)));
    if (needed.length === 0) return;

    (async () => {
      for (const src of needed) {
        const baked = await bakePhotoSourceCanvas(src, 1440);
        if (cancelled) return;
        if (baked) {
          bakedMapRef.current.set(src.id, baked);
          setBakedTick((t) => t + 1);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [clips, photoById]);

  // Draw current preview frame
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const dims = resolveVideoDims(aspect, clips, bakedMapRef.current);
    if (canvas.width !== dims.w || canvas.height !== dims.h) {
      canvas.width = dims.w;
      canvas.height = dims.h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderVideoFrame(
      ctx,
      dims.w,
      dims.h,
      clips,
      currentTime,
      bakedMapRef.current,
      fitMode,
      transition,
      transitionDuration
    );
  }, [aspect, clips, currentTime, fitMode, transition, transitionDuration, bakedTick]);

  // Stop live audio preview safely
  const stopAudioPreview = useCallback(() => {
    for (const s of audioSrcsRef.current) {
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    audioSrcsRef.current = [];
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    if (playRafRef.current !== null) {
      cancelAnimationFrame(playRafRef.current);
      playRafRef.current = null;
    }
    stopAudioPreview();
  }, [stopAudioPreview]);

  useEffect(() => {
    return () => {
      stopPlayback();
      exportAbortRef.current?.abort();
    };
  }, [stopPlayback]);

  const buildSessionSnapshot = useCallback(() => {
    return {
      clips: clips
        .map((c) => {
          const p = photoById.get(c.photoId);
          return {
            clipId: c.clipId,
            photoId: c.photoId,
            fileName: p?.fileName ?? '',
            duration: c.duration,
          };
        }),
      aspect,
      fitMode,
      transition,
      transitionDuration,
      mediaFilter,
      binTab,
      pxPerSec,
      globalClipDur,
      currentTime,
      isMuted,
      exportFormat,
      exportQuality,
      exportFps,
      exportFileName,
      audio: audioClip
        ? {
            name: audioClip.name,
            startTime: audioClip.startTime,
            trimStart: audioClip.trimStart,
            duration: audioClip.duration,
            loopMode: audioClip.loopMode,
            loopCount: audioClip.loopCount,
            volume: audioClip.volume,
            fadeIn: audioClip.fadeIn,
            fadeOut: audioClip.fadeOut,
          }
        : null,
      updatedAtMs: Date.now(),
    };
  }, [
    clips,
    photoById,
    aspect,
    fitMode,
    transition,
    transitionDuration,
    mediaFilter,
    binTab,
    pxPerSec,
    globalClipDur,
    currentTime,
    isMuted,
    exportFormat,
    exportQuality,
    exportFps,
    exportFileName,
    audioClip,
  ]);

  const flushSessionRef = useRef<() => void>(() => {});
  flushSessionRef.current = () => {
    if (!workspaceKey) return;
    saveVideoSession(workspaceKey, buildSessionSnapshot());
  };

  // Auto-save Video Maker session per album workspace (debounced) + flush on unmount / beforeunload
  useEffect(() => {
    if (!workspaceKey) return;
    const t = window.setTimeout(() => {
      flushSessionRef.current();
    }, 180);
    return () => window.clearTimeout(t);
  }, [workspaceKey, buildSessionSnapshot]);

  useEffect(() => {
    const onUnload = () => flushSessionRef.current();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      flushSessionRef.current();
    };
  }, []);

  // Restore saved audio track from IndexedDB for this album workspace
  useEffect(() => {
    let cancelled = false;
    const savedAudioMeta = initialSessionRef.current?.audio ?? null;
    if (!workspaceKey || !savedAudioMeta) return;
    (async () => {
      const saved = await loadVideoAudioBlob(workspaceKey);
      if (cancelled || !saved) return;
      try {
        const ab = await saved.blob.arrayBuffer();
        const actx = new AudioContext();
        const buffer = await actx.decodeAudioData(ab.slice(0));
        await actx.close();
        if (cancelled) return;
        const peaks = extractWaveformPeaks(buffer, 260);
        setAudioClip({
          name: savedAudioMeta.name || saved.name,
          buffer,
          peaks,
          startTime: Math.max(0, savedAudioMeta.startTime),
          trimStart: Math.max(0, Math.min(buffer.duration - 0.5, savedAudioMeta.trimStart)),
          duration: Math.max(0.5, Math.min(buffer.duration, savedAudioMeta.duration)),
          loopMode: savedAudioMeta.loopMode ?? 'once',
          loopCount: Math.max(1, Math.min(30, savedAudioMeta.loopCount ?? 2)),
          volume: savedAudioMeta.volume,
          fadeIn: savedAudioMeta.fadeIn,
          fadeOut: savedAudioMeta.fadeOut,
        });
      } catch {
        // ignore corrupted cached audio
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceKey]);

  const handleCloseWithSave = useCallback(() => {
    stopPlayback();
    flushSessionRef.current();
    onClose();
  }, [stopPlayback, onClose]);

  useEffect(() => {
    try {
      localStorage.setItem(VM_LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // ignore storage quota errors
    }
  }, [layout]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [ctxMenu]);

  const startPanelResize = (which: 'left' | 'right' | 'bottom', e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...layout };
    setResizingHandle(which);
    document.body.classList.add(which === 'bottom' ? 'is-resizing-row' : 'is-resizing-col');

    const onMove = (ev: PointerEvent) => {
      if (which === 'left') {
        const next = Math.max(220, Math.min(560, Math.round(orig.leftWidth + (ev.clientX - startX))));
        setLayout((p) => ({ ...p, leftWidth: next }));
      } else if (which === 'right') {
        const next = Math.max(210, Math.min(420, Math.round(orig.rightWidth - (ev.clientX - startX))));
        setLayout((p) => ({ ...p, rightWidth: next }));
      } else {
        const next = Math.max(190, Math.min(460, Math.round(orig.timelineHeight - (ev.clientY - startY))));
        setLayout((p) => ({ ...p, timelineHeight: next }));
      }
    };

    const onUp = () => {
      setResizingHandle(null);
      document.body.classList.remove('is-resizing-row', 'is-resizing-col');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const getClipStartTime = useCallback(
    (clipId: string) => {
      let acc = 0;
      for (const c of clips) {
        if (c.clipId === clipId) return acc;
        acc += c.duration;
      }
      return 0;
    },
    [clips]
  );

  // Esc closes Video Maker (when not exporting), Space toggles play/pause, Delete removes selection, ←/→ steps clips
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'Escape' && !isExporting && !ctxMenu) {
        e.preventDefault();
        e.stopPropagation();
        handleCloseWithSave();
      } else if (e.code === 'Space' && !isExporting) {
        e.preventDefault();
        e.stopPropagation();
        setIsPlaying((p) => !p);
      } else if (e.key === 'Delete' && !isExporting) {
        if (selectedClipId) {
          e.preventDefault();
          e.stopPropagation();
          setClips((prev) => prev.filter((c) => c.clipId !== selectedClipId));
          setSelectedClipId(null);
        } else if (selectedAudio && audioClip) {
          e.preventDefault();
          e.stopPropagation();
          stopPlayback();
          setAudioClip(null);
          setSelectedAudio(false);
          void clearVideoAudioBlob(workspaceKey);
        }
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && clips.length > 0 && !isExporting) {
        e.preventDefault();
        e.stopPropagation();
        const curIdx = selectedClipId ? clips.findIndex((c) => c.clipId === selectedClipId) : 0;
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        const nextIdx = Math.max(0, Math.min(clips.length - 1, (curIdx < 0 ? 0 : curIdx) + delta));
        const target = clips[nextIdx];
        setSelectedClipId(target.clipId);
        setSelectedAudio(false);
        stopPlayback();
        let acc = 0;
        for (let i = 0; i < nextIdx; i++) acc += clips[i].duration;
        setCurrentTime(acc);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isExporting, ctxMenu, handleCloseWithSave, stopPlayback, selectedClipId, selectedAudio, audioClip, clips, workspaceKey]);

  // Drive playback loop + synced Web Audio playback
  useEffect(() => {
    if (!isPlaying) {
      if (playRafRef.current !== null) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = null;
      }
      stopAudioPreview();
      return;
    }

    const dur = totalVideoDuration;
    if (dur <= 0) {
      setIsPlaying(false);
      return;
    }

    const startT = currentTime >= dur - 0.02 ? 0 : currentTime;
    playStartTimeRef.current = startT;
    playStartWallRef.current = performance.now();

    if (audioClip && !isMuted) {
      const audioEnd = audioClip.startTime + effectiveAudioDuration;
      if (startT < audioEnd) {
        try {
          const actx = new AudioContext();
          const scheduled = scheduleLoopedAudioPlayback(
            actx,
            actx.destination,
            audioClip,
            dur,
            startT
          );
          if (scheduled.sources.length > 0) {
            audioCtxRef.current = actx;
            audioSrcsRef.current = scheduled.sources;
          } else {
            actx.close().catch(() => {});
          }
        } catch {
          // ignore Web Audio failure
        }
      }
    }

    const step = () => {
      const elapsed = (performance.now() - playStartWallRef.current) / 1000;
      const next = playStartTimeRef.current + elapsed;
      if (next >= dur) {
        setCurrentTime(dur);
        stopPlayback();
        return;
      }
      setCurrentTime(next);
      playRafRef.current = requestAnimationFrame(step);
    };
    playRafRef.current = requestAnimationFrame(step);

    return () => {
      if (playRafRef.current !== null) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = null;
      }
      stopAudioPreview();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, isMuted]);

  const handleAddPhoto = (photoId: string, insertAfterClipId?: string | null) => {
    const newClip: VideoClip = {
      clipId: `vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      photoId,
      duration: globalClipDur,
    };
    setClips((prev) => {
      if (insertAfterClipId) {
        const idx = prev.findIndex((c) => c.clipId === insertAfterClipId);
        if (idx >= 0) {
          const next = [...prev];
          next.splice(idx + 1, 0, newClip);
          return next;
        }
      }
      return [...prev, newClip];
    });
    setSelectedClipId(newClip.clipId);
    setSelectedAudio(false);
  };

  const handleDuplicateClip = (clipId: string) => {
    setClips((prev) => {
      const idx = prev.findIndex((c) => c.clipId === clipId);
      if (idx < 0) return prev;
      const src = prev[idx];
      const copy: VideoClip = {
        clipId: `vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        photoId: src.photoId,
        duration: src.duration,
      };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      setSelectedClipId(copy.clipId);
      return next;
    });
  };

  const handleNudgeClip = (clipId: string, delta: -1 | 1) => {
    setClips((prev) => {
      const idx = prev.findIndex((c) => c.clipId === clipId);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const openVmMenu = (menu: VmContextMenu, menuW = 228, menuH = 190) => {
    const x = Math.max(8, Math.min(menu.x, window.innerWidth - menuW - 8));
    const y = Math.max(8, Math.min(menu.y, window.innerHeight - menuH - 8));
    setCtxMenu({ ...menu, x, y });
  };

  const handleAddAllFiltered = () => {
    if (filteredPhotos.length === 0) return;
    const next = filteredPhotos.map((p, idx) => ({
      clipId: `vc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      photoId: p.id,
      duration: DEFAULT_CLIP_DURATION,
    }));
    setClips((prev) => [...prev, ...next]);
  };

  const handleClearTimeline = () => {
    stopPlayback();
    setClips([]);
    setSelectedClipId(null);
    setCurrentTime(0);
  };

  const handleRemoveClip = (clipId: string) => {
    setClips((prev) => prev.filter((c) => c.clipId !== clipId));
    if (selectedClipId === clipId) setSelectedClipId(null);
  };

  const handleUpdateClipDuration = (clipId: string, duration: number) => {
    const clamped = Math.max(MIN_CLIP_DURATION, Math.min(MAX_CLIP_DURATION, Math.round(duration * 100) / 100));
    setClips((prev) => prev.map((c) => (c.clipId === clipId ? { ...c, duration: clamped } : c)));
  };

  const handleApplyDurationToAll = (duration: number) => {
    const clamped = Math.max(MIN_CLIP_DURATION, Math.min(MAX_CLIP_DURATION, Math.round(duration * 100) / 100));
    setGlobalClipDur(clamped);
    setClips((prev) => prev.map((c) => ({ ...c, duration: clamped })));
    // Auto-cap transition duration cleanly to <= 25% of clip length so transitions never look sluggish on short clips!
    setTransitionDuration((td) =>
      Math.min(td, Math.max(0.05, Math.round(clamped * 0.25 * 20) / 20))
    );
  };

  const handleAudioUpload = async (file: File) => {
    setAudioError(null);
    try {
      const ab = await file.arrayBuffer();
      const actx = new AudioContext();
      const buffer = await actx.decodeAudioData(ab.slice(0));
      await actx.close();
      const peaks = extractWaveformPeaks(buffer, 260);
      setAudioClip({
        name: file.name,
        buffer,
        peaks,
        startTime: 0,
        trimStart: 0,
        duration: Math.max(0.5, buffer.duration),
        loopMode: 'once',
        loopCount: 2,
        volume: 0.9,
        fadeIn: 0.3,
        fadeOut: 0.8,
      });
      setSelectedAudio(true);
      setSelectedClipId(null);
      void saveVideoAudioBlob(workspaceKey, file.name, file);
    } catch {
      setAudioError('Không đọc được file âm thanh này. Hãy thử MP3, WAV, M4A hoặc OGG.');
    }
  };

  // Classic CapCut helper: fit audio duration to total photos duration (auto-loop if short, auto-trim if long)
  const handleTrimAudioToVideo = () => {
    if (!audioClip || totalVideoDuration <= 0) return;
    const avail = Math.max(0.5, totalVideoDuration - audioClip.startTime);
    if (audioClip.duration < avail - 0.1) {
      setAudioClip((prev) => (prev ? { ...prev, loopMode: 'auto-loop' } : prev));
    } else {
      const maxLen = Math.max(0.5, audioClip.buffer.duration - audioClip.trimStart);
      const targetLen = Math.max(0.5, Math.min(maxLen, avail));
      setAudioClip((prev) =>
        prev ? { ...prev, loopMode: 'auto-trim', duration: Math.round(targetLen * 100) / 100 } : prev
      );
    }
  };

  // Classic CapCut helper: spread all photos evenly across effective (looped) audio track length
  const handleMatchPhotosToAudio = () => {
    if (!audioClip || clips.length === 0) return;
    const targetDur =
      audioClip.loopMode === 'auto-loop' || audioClip.loopMode === 'auto-trim'
        ? computeEffectiveAudioDuration(audioClip, totalVideoDuration)
        : effectiveAudioDuration;
    const perPhoto = Math.max(
      MIN_CLIP_DURATION,
      Math.min(MAX_CLIP_DURATION, Math.round((targetDur / clips.length) * 100) / 100)
    );
    setGlobalClipDur(perPhoto);
    setClips((prev) => prev.map((c) => ({ ...c, duration: perPhoto })));
    // Always scale transition duration immediately so UI & preview match short clips cleanly!
    setTransitionDuration((td) =>
      Math.min(td, Math.max(0.05, Math.round(perPhoto * 0.25 * 20) / 20))
    );
  };

  // CapCut Smart Balance: automatically loops short audio enough times so every photo & transition runs smoothly!
  const handleSmartBalance = () => {
    if (!audioClip || clips.length === 0) return;
    const plan = computeSmartSync(audioClip.duration, clips.length, 1.0, 4.0);
    setAudioClip((prev) =>
      prev ? { ...prev, loopMode: plan.loopMode, loopCount: plan.loopCount } : prev
    );
    setGlobalClipDur(plan.perPhoto);
    setClips((prev) => prev.map((c) => ({ ...c, duration: plan.perPhoto })));
    // Keep transition safely proportional
    setTransitionDuration((td) => Math.min(td, Math.max(0.15, Math.round(plan.perPhoto * 0.35 * 20) / 20)));
  };

  const handleSetAudioLoopMode = (mode: AudioLoopMode, count?: number) => {
    setAudioClip((prev) =>
      prev
        ? {
            ...prev,
            loopMode: mode,
            loopCount: count !== undefined ? Math.max(1, Math.min(30, count)) : prev.loopCount,
          }
        : prev
    );
  };

  // Scrub playhead by clicking or dragging on the time ruler
  const startRulerScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    stopPlayback();
    const rulerEl = e.currentTarget;
    const updateFromClientX = (clientX: number) => {
      const rect = rulerEl.getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left);
      const t = Math.max(0, Math.min(totalTimelineDuration, x / pxPerSec));
      setCurrentTime(t);
    };
    updateFromClientX(e.clientX);

    const onMove = (ev: PointerEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Resize photo clip duration by dragging its right edge handle
  const startClipResize = (clip: VideoClip, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    stopPlayback();
    const startX = e.clientX;
    const origDur = clip.duration;
    setSelectedClipId(clip.clipId);
    setSelectedAudio(false);

    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      handleUpdateClipDuration(clip.clipId, origDur + dt);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Drag audio track body (offset startTime) OR left edge (trimStart) OR right edge (duration)
  const startAudioDrag = (mode: 'move' | 'trim-left' | 'trim-right', e: React.PointerEvent) => {
    if (!audioClip) return;
    e.stopPropagation();
    e.preventDefault();
    stopPlayback();
    setSelectedAudio(true);
    setSelectedClipId(null);

    const startX = e.clientX;
    const orig = { ...audioClip };
    const bufDur = orig.buffer.duration;

    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      setAudioClip((prev) => {
        if (!prev) return prev;
        if (mode === 'move') {
          const nextStart = Math.max(0, Math.round((orig.startTime + dt) * 10) / 10);
          return { ...prev, startTime: nextStart };
        }
        if (mode === 'trim-right') {
          const maxLen = Math.max(0.5, bufDur - orig.trimStart);
          const nextDur = Math.max(0.5, Math.min(maxLen, orig.duration + dt));
          return { ...prev, duration: Math.round(nextDur * 10) / 10 };
        }
        // trim-left: move startTime forward/backward while adjusting trimStart & duration together
        const minDt = Math.max(-orig.trimStart, -orig.startTime);
        const maxDt = orig.duration - 0.5;
        const clampedDt = Math.max(minDt, Math.min(maxDt, dt));
        return {
          ...prev,
          startTime: Math.max(0, Math.round((orig.startTime + clampedDt) * 10) / 10),
          trimStart: Math.max(0, Math.round((orig.trimStart + clampedDt) * 10) / 10),
          duration: Math.max(0.5, Math.round((orig.duration - clampedDt) * 10) / 10),
        };
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Reorder clips via timeline drag-and-drop
  const moveClipOnTimeline = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    setClips((prev) => {
      const fi = prev.findIndex((c) => c.clipId === fromId);
      const ti = prev.findIndex((c) => c.clipId === toId);
      if (fi < 0 || ti < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(fi, 1);
      next.splice(ti, 0, moved);
      return next;
    });
  };

  const handleExport = async () => {
    if (clips.length === 0 || isExporting) return;
    setShowExportDialog(false);
    stopPlayback();
    setExportNotice(null);
    setExportProgress(0);
    setIsExporting(true);
    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      // Ensure every timeline photo is baked before recording starts
      for (const c of clips) {
        if (!bakedMapRef.current.has(c.photoId)) {
          const src = photoById.get(c.photoId);
          if (src) {
            const baked = await bakePhotoSourceCanvas(src, 1920);
            if (baked) bakedMapRef.current.set(src.id, baked);
          }
        }
      }

      const { blob, ext } = await exportVideoWebM({
        clips,
        audioClip,
        bakedMap: bakedMapRef.current,
        aspect,
        fitMode,
        transition,
        transitionDuration,
        format: exportFormat,
        quality: exportQuality,
        fps: exportFps,
        onProgress: (r) => setExportProgress(r),
        signal: controller.signal,
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const cleanName = (exportFileName.trim() || 'hado-video').replace(/[\\/:*?"<>|]+/g, '-');
      a.href = url;
      a.download = `${cleanName}.${ext}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setExportNotice(`Đã xuất ${cleanName}.${ext} (${formatTimecode(totalVideoDuration)})!`);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setExportNotice(err instanceof Error ? err.message : 'Lỗi khi xuất video.');
      }
    } finally {
      setIsExporting(false);
      exportAbortRef.current = null;
    }
  };

  const timelineWidthPx = Math.max(640, Math.ceil((totalTimelineDuration + 2) * pxPerSec));
  const rulerTicks = useMemo(() => {
    const step = pxPerSec >= 80 ? 1 : pxPerSec >= 40 ? 2 : 5;
    const list: number[] = [];
    for (let s = 0; s <= Math.ceil(totalTimelineDuration + 2); s += step) {
      list.push(s);
    }
    return list;
  }, [pxPerSec, totalTimelineDuration]);

  useEffect(() => {
    return () => {
      for (const u of extraBlobUrlsRef.current) URL.revokeObjectURL(u);
      extraBlobUrlsRef.current = [];
    };
  }, []);

  const syncTimelineScrollbar = useCallback(() => {
    const el = timelineScrollRef.current;
    if (!el) return;
    setTlScrollState({
      left: el.scrollLeft,
      clientW: el.clientWidth,
      scrollW: el.scrollWidth,
    });
  }, []);

  useEffect(() => {
    syncTimelineScrollbar();
    const el = timelineScrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncTimelineScrollbar());
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncTimelineScrollbar, pxPerSec, totalTimelineDuration, clips.length, layout.leftWidth, layout.rightWidth]);

  const handleExternalFilesDrop = useCallback(
    async (files: FileList) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      const audioFile = list.find(
        (f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac|opus)$/i.test(f.name)
      );
      const imageFiles = list.filter(
        (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(f.name)
      );

      if (audioFile) {
        await handleAudioUpload(audioFile);
        setBinTab('audio');
      }

      if (imageFiles.length > 0) {
        const addedPhotos: VideoPhotoSource[] = [];
        const addedClips: VideoClip[] = [];
        const stamp = Date.now();
        for (let i = 0; i < imageFiles.length; i++) {
          const f = imageFiles[i];
          const url = URL.createObjectURL(f);
          extraBlobUrlsRef.current.push(url);
          const id = `vm-ext-${stamp}-${i}-${f.name}`;
          addedPhotos.push({
            id,
            fileName: f.name,
            imageUrl: url,
            backupUrl: url,
            hasText: false,
            isDirty: false,
            layers: [],
            adjustments: { ...DEFAULT_ADJUSTMENTS },
            transform: { ...DEFAULT_TRANSFORM, crop: { ...DEFAULT_TRANSFORM.crop } },
            preferBackup: false,
          });
          addedClips.push({
            clipId: `vc-ext-${stamp}-${i}-${Math.random().toString(36).slice(2, 5)}`,
            photoId: id,
            duration: globalClipDur,
          });
        }
        setExtraPhotos((prev) => [...prev, ...addedPhotos]);
        setClips((prev) => [...prev, ...addedClips]);
        setSelectedClipId(addedClips[0].clipId);
        setSelectedAudio(false);
        if (!audioFile) setBinTab('photos');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [globalClipDur]
  );

  const isExternalFileDrag = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes('Files');

  // Leave exact room for toolbar (32px) + ruler (26px) + audio track (64px) + custom scrollbar (20px) = 142px
  const videoTrackHeight = Math.max(68, layout.timelineHeight - 142);
  const currentVideoDims = resolveVideoDims(aspect, clips, bakedMapRef.current);

  return (
    <div className="vm-overlay">
      {/* Top Bar */}
      <header className="vm-topbar">
        <div className="vm-topbar-left">
          {mode === 'inline' && (
            <>
              <button
                type="button"
                className="gal-btn gal-btn-ghost"
                onClick={handleCloseWithSave}
                disabled={isExporting}
              >
                <ArrowLeft size={14} />
                <span>Quay lại</span>
              </button>
              <span className="gal-divider" />
            </>
          )}
          <Film size={15} style={{ color: 'var(--accent)' }} />
          <span className="vm-title">Tạo video nhanh</span>
          <span className="gallery-folder-pill">{folderName || 'Album'}</span>
          <span className="vm-dur-pill">
            {clips.length} ảnh • {formatTimecode(totalVideoDuration)}
          </span>
        </div>

        <div className="vm-topbar-right">
          {mode === 'inline' && onPopOut && (
            <button
              type="button"
              className="gal-btn gal-btn-subtle"
              onClick={() => {
                stopPlayback();
                flushSessionRef.current();
                onPopOut();
              }}
              disabled={isExporting}
              title="Mở trình tạo video thành cửa sổ riêng độc lập"
            >
              <ExternalLink size={13} />
              <span>Cửa sổ riêng</span>
            </button>
          )}
          <div className="gal-seg" title={`Độ phân giải xuất: ${currentVideoDims.w}×${currentVideoDims.h}`}>
            {(
              [
                { id: '9:16', label: '9:16', title: '1080×1920 — chuẩn TikTok / Reels / Shorts' },
                { id: '1:1', label: '1:1', title: '1080×1080 — vuông (Facebook / Instagram)' },
                { id: '16:9', label: '16:9', title: '1920×1080 — ngang Full HD (YouTube)' },
                { id: 'original', label: 'Gốc', title: 'Theo đúng tỉ lệ ảnh đầu tiên trong timeline' },
              ] as Array<{ id: VideoAspectRatio; label: string; title: string }>
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                className={`gal-seg-btn ${aspect === r.id ? 'is-active' : ''}`}
                onClick={() => setAspect(r.id)}
                title={r.title}
              >
                {r.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="gal-btn gal-btn-primary"
            disabled={clips.length === 0 || isExporting}
            onClick={() => {
              stopPlayback();
              setShowExportDialog(true);
            }}
          >
            {isExporting ? (
              <span className="spinner" style={{ width: 12, height: 12 }} />
            ) : (
              <Download size={14} />
            )}
            <span>{isExporting ? `Đang xuất ${Math.round(exportProgress * 100)}%` : 'Xuất video'}</span>
          </button>
          {mode === 'standalone' && !document.body.classList.contains('is-electron') && (
            <button
              type="button"
              className="gal-btn gal-btn-icon gal-btn-ghost"
              onClick={handleCloseWithSave}
              disabled={isExporting}
              title="Đóng cửa sổ"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </header>

      {/* Upper 3-panel CapCut workspace with draggable splitters */}
      <div
        className="vm-main"
        style={{
          gridTemplateColumns: `${layout.leftWidth}px 5px minmax(0, 1fr) 5px ${layout.rightWidth}px`,
        }}
      >
        {/* Left: Media Bin (accepts dropped external images & audio) */}
        <aside
          className={`vm-bin ${extDragZone === 'bin' ? 'is-ext-dragover' : ''}`}
          onDragOver={(e) => {
            if (!isExternalFileDrag(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            if (extDragZone !== 'bin') setExtDragZone('bin');
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setExtDragZone(null);
            }
          }}
          onDrop={(e) => {
            if (!isExternalFileDrag(e)) return;
            e.preventDefault();
            setExtDragZone(null);
            if (e.dataTransfer.files?.length) void handleExternalFilesDrop(e.dataTransfer.files);
          }}
        >
          <div className="vm-bin-tabs">
            <button
              type="button"
              className={`vm-bin-tab ${binTab === 'photos' ? 'is-active' : ''}`}
              onClick={() => setBinTab('photos')}
            >
              <ImageIcon size={13} />
              <span>Ảnh ({allPhotos.length})</span>
            </button>
            <button
              type="button"
              className={`vm-bin-tab ${binTab === 'audio' ? 'is-active' : ''}`}
              onClick={() => setBinTab('audio')}
            >
              <Music size={13} />
              <span>Âm thanh</span>
            </button>
          </div>

          {binTab === 'photos' ? (
            <>
              <div className="vm-bin-filters">
                <button
                  type="button"
                  className={`vm-chip ${mediaFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => setMediaFilter('all')}
                >
                  Tất cả ({allPhotos.length})
                </button>
                <button
                  type="button"
                  className={`vm-chip ${mediaFilter === 'has-text' ? 'is-active' : ''}`}
                  onClick={() => setMediaFilter('has-text')}
                >
                  Đã có chữ ({textCount})
                </button>
                <button
                  type="button"
                  className={`vm-chip ${mediaFilter === 'unused' ? 'is-active' : ''}`}
                  onClick={() => setMediaFilter('unused')}
                >
                  Chưa thêm
                </button>
              </div>
              <div className="vm-bin-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={filteredPhotos.length === 0}
                  onClick={handleAddAllFiltered}
                >
                  <Plus size={12} /> Thêm tất cả ({filteredPhotos.length})
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={clips.length === 0}
                  onClick={handleClearTimeline}
                >
                  Xoá hết
                </button>
              </div>
              <div className="vm-photo-grid">
                {filteredPhotos.length === 0 ? (
                  <div className="vm-bin-empty">
                    {mediaFilter === 'has-text'
                      ? 'Chưa có ảnh nào được thêm chữ. Chuyển sang "Tất cả" để chọn ảnh.'
                      : 'Không có ảnh nào trong mục lọc này.'}
                  </div>
                ) : (
                  filteredPhotos.map((p, idx) => {
                    const inTimeline = usedPhotoIds.has(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`vm-photo-card ${inTimeline ? 'is-used' : ''}`}
                        onClick={() => handleAddPhoto(p.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openVmMenu({ kind: 'photo', x: e.clientX, y: e.clientY, photoId: p.id }, 220, 100);
                        }}
                        title={`Bấm để thêm "${p.fileName}" vào timeline (Chuột phải để thêm tuỳ chọn)`}
                      >
                        <img src={p.imageUrl} alt={p.fileName} loading="lazy" decoding="async" />
                        <span className="vm-photo-idx">{String(idx + 1).padStart(2, '0')}</span>
                        {p.hasText && <span className="vm-text-badge">T</span>}
                        <span className="vm-add-badge">
                          <Plus size={12} />
                        </span>
                        <span className="vm-photo-name">{p.fileName}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <div className="vm-audio-bin">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleAudioUpload(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="vm-audio-upload"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={22} />
                <span>Chọn nhạc / âm thanh</span>
                <small>MP3, WAV, M4A, OGG</small>
              </button>

              {audioError && <div className="vm-audio-error">{audioError}</div>}

              {audioClip && (
                <div className="vm-audio-card">
                  <div className="vm-audio-card-head">
                    <Music size={14} style={{ color: '#34d399', flexShrink: 0 }} />
                    <span className="vm-audio-card-name" title={audioClip.name}>
                      {audioClip.name}
                    </span>
                    <button
                      type="button"
                      className="tiny-btn danger"
                      onClick={() => {
                        stopPlayback();
                        setAudioClip(null);
                        setSelectedAudio(false);
                        void clearVideoAudioBlob(workspaceKey);
                      }}
                      title="Xoá âm thanh"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="vm-audio-card-meta">
                    1 vòng: {formatTimecode(audioClip.duration)} / gốc {formatTimecode(audioClip.buffer.duration)}
                    <br />
                    Tổng phát: <strong>{formatTimecode(effectiveAudioDuration)}</strong>{' '}
                    {audioCycleCount > 1.02 && (
                      <span className="vm-loop-pill">×{audioCycleCount.toFixed(audioCycleCount % 1 === 0 ? 0 : 1)}</span>
                    )}
                  </div>
                  <div className="vm-loop-btn-row">
                    {(
                      [
                        { id: 'once', label: '1×', count: 1 },
                        { id: 'count', label: '2×', count: 2 },
                        { id: 'count', label: '3×', count: 3 },
                        { id: 'auto-loop', label: 'Tự lặp', count: undefined },
                        { id: 'auto-trim', label: 'Tự cắt', count: undefined },
                      ] as const
                    ).map((opt) => {
                      const active =
                        opt.id === 'count'
                          ? audioClip.loopMode === 'count' && audioClip.loopCount === opt.count
                          : audioClip.loopMode === opt.id;
                      return (
                        <button
                          key={`${opt.id}-${opt.label}`}
                          type="button"
                          className={`vm-chip ${active ? 'is-active' : ''}`}
                          onClick={() => handleSetAudioLoopMode(opt.id, opt.count)}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm vm-btn-fit-music"
                    style={{ width: '100%' }}
                    onClick={handleSmartBalance}
                    disabled={clips.length === 0}
                  >
                    Tự cân bằng ảnh & nhạc
                  </button>
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Left splitter */}
        <div
          className={`split-handle-v ${resizingHandle === 'left' ? 'is-dragging' : ''}`}
          onPointerDown={(e) => startPanelResize('left', e)}
          onDoubleClick={() => setLayout((p) => ({ ...p, leftWidth: DEFAULT_VM_LAYOUT.leftWidth }))}
          title="Kéo trái/phải để đổi độ rộng kho ảnh (double-click đặt lại)"
        />

        {/* Center: Live Player Preview */}
        <section className="vm-preview-stage">
          <div className="vm-preview-wrap">
            {clips.length === 0 ? (
              <div className="vm-preview-empty">
                <Film size={32} />
                <div>Bấm ảnh ở cột trái để đưa vào timeline</div>
              </div>
            ) : (
              <canvas
                ref={previewCanvasRef}
                className={`vm-preview-canvas ratio-${aspect.replace(':', '-')}`}
              />
            )}
          </div>

          <div className="vm-transport">
            <button
              type="button"
              className="tb-icon-btn"
              onClick={() => {
                stopPlayback();
                setCurrentTime(0);
              }}
              title="Về đầu video"
            >
              <SkipBack size={14} />
            </button>
            <button
              type="button"
              className="vm-play-btn"
              disabled={clips.length === 0}
              onClick={() => setIsPlaying((p) => !p)}
              title={isPlaying ? 'Tạm dừng (Space)' : 'Phát thử (Space)'}
            >
              {isPlaying ? <Pause size={15} /> : <Play size={15} style={{ marginLeft: 2 }} />}
            </button>
            <span className="vm-timecode">
              {formatTimecode(currentTime)} <span>/ {formatTimecode(totalVideoDuration)}</span>
            </span>
            <button
              type="button"
              className="tb-icon-btn"
              onClick={() => setIsMuted((m) => !m)}
              title={isMuted ? 'Bật tiếng' : 'Tắt tiếng'}
            >
              {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          </div>
          {exportNotice && <div className="vm-export-notice">{exportNotice}</div>}
        </section>

        {/* Right splitter */}
        <div
          className={`split-handle-v ${resizingHandle === 'right' ? 'is-dragging' : ''}`}
          onPointerDown={(e) => startPanelResize('right', e)}
          onDoubleClick={() => setLayout((p) => ({ ...p, rightWidth: DEFAULT_VM_LAYOUT.rightWidth }))}
          title="Kéo trái/phải để đổi độ rộng cột thuộc tính (double-click đặt lại)"
        />

        {/* Right: Properties Inspector */}
        <aside className="vm-inspector">
          <div className="vm-insp-section">
            <div className="vm-insp-title">Khung hình & Chuyển cảnh</div>
            <label className="vm-field">
              <span>Kiểu khớp ảnh</span>
              <select
                value={fitMode}
                onChange={(e) => setFitMode(e.target.value as VideoFitMode)}
                className="gallery-sep-select"
              >
                <option value="blur-fit">Vừa khung (nền mờ)</option>
                <option value="cover">Phủ kín khung hình</option>
              </select>
            </label>
            <label className="vm-field">
              <span>Hiệu ứng chuyển ảnh</span>
              <select
                value={transition}
                onChange={(e) => setTransition(e.target.value as VideoTransition)}
                className="gallery-sep-select"
              >
                <option value="fade">Mờ dần (Fade)</option>
                <option value="zoom">Zoom vào (Ken Burns)</option>
                <option value="zoom-out">Zoom ra nhẹ</option>
                <option value="slide-left">Trượt sang trái</option>
                <option value="slide-right">Trượt sang phải</option>
                <option value="none">Không hiệu ứng</option>
              </select>
            </label>
            {(transition === 'fade' || transition === 'slide-left' || transition === 'slide-right') && (() => {
              const shortestClip =
                clips.length > 0 ? Math.min(...clips.map((c) => c.duration)) : globalClipDur;
              const effectiveTrans = Math.min(transitionDuration, Math.max(0.03, shortestClip * 0.3));
              const isCapped = effectiveTrans < transitionDuration - 0.01;
              return (
                <div className="vm-field">
                  <div className="vm-dur-all-head">
                    <span>Thời lượng chuyển cảnh</span>
                    <span className="vm-dur-all-val">
                      {transitionDuration.toFixed(2)}s
                      {isCapped ? ` (≈${effectiveTrans.toFixed(2)}s)` : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={1.2}
                    step={0.05}
                    value={transitionDuration}
                    onChange={(e) => setTransitionDuration(Number(e.target.value))}
                  />
                  <small className="vm-hint-inline">
                    {isCapped
                      ? `Tự rút gọn còn ${effectiveTrans.toFixed(2)}s/clip để khớp clip ngắn (${shortestClip.toFixed(2)}s).`
                      : 'Tự giới hạn ≤ 30% độ dài clip để không bị giật/đứng.'}
                  </small>
                </div>
              );
            })()}
          </div>

          <div className="vm-insp-section">
            <div className="vm-insp-title">Thời lượng & Đồng bộ nhạc</div>
            <div className="vm-field">
              <div className="vm-dur-all-head">
                <span>Mỗi ảnh</span>
                <span className="vm-dur-all-val">{globalClipDur.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={MIN_CLIP_DURATION}
                max={MAX_CLIP_DURATION}
                step={0.1}
                value={globalClipDur}
                onChange={(e) => setGlobalClipDur(Number(e.target.value))}
              />
            </div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={clips.length === 0}
              onClick={() => handleApplyDurationToAll(globalClipDur)}
            >
              Áp dụng {globalClipDur.toFixed(2)}s cho {clips.length} ảnh
            </button>
            {audioClip && clips.length > 0 && (
              <>
                <div className="vm-field" style={{ marginTop: 2 }}>
                  <div className="vm-dur-all-head">
                    <span>Chế độ lặp nhạc</span>
                    <span className="vm-loop-pill">
                      {audioClip.loopMode === 'auto-loop'
                        ? `Tự lặp (${audioCycleCount.toFixed(1)}×)`
                        : audioClip.loopMode === 'auto-trim'
                          ? 'Tự cắt vừa ảnh'
                          : audioClip.loopMode === 'count'
                            ? `Lặp ${audioClip.loopCount}×`
                            : '1 lần'}
                    </span>
                  </div>
                  <div className="vm-loop-btn-row">
                    <button
                      type="button"
                      className={`vm-chip ${audioClip.loopMode === 'once' ? 'is-active' : ''}`}
                      onClick={() => handleSetAudioLoopMode('once', 1)}
                    >
                      1×
                    </button>
                    <button
                      type="button"
                      className={`vm-chip ${
                        audioClip.loopMode === 'count' && audioClip.loopCount === 2 ? 'is-active' : ''
                      }`}
                      onClick={() => handleSetAudioLoopMode('count', 2)}
                    >
                      2×
                    </button>
                    <button
                      type="button"
                      className={`vm-chip ${
                        audioClip.loopMode === 'count' && audioClip.loopCount === 3 ? 'is-active' : ''
                      }`}
                      onClick={() => handleSetAudioLoopMode('count', 3)}
                    >
                      3×
                    </button>
                    <button
                      type="button"
                      className={`vm-chip ${audioClip.loopMode === 'auto-loop' ? 'is-active' : ''}`}
                      onClick={() => handleSetAudioLoopMode('auto-loop')}
                      title="Tự động lặp bài nhạc vừa khít tổng thời lượng ảnh"
                    >
                      Tự lặp
                    </button>
                    <button
                      type="button"
                      className={`vm-chip ${audioClip.loopMode === 'auto-trim' ? 'is-active' : ''}`}
                      onClick={() => handleSetAudioLoopMode('auto-trim')}
                      title="Tự cắt ngắn bài nhạc vừa tổng thời lượng ảnh"
                    >
                      Tự cắt
                    </button>
                  </div>
                  {audioClip.loopMode === 'count' && (
                    <div className="vm-loop-count-row">
                      <span>Số lần lặp:</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        className="vm-loop-input"
                        value={audioClip.loopCount}
                        onChange={(e) =>
                          handleSetAudioLoopMode('count', Number(e.target.value) || 1)
                        }
                      />
                      <span className="vm-loop-total">
                        = {formatTimecode(effectiveAudioDuration)}
                      </span>
                    </div>
                  )}
                </div>

                {smartSuggestion && (
                  <div className="vm-sync-warn">
                    <div>
                      Nhạc hơi ngắn cho <strong>{clips.length} ảnh</strong> (chỉ{' '}
                      {(effectiveAudioDuration / clips.length).toFixed(2)}s/ảnh).
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm vm-btn-fit-music"
                      style={{ width: '100%' }}
                      onClick={handleSmartBalance}
                    >
                      Cân bằng: lặp {smartSuggestion.loopCount}× ({smartSuggestion.perPhoto.toFixed(2)}s/ảnh)
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn-sm vm-btn-fit-music"
                  onClick={handleSmartBalance}
                  title="Tự tính số lần lặp nhạc & thời lượng mỗi ảnh hợp lý (≥ 1s/ảnh)"
                >
                  Cân bằng tự động (ảnh + nhạc)
                </button>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleMatchPhotosToAudio}
                    title="Chia đều ảnh vừa tổng thời lượng nhạc hiện tại (đã tính lặp)"
                  >
                    Ảnh khớp nhạc
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleTrimAudioToVideo}
                    title="Tự lặp nếu nhạc ngắn hơn hoặc cắt nếu nhạc dài hơn ảnh"
                  >
                    Nhạc vừa ảnh
                  </button>
                </div>
                <div className="vm-fit-meta">
                  Nhạc: <strong>{formatTimecode(effectiveAudioDuration)}</strong> • Ảnh:{' '}
                  <strong>{formatTimecode(totalVideoDuration)}</strong>
                </div>
              </>
            )}
          </div>

          {selectedClip && (
            <div className="vm-insp-section">
              <div className="vm-insp-title">Ảnh đang chọn</div>
              <div className="vm-field">
                <span>Thời lượng: {selectedClip.duration.toFixed(1)}s</span>
                <input
                  type="range"
                  min={MIN_CLIP_DURATION}
                  max={MAX_CLIP_DURATION}
                  step={0.1}
                  value={selectedClip.duration}
                  onChange={(e) =>
                    handleUpdateClipDuration(selectedClip.clipId, Number(e.target.value))
                  }
                />
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => handleApplyDurationToAll(selectedClip.duration)}
              >
                Áp dụng {selectedClip.duration.toFixed(1)}s cho tất cả
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => handleRemoveClip(selectedClip.clipId)}
              >
                <Trash2 size={12} /> Xoá ảnh khỏi timeline
              </button>
            </div>
          )}

          {selectedAudio && audioClip && (
            <div className="vm-insp-section">
              <div className="vm-insp-title">Âm thanh</div>
              <div className="vm-field">
                <span>Âm lượng: {Math.round(audioClip.volume * 100)}%</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioClip.volume}
                  onChange={(e) =>
                    setAudioClip((p) => (p ? { ...p, volume: Number(e.target.value) } : p))
                  }
                />
              </div>
              <div className="vm-field">
                <span>Fade In: {audioClip.fadeIn.toFixed(1)}s</span>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.1}
                  value={audioClip.fadeIn}
                  onChange={(e) =>
                    setAudioClip((p) => (p ? { ...p, fadeIn: Number(e.target.value) } : p))
                  }
                />
              </div>
              <div className="vm-field">
                <span>Fade Out: {audioClip.fadeOut.toFixed(1)}s</span>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.1}
                  value={audioClip.fadeOut}
                  onChange={(e) =>
                    setAudioClip((p) => (p ? { ...p, fadeOut: Number(e.target.value) } : p))
                  }
                />
              </div>
              <button type="button" className="btn btn-sm" onClick={handleTrimAudioToVideo}>
                Cắt nhạc khớp tổng ảnh
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={clips.length === 0}
                onClick={handleMatchPhotosToAudio}
              >
                Chia đều ảnh theo nhạc
              </button>
            </div>
          )}
        </aside>
      </div>

      {/* Horizontal splitter above Timeline */}
      <div
        className={`split-handle-h ${resizingHandle === 'bottom' ? 'is-dragging' : ''}`}
        onPointerDown={(e) => startPanelResize('bottom', e)}
        onDoubleClick={() => setLayout((p) => ({ ...p, timelineHeight: DEFAULT_VM_LAYOUT.timelineHeight }))}
        title="Kéo lên/xuống để phóng to/thu nhỏ Timeline & ảnh xem trước (double-click đặt lại)"
      />

      {/* Bottom: CapCut-style Multi-track Timeline */}
      <section className="vm-timeline" style={{ height: layout.timelineHeight }}>
        <div className="vm-tl-toolbar">
          <div className="vm-tl-tools-left">
            <span className="vm-tl-label">Timeline</span>
            {audioClip && (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={handleSmartBalance}
                  disabled={clips.length === 0}
                >
                  Cân bằng tự động
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() =>
                    handleSetAudioLoopMode(
                      audioClip.loopMode === 'auto-loop' ? 'once' : 'auto-loop'
                    )
                  }
                >
                  {audioClip.loopMode === 'auto-loop' ? 'Đang tự lặp nhạc' : 'Tự lặp nhạc'}
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={handleTrimAudioToVideo}>
                  Nhạc vừa ảnh
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={clips.length === 0}
                  onClick={handleMatchPhotosToAudio}
                >
                  Ảnh khớp nhạc
                </button>
              </>
            )}
          </div>
          <div className="vm-tl-tools-right">
            <button
              type="button"
              className="tb-icon-btn"
              onClick={() => setPxPerSec((z) => Math.max(24, z - 16))}
              title="Thu nhỏ timeline"
            >
              <ZoomOut size={13} />
            </button>
            <input
              type="range"
              min={24}
              max={160}
              step={4}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(Number(e.target.value))}
              style={{ width: 90 }}
            />
            <button
              type="button"
              className="tb-icon-btn"
              onClick={() => setPxPerSec((z) => Math.min(160, z + 16))}
              title="Phóng to timeline"
            >
              <ZoomIn size={13} />
            </button>
          </div>
        </div>

        <div className="vm-tl-body">
          {/* Fixed track headers on left */}
          <div className="vm-track-headers" style={{ width: TRACK_HEADER_WIDTH }}>
            <div className="vm-ruler-spacer" />
            <div className="vm-track-head" style={{ height: videoTrackHeight }}>
              <ImageIcon size={12} />
              <span>Hình ảnh</span>
            </div>
            <div className="vm-track-head is-last" style={{ height: 64 }}>
              <Music size={12} />
              <span>Âm thanh</span>
            </div>
          </div>

          {/* Scrollable tracks area (supports Ctrl+Wheel zoom & custom scrollbar below) */}
          <div
            className="vm-tl-scroll"
            ref={timelineScrollRef}
            onScroll={syncTimelineScrollbar}
            onWheel={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                setPxPerSec((z) => Math.max(24, Math.min(200, z + (e.deltaY < 0 ? 14 : -14))));
              } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && timelineScrollRef.current) {
                timelineScrollRef.current.scrollLeft += e.deltaY * 1.1;
              }
            }}
          >
            <div className="vm-tl-canvas" style={{ width: timelineWidthPx }}>
              {/* Time Ruler */}
              <div className="vm-ruler" onPointerDown={startRulerScrub}>
                {rulerTicks.map((s) => (
                  <div
                    key={s}
                    className="vm-ruler-tick"
                    style={{ left: s * pxPerSec }}
                  >
                    <span>{String(Math.floor(s / 60)).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}</span>
                  </div>
                ))}
              </div>

              {/* Video (Photos) Track — supports dragging external image/audio files directly onto it */}
              <div
                className={`vm-track vm-track-video ${extDragZone === 'video' ? 'is-ext-dragover' : ''}`}
                style={{ height: videoTrackHeight }}
                onDragOver={(e) => {
                  if (!isExternalFileDrag(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  if (extDragZone !== 'video') setExtDragZone('video');
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setExtDragZone(null);
                  }
                }}
                onDrop={(e) => {
                  if (!isExternalFileDrag(e)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setExtDragZone(null);
                  if (e.dataTransfer.files?.length) void handleExternalFilesDrop(e.dataTransfer.files);
                }}
                onContextMenu={(e) => {
                  if (e.target !== e.currentTarget) return;
                  e.preventDefault();
                  openVmMenu({ kind: 'video-empty', x: e.clientX, y: e.clientY }, 220, 100);
                }}
              >
                {clips.length === 0 ? (
                  <div className="vm-track-hint">Thêm ảnh từ cột trái để bắt đầu dựng video</div>
                ) : (
                  clips.map((clip, clipIdx) => {
                    const photo = photoById.get(clip.photoId);
                    if (!photo) return null;
                    const widthPx = Math.max(66, clip.duration * pxPerSec);
                    const isSelected = selectedClipId === clip.clipId;
                    const isDrop = dropClipId === clip.clipId && dragClipId !== clip.clipId;
                    return (
                      <div
                        key={clip.clipId}
                        draggable
                        className={`vm-clip ${isSelected ? 'is-selected' : ''} ${
                          dragClipId === clip.clipId ? 'is-dragging' : ''
                        } ${isDrop ? 'is-drop-target' : ''}`}
                        style={{ width: widthPx, height: Math.max(54, videoTrackHeight - 12) }}
                        onClick={() => {
                          stopPlayback();
                          setSelectedClipId(clip.clipId);
                          setSelectedAudio(false);
                          setCurrentTime(getClipStartTime(clip.clipId));
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          stopPlayback();
                          setSelectedClipId(clip.clipId);
                          setSelectedAudio(false);
                          setCurrentTime(getClipStartTime(clip.clipId));
                          openVmMenu({ kind: 'clip', x: e.clientX, y: e.clientY, clipId: clip.clipId }, 240, 220);
                        }}
                        onDragStart={(e) => {
                          setDragClipId(clip.clipId);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', clip.clipId);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dropClipId !== clip.clipId) setDropClipId(clip.clipId);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from = dragClipId || e.dataTransfer.getData('text/plain');
                          if (from) moveClipOnTimeline(from, clip.clipId);
                          setDragClipId(null);
                          setDropClipId(null);
                        }}
                        onDragEnd={() => {
                          setDragClipId(null);
                          setDropClipId(null);
                        }}
                        title={`${clipIdx + 1}. ${photo.fileName} (${clip.duration.toFixed(2)}s)\nKéo để đổi thứ tự • Kéo cạnh phải để chỉnh thời lượng • Chuột phải mở menu`}
                      >
                        <img
                          src={photo.imageUrl}
                          alt=""
                          className="vm-clip-thumb"
                          draggable={false}
                        />
                        <span className="vm-clip-idx">{String(clipIdx + 1).padStart(2, '0')}</span>
                        <span className="vm-clip-dur">{clip.duration.toFixed(1)}s</span>
                        <div
                          className="vm-clip-handle-r"
                          onPointerDown={(e) => startClipResize(clip, e)}
                          title="Kéo để chỉnh thời lượng ảnh"
                        />
                      </div>
                    );
                  })
                )}
              </div>

              {/* Audio Track — supports dragging external audio or image files directly onto it */}
              <div
                className={`vm-track vm-track-audio is-last ${extDragZone === 'audio' ? 'is-ext-dragover' : ''}`}
                style={{ height: 64 }}
                onDragOver={(e) => {
                  if (!isExternalFileDrag(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  if (extDragZone !== 'audio') setExtDragZone('audio');
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setExtDragZone(null);
                  }
                }}
                onDrop={(e) => {
                  if (!isExternalFileDrag(e)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setExtDragZone(null);
                  if (e.dataTransfer.files?.length) void handleExternalFilesDrop(e.dataTransfer.files);
                }}
              >
                {!audioClip ? (
                  <button
                    type="button"
                    className="vm-audio-empty-drop"
                    onClick={() => {
                      setBinTab('audio');
                      fileInputRef.current?.click();
                    }}
                  >
                    + Kéo thả hoặc bấm để thêm âm thanh / ảnh từ bên ngoài (MP3, WAV, M4A, JPG, PNG…)
                  </button>
                ) : (() => {
                  const effDur = effectiveAudioDuration;
                  const cycleDur = Math.max(0.1, audioClip.duration);
                  const totalWidthPx = Math.max(36, effDur * pxPerSec);
                  const cycleWidthPx = Math.max(12, cycleDur * pxPerSec);
                  const cycleTiles = Math.min(30, Math.max(1, Math.ceil(effDur / cycleDur)));
                  const isLooped = cycleTiles > 1 || effDur > cycleDur + 0.05;

                  return (
                    <div
                      className={`vm-audio-clip ${selectedAudio ? 'is-selected' : ''} ${
                        isLooped ? 'is-looped' : ''
                      }`}
                      style={{
                        left: audioClip.startTime * pxPerSec,
                        width: totalWidthPx,
                      }}
                      onPointerDown={(e) => startAudioDrag('move', e)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedAudio(true);
                        setSelectedClipId(null);
                        openVmMenu({ kind: 'audio', x: e.clientX, y: e.clientY }, 230, 180);
                      }}
                      title={`Kéo thân để dời vị trí • Kéo 2 cạnh trái/phải để cắt 1 vòng nhạc • Chuột phải mở menu\nTổng phát: ${effDur.toFixed(1)}s (${audioCycleCount.toFixed(1)}×)`}
                    >
                      <div
                        className="vm-audio-handle is-left"
                        onPointerDown={(e) => startAudioDrag('trim-left', e)}
                        title="Kéo để cắt phần đầu âm thanh"
                      />
                      {/* Repeating waveform tiles per loop cycle */}
                      <div className="vm-waveform-tiles">
                        {Array.from({ length: cycleTiles }).map((_, tileIdx) => {
                          const tileStart = tileIdx * cycleDur;
                          const tileDur = Math.min(cycleDur, Math.max(0, effDur - tileStart));
                          const tileW = Math.min(cycleWidthPx, tileDur * pxPerSec);
                          return (
                            <div
                              key={tileIdx}
                              className={`vm-wave-tile ${tileIdx > 0 ? 'is-repeat' : ''}`}
                              style={{ left: tileStart * pxPerSec, width: tileW }}
                            >
                              <svg
                                className="vm-waveform"
                                style={{ inset: '2px 0', width: '100%', height: 'calc(100% - 4px)' }}
                                viewBox={`0 0 ${audioClip.peaks.length} 40`}
                                preserveAspectRatio="none"
                              >
                                {audioClip.peaks.map((peak, i) => {
                                  const frac = i / audioClip.peaks.length;
                                  const timeInBuf = frac * audioClip.buffer.duration;
                                  if (
                                    timeInBuf < audioClip.trimStart ||
                                    timeInBuf > audioClip.trimStart + tileDur
                                  ) {
                                    return null;
                                  }
                                  const remapped =
                                    ((timeInBuf - audioClip.trimStart) / Math.max(0.1, tileDur)) *
                                    audioClip.peaks.length;
                                  const h = Math.max(2, peak * 34);
                                  return (
                                    <rect
                                      key={i}
                                      x={remapped}
                                      y={(40 - h) / 2}
                                      width={0.65}
                                      height={h}
                                      rx={0.3}
                                    />
                                  );
                                })}
                              </svg>
                              {tileIdx > 0 && tileW > 38 && (
                                <span className="vm-wave-loop-tag">Lần {tileIdx + 1}</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <span className="vm-audio-label">
                        {audioClip.name} • {effDur.toFixed(1)}s
                        {audioCycleCount > 1.02 && (
                          <span className="vm-audio-loop-badge">
                            ×{audioCycleCount.toFixed(audioCycleCount % 1 === 0 ? 0 : 1)}
                          </span>
                        )}
                      </span>
                      <div
                        className="vm-audio-handle is-right"
                        onPointerDown={(e) => startAudioDrag('trim-right', e)}
                        title="Kéo để cắt chiều dài 1 vòng âm thanh"
                      />
                    </div>
                  );
                })()}
              </div>

              {/* Vertical Playhead */}
              <div className="vm-playhead" style={{ left: currentTime * pxPerSec }}>
                <div className="vm-playhead-knob" />
              </div>
            </div>
          </div>
        </div>

        {/* Dedicated large, high-contrast custom horizontal scrollbar for Timeline */}
        <div className="vm-tl-scrollbar-row">
          <div className="vm-tl-sb-spacer" style={{ width: TRACK_HEADER_WIDTH }} />
          <div
            ref={sbTrackRef}
            className="vm-tl-scrollbar-track"
            onPointerDown={(e) => {
              const scroller = timelineScrollRef.current;
              const track = sbTrackRef.current;
              if (!scroller || !track) return;
              const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
              if (maxScroll <= 0) return;

              const trackRect = track.getBoundingClientRect();
              const ratio = scroller.clientWidth / Math.max(1, scroller.scrollWidth);
              const thumbW = Math.max(64, trackRect.width * ratio);
              const maxThumbX = Math.max(1, trackRect.width - thumbW);

              const target = e.target as HTMLElement;
              const clickedThumb = target.classList.contains('vm-tl-scrollbar-thumb');
              const startX = e.clientX;
              const startScroll = scroller.scrollLeft;

              if (!clickedThumb) {
                const clickX = e.clientX - trackRect.left - thumbW / 2;
                const frac = Math.max(0, Math.min(1, clickX / maxThumbX));
                scroller.scrollLeft = frac * maxScroll;
              }
              const baseScroll = clickedThumb ? startScroll : scroller.scrollLeft;

              const onMove = (ev: PointerEvent) => {
                const dx = ev.clientX - startX;
                scroller.scrollLeft = Math.max(0, Math.min(maxScroll, baseScroll + (dx / maxThumbX) * maxScroll));
              };
              const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
              };
              window.addEventListener('pointermove', onMove);
              window.addEventListener('pointerup', onUp);
            }}
          >
            {(() => {
              const maxScroll = Math.max(0, tlScrollState.scrollW - tlScrollState.clientW);
              const canScroll = maxScroll > 2;
              const thumbPct = canScroll
                ? Math.max(10, Math.min(92, (tlScrollState.clientW / tlScrollState.scrollW) * 100))
                : 100;
              const leftPct = canScroll
                ? (tlScrollState.left / maxScroll) * (100 - thumbPct)
                : 0;
              return (
                <div
                  className={`vm-tl-scrollbar-thumb ${canScroll ? '' : 'is-disabled'}`}
                  style={{ width: `${thumbPct}%`, left: `${leftPct}%` }}
                />
              );
            })()}
          </div>
        </div>
      </section>

      {/* Right-click context menus inside Video Maker */}
      {ctxMenu && (() => {
        const closeMenu = () => setCtxMenu(null);
        return (
          <div
            className="canvas-context-menu"
            style={{ left: ctxMenu.x, top: ctxMenu.y, zIndex: 1700 }}
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            {ctxMenu.kind === 'photo' && (
              <>
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    closeMenu();
                    handleAddPhoto(ctxMenu.photoId);
                  }}
                >
                  <Plus size={13} />
                  <span>Thêm vào cuối timeline</span>
                </button>
                {selectedClipId && (
                  <button
                    type="button"
                    className="ctx-item"
                    onClick={() => {
                      closeMenu();
                      handleAddPhoto(ctxMenu.photoId, selectedClipId);
                    }}
                  >
                    <ArrowRight size={13} />
                    <span>Chèn sau ảnh đang chọn</span>
                  </button>
                )}
              </>
            )}

            {ctxMenu.kind === 'clip' && (() => {
              const cIdx = clips.findIndex((c) => c.clipId === ctxMenu.clipId);
              const cObj = cIdx >= 0 ? clips[cIdx] : null;
              if (!cObj) return null;
              return (
                <>
                  <button
                    type="button"
                    className="ctx-item"
                    disabled={cIdx <= 0}
                    onClick={() => {
                      closeMenu();
                      handleNudgeClip(cObj.clipId, -1);
                    }}
                  >
                    <ArrowLeft size={13} />
                    <span>Chuyển sang trái</span>
                  </button>
                  <button
                    type="button"
                    className="ctx-item"
                    disabled={cIdx >= clips.length - 1}
                    onClick={() => {
                      closeMenu();
                      handleNudgeClip(cObj.clipId, 1);
                    }}
                  >
                    <ArrowRight size={13} />
                    <span>Chuyển sang phải</span>
                  </button>
                  <button
                    type="button"
                    className="ctx-item"
                    onClick={() => {
                      closeMenu();
                      handleDuplicateClip(cObj.clipId);
                    }}
                  >
                    <CopyPlus size={13} />
                    <span>Nhân bản clip</span>
                  </button>
                  <button
                    type="button"
                    className="ctx-item"
                    onClick={() => {
                      closeMenu();
                      handleApplyDurationToAll(cObj.duration);
                    }}
                  >
                    <Film size={13} />
                    <span>Áp dụng {cObj.duration.toFixed(1)}s cho tất cả</span>
                  </button>
                  <div className="ctx-sep" />
                  <button
                    type="button"
                    className="ctx-item is-danger"
                    onClick={() => {
                      closeMenu();
                      handleRemoveClip(cObj.clipId);
                    }}
                  >
                    <Trash2 size={13} />
                    <span>Xoá khỏi timeline</span>
                    <span className="ctx-item-shortcut">Del</span>
                  </button>
                </>
              );
            })()}

            {ctxMenu.kind === 'audio' && (
              <>
                <button
                  type="button"
                  className="ctx-item"
                  disabled={totalVideoDuration <= 0}
                  onClick={() => {
                    closeMenu();
                    handleTrimAudioToVideo();
                  }}
                >
                  <Scissors size={13} />
                  <span>Cắt nhạc khớp tổng ảnh</span>
                </button>
                <button
                  type="button"
                  className="ctx-item"
                  disabled={clips.length === 0}
                  onClick={() => {
                    closeMenu();
                    handleMatchPhotosToAudio();
                  }}
                >
                  <Music size={13} />
                  <span>Chia đều ảnh theo nhạc</span>
                </button>
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    closeMenu();
                    setIsMuted((m) => !m);
                  }}
                >
                  {isMuted ? <Volume2 size={13} /> : <VolumeX size={13} />}
                  <span>{isMuted ? 'Bật tiếng' : 'Tắt tiếng'}</span>
                </button>
                <div className="ctx-sep" />
                <button
                  type="button"
                  className="ctx-item is-danger"
                  onClick={() => {
                    closeMenu();
                    stopPlayback();
                    setAudioClip(null);
                    setSelectedAudio(false);
                    void clearVideoAudioBlob(workspaceKey);
                  }}
                >
                  <Trash2 size={13} />
                  <span>Xoá âm thanh</span>
                  <span className="ctx-item-shortcut">Del</span>
                </button>
              </>
            )}

            {ctxMenu.kind === 'video-empty' && (
              <>
                <button
                  type="button"
                  className="ctx-item"
                  disabled={filteredPhotos.length === 0}
                  onClick={() => {
                    closeMenu();
                    handleAddAllFiltered();
                  }}
                >
                  <Plus size={13} />
                  <span>Thêm tất cả ảnh đang lọc ({filteredPhotos.length})</span>
                </button>
                <button
                  type="button"
                  className="ctx-item is-danger"
                  disabled={clips.length === 0}
                  onClick={() => {
                    closeMenu();
                    handleClearTimeline();
                  }}
                >
                  <Trash2 size={13} />
                  <span>Xoá hết ảnh trên timeline</span>
                </button>
              </>
            )}
          </div>
        );
      })()}

      {/* Export format & quality picker modal */}
      {showExportDialog && (() => {
        const chosenFmt = exportFormats.find((f) => f.id === exportFormat) ?? exportFormats[0];
        const q = QUALITY_PRESETS[exportQuality];
        const outW = Math.max(2, Math.round(currentVideoDims.w * q.scale) - (Math.round(currentVideoDims.w * q.scale) % 2));
        const outH = Math.max(2, Math.round(currentVideoDims.h * q.scale) - (Math.round(currentVideoDims.h * q.scale) % 2));
        const estMB = (((q.bitrate + 128_000) / 8) * totalVideoDuration) / (1024 * 1024);

        return (
          <div className="modal-backdrop" style={{ zIndex: 1800 }} onClick={() => setShowExportDialog(false)}>
            <div className="modal-card" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div className="modal-title">Xuất video</div>
                <button
                  type="button"
                  className="btn btn-sm btn-icon btn-ghost"
                  onClick={() => setShowExportDialog(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body" style={{ gap: 14 }}>
                <label className="vm-field">
                  <span>Tên file</span>
                  <div className="vm-export-name-row">
                    <input
                      type="text"
                      className="vm-export-name-input"
                      value={exportFileName}
                      onChange={(e) => setExportFileName(e.target.value)}
                    />
                    <span className="vm-export-ext">.{chosenFmt.ext}</span>
                  </div>
                </label>

                <div className="vm-field">
                  <span>Định dạng video</span>
                  <div className="vm-format-list">
                    {exportFormats.map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        disabled={!fmt.supported}
                        className={`vm-format-card ${exportFormat === fmt.id ? 'is-active' : ''}`}
                        onClick={() => setExportFormat(fmt.id)}
                      >
                        <div className="vm-format-head">
                          <strong>{fmt.label}</strong>
                          <span className="vm-format-ext">.{fmt.ext}</span>
                          {!fmt.supported && <span className="vm-format-na">Không hỗ trợ</span>}
                        </div>
                        <small>{fmt.desc}</small>
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10 }}>
                  <label className="vm-field">
                    <span>Chất lượng / Độ phân giải</span>
                    <select
                      className="gallery-sep-select"
                      value={exportQuality}
                      onChange={(e) => setExportQuality(e.target.value as VideoExportQuality)}
                    >
                      {(Object.keys(QUALITY_PRESETS) as VideoExportQuality[]).map((key) => (
                        <option key={key} value={key}>
                          {QUALITY_PRESETS[key].label} — {QUALITY_PRESETS[key].desc}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="vm-field">
                    <span>FPS</span>
                    <select
                      className="gallery-sep-select"
                      value={exportFps}
                      onChange={(e) => setExportFps(Number(e.target.value) as 30 | 60)}
                    >
                      <option value={30}>30 fps</option>
                      <option value={60}>60 fps</option>
                    </select>
                  </label>
                </div>

                <div className="vm-export-summary">
                  <span>Kích thước: <strong>{outW}×{outH}</strong></span>
                  <span>Thời lượng: <strong>{formatTimecode(totalVideoDuration)}</strong></span>
                  <span>Ước tính: <strong>~{estMB.toFixed(1)} MB</strong></span>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn" onClick={() => setShowExportDialog(false)}>
                  Huỷ
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!chosenFmt.supported}
                  onClick={handleExport}
                >
                  <Download size={14} />
                  <span>Bắt đầu xuất .{chosenFmt.ext}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Export cancel button floating cleanly while exporting */}
      {isExporting && (
        <div className="vm-export-bar">
          <div className="vm-export-bar-track">
            <div
              className="vm-export-bar-fill"
              style={{ width: `${Math.round(exportProgress * 100)}%` }}
            />
          </div>
          <span>Đang xuất video {Math.round(exportProgress * 100)}%…</span>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => exportAbortRef.current?.abort()}
          >
            Huỷ
          </button>
        </div>
      )}
    </div>
  );
};
