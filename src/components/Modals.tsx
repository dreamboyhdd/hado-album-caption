import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, RefreshCw, Trash2, X } from 'lucide-react';
import { AlbumHistoryInfo, AppSettings, UpdateStatusInfo } from '../types';
import { formatFileSize } from '../utils/defaults';

interface SettingsModalProps {
  settings: AppSettings;
  hasAlbum: boolean;
  updateStatus: UpdateStatusInfo;
  onCheckUpdates: () => void;
  onInstallUpdate: () => void;
  onOpenReleases: () => void;
  onChange: (patch: Partial<AppSettings>) => void;
  onClearHistory: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  hasAlbum,
  updateStatus,
  onCheckUpdates,
  onInstallUpdate,
  onOpenReleases,
  onChange,
  onClearHistory,
  onClose,
}) => {
  const [historyInfo, setHistoryInfo] = useState<AlbumHistoryInfo | null>(null);

  useEffect(() => {
    if (!hasAlbum) return;
    window.electronAPI?.getAlbumHistoryInfo?.().then(setHistoryInfo).catch(() => {});
  }, [hasAlbum]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">Cài đặt chỉnh sửa & lưu ảnh</div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="setting-row">
            <div className="setting-text">
              <strong>Tự động lưu khi chuyển ảnh</strong>
              <span>Khi chuyển sang ảnh khác, tự động lưu đè ảnh đang có chữ chưa lưu.</span>
            </div>
            <div
              className={`switch ${settings.autoSaveOnNavigate ? 'is-on' : ''}`}
              role="switch"
              aria-checked={settings.autoSaveOnNavigate}
              onClick={() => onChange({ autoSaveOnNavigate: !settings.autoSaveOnNavigate })}
            />
          </div>

          <div className="setting-row">
            <div className="setting-text">
              <strong>Nhớ kiểu chữ & vị trí cho ảnh sau</strong>
              <span>Khi bấm Thêm chữ (T) ở ảnh mới, kế thừa phông, màu, hiệu ứng & vị trí gần nhất.</span>
            </div>
            <div
              className={`switch ${settings.rememberStyleForNext ? 'is-on' : ''}`}
              role="switch"
              aria-checked={settings.rememberStyleForNext}
              onClick={() => onChange({ rememberStyleForNext: !settings.rememberStyleForNext })}
            />
          </div>

          <div className="setting-row">
            <div className="setting-text">
              <strong>Tự focus ô nhập chữ khi thêm mới</strong>
              <span>Nhấn T là gõ ngay được nội dung cho ảnh hiện tại.</span>
            </div>
            <div
              className={`switch ${settings.autoFocusNewText ? 'is-on' : ''}`}
              role="switch"
              aria-checked={settings.autoFocusNewText}
              onClick={() => onChange({ autoFocusNewText: !settings.autoFocusNewText })}
            />
          </div>

          <div className="setting-row">
            <div className="setting-text">
              <strong>Hiển thị đường căn giữa (Snap Guides)</strong>
              <span>Tự bắt dính khi kéo hộp chữ vào trục giữa ngang/dọc của ảnh.</span>
            </div>
            <div
              className={`switch ${settings.showSnapGuides ? 'is-on' : ''}`}
              role="switch"
              aria-checked={settings.showSnapGuides}
              onClick={() => onChange({ showSnapGuides: !settings.showSnapGuides })}
            />
          </div>

          <div className="field-col" style={{ paddingTop: 4 }}>
            <div className="field-label">
              <strong style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
                Chất lượng ảnh lưu (JPEG / WEBP)
              </strong>
              <span className="field-value">{Math.round(settings.jpegQuality * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.65}
              max={1}
              step={0.01}
              value={settings.jpegQuality}
              onChange={(e) => onChange({ jpegQuality: parseFloat(e.target.value) })}
            />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Khuyến nghị 92%–96% để giữ ảnh nét và dung lượng hợp lý. File PNG luôn lưu không nén mất dữ liệu.
            </span>
          </div>

          <div className="field-col">
            <label className="field-label" style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
              <strong>Nội dung chữ mẫu mặc định</strong>
            </label>
            <input
              type="text"
              className="input-text"
              value={settings.defaultText}
              onChange={(e) => onChange({ defaultText: e.target.value })}
            />
          </div>

          <div className="setting-row">
            <div className="setting-text">
              <strong>Nhúng dữ liệu chữ sửa lại ngay trong file ảnh</strong>
              <span>Ảnh vẫn mở xem bình thường ở mọi nơi, nhưng khi mở lại bằng phần mềm này (kể cả copy sang máy khác hoặc đổi tên file) vẫn xoá/sửa chữ được mà không bị chồng nét.</span>
            </div>
            <div
              className={`switch ${settings.keepEditableBackup ? 'is-on' : ''}`}
              role="switch"
              aria-checked={settings.keepEditableBackup}
              onClick={() => onChange({ keepEditableBackup: !settings.keepEditableBackup })}
            />
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              fontSize: 11.5,
              color: 'var(--text-secondary)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>Cách hoạt động:</strong>{' '}
              Dữ liệu lớp chữ và bản gốc được gắn gọn ở cuối file ảnh (JPG/PNG/WEBP). Không tạo file rác trong thư mục album. Lưu ý: nếu đăng ảnh lên Facebook/Zalo, nền tảng đó sẽ nén lại ảnh và loại bỏ phần dữ liệu phụ trên bản tải lên.
            </div>
            {hasAlbum && historyInfo && historyInfo.fileCount > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                style={{ alignSelf: 'flex-start' }}
                onClick={async () => {
                  await onClearHistory();
                  setHistoryInfo({ fileCount: 0, totalBytes: 0 });
                }}
              >
                <Trash2 size={13} />
                Dọn bản tạm cũ ({historyInfo.fileCount} ảnh • {formatFileSize(historyInfo.totalBytes)})
              </button>
            )}
          </div>

          <div className="update-card">
            <div className="update-card-top">
              <div>
                <div className="update-card-title">
                  Phiên bản & Cập nhật tự động
                  <span className="update-ver-badge">v{updateStatus.currentVersion || __APP_VERSION__}</span>
                </div>
                <div className={`update-card-desc is-${updateStatus.state}`}>
                  {updateStatus.message ||
                    'Tự động kiểm tra bản mới từ GitHub Releases (dreamboyhdd/hado-album-caption).'}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-icon btn-ghost"
                title="Mở trang GitHub Releases"
                onClick={onOpenReleases}
              >
                <ExternalLink size={13} />
              </button>
            </div>

            {updateStatus.state === 'downloading' && (
              <div className="update-progress-track">
                <div
                  className="update-progress-fill"
                  style={{ width: `${updateStatus.progressPercent ?? 0}%` }}
                />
              </div>
            )}

            <div className="update-card-actions">
              {updateStatus.state === 'downloaded' ? (
                <button
                  type="button"
                  className="btn btn-sm btn-success"
                  onClick={onInstallUpdate}
                >
                  <Download size={13} />
                  Khởi động lại & cập nhật v{updateStatus.availableVersion}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
                  onClick={onCheckUpdates}
                >
                  {updateStatus.state === 'checking' || updateStatus.state === 'downloading' ? (
                    <span className="spinner" style={{ width: 12, height: 12, borderWidth: 1.5 }} />
                  ) : (
                    <RefreshCw size={12.5} />
                  )}
                  {updateStatus.state === 'checking'
                    ? 'Đang kiểm tra…'
                    : updateStatus.state === 'downloading'
                      ? `Đang tải (${updateStatus.progressPercent ?? 0}%)`
                      : 'Kiểm tra cập nhật'}
                </button>
              )}
            </div>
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

interface ShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUTS: Array<{ label: string; keys: string[] }> = [
  { label: 'Lưu ảnh hiện tại & sang ảnh tiếp theo', keys: ['Ctrl', 'Space'] },
  { label: 'Trở lại ảnh trước', keys: ['Ctrl', 'Alt trái'] },
  { label: 'Lưu trực tiếp ảnh hiện tại', keys: ['Ctrl', 'S'] },
  { label: 'Lưu tất cả ảnh chưa lưu', keys: ['Ctrl', 'Shift', 'S'] },
  { label: 'Chèn nhanh dòng chữ chưa dùng tiếp theo', keys: ['↓', 'hoặc', 'C'] },
  { label: 'Xoá lớp chữ đang chọn (hoặc lớp trên cùng)', keys: ['↑', 'hoặc', 'Delete'] },
  { label: 'Thêm hộp chữ mới (khi không đang gõ)', keys: ['T'] },
  { label: 'Sửa trực tiếp nội dung chữ đang chọn', keys: ['Enter'] },
  { label: 'Thoát gõ chữ / bỏ chọn', keys: ['Esc'] },
  { label: 'Ảnh trước / Ảnh tiếp theo', keys: ['← / →'] },
  { label: 'Chuyển ảnh nhanh (ngay cả khi đang gõ)', keys: ['Ctrl', '← / →'] },
  { label: 'Hoàn tác / Làm lại (Undo / Redo)', keys: ['Ctrl', 'Z / Y'] },
  { label: 'Sao chép / Dán lớp chữ sang ảnh khác', keys: ['Ctrl', 'C / V'] },
  { label: 'Nhân bản lớp chữ', keys: ['Ctrl', 'D'] },
  { label: 'Xoá lớp chữ đang chọn', keys: ['Delete'] },
  { label: 'Di chuyển tinh chỉnh chữ 1px / 10px', keys: ['Shift', 'Mũi tên'] },
  { label: 'Di chuyển vùng nhìn (Pan)', keys: ['Space', 'Kéo chuột'] },
  { label: 'Phóng to / Thu nhỏ ảnh', keys: ['Ctrl', 'Cuộn chuột'] },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">Phím tắt thao tác nhanh</div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="shortcut-table">
            {SHORTCUTS.map((s) => (
              <React.Fragment key={s.label}>
                <div className="shortcut-label">{s.label}</div>
                <div className="shortcut-keys">
                  {s.keys.map((k) => (
                    <span key={k} className="kbd">
                      {k}
                    </span>
                  ))}
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};

interface UnsavedDialogProps {
  dirtyCount: number;
  isSaving: boolean;
  onSaveAllAndProceed: () => void;
  onDiscardAndProceed: () => void;
  onCancel: () => void;
}

export const UnsavedDialog: React.FC<UnsavedDialogProps> = ({
  dirtyCount,
  isSaving,
  onSaveAllAndProceed,
  onDiscardAndProceed,
  onCancel,
}) => {
  return (
    <div className="modal-backdrop" onClick={isSaving ? undefined : onCancel}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">Còn {dirtyCount} ảnh chưa lưu</div>
          {!isSaving && (
            <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onCancel}>
              <X size={16} />
            </button>
          )}
        </div>
        <div className="modal-body">
          <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
            Bạn có <strong style={{ color: 'var(--text-primary)' }}>{dirtyCount}</strong> ảnh có thay đổi chưa được lưu trực tiếp ra ổ đĩa. Bạn muốn lưu tất cả trước khi tiếp tục không?
          </p>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" disabled={isSaving} onClick={onCancel}>
            Huỷ
          </button>
          <button type="button" className="btn btn-danger" disabled={isSaving} onClick={onDiscardAndProceed}>
            Bỏ qua thay đổi
          </button>
          <button type="button" className="btn btn-primary" disabled={isSaving} onClick={onSaveAllAndProceed}>
            {isSaving ? <span className="spinner" /> : null}
            Lưu tất cả & Tiếp tục
          </button>
        </div>
      </div>
    </div>
  );
};
