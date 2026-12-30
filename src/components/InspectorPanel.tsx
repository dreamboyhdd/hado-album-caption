import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  ChevronDown,
  ChevronRight,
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
  Tag,
  Trash2,
  Type,
  Underline,
} from 'lucide-react';
import { EditHistoryEntry, ImageAdjustments, ImageTransform, TextAlign, TextLayer } from '../types';
import { isBatchLayerId } from '../utils/batchCode';
import { buildCssFilterString, isDefaultAdjustments, PHOTO_COLOR_PRESETS } from '../utils/colorPresets';
import { CROP_ASPECT_PRESETS, getOutputDimensions, isDefaultTransform } from '../utils/imageTransform';
import {
  QUICK_STYLE_PRESETS,
  StylePreset,
} from '../utils/defaults';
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

const ALIGN_POINTS: Array<{ x: number; y: number; label: string; short: string; hAlign: TextAlign }> = [
  { x: 0.14, y: 0.1, label: 'Trên trái', short: '↖', hAlign: 'left' },
  { x: 0.5, y: 0.1, label: 'Trên giữa', short: '↑', hAlign: 'center' },
  { x: 0.86, y: 0.1, label: 'Trên phải', short: '↗', hAlign: 'right' },
  { x: 0.14, y: 0.5, label: 'Giữa trái', short: '←', hAlign: 'left' },
  { x: 0.5, y: 0.5, label: 'Chính giữa', short: '•', hAlign: 'center' },
  { x: 0.86, y: 0.5, label: 'Giữa phải', short: '→', hAlign: 'right' },
  { x: 0.14, y: 0.9, label: 'Dưới trái', short: '↙', hAlign: 'left' },
  { x: 0.5, y: 0.9, label: 'Dưới giữa', short: '↓', hAlign: 'center' },
  { x: 0.86, y: 0.9, label: 'Dưới phải', short: '↘', hAlign: 'right' },
];

const CUSTOM_POS_STORAGE_KEY = 'hado:custom-quick-positions:v1';

interface CustomQuickPosition {
  id: string;
  label: string;
  x: number;
  y: number;
  align: TextAlign;
}

function loadCustomQuickPositions(): CustomQuickPosition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_POS_STORAGE_KEY);
    if (!raw) return [];
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p : [];
  } catch {
    return [];
  }
}

