import React from 'react';
import type { BuiltinIconId } from '@pingsync/shared';

interface PingIconProps {
  builtinIcon?: BuiltinIconId;
  customIconDataUrl?: string;
  color: string;
  size?: number;
}

export const PingIcon: React.FC<PingIconProps> = ({
  builtinIcon,
  customIconDataUrl,
  color,
  size = 38,
}) => {
  if (customIconDataUrl) {
    return (
      <img
        src={customIconDataUrl}
        alt="ping"
        style={{
          width: size,
          height: size,
          objectFit: 'contain',
          borderRadius: 8,
          filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.65))',
        }}
      />
    );
  }

  switch (builtinIcon) {
    case 'missing':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="21" fill="rgba(15,23,42,0.82)" stroke={color} strokeWidth="3" />
          <path
            d="M17.5 18.5C17.5 14.8 20.4 12.2 24.3 12.2C28.1 12.2 30.8 14.5 30.8 17.8C30.8 20.4 29.2 22 26.8 23.4C24.9 24.5 24 25.6 24 27.8V28.8"
            stroke={color}
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <circle cx="24" cy="35.2" r="2.6" fill={color} />
        </svg>
      );

    case 'on_my_way':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="21" fill="rgba(15,23,42,0.82)" stroke={color} strokeWidth="3" />
          <path
            d="M12 24H33M25 15L34 24L25 33"
            stroke={color}
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'danger':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <polygon
            points="24,5 44,40 4,40"
            fill="rgba(15,23,42,0.86)"
            stroke={color}
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          <line x1="24" y1="16" x2="24" y2="28" stroke={color} strokeWidth="4.2" strokeLinecap="round" />
          <circle cx="24" cy="34.5" r="2.5" fill={color} />
        </svg>
      );

    case 'assist':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="21" fill="rgba(15,23,42,0.82)" stroke={color} strokeWidth="3" />
          <path d="M24 13V35M13 24H35" stroke={color} strokeWidth="4.4" strokeLinecap="round" />
        </svg>
      );

    case 'vision':
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="21" fill="rgba(15,23,42,0.82)" stroke={color} strokeWidth="3" />
          <path
            d="M9 24C13.2 17.5 18.2 14.5 24 14.5C29.8 14.5 34.8 17.5 39 24C34.8 30.5 29.8 33.5 24 33.5C18.2 33.5 13.2 30.5 9 24Z"
            stroke={color}
            strokeWidth="3.2"
          />
          <circle cx="24" cy="24" r="4.5" fill={color} />
        </svg>
      );

    case 'celebrate':
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="21" fill="rgba(15,23,42,0.82)" stroke={color} strokeWidth="3" />
          <path
            d="M24 11L27.6 18.6L36 19.8L29.9 25.7L31.4 34L24 30L16.6 34L18.1 25.7L12 19.8L20.4 18.6L24 11Z"
            fill={color}
          />
        </svg>
      );
  }
};
