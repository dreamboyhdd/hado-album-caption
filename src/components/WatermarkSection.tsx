import React, { useRef } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { WatermarkConfig, WatermarkPosition } from '../types';

interface WatermarkSectionProps {
  watermark: WatermarkConfig;
  onChange: (next: WatermarkConfig) => void;
}

const POSITIONS: Array<{ id: WatermarkPosition; label: string }> = [
  { id: 'top-left', label: 'Trên trái' },
  { id: 'top-right', label: 'Trên phải' },
  { id: 'center', label: 'Giữa ảnh' },
  { id: 'bottom-left', label: 'Dưới trái' },
  { id: 'bottom-right', label: 'Dưới phải' },
];

export const WatermarkSection: React.FC<WatermarkSectionProps> = ({ watermark, onChange }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePickLogo = async () => {
    if (window.electronAPI?.chooseLogoImage) {
      const picked = await window.electronAPI.chooseLogoImage();
      if (!picked) return;
      onChange({
        ...watermark,
        enabled: true,
        dataUrl: picked.dataUrl,
        fileName: picked.fileName,
      });
      return;
    }
    // Web preview fallback: use standard hidden file input
    fileInputRef.current?.click();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      onChange({
        ...watermark,
        enabled: true,
        dataUrl,
        fileName: file.name,
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="bm-section">
      <div className="bm-section-head">
        <span>Đóng dấu Logo / Watermark PNG hàng loạt</span>
        <div
          className={`switch ${watermark.enabled ? 'is-on' : ''}`}
          role="switch"
          aria-checked={watermark.enabled}
          onClick={() => onChange({ ...watermark, enabled: !watermark.enabled })}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/webp,image/jpeg"
          style={{ display: 'none' }}
          onChange={handleFileInputChange}
        />
        <button type="button" className="btn btn-sm" onClick={handlePickLogo}>
          <ImagePlus size={14} />
          {watermark.dataUrl ? 'Đổi file Logo...' : 'Chọn file Logo PNG...'}
        </button>
        {watermark.dataUrl && (
          <>
            <img
              src={watermark.dataUrl}
              alt="Logo preview"
              style={{
                height: 30,
                maxWidth: 90,
                objectFit: 'contain',
                borderRadius: 4,
                background: 'rgba(255,255,255,0.08)',
                padding: 2,
              }}
            />
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {watermark.fileName}
            </span>
            <button
              type="button"
              className="btn btn-sm btn-icon btn-ghost"
              title="Xoá logo"
              onClick={() => onChange({ ...watermark, enabled: false, dataUrl: '', fileName: '' })}
            >
              <Trash2 size={13} />
            </button>
          </>
        )}
      </div>

      {watermark.dataUrl && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {POSITIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`btn btn-sm ${watermark.position === p.id ? 'btn-primary' : ''}`}
                onClick={() => onChange({ ...watermark, position: p.id })}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="field-col" style={{ marginTop: 4 }}>
            <div className="field-label">
              <span>Kích thước Logo</span>
              <span className="field-value">{Math.round(watermark.sizeRatio * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.05}
              max={0.45}
              step={0.01}
              value={watermark.sizeRatio}
              onChange={(e) => onChange({ ...watermark, sizeRatio: parseFloat(e.target.value) })}
            />
          </div>

          <div className="field-col">
            <div className="field-label">
              <span>Độ mờ (Opacity)</span>
              <span className="field-value">{Math.round(watermark.opacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={watermark.opacity}
              onChange={(e) => onChange({ ...watermark, opacity: parseFloat(e.target.value) })}
            />
          </div>

          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Logo sẽ được chèn tự động khi bạn bấm <strong>Save As (Xuất Album)</strong> và có tuỳ chọn bật/tắt ngay trong hộp thoại xuất.
          </span>
        </>
      )}
    </div>
  );
};
