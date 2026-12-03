import React from 'react';
import type { PingEventPayload } from '@pingsync/shared';
import { PingIcon } from './PingIcon';

export interface ActivePingItem {
  ping: PingEventPayload;
  iconDataUrl?: string;
}

interface PingMarkerProps {
  item: ActivePingItem;
  scale: number;
  durationMs: number;
}

export const PingMarker: React.FC<PingMarkerProps> = ({ item, scale, durationMs }) => {
  const { ping, iconDataUrl } = item;

  return (
    <div
      className="ping-marker-root"
      style={
        {
          left: `${ping.x * 100}%`,
          top: `${ping.y * 100}%`,
          '--ping-color': ping.color,
          '--ping-duration': `${durationMs}ms`,
        } as React.CSSProperties
      }
    >
      <div style={{ transform: `scale(${scale})`, position: 'relative' }}>
        <div className="ping-ripple-ring" />
        <div className="ping-ripple-ring ring-2" />

        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <div
            style={{
              filter: `drop-shadow(0 0 12px ${ping.color})`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <PingIcon
              builtinIcon={ping.builtinIcon}
              customIconDataUrl={iconDataUrl}
              color={ping.color}
              size={52}
            />
          </div>

          <div
            style={{
              background: 'rgba(7, 11, 20, 0.88)',
              border: `1px solid ${ping.color}`,
              borderRadius: 999,
              padding: '2px 10px',
              whiteSpace: 'nowrap',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              boxShadow: '0 4px 16px rgba(0, 0, 0, 0.55)',
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: ping.senderColor,
                display: 'inline-block',
              }}
            />
            <span style={{ fontSize: 12, fontWeight: 700, color: '#f8fafc' }}>
              {ping.senderName}
            </span>
            <span style={{ fontSize: 11, color: ping.color, fontWeight: 600 }}>
              {ping.label}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
