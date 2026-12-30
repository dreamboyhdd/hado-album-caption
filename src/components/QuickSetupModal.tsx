import React from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { AppSettings, LayerStyleTemplate } from '../types';
import { QUICK_STYLE_PRESETS } from '../utils/defaults';
import { getTodayDDMMYYYY } from '../utils/galleryOrder';

interface QuickSetupModalProps {
  settings: AppSettings;
  defaultStyle: LayerStyleTemplate;
  onChangeSettings: (patch: Partial<AppSettings>) => void;
  onApplyDefaultStyle: (stylePatch: Partial<LayerStyleTemplate>) => void;
  onClose: () => void;
}

export const QuickSetupModal: React.FC<QuickSetupModalProps> = ({
  settings,
  defaultStyle,
  onChangeSettings,
  onApplyDefaultStyle,
  onClose,
}) => {
  const sampleDate = getTodayDDMMYYYY();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 520, maxWidth: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <SlidersHorizontal size={16} />
            Thiết lập nhanh
          </div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Default quick style picker */}
          <div className="field-col">
            <strong style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
              Mẫu chữ mặc định khi mở album mới
            </strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 4 }}>
              {QUICK_STYLE_PRESETS.map((preset) => {
                const bgEnabled = Boolean(preset.style.background?.enabled);
                const isSelected =
                  Boolean(defaultStyle.background.enabled) === bgEnabled &&
                  (defaultStyle.color || '').toLowerCase() ===
                    (preset.style.color || '').toLowerCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onApplyDefaultStyle(preset.style)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      padding: '12px 8px',
                      borderRadius: 10,
                      background: preset.previewBg,
                      border: `2px solid ${isSelected ? '#3b82f6' : 'rgba(255,255,255,0.1)'}`,
                      cursor: 'pointer',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: preset.style.color,
                        padding: preset.style.background?.enabled ? '3px 10px' : '0',
                        borderRadius: preset.style.background?.enabled ? 8 : 0,
                        background: preset.style.background?.enabled
                          ? preset.style.background.color === '#ffffff'
                            ? `rgba(255,255,255,${preset.style.background.opacity})`
                            : `rgba(0,0,0,${preset.style.background.opacity})`
                          : 'transparent',
                        textShadow: preset.style.stroke?.enabled
                          ? '0 0 3px #000, 0 1px 4px rgba(0,0,0,0.85)'
                          : undefined,
                      }}
                    >
                      Mẫu chữ
                    </span>
                    <span style={{ fontSize: 10.5, color: '#cbd5e1' }}>{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Default caption text */}
          <div className="field-col">
            <label className="field-label" style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
              <strong>Nội dung chữ mặc định</strong>
            </label>
            <input
              type="text"
              className="input-text"
              value={settings.defaultText}
              onChange={(e) => onChangeSettings({ defaultText: e.target.value })}
            />
          </div>

          {/* Naming rule summary (canonical syntax) */}
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 9,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              fontSize: 12,
            }}
          >
            <strong style={{ color: 'var(--text-primary)' }}>Quy tắc đổi tên tự động</strong>
            <div style={{ color: 'var(--text-secondary)' }}>
              Cú pháp duy nhất: <code>DD-MM-YYYY-MÃ-STT.jpg</code>
            </div>
            <div style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
              Ví dụ hôm nay: <code>{sampleDate}-K8F2M-01.jpg</code> → <code>{sampleDate}-K8F2M-02.jpg</code>
              <br />
              Mã 5 ký tự riêng cho từng thư mục giúp không trùng giữa các Workspace. Tự động áp dụng khi mở album và khi kéo thả sắp xếp trong Gallery.
            </div>
          </div>

          {/* Quick toggle auto-save on navigate */}
          <div className="setting-row">
            <div className="setting-text">
              <strong>Tự động lưu khi chuyển ảnh</strong>
              <span>Lưu trực tiếp ảnh đang chỉnh mỗi khi bấm chuyển ảnh khác.</span>
            </div>
            <div
              className={`switch ${settings.autoSaveOnNavigate ? 'is-on' : ''}`}
              role="switch"
              aria-checked={settings.autoSaveOnNavigate}
              onClick={() =>
                onChangeSettings({ autoSaveOnNavigate: !settings.autoSaveOnNavigate })
              }
            />
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Xong
          </button>
        </div>
      </div>
    </div>
  );
};
