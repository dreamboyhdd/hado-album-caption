import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, ExternalLink, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { AlbumHistoryInfo, AppSettings, UpdateStatusInfo } from '../types';
import {
  BatchRuleConfig,
  BatchSeparator,
  buildRuleFileName,
  BUILTIN_BATCH_RULES,
  findNextUnusedAlbumNumber,
  getAlbumPrefixCode,
  getTodayDateStr,
  loadSavedBatchRules,
  TOKEN_LABELS,
} from '../utils/batchCode';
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

          {/* Album & File Naming Rules (used automatically inside Gallery Sorter) */}
          {(() => {
            const renameMode = settings.albumRenameMode ?? 'prefix';
            const rule: BatchRuleConfig = settings.albumRenameRule ?? {
              ...BUILTIN_BATCH_RULES[0],
              tokens: BUILTIN_BATCH_RULES[0].tokens.map((t) => ({ ...t })),
            };
            const dateStr = settings.albumRenameDate || getTodayDateStr();
            const usedPrefixes = settings.usedAlbumPrefixes ?? [];
            const customRules = loadSavedBatchRules();
            const allRules = [...BUILTIN_BATCH_RULES, ...customRules];
            const currentPrefixCode = getAlbumPrefixCode(rule, dateStr);
            const isDuplicateAlbum = Boolean(
              currentPrefixCode &&
                usedPrefixes.some((p) => p.toLowerCase() === currentPrefixCode.toLowerCase())
            );
            const sampleName1 = buildRuleFileName(rule, dateStr, '.jpg', rule.startNumber, 50);
            const sampleNameLast = buildRuleFileName(rule, dateStr, '.jpg', rule.startNumber + 49, 50);

            const updateRule = (patch: Partial<BatchRuleConfig>) =>
              onChange({ albumRenameRule: { ...rule, ...patch } });

            return (
              <div className="bm-section">
                <div className="bm-section-head">
                  <span>Quy tắc đặt tên file & Album (dùng trong Gallery)</span>
                </div>
                <div className="gal-seg" style={{ alignSelf: 'flex-start' }}>
                  <button
                    type="button"
                    className={`gal-seg-btn ${renameMode === 'prefix' ? 'is-active' : ''}`}
                    onClick={() => onChange({ albumRenameMode: 'prefix' })}
                  >
                    Tiền tố STT (01_tenanh.jpg)
                  </button>
                  <button
                    type="button"
                    className={`gal-seg-btn ${renameMode === 'rule' ? 'is-active' : ''}`}
                    onClick={() => onChange({ albumRenameMode: 'rule' })}
                  >
                    Theo bộ quy tắc (27126-A1-01.jpg)
                  </button>
                </div>

                {renameMode === 'rule' && (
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
                              onChange({
                                albumRenameRule: {
                                  ...r,
                                  tokens: r.tokens.map((t) => ({ ...t })),
                                },
                              })
                            }
                          >
                            {r.name}
                          </button>
                        </span>
                      ))}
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
                            onClick={() => {
                              const tokens = [...rule.tokens];
                              const [m] = tokens.splice(idx, 1);
                              tokens.splice(idx - 1, 0, m);
                              updateRule({ tokens });
                            }}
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
                          >
                            {TOKEN_LABELS[tok.id]}
                          </button>
                          <button
                            type="button"
                            className="bm-tok-move"
                            disabled={idx === rule.tokens.length - 1}
                            onClick={() => {
                              const tokens = [...rule.tokens];
                              const [m] = tokens.splice(idx, 1);
                              tokens.splice(idx + 1, 0, m);
                              updateRule({ tokens });
                            }}
                          >
                            <ArrowRight size={10} />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="bm-inputs-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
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
                                albumNumber: findNextUnusedAlbumNumber(rule, dateStr, usedPrefixes),
                              })
                            }
                            title="Tự chọn số Album chưa dùng để tránh trùng"
                          >
                            <Sparkles size={12} />
                          </button>
                        </div>
                      </label>
                      <label className="bm-field">
                        <span>Ngày (để trống = hôm nay)</span>
                        <input
                          type="date"
                          className="bm-input"
                          value={settings.albumRenameDate ?? ''}
                          onChange={(e) => onChange({ albumRenameDate: e.target.value })}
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
                    </div>

                    <div className="bm-live-preview-bar">
                      <span className="bm-live-label">Xem trước:</span>
                      <span className="bm-live-code">{sampleName1}</span>
                      <span style={{ color: 'var(--text-muted)' }}>→</span>
                      <span className="bm-live-code">{sampleNameLast}</span>
                      {isDuplicateAlbum && (
                        <span style={{ fontSize: 11, color: '#fbbf24', marginLeft: 'auto', fontWeight: 600 }}>
                          Mã "{currentPrefixCode}" đã dùng — bấm ✨ để tăng số album
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })()}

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

