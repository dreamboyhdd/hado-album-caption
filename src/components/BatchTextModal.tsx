import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Plus,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { GalleryItemSnapshot, WatermarkConfig } from '../types';
import { WatermarkSection } from './WatermarkSection';
import {
  BatchEffectMode,
  BatchRuleConfig,
  BatchScope,
  BatchSeparator,
  BatchStyleConfig,
  BatchTextApplyPayload,
  BatchTextDeletePayload,
  BUILTIN_BATCH_RULES,
  DEFAULT_BATCH_STYLE,
  generateBatchCode,
  getTodayDateStr,
  loadLastBatchState,
  loadSavedBatchRules,
  resolvePositionCoords,
  saveCustomBatchRules,
  saveLastBatchState,
  TOKEN_LABELS,
} from '../utils/batchCode';

interface BatchTextModalProps {
  items: GalleryItemSnapshot[];
  orderedIds: string[];
  fonts: string[];
  defaultFontFamily?: string;
  watermark?: WatermarkConfig;
  onChangeWatermark?: (next: WatermarkConfig) => void;
  onApply: (payload: BatchTextApplyPayload) => void;
  onDelete: (payload: BatchTextDeletePayload) => void;
  onClose: () => void;
}

const QUICK_COLORS = ['#ffffff', '#0f172a', '#fde047', '#38bdf8'];