function saveCustomQuickPositions(list: CustomQuickPosition[]) {
  try {
    localStorage.setItem(CUSTOM_POS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

const INSPECTOR_COLLAPSE_KEY = 'hado:inspector-collapse:v1';

interface InspectorCollapseState {
  presets: boolean;
  typography: boolean;
  stroke: boolean;
  shadow: boolean;
  bg: boolean;
  position: boolean;
}

const DEFAULT_COLLAPSE: InspectorCollapseState = {
  presets: false, // collapsed by default per user feedback (less frequently used)
  typography: false, // collapsed by default per user feedback
  stroke: true,
  shadow: true,
  bg: true,
  position: false,
};

function loadInspectorCollapse(): InspectorCollapseState {
  try {
    const raw = localStorage.getItem(INSPECTOR_COLLAPSE_KEY);
    if (!raw) return DEFAULT_COLLAPSE;
    const p = JSON.parse(raw);
    return {
      presets: typeof p.presets === 'boolean' ? p.presets : DEFAULT_COLLAPSE.presets,
      typography: typeof p.typography === 'boolean' ? p.typography : DEFAULT_COLLAPSE.typography,
      stroke: typeof p.stroke === 'boolean' ? p.stroke : DEFAULT_COLLAPSE.stroke,
      shadow: typeof p.shadow === 'boolean' ? p.shadow : DEFAULT_COLLAPSE.shadow,
      bg: typeof p.bg === 'boolean' ? p.bg : DEFAULT_COLLAPSE.bg,
      position: typeof p.position === 'boolean' ? p.position : DEFAULT_COLLAPSE.position,
    };
  } catch {
    return DEFAULT_COLLAPSE;
  }
}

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
  const [collapse, setCollapse] = useState<InspectorCollapseState>(loadInspectorCollapse);
  const toggleSection = (key: keyof InspectorCollapseState) => {
    setCollapse((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(INSPECTOR_COLLAPSE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };
  const [isSplitting, setIsSplitting] = useState(false);
  const [customPositions, setCustomPositions] = useState<CustomQuickPosition[]>(loadCustomQuickPositions);
  const [addingPos, setAddingPos] = useState(false);
  const [newPosName, setNewPosName] = useState('');
  const [newPosX, setNewPosX] = useState('50');
  const [newPosY, setNewPosY] = useState('85');
  const [editingPositions, setEditingPositions] = useState(false);
  const [renamingPosId, setRenamingPosId] = useState<string | null>(null);
  const [renamingPosDraft, setRenamingPosDraft] = useState('');

  const persistCustomPositions = (next: CustomQuickPosition[]) => {
    setCustomPositions(next);
    saveCustomQuickPositions(next);
  };

  // Strictly separate main caption layers from Brand / Batch SKU layers!
  const mainLayers = layers.filter((item) => !isBatchLayerId(item.id));
  const batchLayers = layers.filter((item) => isBatchLayerId(item.id));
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
              Lớp chữ ({mainLayers.length})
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

          {mainLayers.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 2px', textAlign: 'center' }}>
              Chưa có chữ trên ảnh này. Nhấn <span className="kbd">T</span> để thêm nhanh.
            </div>
          ) : (
            <div className="layer-list">
              {[...mainLayers].reverse().map((item, revIdx) => {
                const origIdx = mainLayers.length - 1 - revIdx;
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
                        disabled={origIdx === mainLayers.length - 1}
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
                        title="Nhân bản"
                        onClick={() => onDuplicateLayer(item.id)}
                      >
                        <Copy size={12} />
                      </button>
                      <button
                        type="button"
                        className="tiny-btn danger"
                        title="Xoá (↑)"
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

          {batchLayers.length > 0 && (
            <div className="batch-layer-isolated">
              <div className="batch-layer-iso-head">
                <Tag size={10.5} />
                <span>Mã / Brand (riêng • không ảnh hưởng ↑)</span>
              </div>
              {batchLayers.map((b) => (
                <div key={b.id} className="batch-layer-iso-row">
                  <span className="batch-layer-iso-text" title={b.text}>
                    {b.text.replace(/\s+/g, ' ').trim()}
                  </span>
                  <button
                    type="button"
                    className="tiny-btn"
                    title={b.visible ? 'Ẩn mã/brand' : 'Hiện mã/brand'}
                    onClick={() => onUpdateLayer(b.id, { visible: !b.visible }, true)}
                  >
                    {b.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                  </button>
                  <button
                    type="button"
                    className="tiny-btn danger"
                    title="Xoá riêng mã/brand trên ảnh này"
                    onClick={() => onDeleteLayer(b.id)}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {hasPrevStyle && mainLayers.length === 0 && (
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

            {/* Quick Text Position Preset Tool (with create/edit/delete custom positions!) */}
            <section className="panel-section">
              <div className="section-header">
                <span className="section-title" style={{ whiteSpace: 'nowrap' }}>
                  Vị trí nhanh
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', marginRight: 2 }}>
                    {Math.round(l.x * (outDims?.width || naturalWidth || 1000))}px,
                    {Math.round(l.y * (outDims?.height || naturalHeight || 1200))}px
                  </span>
                  <button
                    type="button"
                    className={`tiny-btn ${addingPos ? 'is-active-tint' : ''}`}
                    title="Lưu vị trí hiện tại thành nút vị trí nhanh mới"
                    onClick={() => {
                      setAddingPos((v) => {
                        const next = !v;
                        if (next) {
                          const rw = outDims?.width || naturalWidth || 1000;
                          const rh = outDims?.height || naturalHeight || 1200;
                          setNewPosX(String(Math.round(l.x * rw)));
                          setNewPosY(String(Math.round(l.y * rh)));
                        }
                        return next;
                      });
                      setNewPosName('');
                    }}
                  >
                    <Plus size={13} />
                  </button>
                  <button
                    type="button"
                    className={`tiny-btn ${editingPositions ? 'is-active-tint' : ''}`}
                    title={editingPositions ? 'Xong chỉnh sửa vị trí' : 'Đổi tên / cập nhật / xoá vị trí đã lưu'}
                    disabled={customPositions.length === 0 && !editingPositions}
                    onClick={() => {
                      setEditingPositions((v) => !v);
                      setRenamingPosId(null);
                    }}
                  >
                    <Pencil size={11.5} />
                  </button>
                </div>
              </div>

              {addingPos && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 6 }}>
                  <input
                    type="text"
                    className="input-text"
                    style={{ height: 26, fontSize: 11.5 }}
                    autoFocus
                    spellCheck={false}
                    placeholder="Tên vị trí (vd: Giá góc dưới)..."
                    value={newPosName}
                    onChange={(e) => setNewPosName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newPosName.trim()) {
                        e.preventDefault();
                        const rw = outDims?.width || naturalWidth || 1000;
                        const rh = outDims?.height || naturalHeight || 1200;
                        const px = Math.max(0, Math.min(1, (Number(newPosX) || 0) / rw));
                        const py = Math.max(0, Math.min(1, (Number(newPosY) || 0) / rh));
                        persistCustomPositions([
                          ...customPositions,
                          {
                            id: `pos-${Date.now()}`,
                            label: newPosName.trim(),
                            x: px,
                            y: py,
                            align: l.align,
                          },
                        ]);
                        setNewPosName('');
                        setAddingPos(false);
                      } else if (e.key === 'Escape') {
                        setAddingPos(false);
                      }
                    }}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, color: 'var(--text-secondary)', flex: 1 }}>
                      <span>X</span>
                      <input
                        type="number"
                        min={0}
                        max={outDims?.width || naturalWidth || 10000}
                        className="input-text"
                        style={{ height: 24, fontSize: 11, padding: '0 6px', width: '100%' }}
                        value={newPosX}
                        onChange={(e) => setNewPosX(e.target.value)}
                      />
                      <span>px</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, color: 'var(--text-secondary)', flex: 1 }}>
                      <span>Y</span>
                      <input
                        type="number"
                        min={0}
                        max={outDims?.height || naturalHeight || 10000}
                        className="input-text"
                        style={{ height: 24, fontSize: 11, padding: '0 6px', width: '100%' }}
                        value={newPosY}
                        onChange={(e) => setNewPosY(e.target.value)}
                      />
                      <span>px</span>
                    </label>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      style={{ height: 24, padding: '0 10px', fontSize: 11, flexShrink: 0 }}
                      disabled={!newPosName.trim()}
                      onClick={() => {
                        const rw = outDims?.width || naturalWidth || 1000;
                        const rh = outDims?.height || naturalHeight || 1200;
                        const px = Math.max(0, Math.min(1, (Number(newPosX) || 0) / rw));
                        const py = Math.max(0, Math.min(1, (Number(newPosY) || 0) / rh));
                        persistCustomPositions([
                          ...customPositions,
                          {
                            id: `pos-${Date.now()}`,
                            label: newPosName.trim(),
                            x: px,
                            y: py,
                            align: l.align,
                          },
                        ]);
                        setNewPosName('');
                        setAddingPos(false);
                      }}
                    >
                      Lưu
                    </button>
                  </div>
                </div>
              )}

              {(() => {
                const refH = outDims?.height || naturalHeight || 1200;
                const clampY = (val: number) => Math.max(0.03, Math.min(0.97, val));
                const top100Y = clampY(Math.min(0.45, 100 / refH));
                const bot100Y = clampY(1 - 100 / refH);
                const bot200Y = clampY(1 - 200 / refH);
                const bot300Y = clampY(1 - 300 / refH);

                const presets = [
                  { id: 'top-100', label: 'Trên 100px', x: 0.5, y: top100Y, barY: '12%' },
                  { id: 'center', label: 'Giữa ảnh', x: 0.5, y: 0.5, barY: '50%' },
                  { id: 'bot-300', label: 'Dưới 300px', x: 0.5, y: bot300Y, barY: '69%' },
                  { id: 'bot-200', label: 'Dưới 200px', x: 0.5, y: bot200Y, barY: '79%' },
                  { id: 'bot-100', label: 'Dưới 100px', x: 0.5, y: bot100Y, barY: '89%' },
                ];

                return (
                  <div style={{ display: 'flex', gap: 10, alignItems: 'stretch' }}>
                    {/* Mini skeleton photo preview showing live & clickable positions */}
                    <div
                      title="Xem trước vị trí chữ trên khung ảnh (bấm vào các vạch để đặt nhanh)"
                      style={{
                        position: 'relative',
                        width: 92,
                        minHeight: 132,
                        flexShrink: 0,
                        borderRadius: 8,
                        background:
                          'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.02) 100%)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        overflow: 'hidden',
                      }}
                    >
                      {/* Center vertical guide line */}
                      <div
                        style={{
                          position: 'absolute',
                          left: '50%',
                          top: 0,
                          bottom: 0,
                          width: 1,
                          background: 'rgba(255,255,255,0.08)',
                          transform: 'translateX(-0.5px)',
                          pointerEvents: 'none',
                        }}
                      />
                      {/* Subtle mountain/sun skeleton silhouette */}
                      <div
                        style={{
                          position: 'absolute',
                          top: '28%',
                          left: '50%',
                          transform: 'translateX(-50%)',
                          width: 22,
                          height: 22,
                          borderRadius: 999,
                          background: 'rgba(255,255,255,0.05)',
                          pointerEvents: 'none',
                        }}
                      />

                      {/* Clickable preset bars on the skeleton */}
                      {presets.map((p) => {
                        const active = Math.abs(l.y - p.y) < 0.02 && Math.abs(l.x - 0.5) < 0.04;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            title={p.label}
                            onClick={() =>
                              onUpdateLayer(
                                l.id,
                                { x: p.x, y: p.y, align: 'center' },
                                true,
                                `Đặt vị trí: ${p.label}`
                              )
                            }
                            style={{
                              position: 'absolute',
                              top: p.barY,
                              left: '50%',
                              transform: 'translate(-50%, -50%)',
                              width: active ? '72%' : '56%',
                              height: active ? 8 : 5,
                              borderRadius: 999,
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              background: active ? '#3b82f6' : 'rgba(255,255,255,0.22)',
                              boxShadow: active ? '0 0 0 2px rgba(59,130,246,0.32)' : 'none',
                              transition: 'all 120ms ease',
                            }}
                          />
                        );
                      })}
                    </div>

                    {/* Clean full-width buttons (zero truncated text) */}
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5, justifyContent: 'space-between' }}>
                      {presets.map((p) => {
                        const active = Math.abs(l.y - p.y) < 0.02 && Math.abs(l.x - 0.5) < 0.04;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className={`quick-pos-pill ${active ? 'is-active' : ''}`}
                            style={{
                              width: '100%',
                              height: 23,
                              padding: '0 8px',
                              fontSize: 11,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                            }}
                            onClick={() =>
                              onUpdateLayer(
                                l.id,
                                { x: p.x, y: p.y, align: 'center' },
                                true,
                                `Đặt vị trí: ${p.label}`
                              )
                            }
                          >
                            <span>{p.label}</span>
                            <span style={{ opacity: 0.65, fontSize: 10 }}>
                              {Math.round(p.y * refH)}px
                            </span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        className={`quick-pos-pill ${Math.abs(l.x - 0.5) < 0.015 ? 'is-active' : ''}`}
                        style={{
                          width: '100%',
                          height: 23,
                          padding: '0 8px',
                          fontSize: 11,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                        onClick={() =>
                          onUpdateLayer(l.id, { x: 0.5, align: 'center' }, true, 'Căn giữa ngang')
                        }
                        title="Giữ nguyên vị trí Y hiện tại, chỉ căn giữa theo chiều ngang"
                      >
                        <span>Căn giữa ngang</span>
                        <span style={{ opacity: 0.65, fontSize: 10 }}>
                          {Math.round(0.5 * (outDims?.width || naturalWidth || 1000))}px
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              {customPositions.length > 0 && (
                <div className="quick-pos-custom-grid">
                  {customPositions.map((cp) => {
                    const isActive = Math.abs(l.x - cp.x) < 0.015 && Math.abs(l.y - cp.y) < 0.015;
                    if (editingPositions && renamingPosId === cp.id) {
                      return (
                        <input
                          key={cp.id}
                          type="text"
                          className="input-text"
                          style={{ height: 26, fontSize: 10.5, padding: '0 6px' }}
                          autoFocus
                          value={renamingPosDraft}
                          onChange={(e) => setRenamingPosDraft(e.target.value)}
                          onBlur={() => {
                            if (renamingPosDraft.trim()) {
                              persistCustomPositions(
                                customPositions.map((item) =>
                                  item.id === cp.id ? { ...item, label: renamingPosDraft.trim() } : item
                                )
                              );
                            }
                            setRenamingPosId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (renamingPosDraft.trim()) {
                                persistCustomPositions(
                                  customPositions.map((item) =>
                                    item.id === cp.id ? { ...item, label: renamingPosDraft.trim() } : item
                                  )
                                );
                              }
                              setRenamingPosId(null);
                            } else if (e.key === 'Escape') {
                              setRenamingPosId(null);
                            }
                          }}
                        />
                      );
                    }
                    return (
                      <div key={cp.id} className={`preset-chip-wrap ${editingPositions ? 'is-edit-mode' : ''}`}>
                        <button
                          type="button"
                          className={`quick-pos-pill ${isActive ? 'is-active' : ''}`}
                          style={{ width: '100%' }}
                          title={
                            editingPositions
                              ? 'Bấm để đổi tên vị trí này'
                              : `${cp.label} (X ${Math.round(cp.x * (outDims?.width || naturalWidth || 1000))}px, Y ${Math.round(cp.y * (outDims?.height || naturalHeight || 1200))}px)`
                          }
                          onClick={() => {
                            if (editingPositions) {
                              setRenamingPosId(cp.id);
                              setRenamingPosDraft(cp.label);
                            } else {
                              onUpdateLayer(
                                l.id,
                                { x: cp.x, y: cp.y, align: cp.align },
                                true,
                                `Vị trí: ${cp.label}`
                              );
                            }
                          }}
                        >
                          {cp.label}
                        </button>
                        {editingPositions && (
                          <div className="preset-chip-tools">
                            <button
                              type="button"
                              className="preset-mini-btn"
                              title="Lưu toạ độ X/Y hiện tại cho vị trí này"
                              onClick={(e) => {
                                e.stopPropagation();
                                persistCustomPositions(
                                  customPositions.map((item) =>
                                    item.id === cp.id
                                      ? { ...item, x: l.x, y: l.y, align: l.align }
                                      : item
                                  )
                                );
                              }}
                            >
                              <Save size={9} />
                            </button>
                            <button
                              type="button"
                              className="preset-mini-btn danger"
                              title={`Xoá "${cp.label}"`}
                              onClick={(e) => {
                                e.stopPropagation();
                                persistCustomPositions(customPositions.filter((item) => item.id !== cp.id));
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
              )}
            </section>

            {/* Quick Style Presets (collapsible accordion) */}
            <section className="panel-section">
              <div className="section-header">
                <button
                  type="button"
                  className="section-title section-collapse-btn"
                  onClick={() => toggleSection('presets')}
                  aria-expanded={collapse.presets}
                >
                  {collapse.presets ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <Sparkles size={12} />
                  <span>Mẫu nhanh</span>
                  {!collapse.presets && (
                    <span className="section-meta-badge">{stylePresets.length}</span>
                  )}
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <button
                    type="button"
                    className={`tiny-btn ${addingPreset ? 'is-active-tint' : ''}`}
                    title="Lưu kiểu chữ đang chọn thành mẫu nhanh mới"
                    onClick={() => {
                      if (!collapse.presets) toggleSection('presets');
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
                      if (!collapse.presets) toggleSection('presets');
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

              {collapse.presets && (
                <>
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
                </>
              )}
            </section>

            {/* Typography (collapsible accordion) */}
            <section className="panel-section">
              <div className="section-header">
                <button
                  type="button"
                  className="section-title section-collapse-btn"
                  onClick={() => toggleSection('typography')}
                  aria-expanded={collapse.typography}
                >
                  {collapse.typography ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>Kiểu chữ</span>
                </button>
                {!collapse.typography && (
                  <span className="section-meta-inline" title={`${l.fontFamily} • ${l.color}`}>
                    {l.fontFamily} •{' '}
                    {Math.round(
                      l.fontSizeRatio *
                        (naturalWidth && naturalHeight ? Math.min(naturalWidth, naturalHeight) : 1000)
                    )}
                    px
                  </span>
                )}
              </div>

              {collapse.typography && (
                <>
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
                </>
              )}
            </section>

            {/* Stroke Effect */}
            <section className="panel-section">
              <div className="section-header">
                <button
                  type="button"
                  className="section-title section-collapse-btn"
                  onClick={() => toggleSection('stroke')}
                >
                  {collapse.stroke ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>Viền chữ (Stroke)</span>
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
              {l.stroke.enabled && collapse.stroke && (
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
                  className="section-title section-collapse-btn"
                  onClick={() => toggleSection('shadow')}
                >
                  {collapse.shadow ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>Đổ bóng (Shadow)</span>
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
              {l.shadow.enabled && collapse.shadow && (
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
                  className="section-title section-collapse-btn"
                  onClick={() => toggleSection('bg')}
                >
                  {collapse.bg ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>Hộp nền (Background)</span>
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
              {l.background.enabled && collapse.bg && (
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

            {/* Fine Position & Rotation (collapsible) */}
            <section className="panel-section">
              <div className="section-header">
                <button
                  type="button"
                  className="section-title section-collapse-btn"
                  onClick={() => toggleSection('position')}
                  aria-expanded={collapse.position}
                >
                  {collapse.position ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>Tinh chỉnh vị trí & Xoay</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                  onClick={() => onUpdateLayer(l.id, { rotation: 0 }, true)}
                >
                  {l.rotation.toFixed(0)}°
                </button>
              </div>
              {collapse.position && (
              <div className="field-row" style={{ alignItems: 'center' }}>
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
              )}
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
