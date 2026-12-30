import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderOutput,
  Image as ImageIcon,
  Layers,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AlbumImageInfo, ExportPresetOptions, ImageEditState, WatermarkConfig } from '../types';
import { isBatchLayerId } from '../utils/batchCode';

interface ExportModalProps {
  folderName: string;
  images: AlbumImageInfo[];
  editStates: Record<string, ImageEditState>;
  rawListText: string;
  defaultQuality: number;
  watermark?: WatermarkConfig;
  corruptFiles?: string[];
  onConfirmExport: (options: ExportPresetOptions) => void;
  onClose: () => void;
}

const CHANNEL_PRESETS: Array<{
  id: string;
  label: string;
  desc: string;
  maxEdgePx: number | null;
  jpegQuality: number;
  cleanOutput: boolean;
}> = [
  {
    id: 'original-editable',
    label: 'Bản gốc sửa lại được',
    desc: 'Giữ nguyên kích thước & lớp chữ ẩn ACSLAYR1',
    maxEdgePx: null,
    jpegQuality: 0.95,
    cleanOutput: false,
  },
  {
    id: 'clean-original',
    label: 'Bản sạch (nhẹ ~50%)',
    desc: 'Kích thước gốc, bỏ lớp chữ ẩn để gửi khách',
    maxEdgePx: null,
    jpegQuality: 0.92,
    cleanOutput: true,
  },
  {
    id: 'fb-zalo',
    label: 'Facebook / Zalo (1080px)',
    desc: 'Tối ưu đăng bài, tải nhanh, bản sạch',
    maxEdgePx: 1080,
    jpegQuality: 0.88,
    cleanOutput: true,
  },
  {
    id: 'shopee-tiktok',
    label: 'Shopee / TikTok (1200px)',
    desc: 'Chuẩn sàn TMĐT, sắc nét, bản sạch',
    maxEdgePx: 1200,
    jpegQuality: 0.9,
    cleanOutput: true,
  },
  {
    id: 'hd-2048',
    label: 'HD (2048px)',
    desc: 'Cân bằng độ nét cao & dung lượng, bản sạch',
    maxEdgePx: 2048,
    jpegQuality: 0.92,
    cleanOutput: true,
  },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  folderName,
  images,
  editStates,
  rawListText,
  defaultQuality,
  watermark,
  corruptFiles = [],
  onConfirmExport,
  onClose,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('clean-original');
  const [cleanOutput, setCleanOutput] = useState<boolean>(true);
  const [maxEdgePx, setMaxEdgePx] = useState<number | null>(null);
  const [jpegQuality, setJpegQuality] = useState<number>(defaultQuality || 0.92);
  const [includeWatermark, setIncludeWatermark] = useState<boolean>(
    Boolean(watermark?.enabled && watermark?.dataUrl)
  );

  // Pre-flight check (intentionally does NOT check "images without caption" per user spec)
  const preflight = useMemo(() => {
    const captionMap = new Map<string, string[]>();
    const usedTexts = new Set<string>();

    for (const img of images) {
      const st = editStates[img.id];
      const mainLayers = (st?.layers ?? []).filter(
        (l) => l.visible && !isBatchLayerId(l.id) && l.text.trim().length > 0
      );
      if (mainLayers.length === 0) continue;
      const joined = mainLayers
        .map((l) => l.text.replace(/\s+/g, ' ').trim())
        .join(' | ');
      const norm = joined.toLowerCase();
      usedTexts.add(norm);
      for (const l of mainLayers) {
        const single = l.text.replace(/\s+/g, ' ').trim().toLowerCase();
        if (single) usedTexts.add(single);
        if (l.sourceListText) usedTexts.add(l.sourceListText.trim().toLowerCase());
      }
      const bucket = captionMap.get(norm) ?? [];
      bucket.push(img.fileName);
      captionMap.set(norm, bucket);
    }

    const duplicates: Array<{ text: string; files: string[] }> = [];
    captionMap.forEach((files, text) => {
      if (files.length >= 2) {
        duplicates.push({ text, files });
      }
    });

    const listLines = rawListText
      .split(/\r?\n/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const unusedLines = listLines.filter((line) => !usedTexts.has(line.toLowerCase()));

    const zeroByteFiles = images.filter((im) => im.sizeBytes === 0).map((im) => im.fileName);
    const allCorrupt = Array.from(new Set([...corruptFiles, ...zeroByteFiles]));

    return {
      duplicates,
      unusedLines,
      corruptFiles: allCorrupt,
      hasWarnings: duplicates.length > 0 || unusedLines.length > 0 || allCorrupt.length > 0,
    };
  }, [images, editStates, rawListText, corruptFiles]);

  const applyPreset = (presetId: string) => {
    const p = CHANNEL_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    setSelectedPresetId(p.id);
    setCleanOutput(p.cleanOutput);
    setMaxEdgePx(p.maxEdgePx);
    setJpegQuality(p.jpegQuality);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 580, maxWidth: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FolderOutput size={17} />
            Xuất Album tối ưu ({images.length} ảnh) — {folderName}
          </div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Channel Presets */}
          <div className="field-col">
            <strong style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
              Chọn kênh xuất ảnh
            </strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 4 }}>
              {CHANNEL_PRESETS.map((p) => {
                const active = selectedPresetId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`btn ${active ? 'btn-primary' : ''}`}
                    style={{
                      height: 'auto',
                      padding: '8px 10px',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      textAlign: 'left',
                      gap: 2,
                    }}
                    onClick={() => applyPreset(p.id)}
                  >
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{p.label}</span>
                    <span style={{ fontSize: 10.5, opacity: 0.78 }}>{p.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fine-grained Options */}
          <div className="setting-row">
            <div className="setting-text">
              <strong style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Layers size={13} /> Xuất bản sạch (bỏ layer ẩn ACSLAYR1)
              </strong>
              <span>Giảm dung lượng ~50% khi gửi khách / đăng mạng xã hội.</span>
            </div>
            <div
              className={`switch ${cleanOutput ? 'is-on' : ''}`}
              role="switch"
              aria-checked={cleanOutput}
              onClick={() => setCleanOutput((v) => !v)}
            />
          </div>

          {watermark?.dataUrl && (
            <div className="setting-row">
              <div className="setting-text">
                <strong style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <ImageIcon size={13} /> Đóng dấu Logo Watermark ({watermark.fileName || 'PNG'})
                </strong>
                <span>Chèn logo đã cấu hình trong Cài đặt lên toàn bộ ảnh xuất.</span>
              </div>
              <div
                className={`switch ${includeWatermark ? 'is-on' : ''}`}
                role="switch"
                aria-checked={includeWatermark}
                onClick={() => setIncludeWatermark((v) => !v)}
              />
            </div>
          )}

          <div className="field-col">
            <div className="field-label">
              <strong style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                Chất lượng nén (JPEG / WEBP)
              </strong>
              <span className="field-value">{Math.round(jpegQuality * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.65}
              max={1}
              step={0.01}
              value={jpegQuality}
              onChange={(e) => setJpegQuality(parseFloat(e.target.value))}
            />
          </div>

          {/* Pre-flight Check Summary */}
          <div
            style={{
              borderRadius: 10,
              border: `1px solid ${preflight.hasWarnings ? 'rgba(245, 158, 11, 0.4)' : 'rgba(34, 197, 94, 0.35)'}`,
              background: preflight.hasWarnings ? 'rgba(245, 158, 11, 0.08)' : 'rgba(34, 197, 94, 0.07)',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 600 }}>
              {preflight.hasWarnings ? (
                <>
                  <AlertTriangle size={15} style={{ color: '#f59e0b' }} />
                  Kiểm tra nhanh trước khi xuất (có lưu ý)
                </>
              ) : (
                <>
                  <CheckCircle2 size={15} style={{ color: '#22c55e' }} />
                  Kiểm tra nhanh hoàn tất — Không phát hiện lỗi
                </>
              )}
            </div>

            {preflight.corruptFiles.length > 0 && (
              <div style={{ fontSize: 11.5, color: '#fca5a5' }}>
                • <strong>{preflight.corruptFiles.length} ảnh hỏng / 0 byte:</strong>{' '}
                {preflight.corruptFiles.slice(0, 4).join(', ')}
                {preflight.corruptFiles.length > 4 ? ` (+${preflight.corruptFiles.length - 4} ảnh)` : ''}
              </div>
            )}

            {preflight.duplicates.length > 0 && (
              <div style={{ fontSize: 11.5, color: '#fde68a' }}>
                • <strong>{preflight.duplicates.length} caption bị trùng lặp:</strong>{' '}
                {preflight.duplicates
                  .slice(0, 2)
                  .map((d) => `"${d.text.slice(0, 22)}" (${d.files.length} ảnh)`)
                  .join(', ')}
                {preflight.duplicates.length > 2 ? ` (+${preflight.duplicates.length - 2})` : ''}
              </div>
            )}

            {preflight.unusedLines.length > 0 && (
              <div style={{ fontSize: 11.5, color: '#cbd5e1' }}>
                • <strong>{preflight.unusedLines.length} dòng List Text chưa dùng:</strong>{' '}
                {preflight.unusedLines.slice(0, 3).join(', ')}
                {preflight.unusedLines.length > 3 ? ` (+${preflight.unusedLines.length - 3} dòng)` : ''}
              </div>
            )}

            {!preflight.hasWarnings && (
              <div style={{ fontSize: 11.5, color: '#bbf7d0', display: 'flex', alignItems: 'center', gap: 5 }}>
                <ShieldCheck size={13} /> Không có caption trùng, không còn dòng sót, không có file ảnh lỗi.
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Huỷ
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              onConfirmExport({
                cleanOutput,
                maxEdgePx,
                jpegQuality,
                includeWatermark,
              })
            }
          >
            <FolderOutput size={15} />
            Chọn thư mục & Xuất ảnh
          </button>
        </div>
      </div>
    </div>
  );
};
