import React, { useEffect, useState } from 'react';
import { Check, PaintRoller, X } from 'lucide-react';
import { TextLayer } from '../types';

export interface ApplyStyleOptions {
  excludeBatch: boolean;
  applyTypography: boolean;
  applyPosition: boolean;
  onlyDirty: boolean;
}

interface ApplyStyleModalProps {
  sourceLayer: TextLayer;
  targetPhotoCount: number;
  targetLayerCount: number;
  batchLayerCount: number;
  onApply: (opts: ApplyStyleOptions) => void;
  onClose: () => void;
}

export const ApplyStyleModal: React.FC<ApplyStyleModalProps> = ({
  sourceLayer,
  targetPhotoCount,
  targetLayerCount,
  batchLayerCount,
  onApply,
  onClose,
}) => {
  const [excludeBatch, setExcludeBatch] = useState(true);
  const [applyTypography, setApplyTypography] = useState(true);
  const [applyPosition, setApplyPosition] = useState(false);
  const [onlyDirty, setOnlyDirty] = useState(false);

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

  const canApply = applyTypography || applyPosition;

  return (
    <div className="modal-backdrop" style={{ zIndex: 1850 }} onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 460, width: '92vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <PaintRoller size={15} style={{ color: 'var(--accent)' }} />
            <span>Áp dụng style chữ hàng loạt</span>
          </div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 12 }}>
          <div className="bm-section">
            <div className="bm-section-head">
              <span>Style nguồn (từ chữ đang chọn)</span>
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 54,
                padding: '8px 12px',
                borderRadius: 8,
                background: '#0a0c10',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <span
                style={{
                  fontFamily: `"${sourceLayer.fontFamily}", "Segoe UI", sans-serif`,
                  fontWeight: sourceLayer.bold ? 700 : 400,
                  fontStyle: sourceLayer.italic ? 'italic' : 'normal',
                  color: sourceLayer.color,
                  opacity: sourceLayer.opacity,
                  fontSize: 16,
                  padding: sourceLayer.background.enabled ? '3px 9px' : 0,
                  borderRadius: sourceLayer.background.enabled ? 6 : 0,
                  background: sourceLayer.background.enabled
                    ? sourceLayer.background.color
                    : 'transparent',
                  textShadow: sourceLayer.stroke.enabled
                    ? `-1px -1px 0 ${sourceLayer.stroke.color}, 1px -1px 0 ${sourceLayer.stroke.color}, -1px 1px 0 ${sourceLayer.stroke.color}, 1px 1px 0 ${sourceLayer.stroke.color}`
                    : sourceLayer.shadow.enabled
                      ? `0 2px 6px ${sourceLayer.shadow.color}`
                      : 'none',
                  maxWidth: '100%',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {sourceLayer.text.replace(/\s+/g, ' ').trim() || 'Mẫu chữ'}
              </span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center' }}>
              {sourceLayer.fontFamily} • Cỡ {Math.round(sourceLayer.fontSizeRatio * 1000) / 10}% • Căn{' '}
              {sourceLayer.align === 'left'
                ? 'trái'
                : sourceLayer.align === 'right'
                  ? 'phải'
                  : 'giữa'}{' '}
              • X {Math.round(sourceLayer.x * 100)}% / Y {Math.round(sourceLayer.y * 100)}%
            </div>
          </div>

          <div className="bm-section" style={{ gap: 9 }}>
            <label className="bm-inline-check" style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
              <input
                type="checkbox"
                checked={applyTypography}
                onChange={(e) => setApplyTypography(e.target.checked)}
              />
              <span>Áp dụng kiểu chữ, cỡ chữ, màu, viền, đổ bóng &amp; hộp nền</span>
            </label>

            <label className="bm-inline-check" style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
              <input
                type="checkbox"
                checked={applyPosition}
                onChange={(e) => setApplyPosition(e.target.checked)}
              />
              <span>Áp dụng luôn vị trí (X, Y), căn lề &amp; góc xoay</span>
            </label>

            <div style={{ height: 1, background: 'var(--border-subtle)', margin: '2px 0' }} />

            <label className="bm-inline-check" style={{ fontSize: 12.5, color: '#fde68a' }}>
              <input
                type="checkbox"
                checked={excludeBatch}
                onChange={(e) => setExcludeBatch(e.target.checked)}
              />
              <span>
                Bỏ qua chữ Brand / Mã hàng loạt{' '}
                {batchLayerCount > 0 ? `(đang có ${batchLayerCount} lớp)` : '(khuyên bật)'}
              </span>
            </label>

            <label className="bm-inline-check" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={onlyDirty}
                onChange={(e) => setOnlyDirty(e.target.checked)}
              />
              <span>Chỉ áp dụng cho các ảnh chưa lưu thay đổi</span>
            </label>
          </div>

          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', textAlign: 'center' }}>
            Phạm vi hiện tại: <strong>{targetPhotoCount}</strong> ảnh ({targetLayerCount} lớp chữ)
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Huỷ
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canApply || targetPhotoCount === 0}
            onClick={() => {
              onApply({ excludeBatch, applyTypography, applyPosition, onlyDirty });
              onClose();
            }}
          >
            <Check size={14} />
            <span>Áp dụng toàn album</span>
          </button>
        </div>
      </div>
    </div>
  );
};
