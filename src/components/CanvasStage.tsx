import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  CopyPlus,
  FolderOpen,
  ImagePlus,
  ListPlus,
  Pencil,
  RotateCw,
  Save,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { AlbumImageInfo, AppSettings, ImageCrop, ImageEditState, ImageTransform, TextLayer } from '../types';
import {
  buildAlbumImageUrl,
  hitTestLayer,
  LayerMetrics,
  renderLayersToContext,
} from '../utils/canvasRenderer';
import {
  DEFAULT_TRANSFORM,
  getOutputDimensions,
  normalizeCrop,
  renderTransformedPhoto,
} from '../utils/imageTransform';
import { clamp } from '../utils/defaults';
import { isBatchLayerId } from '../utils/batchCode';
import { DRAG_TEXT_MIME } from './ListTextPanel';

interface CanvasStageProps {
  currentImage: AlbumImageInfo | null;
  prevImage: AlbumImageInfo | null;
  nextImage: AlbumImageInfo | null;
  prevImageVersion: number;
  nextImageVersion: number;
  editState: ImageEditState | null;
  currentIndex: number;
  totalImages: number;
  selectedLayerId: string | null;
  settings: AppSettings;
  zoom: number; // multiplier relative to Fit-to-View (1 = exact Fit!)
  isInlineEditing: boolean;
  isCropMode: boolean;
  cropAspectRatio: number | null;
  onUpdateCropLive: (crop: ImageCrop) => void;
  onCommitCropHistory: () => void;
  onSelectLayer: (id: string | null) => void;
  canPaste: boolean;
  onAddText: () => void;
  onInsertNextText: () => void;
  onSaveCurrent: () => void;
  onCopyLayer: (id: string) => void;
  onPasteLayer: () => void;
  onDuplicateLayer: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onMoveLayerOrder: (id: string, dir: 'up' | 'down') => void;
  onUpdateLayerLive: (id: string, patch: Partial<TextLayer>) => void;
  onCommitHistory: (beforeLayers?: TextLayer[], label?: string) => void;
  onStartInlineEdit: (id: string) => void;
  onEndInlineEdit: () => void;
  onPrev: () => void;
  onNext: () => void;
  onOpenAlbum: () => void;
  onImageDimensions: (id: string, width: number, height: number) => void;
  onDropFiles: (files: FileList) => void;
  onDropTextFromList: (text: string, x: number, y: number) => void;
}

type DragState =
  | {
      mode: 'move';
      layerId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      beforeLayers: TextLayer[];
    }
  | {
      mode: 'resize';
      layerId: string;
      centerX: number;
      centerY: number;
      startDist: number;
      origFontSizeRatio: number;
      beforeLayers: TextLayer[];
    }
  | {
      mode: 'rotate';
      layerId: string;
      centerX: number;
      centerY: number;
      beforeLayers: TextLayer[];
    }
  | {
      mode: 'pan';
      startClientX: number;
      startClientY: number;
      origPanX: number;
      origPanY: number;
    }
  | {
      mode: 'swipe';
      startClientX: number;
      startClientY: number;
      moved: boolean;
    }
  | {
      mode: 'crop-move' | 'crop-resize';
      handle: string;
      startClientX: number;
      startClientY: number;
      origCrop: ImageCrop;
    };