export const BatchTextModal: React.FC<BatchTextModalProps> = ({
  items,
  orderedIds,
  fonts,
  defaultFontFamily,
  watermark,
  onChangeWatermark,
  onApply,
  onDelete,
  onClose,
}) => {
  const lastState = useMemo(() => loadLastBatchState(), []);
  const [customRules, setCustomRules] = useState<BatchRuleConfig[]>(loadSavedBatchRules);
  const [rule, setRule] = useState<BatchRuleConfig>(() =>
    lastState?.rule ?? {
      ...BUILTIN_BATCH_RULES[0],
      tokens: BUILTIN_BATCH_RULES[0].tokens.map((t) => ({ ...t })),
    }
  );
  const [dateStr, setDateStr] = useState<string>(getTodayDateStr);
  const [scope, setScope] = useState<BatchScope>(lastState?.scope ?? 'has-text');
  const [replaceExistingBatch, setReplaceExistingBatch] = useState<boolean>(
    lastState?.replaceExistingBatch ?? true
  );
  const [style, setStyle] = useState<BatchStyleConfig>(() => ({
    ...DEFAULT_BATCH_STYLE,
    fontFamily: defaultFontFamily || DEFAULT_BATCH_STYLE.fontFamily,
    ...(lastState?.style ?? {}),
  }));
  const [savingRuleName, setSavingRuleName] = useState<string | null>(null);
  const [deleteAllLayers, setDeleteAllLayers] = useState<boolean>(false);
  const [showRealPhoto, setShowRealPhoto] = useState<boolean>(true);
  const [previewLight, setPreviewLight] = useState<boolean>(false);
  const [previewBoxSize, setPreviewBoxSize] = useState<{ w: number; h: number }>({ w: 280, h: 158 });
  const [naturalAspect, setNaturalAspect] = useState<number>(16 / 9);
  const [isDraggingPreview, setIsDraggingPreview] = useState<boolean>(false);
  const [snapAxis, setSnapAxis] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const previewBoxRef = useRef<HTMLDivElement>(null);

  const fallbackPos = resolvePositionCoords(style.position, style.marginPct);
  const curX = typeof style.customX === 'number' ? style.customX : fallbackPos.x;
  const curY = typeof style.customY === 'number' ? style.customY : fallbackPos.y;

  // Auto-save last batch rule & position/style immediately so next open always remembers it
  useEffect(() => {
    saveLastBatchState({ rule, scope, replaceExistingBatch, style });
  }, [rule, scope, replaceExistingBatch, style]);

  const startPreviewTextDrag = (e: React.PointerEvent<HTMLSpanElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const box = previewBoxRef.current;
    if (!box) return;
    setIsDraggingPreview(true);

    const updateFromClient = (clientX: number, clientY: number) => {
      const rect = box.getBoundingClientRect();
      let nx = Math.max(0.02, Math.min(0.98, (clientX - rect.left) / rect.width));
      let ny = Math.max(0.02, Math.min(0.98, (clientY - rect.top) / rect.height));
      let sx = false;
      let sy = false;
      if (Math.abs(nx - 0.5) < 0.025) {
        nx = 0.5;
        sx = true;
      }
      if (Math.abs(ny - 0.5) < 0.03) {
        ny = 0.5;
        sy = true;
      }
      setSnapAxis({ x: sx, y: sy });
      setStyle((p) => ({
        ...p,
        customX: Math.round(nx * 1000) / 1000,
        customY: Math.round(ny * 1000) / 1000,
      }));
    };

    const onMove = (ev: PointerEvent) => updateFromClient(ev.clientX, ev.clientY);
    const onUp = () => {
      setIsDraggingPreview(false);
      setSnapAxis({ x: false, y: false });
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const allRules = useMemo(() => [...BUILTIN_BATCH_RULES, ...customRules], [customRules]);

  const orderedItems = useMemo(() => {
    const byId = new Map(items.map((i) => [i.id, i]));
    return orderedIds.map((id) => byId.get(id)).filter((x): x is GalleryItemSnapshot => Boolean(x));
  }, [items, orderedIds]);

  const counts = useMemo(() => {
    const withText = orderedItems.filter((i) => i.hasText).length;
    const noText = orderedItems.length - withText;
    const withBatch = orderedItems.filter((i) => i.hasBatchText).length;
    return { all: orderedItems.length, withText, noText, withBatch };
  }, [orderedItems]);

  const targetIndices = useMemo(() => {
    const res: number[] = [];
    orderedItems.forEach((it, idx) => {
      if (scope === 'all') res.push(idx);
      else if (scope === 'has-text' && it.hasText) res.push(idx);
      else if (scope === 'no-text' && !it.hasText) res.push(idx);
    });
    return res;
  }, [orderedItems, scope]);

  const targetCount = targetIndices.length;

  // Pick the real first target photo so dragging matches the actual image ratio 1:1
  const samplePhoto = useMemo(() => {
    if (targetIndices.length > 0) return orderedItems[targetIndices[0]];
    return orderedItems[0] ?? null;
  }, [orderedItems, targetIndices]);

  // Keep preview box pixel dimensions synced so font size matches actual photo proportions
  useEffect(() => {
    const el = previewBoxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 10 && rect.height > 10) {
        setPreviewBoxSize({ w: rect.width, h: rect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [samplePhoto?.id, showRealPhoto]);

  const sampleFirst = useMemo(() => {
    const firstSeq =
      rule.seqMode === 'album' && targetIndices.length > 0
        ? rule.startNumber + targetIndices[0]
        : rule.startNumber;
    const totalForPad =
      rule.seqMode === 'album'
        ? rule.startNumber + orderedItems.length - 1
        : rule.startNumber + Math.max(1, targetCount) - 1;
    return generateBatchCode(rule, dateStr, firstSeq, totalForPad) || '(trống)';
  }, [rule, dateStr, targetIndices, orderedItems.length, targetCount]);

  const sampleLast = useMemo(() => {
    if (targetCount <= 1) return null;
    const lastSeq =
      rule.seqMode === 'album'
        ? rule.startNumber + targetIndices[targetIndices.length - 1]
        : rule.startNumber + targetCount - 1;
    const totalForPad =
      rule.seqMode === 'album'
        ? rule.startNumber + orderedItems.length - 1
        : rule.startNumber + targetCount - 1;
    return generateBatchCode(rule, dateStr, lastSeq, totalForPad);
  }, [rule, dateStr, targetIndices, orderedItems.length, targetCount]);

  const toggleToken = (idx: number) => {
    setRule((prev) => {
      const tokens = prev.tokens.map((t, i) => (i === idx ? { ...t, enabled: !t.enabled } : t));
      return { ...prev, tokens };
    });
  };

  const moveToken = (idx: number, delta: -1 | 1) => {
    setRule((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.tokens.length) return prev;
      const tokens = [...prev.tokens];
      const [moved] = tokens.splice(idx, 1);
      tokens.splice(target, 0, moved);
      return { ...prev, tokens };
    });
  };

  const handleSaveCustomRule = () => {
    const trimmed = (savingRuleName ?? '').trim();
    if (!trimmed) return;
    const newRule: BatchRuleConfig = {
      ...rule,
      id: `custom-${Date.now()}`,
      name: trimmed,
      isBuiltin: false,
      tokens: rule.tokens.map((t) => ({ ...t })),
    };
    const next = [...customRules, newRule];
    setCustomRules(next);
    saveCustomBatchRules(next);
    setRule(newRule);
    setSavingRuleName(null);
  };

  const handleDeleteCustomRule = (ruleId: string) => {
    const next = customRules.filter((r) => r.id !== ruleId);
    setCustomRules(next);
    saveCustomBatchRules(next);
    if (rule.id === ruleId) {
      setRule({
        ...BUILTIN_BATCH_RULES[0],
        tokens: BUILTIN_BATCH_RULES[0].tokens.map((t) => ({ ...t })),
      });
    }
  };

  const handleApply = () => {
    if (targetCount === 0 || !sampleFirst || sampleFirst === '(trống)') return;
    saveLastBatchState({ rule, scope, replaceExistingBatch, style });
    onApply({
      orderedIds,
      rule,
      dateStr,
      scope,
      replaceExistingBatch,
      style,
    });
    onClose();
  };

  const handleDelete = () => {
    if (targetCount === 0) return;
    onDelete({
      orderedIds,
      scope,
      deleteAllLayers,
    });
    onClose();
  };

  const previewTextStyle: React.CSSProperties = {
    position: 'absolute',
    left: `${curX * 100}%`,
    top: `${curY * 100}%`,
    transform: 'translate(-50%, -50%)',
    color: style.color,
    opacity: style.opacity,
    fontFamily: `"${style.fontFamily}", "Segoe UI", sans-serif`,
    fontWeight: style.bold ? 700 : 400,
    fontSize: Math.max(8, Math.min(previewBoxSize.w, previewBoxSize.h) * style.fontSizeRatio),
    padding: style.effect === 'box' ? '2px 7px' : 0,
    borderRadius: style.effect === 'box' ? 4 : 0,
    background: style.effect === 'box' ? 'rgba(0, 0, 0, 0.58)' : 'transparent',
    textShadow:
      style.effect === 'stroke'
        ? '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000'
        : style.effect === 'none'
          ? '0 1px 4px rgba(0,0,0,0.65)'
          : 'none',
    lineHeight: 1.2,
    whiteSpace: 'nowrap',
    cursor: isDraggingPreview ? 'grabbing' : 'grab',
    userSelect: 'none',
    zIndex: 2,
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 1850 }} onClick={onClose}>
      <div className="modal-card bm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Tag size={15} style={{ color: 'var(--accent)' }} />
            <span>Thêm text / Đánh mã hàng loạt</span>
          </div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body bm-body">
          {/* 1. Rule Presets Bar */}
          <div className="bm-section">
            <div className="bm-section-head">
              <span>Bộ quy tắc</span>
              {savingRuleName === null ? (
                <button
                  type="button"
                  className="bm-link-btn"
                  onClick={() => setSavingRuleName('')}
                >
                  <Plus size={12} /> Lưu quy tắc hiện tại
                </button>
              ) : (
                <div className="bm-save-rule-row">
                  <input
                    type="text"
                    className="bm-input"
                    style={{ width: 140, height: 24 }}
                    placeholder="Tên quy tắc..."
                    autoFocus
                    value={savingRuleName}
                    onChange={(e) => setSavingRuleName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveCustomRule();
                      if (e.key === 'Escape') setSavingRuleName(null);
                    }}
                  />
                  <button type="button" className="btn btn-sm btn-primary" style={{ height: 24 }} onClick={handleSaveCustomRule}>
                    Lưu
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" style={{ height: 24 }} onClick={() => setSavingRuleName(null)}>
                    Huỷ
                  </button>
                </div>
              )}
            </div>
            <div className="bm-preset-row">
              {allRules.map((r) => (
                <span key={r.id} className={`bm-preset-chip ${rule.id === r.id ? 'is-active' : ''}`}>
                  <button
                    type="button"
                    className="bm-preset-btn"
                    onClick={() => setRule({ ...r, tokens: r.tokens.map((t) => ({ ...t })) })}
                  >
                    {r.name}
                  </button>
                  {!r.isBuiltin && (
                    <button
                      type="button"
                      className="bm-preset-del"
                      onClick={() => handleDeleteCustomRule(r.id)}
                      title="Xoá quy tắc"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {/* 2. Token Order & Values */}
          <div className="bm-section">
            <div className="bm-section-head">
              <span>Thứ tự thành phần mã (bấm để bật/tắt • ← / → để sắp xếp)</span>
            </div>
            <div className="bm-token-bar">
              {rule.tokens.map((tok, idx) => (
                <div
                  key={tok.id}
                  className={`bm-token-chip ${tok.enabled ? 'is-enabled' : ''}`}
                >
                  <button
                    type="button"
                    className="bm-tok-move"
                    disabled={idx === 0}
                    onClick={() => moveToken(idx, -1)}
                    title="Dời sang trái"
                  >
                    <ArrowLeft size={10} />
                  </button>
                  <button
                    type="button"
                    className="bm-tok-label"
                    onClick={() => toggleToken(idx)}
                  >
                    {TOKEN_LABELS[tok.id]}
                  </button>
                  <button
                    type="button"
                    className="bm-tok-move"
                    disabled={idx === rule.tokens.length - 1}
                    onClick={() => moveToken(idx, 1)}
                    title="Dời sang phải"
                  >
                    <ArrowRight size={10} />
                  </button>
                </div>
              ))}
            </div>

            <div className="bm-inputs-grid">
              <label className="bm-field">
                <span>Ngày (năm chỉ lấy số cuối)</span>
                <input
                  type="date"
                  className="bm-input"
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                />
              </label>
              <label className="bm-field">
                <span>Brand / Tiền tố</span>
                <input
                  type="text"
                  className="bm-input"
                  placeholder="vd: HADO hoặc @HadoShop"
                  value={rule.brand}
                  onChange={(e) => setRule((p) => ({ ...p, brand: e.target.value }))}
                />
              </label>
              <label className="bm-field">
                <span>Số Album</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    type="text"
                    className="bm-input"
                    style={{ width: 42, textAlign: 'center' }}
                    title="Ký hiệu trước số album (vd: A hoặc để trống)"
                    placeholder="A"
                    value={rule.albumPrefix}
                    onChange={(e) => setRule((p) => ({ ...p, albumPrefix: e.target.value.slice(0, 4) }))}
                  />
                  <input
                    type="number"
                    min={1}
                    className="bm-input"
                    style={{ flex: 1, minWidth: 0 }}
                    value={rule.albumNumber}
                    onChange={(e) =>
                      setRule((p) => ({ ...p, albumNumber: Math.max(1, Number(e.target.value) || 1) }))
                    }
                  />
                </div>
              </label>
              <label className="bm-field">
                <span>Dấu ngăn cách</span>
                <select
                  className="bm-input"
                  value={rule.separator}
                  onChange={(e) => setRule((p) => ({ ...p, separator: e.target.value as BatchSeparator }))}
                >
                  <option value="-">Gạch ngang (-)</option>
                  <option value="_">Gạch dưới (_)</option>
                  <option value=".">Dấu chấm (.)</option>
                  <option value=" ">Dấu cách</option>
                  <option value="">Viết liền</option>
                </select>
              </label>
              <label className="bm-field">
                <span>STT bắt đầu</span>
                <input
                  type="number"
                  min={0}
                  className="bm-input"
                  value={rule.startNumber}
                  onChange={(e) =>
                    setRule((p) => ({ ...p, startNumber: Math.max(0, Number(e.target.value) || 0) }))
                  }
                />
              </label>
              <label className="bm-field">
                <span>Cách đánh số</span>
                <select
                  className="bm-input"
                  value={rule.seqMode}
                  onChange={(e) =>
                    setRule((p) => ({ ...p, seqMode: e.target.value as 'filtered' | 'album' }))
                  }
                >
                  <option value="filtered">Liên tục theo nhóm chọn</option>
                  <option value="album">Theo đúng STT gốc album</option>
                </select>
              </label>
            </div>

            <div className="bm-live-preview-bar">
              <span className="bm-live-label">Xem trước mã:</span>
              <span className="bm-live-code">{sampleFirst}</span>
              {sampleLast && (
                <>
                  <span style={{ color: 'var(--text-muted)' }}>→</span>
                  <span className="bm-live-code">{sampleLast}</span>
                </>
              )}
              <label className="bm-inline-check" style={{ marginLeft: 'auto' }}>
                <input
                  type="checkbox"
                  checked={rule.padZero}
                  onChange={(e) => setRule((p) => ({ ...p, padZero: e.target.checked }))}
                />
                <span>Đệm số 0 (01, 02)</span>
              </label>
            </div>
          </div>

          {/* 3. Scope + Quick Style */}
          <div className="bm-split-row">
            <div className="bm-section">
              <div className="bm-section-head" style={{ flexWrap: 'nowrap' }}>
                <span style={{ whiteSpace: 'nowrap' }}>Xem trước (kéo vị trí)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  {samplePhoto && (
                    <button
                      type="button"
                      className="bm-link-btn"
                      style={{ whiteSpace: 'nowrap' }}
                      onClick={() => setShowRealPhoto((v) => !v)}
                    >
                      {showRealPhoto ? 'Nền trống' : 'Ảnh gốc'}
                    </button>
                  )}
                  {(!showRealPhoto || !samplePhoto) && (
                    <button
                      type="button"
                      className="bm-link-btn"
                      style={{ whiteSpace: 'nowrap' }}
                      onClick={() => setPreviewLight((v) => !v)}
                    >
                      <Sun size={12} /> {previewLight ? 'Tối' : 'Sáng'}
                    </button>
                  )}
                </div>
              </div>
              {/* Interactive drag-and-drop preview matching real photo aspect ratio */}
              <div className="bm-preview-stage">
                <div
                  ref={previewBoxRef}
                  className={`bm-mini-preview ${!showRealPhoto && previewLight ? 'is-light' : ''}`}
                  style={{
                    aspectRatio: showRealPhoto && samplePhoto ? `${naturalAspect}` : '16 / 9',
                  }}
                >
                  {showRealPhoto && samplePhoto && (
                    <img
                      src={samplePhoto.thumbUrl}
                      alt={samplePhoto.fileName}
                      className="bm-preview-img"
                      style={
                        samplePhoto.rotate90
                          ? { transform: `rotate(${samplePhoto.rotate90}deg)` }
                          : undefined
                      }
                      onLoad={(e) => {
                        const im = e.currentTarget;
                        if (im.naturalWidth > 0 && im.naturalHeight > 0) {
                          const isOdd = (samplePhoto.rotate90 ?? 0) % 180 !== 0;
                          const w = isOdd ? im.naturalHeight : im.naturalWidth;
                          const h = isOdd ? im.naturalWidth : im.naturalHeight;
                          setNaturalAspect(w / h);
                        }
                      }}
                      draggable={false}
                    />
                  )}
                  {snapAxis.x && <div className="bm-snap-v" />}
                  {snapAxis.y && <div className="bm-snap-h" />}
                  <span
                    className={`bm-drag-code ${isDraggingPreview ? 'is-dragging' : ''}`}
                    style={previewTextStyle}
                    onPointerDown={startPreviewTextDrag}
                  >
                    {sampleFirst}
                  </span>
                </div>
              </div>
              <div className="bm-scope-row">
                {(
                  [
                    { id: 'all', label: `Tất cả (${counts.all})` },
                    { id: 'has-text', label: `Có edit text (${counts.withText})` },
                    { id: 'no-text', label: `Chưa có text (${counts.noText})` },
                  ] as Array<{ id: BatchScope; label: string }>
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`bm-scope-btn ${scope === s.id ? 'is-active' : ''}`}
                    style={{ textAlign: 'center', padding: '5px 8px', fontSize: 11 }}
                    onClick={() => setScope(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <label className="bm-inline-check" style={{ marginTop: 2 }}>
                <input
                  type="checkbox"
                  checked={replaceExistingBatch}
                  onChange={(e) => setReplaceExistingBatch(e.target.checked)}
                />
                <span>Thay thế mã hàng loạt cũ (nếu có)</span>
              </label>
            </div>

            <div className="bm-section" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="bm-section-head"><span>Style nhanh</span></div>

                <label className="bm-field">
                  <span>Cỡ chữ: {Math.round(style.fontSizeRatio * 1000) / 10}%</span>
                  <input
                    type="range"
                    min={0.02}
                    max={0.09}
                    step={0.002}
                    value={style.fontSizeRatio}
                    onChange={(e) => setStyle((p) => ({ ...p, fontSizeRatio: Number(e.target.value) }))}
                  />
                </label>

                <label className="bm-field">
                  <span>Độ mờ: {Math.round(style.opacity * 100)}%</span>
                  <input
                    type="range"
                    min={0.3}
                    max={1}
                    step={0.05}
                    value={style.opacity}
                    onChange={(e) => setStyle((p) => ({ ...p, opacity: Number(e.target.value) }))}
                  />
                </label>

                <div className="bm-style-row">
                  <div className="bm-color-row">
                    <input
                      type="color"
                      className="bm-color-picker"
                      value={style.color}
                      onChange={(e) => setStyle((p) => ({ ...p, color: e.target.value }))}
                    />
                    {QUICK_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`bm-swatch ${style.color.toLowerCase() === c ? 'is-active' : ''}`}
                        style={{ background: c }}
                        onClick={() => setStyle((p) => ({ ...p, color: c }))}
                      />
                    ))}
                  </div>
                  <div className="gal-seg">
                    {(
                      [
                        { id: 'none', label: 'Không' },
                        { id: 'stroke', label: 'Viền' },
                        { id: 'box', label: 'Nền' },
                      ] as Array<{ id: BatchEffectMode; label: string }>
                    ).map((ef) => (
                      <button
                        key={ef.id}
                        type="button"
                        className={`gal-seg-btn ${style.effect === ef.id ? 'is-active' : ''}`}
                        onClick={() => setStyle((p) => ({ ...p, effect: ef.id }))}
                      >
                        {ef.label}
                      </button>
                    ))}
                  </div>
                </div>

                {fonts.length > 0 && (
                  <label className="bm-field">
                    <span>Phông chữ</span>
                    <select
                      className="bm-input"
                      value={style.fontFamily}
                      onChange={(e) => setStyle((p) => ({ ...p, fontFamily: e.target.value }))}
                    >
                      {fonts.slice(0, 80).map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <span>Vị trí:</span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span>X</span>
                  <input
                    type="number"
                    min={2}
                    max={98}
                    className="bm-input"
                    style={{ width: 52, height: 26, textAlign: 'center' }}
                    value={Math.round(curX * 100)}
                    onChange={(e) => {
                      const v = Math.max(2, Math.min(98, Number(e.target.value) || 2));
                      setStyle((p) => ({ ...p, customX: v / 100 }));
                    }}
                  />
                  <span>%</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span>Y</span>
                  <input
                    type="number"
                    min={2}
                    max={98}
                    className="bm-input"
                    style={{ width: 52, height: 26, textAlign: 'center' }}
                    value={Math.round(curY * 100)}
                    onChange={(e) => {
                      const v = Math.max(2, Math.min(98, Number(e.target.value) || 2));
                      setStyle((p) => ({ ...p, customY: v / 100 }));
                    }}
                  />
                  <span>%</span>
                </label>
              </div>
            </div>
          </div>

          {onChangeWatermark && (
            <WatermarkSection
              watermark={
                watermark ?? {
                  enabled: false,
                  dataUrl: '',
                  fileName: '',
                  position: 'bottom-right',
                  sizeRatio: 0.16,
                  opacity: 0.85,
                  marginRatio: 0.03,
                }
              }
              onChange={onChangeWatermark}
            />
          )}
        </div>

        <div className="modal-footer bm-footer">
          <div className="bm-footer-left">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={targetCount === 0}
              onClick={handleDelete}
            >
              <Trash2 size={13} />
              <span>Xoá hàng loạt</span>
            </button>
            <label className="bm-inline-check" title="Nếu bỏ chọn, chỉ xoá các lớp mã/brand do công cụ này tạo">
              <input
                type="checkbox"
                checked={deleteAllLayers}
                onChange={(e) => setDeleteAllLayers(e.target.checked)}
              />
              <span>Xoá cả chữ thường</span>
            </label>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Đóng
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={targetCount === 0 || sampleFirst === '(trống)'}
              onClick={handleApply}
            >
              <Check size={14} />
              <span>Áp dụng ({targetCount} ảnh)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
