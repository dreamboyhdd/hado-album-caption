import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  FileText,
  GripVertical,
  ListPlus,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

export interface ListTextItem {
  key: string; // stable line key (index + hash or trimmed value)
  index: number;
  text: string;
}

interface ListTextPanelProps {
  width: number;
  inputHeight: number;
  rawListText: string;
  usedTextMap: Map<string, number>; // trimmed text -> 0-based image index currently using it
  onInputHeightChange: (height: number) => void;
  onResetInputHeight: () => void;
  onRawListTextChange: (value: string) => void;
  onAddTextToCanvas: (text: string) => void;
  onJumpToImageIndex: (imageIndex: number) => void;
  onCollapse: () => void;
}

export const DRAG_TEXT_MIME = 'application/x-acs-text';
const DRAG_REORDER_MIME = 'application/x-acs-reorder';

const STORAGE_QUICK_TAGS_KEY = 'hado:quick-search-tags:v1';
const DEFAULT_QUICK_TAGS = ['Áo', 'Quần', 'Váy', 'Đầm', 'Set'];

function loadQuickTags(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_QUICK_TAGS_KEY);
    if (!raw) return DEFAULT_QUICK_TAGS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
    }
    return DEFAULT_QUICK_TAGS;
  } catch {
    return DEFAULT_QUICK_TAGS;
  }
}

