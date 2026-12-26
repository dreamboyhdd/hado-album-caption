import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Copy,
  Crop,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  History,
  Image as ImageIcon,
  Italic,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Underline,
} from 'lucide-react';
import { EditHistoryEntry, ImageAdjustments, ImageTransform, TextAlign, TextLayer } from '../types';
import { buildCssFilterString, isDefaultAdjustments, PHOTO_COLOR_PRESETS } from '../utils/colorPresets';
import { CROP_ASPECT_PRESETS, getOutputDimensions, isDefaultTransform } from '../utils/imageTransform';
import { QUICK_STYLE_PRESETS, StylePreset } from '../utils/defaults';
import { FontPicker } from './FontPicker';
import { StraightenRuler } from './StraightenRuler';

interface InspectorPanelProps {
  width: number;
  layerPaneHeight: number;
  onLayerPaneHeightChange: (height: number) => void;
  onResetLayerPaneHeight: () => void;
  fonts: string[];
  layers: TextLayer[];
  selectedLayer: TextLayer | null;
  adjustments: ImageAdjustments;
  transform: ImageTransform;
  naturalWidth?: number;
  naturalHeight?: number;
  activeTab: 'text' | 'crop' | 'color' | 'history';
  cropAspectId: string;
  history: EditHistoryEntry[];
  historyIndex: number;
  currentThumbUrl: string | null;
  totalImages: number;
  hasPrevColor: boolean;
  hasSessionBackup: boolean;
  hasPrevStyle: boolean;
  textInputRef: React.RefObject<HTMLTextAreaElement>;
  stylePresets: StylePreset[];
  onTabChange: (tab: 'text' | 'crop' | 'color' | 'history') => void;
  onAddText: () => void;
  onSelectLayer: (id: string) => void;
  onUpdateLayer: (id: string, patch: Partial<TextLayer>, commitHistory?: boolean, label?: string) => void;
  onUpdateAdjustments: (patch: Partial<ImageAdjustments>) => void;
  onCommitAdjustmentsHistory: (label?: string) => void;
  onApplyPhotoPreset: (presetId: string) => void;
  onResetAdjustments: () => void;
  onCopyPrevColor: () => void;
  onApplyColorToAll: () => void;
  onRotate90: (delta: -90 | 90) => void;
  onFlip: (axis: 'x' | 'y') => void;
  onStraightenLive: (deg: number) => void;
  onStraightenCommit: (deg: number) => void;
  onSelectCropAspect: (aspectId: string) => void;
  onResetTransform: () => void;
  onApplyCropDone: () => void;
  onJumpToHistory: (index: number) => void;
  onCommitHistory: (label?: string) => void;
  onDeleteLayer: (id: string) => void;
  onDuplicateLayer: (id: string) => void;
  onMoveLayerOrder: (id: string, direction: 'up' | 'down') => void;
  onApplyPreset: (layerId: string, presetId: string) => void;
  onAddStylePreset: (name: string, layer: TextLayer) => void;
  onRenameStylePreset: (presetId: string, name: string) => void;
  onUpdateStylePresetFromLayer: (presetId: string, layer: TextLayer) => void;
  onDeleteStylePreset: (presetId: string) => void;
  onResetStylePresets: () => void;
  onSetDefaultStyle: (layer: TextLayer) => void;
  onCopyPrevStyle: () => void;
  onRestoreOriginal: () => void;
}

