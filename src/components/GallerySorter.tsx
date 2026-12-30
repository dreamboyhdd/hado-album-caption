import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ExternalLink,
  FolderOpen,
  GripVertical,
  LayoutGrid,
  List,
  PenLine,
  RotateCcw,
  RotateCw,
  Settings,
  X,
} from 'lucide-react';
import { GalleryItemSnapshot } from '../types';
import {
  BatchRuleConfig,
  BatchTextApplyPayload,
  BatchTextDeletePayload,
  buildRuleFileName,
  BUILTIN_BATCH_RULES,
  getTodayDateStr,
} from '../utils/batchCode';
import {
  buildPrefixedName,
  ensureUniqueFileNames,
  formatFileSizeShort,
  PrefixSeparator,
} from '../utils/galleryOrder';

interface GallerySorterProps {
  mode: 'inline' | 'standalone';
  folderName: string;
  items: GalleryItemSnapshot[];
  currentId: string | null;
  fonts?: string[];
  defaultFontFamily?: string;
  albumRenameMode?: 'prefix' | 'rule';
  albumRenameRule?: BatchRuleConfig;
  albumRenameDate?: string;
  isApplying?: boolean;
  statusMessage?: string | null;
  onApply: (orderedIds: string[], addPrefix: boolean, separator: PrefixSeparator) => Promise<void> | void;
  onSelectImage: (imageId: string) => void;
  onRotateImage?: (imageId: string, delta: 90 | -90) => void;
  onBatchApply?: (payload: BatchTextApplyPayload) => void;
  onBatchDelete?: (payload: BatchTextDeletePayload) => void;
  onOpenRenameSettings?: () => void;
  onPopOut?: () => void;
  onClose: () => void;
}

type ViewMode = 'grid' | 'list';
type GridSize = 'sm' | 'md' | 'lg';

interface ActiveDragVisual {
  id: string;
  width: number;
  height: number;
  startX: number;
  startY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  item: GalleryItemSnapshot;
  displayName: string;
  index: number;
  pad: number;
}

const GRID_MIN_WIDTH: Record<GridSize, number> = {
  sm: 132,
  md: 178,
  lg: 240,
};

function getGalleryThumbUrl(url: string, size = 480): string {
  if (!url || !url.startsWith('album-img://')) return url;
  return url.includes('?') ? `${url}&thumb=${size}` : `${url}?thumb=${size}`;
}

