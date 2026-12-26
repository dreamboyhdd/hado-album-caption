import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { RECOMMENDED_VI_FONTS } from '../utils/defaults';

interface FontPickerProps {
  fonts: string[];
  value: string;
  onChange: (fontFamily: string) => void;
}

export const FontPicker: React.FC<FontPickerProps> = ({ fonts, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => searchRef.current?.focus(), 0);
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onEsc, true);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onEsc, true);
    };
  }, [open]);

  const { recommended, others, flatOrdered } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const recSet = new Set(RECOMMENDED_VI_FONTS.map((f) => f.toLowerCase()));
    const filtered = q ? fonts.filter((f) => f.toLowerCase().includes(q)) : fonts;
    const rec = filtered.filter((f) => recSet.has(f.toLowerCase()));
    const rest = filtered.filter((f) => !recSet.has(f.toLowerCase()));
    return { recommended: rec, others: rest, flatOrdered: [...rec, ...rest] };
  }, [fonts, query]);

  const cycleFont = (delta: 1 | -1) => {
    if (flatOrdered.length === 0) return;
    const curIdx = flatOrdered.findIndex((f) => f.toLowerCase() === value.toLowerCase());
    const nextIdx =
      curIdx < 0
        ? delta > 0
          ? 0
          : flatOrdered.length - 1
        : (curIdx + delta + flatOrdered.length) % flatOrdered.length;
    onChange(flatOrdered[nextIdx]);
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      cycleFont(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      cycleFont(-1);
    }
  };

  const selectFont = (name: string) => {
    onChange(name);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="font-picker" ref={rootRef}>
      <button
        type="button"
        className="font-trigger"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={handleTriggerKeyDown}
        title="Bấm để chọn hoặc nhấn mũi tên ↑/↓ để đổi phông lần lượt"
      >
        <span
          style={{
            fontFamily: `"${value}", "Segoe UI", sans-serif`,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {value}
        </span>
        <ChevronDown size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
      </button>

      {open && (
        <div className="font-dropdown">
          <div className="font-search-wrap">
            <div style={{ position: 'relative' }}>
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
                ref={searchRef}
                type="text"
                className="input-text"
                style={{ paddingLeft: 26 }}
                placeholder="Tìm phông chữ..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>

          <div className="font-list">
            {recommended.length > 0 && (
              <>
                <div className="font-group-label">Phổ biến (Hỗ trợ tiếng Việt)</div>
                {recommended.map((f) => (
                  <button
                    key={`rec-${f}`}
                    type="button"
                    className={`font-option ${f.toLowerCase() === value.toLowerCase() ? 'is-active' : ''}`}
                    onClick={() => selectFont(f)}
                  >
                    <span style={{ fontFamily: `"${f}", "Segoe UI", sans-serif` }}>{f}</span>
                    <span className="font-sample" style={{ fontFamily: `"${f}", "Segoe UI", sans-serif` }}>
                      Á ể đ
                    </span>
                  </button>
                ))}
              </>
            )}

            {others.length > 0 && (
              <>
                <div className="font-group-label">Tất cả phông máy ({others.length})</div>
                {others.map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`font-option ${f.toLowerCase() === value.toLowerCase() ? 'is-active' : ''}`}
                    onClick={() => selectFont(f)}
                  >
                    <span
                      style={{
                        fontFamily: `"${f}", "Segoe UI", sans-serif`,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {f}
                    </span>
                    <span className="font-sample" style={{ fontFamily: `"${f}", "Segoe UI", sans-serif` }}>
                      Aa
                    </span>
                  </button>
                ))}
              </>
            )}

            {recommended.length === 0 && others.length === 0 && (
              <div style={{ padding: 14, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                Không tìm thấy phông chữ phù hợp
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