export const CanvasStage: React.FC<CanvasStageProps> = ({
  currentImage,
  prevImage,
  nextImage,
  prevImageVersion,
  nextImageVersion,
  editState,
  currentIndex,
  totalImages,
  selectedLayerId,
  settings,
  zoom,
  isInlineEditing,
  isCropMode,
  cropAspectRatio,
  onUpdateCropLive,
  onCommitCropHistory,
  onSelectLayer,
  canPaste,
  onAddText,
  onInsertNextText,
  onSaveCurrent,
  onCopyLayer,
  onPasteLayer,
  onDuplicateLayer,
  onDeleteLayer,
  onMoveLayerOrder,
  onUpdateLayerLive,
  onCommitHistory,
  onStartInlineEdit,
  onEndInlineEdit,
  onPrev,
  onNext,
  onOpenAlbum,
  onImageDimensions,
  onDropFiles,
  onDropTextFromList,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inlineRef = useRef<HTMLTextAreaElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const metricsRef = useRef<LayerMetrics[]>([]);

  const [viewportSize, setViewportSize] = useState({ w: 900, h: 600 });
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [imgLoadedKey, setImgLoadedKey] = useState<string>('');
  const [imgError, setImgError] = useState<string | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [activeMetrics, setActiveMetrics] = useState<LayerMetrics | null>(null);
  const [snapGuide, setSnapGuide] = useState<{
    v: boolean;
    h: 'center' | 'top100' | 'bottom100' | null;
  }>({ v: false, h: null });
  const [isMovingLayer, setIsMovingLayer] = useState(false);
  const [rotatingAngle, setRotatingAngle] = useState<number | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [cursorMode, setCursorMode] = useState<'default' | 'grab' | 'grabbing' | 'move'>('grab');
  const [swipeDx, setSwipeDx] = useState(0);
  const [swipeAnimating, setSwipeAnimating] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    layerId: string | null;
  } | null>(null);
  const [dropTextPreview, setDropTextPreview] = useState<{
    x: number;
    y: number;
    screenX: number;
    screenY: number;
    snapV: boolean;
    snapH: 'center' | 'top100' | 'bottom100' | null;
  } | null>(null);
  const [caretPos, setCaretPos] = useState<{ left: number; top: number; height: number } | null>(null);
  const caretMirrorRef = useRef<HTMLDivElement>(null);

  const dragRef = useRef<DragState | null>(null);
  const layers = editState?.layers ?? [];
  const adjustments = editState?.adjustments ?? null;
  const transform: ImageTransform = editState?.transform ?? DEFAULT_TRANSFORM;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const adjustmentsRef = useRef(adjustments);
  adjustmentsRef.current = adjustments;
  const transformRef = useRef(transform);
  transformRef.current = transform;

  // Observe viewport size (re-attach whenever currentImage toggles between welcome & editor)
  const hasImage = Boolean(currentImage);
  useEffect(() => {
    if (!hasImage) return;
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: Math.max(100, rect.width), h: Math.max(100, rect.height) });
      }
    };
    updateSize();
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: Math.max(100, rect.width), h: Math.max(100, rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasImage]);

  // Reset pan when changing image or snapping back to Fit (100%)
  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [currentImage?.id]);

  useEffect(() => {
    if (Math.abs(zoom - 1) < 0.01) {
      setPan({ x: 0, y: 0 });
    }
  }, [zoom]);

  // Load current image using decoded in-memory LRU cache so switching photos has ZERO flash!
  const imageKey = currentImage
    ? `${currentImage.id}|${editState?.fileVersion ?? 1}|${editState?.hasSessionBackup ? 1 : 0}`
    : '';
  const currentLoadUrl = currentImage
    ? buildAlbumImageUrl(
        currentImage.filePath,
        editState?.fileVersion ?? 1,
        Boolean(editState?.hasSessionBackup)
      )
    : '';

  const putInImageCache = useCallback((url: string, img: HTMLImageElement) => {
    const cache = imgCacheRef.current;
    cache.delete(url);
    cache.set(url, img);
    if (cache.size > 14) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
  }, []);

  useLayoutEffect(() => {
    if (!currentImage || !currentLoadUrl) {
      imgRef.current = null;
      setImgSize(null);
      setImgLoadedKey('');
      setImgError(null);
      return;
    }

    // Fast path: already decoded in cache -> swap SYNCHRONOUSLY before browser paints (zero flicker!)
    const cached = imgCacheRef.current.get(currentLoadUrl);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      imgRef.current = cached;
      const w = cached.naturalWidth;
      const h = cached.naturalHeight;
      setImgSize({ w, h });
      setImgLoadedKey(imageKey);
      setImgError(null);
      onImageDimensions(currentImage.id, w, h);
      return;
    }

    let cancelled = false;
    setImgError(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.src = currentLoadUrl;

    const finalize = () => {
      if (cancelled) return;
      if (!img.naturalWidth || !img.naturalHeight) {
        setImgError('Không tải được ảnh này.');
        return;
      }
      putInImageCache(currentLoadUrl, img);
      imgRef.current = img;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      setImgSize({ w, h });
      setImgLoadedKey(imageKey);
      onImageDimensions(currentImage.id, w, h);
    };

    if (typeof img.decode === 'function') {
      img
        .decode()
        .then(finalize)
        .catch(() => {
          if (img.complete && img.naturalWidth > 0) finalize();
          else if (!cancelled) {
            imgRef.current = null;
            setImgError('Không tải được ảnh này.');
          }
        });
    } else {
      img.onload = finalize;
      img.onerror = () => {
        if (cancelled) return;
        imgRef.current = null;
        setImgError('Không tải được ảnh này.');
      };
    }

    return () => {
      cancelled = true;
    };
  }, [currentImage?.id, currentLoadUrl, imageKey, putInImageCache]);

  // Display dimensions reflect rotation/straighten, and crop when NOT in crop mode
  const displayDims = imgSize
    ? getOutputDimensions(imgSize.w, imgSize.h, transform, !isCropMode)
    : null;

  // Compute effective display scale: zoom === 1 ALWAYS fits photo cleanly to viewport width or height,
  // preserving exact aspect ratio!
  const fitScale = displayDims
    ? clamp(
        Math.min((viewportSize.w - 16) / displayDims.width, (viewportSize.h - 20) / displayDims.height),
        0.04,
        4
      )
    : 1;
  const effectiveScale = fitScale * clamp(zoom, 0.35, 5);
  const surfaceW = displayDims ? displayDims.width * effectiveScale : 0;
  const surfaceH = displayDims ? displayDims.height * effectiveScale : 0;

  // Render photo + transform + color adjustments + text layers on DPR-aware Canvas 2D
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !imgSize || !displayDims || surfaceW <= 0 || surfaceH <= 0) return;

    // Never draw the PREVIOUS image with the NEW image's layers/crop while async load is pending!
    if (imgLoadedKey !== imageKey) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const backingW = Math.max(1, Math.round(surfaceW * dpr));
    const backingH = Math.max(1, Math.round(surfaceH * dpr));
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, backingW, backingH);

    // Draw scaled using exact output coordinates for 100% WYSIWYG parity
    ctx.setTransform(effectiveScale * dpr, 0, 0, effectiveScale * dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    renderTransformedPhoto(
      ctx,
      img,
      imgSize.w,
      imgSize.h,
      transform,
      adjustments,
      !isCropMode
    );

    if (!isCropMode) {
      const allMetrics = renderLayersToContext(ctx, layers, displayDims.width, displayDims.height);
      metricsRef.current = allMetrics;

      const sel = selectedLayerId
        ? allMetrics.find((m) => m.id === selectedLayerId) ?? null
        : null;
      setActiveMetrics(sel);
    } else {
      metricsRef.current = [];
      setActiveMetrics(null);
    }
  }, [
    imgSize,
    imgLoadedKey,
    displayDims?.width,
    displayDims?.height,
    surfaceW,
    surfaceH,
    effectiveScale,
    layers,
    adjustments,
    transform,
    isCropMode,
    selectedLayerId,
  ]);

  // Re-render when custom fonts finish loading
  useEffect(() => {
    if (!document.fonts) return;
    let alive = true;
    const onLoad = () => {
      if (!alive) return;
      const canvas = canvasRef.current;
      const img = imgRef.current;
      if (!canvas || !img || !imgSize) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(effectiveScale * dpr, 0, 0, effectiveScale * dpr, 0, 0);
      const { outW, outH } = renderTransformedPhoto(
        ctx,
        img,
        imgSize.w,
        imgSize.h,
        transformRef.current,
        adjustmentsRef.current,
        !isCropMode
      );
      if (!isCropMode) {
        const allMetrics = renderLayersToContext(ctx, layersRef.current, outW, outH);
        metricsRef.current = allMetrics;
        const sel = selectedLayerId
          ? allMetrics.find((m) => m.id === selectedLayerId) ?? null
          : null;
        setActiveMetrics(sel);
      }
    };
    document.fonts.addEventListener('loadingdone', onLoad);
    return () => {
      alive = false;
      document.fonts.removeEventListener('loadingdone', onLoad);
    };
  }, [imgSize, effectiveScale, selectedLayerId]);

  // Focus inline text editor and place caret at the far right (end) without selecting all text
  useEffect(() => {
    if (isInlineEditing && inlineRef.current) {
      const el = inlineRef.current;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange(end, end);
    }
  }, [isInlineEditing, selectedLayerId]);

  const prevImageUrl = prevImage ? buildAlbumImageUrl(prevImage.filePath, prevImageVersion, false) : null;
  const nextImageUrl = nextImage ? buildAlbumImageUrl(nextImage.filePath, nextImageVersion, false) : null;
  const swipeCommitTimerRef = useRef<number | null>(null);
  const viewportWidth = viewportSize.w;

  useEffect(() => {
    return () => {
      if (swipeCommitTimerRef.current) window.clearTimeout(swipeCommitTimerRef.current);
      document.body.classList.remove('is-swiping-photo', 'is-moving-layer');
    };
  }, []);

    // Reset swipe translation cleanly when active photo changes (synchronous before paint!)
  useLayoutEffect(() => {
    setSwipeAnimating(false);
    setSwipeDx(0);
  }, [currentImage?.id]);

  // Preload & pre-decode adjacent photos directly into imgCacheRef for instant zero-flash transitions
  useEffect(() => {
    const preload = (url: string | null) => {
      if (!url || imgCacheRef.current.has(url)) return;
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.decoding = 'async';
      im.src = url;
      if (typeof im.decode === 'function') {
        im.decode()
          .then(() => putInImageCache(url, im))
          .catch(() => {});
      } else {
        im.onload = () => putInImageCache(url, im);
      }
    };
    preload(nextImageUrl);
    preload(prevImageUrl);
  }, [prevImageUrl, nextImageUrl, putInImageCache]);

  // Global pointer move/up handlers for drag, resize, rotate, pan, swipe
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || !imgSize) return;

      if (drag.mode === 'pan') {
        setPan({
          x: drag.origPanX + (e.clientX - drag.startClientX),
          y: drag.origPanY + (e.clientY - drag.startClientY),
        });
        return;
      }

      if (drag.mode === 'crop-move' && surfaceW > 0 && surfaceH > 0) {
        const dx = (e.clientX - drag.startClientX) / surfaceW;
        const dy = (e.clientY - drag.startClientY) / surfaceH;
        const nx = clamp(drag.origCrop.x + dx, 0, 1 - drag.origCrop.w);
        const ny = clamp(drag.origCrop.y + dy, 0, 1 - drag.origCrop.h);
        onUpdateCropLive({ ...drag.origCrop, x: nx, y: ny });
        return;
      }

      if (drag.mode === 'crop-resize' && surfaceW > 0 && surfaceH > 0 && displayDims) {
        const dx = (e.clientX - drag.startClientX) / surfaceW;
        const dy = (e.clientY - drag.startClientY) / surfaceH;
        let { x, y, w, h } = drag.origCrop;
        const hName = drag.handle;
        const minSize = 0.08;

        if (hName.includes('e')) w = clamp(drag.origCrop.w + dx, minSize, 1 - x);
        if (hName.includes('s')) h = clamp(drag.origCrop.h + dy, minSize, 1 - y);
        if (hName.includes('w')) {
          const right = drag.origCrop.x + drag.origCrop.w;
          const nextX = clamp(drag.origCrop.x + dx, 0, right - minSize);
          w = right - nextX;
          x = nextX;
        }
        if (hName.includes('n')) {
          const bottom = drag.origCrop.y + drag.origCrop.h;
          const nextY = clamp(drag.origCrop.y + dy, 0, bottom - minSize);
          h = bottom - nextY;
          y = nextY;
        }

        // Maintain locked aspect ratio when selected
        if (cropAspectRatio && cropAspectRatio > 0) {
          const imgRatio = displayDims.width / displayDims.height;
          const desiredNormRatio = cropAspectRatio / imgRatio; // w/h in normalized space
          if (hName === 'n' || hName === 's') {
            w = clamp(h * desiredNormRatio, minSize, 1);
            x = clamp(drag.origCrop.x + (drag.origCrop.w - w) / 2, 0, 1 - w);
          } else {
            const targetH = w / desiredNormRatio;
            if (targetH <= 1 - y && targetH >= minSize) {
              h = targetH;
              if (hName.includes('n')) y = clamp(drag.origCrop.y + drag.origCrop.h - h, 0, 1 - h);
            } else {
              h = clamp(targetH, minSize, 1 - y);
              w = clamp(h * desiredNormRatio, minSize, 1 - x);
            }
          }
        }

        onUpdateCropLive(normalizeCrop({ x, y, w, h }));
        return;
      }

      if (drag.mode === 'swipe') {
        const dx = e.clientX - drag.startClientX;
        if (Math.abs(dx) > 5) drag.moved = true;
        if (drag.moved) {
          // Soft rubber-band resistance at the first/last photo of the album
          const atStart = currentIndex <= 0 && dx > 0;
          const atEnd = currentIndex >= totalImages - 1 && dx < 0;
          const damped = atStart || atEnd ? dx * 0.22 : dx;
          setSwipeAnimating(false);
          setSwipeDx(clamp(damped, -viewportWidth, viewportWidth));
        }
        return;
      }

      if (drag.mode === 'move') {
        const dxImg = (e.clientX - drag.startClientX) / effectiveScale;
        const dyImg = (e.clientY - drag.startClientY) / effectiveScale;
        let nextX = clamp(drag.origX + dxImg / imgSize.w, 0.02, 0.98);
        let nextY = clamp(drag.origY + dyImg / imgSize.h, 0.02, 0.98);

        let snapV = false;
        let snapH: 'center' | 'top100' | 'bottom100' | null = null;
        if (settings.showSnapGuides && !e.shiftKey) {
          const snapTol = 0.012;
          if (Math.abs(nextX - 0.5) < snapTol) {
            nextX = 0.5;
            snapV = true;
          }
          const canMarginSnap = Boolean(displayDims && displayDims.height > 260);
          const top100Ratio = canMarginSnap && displayDims ? 100 / displayDims.height : null;
          const bottom100Ratio =
            canMarginSnap && displayDims ? (displayDims.height - 100) / displayDims.height : null;

          if (Math.abs(nextY - 0.5) < snapTol) {
            nextY = 0.5;
            snapH = 'center';
          } else if (top100Ratio !== null && Math.abs(nextY - top100Ratio) < snapTol) {
            nextY = top100Ratio;
            snapH = 'top100';
          } else if (bottom100Ratio !== null && Math.abs(nextY - bottom100Ratio) < snapTol) {
            nextY = bottom100Ratio;
            snapH = 'bottom100';
          }
        }
        setSnapGuide({ v: snapV, h: snapH });
        onUpdateLayerLive(drag.layerId, { x: nextX, y: nextY });
        return;
      }

      if (drag.mode === 'resize') {
        const dist = Math.hypot(e.clientX - drag.centerX, e.clientY - drag.centerY);
        if (drag.startDist > 5) {
          const nextRatio = clamp(drag.origFontSizeRatio * (dist / drag.startDist), 0.012, 0.35);
          onUpdateLayerLive(drag.layerId, { fontSizeRatio: nextRatio });
        }
        return;
      }

      if (drag.mode === 'rotate') {
        let deg = (Math.atan2(e.clientY - drag.centerY, e.clientX - drag.centerX) * 180) / Math.PI + 90;
        if (deg > 180) deg -= 360;
        if (deg < -180) deg += 360;
        if (e.shiftKey) {
          deg = Math.round(deg / 15) * 15;
        } else {
          for (const snap of [0, 90, -90, 180, -180]) {
            if (Math.abs(deg - snap) < 3) {
              deg = snap === -180 ? 180 : snap;
              break;
            }
          }
        }
        const rounded = Math.round(deg * 10) / 10;
        setRotatingAngle(rounded);
        onUpdateLayerLive(drag.layerId, { rotation: rounded });
      }
    };

    const onUp = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      setIsPanning(false);
      setCursorMode('grab');
      document.body.classList.remove('is-swiping-photo', 'is-moving-layer');
      setSnapGuide({ v: false, h: null });
      setIsMovingLayer(false);
      setRotatingAngle(null);
      if (drag.mode === 'crop-move' && surfaceW > 0 && surfaceH > 0) {
        const dx = (e.clientX - drag.startClientX) / surfaceW;
        const dy = (e.clientY - drag.startClientY) / surfaceH;
        const nx = clamp(drag.origCrop.x + dx, 0, 1 - drag.origCrop.w);
        const ny = clamp(drag.origCrop.y + dy, 0, 1 - drag.origCrop.h);
        onUpdateCropLive({ ...drag.origCrop, x: nx, y: ny });
        return;
      }

      if (drag.mode === 'crop-resize' && surfaceW > 0 && surfaceH > 0 && displayDims) {
        const dx = (e.clientX - drag.startClientX) / surfaceW;
        const dy = (e.clientY - drag.startClientY) / surfaceH;
        let { x, y, w, h } = drag.origCrop;
        const hName = drag.handle;
        const minSize = 0.08;

        if (hName.includes('e')) w = clamp(drag.origCrop.w + dx, minSize, 1 - x);
        if (hName.includes('s')) h = clamp(drag.origCrop.h + dy, minSize, 1 - y);
        if (hName.includes('w')) {
          const right = drag.origCrop.x + drag.origCrop.w;
          const nextX = clamp(drag.origCrop.x + dx, 0, right - minSize);
          w = right - nextX;
          x = nextX;
        }
        if (hName.includes('n')) {
          const bottom = drag.origCrop.y + drag.origCrop.h;
          const nextY = clamp(drag.origCrop.y + dy, 0, bottom - minSize);
          h = bottom - nextY;
          y = nextY;
        }

        // Maintain locked aspect ratio when selected
        if (cropAspectRatio && cropAspectRatio > 0) {
          const imgRatio = displayDims.width / displayDims.height;
          const desiredNormRatio = cropAspectRatio / imgRatio; // w/h in normalized space
          if (hName === 'n' || hName === 's') {
            w = clamp(h * desiredNormRatio, minSize, 1);
            x = clamp(drag.origCrop.x + (drag.origCrop.w - w) / 2, 0, 1 - w);
          } else {
            const targetH = w / desiredNormRatio;
            if (targetH <= 1 - y && targetH >= minSize) {
              h = targetH;
              if (hName.includes('n')) y = clamp(drag.origCrop.y + drag.origCrop.h - h, 0, 1 - h);
            } else {
              h = clamp(targetH, minSize, 1 - y);
              w = clamp(h * desiredNormRatio, minSize, 1 - x);
            }
          }
        }

        onUpdateCropLive(normalizeCrop({ x, y, w, h }));
        return;
      }

      if (drag.mode === 'swipe') {
        const dx = e.clientX - drag.startClientX;
        const threshold = Math.min(110, Math.max(68, viewportWidth * 0.12));
        if (dx <= -threshold && currentIndex < totalImages - 1) {
          setSwipeAnimating(true);
          setSwipeDx(-viewportWidth);
          if (swipeCommitTimerRef.current) window.clearTimeout(swipeCommitTimerRef.current);
          swipeCommitTimerRef.current = window.setTimeout(() => {
            swipeCommitTimerRef.current = null;
            onNext();
          }, 210);
        } else if (dx >= threshold && currentIndex > 0) {
          setSwipeAnimating(true);
          setSwipeDx(viewportWidth);
          if (swipeCommitTimerRef.current) window.clearTimeout(swipeCommitTimerRef.current);
          swipeCommitTimerRef.current = window.setTimeout(() => {
            swipeCommitTimerRef.current = null;
            onPrev();
          }, 210);
        } else {
          setSwipeAnimating(true);
          setSwipeDx(0);
          if (!drag.moved) onSelectLayer(null);
        }
        return;
      }
      if (drag.mode === 'crop-move' || drag.mode === 'crop-resize') {
        onCommitCropHistory();
        return;
      }
      if (drag.mode === 'move' || drag.mode === 'resize' || drag.mode === 'rotate') {
        const dragLabel =
          drag.mode === 'move'
            ? 'Di chuyển vị trí chữ'
            : drag.mode === 'resize'
              ? 'Đổi kích thước chữ'
              : 'Xoay góc chữ';
        onCommitHistory(drag.beforeLayers, dragLabel);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [
    imgSize,
    displayDims,
    surfaceW,
    surfaceH,
    cropAspectRatio,
    effectiveScale,
    viewportWidth,
    settings.showSnapGuides,
    currentIndex,
    totalImages,
    onPrev,
    onNext,
    onSelectLayer,
    onUpdateLayerLive,
    onUpdateCropLive,
    onCommitCropHistory,
    onCommitHistory,
  ]);

  const toImagePoint = useCallback(
    (clientX: number, clientY: number) => {
      const rect = surfaceRef.current?.getBoundingClientRect();
      if (!rect || !imgSize) return null;
      return {
        x: (clientX - rect.left) / effectiveScale,
        y: (clientY - rect.top) / effectiveScale,
      };
    },
    [imgSize, effectiveScale]
  );

  const handleViewportPointerMoveHover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current || !imgSize) return;
    const pt = toImagePoint(e.clientX, e.clientY);
    if (!pt) {
      setCursorMode('grab');
      return;
    }
    const mainMetrics = metricsRef.current.filter((m) => !isBatchLayerId(m.id));
    const hit = hitTestLayer(mainMetrics, pt.x, pt.y);
    setCursorMode(hit ? 'move' : 'grab');
  };

  const startCropDrag = (mode: 'crop-move' | 'crop-resize', handle: string, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    dragRef.current = {
      mode,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origCrop: { ...transform.crop },
    };
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imgSize) return;
    setContextMenu(null);
    if (e.button === 1) {
      e.preventDefault();
      setIsPanning(true);
      setCursorMode('grabbing');
      document.body.classList.add('is-swiping-photo');
      dragRef.current = {
        mode: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      return;
    }

    if (e.button !== 0) return;
    if (isCropMode) return;
    if (isInlineEditing) {
      onEndInlineEdit();
    }

    const pt = toImagePoint(e.clientX, e.clientY);
    if (!pt) {
      onSelectLayer(null);
      return;
    }

    const mainMetrics = metricsRef.current.filter((m) => !isBatchLayerId(m.id));
    const hit = hitTestLayer(mainMetrics, pt.x, pt.y);
    if (hit) {
      const targetLayer = layers.find((l) => l.id === hit.id);
      if (!targetLayer) return;
      onSelectLayer(hit.id);
      setCursorMode('grabbing');
      setIsMovingLayer(true);
      document.body.classList.add('is-moving-layer');
      const beforeLayers = layers.map((l) => ({
        ...l,
        stroke: { ...l.stroke },
        shadow: { ...l.shadow },
        background: { ...l.background },
      }));
      dragRef.current = {
        mode: 'move',
        layerId: hit.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: targetLayer.x,
        origY: targetLayer.y,
        beforeLayers,
      };
    } else {
      // Clicking & dragging empty photo area swipes left/right to previous/next image!
      setCursorMode('grabbing');
      document.body.classList.add('is-swiping-photo');
      dragRef.current = {
        mode: 'swipe',
        startClientX: e.clientX,
        startClientY: e.clientY,
        moved: false,
      };
    }
  };

  const handleViewportDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!imgSize) return;
    const pt = toImagePoint(e.clientX, e.clientY);
    if (!pt) return;
    const mainMetrics = metricsRef.current.filter((m) => !isBatchLayerId(m.id));
    const hit = hitTestLayer(mainMetrics, pt.x, pt.y);
    if (hit) {
      onSelectLayer(hit.id);
      onStartInlineEdit(hit.id);
    }
  };

  const startResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!activeMetrics || !selectedLayerId) return;
    const rect = surfaceRef.current?.getBoundingClientRect();
    const layer = layers.find((l) => l.id === selectedLayerId);
    if (!rect || !layer) return;
    const cx = rect.left + activeMetrics.cx * effectiveScale;
    const cy = rect.top + activeMetrics.cy * effectiveScale;
    const beforeLayers = layers.map((l) => ({
      ...l,
      stroke: { ...l.stroke },
      shadow: { ...l.shadow },
      background: { ...l.background },
    }));
    dragRef.current = {
      mode: 'resize',
      layerId: selectedLayerId,
      centerX: cx,
      centerY: cy,
      startDist: Math.hypot(e.clientX - cx, e.clientY - cy),
      origFontSizeRatio: layer.fontSizeRatio,
      beforeLayers,
    };
  };

  const startRotate = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!activeMetrics || !selectedLayerId) return;
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + activeMetrics.cx * effectiveScale;
    const cy = rect.top + activeMetrics.cy * effectiveScale;
    const beforeLayers = layers.map((l) => ({
      ...l,
      stroke: { ...l.stroke },
      shadow: { ...l.shadow },
      background: { ...l.background },
    }));
    dragRef.current = {
      mode: 'rotate',
      layerId: selectedLayerId,
      centerX: cx,
      centerY: cy,
      beforeLayers,
    };
  };

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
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
  }, [contextMenu]);

  const handleViewportContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!imgSize || isCropMode || isInlineEditing) return;
    const pt = toImagePoint(e.clientX, e.clientY);
    const mainMetrics = metricsRef.current.filter((m) => !isBatchLayerId(m.id));
    const hit = pt ? hitTestLayer(mainMetrics, pt.x, pt.y) : null;
    if (hit) {
      e.preventDefault();
      e.stopPropagation();
      onSelectLayer(hit.id);
      const menuW = 206;
      const menuH = layers.length > 1 ? 268 : 206;
      setContextMenu({
        x: Math.max(8, Math.min(e.clientX, window.innerWidth - menuW - 8)),
        y: Math.max(8, Math.min(e.clientY, window.innerHeight - menuH - 8)),
        layerId: hit.id,
      });
    } else {
      e.preventDefault();
      e.stopPropagation();
      const menuW = 236;
      const menuH = 192;
      setContextMenu({
        x: Math.max(8, Math.min(e.clientX, window.innerWidth - menuW - 8)),
        y: Math.max(8, Math.min(e.clientY, window.innerHeight - menuH - 8)),
        layerId: null,
      });
    }
  };

  const isTextDragEvent = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes(DRAG_TEXT_MIME);

  const computeSnapForDrop = (rawX: number, rawY: number, disableSnap = false) => {
    let nx = clamp(rawX, 0.04, 0.96);
    let ny = clamp(rawY, 0.04, 0.96);
    let snapV = false;
    let snapH: 'center' | 'top100' | 'bottom100' | null = null;
    if (settings.showSnapGuides && !disableSnap) {
      const snapTol = 0.015;
      if (Math.abs(nx - 0.5) < snapTol) {
        nx = 0.5;
        snapV = true;
      }
      const canMarginSnap = Boolean(displayDims && displayDims.height > 260);
      const top100Ratio = canMarginSnap && displayDims ? 100 / displayDims.height : null;
      const bottom100Ratio =
        canMarginSnap && displayDims ? (displayDims.height - 100) / displayDims.height : null;

      if (Math.abs(ny - 0.5) < snapTol) {
        ny = 0.5;
        snapH = 'center';
      } else if (top100Ratio !== null && Math.abs(ny - top100Ratio) < snapTol) {
        ny = top100Ratio;
        snapH = 'top100';
      } else if (bottom100Ratio !== null && Math.abs(ny - bottom100Ratio) < snapTol) {
        ny = bottom100Ratio;
        snapH = 'bottom100';
      }
    }
    return { nx, ny, snapV, snapH };
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isTextDragEvent(e) && imgSize && surfaceRef.current) {
      e.dataTransfer.dropEffect = 'copy';
      if (isDragOver) setIsDragOver(false);
      const rect = surfaceRef.current.getBoundingClientRect();
      const rawX = clamp((e.clientX - rect.left) / rect.width, 0.04, 0.96);
      const rawY = clamp((e.clientY - rect.top) / rect.height, 0.04, 0.96);
      const { nx, ny, snapV, snapH } = computeSnapForDrop(rawX, rawY, e.shiftKey);
      setDropTextPreview({
        x: nx,
        y: ny,
        screenX: nx * surfaceW,
        screenY: ny * surfaceH,
        snapV,
        snapH,
      });
      setSnapGuide({ v: snapV, h: snapH });
      return;
    }
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragOver(false);
    setDropTextPreview(null);
    setSnapGuide({ v: false, h: null });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const rawTextPayload = e.dataTransfer.getData(DRAG_TEXT_MIME);
    if (rawTextPayload && imgSize && surfaceRef.current) {
      setDropTextPreview(null);
      setSnapGuide({ v: false, h: null });
      try {
        const parsed = JSON.parse(rawTextPayload) as { text?: string };
        const text = (parsed.text ?? '').trim();
        if (text) {
          const rect = surfaceRef.current.getBoundingClientRect();
          const rawX = clamp((e.clientX - rect.left) / rect.width, 0.04, 0.96);
          const rawY = clamp((e.clientY - rect.top) / rect.height, 0.04, 0.96);
          const { nx, ny } = computeSnapForDrop(rawX, rawY, e.shiftKey);
          onDropTextFromList(text, nx, ny);
        }
      } catch {
        // ignore malformed drag payload
      }
      return;
    }
    setDropTextPreview(null);
    setSnapGuide({ v: false, h: null });
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  const selectedLayer = selectedLayerId
    ? layers.find((l) => l.id === selectedLayerId) ?? null
    : null;

  // Empty welcome screen when no album open
  if (!currentImage) {
    return (
      <div
        className="canvas-stage"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="welcome-screen">
          <div className={`welcome-card ${isDragOver ? 'is-dragover' : ''}`}>
            <div className="welcome-icon">
              <ImagePlus size={30} />
            </div>
            <h1 className="welcome-title">Album Caption Studio</h1>
            <p className="welcome-desc">
              Mở thư mục album 50–100 ảnh để thêm chữ nhanh từng tấm,
              kéo thả trực tiếp và lưu đè giữ nguyên độ phân giải gốc.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ height: 40, padding: '0 22px', fontSize: 13.5 }}
                onClick={onOpenAlbum}
              >
                <FolderOpen size={17} />
                Mở thư mục Album
              </button>
            </div>
            <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-muted)' }}>
              Hoặc kéo thả thư mục ảnh trực tiếp vào đây (JPG, PNG, WEBP)
            </div>

            <div className="welcome-tips">
              <div className="welcome-tip">
                <strong><span className="kbd">T</span> Thêm chữ nhanh</strong>
                <span>Tự nhớ phông, màu, viền và vị trí cho ảnh sau.</span>
              </div>
              <div className="welcome-tip">
                <strong><span className="kbd">↓</span> Chèn chữ từ List Text</strong>
                <span>Chèn nhanh dòng chưa dùng tiếp theo và đánh dấu đã dùng.</span>
              </div>
              <div className="welcome-tip">
                <strong>Giữ ảnh nét 100%</strong>
                <span>Hỗ trợ khôi phục ảnh gốc bất kỳ lúc nào trong phiên.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="canvas-stage"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Main interactive viewport */}
      <div
        ref={viewportRef}
        className={`canvas-viewport ${isPanning ? 'is-panning' : ''}`}
        style={{ cursor: cursorMode === 'grabbing' ? 'grabbing' : cursorMode }}
        onPointerMove={handleViewportPointerMoveHover}
        onPointerDown={handleViewportPointerDown}
        onDoubleClick={handleViewportDoubleClick}
        onContextMenu={handleViewportContextMenu}
      >
        {imgError ? (
          <div style={{ color: '#fca5a5', textAlign: 'center', padding: 24 }}>
            {imgError}
          </div>
        ) : (
          imgSize && (
            <div
              className="swipe-track"
              style={{
                transform: `translateX(${swipeDx}px)`,
                transition: swipeAnimating ? 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
              }}
            >
              {/* Adjacent Previous Photo sliding in from the left */}
              {prevImageUrl && swipeDx > 0 && (
                <div
                  className="swipe-neighbor is-prev"
                  style={{ width: viewportWidth, height: viewportSize.h }}
                >
                  <img src={prevImageUrl} alt="" className="swipe-neighbor-img" draggable={false} />
                </div>
              )}

              <div
                ref={surfaceRef}
                className="stage-surface"
                style={{
                  width: surfaceW,
                  height: surfaceH,
                  transform: `translate(${pan.x}px, ${pan.y}px)`,
                }}
              >
              <canvas ref={canvasRef} className="stage-canvas" />

              {/* Fixed top/bottom 100px reference lines shown subtly while dragging */}
              {isMovingLayer && !isCropMode && settings.showSnapGuides && displayDims && displayDims.height > 260 && (
                <>
                  {snapGuide.h !== 'top100' && (
                    <div
                      className="margin-guide-h"
                      style={{ top: 100 * effectiveScale }}
                    />
                  )}
                  {snapGuide.h !== 'bottom100' && (
                    <div
                      className="margin-guide-h"
                      style={{ top: surfaceH - 100 * effectiveScale }}
                    />
                  )}
                </>
              )}

              {/* Snap-to-center & fixed 100px margin guides */}
              {snapGuide.v && <div className="snap-guide-v" style={{ left: '50%' }} />}
              {snapGuide.h === 'center' && <div className="snap-guide-h" style={{ top: '50%' }} />}
              {snapGuide.h === 'top100' && displayDims && (
                <div className="snap-guide-h" style={{ top: 100 * effectiveScale }} />
              )}
              {snapGuide.h === 'bottom100' && displayDims && (
                <div className="snap-guide-h" style={{ top: surfaceH - 100 * effectiveScale }} />
              )}

              {/* Live alignment axis lines & edge-to-center px rulers while dragging text */}
              {isMovingLayer && !isCropMode && activeMetrics && displayDims && (() => {
                const cxScreen = clamp(activeMetrics.cx * effectiveScale, 0, surfaceW);
                const cyScreen = clamp(activeMetrics.cy * effectiveScale, 0, surfaceH);

                const isTopHalf = activeMetrics.cy <= displayDims.height / 2;
                const isLeftHalf = activeMetrics.cx <= displayDims.width / 2;

                const distY = Math.max(
                  0,
                  Math.round(isTopHalf ? activeMetrics.cy : displayDims.height - activeMetrics.cy)
                );
                const distX = Math.max(
                  0,
                  Math.round(isLeftHalf ? activeMetrics.cx : displayDims.width - activeMetrics.cx)
                );

                const vSpanTop = isTopHalf ? 0 : cyScreen;
                const vSpanLen = isTopHalf ? cyScreen : surfaceH - cyScreen;
                const hSpanLeft = isLeftHalf ? 0 : cxScreen;
                const hSpanLen = isLeftHalf ? cxScreen : surfaceW - cxScreen;

                const vLabelY = clamp(vSpanTop + vSpanLen / 2, 16, Math.max(16, surfaceH - 16));
                const vLabelOnLeft = cxScreen > surfaceW - 76;

                const hLabelX = clamp(hSpanLeft + hSpanLen / 2, 34, Math.max(34, surfaceW - 34));
                const hLabelBelow = cyScreen < 30;

                return (
                  <div className="measure-overlay" aria-hidden="true">
                    {/* Dashed full-width/full-height axis lines through layer center */}
                    {!snapGuide.h && (
                      <div className="measure-axis-h" style={{ top: cyScreen }} />
                    )}
                    {!snapGuide.v && (
                      <div className="measure-axis-v" style={{ left: cxScreen }} />
                    )}

                    {/* Vertical distance span: top->center or center->bottom */}
                    <div
                      className="measure-span-v"
                      style={{ left: cxScreen, top: vSpanTop, height: Math.max(0, vSpanLen) }}
                    >
                      <span className="measure-tick-h is-start" />
                      <span className="measure-tick-h is-end" />
                    </div>
                    <div
                      className={`measure-badge ${vLabelOnLeft ? 'is-left-of-line' : 'is-right-of-line'} ${
                        snapGuide.h === 'top100' || snapGuide.h === 'bottom100' ? 'is-snapped' : ''
                      }`}
                      style={{ left: cxScreen, top: vLabelY }}
                    >
                      {isTopHalf ? '↑' : '↓'} {distY}px
                    </div>

                    {/* Horizontal distance span: left->center or center->right */}
                    <div
                      className="measure-span-h"
                      style={{ top: cyScreen, left: hSpanLeft, width: Math.max(0, hSpanLen) }}
                    >
                      <span className="measure-tick-v is-start" />
                      <span className="measure-tick-v is-end" />
                    </div>
                    <div
                      className={`measure-badge ${hLabelBelow ? 'is-below-line' : 'is-above-line'}`}
                      style={{ left: hLabelX, top: cyScreen }}
                    >
                      {isLeftHalf ? '←' : '→'} {distX}px
                    </div>
                  </div>
                );
              })()}

              {/* Live alignment crosshair + full horizontal/vertical/left/right px guides when dragging text from List Text */}
              {dropTextPreview && displayDims && (() => {
                const cxScreen = clamp(dropTextPreview.screenX, 0, surfaceW);
                const cyScreen = clamp(dropTextPreview.screenY, 0, surfaceH);
                const cxImg = dropTextPreview.x * displayDims.width;
                const cyImg = dropTextPreview.y * displayDims.height;
                const isTopHalf = cyImg <= displayDims.height / 2;
                const isLeftHalf = cxImg <= displayDims.width / 2;
                const distY = Math.max(0, Math.round(isTopHalf ? cyImg : displayDims.height - cyImg));
                const distX = Math.max(0, Math.round(isLeftHalf ? cxImg : displayDims.width - cxImg));
                const vSegTop = isTopHalf ? 0 : cyScreen;
                const vSegH = Math.max(0, isTopHalf ? cyScreen : surfaceH - cyScreen);
                const hSegLeft = isLeftHalf ? 0 : cxScreen;
                const hSegW = Math.max(0, isLeftHalf ? cxScreen : surfaceW - cxScreen);
                return (
                  <>
                    {displayDims.height > 260 && !dropTextPreview.snapH && (
                      <>
                        <div className="margin-guide-h" style={{ top: 100 * effectiveScale }} />
                        <div className="margin-guide-h" style={{ top: surfaceH - 100 * effectiveScale }} />
                      </>
                    )}
                    {!dropTextPreview.snapH && <div className="align-axis-h" style={{ top: cyScreen }} />}
                    {!dropTextPreview.snapV && <div className="align-axis-v" style={{ left: cxScreen }} />}
                    <div className="measure-layer">
                      <div
                        className={`measure-line-v ${
                          dropTextPreview.snapH === 'top100' || dropTextPreview.snapH === 'bottom100'
                            ? 'is-snapped'
                            : ''
                        }`}
                        style={{ left: cxScreen, top: vSegTop, height: vSegH }}
                      >
                        <span className="measure-tick-h is-start" />
                        <span className="measure-tick-h is-end" />
                      </div>
                      <div
                        className="measure-badge is-side"
                        style={{
                          left: cxScreen + 12,
                          top: Math.max(16, Math.min(surfaceH - 16, vSegTop + vSegH / 2)),
                        }}
                      >
                        {isTopHalf ? '↑' : '↓'} {distY}px
                      </div>
                      <div
                        className="measure-line-h"
                        style={{ top: cyScreen, left: hSegLeft, width: hSegW }}
                      >
                        <span className="measure-tick-v is-start" />
                        <span className="measure-tick-v is-end" />
                      </div>
                      <div
                        className="measure-badge is-above-line"
                        style={{
                          left: Math.max(36, Math.min(surfaceW - 36, hSegLeft + hSegW / 2)),
                          top: cyScreen,
                        }}
                      >
                        {isLeftHalf ? '←' : '→'} {distX}px
                      </div>
                    </div>
                    <div
                      className="drop-text-indicator"
                      style={{ left: cxScreen, top: cyScreen }}
                    >
                      <div className="drop-text-crosshair" />
                      <span className="drop-text-badge">
                        {dropTextPreview.snapV && dropTextPreview.snapH === 'center'
                          ? 'Chính giữa'
                          : dropTextPreview.snapV
                            ? 'Giữa ngang'
                            : dropTextPreview.snapH === 'center'
                              ? 'Giữa dọc'
                              : dropTextPreview.snapH === 'top100'
                                ? 'Trên 100px'
                                : dropTextPreview.snapH === 'bottom100'
                                  ? 'Dưới 100px'
                                  : 'Thả chữ tại đây'}
                      </span>
                    </div>
                  </>
                );
              })()}

              {/* Interactive Windows Photos-style Crop Box Overlay */}
              {isCropMode && (
                <div className="crop-overlay-layer">
                  <div
                    className="crop-box"
                    style={{
                      left: `${transform.crop.x * 100}%`,
                      top: `${transform.crop.y * 100}%`,
                      width: `${transform.crop.w * 100}%`,
                      height: `${transform.crop.h * 100}%`,
                    }}
                    onPointerDown={(e) => startCropDrag('crop-move', 'move', e)}
                  >
                    {/* Rule-of-thirds gridlines */}
                    <div className="crop-grid-v" style={{ left: '33.333%' }} />
                    <div className="crop-grid-v" style={{ left: '66.666%' }} />
                    <div className="crop-grid-h" style={{ top: '33.333%' }} />
                    <div className="crop-grid-h" style={{ top: '66.666%' }} />

                    {/* 8 resize handles */}
                    {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map((h) => (
                      <div
                        key={h}
                        className={`crop-handle ${h}`}
                        onPointerDown={(e) => startCropDrag('crop-resize', h, e)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Active Selection Box + Handles */}
              {!isCropMode && selectedLayer && selectedLayer.visible && activeMetrics && !isInlineEditing && (
                <div
                  className="overlay-box"
                  style={{
                    left: activeMetrics.cx * effectiveScale,
                    top: activeMetrics.cy * effectiveScale,
                    width: activeMetrics.width * effectiveScale,
                    height: activeMetrics.height * effectiveScale,
                    transform: `translate(-50%, -50%) rotate(${selectedLayer.rotation}deg)`,
                  }}
                >
                  <div className="overlay-handle nw" onPointerDown={startResize} />
                  <div className="overlay-handle ne" onPointerDown={startResize} />
                  <div className="overlay-handle sw" onPointerDown={startResize} />
                  <div className="overlay-handle se" onPointerDown={startResize} />

                  <div className="overlay-rotate-stem" />
                  <div
                    className="overlay-rotate-handle"
                    onPointerDown={startRotate}
                    title="Kéo để xoay chữ (giữ Shift để xoay từng 15°)"
                  >
                    <RotateCw size={11} />
                  </div>
                  {rotatingAngle !== null && (
                    <div className="angle-badge">{rotatingAngle.toFixed(0)}°</div>
                  )}
                </div>
              )}

              {/* True seamless WYSIWYG inline text editor with bold high-contrast custom caret! */}
              {isInlineEditing && selectedLayer && activeMetrics && (() => {
                const edW = Math.max(
                  60,
                  (activeMetrics.textWidth +
                    (selectedLayer.stroke.enabled
                      ? (selectedLayer.stroke.width * activeMetrics.fontSize) / 100
                      : 0)) *
                    effectiveScale +
                    6
                );
                const edH = Math.max(
                  activeMetrics.lineHeightPx * effectiveScale,
                  (activeMetrics.textHeight +
                    (selectedLayer.stroke.enabled
                      ? (selectedLayer.stroke.width * activeMetrics.fontSize) / 100
                      : 0)) *
                    effectiveScale +
                    4
                );
                const edFontFamily = `"${selectedLayer.fontFamily}", "Segoe UI", Arial, sans-serif`;
                const edFontSize = activeMetrics.fontSize * effectiveScale;
                const edFontWeight = selectedLayer.bold ? 700 : 400;
                const edFontStyle = selectedLayer.italic ? 'italic' : 'normal';
                const edLetterSpacing = `${selectedLayer.letterSpacing * activeMetrics.fontSize * effectiveScale}px`;
                const syncCaret = (el: HTMLTextAreaElement | null) => {
                  const mirror = caretMirrorRef.current;
                  if (!el || !mirror) return;
                  const idx = Math.max(0, Math.min(el.value.length, el.selectionEnd ?? el.value.length));
                  const before = el.value.slice(0, idx);
                  const after = el.value.slice(idx);

                  // Keep mirror font/padding/line-wrap 100% synced and ALWAYS include BOTH before AND after
                  // so text-align: center / right computes the EXACT horizontal position!
                  mirror.textContent = '';
                  const spanBefore = document.createElement('span');
                  spanBefore.textContent = before;
                  const marker = document.createElement('span');
                  marker.textContent = '\u200b';
                  const spanAfter = document.createElement('span');
                  spanAfter.textContent = after.endsWith('\n') || after.length === 0 ? `${after}\u200b` : after;

                  mirror.appendChild(spanBefore);
                  mirror.appendChild(marker);
                  mirror.appendChild(spanAfter);

                  // Use untransformed layout offsets (immune to CSS rotate() & zoom!)
                  const borderOffset = 1.5;
                  const left = marker.offsetLeft + borderOffset - el.scrollLeft;
                  const top = marker.offsetTop + borderOffset - el.scrollTop;
                  const h = Math.max(
                    12,
                    Math.min(edFontSize * 1.28, marker.offsetHeight || edFontSize * 1.1)
                  );
                  setCaretPos({ left, top, height: h });
                };

                return (
                  <div
                    className="inline-editor-wrap"
                    style={{
                      left: activeMetrics.cx * effectiveScale,
                      top: activeMetrics.cy * effectiveScale,
                      width: edW,
                      height: edH,
                      transform: `translate(-50%, -50%) rotate(${selectedLayer.rotation}deg)`,
                    }}
                  >
                    <textarea
                      ref={inlineRef}
                      className="inline-text-editor-seamless"
                      spellCheck={false}
                      wrap={selectedLayer.maxWidthRatio ? 'soft' : 'off'}
                      style={{
                        left: 0,
                        top: 0,
                        width: '100%',
                        height: '100%',
                        transform: 'none',
                        fontFamily: edFontFamily,
                        fontSize: edFontSize,
                        fontWeight: edFontWeight,
                        fontStyle: edFontStyle,
                        lineHeight: selectedLayer.lineHeight,
                        letterSpacing: edLetterSpacing,
                        textAlign: selectedLayer.align,
                        caretColor: 'transparent',
                      }}
                      value={selectedLayer.text}
                      onChange={(e) => {
                        onUpdateLayerLive(selectedLayer.id, { text: e.target.value });
                        requestAnimationFrame(() => syncCaret(inlineRef.current));
                      }}
                      onSelect={() => syncCaret(inlineRef.current)}
                      onScroll={() => syncCaret(inlineRef.current)}
                      onMouseUp={() => requestAnimationFrame(() => syncCaret(inlineRef.current))}
                      onKeyUp={() => syncCaret(inlineRef.current)}
                      onClick={() => requestAnimationFrame(() => syncCaret(inlineRef.current))}
                      onFocus={() => requestAnimationFrame(() => syncCaret(inlineRef.current))}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          setCaretPos(null);
                          onEndInlineEdit();
                        }
                      }}
                      onBlur={() => {
                        setCaretPos(null);
                        onCommitHistory(undefined, 'Sửa nội dung chữ');
                        onEndInlineEdit();
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                    />
                    <div
                      ref={caretMirrorRef}
                      className="inline-caret-mirror"
                      aria-hidden="true"
                      style={{
                        fontFamily: edFontFamily,
                        fontSize: edFontSize,
                        fontWeight: edFontWeight,
                        fontStyle: edFontStyle,
                        lineHeight: selectedLayer.lineHeight,
                        letterSpacing: edLetterSpacing,
                        textAlign: selectedLayer.align,
                        whiteSpace: selectedLayer.maxWidthRatio ? 'pre-wrap' : 'pre',
                        overflowWrap: selectedLayer.maxWidthRatio ? 'break-word' : 'normal',
                      }}
                    />
                    {caretPos && (
                      <div
                        className="inline-bold-caret"
                        style={{
                          left: caretPos.left,
                          top: caretPos.top,
                          height: caretPos.height,
                        }}
                      />
                    )}
                  </div>
                );
              })()}
              </div>

              {/* Adjacent Next Photo sliding in from the right */}
              {nextImageUrl && swipeDx < 0 && (
                <div
                  className="swipe-neighbor is-next"
                  style={{ width: viewportWidth, height: viewportSize.h }}
                >
                  <img src={nextImageUrl} alt="" className="swipe-neighbor-img" draggable={false} />
                </div>
              )}
            </div>
          )
        )}
      </div>

      {/* Swipe direction feedback pill while dragging horizontally */}
      {swipeDx <= -32 && currentIndex < totalImages - 1 && (
        <div className="swipe-hint-pill is-right">
          Ảnh tiếp theo <ChevronRight size={15} />
        </div>
      )}
      {swipeDx >= 32 && currentIndex > 0 && (
        <div className="swipe-hint-pill is-left">
          <ChevronLeft size={15} /> Ảnh trước
        </div>
      )}

      {/* Right-click context menu for canvas text layers */}
      {contextMenu && (() => {
        const ctxIdx = contextMenu.layerId
          ? layers.findIndex((l) => l.id === contextMenu.layerId)
          : -1;
        const hasLayer = contextMenu.layerId !== null && ctxIdx >= 0;
        const layerId = contextMenu.layerId;
        const closeMenu = () => setContextMenu(null);

        return (
          <div
            className="canvas-context-menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            {hasLayer && layerId ? (
              <>
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    closeMenu();
                    onSelectLayer(layerId);
                    onStartInlineEdit(layerId);
                  }}
                >
                  <Pencil size={13} />
                  <span>Sửa chữ</span>
                  <span className="ctx-item-shortcut">Enter</span>
                </button>
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    closeMenu();
                    onCopyLayer(layerId);
                  }}
                >
                  <Copy size={13} />
                  <span>Sao chép</span>
                  <span className="ctx-item-shortcut">Ctrl+C</span>
                </button>
                <button
                  type="button"
                  className="ctx-item"
                  disabled={!canPaste}
                  onClick={() => {
                    closeMenu();
                    onPasteLayer();
                  }}
                >
                  <ClipboardPaste size={13} />
                  <span>Dán</span>
                  <span className="ctx-item-shortcut">Ctrl+V</span>
                </button>
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    closeMenu();
                    onDuplicateLayer(layerId);
                  }}
                >
                  <CopyPlus size={13} />
                  <span>Nhân bản</span>
                </button>
                {layers.length > 1 && (
                  <>
                    <div className="ctx-sep" />
                    <button
                      type="button"
                      className="ctx-item"
                      disabled={ctxIdx >= layers.length - 1}
                      onClick={() => {
                        closeMenu();
                        onMoveLayerOrder(layerId, 'up');
                      }}
                    >
                      <ArrowUp size={13} />
                      <span>Đưa lên trên</span>
                    </button>
                    <button
                      type="button"
                      className="ctx-item"
                      disabled={ctxIdx <= 0}
                      onClick={() => {
                        closeMenu();
                        onMoveLayerOrder(layerId, 'down');
                      }}
                    >
                      <ArrowDown size={13} />
                      <span>Đưa xuống dưới</span>
                    </button>
                  </>
                )}
                <div className="ctx-sep" />
                <button
                  type="button"
                  className="ctx-item is-danger"
                  onClick={() => {
                    closeMenu();
                    onDeleteLayer(layerId);
                  }}
                >
                  <Trash2 size={13} />
                  <span>Xoá</span>
                  <span className="ctx-item-shortcut">↑</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    closeMenu();
                    onAddText();
                  }}
                >
                  <Type size={13} />
                  <span>Thêm chữ nhanh</span>
                  <span className="ctx-item-shortcut">T</span>
                </button>
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    closeMenu();
                    onInsertNextText();
                  }}
                >
                  <ListPlus size={13} />
                  <span>Chèn dòng List Text tiếp</span>
                  <span className="ctx-item-shortcut">↓</span>
                </button>
                <div className="ctx-sep" />
                <button
                  type="button"
                  className="ctx-item"
                  disabled={!canPaste}
                  onClick={() => {
                    closeMenu();
                    onPasteLayer();
                  }}
                >
                  <ClipboardPaste size={13} />
                  <span>Dán lớp chữ</span>
                  <span className="ctx-item-shortcut">Ctrl+V</span>
                </button>
                <div className="ctx-sep" />
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    closeMenu();
                    onSaveCurrent();
                  }}
                >
                  <Save size={13} />
                  <span>Lưu ảnh này</span>
                  <span className="ctx-item-shortcut">Ctrl+S</span>
                </button>
              </>
            )}
          </div>
        );
      })()}

      {isDragOver && (
        <div className="drag-overlay">
          <Upload size={34} />
          <div>Thả thư mục ảnh vào đây để mở album mới</div>
        </div>
      )}
    </div>
  );
};
