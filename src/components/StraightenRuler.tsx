import React, { useRef, useState } from 'react';
import { clamp } from '../utils/defaults';

interface StraightenRulerProps {
  value: number; // -45..45
  onChange: (deg: number) => void;
  onCommit: (deg: number) => void;
}

const MIN_DEG = -45;
const MAX_DEG = 45;
const TICK_STEP = 1;
const PIXELS_PER_DEG = 5.2;

export const StraightenRuler: React.FC<StraightenRulerProps> = ({
  value,
  onChange,
  onCommit,
}) => {
  const [dragging, setDragging] = useState(false);
  const startRef = useRef({ x: 0, origValue: 0 });
  const latestRef = useRef(value);
  latestRef.current = value;

  const ticks: number[] = [];
  for (let d = MIN_DEG; d <= MAX_DEG; d += TICK_STEP) {
    ticks.push(d);
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    startRef.current = { x: e.clientX, origValue: value };
    setDragging(true);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startRef.current.x;
      // Moving ruler left increases angle, like turning a physical dial under a fixed needle
      let next = clamp(startRef.current.origValue - dx / PIXELS_PER_DEG, MIN_DEG, MAX_DEG);
      if (Math.abs(next) < 0.55) next = 0;
      else next = Math.round(next * 2) / 2;
      latestRef.current = next;
      onChange(next);
    };

    const onUp = () => {
      setDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onCommit(latestRef.current);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleDoubleClick = () => {
    onChange(0);
    onCommit(0);
  };

  const displayAngle = value === 0 ? '0°' : `${value > 0 ? '+' : ''}${value.toFixed(value % 1 === 0 ? 0 : 1)}°`;

  return (
    <div
      className={`straighten-ruler ${dragging ? 'is-dragging' : ''}`}
      onPointerDown={handlePointerDown}
      onDoubleClick={handleDoubleClick}
      title="Kéo trái/phải để xoay chỉnh thẳng (double-click để đặt lại 0°)"
    >
      <div className="straighten-readout">{displayAngle}</div>
      <div className="straighten-viewport">
        <div
          className="straighten-track"
          style={{
            transform: `translateX(${-value * PIXELS_PER_DEG}px)`,
          }}
        >
          {ticks.map((deg) => {
            const isMajor = deg % 10 === 0;
            const isMid = !isMajor && deg % 5 === 0;
            const isZero = deg === 0;
            return (
              <div
                key={deg}
                className={`straighten-tick ${isZero ? 'is-zero' : isMajor ? 'is-major' : isMid ? 'is-mid' : 'is-dot'}`}
                style={{ left: `calc(50% + ${deg * PIXELS_PER_DEG}px)` }}
              />
            );
          })}
        </div>
        {/* Fixed center white needle (matches Windows Photos style) */}
        <div className="straighten-needle" />
        <div className="straighten-fade-l" />
        <div className="straighten-fade-r" />
      </div>
    </div>
  );
};
