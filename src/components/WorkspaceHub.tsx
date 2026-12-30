import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Clock,
  FolderDown,
  FolderOpen,
  FolderUp,
  Image as ImageIcon,
  ImagePlus,
  LayoutGrid,
  List,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { WorkspaceRecord } from '../types';
import { formatDateVi, formatRelativeTimeVi } from '../utils/thumbGenerator';

type HubFilter = 'all' | 'edited' | 'unedited';
type HubSort = 'recent' | 'created' | 'name' | 'total' | 'edited';
type HubViewMode = 'grid' | 'list';

const HUB_VIEW_STORAGE_KEY = 'hado:hub-view-mode';

function readInitialViewMode(): HubViewMode {
  try {
    const raw = window.localStorage.getItem(HUB_VIEW_STORAGE_KEY);
    return raw === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

interface WorkspaceHubProps {
  workspaces: WorkspaceRecord[];
  onOpenNewAlbum: () => void;
  onOpenWorkspace: (ws: WorkspaceRecord) => void;
  onRemoveWorkspace: (id: string) => void;
  onDropFiles: (files: FileList) => void;
  onExportBackup?: () => void;
  onImportBackup?: () => void;
  onOpenQuickSetup?: () => void;
}

const SORT_OPTIONS: Array<{ id: HubSort; label: string }> = [
  { id: 'recent', label: 'Mới mở nhất' },
  { id: 'created', label: 'Ngày tạo folder' },
  { id: 'name', label: 'Tên A–Z' },
  { id: 'total', label: 'Nhiều ảnh nhất' },
  { id: 'edited', label: 'Nhiều ảnh đã sửa' },
];

export const WorkspaceHub: React.FC<WorkspaceHubProps> = ({
  workspaces,
  onOpenNewAlbum,
  onOpenWorkspace,
  onRemoveWorkspace,
  onDropFiles,
  onExportBackup,
  onImportBackup,
  onOpenQuickSetup,
}) => {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<HubFilter>('all');
  const [sortMode, setSortMode] = useState<HubSort>('recent');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [viewMode, setViewMode] = useState<HubViewMode>(() => readInitialViewMode());
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleViewModeChange = (next: HubViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem(HUB_VIEW_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const handleColumnSort = (col: HubSort) => {
    if (sortMode === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortMode(col);
      setSortDir(col === 'name' ? 'asc' : 'desc');
    }
  };

  const handleSelectSortOption = (opt: HubSort) => {
    if (sortMode === opt) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortMode(opt);
      setSortDir(opt === 'name' ? 'asc' : 'desc');
    }
    setSortOpen(false);
  };

  useEffect(() => {
    if (!sortOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) {
        setSortOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [sortOpen]);

  const stats = useMemo(() => {
    let totalPhotos = 0;
    let totalEdited = 0;
    let editedWorkspaces = 0;
    for (const ws of workspaces) {
      totalPhotos += ws.totalImages || 0;
      const ed = Math.min(ws.editedCount || 0, ws.totalImages || 0);
      totalEdited += ed;
      if (ed > 0) editedWorkspaces += 1;
    }
    return {
      totalWorkspaces: workspaces.length,
      totalPhotos,
      totalEdited,
      editedWorkspaces,
      uneditedWorkspaces: Math.max(0, workspaces.length - editedWorkspaces),
    };
  }, [workspaces]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = workspaces.filter((ws) => {
      const hasEdits = (ws.editedCount || 0) > 0;
      if (filterMode === 'edited' && !hasEdits) return false;
      if (filterMode === 'unedited' && hasEdits) return false;
      if (!q) return true;
      return (
        ws.folderName.toLowerCase().includes(q) || ws.folderPath.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortMode === 'name') {
      sorted.sort((a, b) => a.folderName.localeCompare(b.folderName, 'vi', { numeric: true }) * dir);
    } else if (sortMode === 'created') {
      sorted.sort((a, b) => ((a.folderCreatedMs ?? 0) - (b.folderCreatedMs ?? 0)) * dir);
    } else if (sortMode === 'total') {
      sorted.sort((a, b) => ((a.totalImages || 0) - (b.totalImages || 0)) * dir);
    } else if (sortMode === 'edited') {
      sorted.sort((a, b) => ((a.editedCount || 0) - (b.editedCount || 0)) * dir);
    } else {
      sorted.sort((a, b) => (a.lastOpenedMs - b.lastOpenedMs) * dir);
    }
    return sorted;
  }, [workspaces, query, filterMode, sortMode, sortDir]);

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
                Quản lý từng album như Workspace — tự động đổi tên chuẩn <code>DD-MM-YYYY-MÃ-STT</code>, lưu nháp chống mất điện và mở lại làm tiếp ngay.
              </p>
            </div>
          </div>

          <div className="hub-hero-actions" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {onOpenQuickSetup && (
              <button
                type="button"
                className="btn"
                style={{ height: 36, padding: '0 12px', fontSize: 12.5 }}
                onClick={onOpenQuickSetup}
                title="Thiết lập nhanh mẫu chữ mặc định & xem quy tắc đổi tên"
              >
                <SlidersHorizontal size={15} />
                Thiết lập nhanh
              </button>
            )}
            {onImportBackup && (
              <button
                type="button"
                className="btn"
                style={{ height: 36, padding: '0 12px', fontSize: 12.5 }}
                onClick={onImportBackup}
                title="Khôi phục danh sách Workspace & Cấu hình từ file .json"
              >
                <FolderUp size={15} />
                Khôi phục
              </button>
            )}
            {onExportBackup && workspaces.length > 0 && (
              <button
                type="button"
                className="btn"
                style={{ height: 36, padding: '0 12px', fontSize: 12.5 }}
                onClick={onExportBackup}
                title="Sao lưu toàn bộ Workspace & Cấu hình ra file .json"
              >
                <FolderDown size={15} />
                Sao lưu
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              style={{ height: 38, padding: '0 18px', fontSize: 13 }}
              onClick={onOpenNewAlbum}
            >
              <FolderOpen size={16} />
              Mở Album ảnh
            </button>
          </div>
        </div>

        {/* Quick KPI Summary Strip */}
        {workspaces.length > 0 && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: 10,
              marginBottom: 14,
            }}
          >
            {[
              { label: 'Workspace', value: String(stats.totalWorkspaces), sub: 'album đã lưu' },
              { label: 'Tổng số ảnh', value: String(stats.totalPhotos), sub: 'trong các workspace' },
              { label: 'Ảnh đã sửa', value: String(stats.totalEdited), sub: `trên tổng ${stats.totalPhotos} ảnh` },
              { label: 'Album đã sửa', value: String(stats.editedWorkspaces), sub: `${stats.uneditedWorkspaces} album chưa sửa` },
            ].map((kpi) => (
              <div
                key={kpi.label}
                style={{
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 10,
                  padding: '10px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
                  {kpi.label}
                </span>
                <span style={{ fontSize: 19, fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                  {kpi.value}
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{kpi.sub}</span>
              </div>
            ))}
          </div>
        )}

        {/* Workspace Grid */}
        <section className="hub-section">
          <div className="hub-section-header" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div className="hub-section-title">
              <Clock size={14} />
              Workspace gần đây ({filtered.length}/{workspaces.length})
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {workspaces.length > 0 && (
                <>
                  <div style={{ display: 'inline-flex', gap: 4 }}>
                    {([
                      { id: 'all', label: 'Tất cả' },
                      { id: 'edited', label: 'Đã có sửa' },
                      { id: 'unedited', label: 'Chưa sửa' },
                    ] as const).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`btn btn-sm ${filterMode === f.id ? 'btn-primary' : ''}`}
                        style={{ height: 28, padding: '0 10px', fontSize: 11.5 }}
                        onClick={() => setFilterMode(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {/* Fully styled custom sort dropdown */}
                  <div ref={sortRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <button
                      type="button"
                      onClick={() => setSortOpen((v) => !v)}
                      title="Sắp xếp danh sách Workspace"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        height: 28,
                        minWidth: 140,
                        padding: '0 10px',
                        fontSize: 11.5,
                        fontWeight: 500,
                        color: 'var(--text-primary)',
                        background: sortOpen ? 'var(--bg-hover, rgba(255,255,255,0.08))' : 'var(--bg-surface)',
                        border: `1px solid ${sortOpen ? 'var(--accent, #3b82f6)' : 'var(--border-subtle)'}`,
                        borderRadius: 7,
                        cursor: 'pointer',
                        transition: 'border-color 120ms ease, background 120ms ease',
                      }}
                    >
                      <span>{SORT_OPTIONS.find((o) => o.id === sortMode)?.label ?? 'Mới mở nhất'}</span>
                      <ChevronDown
                        size={13}
                        style={{
                          color: 'var(--text-muted)',
                          transform: sortOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                          transition: 'transform 140ms ease',
                        }}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      title={sortDir === 'asc' ? 'Đang xếp tăng dần (bấm để đổi giảm dần)' : 'Đang xếp giảm dần (bấm để đổi tăng dần)'}
                      aria-label={sortDir === 'asc' ? 'Đổi sang sắp xếp giảm dần' : 'Đổi sang sắp xếp tăng dần'}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 28,
                        height: 28,
                        padding: 0,
                        color: 'var(--text-primary)',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 7,
                        cursor: 'pointer',
                        transition: 'border-color 120ms ease, background 120ms ease',
                      }}
                    >
                      {sortDir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
                    </button>

                    {sortOpen && (
                      <div
                        role="listbox"
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 6px)',
                          right: 0,
                          minWidth: 168,
                          padding: 4,
                          borderRadius: 10,
                          background: '#161a23',
                          border: '1px solid rgba(255,255,255,0.1)',
                          boxShadow: '0 12px 28px rgba(0,0,0,0.48)',
                          zIndex: 60,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                        }}
                      >
                        {SORT_OPTIONS.map((opt) => {
                          const active = opt.id === sortMode;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="option"
                              aria-selected={active}
                              onClick={() => handleSelectSortOption(opt.id)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                width: '100%',
                                padding: '7px 10px',
                                borderRadius: 7,
                                border: 'none',
                                background: active ? 'rgba(59, 130, 246, 0.16)' : 'transparent',
                                color: active ? '#93c5fd' : '#e2e8f0',
                                fontSize: 12,
                                fontWeight: active ? 600 : 400,
                                textAlign: 'left',
                                cursor: 'pointer',
                                transition: 'background 100ms ease',
                              }}
                              onMouseEnter={(e) => {
                                if (!active) e.currentTarget.style.background = 'rgba(255,255,255,0.07)';
                              }}
                              onMouseLeave={(e) => {
                                if (!active) e.currentTarget.style.background = 'transparent';
                              }}
                            >
                              <span>{opt.label}</span>
                              {active && <Check size={13} style={{ color: '#60a5fa' }} />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              {workspaces.length >= 2 && (
                <div style={{ position: 'relative', width: 200 }}>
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
                    style={{ paddingLeft: 26, height: 28, fontSize: 11.5, borderRadius: 7 }}
                    placeholder="Tìm tên album..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              )}

              {workspaces.length > 0 && (
                <div className="gal-seg" role="group" aria-label="Chế độ hiển thị Workspace">
                  <button
                    type="button"
                    className={`gal-seg-btn ${viewMode === 'grid' ? 'is-active' : ''}`}
                    onClick={() => handleViewModeChange('grid')}
                    title="Hiển thị dạng lưới"
                  >
                    <LayoutGrid size={13.5} />
                    <span>Lưới</span>
                  </button>
                  <button
                    type="button"
                    className={`gal-seg-btn ${viewMode === 'list' ? 'is-active' : ''}`}
                    onClick={() => handleViewModeChange('list')}
                    title="Hiển thị dạng danh sách (như Windows Explorer)"
                  >
                    <List size={13.5} />
                    <span>Danh sách</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="hub-empty">
              <ImageIcon size={32} style={{ color: 'var(--text-muted)' }} />
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {workspaces.length === 0
                  ? 'Chưa có Workspace nào'
                  : 'Không có Workspace khớp bộ lọc'}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 420 }}>
                {workspaces.length === 0
                  ? 'Mỗi khi bạn mở 1 thư mục album, phần mềm sẽ tự động lưu thành 1 Workspace kèm ảnh xem trước, tiến độ và danh sách text của riêng album đó.'
                  : 'Thử đổi bộ lọc, từ khoá tìm kiếm hoặc mở thư mục album mới.'}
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
          ) : viewMode === 'list' ? (
            <div className="ws-explorer-list" role="table" aria-label="Danh sách Workspace">
              <div className="ws-exp-header" role="row">
                <button
                  type="button"
                  className={`ws-exp-col-btn ${sortMode === 'name' ? 'is-sorted' : ''}`}
                  onClick={() => handleColumnSort('name')}
                  title="Sắp xếp theo tên thư mục"
                >
                  <span>Tên</span>
                  {sortMode === 'name' && (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                </button>
                <button
                  type="button"
                  className={`ws-exp-col-btn ${sortMode === 'created' ? 'is-sorted' : ''}`}
                  onClick={() => handleColumnSort('created')}
                  title="Sắp xếp theo ngày tạo thư mục"
                >
                  <span>Ngày tạo</span>
                  {sortMode === 'created' && (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                </button>
                <button
                  type="button"
                  className={`ws-exp-col-btn ${sortMode === 'recent' ? 'is-sorted' : ''}`}
                  onClick={() => handleColumnSort('recent')}
                  title="Sắp xếp theo thời gian mở"
                >
                  <span>Ngày mở</span>
                  {sortMode === 'recent' && (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                </button>
                <button
                  type="button"
                  className={`ws-exp-col-btn is-right ${sortMode === 'total' ? 'is-sorted' : ''}`}
                  onClick={() => handleColumnSort('total')}
                  title="Sắp xếp theo số lượng ảnh"
                >
                  <span>Số ảnh</span>
                  {sortMode === 'total' && (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                </button>
                <button
                  type="button"
                  className={`ws-exp-col-btn ${sortMode === 'edited' ? 'is-sorted' : ''}`}
                  onClick={() => handleColumnSort('edited')}
                  title="Sắp xếp theo tiến độ đã sửa"
                >
                  <span>Tiến độ</span>
                  {sortMode === 'edited' && (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                </button>
                <span className="ws-exp-col-label">Thư mục</span>
                <span className="ws-exp-col-label" aria-hidden="true" />
              </div>

              <div className="ws-exp-body">
                {filtered.map((ws) => {
                  const thumb = ws.previewThumbs?.[0];
                  const editedCount = ws.editedCount || 0;
                  const pct =
                    ws.totalImages > 0
                      ? Math.min(100, Math.round((editedCount / ws.totalImages) * 100))
                      : 0;
                  const isLocal = !ws.folderPath.startsWith('web://');
                  const displayPath = isLocal ? ws.folderPath : 'Trình duyệt (Web Workspace)';
                  const exactDate = new Date(ws.lastOpenedMs).toLocaleString('vi-VN');
                  const exactCreatedDate = ws.folderCreatedMs
                    ? new Date(ws.folderCreatedMs).toLocaleString('vi-VN')
                    : 'Không xác định ngày tạo thư mục';

                  return (
                    <div
                      key={ws.id}
                      className="ws-exp-row"
                      role="row"
                      tabIndex={0}
                      onClick={() => onOpenWorkspace(ws)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenWorkspace(ws);
                        }
                      }}
                    >
                      <div className="ws-exp-name-cell">
                        <div className="ws-exp-thumb">
                          {thumb ? (
                            <img src={thumb} alt="" draggable={false} />
                          ) : (
                            <FolderOpen size={15} />
                          )}
                        </div>
                        <div className="ws-exp-name-wrap">
                          <span className="ws-exp-name" title={ws.folderName}>
                            {ws.folderName}
                          </span>
                          <span className="ws-resume-pill ws-exp-resume">
                            #{Math.min(ws.totalImages, Math.max(1, ws.lastIndex + 1))}
                          </span>
                        </div>
                      </div>

                      <span className="ws-exp-date" title={exactCreatedDate}>
                        {ws.folderCreatedMs ? formatDateVi(ws.folderCreatedMs) : '—'}
                      </span>

                      <span className="ws-exp-date" title={exactDate}>
                        {formatRelativeTimeVi(ws.lastOpenedMs)}
                      </span>

                      <span className="ws-exp-count">
                        {ws.totalImages} ảnh
                      </span>

                      <div className="ws-exp-progress">
                        <div className="ws-progress-track ws-exp-track">
                          <div className="ws-progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="ws-exp-pct">
                          {editedCount}/{ws.totalImages}
                        </span>
                      </div>

                      <span className="ws-exp-path" title={ws.folderPath}>
                        {displayPath}
                      </span>

                      <div className="ws-exp-actions">
                        {isLocal && (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost btn-icon"
                            style={{ width: 26, height: 26 }}
                            title="Mở thư mục trong Windows Explorer"
                            onClick={(e) => {
                              e.stopPropagation();
                              window.electronAPI?.revealInExplorer?.(ws.folderPath);
                            }}
                          >
                            <FolderOpen size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost btn-icon ws-exp-remove"
                          style={{ width: 26, height: 26 }}
                          title="Xoá khỏi Workspace gần đây (không xoá file ảnh)"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveWorkspace(ws.id);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="ws-grid">
              {filtered.map((ws) => {
                const thumbs = ws.previewThumbs ?? [];
                const editedCount = ws.editedCount || 0;
                const pct =
                  ws.totalImages > 0
                    ? Math.min(100, Math.round((editedCount / ws.totalImages) * 100))
                    : 0;
                const isLocal = !ws.folderPath.startsWith('web://');
                const displayPath = isLocal ? ws.folderPath : 'Trình duyệt (Web Workspace)';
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
                      {editedCount > 0 && (
                        <span className="ws-badge-done">
                          {editedCount} đã sửa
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
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <div className="ws-name" title={ws.folderName}>
                          {ws.folderName}
                        </div>
                        {isLocal && (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost btn-icon"
                            style={{ width: 22, height: 22, flexShrink: 0 }}
                            title="Mở thư mục trong Windows Explorer"
                            onClick={(e) => {
                              e.stopPropagation();
                              window.electronAPI?.revealInExplorer?.(ws.folderPath);
                            }}
                          >
                            <FolderOpen size={12.5} />
                          </button>
                        )}
                      </div>
                      <div className="ws-path" title={ws.folderPath}>
                        {displayPath}
                      </div>

                      <div className="ws-progress-track">
                        <div className="ws-progress-fill" style={{ width: `${pct}%` }} />
                      </div>

                      <div className="ws-meta">
                        <span
                          title={
                            ws.folderCreatedMs
                              ? `Tạo folder: ${new Date(ws.folderCreatedMs).toLocaleString('vi-VN')} • Mở gần nhất: ${new Date(ws.lastOpenedMs).toLocaleString('vi-VN')}`
                              : `Mở gần nhất: ${new Date(ws.lastOpenedMs).toLocaleString('vi-VN')}`
                          }
                        >
                          {ws.folderCreatedMs
                            ? `Tạo ${formatDateVi(ws.folderCreatedMs)}`
                            : formatRelativeTimeVi(ws.lastOpenedMs)}
                        </span>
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
