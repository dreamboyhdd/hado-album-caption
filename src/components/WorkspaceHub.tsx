import React, { useMemo, useState } from 'react';
import {
  Clock,
  FolderOpen,
  Image as ImageIcon,
  ImagePlus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { WorkspaceRecord } from '../types';
import { formatRelativeTimeVi } from '../utils/thumbGenerator';

interface WorkspaceHubProps {
  workspaces: WorkspaceRecord[];
  onOpenNewAlbum: () => void;
  onOpenWorkspace: (ws: WorkspaceRecord) => void;
  onRemoveWorkspace: (id: string) => void;
  onDropFiles: (files: FileList) => void;
}

export const WorkspaceHub: React.FC<WorkspaceHubProps> = ({
  workspaces,
  onOpenNewAlbum,
  onOpenWorkspace,
  onRemoveWorkspace,
  onDropFiles,
}) => {
  const [query, setQuery] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  const filtered = useMemo(() => {
    const sorted = [...workspaces].sort((a, b) => b.lastOpenedMs - a.lastOpenedMs);
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (ws) =>
        ws.folderName.toLowerCase().includes(q) || ws.folderPath.toLowerCase().includes(q)
    );
  }, [workspaces, query]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="hub-stage"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="hub-container">
        {/* Top Hero / Action Row */}
        <div className={`hub-hero ${isDragOver ? 'is-dragover' : ''}`}>
          <div className="hub-hero-left">
            <div className="hub-logo">
              <ImagePlus size={26} />
            </div>
            <div>
              <h1 className="hub-title">Hado Album Caption</h1>
              <p className="hub-subtitle">
                Quản lý từng album như Workspace — lưu sẵn tiến độ, danh sách text và xem trước ảnh bên trong để mở lại làm tiếp ngay.
              </p>
            </div>
          </div>

          <div className="hub-hero-actions">
            <button
              type="button"
              className="btn btn-primary"
              style={{ height: 38, padding: '0 18px', fontSize: 13 }}
              onClick={onOpenNewAlbum}
            >
              <FolderOpen size={16} />
              Mở thư mục Album
            </button>
          </div>
        </div>

        {/* Workspace Grid */}
        <section className="hub-section">
          <div className="hub-section-header">
            <div className="hub-section-title">
              <Clock size={14} />
              Workspace gần đây ({workspaces.length})
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {workspaces.length >= 3 && (
                <div style={{ position: 'relative', width: 220 }}>
                  <Search
                    size={13}
                    style={{
                      position: 'absolute',
                      left: 8,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                    }}
                  />
                  <input
                    type="text"
                    className="input-text"
                    style={{ paddingLeft: 26, height: 28 }}
                    placeholder="Tìm tên album..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              )}
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Hoặc kéo thả thư mục ảnh vào cửa sổ
              </span>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="hub-empty">
              <ImageIcon size={32} style={{ color: 'var(--text-muted)' }} />
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {workspaces.length === 0
                  ? 'Chưa có Workspace nào'
                  : 'Không tìm thấy album phù hợp'}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 420 }}>
                {workspaces.length === 0
                  ? 'Mỗi khi bạn mở 1 thư mục album, phần mềm sẽ tự động lưu thành 1 Workspace kèm ảnh xem trước, tiến độ và danh sách text của riêng album đó.'
                  : 'Thử từ khoá khác hoặc mở thư mục album mới.'}
              </div>
              <div className="welcome-tips" style={{ width: '100%', maxWidth: 680, marginTop: 12 }}>
                <div className="welcome-tip">
                  <strong>Xem trước 4 ảnh</strong>
                  <span>Nhận ra ngay album nào mà không cần nhớ tên thư mục.</span>
                </div>
                <div className="welcome-tip">
                  <strong>Nhớ vị trí đang làm</strong>
                  <span>Mở lại đúng bức ảnh bạn dừng lần trước (ví dụ ảnh 23/80).</span>
                </div>
                <div className="welcome-tip">
                  <strong>Chữ sửa lại mãi mãi</strong>
                  <span>Lớp chữ & bản gốc được nhúng trực tiếp ngay trong từng file ảnh.</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="ws-grid">
              {filtered.map((ws) => {
                const thumbs = ws.previewThumbs ?? [];
                const pct =
                  ws.totalImages > 0
                    ? Math.min(100, Math.round((ws.editedCount / ws.totalImages) * 100))
                    : 0;
                const displayPath = ws.folderPath.startsWith('web://')
                  ? 'Trình duyệt (Web Workspace)'
                  : ws.folderPath;
                const mosaicClass =
                  thumbs.length <= 1
                    ? 'mosaic-1'
                    : thumbs.length === 2
                      ? 'mosaic-2'
                      : thumbs.length === 3
                        ? 'mosaic-3'
                        : 'mosaic-4';

                return (
                  <div
                    key={ws.id}
                    className="ws-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenWorkspace(ws)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenWorkspace(ws);
                      }
                    }}
                  >
                    {/* Preview Mosaic of photos inside the album */}
                    <div className={`ws-mosaic ${mosaicClass}`}>
                      {thumbs.length === 0 ? (
                        <div className="ws-mosaic-placeholder">
                          <ImageIcon size={26} />
                        </div>
                      ) : (
                        thumbs.slice(0, 4).map((src, i) => (
                          <img key={i} src={src} alt="" className="ws-mosaic-img" draggable={false} />
                        ))
                      )}
                      <span className="ws-badge-count">{ws.totalImages} ảnh</span>
                      {ws.editedCount > 0 && (
                        <span className="ws-badge-done">
                          {ws.editedCount}/{ws.totalImages} xong
                        </span>
                      )}
                      <button
                        type="button"
                        className="ws-remove-btn"
                        title="Xoá khỏi Workspace gần đây (không xoá file ảnh)"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveWorkspace(ws.id);
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    {/* Card Details */}
                    <div className="ws-body">
                      <div className="ws-name" title={ws.folderName}>
                        {ws.folderName}
                      </div>
                      <div className="ws-path" title={ws.folderPath}>
                        {displayPath}
                      </div>

                      <div className="ws-progress-track">
                        <div className="ws-progress-fill" style={{ width: `${pct}%` }} />
                      </div>

                      <div className="ws-meta">
                        <span>{formatRelativeTimeVi(ws.lastOpenedMs)}</span>
                        <span className="ws-resume-pill">
                          Tiếp tục #{Math.min(ws.totalImages, Math.max(1, ws.lastIndex + 1))}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {isDragOver && (
        <div className="drag-overlay">
          <Upload size={34} />
          <div>Thả thư mục ảnh vào đây để tạo Workspace mới</div>
        </div>
      )}
    </div>
  );
};