export const ListTextPanel: React.FC<ListTextPanelProps> = ({
  width,
  inputHeight,
  rawListText,
  usedTextMap,
  onInputHeightChange,
  onResetInputHeight,
  onRawListTextChange,
  onAddTextToCanvas,
  onJumpToImageIndex,
  onCollapse,
}) => {
  const [hideUsed, setHideUsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [quickTags, setQuickTags] = useState<string[]>(loadQuickTags);
  const [editingTags, setEditingTags] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [newTagDraft, setNewTagDraft] = useState('');
  const [editTagIdx, setEditTagIdx] = useState<number | null>(null);
  const [editTagDraft, setEditTagDraft] = useState('');
  const [editingRowKey, setEditingRowKey] = useState<string | null>(null);
  const [editingRowDraft, setEditingRowDraft] = useState('');
  const [addingRow, setAddingRow] = useState(false);
  const [newRowDraft, setNewRowDraft] = useState('');
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [reorderFromIndex, setReorderFromIndex] = useState<number | null>(null);
  const [reorderTarget, setReorderTarget] = useState<{ index: number; pos: 'before' | 'after' } | null>(null);
  const [isSplitting, setIsSplitting] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const newTagInputRef = useRef<HTMLInputElement>(null);
  const editTagInputRef = useRef<HTMLInputElement>(null);

  const persistTags = (next: string[]) => {
    setQuickTags(next);
    try {
      localStorage.setItem(STORAGE_QUICK_TAGS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const commitAddTag = () => {
    const trimmed = newTagDraft.trim();
    if (trimmed && !quickTags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      persistTags([...quickTags, trimmed]);
    }
    setNewTagDraft('');
    setAddingTag(false);
  };

  const commitEditTag = () => {
    if (editTagIdx === null) return;
    const trimmed = editTagDraft.trim();
    if (!trimmed) {
      persistTags(quickTags.filter((_, i) => i !== editTagIdx));
    } else {
      const oldVal = quickTags[editTagIdx];
      const next = quickTags.map((t, i) => (i === editTagIdx ? trimmed : t));
      persistTags(next);
      if (searchQuery.trim().toLowerCase() === oldVal.toLowerCase()) {
        setSearchQuery(trimmed);
      }
    }
    setEditTagIdx(null);
    setEditTagDraft('');
  };

  const removeTag = (idx: number) => {
    const removed = quickTags[idx];
    persistTags(quickTags.filter((_, i) => i !== idx));
    if (searchQuery.trim().toLowerCase() === removed?.toLowerCase()) {
      setSearchQuery('');
    }
  };

  // Accent-insensitive Vietnamese normalization for ultra-fast caption search
  const normalizeVi = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();

  const startVerticalSplit = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = inputHeight;
    setIsSplitting(true);
    document.body.classList.add('is-resizing-row');

    const onMove = (ev: PointerEvent) => {
      const panelH = panelRef.current?.getBoundingClientRect().height ?? 700;
      const maxH = Math.max(140, Math.round(panelH - 170));
      const next = Math.max(82, Math.min(maxH, Math.round(startH + (ev.clientY - startY))));
      onInputHeightChange(next);
    };

    const onUp = () => {
      setIsSplitting(false);
      document.body.classList.remove('is-resizing-row');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const items = useMemo<ListTextItem[]>(() => {
    const lines = rawListText.split(/\r?\n/);
    const out: ListTextItem[] = [];
    lines.forEach((raw, idx) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      out.push({
        key: `${idx}:${trimmed}`,
        index: out.length + 1,
        text: trimmed,
      });
    });
    return out;
  }, [rawListText]);

  const normalizeLine = (s: string) => s.replace(/\s+/g, ' ').trim();

  const usedCount = useMemo(
    () => items.reduce((acc, it) => acc + (usedTextMap.has(normalizeLine(it.text)) ? 1 : 0), 0),
    [items, usedTextMap]
  );

  const rawLines = useMemo(() => {
    if (!rawListText) return [];
    let count = 0;
    return rawListText.split(/\r?\n/).map((raw) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        return { raw, index: null as number | null, isUsed: false };
      }
      count += 1;
      return { raw, index: count, isUsed: usedTextMap.has(normalizeLine(trimmed)) };
    });
  }, [rawListText, usedTextMap]);

  const gutterWidth = items.length >= 1000 ? 38 : items.length >= 100 ? 32 : 26;

  useLayoutEffect(() => {
    const ta = textareaRef.current;
    const bd = backdropRef.current;
    if (!ta || !bd) return;

    const sync = () => {
      bd.style.width = `${ta.clientWidth}px`;
      bd.scrollTop = ta.scrollTop;
    };

    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(ta);
    return () => ro.disconnect();
  }, [rawListText, inputHeight, width]);

  const visibleItems = useMemo(() => {
    const base = hideUsed
      ? items.filter((it) => !usedTextMap.has(normalizeLine(it.text)))
      : items;
    const rawQ = searchQuery.trim();
    if (!rawQ) return base;
    const numQ = rawQ.replace(/^#/, '');
    const normQ = normalizeVi(rawQ);
    return base.filter((it) => {
      if (/^\d+$/.test(numQ)) {
        const idxStr = String(it.index);
        const padded = idxStr.padStart(2, '0');
        if (idxStr === numQ || padded.includes(numQ) || idxStr.includes(numQ)) return true;
      }
      return normalizeVi(it.text).includes(normQ);
    });
  }, [items, usedTextMap, hideUsed, searchQuery]);

  const handlePasteClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip) return;
      const sep = rawListText.trim().length > 0 && !rawListText.endsWith('\n') ? '\n' : '';
      onRawListTextChange(rawListText + sep + clip.trim());
    } catch {
      // ignore clipboard permission issues
    }
  };

  const handleImportTxt = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (content) {
        onRawListTextChange(content.replace(/^\uFEFF/, ''));
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleUpdateLine = (targetText: string, lineNumberOneBased: number, nextValue: string) => {
    const cleaned = nextValue.replace(/\r?\n/g, ' ').trim();
    if (!cleaned) {
      setEditingRowKey(null);
      setEditingRowDraft('');
      return;
    }
    const lines = rawListText.split(/\r?\n/);
    let seenNonEmpty = 0;
    const next = lines.map((raw) => {
      if (!raw.trim()) return raw;
      seenNonEmpty += 1;
      if (seenNonEmpty === lineNumberOneBased && raw.trim() === targetText) {
        return cleaned;
      }
      return raw;
    });
    onRawListTextChange(next.join('\n'));
    setEditingRowKey(null);
    setEditingRowDraft('');
  };

  const commitNewRow = () => {
    const cleaned = newRowDraft.replace(/\r?\n/g, ' ').trim();
    if (cleaned) {
      const sep = rawListText.trim().length > 0 && !rawListText.endsWith('\n') ? '\n' : '';
      onRawListTextChange(rawListText + sep + cleaned);
    }
    setNewRowDraft('');
    setAddingRow(false);
  };

  const handleRemoveLine = (targetText: string, lineNumberOneBased: number) => {
    const lines = rawListText.split(/\r?\n/);
    let seenNonEmpty = 0;
    const next = lines.filter((raw) => {
      if (!raw.trim()) return true;
      seenNonEmpty += 1;
      if (seenNonEmpty === lineNumberOneBased && raw.trim() === targetText) {
        return false;
      }
      return true;
    });
    onRawListTextChange(next.join('\n'));
  };

  const handleReorderLines = (fromOneBased: number, toOneBased: number, pos: 'before' | 'after') => {
    const nonEmpty = rawListText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const fromIdx = fromOneBased - 1;
    let targetIdx = toOneBased - 1;
    if (fromIdx < 0 || fromIdx >= nonEmpty.length || targetIdx < 0 || targetIdx >= nonEmpty.length) {
      return;
    }
    const [moved] = nonEmpty.splice(fromIdx, 1);
    if (fromIdx < targetIdx) targetIdx -= 1;
    const insertIdx = pos === 'after' ? targetIdx + 1 : targetIdx;
    nonEmpty.splice(Math.max(0, Math.min(nonEmpty.length, insertIdx)), 0, moved);
    onRawListTextChange(nonEmpty.join('\n'));
  };

  const handleDragStart = (e: React.DragEvent<HTMLButtonElement>, item: ListTextItem) => {
    setDraggingKey(item.key);
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData(
      DRAG_TEXT_MIME,
      JSON.stringify({ key: item.key, text: item.text })
    );
    e.dataTransfer.setData('text/plain', item.text);
  };

  const handleDragEnd = () => {
    setDraggingKey(null);
  };

  return (
    <aside className="list-text-panel" ref={panelRef} style={{ width }}>
      <div className="list-panel-header">
        <div className="section-title" style={{ color: 'var(--text-primary)' }}>
          <ListPlus size={14} style={{ color: '#8bb4ff' }} />
          List Text ({items.length})
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button
            type="button"
            className="tiny-btn"
            title="Dán nhanh từ Clipboard"
            onClick={handlePasteClipboard}
          >
            <ClipboardPaste size={13} />
          </button>
          <button
            type="button"
            className="tiny-btn"
            title="Nhập từ file .txt"
            onClick={() => fileInputRef.current?.click()}
          >
            <FileText size={13} />
          </button>
          <button
            type="button"
            className="tiny-btn danger"
            title="Xoá hết danh sách"
            disabled={!rawListText}
            onClick={() => onRawListTextChange('')}
          >
            <Trash2 size={13} />
          </button>
          <button
            type="button"
            className="tiny-btn"
            title="Thu gọn cột List Text"
            onClick={onCollapse}
          >
            <X size={13} />
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.csv"
          style={{ display: 'none' }}
          onChange={handleImportTxt}
        />
      </div>

      {/* Multi-line input box to paste/edit list text */}
      <div className="list-input-wrap" style={{ height: inputHeight }}>
        <div
          className="list-input-box"
          style={{ '--gutter-w': `${gutterWidth}px` } as React.CSSProperties}
        >
          <div className="list-input-backdrop" ref={backdropRef} aria-hidden="true">
            {rawLines.map((line, idx) => (
              <div key={idx} className="list-input-line">
                <span className={`list-input-ln ${line.isUsed ? 'is-used' : ''}`}>
                  {line.index !== null ? String(line.index).padStart(2, '0') : ''}
                </span>
                <span className="list-input-ghost">{line.raw || '\u200b'}</span>
              </div>
            ))}
          </div>
          <textarea
            ref={textareaRef}
            className="list-input-area"
            spellCheck={false}
            value={rawListText}
            onChange={(e) => onRawListTextChange(e.target.value)}
            onScroll={(e) => {
              if (backdropRef.current) {
                backdropRef.current.scrollTop = e.currentTarget.scrollTop;
              }
            }}
            placeholder={'Nhập hoặc dán list text\n(mỗi dòng 1 câu caption)...'}
          />
        </div>
      </div>

      {/* Horizontal splitter: drag up/down to resize input box vs draggable button list */}
      <div
        className={`split-handle-h ${isSplitting ? 'is-dragging' : ''}`}
        onPointerDown={startVerticalSplit}
        onDoubleClick={onResetInputHeight}
        title="Kéo lên/xuống để đổi chiều cao ô nhập (double-click đặt lại)"
      />

      {/* Search box to jump straight to any line by text or STT */}
      <div className="list-search-wrap">
        <Search size={12.5} className="list-search-icon" />
        <input
          type="text"
          className="list-search-input"
          spellCheck={false}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Tìm theo chữ hoặc STT (vd: 12)..."
        />
        {searchQuery && (
          <>
            <span className="list-search-count">
              {visibleItems.length}/{items.length}
            </span>
            <button
              type="button"
              className="tiny-btn"
              style={{ width: 18, height: 18, flexShrink: 0 }}
              onClick={() => setSearchQuery('')}
              title="Xoá tìm kiếm"
            >
              <X size={11} />
            </button>
          </>
        )}
      </div>

      <div className="list-input-meta list-input-meta-lower">
        <span>
          Đã dùng: <strong style={{ color: 'var(--text-primary)' }}>{usedCount}</strong>/{items.length}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {usedCount > 0 && (
            <button
              type="button"
              className={`list-meta-btn ${hideUsed ? 'is-active' : ''}`}
              onClick={() => setHideUsed((v) => !v)}
              title="Ẩn/hiện các dòng đang được dùng trên ảnh"
            >
              {hideUsed ? 'Hiện hết' : 'Ẩn đã dùng'}
            </button>
          )}
        </div>
      </div>

      {/* Quick-filter keyword chips with add (+) and edit/remove support */}
      <div className="quick-tags-bar">
        {quickTags.map((tag, idx) => {
          const isEditingThis = editTagIdx === idx;
          const isActive =
            normalizeVi(searchQuery.trim()) === normalizeVi(tag) && searchQuery.trim().length > 0;

          if (isEditingThis) {
            return (
              <input
                key={`edit-${idx}`}
                ref={editTagInputRef}
                type="text"
                className="quick-tag-input"
                autoFocus
                spellCheck={false}
                value={editTagDraft}
                onChange={(e) => setEditTagDraft(e.target.value)}
                onBlur={commitEditTag}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitEditTag();
                  } else if (e.key === 'Escape') {
                    setEditTagIdx(null);
                    setEditTagDraft('');
                  }
                }}
              />
            );
          }

          return (
            <span
              key={`${tag}-${idx}`}
              className={`quick-tag-chip ${isActive ? 'is-active' : ''} ${editingTags ? 'is-edit-mode' : ''}`}
            >
              <button
                type="button"
                className="quick-tag-btn"
                onClick={() => {
                  if (editingTags) {
                    setEditTagIdx(idx);
                    setEditTagDraft(tag);
                    setTimeout(() => editTagInputRef.current?.select(), 0);
                  } else {
                    setSearchQuery(isActive ? '' : tag);
                  }
                }}
                onDoubleClick={() => {
                  setEditTagIdx(idx);
                  setEditTagDraft(tag);
                  setTimeout(() => editTagInputRef.current?.select(), 0);
                }}
                title={editingTags ? 'Bấm để sửa từ khoá' : `Lọc nhanh "${tag}" (double-click để sửa)`}
              >
                {tag}
              </button>
              {editingTags && (
                <button
                  type="button"
                  className="quick-tag-del"
                  onClick={() => removeTag(idx)}
                  title={`Xoá "${tag}"`}
                >
                  <X size={10} />
                </button>
              )}
            </span>
          );
        })}

        {addingTag ? (
          <input
            ref={newTagInputRef}
            type="text"
            className="quick-tag-input"
            autoFocus
            spellCheck={false}
            placeholder="Từ mới..."
            value={newTagDraft}
            onChange={(e) => setNewTagDraft(e.target.value)}
            onBlur={commitAddTag}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitAddTag();
              } else if (e.key === 'Escape') {
                setNewTagDraft('');
                setAddingTag(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="quick-tag-action"
            onClick={() => {
              setAddingTag(true);
              setTimeout(() => newTagInputRef.current?.focus(), 0);
            }}
            title="Thêm từ khoá lọc nhanh mới"
          >
            <Plus size={11} />
          </button>
        )}

        <button
          type="button"
          className={`quick-tag-action ${editingTags ? 'is-active' : ''}`}
          onClick={() => setEditingTags((v) => !v)}
          title={editingTags ? 'Xong chỉnh sửa từ khoá' : 'Sửa / xoá các từ khoá lọc nhanh'}
        >
          <Pencil size={10} />
        </button>
      </div>

      <div className="list-items-scroll">
        {visibleItems.length === 0 ? (
          <div className="list-items-empty">
            {items.length === 0
              ? 'Gõ hoặc dán mỗi dòng 1 đoạn chữ ở ô trên, bên dưới sẽ tự tạo nút kéo thả tương ứng.'
              : searchQuery.trim()
                ? `Không tìm thấy dòng nào khớp "${searchQuery.trim()}".`
                : 'Tất cả dòng chữ đã được dùng.'}
          </div>
        ) : (
          visibleItems.map((item) => {
            const usedAtIndex = usedTextMap.get(normalizeLine(item.text));
            const isUsed = usedAtIndex !== undefined;
            const isDragging = draggingKey === item.key || reorderFromIndex === item.index;
            const isDropBefore =
              reorderTarget?.index === item.index && reorderTarget.pos === 'before';
            const isDropAfter =
              reorderTarget?.index === item.index && reorderTarget.pos === 'after';
            return (
              <div
                key={item.key}
                className={`list-text-row ${isUsed ? 'is-used' : ''} ${isDragging ? 'is-dragging' : ''} ${isDropBefore ? 'is-drop-before' : ''} ${isDropAfter ? 'is-drop-after' : ''}`}
                onDragOver={(e) => {
                  if (!Array.from(e.dataTransfer.types).includes(DRAG_REORDER_MIME)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos: 'before' | 'after' =
                    e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                  if (reorderTarget?.index !== item.index || reorderTarget.pos !== pos) {
                    setReorderTarget({ index: item.index, pos });
                  }
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                  if (reorderTarget?.index === item.index) setReorderTarget(null);
                }}
                onDrop={(e) => {
                  const rawFrom = e.dataTransfer.getData(DRAG_REORDER_MIME);
                  if (!rawFrom) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const fromOneBased = Number(rawFrom);
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos: 'before' | 'after' =
                    e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
                  setReorderFromIndex(null);
                  setReorderTarget(null);
                  if (Number.isFinite(fromOneBased) && fromOneBased !== item.index) {
                    handleReorderLines(fromOneBased, item.index, pos);
                  }
                }}
              >
                <button
                  type="button"
                  draggable
                  className={`list-row-index is-reorderable ${isUsed ? 'is-clickable' : ''}`}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData(DRAG_REORDER_MIME, String(item.index));
                    setReorderFromIndex(item.index);
                  }}
                  onDragEnd={() => {
                    setReorderFromIndex(null);
                    setReorderTarget(null);
                  }}
                  onClick={() => {
                    if (usedAtIndex !== undefined) onJumpToImageIndex(usedAtIndex);
                  }}
                  title={
                    usedAtIndex !== undefined
                      ? `Bấm nhảy tới ảnh #${usedAtIndex + 1} • Kéo lên/xuống để đổi thứ tự`
                      : `STT ${item.index} • Kéo lên/xuống để đổi thứ tự`
                  }
                >
                  <span>{String(item.index).padStart(2, '0')}</span>
                  {isUsed && <Check size={10} strokeWidth={3.2} className="list-row-check" />}
                </button>

                {editingRowKey === item.key ? (
                  <input
                    type="text"
                    className="list-row-edit-input"
                    autoFocus
                    spellCheck={false}
                    value={editingRowDraft}
                    onChange={(e) => setEditingRowDraft(e.target.value)}
                    onBlur={() => handleUpdateLine(item.text, item.index, editingRowDraft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleUpdateLine(item.text, item.index, editingRowDraft);
                      } else if (e.key === 'Escape') {
                        setEditingRowKey(null);
                        setEditingRowDraft('');
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="list-drag-btn"
                    draggable
                    onDragStart={(e) => handleDragStart(e, item)}
                    onDragEnd={handleDragEnd}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onAddTextToCanvas(item.text);
                    }}
                    onDoubleClick={() => {
                      setEditingRowKey(item.key);
                      setEditingRowDraft(item.text);
                    }}
                    title={`${item.text}\n(Kéo thả vào ảnh • Chuột phải thêm nhanh • Double-click sửa chữ)`}
                  >
                    <GripVertical size={13} className="list-drag-grip" />
                    <span className="list-drag-label">{item.text}</span>
                  </button>
                )}

                <button
                  type="button"
                  className="list-row-add-btn"
                  onClick={() => onAddTextToCanvas(item.text)}
                  title="Thêm nhanh vào ảnh đúng vị trí của ảnh trước (hoặc chuột phải vào tên)"
                >
                  <Plus size={14} strokeWidth={2.5} />
                </button>
                <button
                  type="button"
                  className="tiny-btn danger"
                  style={{ width: 20, height: 22, flexShrink: 0 }}
                  onClick={() => handleRemoveLine(item.text, item.index)}
                  title="Xoá dòng này"
                >
                  <X size={11} />
                </button>
              </div>
            );
          })
        )}

        {addingRow ? (
          <div className="list-text-row" style={{ borderColor: 'var(--accent)' }}>
            <span className="list-row-index">{String(items.length + 1).padStart(2, '0')}</span>
            <input
              type="text"
              className="list-row-edit-input"
              autoFocus
              spellCheck={false}
              placeholder="Nhập nội dung dòng mới..."
              value={newRowDraft}
              onChange={(e) => setNewRowDraft(e.target.value)}
              onBlur={commitNewRow}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitNewRow();
                } else if (e.key === 'Escape') {
                  setNewRowDraft('');
                  setAddingRow(false);
                }
              }}
            />
          </div>
        ) : (
          <button
            type="button"
            className="list-add-row-btn"
            onClick={() => setAddingRow(true)}
            title="Thêm dòng mới vào cuối danh sách"
          >
            <Plus size={12} />
            Thêm dòng mới
          </button>
        )}
      </div>
    </aside>
  );
};
