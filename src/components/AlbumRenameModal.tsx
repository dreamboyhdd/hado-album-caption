import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileSignature,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { GalleryItemSnapshot } from '../types';
import {
  BatchRuleConfig,
  BatchSeparator,
  buildRuleFileName,
  BUILTIN_BATCH_RULES,
  findNextUnusedAlbumNumber,
  getAlbumPrefixCode,
  getTodayDateStr,
  loadSavedBatchRules,
  saveCustomBatchRules,
  TOKEN_LABELS,
} from '../utils/batchCode';
import {
  buildPrefixedName,
  ensureUniqueFileNames,
  PrefixSeparator,
} from '../utils/galleryOrder';

export interface AlbumRenameApplyConfig {
  mode: 'prefix' | 'rule';
  rule: BatchRuleConfig;
  dateStr: string;
  separator: PrefixSeparator;
}

interface AlbumRenameModalProps {
  items: GalleryItemSnapshot[];
  orderedIds?: string[];
  folderName: string;
  initialMode: 'prefix' | 'rule';
  initialRule?: BatchRuleConfig;
  initialDate: string;
  initialSeparator?: PrefixSeparator;
  usedAlbumPrefixes: string[];
  isApplying?: boolean;
  onSaveRule: (config: AlbumRenameApplyConfig) => void;
  onApplyRename: (orderedIds: string[], config: AlbumRenameApplyConfig) => Promise<void> | void;
  onClose: () => void;
}