interface ShortcutItem {
  label: string;
  combos: string[][];
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Điều hướng & Lưu',
    items: [
      { label: 'Ảnh trước / Ảnh tiếp theo', combos: [['←'], ['→']] },
      { label: 'Lưu trực tiếp ảnh hiện tại', combos: [['Ctrl', 'S']] },
      { label: 'Lưu tất cả ảnh chưa lưu', combos: [['Ctrl', 'Shift', 'S']] },
      { label: 'Mở thư mục Album', combos: [['Ctrl', 'O']] },
    ],
  },
  {
    title: 'Thao tác chữ',
    items: [
      { label: 'Chèn nhanh dòng chữ chưa dùng tiếp theo', combos: [['↓']] },
      { label: 'Xoá lớp chữ đang chọn (hoặc lớp trên cùng)', combos: [['↑']] },
      { label: 'Thêm hộp chữ mới (khi không đang gõ)', combos: [['T']] },
      { label: 'Sửa trực tiếp nội dung chữ đang chọn', combos: [['Enter']] },
      { label: 'Thoát gõ chữ / bỏ chọn', combos: [['Esc']] },
    ],
  },
  {
    title: 'Chỉnh sửa & Sao chép',
    items: [
      { label: 'Hoàn tác / Làm lại (Undo / Redo)', combos: [['Ctrl', 'Z'], ['Ctrl', 'Y']] },
      { label: 'Sao chép / Dán lớp chữ', combos: [['Ctrl', 'C'], ['Ctrl', 'V']] },
      { label: 'Giảm / Tăng cỡ chữ (±2 px)', combos: [['Ctrl', '['], ['Ctrl', ']']] },
      { label: 'Di chuyển tinh chỉnh chữ', combos: [['Shift', 'Mũi tên']] },
    ],
  },
  {
    title: 'Khác',
    items: [
      { label: 'Mở / đóng bảng phím tắt', combos: [['F1']] },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-shortcuts" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">Phím tắt thao tác nhanh</div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body shortcut-modal-body">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="shortcut-group">
              <div className="shortcut-group-title">{group.title}</div>
              <div className="shortcut-list">
                {group.items.map((item) => (
                  <div key={item.label} className="shortcut-row">
                    <div className="shortcut-label">{item.label}</div>
                    <div className="shortcut-keys">
                      {item.combos.map((combo, ci) => (
                        <React.Fragment key={ci}>
                          {ci > 0 && <span className="shortcut-sep">/</span>}
                          <span className="shortcut-combo">
                            {combo.map((k, ki) => (
                              <React.Fragment key={ki}>
                                {ki > 0 && <span className="shortcut-plus">+</span>}
                                <span className="kbd">{k}</span>
                              </React.Fragment>
                            ))}
                          </span>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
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

interface DeleteImageModalProps {
  fileName: string;
  imageUrl: string;
  indexLabel: string;
  onRemoveFromAlbum: () => void;
  onDeleteFile: () => void;
  onCancel: () => void;
}

export const DeleteImageModal: React.FC<DeleteImageModalProps> = ({
  fileName,
  imageUrl,
  indexLabel,
  onRemoveFromAlbum,
  onDeleteFile,
  onCancel,
}) => {
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">Xoá ảnh khỏi album?</div>
          <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={onCancel}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body" style={{ gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img
              src={imageUrl}
              alt={fileName}
              style={{
                width: 64,
                height: 64,
                objectFit: 'cover',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                flexShrink: 0,
              }}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                {fileName}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                {indexLabel}
              </div>
            </div>
          </div>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            <strong>Bỏ khỏi album</strong> chỉ ẩn ảnh khỏi phiên làm việc này (giữ nguyên file).{' '}
            <strong>Xoá file ảnh</strong> sẽ chuyển vào Thùng rác (app) hoặc xoá khỏi thư mục (web).
          </p>
        </div>
        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn" onClick={onCancel}>
            Huỷ
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onRemoveFromAlbum}>
              Bỏ khỏi album
            </button>
            <button type="button" className="btn btn-danger" onClick={onDeleteFile}>
              Xoá file ảnh
            </button>
          </div>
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
