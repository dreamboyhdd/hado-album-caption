import React, { useEffect, useRef, useState } from 'react';
import { Check, EyeOff, FileSignature, Film, ImagePlus, LayoutGrid, PaintRoller, PenLine, Tag, Trash2 } from 'lucide-react';
import { AlbumImageInfo, ImageEditState } from '../types';
import { buildAlbumImageUrl } from '../utils/canvasRenderer';

export type FilmstripFilter = 'all' | 'untouched' | 'dirty' | 'saved';

interface FilmstripProps {
  images: AlbumImageInfo[];
  filteredIndices: number[];
  editStates: Record<string, ImageEditState>;
  currentIndex: number;
  filter: FilmstripFilter;
  height: number;
  onHeightChange: (h: number) => void;
  onResetHeight: () => void;
  onFilterChange: (f: FilmstripFilter) => void;
  onSelectIndex: (index: number) => void;
  onDropFiles: (files: FileList) => void;
  onRemoveFromAlbum: (index: number) => void;
  onRequestDeleteImage: (index: number) => void;
  onOpenGallery: () => void;
  onOpenBatchText: () => void;
  onOpenRenameModal: () => void;
  onOpenApplyStyle: () => void;
  onOpenVideoMaker: () => void;
}

export const Filmstrip: React.FC<FilmstripProps> = ({
  images,
  filteredIndices,
  editStates,
  currentIndex,
  filter,
  height,
  onHeightChange,
  onResetHeight,
  onFilterChange,
  onSelectIndex,
  onDropFiles,
  onRemoveFromAlbum,
  onRequestDeleteImage,
  onOpenGallery,
  onOpenBatchText,
  onOpenRenameModal,
  onOpenApplyStyle,
  onOpenVideoMaker,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeThumbRef = useRef<HTMLButtonElement>(null);
  const swipeRef = useRef({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    lastX: 0,
    lastTime: 0,
    velocity: 0, // px / ms
    dragged: false,
  });
  const momentumRafRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const [isSwiping, setIsSwiping] = useState(false);
  const [isSplitting, setIsSplitting] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [thumbMenu, setThumbMenu] = useState<{ x: number; y: number; imgIdx: number } | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    if (!thumbMenu) return;
    const close = () => setThumbMenu(null);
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
  }, [thumbMenu]);

  const isExternalFileDrag = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes('Files');

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  const stopMomentum = () => {
    if (momentumRafRef.current !== null) {
      cancelAnimationFrame(momentumRafRef.current);
      momentumRafRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopMomentum();
  }, []);

  const handleSwipeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !scrollRef.current) return;
    stopMomentum();
    const now = performance.now();
    swipeRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: scrollRef.current.scrollLeft,
      lastX: e.clientX,
      lastTime: now,
      velocity: 0,
      dragged: false,
    };
    suppressClickRef.current = false;

    const onMove = (ev: PointerEvent) => {
      const s = swipeRef.current;
      const el = scrollRef.current;
      if (!s.active || !el) return;
      const dx = ev.clientX - s.startX;
      if (!s.dragged && Math.abs(dx) > 5) {
        s.dragged = true;
        suppressClickRef.current = true;
        setIsSwiping(true);
      }
      if (s.dragged) {
        const t = performance.now();
        const dt = Math.max(4, t - s.lastTime);
        const instV = (s.lastX - ev.clientX) / dt; // positive scrolls right
        // Smooth velocity estimate so flick speed feels natural and predictable
        s.velocity = s.velocity * 0.45 + instV * 0.55;
        s.lastX = ev.clientX;
        s.lastTime = t;
        el.scrollLeft = s.startScrollLeft - dx;
      }
    };

    const onUp = () => {
      const s = swipeRef.current;
      s.active = false;
      setIsSwiping(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);

      if (suppressClickRef.current) {
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }

      // Launch smooth inertia deceleration (gentle drag -> slow drift, hard flick -> fast glide!)
      const idleMs = performance.now() - s.lastTime;
      let v = idleMs > 90 ? 0 : Math.max(-4.5, Math.min(4.5, s.velocity));
      if (s.dragged && Math.abs(v) > 0.06 && scrollRef.current) {
        let prevTime = performance.now();
        const step = (nowTs: number) => {
          const el = scrollRef.current;
          if (!el) {
            momentumRafRef.current = null;
            return;
          }
          const dt = Math.min(40, Math.max(4, nowTs - prevTime));
          prevTime = nowTs;
          const prevLeft = el.scrollLeft;
          el.scrollLeft = prevLeft + v * dt;
          // Smooth exponential friction normalized to 60fps
          v *= Math.pow(0.935, dt / 16.67);
          const hitEdge = Math.abs(el.scrollLeft - prevLeft) < 0.05 && Math.abs(v * dt) > 0.5;
          if (Math.abs(v) < 0.025 || hitEdge) {
            momentumRafRef.current = null;
            return;
          }
          momentumRafRef.current = requestAnimationFrame(step);
        };
        momentumRafRef.current = requestAnimationFrame(step);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  };

  const startHeightSplit = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    setIsSplitting(true);
    document.body.classList.add('is-resizing-row');

    const onMove = (ev: PointerEvent) => {
      // Dragging UP increases filmstrip height (makes columns shorter vertically)
      const next = Math.max(52, Math.min(260, Math.round(startH - (ev.clientY - startY))));
      onHeightChange(next);
    };

    const onUp = () => {
      setIsSplitting(false);
      document.body.classList.remove('is-resizing-row');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  useEffect(() => {
    if (activeThumbRef.current) {
      activeThumbRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [currentIndex]);

  const counts = images.reduce(
    (acc, img) => {
      const st = editStates[img.id]?.status ?? 'untouched';
      acc[st] += 1;
      return acc;
    },
    { untouched: 0, dirty: 0, saved: 0 }
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!scrollRef.current) return;
    stopMomentum();
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      scrollRef.current.scrollLeft += e.deltaY * 1.15;
    }
  };

  return (
    <div
      className={`filmstrip-shell ${isDragOver ? 'is-dragover' : ''}`}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDragOver && (
        <div className="filmstrip-drop-overlay">
          <ImagePlus size={18} />
          <span>Thả ảnh vào đây để thêm vào album</span>
        </div>
      )}
      <div
        className={`split-handle-h ${isSplitting ? 'is-dragging' : ''}`}
        onPointerDown={startHeightSplit}
        onDoubleClick={onResetHeight}
        title="Kéo lên/xuống để thay đổi chiều cao thanh ảnh & 2 cột bên (double-click đặt lại)"
      />
      <div className="filmstrip-header">
        <div className="filter-tabs">
          <button
            type="button"
            className={`filter-tab ${filter === 'all' ? 'is-active' : ''}`}
            onClick={() => onFilterChange('all')}
          >
            Tất cả <span>({images.length})</span>
          </button>
          <button
            type="button"
            className={`filter-tab ${filter === 'untouched' ? 'is-active' : ''}`}
            onClick={() => onFilterChange('untouched')}
          >
            Chưa chỉnh <span>({counts.untouched})</span>
          </button>
          <button
            type="button"
            className={`filter-tab ${filter === 'dirty' ? 'is-active' : ''}`}
            onClick={() => onFilterChange('dirty')}
          >
            <span className="status-dot dirty" />
            Chưa lưu <span>({counts.dirty})</span>
          </button>
          <button
            type="button"
            className={`filter-tab ${filter === 'saved' ? 'is-active' : ''}`}
            onClick={() => onFilterChange('saved')}
          >
            <span className="status-dot saved" />
            Đã lưu <span>({counts.saved})</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className="filmstrip-sort-btn"
            onClick={onOpenGallery}
            disabled={images.length === 0}
            title="Mở trang Gallery để kéo thả sắp xếp & tự đổi tên theo quy tắc"
          >
            <LayoutGrid size={12.5} />
            <span>Sắp xếp ảnh</span>
          </button>
          <button
            type="button"
            className="filmstrip-sort-btn is-batch"
            onClick={onOpenBatchText}
            disabled={images.length === 0}
            title="Thêm text / đánh mã sản phẩm & brand hàng loạt lên ảnh"
          >
            <Tag size={12.5} />
            <span>Đánh mã / Brand</span>
          </button>
          <button
            type="button"
            className="filmstrip-sort-btn is-rename"
            onClick={onOpenRenameModal}
            disabled={images.length === 0}
            title="Mở thiết lập quy tắc & đổi tên ảnh hàng loạt"
          >
            <FileSignature size={12.5} />
            <span>Đổi tên ảnh</span>
          </button>
          <button
            type="button"
            className="filmstrip-sort-btn is-style"
            onClick={onOpenApplyStyle}
            disabled={images.length === 0}
            title="Áp dụng toàn bộ style chữ sang các ảnh khác (có tuỳ chọn bỏ qua chữ Brand/Mã)"
          >
            <PaintRoller size={12.5} />
            <span>Áp dụng style</span>
          </button>
          <button
            type="button"
            className="filmstrip-sort-btn is-video"
            onClick={onOpenVideoMaker}
            disabled={images.length === 0}
            title="Mở trình tạo video nhanh kiểu CapCut từ album ảnh"
          >
            <Film size={12.5} />
            <span>Tạo video</span>
          </button>
        </div>
      </div>

      <div
        className={`filmstrip-scroll ${isSwiping ? 'is-swiping' : ''}`}
        ref={scrollRef}
        style={{ height }}
        onWheel={handleWheel}
        onPointerDown={handleSwipeDown}
        onClickCapture={handleClickCapture}
        title="Bấm giữ và kéo trái/phải để vuốt xem danh sách ảnh"
      >
        {filteredIndices.length === 0 ? (
          <div style={{ width: '100%', textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
            Không có ảnh nào trong bộ lọc này.
          </div>
        ) : (
          filteredIndices.map((imgIdx) => {
            const img = images[imgIdx];
            const state = editStates[img.id];
            const status = state?.status ?? 'untouched';
            const version = state?.fileVersion ?? 1;
            const isSelected = imgIdx === currentIndex;
            const url = buildAlbumImageUrl(img.filePath, version, false);

            return (
              <button
                key={img.id}
                ref={isSelected ? activeThumbRef : undefined}
                type="button"
                className={`thumb-card ${isSelected ? 'is-selected' : ''}`}
                onClick={() => onSelectIndex(imgIdx)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectIndex(imgIdx);
                  const menuW = 210;
                  const menuH = 92;
                  setThumbMenu({
                    x: Math.max(8, Math.min(e.clientX, window.innerWidth - menuW - 8)),
                    y: Math.max(8, Math.min(e.clientY, window.innerHeight - menuH - 8)),
                    imgIdx,
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Delete' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    onRequestDeleteImage(imgIdx);
                  }
                }}
                draggable={false}
                title={`${imgIdx + 1}. ${img.fileName}`}
              >
                <img
                  className="thumb-img"
                  src={url}
                  alt={img.fileName}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                />
                <span className="thumb-index">{String(imgIdx + 1).padStart(2, '0')}</span>
                {status === 'saved' && (
                  <span className="thumb-status saved" title="Đã lưu trực tiếp">
                    <Check size={10} strokeWidth={3} />
                  </span>
                )}
                {status === 'dirty' && (
                  <span className="thumb-status dirty" title="Có thay đổi chưa lưu">
                    <PenLine size={9} strokeWidth={2.8} />
                  </span>
                )}
                <span className="thumb-name">{img.fileName}</span>
              </button>
            );
          })
        )}
      </div>

      {thumbMenu && (
        <div
          className="canvas-context-menu"
          style={{ left: thumbMenu.x, top: thumbMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              const idx = thumbMenu.imgIdx;
              setThumbMenu(null);
              onRemoveFromAlbum(idx);
            }}
          >
            <EyeOff size={13} />
            <span>Bỏ khỏi album</span>
          </button>
          <div className="ctx-sep" />
          <button
            type="button"
            className="ctx-item is-danger"
            onClick={() => {
              const idx = thumbMenu.imgIdx;
              setThumbMenu(null);
              onRequestDeleteImage(idx);
            }}
          >
            <Trash2 size={13} />
            <span>Xoá ảnh</span>
            <span className="ctx-item-shortcut">Del</span>
          </button>
        </div>
      )}
    </div>
  );
};