export const AlbumRenameModal: React.FC<AlbumRenameModalProps> = ({
  items,
  orderedIds,
  folderName,
  initialMode,
  initialRule,
  initialDate,
  initialSeparator = '_',
  usedAlbumPrefixes,
  isApplying = false,
  onSaveRule,
  onApplyRename,
  onClose,
}) => {
  const [mode, setMode] = useState<'prefix' | 'rule'>(initialMode);
  const [separator, setSeparator] = useState<PrefixSeparator>(initialSeparator);
  const [customRules, setCustomRules] = useState<BatchRuleConfig[]>(loadSavedBatchRules);
  const [rule, setRule] = useState<BatchRuleConfig>(() => {
    const base = initialRule ?? BUILTIN_BATCH_RULES[0];
    return { ...base, tokens: base.tokens.map((t) => ({ ...t })) };
  });
  const [dateStr, setDateStr] = useState<string>(initialDate || '');
  const [savingRuleName, setSavingRuleName] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const effectiveOrdered = useMemo(() => {
    if (!orderedIds || orderedIds.length === 0) return items;
    const byId = new Map(items.map((it) => [it.id, it]));
    const list: GalleryItemSnapshot[] = [];
    for (const id of orderedIds) {
      const it = byId.get(id);
      if (it) list.push(it);
    }
    return list.length > 0 ? list : items;
  }, [items, orderedIds]);

  const effectiveDate = dateStr || getTodayDateStr();
  const allRules = useMemo(() => [...BUILTIN_BATCH_RULES, ...customRules], [customRules]);

  const previewNames = useMemo(() => {
    const raw =
      mode === 'rule'
        ? effectiveOrdered.map((it, idx) =>
            buildRuleFileName(
              rule,
              effectiveDate,
              it.ext,
              rule.startNumber + idx,
              rule.startNumber + effectiveOrdered.length - 1
            )
          )
        : effectiveOrdered.map((it, idx) =>
            buildPrefixedName(it.fileName, idx, effectiveOrdered.length, separator)
          );
    return ensureUniqueFileNames(raw);
  }, [mode, effectiveOrdered, rule, effectiveDate, separator]);

  const changedCount = useMemo(() => {
    let n = 0;
    effectiveOrdered.forEach((it, idx) => {
      if (previewNames[idx] !== it.fileName) n += 1;
    });
    return n;
  }, [effectiveOrdered, previewNames]);

  const currentPrefixCode = useMemo(
    () => (mode === 'rule' ? getAlbumPrefixCode(rule, effectiveDate) : ''),
    [mode, rule, effectiveDate]
  );

  const isDuplicateAlbum = Boolean(
    mode === 'rule' &&
      currentPrefixCode &&
      usedAlbumPrefixes.some((p) => p.toLowerCase() === currentPrefixCode.toLowerCase())
  );

  const updateRule = (patch: Partial<BatchRuleConfig>) => {
    setRule((prev) => ({ ...prev, ...patch }));
  };

  const moveToken = (idx: number, delta: -1 | 1) => {
    setRule((prev) => {
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= prev.tokens.length) return prev;
      const tokens = [...prev.tokens];
      const [moved] = tokens.splice(idx, 1);
      tokens.splice(nextIdx, 0, moved);
      return { ...prev, tokens };
    });
  };

  const handleSaveCustomRule = () => {
    const name = (savingRuleName ?? '').trim();
    if (!name) return;
    const saved: BatchRuleConfig = {
      ...rule,
      id: `custom-${Date.now()}`,
      name,
      isBuiltin: false,
      tokens: rule.tokens.map((t) => ({ ...t })),
    };
    const next = [...customRules, saved];
    setCustomRules(next);
    saveCustomBatchRules(next);
    setRule(saved);
    setSavingRuleName(null);
  };

  const handleDeleteCustomRule = (id: string) => {
    const next = customRules.filter((r) => r.id !== id);
    setCustomRules(next);
    saveCustomBatchRules(next);
    if (rule.id === id) {
      setRule({
        ...BUILTIN_BATCH_RULES[0],
        tokens: BUILTIN_BATCH_RULES[0].tokens.map((t) => ({ ...t })),
      });
    }
  };

  const buildConfig = (): AlbumRenameApplyConfig => ({
    mode,
    rule: { ...rule, tokens: rule.tokens.map((t) => ({ ...t })) },
    dateStr,
    separator,
  });

  const handleSaveOnly = () => {
    onSaveRule(buildConfig());
    onClose();
  };

  const handleApplyNow = async () => {
    if (effectiveOrdered.length === 0 || isApplying) return;
    const cfg = buildConfig();
    onSaveRule(cfg);
    await onApplyRename(
      effectiveOrdered.map((i) => i.id),
      cfg
    );
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 680, width: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileSignature size={16} style={{ color: 'var(--accent)' }} />
            <span>Đổi tên ảnh hàng loạt</span>
            {folderName && <span className="gallery-folder-pill">{folderName}</span>}
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 400 }}>
              ({effectiveOrdered.length} ảnh)
            </span>
          </div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 12, maxHeight: '74vh', overflowY: 'auto' }}>
          {/* Mode selector */}
          <div className="bm-section">
            <div className="bm-section-head">
              <span>Kiểu đặt tên file</span>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 400 }}>
                Áp dụng chung khi kéo thả trong Sắp xếp ảnh
              </span>
            </div>
            <div className="gal-seg" style={{ alignSelf: 'flex-start' }}>
              <button
                type="button"
                className={`gal-seg-btn ${mode === 'prefix' ? 'is-active' : ''}`}
                onClick={() => setMode('prefix')}
              >
                Tiền tố STT (01_tenanh.jpg)
              </button>
              <button
                type="button"
                className={`gal-seg-btn ${mode === 'rule' ? 'is-active' : ''}`}
                onClick={() => setMode('rule')}
              >
                Theo bộ quy tắc (27126-A1-01.jpg)
              </button>
            </div>

            {mode === 'prefix' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Ký tự ngăn cách:</span>
                <select
                  className="bm-input"
                  style={{ width: 190 }}
                  value={separator}
                  onChange={(e) => setSeparator(e.target.value as PrefixSeparator)}
                >
                  <option value="_">Gạch dưới: 01_tenanh.jpg</option>
                  <option value="-">Gạch ngang: 01-tenanh.jpg</option>
                  <option value=" ">Dấu cách: 01 tenanh.jpg</option>
                </select>
              </div>
            ) : (
              <>
                <div className="bm-preset-row">
                  {allRules.map((r) => (
                    <span
                      key={r.id}
                      className={`bm-preset-chip ${rule.id === r.id ? 'is-active' : ''}`}
                    >
                      <button
                        type="button"
                        className="bm-preset-btn"
                        onClick={() =>
                          setRule({
                            ...r,
                            tokens: r.tokens.map((t) => ({ ...t })),
                          })
                        }
                      >
                        {r.name}
                      </button>
                      {!r.isBuiltin && (
                        <button
                          type="button"
                          className="bm-preset-del"
                          title="Xoá quy tắc này"
                          onClick={() => handleDeleteCustomRule(r.id)}
                        >
                          <Trash2 size={10} />
                        </button>
                      )}
                    </span>
                  ))}
                  {savingRuleName === null ? (
                    <button
                      type="button"
                      className="bm-preset-add"
                      onClick={() => setSavingRuleName('')}
                      title="Lưu bộ quy tắc hiện tại"
                    >
                      <Plus size={11} />
                      <span>Lưu mẫu</span>
                    </button>
                  ) : (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <input
                        type="text"
                        className="bm-input"
                        style={{ height: 24, width: 130, fontSize: 11 }}
                        placeholder="Tên quy tắc..."
                        autoFocus
                        value={savingRuleName}
                        onChange={(e) => setSavingRuleName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveCustomRule();
                          if (e.key === 'Escape') setSavingRuleName(null);
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                        onClick={handleSaveCustomRule}
                      >
                        Lưu
                      </button>
                    </span>
                  )}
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
                        onClick={() =>
                          updateRule({
                            tokens: rule.tokens.map((t, i) =>
                              i === idx ? { ...t, enabled: !t.enabled } : t
                            ),
                          })
                        }
                        title={tok.enabled ? 'Bấm để ẩn' : 'Bấm để bật'}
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

                <div className="bm-inputs-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                  <label className="bm-field">
                    <span>Brand / Tiền tố</span>
                    <input
                      type="text"
                      className="bm-input"
                      placeholder="vd: HADO"
                      value={rule.brand}
                      onChange={(e) => updateRule({ brand: e.target.value })}
                    />
                  </label>

                  <label className="bm-field">
                    <span>Ký hiệu & Số Album</span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <input
                        type="text"
                        className="bm-input"
                        style={{ width: 40, textAlign: 'center' }}
                        value={rule.albumPrefix}
                        onChange={(e) => updateRule({ albumPrefix: e.target.value.slice(0, 4) })}
                      />
                      <input
                        type="number"
                        min={1}
                        className="bm-input"
                        style={{ flex: 1, minWidth: 0 }}
                        value={rule.albumNumber}
                        onChange={(e) =>
                          updateRule({ albumNumber: Math.max(1, Number(e.target.value) || 1) })
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 30, padding: '0 8px', flexShrink: 0 }}
                        onClick={() =>
                          updateRule({
                            albumNumber: findNextUnusedAlbumNumber(
                              rule,
                              effectiveDate,
                              usedAlbumPrefixes
                            ),
                          })
                        }
                        title="Tự chọn số Album chưa dùng để tránh trùng"
                      >
                        <Sparkles size={12} />
                      </button>
                    </div>
                  </label>

                  <label className="bm-field">
                    <span>Ngày (trống = hôm nay)</span>
                    <input
                      type="date"
                      className="bm-input"
                      value={dateStr}
                      onChange={(e) => setDateStr(e.target.value)}
                    />
                  </label>

                  <label className="bm-field">
                    <span>Dấu ngăn cách</span>
                    <select
                      className="bm-input"
                      value={rule.separator}
                      onChange={(e) => updateRule({ separator: e.target.value as BatchSeparator })}
                    >
                      <option value="-">Gạch ngang (-)</option>
                      <option value="_">Gạch dưới (_)</option>
                      <option value=".">Dấu chấm (.)</option>
                      <option value=" ">Dấu cách</option>
                      <option value="">Viết liền</option>
                    </select>
                  </label>

                  <label className="bm-field">
                    <span>STT bắt đầu từ</span>
                    <input
                      type="number"
                      min={1}
                      className="bm-input"
                      value={rule.startNumber}
                      onChange={(e) =>
                        updateRule({ startNumber: Math.max(1, Number(e.target.value) || 1) })
                      }
                    />
                  </label>

                  <label className="bm-field" style={{ justifyContent: 'flex-end' }}>
                    <span className="gallery-prefix-check" style={{ height: 30 }}>
                      <input
                        type="checkbox"
                        checked={rule.padZero}
                        onChange={(e) => updateRule({ padZero: e.target.checked })}
                      />
                      <span>Đệm số 0 (01, 02…)</span>
                    </span>
                  </label>
                </div>

                {isDuplicateAlbum && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: '#fbbf24',
                      background: 'rgba(245, 158, 11, 0.1)',
                      border: '1px solid rgba(245, 158, 11, 0.35)',
                      borderRadius: 7,
                      padding: '6px 10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span>
                      Mã album <strong>"{currentPrefixCode}"</strong> đã từng dùng — nên tăng số album để không bị trùng.
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ height: 24, fontSize: 11 }}
                      onClick={() =>
                        updateRule({
                          albumNumber: findNextUnusedAlbumNumber(
                            rule,
                            effectiveDate,
                            usedAlbumPrefixes
                          ),
                        })
                      }
                    >
                      <Sparkles size={11} /> Tự tăng số
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Live Preview list */}
          <div className="bm-section">
            <div className="bm-section-head">
              <span>
                Xem trước kết quả ({changedCount}/{effectiveOrdered.length} file sẽ đổi tên)
              </span>
              {effectiveOrdered.length > 0 && (
                <span className="bm-live-code" style={{ fontSize: 11 }}>
                  {previewNames[0]}
                  {effectiveOrdered.length > 1 ? ` → ${previewNames[previewNames.length - 1]}` : ''}
                </span>
              )}
            </div>
            <div className="rename-preview-list">
              {effectiveOrdered.slice(0, 80).map((it, idx) => {
                const nextName = previewNames[idx];
                const changed = nextName !== it.fileName;
                return (
                  <div key={it.id} className={`rename-preview-row ${changed ? 'is-changed' : ''}`}>
                    <span className="rename-preview-idx">{String(idx + 1).padStart(2, '0')}</span>
                    <span className="rename-preview-old" title={it.fileName}>
                      {it.fileName}
                    </span>
                    <span className="rename-preview-arrow">→</span>
                    <span className="rename-preview-new" title={nextName}>
                      {nextName}
                    </span>
                  </div>
                );
              })}
              {effectiveOrdered.length > 80 && (
                <div style={{ padding: '6px 10px', fontSize: 11, color: 'var(--text-muted)', textAlign: 'center' }}>
                  … và {effectiveOrdered.length - 80} ảnh khác
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose} disabled={isApplying}>
            Huỷ
          </button>
          <button type="button" className="btn" onClick={handleSaveOnly} disabled={isApplying}>
            Lưu quy tắc
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={effectiveOrdered.length === 0 || isApplying}
            onClick={() => void handleApplyNow()}
          >
            {isApplying ? (
              <span className="spinner" style={{ width: 12, height: 12 }} />
            ) : (
              <Check size={14} />
            )}
            <span>Đổi tên ngay {changedCount > 0 ? `(${changedCount})` : ''}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
