import React, { useEffect, useState } from 'react';
import type { PingDefinition } from '@pingsync/shared';
import { PingIcon } from './PingIcon';

interface PingWheelProps {
  screenX: number;
  screenY: number;
  pings: PingDefinition[];
  onSelect: (ping: PingDefinition) => void;
  onCancel: () => void;
}

export const PingWheel: React.FC<PingWheelProps> = ({
  screenX,
  screenY,
  pings,
  onSelect,
  onCancel,
}) => {
  const wheelPings = pings.slice(0, 8);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const radius = 92;

  // Keep wheel within viewport bounds
  const clampedX = Math.max(140, Math.min(window.innerWidth - 140, screenX));
  const clampedY = Math.max(140, Math.min(window.innerHeight - 140, screenY));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
      const num = Number(e.key);
      if (num >= 1 && num <= wheelPings.length) {
        e.preventDefault();
        onSelect(wheelPings[num - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel, onSelect, wheelPings]);

  const activePing = hoveredIdx !== null ? wheelPings[hoveredIdx] : null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 75,
      }}
      onClick={onCancel}
      onContextMenu={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <div
        className="ping-wheel-root"
        style={{
          left: clampedX,
          top: clampedY,
          width: 260,
          height: 260,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Outer translucent ring */}
        <div
          style={{
            position: 'absolute',
            inset: 14,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(15,23,42,0.72) 26%, rgba(7,11,20,0.9) 100%)',
            border: `2px solid ${activePing ? activePing.color : 'rgba(245, 196, 81, 0.55)'}`,
            boxShadow: `0 0 36px rgba(0, 0, 0, 0.72), 0 0 18px ${
              activePing ? `${activePing.color}55` : 'rgba(56,189,248,0.22)'
            }`,
            transition: 'border-color 0.12s ease',
          }}
        />

        {/* Center label */}
        <div
          onClick={onCancel}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: 78,
            height: 78,
            borderRadius: '50%',
            background: 'rgba(7, 11, 20, 0.94)',
            border: `1.5px solid ${activePing ? activePing.color : 'rgba(148,163,184,0.35)'}`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            padding: 4,
            cursor: 'pointer',
          }}
        >
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: activePing ? activePing.color : '#e2e8f0',
              lineHeight: 1.2,
            }}
          >
            {activePing ? activePing.shortLabel : '选择信号'}
          </span>
          <span style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>
            {activePing ? '点击发送' : 'Esc 取消'}
          </span>
        </div>

        {/* Radial Ping Slots */}
        {wheelPings.map((ping, idx) => {
          const angle = (idx / wheelPings.length) * Math.PI * 2 - Math.PI / 2;
          const x = 130 + Math.cos(angle) * radius;
          const y = 130 + Math.sin(angle) * radius;
          const isHovered = hoveredIdx === idx;

          return (
            <button
              key={ping.id}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => onSelect(ping)}
              style={{
                position: 'absolute',
                left: x,
                top: y,
                transform: `translate(-50%, -50%) scale(${isHovered ? 1.18 : 1})`,
                width: 56,
                height: 56,
                borderRadius: '50%',
                border: `2px solid ${isHovered ? ping.color : 'rgba(148,163,184,0.32)'}`,
                background: isHovered
                  ? 'rgba(15, 23, 42, 0.96)'
                  : 'rgba(15, 23, 42, 0.82)',
                boxShadow: isHovered ? `0 0 18px ${ping.color}88` : '0 4px 12px rgba(0,0,0,0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                transition: 'transform 0.12s ease, border-color 0.12s ease, box-shadow 0.12s ease',
              }}
              title={`${ping.label} (${idx + 1})`}
            >
              <PingIcon
                builtinIcon={ping.builtinIcon}
                customIconDataUrl={ping.customIconDataUrl}
                color={ping.color}
                size={34}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
};