const ALIGN_POINTS: Array<{ x: number; y: number; label: string; hAlign: TextAlign }> = [
  { x: 0.18, y: 0.12, label: 'Trên trái', hAlign: 'left' },
  { x: 0.5, y: 0.12, label: 'Trên giữa', hAlign: 'center' },
  { x: 0.82, y: 0.12, label: 'Trên phải', hAlign: 'right' },
  { x: 0.18, y: 0.5, label: 'Giữa trái', hAlign: 'left' },
  { x: 0.5, y: 0.5, label: 'Chính giữa', hAlign: 'center' },
  { x: 0.82, y: 0.5, label: 'Giữa phải', hAlign: 'right' },
  { x: 0.18, y: 0.86, label: 'Dưới trái', hAlign: 'left' },
  { x: 0.5, y: 0.86, label: 'Dưới giữa', hAlign: 'center' },
  { x: 0.82, y: 0.86, label: 'Dưới phải', hAlign: 'right' },
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  width,
  layerPaneHeight,
  onLayerPaneHeightChange,
  onResetLayerPaneHeight,
  fonts,
  layers,
  selectedLayer,
  adjustments,
  transform,
  naturalWidth,
  naturalHeight,
  activeTab,
  cropAspectId,
  history,
  historyIndex,
  currentThumbUrl,
  totalImages,
  hasPrevColor,
  hasSessionBackup,
  hasPrevStyle,
  textInputRef,
  stylePresets,
  onTabChange,
  onAddText,
  onSelectLayer,
  onUpdateLayer,
  onUpdateAdjustments,
  onCommitAdjustmentsHistory,
  onApplyPhotoPreset,
  onResetAdjustments,
  onCopyPrevColor,
  onApplyColorToAll,
  onRotate90,
  onFlip,
  onStraightenLive,
  onStraightenCommit,
  onSelectCropAspect,
  onResetTransform,
  onApplyCropDone,
  onJumpToHistory,
  onCommitHistory,
  onDeleteLayer,
  onDuplicateLayer,
  onMoveLayerOrder,
  onApplyPreset,
  onAddStylePreset,
  onRenameStylePreset,
  onUpdateStylePresetFromLayer,
  onDeleteStylePreset,
  onResetStylePresets,
  onSetDefaultStyle,
  onCopyPrevStyle,
  onRestoreOriginal,
}) => {
  const [strokeExpanded, setStrokeExpanded] = useState(true);
  const [shadowExpanded, setShadowExpanded] = useState(true);
  const [bgExpanded, setBgExpanded] = useState(true);
  const [isSplitting, setIsSplitting] = useState(false);
  const [editingPresets, setEditingPresets] = useState(false);
  const [addingPreset, setAddingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [renamingPresetId, setRenamingPresetId] = useState<string | null>(null);
  const [renamingPresetDraft, setRenamingPresetDraft] = useState('');
  const panelRef = useRef<HTMLElement>(null);
  const hasColorEdits = !isDefaultAdjustments(adjustments);
  const hasTransformEdits = !isDefaultTransform(transform);
  const changeCount = Math.max(0, history.length - 1);
  const outDims =
    naturalWidth && naturalHeight
      ? getOutputDimensions(naturalWidth, naturalHeight, transform, true)
      : null;

  const formatTime = (ms: number) => {
    const d = new Date(ms);
    return d.toLocaleTimeString('vi-VN', { hour12: false });
  };

  const startVerticalSplit = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = layerPaneHeight;
    setIsSplitting(true);
    document.body.classList.add('is-resizing-row');

    const onMove = (ev: PointerEvent) => {
      const panelH = panelRef.current?.getBoundingClientRect().height ?? 700;
      const maxH = Math.max(180, Math.round(panelH - 180));
      const next = Math.max(88, Math.min(maxH, Math.round(startH + (ev.clientY - startY))));
      onLayerPaneHeightChange(next);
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

  const l = selectedLayer;

  return (
    <aside className="inspector" ref={panelRef} style={{ width }}>
      {/* Top 4-Tab Switcher: Text | Crop | Color | History */}
      <div className="inspector-tabs inspector-tabs-4">
        <button
          type="button"
          className={`inspector-tab ${activeTab === 'text' ? 'is-active' : ''}`}
          onClick={() => onTabChange('text')}
        >
          <Type size={12} />
          Chữ
        </button>
        <button
          type="button"
          className={`inspector-tab ${activeTab === 'crop' ? 'is-active' : ''}`}
          onClick={() => onTabChange('crop')}
          title="Cắt ảnh, xoay 90°, lật & xoay chỉnh thẳng kiểu Windows Photos"
        >
          <Crop size={12} />
          Cắt
          {hasTransformEdits && <span className="tab-active-dot" />}
        </button>
        <button
          type="button"
          className={`inspector-tab ${activeTab === 'color' ? 'is-active' : ''}`}
          onClick={() => onTabChange('color')}
        >
          <SlidersHorizontal size={12} />
          Màu
          {hasColorEdits && <span className="tab-active-dot" />}
        </button>
        <button
          type="button"
          className={`inspector-tab ${activeTab === 'history' ? 'is-active' : ''}`}
          onClick={() => onTabChange('history')}
          title="Xem lịch sử thay đổi & bấm để hoàn tác"
        >
          <History size={12} />
          {changeCount > 0 ? <span className="tab-count-badge">{changeCount}</span> : 'Sử'}
        </button>
      </div>

      {activeTab === 'crop' ? (
        <div className="inspector-scroll">
          {/* Windows Photos-style Straighten Tick Ruler */}
          <section className="panel-section">
            <div className="section-header">
              <span className="section-title" style={{ whiteSpace: 'nowrap' }}>
                Xoay chỉnh thẳng
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                disabled={Math.abs(transform.straighten) < 0.05}
                onClick={() => {
                  onStraightenLive(0);
                  onStraightenCommit(0);
                }}
              >
                0°
              </button>
            </div>
            <StraightenRuler
              value={transform.straighten}
              onChange={onStraightenLive}
              onCommit={onStraightenCommit}
            />
          </section>

          {/* Rotate 90° & Flip Controls (matches Windows Photos bar) */}
          <section className="panel-section">
            <span className="section-title">Xoay & Lật ảnh</span>
            <div className="crop-action-row">
              <button
                type="button"
                className="btn btn-sm"
                title="Xoay trái 90°"
                onClick={() => onRotate90(-90)}
              >
                <RotateCcw size={15} />
              </button>
              <button
                type="button"
                className="btn btn-sm"
                title="Xoay phải 90°"
                onClick={() => onRotate90(90)}
              >
                <RotateCw size={15} />
              </button>
              <button
                type="button"
                className={`btn btn-sm ${transform.flipX ? 'is-active' : ''}`}
                title="Lật ngang"
                onClick={() => onFlip('x')}
              >
                <FlipHorizontal2 size={15} />
              </button>
              <button
                type="button"
                className={`btn btn-sm ${transform.flipY ? 'is-active' : ''}`}
                title="Lật dọc"
                onClick={() => onFlip('y')}
              >
                <FlipVertical2 size={15} />
              </button>
            </div>
          </section>

          {/* Aspect Ratio Presets */}
          <section className="panel-section">
            <div className="section-header">
              <span className="section-title">Tỉ lệ cắt</span>
              {outDims && (
                <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                  {outDims.width} × {outDims.height} px
                </span>
              )}
            </div>
            <div className="preset-grid">
              {CROP_ASPECT_PRESETS.map((ap) => (
                <button
                  key={ap.id}
                  type="button"
                  className={`seg-btn crop-ratio-btn ${cropAspectId === ap.id ? 'is-active' : ''}`}
                  onClick={() => onSelectCropAspect(ap.id)}
                >
                  {ap.label}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
              Kéo 4 góc hoặc cạnh khung trên ảnh để cắt theo ý muốn. Kéo bên trong khung để dời vùng cắt.
            </div>
          </section>

          <section className="panel-section">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ width: '100%' }}
              onClick={onApplyCropDone}
            >
              Xem kết quả sau khi cắt
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ width: '100%' }}
              disabled={!hasTransformEdits}
              onClick={onResetTransform}
            >
              <RotateCcw size={13} />
              Đặt lại cắt / xoay
            </button>
          </section>
        </div>
      ) : activeTab === 'history' ? (
        <div className="inspector-scroll">
          <section className="panel-section">
            <div className="section-header">
              <span className="section-title" style={{ whiteSpace: 'nowrap' }}>
                <History size={12} />
                Lịch sử ({changeCount})
              </span>
              {historyIndex > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                  onClick={() => onJumpToHistory(0)}
                >
                  Về gốc
                </button>
              )}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
              Bấm vào bất kỳ bước nào bên dưới để hoàn tác hoặc quay lại đúng trạng thái đó.
            </div>

            <div className="history-list">
              {[...history].reverse().map((entry, revIdx) => {
                const idx = history.length - 1 - revIdx;
                const isCurrent = idx === historyIndex;
                const isFuture = idx > historyIndex;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={`history-item ${isCurrent ? 'is-current' : ''} ${isFuture ? 'is-future' : ''}`}
                    onClick={() => onJumpToHistory(idx)}
                    title="Bấm để quay về trạng thái này"
                  >
                    <span className={`history-icon kind-${entry.kind}`}>
                      {entry.kind === 'origin' && <ImageIcon size={12} />}
                      {entry.kind === 'text' && <Type size={12} />}
                      {entry.kind === 'crop' && <Crop size={12} />}
                      {entry.kind === 'color' && <SlidersHorizontal size={12} />}
                      {entry.kind === 'save' && <Save size={12} />}
                    </span>
                    <span className="history-body">
                      <span className="history-label">{entry.label}</span>
                      <span className="history-time">
                        {formatTime(entry.timestampMs)}
                        {isCurrent ? ' • Hiện tại' : isFuture ? ' • Đã hoàn tác' : ''}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {hasSessionBackup && (
            <section className="panel-section">
              <button
                type="button"
                className="btn btn-sm btn-danger"
                style={{ width: '100%' }}
                onClick={onRestoreOriginal}
              >
                <RotateCcw size={13} />
                Khôi phục file ảnh gốc ban đầu
              </button>
            </section>
          )}
        </div>
      ) : activeTab === 'color' ? (
        <div className="inspector-scroll">
          {/* Professional Photo Presets Grid */}
          <section className="panel-section">
            <div className="section-header">
              <span className="section-title" style={{ whiteSpace: 'nowrap' }}>
                <Sparkles size={12} />
                Preset màu
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                disabled={!hasColorEdits}
                onClick={onResetAdjustments}
              >
                <RotateCcw size={11} />
                Gốc
              </button>
            </div>

            <div className="photo-preset-grid">
              {PHOTO_COLOR_PRESETS.map((preset) => {
                const pAdj = {
                  exposure: 0,
                  contrast: 0,
                  saturation: 0,
                  temperature: 0,
                  tint: 0,
                  fade: 0,
                  vignette: 0,
                  sepia: 0,
                  grayscale: 0,
                  ...preset.adjustments,
                };
                const filterStr = buildCssFilterString(pAdj);
                const isActive =
                  preset.id === 'original'
                    ? !hasColorEdits
                    : Object.entries(pAdj).every(
                        ([k, v]) => adjustments[k as keyof ImageAdjustments] === v
                      );
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`photo-preset-card ${isActive ? 'is-active' : ''}`}
                    title={preset.desc}
                    onClick={() => onApplyPhotoPreset(preset.id)}
                  >
                    <div
                      className="photo-preset-thumb"
                      style={{ background: preset.swatch }}
                    >
                      {currentThumbUrl && (
                        <img
                          src={currentThumbUrl}
                          alt=""
                          style={{ filter: filterStr }}
                          draggable={false}
                        />
                      )}
                    </div>
                    <span className="photo-preset-name">{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Fine-tune Color Grading Sliders */}
          <section className="panel-section">
            <div className="section-header">
              <span className="section-title" style={{ whiteSpace: 'nowrap' }}>Tinh chỉnh màu</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                2× click tên = 0
              </span>
            </div>

            {[
              { key: 'exposure' as const, label: 'Ánh sáng', min: -100, max: 100 },
              { key: 'contrast' as const, label: 'Tương phản', min: -100, max: 100 },
              { key: 'saturation' as const, label: 'Độ bão hoà', min: -100, max: 100 },
              { key: 'temperature' as const, label: 'Nhiệt độ (Ấm / Lạnh)', min: -100, max: 100 },
              { key: 'tint' as const, label: 'Sắc thái (Xanh / Hồng)', min: -100, max: 100 },
              { key: 'fade' as const, label: 'Độ mịn Film (Fade)', min: 0, max: 100 },
              { key: 'vignette' as const, label: 'Tối góc (Vignette)', min: 0, max: 100 },
              { key: 'sepia' as const, label: 'Màu phim Sepia', min: 0, max: 100 },
              { key: 'grayscale' as const, label: 'Đen trắng (B&W)', min: 0, max: 100 },
            ].map((s) => (
              <div className="field-col" key={s.key}>
                <div
                  className="field-label"
                  style={{ cursor: 'pointer' }}
                  onDoubleClick={() => {
                    onUpdateAdjustments({ [s.key]: 0 });
                    onCommitAdjustmentsHistory(`Đặt ${s.label} về 0`);
                  }}
                  title="Double-click để đặt về 0"
                >
                  <span>{s.label}</span>
                  <span className="field-value">
                    {adjustments[s.key] > 0 && s.min < 0 ? '+' : ''}
                    {adjustments[s.key]}
                  </span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={1}
                  value={adjustments[s.key]}
                  onChange={(e) => onUpdateAdjustments({ [s.key]: Number(e.target.value) })}
                  onPointerUp={() => onCommitAdjustmentsHistory(`Chỉnh ${s.label}`)}
                />
              </div>
            ))}
          </section>

          {/* Batch Color Actions */}
          <section className="panel-section">
            {hasPrevColor && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ width: '100%' }}
                onClick={onCopyPrevColor}
              >
                <Sparkles size={13} />
                Dùng màu ảnh trước
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ width: '100%' }}
              onClick={onApplyColorToAll}
            >
              Áp dụng màu này cho cả album ({totalImages} ảnh)
            </button>
            {hasSessionBackup && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                style={{ width: '100%' }}
                onClick={onRestoreOriginal}
              >
                <RotateCcw size={13} />
                Khôi phục ảnh gốc
              </button>
            )}
          </section>
        </div>
      ) : (
        <>
          {/* Resizable top Layer List section */}
          <div className="inspector-top-pane" style={{ height: layerPaneHeight }}>
            <section className="panel-section">
          <div className="section-header">
            <div className="section-title" style={{ whiteSpace: 'nowrap' }}>
              <Layers size={13} />
              Lớp chữ ({layers.length})
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ height: 24, padding: '0 8px', fontSize: 11.5 }}
              onClick={onAddText}
            >
              <Plus size={13} />
              Thêm chữ
            </button>
          </div>

          {layers.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 2px', textAlign: 'center' }}>
              Chưa có chữ trên ảnh này. Nhấn <span className="kbd">T</span> để thêm nhanh.
            </div>
          ) : (
            <div className="layer-list">
              {[...layers].reverse().map((item, revIdx) => {
                const origIdx = layers.length - 1 - revIdx;
                const isSelected = item.id === selectedLayer?.id;
                return (
                  <div
                    key={item.id}
                    className={`layer-item ${isSelected ? 'is-selected' : ''} ${!item.visible ? 'is-hidden' : ''}`}
                    onClick={() => onSelectLayer(item.id)}
                  >
                    <Type size={13} style={{ color: isSelected ? '#93bfff' : 'var(--text-muted)', flexShrink: 0 }} />
                    <span className="layer-item-text">
                      {item.text.replace(/\s+/g, ' ').trim() || '(Chữ trống)'}
                    </span>
                    <div className="layer-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="tiny-btn"
                        title={item.visible ? 'Ẩn' : 'Hiện'}
                        onClick={() => onUpdateLayer(item.id, { visible: !item.visible }, true)}
                      >
                        {item.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                      <button
                        type="button"
                        className="tiny-btn"
                        title="Đưa lên trên"
                        disabled={origIdx === layers.length - 1}
                        onClick={() => onMoveLayerOrder(item.id, 'up')}
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        className="tiny-btn"
                        title="Đưa xuống dưới"
                        disabled={origIdx === 0}
                        onClick={() => onMoveLayerOrder(item.id, 'down')}
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        type="button"
                        className="tiny-btn"
                        title="Nhân bản (Ctrl+D)"
                        onClick={() => onDuplicateLayer(item.id)}
                      >
                        <Copy size={12} />
                      </button>
                      <button
                        type="button"
                        className="tiny-btn danger"
                        title="Xoá (Delete)"
                        onClick={() => onDeleteLayer(item.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {hasPrevStyle && layers.length === 0 && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ width: '100%' }}
              onClick={onCopyPrevStyle}
            >
              <Sparkles size={13} />
              Dùng kiểu & vị trí từ ảnh gần nhất
            </button>
          )}
        </section>
      </div>

      {/* Horizontal splitter: drag up/down to resize Layer List vs Style Controls */}
      <div
        className={`split-handle-h ${isSplitting ? 'is-dragging' : ''}`}
        onPointerDown={startVerticalSplit}
        onDoubleClick={onResetLayerPaneHeight}
        title="Kéo lên/xuống để đổi chiều cao danh sách lớp chữ (double-click đặt lại)"
      />

      <div className="inspector-scroll">

        {!l ? (
          <div className="empty-inspector">
            <Type size={28} style={{ color: 'var(--text-muted)' }} />
            <div style={{ fontSize: 12.5 }}>
              Chọn một lớp chữ trên ảnh hoặc bấm <strong>Thêm chữ</strong> để tuỳ chỉnh phông, màu, viền, đổ bóng và hộp nền.
            </div>
            {hasSessionBackup && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                style={{ marginTop: 8 }}
                onClick={onRestoreOriginal}
              >
                <RotateCcw size={13} />
                Khôi phục ảnh gốc
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Text Content */}
            <section className="panel-section">
              <div className="section-header">
                <span className="section-title">Nội dung chữ</span>
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Hỗ trợ xuống dòng
                </span>
              </div>
              <textarea
                ref={textInputRef}
                className="text-area"
                spellCheck={false}
                placeholder="Nhập nội dung chữ cho ảnh..."
                value={l.text}
                onChange={(e) => onUpdateLayer(l.id, { text: e.target.value })}
                onBlur={() => onCommitHistory('Sửa nội dung / màu chữ')}
              />
            </section>

            {/* Quick Style Presets (add, rename, update from current layer, delete) */}
            <section className="panel-section">
              <div className="section-header">
                <span className="section-title" style={{ whiteSpace: 'nowrap' }}>
                  <Sparkles size={12} />
                  Mẫu nhanh
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <button
                    type="button"
                    className={`tiny-btn ${addingPreset ? 'is-active-tint' : ''}`}
                    title="Lưu kiểu chữ đang chọn thành mẫu nhanh mới"
                    onClick={() => {
                      setAddingPreset((v) => !v);
                      setNewPresetName('');
                    }}
                  >
                    <Plus size={13} />
                  </button>
                  <button
                    type="button"
                    className={`tiny-btn ${editingPresets ? 'is-active-tint' : ''}`}
                    title={editingPresets ? 'Xong chỉnh sửa mẫu' : 'Sửa tên / cập nhật / xoá mẫu nhanh'}
                    onClick={() => {
                      setEditingPresets((v) => !v);
                      setRenamingPresetId(null);
                    }}
                  >
                    <Pencil size={11.5} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ height: 22, padding: '0 6px', fontSize: 10.5, color: '#93bfff', whiteSpace: 'nowrap' }}
                    onClick={() => onSetDefaultStyle(l)}
                    title="Lưu style hiện tại làm mặc định cho các ảnh tiếp theo"
                  >
                    Mặc định
                  </button>
                </div>
              </div>

              {addingPreset && (
                <div className="preset-add-row">
                  <input
                    type="text"
                    className="input-text"
                    style={{ height: 26, fontSize: 11.5 }}
                    autoFocus
                    spellCheck={false}
                    placeholder="Tên mẫu mới (vd: Giá sale)..."
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newPresetName.trim()) {
                        e.preventDefault();
                        onAddStylePreset(newPresetName.trim(), l);
                        setNewPresetName('');
                        setAddingPreset(false);
                      } else if (e.key === 'Escape') {
                        setAddingPreset(false);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                    disabled={!newPresetName.trim()}
                    onClick={() => {
                      onAddStylePreset(newPresetName.trim(), l);
                      setNewPresetName('');
                      setAddingPreset(false);
                    }}
                  >
                    Lưu
                  </button>
                </div>
              )}

              <div className="preset-grid">
                {stylePresets.map((preset) => {
                  const bgColor = preset.style.background?.enabled
                    ? preset.style.background.color
                    : preset.previewBg;
                  const txtColor = preset.style.color ?? '#fff';
                  const isRenaming = renamingPresetId === preset.id;

                  if (editingPresets && isRenaming) {
                    return (
                      <input
                        key={preset.id}
                        type="text"
                        className="input-text"
                        style={{ height: 30, fontSize: 10.5, padding: '0 5px' }}
                        autoFocus
                        spellCheck={false}
                        value={renamingPresetDraft}
                        onChange={(e) => setRenamingPresetDraft(e.target.value)}
                        onBlur={() => {
                          if (renamingPresetDraft.trim()) {
                            onRenameStylePreset(preset.id, renamingPresetDraft.trim());
                          }
                          setRenamingPresetId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (renamingPresetDraft.trim()) {
                              onRenameStylePreset(preset.id, renamingPresetDraft.trim());
                            }
                            setRenamingPresetId(null);
                          } else if (e.key === 'Escape') {
                            setRenamingPresetId(null);
                          }
                        }}
                      />
                    );
                  }

                  return (
                    <div
                      key={preset.id}
                      className={`preset-chip-wrap ${editingPresets ? 'is-edit-mode' : ''}`}
                    >
                      <button
                        type="button"
                        className="preset-chip"
                        style={{
                          width: '100%',
                          background: bgColor,
                          color: txtColor,
                          textShadow: preset.style.stroke?.enabled
                            ? `0 0 3px ${preset.style.stroke.color}, 0 0 2px ${preset.style.stroke.color}`
                            : preset.style.background?.enabled
                              ? 'none'
                              : '0 1px 3px rgba(0,0,0,0.65)',
                        }}
                        title={
                          editingPresets
                            ? 'Bấm để đổi tên mẫu này'
                            : `Áp dụng mẫu "${preset.name}"`
                        }
                        onClick={() => {
                          if (editingPresets) {
                            setRenamingPresetId(preset.id);
                            setRenamingPresetDraft(preset.name);
                          } else {
                            onApplyPreset(l.id, preset.id);
                          }
                        }}
                      >
                        {preset.name}
                      </button>

                      {editingPresets && (
                        <div className="preset-chip-tools">
                          <button
                            type="button"
                            className="preset-mini-btn"
                            title="Cập nhật mẫu này theo kiểu chữ đang chọn"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateStylePresetFromLayer(preset.id, l);
                            }}
                          >
                            <RefreshCw size={9} />
                          </button>
                          <button
                            type="button"
                            className="preset-mini-btn danger"
                            title={`Xoá mẫu "${preset.name}"`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteStylePreset(preset.id);
                            }}
                          >
                            <Trash2 size={9} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {editingPresets && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ height: 24, fontSize: 11, color: 'var(--text-secondary)' }}
                  onClick={() => {
                    onResetStylePresets();
                    setEditingPresets(false);
                  }}
                >
                  <RotateCcw size={11} />
                  Khôi phục {QUICK_STYLE_PRESETS.length} mẫu gốc
                </button>
              )}
            </section>

            {/* Typography */}
            <section className="panel-section">
              <span className="section-title">Kiểu chữ</span>

              <FontPicker
                fonts={fonts}
                value={l.fontFamily}
                onChange={(fontFamily) => onUpdateLayer(l.id, { fontFamily }, true)}
              />

              <div className="field-row">
                <div className="field-col">
                  <div className="field-label">
                    <span>Cỡ chữ (px)</span>
                    <input
                      type="number"
                      className="font-size-input"
                      min={10}
                      max={600}
                      step={1}
                      value={Math.round(
                        l.fontSizeRatio *
                          (naturalWidth && naturalHeight
                            ? Math.min(naturalWidth, naturalHeight)
                            : 1000)
                      )}
                      onChange={(e) => {
                        const px = parseFloat(e.target.value);
                        if (!Number.isFinite(px) || px <= 0) return;
                        const base =
                          naturalWidth && naturalHeight
                            ? Math.min(naturalWidth, naturalHeight)
                            : 1000;
                        const ratio = Math.max(0.01, Math.min(0.45, px / base));
                        onUpdateLayer(l.id, { fontSizeRatio: ratio });
                      }}
                      onBlur={() => onCommitHistory('Đổi cỡ chữ')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          (e.target as HTMLInputElement).blur();
                        }
                      }}
                      title="Nhập trực tiếp cỡ chữ (px)"
                    />
                  </div>
                  <input
                    type="range"
                    min={0.015}
                    max={0.22}
                    step={0.002}
                    value={l.fontSizeRatio}
                    onChange={(e) => onUpdateLayer(l.id, { fontSizeRatio: parseFloat(e.target.value) })}
                    onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                  />
                </div>
                <div className="color-chip" title="Màu chữ">
                  <input
                    type="color"
                    value={l.color}
                    onChange={(e) => onUpdateLayer(l.id, { color: e.target.value })}
                    onBlur={() => onCommitHistory('Sửa nội dung / màu chữ')}
                  />
                  <span className="color-hex">{l.color}</span>
                </div>
              </div>

              <div className="field-row">
                <div className="seg-group" style={{ flex: 1 }}>
                  <button
                    type="button"
                    className={`seg-btn ${l.bold ? 'is-active' : ''}`}
                    title="In đậm"
                    onClick={() => onUpdateLayer(l.id, { bold: !l.bold }, true)}
                  >
                    <Bold size={13} />
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${l.italic ? 'is-active' : ''}`}
                    title="In nghiêng"
                    onClick={() => onUpdateLayer(l.id, { italic: !l.italic }, true)}
                  >
                    <Italic size={13} />
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${l.underline ? 'is-active' : ''}`}
                    title="Gạch chân"
                    onClick={() => onUpdateLayer(l.id, { underline: !l.underline }, true)}
                  >
                    <Underline size={13} />
                  </button>
                </div>

                <div className="seg-group" style={{ flex: 1 }}>
                  <button
                    type="button"
                    className={`seg-btn ${l.align === 'left' ? 'is-active' : ''}`}
                    title="Căn trái"
                    onClick={() => onUpdateLayer(l.id, { align: 'left' }, true)}
                  >
                    <AlignLeft size={13} />
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${l.align === 'center' ? 'is-active' : ''}`}
                    title="Căn giữa"
                    onClick={() => onUpdateLayer(l.id, { align: 'center' }, true)}
                  >
                    <AlignCenter size={13} />
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${l.align === 'right' ? 'is-active' : ''}`}
                    title="Căn phải"
                    onClick={() => onUpdateLayer(l.id, { align: 'right' }, true)}
                  >
                    <AlignRight size={13} />
                  </button>
                </div>
              </div>

              <div className="field-row">
                <div className="field-col">
                  <div className="field-label">
                    <span>Độ mờ chữ</span>
                    <span className="field-value">{Math.round(l.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.01}
                    value={l.opacity}
                    onChange={(e) => onUpdateLayer(l.id, { opacity: parseFloat(e.target.value) })}
                    onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                  />
                </div>
                <div className="field-col">
                  <div className="field-label">
                    <span>Giãn dòng</span>
                    <span className="field-value">{l.lineHeight.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={2.2}
                    step={0.05}
                    value={l.lineHeight}
                    onChange={(e) => onUpdateLayer(l.id, { lineHeight: parseFloat(e.target.value) })}
                    onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                  />
                </div>
              </div>

              <div className="field-row">
                <div className="field-col">
                  <div className="field-label">
                    <span>Giãn chữ</span>
                    <span className="field-value">{Math.round(l.letterSpacing * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={-0.06}
                    max={0.4}
                    step={0.01}
                    value={l.letterSpacing}
                    onChange={(e) => onUpdateLayer(l.id, { letterSpacing: parseFloat(e.target.value) })}
                    onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                  />
                </div>
                <div className="field-col">
                  <div className="field-label">
                    <span style={{ whiteSpace: 'nowrap' }}>Rộng tối đa</span>
                    <span className="field-value" style={{ whiteSpace: 'nowrap' }}>
                      {l.maxWidthRatio ? `${Math.round(l.maxWidthRatio * 100)}%` : 'Tự động'}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.95}
                    step={0.05}
                    value={l.maxWidthRatio ?? 0}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      onUpdateLayer(l.id, { maxWidthRatio: v < 0.2 ? null : v });
                    }}
                    onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                  />
                </div>
              </div>
            </section>

            {/* Stroke Effect */}
            <section className="panel-section">
              <div className="section-header">
                <button
                  type="button"
                  className="section-title"
                  onClick={() => setStrokeExpanded((v) => !v)}
                >
                  Viền chữ (Stroke)
                </button>
                <div
                  className={`switch ${l.stroke.enabled ? 'is-on' : ''}`}
                  role="switch"
                  aria-checked={l.stroke.enabled}
                  onClick={() =>
                    onUpdateLayer(l.id, { stroke: { ...l.stroke, enabled: !l.stroke.enabled } }, true)
                  }
                />
              </div>
              {l.stroke.enabled && strokeExpanded && (
                <div className="field-row">
                  <div className="color-chip">
                    <input
                      type="color"
                      value={l.stroke.color}
                      onChange={(e) =>
                        onUpdateLayer(l.id, { stroke: { ...l.stroke, color: e.target.value } })
                      }
                      onBlur={() => onCommitHistory('Sửa nội dung / màu chữ')}
                    />
                    <span className="color-hex">{l.stroke.color}</span>
                  </div>
                  <div className="field-col">
                    <div className="field-label">
                      <span>Độ dày</span>
                      <span className="field-value">{l.stroke.width.toFixed(0)}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={22}
                      step={0.5}
                      value={l.stroke.width}
                      onChange={(e) =>
                        onUpdateLayer(l.id, {
                          stroke: { ...l.stroke, width: parseFloat(e.target.value) },
                        })
                      }
                      onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                    />
                  </div>
                </div>
              )}
            </section>

            {/* Shadow Effect */}
            <section className="panel-section">
              <div className="section-header">
                <button
                  type="button"
                  className="section-title"
                  onClick={() => setShadowExpanded((v) => !v)}
                >
                  Đổ bóng (Shadow)
                </button>
                <div
                  className={`switch ${l.shadow.enabled ? 'is-on' : ''}`}
                  role="switch"
                  aria-checked={l.shadow.enabled}
                  onClick={() =>
                    onUpdateLayer(l.id, { shadow: { ...l.shadow, enabled: !l.shadow.enabled } }, true)
                  }
                />
              </div>
              {l.shadow.enabled && shadowExpanded && (
                <>
                  <div className="field-row">
                    <div className="color-chip">
                      <input
                        type="color"
                        value={l.shadow.color}
                        onChange={(e) =>
                          onUpdateLayer(l.id, { shadow: { ...l.shadow, color: e.target.value } })
                        }
                        onBlur={() => onCommitHistory('Sửa nội dung / màu chữ')}
                      />
                      <span className="color-hex">{l.shadow.color}</span>
                    </div>
                    <div className="field-col">
                      <div className="field-label">
                        <span>Độ đậm</span>
                        <span className="field-value">{Math.round(l.shadow.opacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.01}
                        value={l.shadow.opacity}
                        onChange={(e) =>
                          onUpdateLayer(l.id, {
                            shadow: { ...l.shadow, opacity: parseFloat(e.target.value) },
                          })
                        }
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                  </div>
                  <div className="field-row">
                    <div className="field-col">
                      <div className="field-label">
                        <span>Độ mờ</span>
                        <span className="field-value">{l.shadow.blur.toFixed(0)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={50}
                        step={1}
                        value={l.shadow.blur}
                        onChange={(e) =>
                          onUpdateLayer(l.id, {
                            shadow: { ...l.shadow, blur: parseFloat(e.target.value) },
                          })
                        }
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                    <div className="field-col">
                      <div className="field-label">
                        <span>Lệch X</span>
                        <span className="field-value">{l.shadow.offsetX.toFixed(0)}</span>
                      </div>
                      <input
                        type="range"
                        min={-30}
                        max={30}
                        step={1}
                        value={l.shadow.offsetX}
                        onChange={(e) =>
                          onUpdateLayer(l.id, {
                            shadow: { ...l.shadow, offsetX: parseFloat(e.target.value) },
                          })
                        }
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                    <div className="field-col">
                      <div className="field-label">
                        <span>Lệch Y</span>
                        <span className="field-value">{l.shadow.offsetY.toFixed(0)}</span>
                      </div>
                      <input
                        type="range"
                        min={-30}
                        max={30}
                        step={1}
                        value={l.shadow.offsetY}
                        onChange={(e) =>
                          onUpdateLayer(l.id, {
                            shadow: { ...l.shadow, offsetY: parseFloat(e.target.value) },
                          })
                        }
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* Background Box Effect */}
            <section className="panel-section">
              <div className="section-header">
                <button
                  type="button"
                  className="section-title"
                  onClick={() => setBgExpanded((v) => !v)}
                >
                  Hộp nền (Background)
                </button>
                <div
                  className={`switch ${l.background.enabled ? 'is-on' : ''}`}
                  role="switch"
                  aria-checked={l.background.enabled}
                  onClick={() =>
                    onUpdateLayer(
                      l.id,
                      { background: { ...l.background, enabled: !l.background.enabled } },
                      true
                    )
                  }
                />
              </div>
              {l.background.enabled && bgExpanded && (
                <>
                  <div className="field-row">
                    <div className="color-chip">
                      <input
                        type="color"
                        value={l.background.color}
                        onChange={(e) =>
                          onUpdateLayer(l.id, {
                            background: { ...l.background, color: e.target.value },
                          })
                        }
                        onBlur={() => onCommitHistory('Sửa nội dung / màu chữ')}
                      />
                      <span className="color-hex">{l.background.color}</span>
                    </div>
                    <div className="field-col">
                      <div className="field-label">
                        <span>Độ mờ nền</span>
                        <span className="field-value">{Math.round(l.background.opacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.01}
                        value={l.background.opacity}
                        onChange={(e) =>
                          onUpdateLayer(l.id, {
                            background: { ...l.background, opacity: parseFloat(e.target.value) },
                          })
                        }
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                  </div>
                  <div className="field-row">
                    <div className="field-col">
                      <div className="field-label">
                        <span>Đệm ngang</span>
                        <span className="field-value">{l.background.paddingX.toFixed(0)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={2}
                        value={l.background.paddingX}
                        onChange={(e) =>
                          onUpdateLayer(l.id, {
                            background: { ...l.background, paddingX: parseFloat(e.target.value) },
                          })
                        }
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                    <div className="field-col">
                      <div className="field-label">
                        <span>Đệm dọc</span>
                        <span className="field-value">{l.background.paddingY.toFixed(0)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={80}
                        step={2}
                        value={l.background.paddingY}
                        onChange={(e) =>
                          onUpdateLayer(l.id, {
                            background: { ...l.background, paddingY: parseFloat(e.target.value) },
                          })
                        }
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                    <div className="field-col">
                      <div className="field-label">
                        <span>Bo góc</span>
                        <span className="field-value">{l.background.borderRadius.toFixed(0)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={80}
                        step={2}
                        value={l.background.borderRadius}
                        onChange={(e) =>
                          onUpdateLayer(l.id, {
                            background: { ...l.background, borderRadius: parseFloat(e.target.value) },
                          })
                        }
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* Position & Rotation */}
            <section className="panel-section">
              <div className="section-header">
                <span className="section-title">Vị trí & Xoay</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                  onClick={() => onUpdateLayer(l.id, { rotation: 0 }, true)}
                >
                  Đặt xoay 0°
                </button>
              </div>
              <div className="field-row" style={{ alignItems: 'center' }}>
                <div className="align-grid" title="Căn nhanh 9 vị trí">
                  {ALIGN_POINTS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className="align-dot-btn"
                      title={p.label}
                      onClick={() => onUpdateLayer(l.id, { x: p.x, y: p.y }, true)}
                    />
                  ))}
                </div>
                <div className="field-col" style={{ gap: 6 }}>
                  <div className="field-row">
                    <div className="field-col">
                      <div className="field-label">
                        <span>X</span>
                        <span className="field-value">{Math.round(l.x * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={0.95}
                        step={0.01}
                        value={l.x}
                        onChange={(e) => onUpdateLayer(l.id, { x: parseFloat(e.target.value) })}
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                    <div className="field-col">
                      <div className="field-label">
                        <span>Y</span>
                        <span className="field-value">{Math.round(l.y * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={0.95}
                        step={0.01}
                        value={l.y}
                        onChange={(e) => onUpdateLayer(l.id, { y: parseFloat(e.target.value) })}
                        onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                      />
                    </div>
                  </div>
                  <div className="field-col">
                    <div className="field-label">
                      <span>Góc xoay</span>
                      <span className="field-value">{l.rotation.toFixed(0)}°</span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={l.rotation}
                      onChange={(e) => onUpdateLayer(l.id, { rotation: parseFloat(e.target.value) })}
                      onPointerUp={() => onCommitHistory('Chỉnh thông số chữ')}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Restore Original */}
            {hasSessionBackup && (
              <section className="panel-section">
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  style={{ width: '100%' }}
                  onClick={onRestoreOriginal}
                >
                  <RotateCcw size={13} />
                  Khôi phục ảnh gốc (huỷ các lần lưu)
                </button>
              </section>
            )}
          </>
        )}
      </div>
        </>
      )}
    </aside>
  );
};
