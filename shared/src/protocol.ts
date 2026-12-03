import type { BuiltinIconId, BuiltinSoundPreset } from './defaultPings';

export const MAX_ASSET_BYTES = 2 * 1024 * 1024; // 2MB per custom icon/sound
export const MAX_ROOM_ASSETS_BYTES = 30 * 1024 * 1024; // 30MB per room cache
export const PING_RATE_LIMIT_MAX = 6;
export const PING_RATE_LIMIT_WINDOW_MS = 5000;

export type ConnectionMode = 'p2p' | 'ws';

export interface MemberInfo {
  id: string;
  nickname: string;
  color: string;
  isHost: boolean;
  joinedAt: number;
}

export interface RoomStatePayload {
  roomId: string;
  hasPassword: boolean;
  hostId: string;
  selfId: string;
  members: MemberInfo[];
  availableAssets: string[];
}

export interface PingEventPayload {
  eventId: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  /** Normalized screen coordinates in [0, 1] */
  x: number;
  y: number;
  pingId: string;
  label: string;
  color: string;
  builtinIcon?: BuiltinIconId;
  builtinSound?: BuiltinSoundPreset;
  customIconHash?: string;
  customSoundHash?: string;
  timestamp: number;
}

export interface ChatMessagePayload {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface AssetPayload {
  hash: string;
  kind: 'icon' | 'sound';
  mimeType: string;
  /** Complete data URL or raw base64 string */
  dataUrl: string;
}

// Client -> Server / Host messages
export type ClientMessage =
  | {
      type: 'room:create';
      roomId?: string;
      password?: string;
      nickname: string;
      color: string;
    }
  | {
      type: 'room:join';
      roomId: string;
      password?: string;
      nickname: string;
      color: string;
    }
  | {
      type: 'room:leave';
    }
  | {
      type: 'ping:send';
      x: number;
      y: number;
      pingId: string;
      label: string;
      color: string;
      builtinIcon?: BuiltinIconId;
      builtinSound?: BuiltinSoundPreset;
      customIconHash?: string;
      customSoundHash?: string;
    }
  | {
      type: 'chat:send';
      text: string;
    }
  | {
      type: 'asset:upload';
      asset: AssetPayload;
    }
  | {
      type: 'asset:request';
      hash: string;
    }
  | {
      type: 'heartbeat';
    };

// Server / Host -> Client messages
export type ServerMessage =
  | {
      type: 'room:state';
      state: RoomStatePayload;
    }
  | {
      type: 'ping:broadcast';
      ping: PingEventPayload;
    }
  | {
      type: 'chat:broadcast';
      message: ChatMessagePayload;
    }
  | {
      type: 'asset:available';
      hash: string;
      kind: 'icon' | 'sound';
    }
  | {
      type: 'asset:data';
      asset: AssetPayload;
    }
  | {
      type: 'ping:rate_limited';
      retryAfterMs: number;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    }
  | {
      type: 'heartbeat:ack';
    };

export interface InviteInfo {
  mode: ConnectionMode;
  roomId: string;
  serverUrl?: string;
  password?: string;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url: string): string {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  if (typeof atob === 'function') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(b64, 'base64').toString('utf8');
}

export function encodeInviteCode(info: InviteInfo): string {
  const clean: InviteInfo = {
    mode: info.mode,
    roomId: info.roomId.trim().toUpperCase(),
    ...(info.serverUrl ? { serverUrl: info.serverUrl.trim() } : {}),
    ...(info.password ? { password: info.password } : {}),
  };
  return `PINGSYNC:${toBase64Url(JSON.stringify(clean))}`;
}

export function decodeInviteCode(raw: string): InviteInfo | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Support pasting full HTTP/HTTPS invite URL directly
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const url = new URL(trimmed);
      const room = url.searchParams.get('room');
      if (!room) return null;
      const modeParam = url.searchParams.get('mode');
      const mode: ConnectionMode = modeParam === 'ws' ? 'ws' : 'p2p';
      const serverUrl = url.searchParams.get('server') || undefined;
      const password = url.searchParams.get('pwd') || undefined;
      return {
        mode,
        roomId: room.trim().toUpperCase(),
        serverUrl,
        password,
      };
    } catch {
      return null;
    }
  }

  // Support PINGSYNC:<base64url>
  if (trimmed.startsWith('PINGSYNC:')) {
    try {
      const json = fromBase64Url(trimmed.slice('PINGSYNC:'.length));
      const parsed = JSON.parse(json) as Partial<InviteInfo>;
      if (!parsed.roomId || (parsed.mode !== 'p2p' && parsed.mode !== 'ws')) {
        return null;
      }
      return {
        mode: parsed.mode,
        roomId: String(parsed.roomId).trim().toUpperCase(),
        serverUrl: parsed.serverUrl ? String(parsed.serverUrl) : undefined,
        password: parsed.password ? String(parsed.password) : undefined,
      };
    } catch {
      return null;
    }
  }

  return null;
}

export function buildWebInviteUrl(baseUrl: string, info: InviteInfo): string {
  const url = new URL(baseUrl);
  url.searchParams.set('mode', info.mode);
  url.searchParams.set('room', info.roomId.trim().toUpperCase());
  if (info.mode === 'ws' && info.serverUrl) {
    url.searchParams.set('server', info.serverUrl.trim());
  } else {
    url.searchParams.delete('server');
  }
  if (info.password) {
    url.searchParams.set('pwd', info.password);
  } else {
    url.searchParams.delete('pwd');
  }
  return url.toString();
}

export function generateRoomCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

export function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}