export const GallerySorter: React.FC<GallerySorterProps> = ({
  mode,
  folderName,
  items,
  currentId,
  albumRenameMode = 'prefix',
  albumRenameRule,
  albumRenameDate = '',
  isApplying = false,
  statusMessage = null,
  onApply,
  onSelectImage,
  onRotateImage,
  onOpenRenameSettings,
  onPopOut,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [gridSize, setGridSize] = useState<GridSize>('md');
  const [addPrefix, setAddPrefix] = useState<boolean>(true);
  const [separator, setSeparator] = useState<PrefixSeparator>('_');
  const [orderedIds, setOrderedIds] = useState<string[]>(() => items.map((i) => i.id));
  const [activeDrag, setActiveDrag] = useState<ActiveDragVisual | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    item: GalleryItemSnapshot;
  } | null>(null);
  const [applyPhase, setApplyPhase] = useState<'idle' | 'loading' | 'fading'>('idle');
  const wasApplyingRef = useRef(false);
  const applyTimersRef = useRef<number[]>([]);

  const bodyRef = useRef<HTMLDivElement>(null);
  const itemElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevRectsRef = useRef<Map<string, { left: number; top: number }>>(new Map());
  const ghostRef = useRef<HTMLDivElement>(null);
  const orderedIdsRef = useRef<string[]>(orderedIds);
  orderedIdsRef.current = orderedIds;

  const dragSessionRef = useRef<{
    id: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastClientY: number;
    grabOffsetX: number;
    grabOffsetY: number;
    width: number;
    height: number;
    activated: boolean;
    scrollRaf: number | null;
    lastSwapTs: number;
  } | null>(null);

  const lastItemsSigRef = useRef<string>(items.map((i) => `${i.id}:${i.fileName}`).join('|'));

  // Re-sync local order only when the upstream album actually changes (rename/add/delete/load)
  useEffect(() => {
    const nextSig = items.map((i) => `${i.id}:${i.fileName}`).join('|');
    if (nextSig !== lastItemsSigRef.current) {
      lastItemsSigRef.current = nextSig;
      setOrderedIds(items.map((i) => i.id));
    }
  }, [items]);

  // Block bare Alt key from flashing or focusing the browser/OS menu bar
  useEffect(() => {
    const onAlt = (e: KeyboardEvent) => {
      if (e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onAlt);
    return () => window.removeEventListener('keydown', onAlt);
  }, []);

  // Allow Esc to close inline overlay (when not dragging or showing context menu)
  useEffect(() => {
    if (mode !== 'inline') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dragSessionRef.current?.activated && !contextMenu) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, onClose, contextMenu]);

  // Close right-click context menu on outside click, Escape, scroll, blur, or resize
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    const bodyEl = bodyRef.current;
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    bodyEl?.addEventListener('scroll', close, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      bodyEl?.removeEventListener('scroll', close);
    };
  }, [contextMenu]);

  const handleOpenContextMenu = useCallback(
    (item: GalleryItemSnapshot, e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const menuW = 220;
      const menuH = 92;
      setContextMenu({
        x: Math.max(8, Math.min(e.clientX, window.innerWidth - menuW - 8)),
        y: Math.max(8, Math.min(e.clientY, window.innerHeight - menuH - 8)),
        item,
      });
    },
    []
  );

  const itemById = useMemo(() => {
    const m = new Map<string, GalleryItemSnapshot>();
    for (const it of items) m.set(it.id, it);
    return m;
  }, [items]);

  const originalIndexById = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach((it, idx) => m.set(it.id, idx));
    return m;
  }, [items]);

  const orderedItems = useMemo(() => {
    const list: GalleryItemSnapshot[] = [];
    for (const id of orderedIds) {
      const it = itemById.get(id);
      if (it) list.push(it);
    }
    return list;
  }, [orderedIds, itemById]);

  const effectiveRenameRule = albumRenameRule ?? BUILTIN_BATCH_RULES[0];
  const effectiveRenameDate = albumRenameDate || getTodayDateStr();

  const previewNames = useMemo(() => {
    if (!addPrefix) return orderedItems.map((i) => i.fileName);
    const raw =
      albumRenameMode === 'rule'
        ? orderedItems.map((i, idx) =>
            buildRuleFileName(
              effectiveRenameRule,
              effectiveRenameDate,
              i.ext,
              effectiveRenameRule.startNumber + idx,
              effectiveRenameRule.startNumber + orderedItems.length - 1
            )
          )
        : orderedItems.map((i, idx) =>
            buildPrefixedName(i.fileName, idx, orderedItems.length, separator)
          );
    return ensureUniqueFileNames(raw);
  }, [orderedItems, addPrefix, separator, albumRenameMode, effectiveRenameRule, effectiveRenameDate]);

  const orderChanged = useMemo(() => {
    if (orderedItems.length !== items.length) return true;
    return orderedItems.some((it, idx) => it.id !== items[idx]?.id);
  }, [orderedItems, items]);

  const nameChangesCount = useMemo(() => {
    let count = 0;
    orderedItems.forEach((it, idx) => {
      if (previewNames[idx] !== it.fileName) count += 1;
    });
    return count;
  }, [orderedItems, previewNames]);

  const pad = orderedItems.length >= 1000 ? 4 : orderedItems.length >= 100 ? 3 : 2;

  // Snapshot layout positions (untransformed offsetLeft/offsetTop) before every order change for FLIP!
  const snapshotPositions = useCallback(() => {
    const map = new Map<string, { left: number; top: number }>();
    for (const [id, el] of itemElsRef.current.entries()) {
      map.set(id, { left: el.offsetLeft, top: el.offsetTop });
    }
    prevRectsRef.current = map;
  }, []);

  // FLIP animation: smoothly slide every displaced card to its new slot (left/right/up/down!)
  useLayoutEffect(() => {
    const prev = prevRectsRef.current;
    if (prev.size === 0) return;
    prevRectsRef.current = new Map();

    const movedEls: HTMLElement[] = [];
    for (const [id, el] of itemElsRef.current.entries()) {
      const oldPos = prev.get(id);
      if (!oldPos) continue;
      const dx = oldPos.left - el.offsetLeft;
      const dy = oldPos.top - el.offsetTop;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;

      el.style.transition = 'none';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      movedEls.push(el);
    }

    if (movedEls.length === 0) return;

    // Force layout flush so browsers start the transition from the inverted offset
    void document.body.offsetHeight;

    requestAnimationFrame(() => {
      for (const el of movedEls) {
        el.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
        el.style.transform = 'translate3d(0, 0, 0)';
      }
    });
  }, [orderedIds]);

  const applyReorder = useCallback(
    (updater: (prev: string[]) => string[]) => {
      snapshotPositions();
      setOrderedIds((prev) => {
        const next = updater(prev);
        if (next === prev) {
          prevRectsRef.current = new Map();
        }
        return next;
      });
    },
    [snapshotPositions]
  );

  const nudgeIndex = (idx: number, delta: number) => {
    applyReorder((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleSortAZ = () => {
    applyReorder(() => {
      const sorted = [...orderedItems].sort((a, b) =>
        a.fileName.localeCompare(b.fileName, 'vi', { numeric: true, sensitivity: 'base' })
      );
      return sorted.map((i) => i.id);
    });
  };

  const handleReverse = () => {
    applyReorder((prev) => [...prev].reverse());
  };

  const handleReset = () => {
    applyReorder(() => items.map((i) => i.id));
  };

  // Hit-test using untransformed layout coords (immune to ongoing FLIP CSS transforms!)
  const findTargetIdUnderPointer = useCallback((clientX: number, clientY: number, dragId: string) => {
    const body = bodyRef.current;
    if (!body) return null;
    const bodyRect = body.getBoundingClientRect();
    const px = clientX - bodyRect.left + body.scrollLeft;
    const py = clientY - bodyRect.top + body.scrollTop;

    // First pass: check direct hit on any item's final layout box
    for (const id of orderedIdsRef.current) {
      if (id === dragId) continue;
      const el = itemElsRef.current.get(id);
      if (!el) continue;
      const left = el.offsetLeft;
      const top = el.offsetTop;
      const right = left + el.offsetWidth;
      const bottom = top + el.offsetHeight;
      if (px >= left && px <= right && py >= top && py <= bottom) {
        return id;
      }
    }
    return null;
  }, []);

  const maybeSwapAtPointer = useCallback(
    (clientX: number, clientY: number) => {
      const sess = dragSessionRef.current;
      if (!sess || !sess.activated) return;
      const now = performance.now();
      if (now - sess.lastSwapTs < 65) return; // gentle throttle avoids rapid double-swaps

      const targetId = findTargetIdUnderPointer(clientX, clientY, sess.id);
      if (!targetId) return;

      const cur = orderedIdsRef.current;
      const fromIdx = cur.indexOf(sess.id);
      const toIdx = cur.indexOf(targetId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;

      sess.lastSwapTs = now;
      applyReorder((prev) => {
        const fi = prev.indexOf(sess.id);
        const ti = prev.indexOf(targetId);
        if (fi < 0 || ti < 0 || fi === ti) return prev;
        const next = [...prev];
        const [moved] = next.splice(fi, 1);
        next.splice(ti, 0, moved);
        return next;
      });
    },
    [applyReorder, findTargetIdUnderPointer]
  );

  // Clean up any active auto-scroll RAF on unmount
  useEffect(() => {
    return () => {
      const sess = dragSessionRef.current;
      if (sess?.scrollRaf) cancelAnimationFrame(sess.scrollRaf);
    };
  }, []);

  const startAutoScrollLoop = useCallback(() => {
    const step = () => {
      const sess = dragSessionRef.current;
      const body = bodyRef.current;
      if (!sess || !sess.activated || !body) {
        if (sess) sess.scrollRaf = null;
        return;
      }
      const rect = body.getBoundingClientRect();
      const edge = 74;
      let speed = 0;
      if (sess.lastClientY < rect.top + edge) {
        const t = Math.min(1, (rect.top + edge - sess.lastClientY) / edge);
        speed = -Math.ceil(3 + t * 14);
      } else if (sess.lastClientY > rect.bottom - edge) {
        const t = Math.min(1, (sess.lastClientY - (rect.bottom - edge)) / edge);
        speed = Math.ceil(3 + t * 14);
      }
      if (speed !== 0) {
        const prevScroll = body.scrollTop;
        body.scrollTop += speed;
        if (body.scrollTop !== prevScroll) {
          maybeSwapAtPointer(sess.lastClientX, sess.lastClientY);
        }
      }
      sess.scrollRaf = requestAnimationFrame(step);
    };
    const sess = dragSessionRef.current;
    if (sess && !sess.scrollRaf) {
      sess.scrollRaf = requestAnimationFrame(step);
    }
  }, [maybeSwapAtPointer]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const sess = dragSessionRef.current;
      if (!sess || e.pointerId !== sess.pointerId) return;

      sess.lastClientX = e.clientX;
      sess.lastClientY = e.clientY;

      if (!sess.activated) {
        if (Math.hypot(e.clientX - sess.startClientX, e.clientY - sess.startClientY) < 5) {
          return;
        }
        sess.activated = true;
        document.body.classList.add('is-gallery-dragging');
        const idx = orderedIdsRef.current.indexOf(sess.id);
        const item = itemById.get(sess.id);
        if (item) {
          setActiveDrag({
            id: sess.id,
            width: sess.width,
            height: sess.height,
            startX: e.clientX - sess.grabOffsetX,
            startY: e.clientY - sess.grabOffsetY,
            grabOffsetX: sess.grabOffsetX,
            grabOffsetY: sess.grabOffsetY,
            item,
            displayName: previewNames[idx] ?? item.fileName,
            index: idx,
            pad,
          });
        }
        startAutoScrollLoop();
      }

      if (ghostRef.current) {
        const gx = e.clientX - sess.grabOffsetX;
        const gy = e.clientY - sess.grabOffsetY;
        ghostRef.current.style.transform = `translate3d(${gx}px, ${gy}px, 0) scale(1.035)`;
      }
      maybeSwapAtPointer(e.clientX, e.clientY);
    };

    const endDrag = (e: PointerEvent) => {
      const sess = dragSessionRef.current;
      if (!sess || e.pointerId !== sess.pointerId) return;
      if (sess.scrollRaf) {
        cancelAnimationFrame(sess.scrollRaf);
        sess.scrollRaf = null;
      }
      const wasActive = sess.activated;
      dragSessionRef.current = null;
      if (wasActive) {
        document.body.classList.remove('is-gallery-dragging');
        setActiveDrag(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      document.body.classList.remove('is-gallery-dragging');
    };
  }, [itemById, previewNames, pad, maybeSwapAtPointer, startAutoScrollLoop]);

  const handleItemPointerDown = (id: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const el = itemElsRef.current.get(id);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragSessionRef.current = {
      id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      grabOffsetX: e.clientX - rect.left,
      grabOffsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      activated: false,
      scrollRaf: null,
      lastSwapTs: 0,
    };
  };

  // Update floating ghost preview STT badge live when slot shifts during drag
  const activeDragIndex = activeDrag ? orderedIds.indexOf(activeDrag.id) : -1;
  const activeDragDisplayName =
    activeDrag && activeDragIndex >= 0
      ? previewNames[activeDragIndex] ?? activeDrag.item.fileName
      : activeDrag?.displayName ?? '';

  const setItemRef = (id: string) => (el: HTMLDivElement | null) => {
    if (el) itemElsRef.current.set(id, el);
    else itemElsRef.current.delete(id);
  };

  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    return () => {
      for (const id of applyTimersRef.current) window.clearTimeout(id);
      applyTimersRef.current = [];
    };
  }, []);

  // Preload thumbnails silently behind the frosted overlay so images reveal sharply with zero flicker
  const preloadCurrentImages = useCallback(async () => {
    const urls = itemsRef.current
      .slice(0, 60)
      .map((i) => getGalleryThumbUrl(i.thumbUrl))
      .filter(Boolean);
    if (urls.length === 0) return;
    const tasks = urls.map(
      (url) =>
        new Promise<void>((resolve) => {
          const im = new Image();
          im.onload = () => resolve();
          im.onerror = () => resolve();
          im.src = url;
        })
    );
    await Promise.race([
      Promise.all(tasks),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1400)),
    ]);
  }, []);

  const revealSmoothlyAfterApply = useCallback(async () => {
    for (const id of applyTimersRef.current) window.clearTimeout(id);
    applyTimersRef.current = [];
    await preloadCurrentImages();
    setApplyPhase('fading');
    const t = window.setTimeout(() => {
      setApplyPhase('idle');
    }, 220);
    applyTimersRef.current.push(t);
  }, [preloadCurrentImages]);

  // Also drive the smooth overlay in standalone mode when parent pushes isApplying: true -> false
  useEffect(() => {
    if (isApplying && !wasApplyingRef.current) {
      wasApplyingRef.current = true;
      for (const id of applyTimersRef.current) window.clearTimeout(id);
      applyTimersRef.current = [];
      setApplyPhase('loading');
    } else if (!isApplying && wasApplyingRef.current) {
      wasApplyingRef.current = false;
      void revealSmoothlyAfterApply();
    }
  }, [isApplying, revealSmoothlyAfterApply]);

  const handleApplyClick = useCallback(() => {
    if (applyPhase !== 'idle' && applyPhase !== 'fading') return;
    for (const id of applyTimersRef.current) window.clearTimeout(id);
    applyTimersRef.current = [];
    setApplyPhase('loading');
    // Paint overlay smoothly BEFORE running the async file rename work
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const res = onApply(orderedIds, addPrefix, separator);
        if (res && typeof (res as Promise<void>).then === 'function') {
          (res as Promise<void>).finally(() => {
            // If parent doesn't toggle isApplying prop, ensure we still reveal smoothly
            if (!wasApplyingRef.current) {
              void revealSmoothlyAfterApply();
            }
          });
        }
      });
    });
  }, [applyPhase, onApply, orderedIds, addPrefix, separator, revealSmoothlyAfterApply]);

  const canApply =
    !isApplying &&
    applyPhase !== 'loading' &&
    orderedItems.length > 0 &&
    (orderChanged || nameChangesCount > 0);

  // Ctrl + S saves/applies current sort order & rename (capture phase overrides main app's Ctrl+S while Gallery is open)
  useEffect(() => {
    const onSaveKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        if (canApply) {
          handleApplyClick();
        }
      }
    };
    window.addEventListener('keydown', onSaveKey, true);
    return () => window.removeEventListener('keydown', onSaveKey, true);
  }, [canApply, handleApplyClick]);

  const isElectronEnv =
    typeof window !== 'undefined' && document.body.classList.contains('is-electron');

  return (
    <div className={`gallery-overlay ${mode === 'standalone' ? 'is-standalone' : ''}`}>
      {/* Header — Windows 11 Gallery / Photos style top bar */}
      <header className="gallery-topbar">
        <div className="gallery-topbar-left">
          {mode === 'inline' && (
            <>
              <button
                type="button"
                className="gal-btn gal-btn-ghost"
                onClick={onClose}
                title="Quay lại chỉnh ảnh (Esc)"
              >
                <ArrowLeft size={14} />
                <span>Quay lại</span>
              </button>
              <span className="gal-divider" />
            </>
          )}
          <div className="gallery-title-group">
            <h2 className="gallery-title">Sắp xếp ảnh</h2>
            <span className="gallery-folder-pill">{folderName || 'Album'}</span>
            <span className="gallery-count">{orderedItems.length} ảnh</span>
          </div>
        </div>

        <div className="gallery-topbar-right">
          {mode === 'inline' && onPopOut && (
            <button
              type="button"
              className="gal-btn gal-btn-subtle"
              onClick={onPopOut}
              title="Mở trang sắp xếp thành 1 cửa sổ độc lập"
            >
              <ExternalLink size={13.5} />
              <span>Cửa sổ riêng</span>
            </button>
          )}
          <button
            type="button"
            className="gal-btn gal-btn-primary"
            disabled={!canApply}
            onClick={handleApplyClick}
          >
            {isApplying || applyPhase === 'loading' ? (
              <span className="spinner" style={{ width: 12, height: 12 }} />
            ) : (
              <Check size={14} />
            )}
            <span>{addPrefix ? 'Áp dụng & Đổi tên' : 'Áp dụng thứ tự'}</span>
            {nameChangesCount > 0 && addPrefix && (
              <span className="gal-btn-badge">{nameChangesCount}</span>
            )}
          </button>
          {mode === 'standalone' && !isElectronEnv && (
            <button
              type="button"
              className="gal-btn gal-btn-icon gal-btn-ghost"
              onClick={onClose}
              title="Đóng cửa sổ"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </header>

      {/* Secondary Command Bar — Windows Explorer Gallery ribbon */}
      <div className="gallery-commandbar">
        <div className="gallery-cmd-left">
          <div className="gal-seg" role="group" aria-label="Chế độ xem">
            <button
              type="button"
              className={`gal-seg-btn ${viewMode === 'grid' ? 'is-active' : ''}`}
              onClick={() => setViewMode('grid')}
              title="Hiển thị dạng lưới"
            >
              <LayoutGrid size={13.5} />
              <span>Lưới</span>
            </button>
            <button
              type="button"
              className={`gal-seg-btn ${viewMode === 'list' ? 'is-active' : ''}`}
              onClick={() => setViewMode('list')}
              title="Hiển thị dạng danh sách"
            >
              <List size={13.5} />
              <span>Danh sách</span>
            </button>
          </div>

          {viewMode === 'grid' && (
            <>
              <span className="gal-divider" />
              <div className="gal-seg" role="group" aria-label="Kích thước ảnh">
                {(['sm', 'md', 'lg'] as GridSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    className={`gal-seg-btn ${gridSize === sz ? 'is-active' : ''}`}
                    onClick={() => setGridSize(sz)}
                  >
                    {sz === 'sm' ? 'Nhỏ' : sz === 'md' ? 'Vừa' : 'Lớn'}
                  </button>
                ))}
              </div>
            </>
          )}

          <span className="gal-divider" />

          <button
            type="button"
            className="gal-btn gal-btn-ghost"
            onClick={handleSortAZ}
            title="Sắp xếp theo tên A → Z"
          >
            <ArrowDownAZ size={14} />
            <span>A–Z</span>
          </button>
          <button
            type="button"
            className="gal-btn gal-btn-ghost"
            onClick={handleReverse}
            title="Đảo ngược thứ tự"
          >
            <ArrowUpDown size={13.5} />
            <span>Đảo ngược</span>
          </button>
          {orderChanged && (
            <button
              type="button"
              className="gal-btn gal-btn-ghost"
              onClick={handleReset}
              title="Hoàn tác thứ tự về ban đầu"
            >
              <RotateCcw size={13} />
              <span>Đặt lại</span>
            </button>
          )}
        </div>

        <div className="gallery-cmd-right">
          <label className="gallery-prefix-check">
            <input
              type="checkbox"
              checked={addPrefix}
              onChange={(e) => setAddPrefix(e.target.checked)}
            />
            <span>{albumRenameMode === 'rule' ? 'Đổi tên theo quy tắc' : 'Gắn tiền tố STT'}</span>
          </label>
          {addPrefix && albumRenameMode === 'prefix' && (
            <select
              value={separator}
              onChange={(e) => setSeparator(e.target.value as PrefixSeparator)}
              className="gallery-sep-select"
              title="Ký tự ngăn cách sau số thứ tự"
            >
              <option value="_">01_tenanh.jpg</option>
              <option value="-">01-tenanh.jpg</option>
              <option value=" ">01 tenanh.jpg</option>
            </select>
          )}
          {albumRenameMode === 'rule' && previewNames[0] && (
            <span className="bm-live-code" style={{ fontSize: 11, padding: '1px 7px' }}>
              {previewNames[0]}
            </span>
          )}
          {onOpenRenameSettings && (
            <button
              type="button"
              className="gal-btn gal-btn-icon gal-btn-ghost"
              onClick={onOpenRenameSettings}
              title="Cài đặt quy tắc đặt tên file & Album"
            >
              <Settings size={13.5} />
            </button>
          )}
        </div>
      </div>

      {/* Main Gallery Body */}
      <div className="gallery-body" ref={bodyRef}>
        {orderedItems.length === 0 ? (
          <div className="gallery-empty">
            Chưa có ảnh nào trong album để sắp xếp.
          </div>
        ) : viewMode === 'grid' ? (
          <div
            className="gallery-grid"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${GRID_MIN_WIDTH[gridSize]}px, 1fr))`,
            }}
          >
            {orderedItems.map((item, idx) => {
              const origIdx = originalIndexById.get(item.id) ?? idx;
              const moved = origIdx !== idx;
              const newName = previewNames[idx];
              const nameChanged = newName !== item.fileName;
              const isCurrent = item.id === currentId;
              const isPlaceholder = activeDrag?.id === item.id;

              return (
                <div
                  key={item.id}
                  ref={setItemRef(item.id)}
                  className={`gallery-card ${moved ? 'is-moved' : ''} ${isCurrent ? 'is-current' : ''} ${
                    isPlaceholder ? 'is-drag-placeholder' : ''
                  }`}
                  onPointerDown={(e) => handleItemPointerDown(item.id, e)}
                  onDoubleClick={() => onSelectImage(item.id)}
                  onContextMenu={(e) => handleOpenContextMenu(item, e)}
                  title={`${item.fileName}\n→ ${newName}\n(Kéo thả để đổi vị trí • Double-click để sửa chữ • Chuột phải để mở thư mục)`}
                >
                  <div className="gallery-card-thumb-wrap">
                    <img
                      src={getGalleryThumbUrl(item.thumbUrl)}
                      alt={item.fileName}
                      className={`gallery-card-thumb ${(item.rotate90 ?? 0) % 180 !== 0 ? 'is-rotated-odd' : ''}`}
                      style={
                        item.rotate90
                          ? { transform: `rotate(${item.rotate90}deg)` }
                          : undefined
                      }
                      draggable={false}
                    />
                    <span className={`gallery-index-badge ${moved ? 'is-moved' : ''}`}>
                      {String(idx + 1).padStart(pad, '0')}
                    </span>
                    {onRotateImage && (
                      <button
                        type="button"
                        className="gallery-rotate-btn"
                        onPointerDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRotateImage(item.id, 90);
                        }}
                        title="Xoay ảnh phải 90°"
                      >
                        <RotateCw size={12.5} />
                      </button>
                    )}
                    {item.status === 'saved' && (
                      <span className="thumb-status saved gallery-card-status" title="Đã lưu">
                        <Check size={10} strokeWidth={3} />
                      </span>
                    )}
                    {item.status === 'dirty' && (
                      <span className="thumb-status dirty gallery-card-status" title="Chưa lưu">
                        <PenLine size={9} strokeWidth={2.8} />
                      </span>
                    )}
                    <div
                      className="gallery-card-actions"
                      onPointerDown={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="tiny-btn"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          nudgeIndex(idx, -1);
                        }}
                        title="Di chuyển lên trước"
                      >
                        <ArrowLeft size={12} />
                      </button>
                      <button
                        type="button"
                        className="tiny-btn"
                        disabled={idx === orderedItems.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          nudgeIndex(idx, 1);
                        }}
                        title="Di chuyển ra sau"
                      >
                        <ArrowRight size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="gallery-card-meta">
                    <div className={`gallery-card-newname ${nameChanged ? 'is-changed' : ''}`}>
                      {newName}
                    </div>
                    {nameChanged && (
                      <div className="gallery-card-oldname">{item.fileName}</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="gallery-list">
            {orderedItems.map((item, idx) => {
              const origIdx = originalIndexById.get(item.id) ?? idx;
              const moved = origIdx !== idx;
              const newName = previewNames[idx];
              const nameChanged = newName !== item.fileName;
              const isCurrent = item.id === currentId;
              const isPlaceholder = activeDrag?.id === item.id;

              return (
                <div
                  key={item.id}
                  ref={setItemRef(item.id)}
                  className={`gallery-row ${moved ? 'is-moved' : ''} ${isCurrent ? 'is-current' : ''} ${
                    isPlaceholder ? 'is-drag-placeholder' : ''
                  }`}
                  onPointerDown={(e) => handleItemPointerDown(item.id, e)}
                  onDoubleClick={() => onSelectImage(item.id)}
                  onContextMenu={(e) => handleOpenContextMenu(item, e)}
                >
                  <span className="gallery-row-grip" title="Kéo thả để sắp xếp">
                    <GripVertical size={14} />
                  </span>
                  <span className={`gallery-row-index ${moved ? 'is-moved' : ''}`}>
                    {String(idx + 1).padStart(pad, '0')}
                  </span>
                  <img
                    src={getGalleryThumbUrl(item.thumbUrl)}
                    alt={item.fileName}
                    className="gallery-row-thumb"
                    style={
                      item.rotate90
                        ? { transform: `rotate(${item.rotate90}deg)` }
                        : undefined
                    }
                    draggable={false}
                  />
                  <div className="gallery-row-names">
                    <div className={`gallery-row-newname ${nameChanged ? 'is-changed' : ''}`}>
                      {newName}
                    </div>
                    {nameChanged && (
                      <div className="gallery-row-oldname">Tên cũ: {item.fileName}</div>
                    )}
                  </div>
                  <span className="gallery-row-size">{formatFileSizeShort(item.sizeBytes)}</span>
                  <span className={`gallery-row-status ${item.status}`}>
                    {item.status === 'saved'
                      ? 'Đã lưu'
                      : item.status === 'dirty'
                        ? 'Chưa lưu'
                        : 'Chưa chỉnh'}
                  </span>
                  <div
                    className="gallery-row-actions"
                    onPointerDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="tiny-btn"
                      disabled={idx === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        nudgeIndex(idx, -1);
                      }}
                      title="Đưa lên trên"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="tiny-btn"
                      disabled={idx === orderedItems.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        nudgeIndex(idx, 1);
                      }}
                      title="Đưa xuống dưới"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectImage(item.id);
                      }}
                    >
                      Mở
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating drag preview following pointer smoothly at 60fps */}
      {activeDrag && (
        <div
          ref={ghostRef}
          className={`gallery-drag-ghost ${viewMode === 'list' ? 'is-list' : ''}`}
          style={{
            width: activeDrag.width,
            height: activeDrag.height,
            transform: `translate3d(${activeDrag.startX}px, ${activeDrag.startY}px, 0) scale(1.035)`,
          }}
        >
          {viewMode === 'grid' ? (
            <div className="gallery-card is-ghost-inner">
              <div className="gallery-card-thumb-wrap">
                <img
                  src={getGalleryThumbUrl(activeDrag.item.thumbUrl)}
                  alt=""
                  className="gallery-card-thumb"
                  draggable={false}
                />
                <span className="gallery-index-badge is-moved">
                  {String((activeDragIndex >= 0 ? activeDragIndex : activeDrag.index) + 1).padStart(
                    activeDrag.pad,
                    '0'
                  )}
                </span>
              </div>
              <div className="gallery-card-meta">
                <div className="gallery-card-newname is-changed">{activeDragDisplayName}</div>
              </div>
            </div>
          ) : (
            <div className="gallery-row is-ghost-inner">
              <span className="gallery-row-grip">
                <GripVertical size={14} />
              </span>
              <span className="gallery-row-index is-moved">
                {String((activeDragIndex >= 0 ? activeDragIndex : activeDrag.index) + 1).padStart(
                  activeDrag.pad,
                  '0'
                )}
              </span>
              <img
                src={getGalleryThumbUrl(activeDrag.item.thumbUrl)}
                alt=""
                className="gallery-row-thumb"
                draggable={false}
              />
              <div className="gallery-row-names">
                <div className="gallery-row-newname is-changed">{activeDragDisplayName}</div>
              </div>
              <span className="gallery-row-size">
                {formatFileSizeShort(activeDrag.item.sizeBytes)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Right-click context menu */}
      {contextMenu && (
        <div
          className="canvas-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              const targetPath = contextMenu.item.filePath;
              setContextMenu(null);
              void window.electronAPI.revealInExplorer(targetPath);
            }}
          >
            <FolderOpen size={13} />
            <span>Mở thư mục chứa ảnh</span>
          </button>
          <div className="ctx-sep" />
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              const id = contextMenu.item.id;
              setContextMenu(null);
              onSelectImage(id);
            }}
          >
            <PenLine size={13} />
            <span>Mở ảnh để chỉnh sửa</span>
          </button>
        </div>
      )}

      {/* Minimal translucent scrim & spinner while applying reorder */}
      {applyPhase !== 'idle' && (
        <div
          className={`gallery-loading-overlay ${applyPhase === 'fading' ? 'is-fading' : ''}`}
          role="status"
          aria-label="Đang lưu sắp xếp"
        >
          <span className="spinner gallery-loading-spinner" />
        </div>
      )}

      {/* Compact Windows-style bottom status strip */}
      <footer className="gallery-statusbar">
        <span>
          {statusMessage ? (
            <span className="gallery-status-msg">{statusMessage}</span>
          ) : (
            'Kéo thả ảnh qua lại / lên xuống để sắp xếp • Double-click để mở sửa chữ'
          )}
        </span>
        <span>
          {orderChanged
            ? 'Thứ tự đã thay đổi — bấm "Áp dụng & Đổi tên" để lưu'
            : `${orderedItems.length} ảnh`}
        </span>
      </footer>
    </div>
  );
};
