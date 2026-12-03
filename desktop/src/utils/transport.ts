import Peer, { DataConnection } from 'peerjs';
import {
  AssetPayload,
  ChatMessagePayload,
  ClientMessage,
  ConnectionMode,
  MAX_ASSET_BYTES,
  MemberInfo,
  PING_RATE_LIMIT_MAX,
  PING_RATE_LIMIT_WINDOW_MS,
  PingEventPayload,
  RoomStatePayload,
  ServerMessage,
  clamp01,
  generateRoomCode,
} from '@pingsync/shared';

export type TransportStatus = 'disconnected' | 'connecting' | 'connected';

export interface TransportCallbacks {
  onStatusChange: (status: TransportStatus) => void;
  onRoomState: (state: RoomStatePayload | null) => void;
  onPing: (ping: PingEventPayload) => void;
  onChat: (message: ChatMessagePayload) => void;
  onAssetData: (asset: AssetPayload) => void;
  onAssetAvailable: (hash: string, kind: 'icon' | 'sound') => void;
  onRateLimited: (retryAfterMs: number) => void;
  onError: (message: string) => void;
}

export interface ConnectRoomParams {
  mode: ConnectionMode;
  action: 'create' | 'join';
  roomId?: string;
  password?: string;
  serverUrl?: string;
  nickname: string;
  color: string;
}

const PEER_PREFIX = 'pingsync-room-v1-';

const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      // Domestic & low-latency STUN servers (reachable in China)
      { urls: 'stun:stun.miwifi.com:3478' },
      { urls: 'stun:stun.qq.com:3478' },
      { urls: 'stun:stun.chat.bilibili.com:3478' },
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'stun:stun.l.google.com:19302' },
      // Public OpenRelay TURN fallback for Symmetric NAT / strict corporate firewalls
      {
        urls: [
          'turn:openrelay.metered.ca:80',
          'turn:openrelay.metered.ca:443',
          'turn:openrelay.metered.ca:443?transport=tcp',
        ],
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
    ],
  },
};

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Unified room client supporting both:
 * - Zero-backend P2P (WebRTC / PeerJS) — works out-of-the-box on GitHub Pages
 * - WebSocket Relay Server — works with cloud server or Electron local-host server
 */
export class RoomClient {
  private callbacks: TransportCallbacks;
  private mode: ConnectionMode | null = null;
  private status: TransportStatus = 'disconnected';
  private ws: WebSocket | null = null;
  private wsHeartbeatTimer: ReturnType<typeof setInterval> | null = null;

  // P2P state
  private peer: Peer | null = null;
  private p2pIsHost = false;
  private p2pGuestConn: DataConnection | null = null;
  private p2pRoomId = '';
  private p2pPassword = '';
  private p2pHostId = '';
  private p2pHostMember: MemberInfo | null = null;
  private p2pHostPingTimestamps: number[] = [];
  private p2pClients = new Map<
    string,
    { conn: DataConnection; member: MemberInfo; pingTimestamps: number[] }
  >();
  private p2pAssets = new Map<string, AssetPayload>();

  constructor(callbacks: TransportCallbacks) {
    this.callbacks = callbacks;
  }

  public getStatus(): TransportStatus {
    return this.status;
  }

  public getMode(): ConnectionMode | null {
    return this.mode;
  }

  private setStatus(status: TransportStatus): void {
    this.status = status;
    this.callbacks.onStatusChange(status);
  }

  public async connect(params: ConnectRoomParams): Promise<void> {
    this.disconnect();
    this.mode = params.mode;
    this.setStatus('connecting');

    if (params.mode === 'ws') {
      await this.connectWs(params);
    } else {
      await this.connectP2P(params);
    }
  }

  public disconnect(): void {
    if (this.wsHeartbeatTimer) {
      clearInterval(this.wsHeartbeatTimer);
      this.wsHeartbeatTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.send(JSON.stringify({ type: 'room:leave' } satisfies ClientMessage));
      } catch {
        // ignore
      }
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      this.ws.close();
      this.ws = null;
    }

    if (this.p2pGuestConn) {
      try {
        this.p2pGuestConn.send({ type: 'room:leave' } satisfies ClientMessage);
        this.p2pGuestConn.close();
      } catch {
        // ignore
      }
      this.p2pGuestConn = null;
    }
    for (const entry of this.p2pClients.values()) {
      try {
        entry.conn.close();
      } catch {
        // ignore
      }
    }
    this.p2pClients.clear();
    this.p2pAssets.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.p2pIsHost = false;
    this.p2pHostMember = null;
    this.p2pRoomId = '';
    this.p2pPassword = '';
    this.setStatus('disconnected');
    this.callbacks.onRoomState(null);
  }

  public send(msg: ClientMessage): void {
    if (this.mode === 'ws') {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(msg));
      }
      return;
    }

    if (this.mode === 'p2p') {
      if (this.p2pIsHost) {
        this.handleP2PHostMessage(this.p2pHostId, msg);
      } else if (this.p2pGuestConn && this.p2pGuestConn.open) {
        this.p2pGuestConn.send(msg);
      }
    }
  }

  // ==================== WebSocket Mode ====================

  private connectWs(params: ConnectRoomParams): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = (params.serverUrl || '').trim();
      if (!url) {
        this.setStatus('disconnected');
        const err = '请输入有效的 WebSocket 服务器地址（如 ws:// 或 wss://）';
        this.callbacks.onError(err);
        reject(new Error(err));
        return;
      }

      let settled = false;
      const ws = new WebSocket(url);
      this.ws = ws;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          this.setStatus('disconnected');
          const msg = `连接服务器超时：${url}`;
          this.callbacks.onError(msg);
          reject(new Error(msg));
        }
      }, 10000);

      ws.onopen = () => {
        clearTimeout(timer);
        settled = true;
        this.setStatus('connected');

        if (params.action === 'create') {
          this.send({
            type: 'room:create',
            roomId: params.roomId,
            password: params.password,
            nickname: params.nickname,
            color: params.color,
          });
        } else {
          this.send({
            type: 'room:join',
            roomId: params.roomId || '',
            password: params.password,
            nickname: params.nickname,
            color: params.color,
          });
        }

        this.wsHeartbeatTimer = setInterval(() => {
          this.send({ type: 'heartbeat' });
        }, 25000);

        resolve();
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          this.dispatchServerMessage(msg);
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          this.setStatus('disconnected');
          const msg = `无法连接到服务器 ${url}，请检查地址或确认服务端已启动`;
          this.callbacks.onError(msg);
          reject(new Error(msg));
        }
      };

      ws.onclose = () => {
        if (this.wsHeartbeatTimer) {
          clearInterval(this.wsHeartbeatTimer);
          this.wsHeartbeatTimer = null;
        }
        if (this.ws === ws) {
          this.ws = null;
          this.setStatus('disconnected');
          this.callbacks.onRoomState(null);
        }
      };
    });
  }

  // ==================== Zero-Backend P2P Mode ====================

  private connectP2P(params: ConnectRoomParams): Promise<void> {
    return new Promise((resolve, reject) => {
      const requestedRoom = (params.roomId || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');

      if (params.action === 'create') {
        const roomId = requestedRoom.length >= 2 ? requestedRoom.slice(0, 16) : generateRoomCode(6);
        const peerId = `${PEER_PREFIX}${roomId}`;
        const peer = new Peer(peerId, PEER_CONFIG);
        this.peer = peer;
        let settled = false;

        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            this.disconnect();
            const msg = 'P2P 信令连接超时，请检查网络或切换 WebSocket 服务器模式';
            this.callbacks.onError(msg);
            reject(new Error(msg));
          }
        }, 12000);

        peer.on('open', (id) => {
          clearTimeout(timer);
          settled = true;
          this.p2pIsHost = true;
          this.p2pRoomId = roomId;
          this.p2pPassword = (params.password || '').trim();
          this.p2pHostId = id;
          this.p2pHostMember = {
            id,
            nickname: (params.nickname || '房主').trim().slice(0, 20) || '房主',
            color: params.color || '#38BDF8',
            isHost: true,
            joinedAt: Date.now(),
          };
          this.setStatus('connected');
          this.broadcastP2PRoomState();
          this.broadcastP2PSystemChat(`${this.p2pHostMember.nickname} 创建了 P2P 房间 ${roomId}`);
          resolve();
        });

        peer.on('connection', (conn) => {
          const clientId = conn.peer || makeId();
          conn.on('data', (raw) => {
            const msg = raw as ClientMessage;
            if (msg && typeof msg === 'object' && 'type' in msg) {
              this.handleP2PGuestIncoming(clientId, conn, msg);
            }
          });
          conn.on('close', () => {
            const existing = this.p2pClients.get(clientId);
            if (existing) {
              this.p2pClients.delete(clientId);
              this.broadcastP2PSystemChat(`${existing.member.nickname} 离开了房间`);
              this.broadcastP2PRoomState();
            }
          });
        });

        peer.on('error', (err) => {
          clearTimeout(timer);
          const friendly =
            err.type === 'unavailable-id'
              ? `P2P 房间 ${roomId} 已被占用，请换一个房间号或选择“加入房间”`
              : `P2P 连接异常 (${err.type || 'unknown'})：${err.message || '请稍后重试'}`;
          this.callbacks.onError(friendly);
          if (!settled) {
            settled = true;
            this.disconnect();
            reject(new Error(friendly));
          }
        });
      } else {
        // Guest joining an existing P2P room
        const roomId = requestedRoom;
        if (!roomId) {
          this.setStatus('disconnected');
          const msg = '请输入房间号';
          this.callbacks.onError(msg);
          reject(new Error(msg));
          return;
        }

        const peer = new Peer(PEER_CONFIG);
        this.peer = peer;
        let settled = false;
        let signalingReady = false;

        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            this.disconnect();
            const msg = signalingReady
              ? `连接 P2P 房间 ${roomId} 超时（WebRTC NAT 穿透受阻），建议双方刷新重试或切换 WebSocket 服务器模式`
              : 'P2P 信令服务器连接超时，请检查网络或切换 WebSocket 服务器模式';
            this.callbacks.onError(msg);
            reject(new Error(msg));
          }
        }, 20000);

        peer.on('open', () => {
          signalingReady = true;
          const conn = peer.connect(`${PEER_PREFIX}${roomId}`, {
            reliable: true,
            serialization: 'json',
          });
          this.p2pGuestConn = conn;

          conn.on('open', () => {
            clearTimeout(timer);
            settled = true;
            this.p2pIsHost = false;
            this.p2pRoomId = roomId;
            this.setStatus('connected');
            conn.send({
              type: 'room:join',
              roomId,
              password: params.password,
              nickname: params.nickname,
              color: params.color,
            } satisfies ClientMessage);
            resolve();
          });

          conn.on('data', (raw) => {
            const msg = raw as ServerMessage;
            if (msg && typeof msg === 'object' && 'type' in msg) {
              this.dispatchServerMessage(msg);
            }
          });

          conn.on('close', () => {
            if (this.p2pGuestConn === conn) {
              this.callbacks.onError('与房主的 P2P 连接已断开');
              this.disconnect();
            }
          });

          conn.on('error', (err) => {
            if (!settled) {
              clearTimeout(timer);
              settled = true;
              const msg = `无法连接到 P2P 房间 ${roomId}：${err.message || '请确认房间号正确'}`;
              this.callbacks.onError(msg);
              this.disconnect();
              reject(new Error(msg));
            }
          });
        });

        peer.on('error', (err) => {
          clearTimeout(timer);
          const friendly =
            err.type === 'peer-unavailable'
              ? `未找到 P2P 房间 ${roomId}，请确认房主仍在房间内`
              : `P2P 连接异常 (${err.type || 'unknown'})：${err.message || '请稍后重试'}`;
          this.callbacks.onError(friendly);
          if (!settled) {
            settled = true;
            this.disconnect();
            reject(new Error(friendly));
          }
        });
      }
    });
  }

  private handleP2PGuestIncoming(clientId: string, conn: DataConnection, msg: ClientMessage): void {
    if (msg.type === 'room:join') {
      if (this.p2pPassword && this.p2pPassword !== (msg.password || '').trim()) {
        conn.send({
          type: 'error',
          code: 'INVALID_PASSWORD',
          message: '房间密码不正确',
        } satisfies ServerMessage);
        setTimeout(() => conn.close(), 150);
        return;
      }
      const member: MemberInfo = {
        id: clientId,
        nickname: (msg.nickname || '玩家').trim().slice(0, 20) || '玩家',
        color: msg.color || '#F5C451',
        isHost: false,
        joinedAt: Date.now(),
      };
      this.p2pClients.set(clientId, { conn, member, pingTimestamps: [] });
      this.broadcastP2PRoomState();
      this.broadcastP2PSystemChat(`${member.nickname} 加入了房间`);
      return;
    }

    if (msg.type === 'room:leave') {
      const existing = this.p2pClients.get(clientId);
      if (existing) {
        this.p2pClients.delete(clientId);
        this.broadcastP2PSystemChat(`${existing.member.nickname} 离开了房间`);
        this.broadcastP2PRoomState();
      }
      conn.close();
      return;
    }

    if (!this.p2pClients.has(clientId)) return;
    this.handleP2PHostMessage(clientId, msg);
  }

  private handleP2PHostMessage(senderId: string, msg: ClientMessage): void {
    const isHostSender = senderId === this.p2pHostId;
    const senderMember = isHostSender
      ? this.p2pHostMember
      : this.p2pClients.get(senderId)?.member ?? null;
    if (!senderMember) return;

    const sendToSender = (payload: ServerMessage) => {
      if (isHostSender) {
        this.dispatchServerMessage(payload);
      } else {
        const entry = this.p2pClients.get(senderId);
        if (entry?.conn.open) entry.conn.send(payload);
      }
    };

    switch (msg.type) {
      case 'ping:send': {
        const now = Date.now();
        const timestamps = isHostSender
          ? this.p2pHostPingTimestamps
          : this.p2pClients.get(senderId)!.pingTimestamps;
        const recent = timestamps.filter((ts) => now - ts < PING_RATE_LIMIT_WINDOW_MS);
        if (recent.length >= PING_RATE_LIMIT_MAX) {
          const retryAfterMs = Math.max(200, PING_RATE_LIMIT_WINDOW_MS - (now - recent[0]));
          sendToSender({ type: 'ping:rate_limited', retryAfterMs });
          return;
        }
        recent.push(now);
        if (isHostSender) {
          this.p2pHostPingTimestamps = recent;
        } else {
          this.p2pClients.get(senderId)!.pingTimestamps = recent;
        }

        const ping: PingEventPayload = {
          eventId: makeId(),
          roomId: this.p2pRoomId,
          senderId: senderMember.id,
          senderName: senderMember.nickname,
          senderColor: senderMember.color,
          x: clamp01(msg.x),
          y: clamp01(msg.y),
          pingId: msg.pingId,
          label: (msg.label || '信号').slice(0, 24),
          color: msg.color || '#F5C451',
          builtinIcon: msg.builtinIcon,
          builtinSound: msg.builtinSound,
          customIconHash: msg.customIconHash,
          customSoundHash: msg.customSoundHash,
          timestamp: now,
        };
        this.broadcastP2P({ type: 'ping:broadcast', ping });
        return;
      }

      case 'chat:send': {
        const text = (msg.text || '').trim().slice(0, 500);
        if (!text) return;
        const message: ChatMessagePayload = {
          id: makeId(),
          roomId: this.p2pRoomId,
          senderId: senderMember.id,
          senderName: senderMember.nickname,
          senderColor: senderMember.color,
          text,
          timestamp: Date.now(),
        };
        this.broadcastP2P({ type: 'chat:broadcast', message });
        return;
      }

      case 'asset:upload': {
        const asset = msg.asset;
        if (!asset || !asset.hash || !asset.dataUrl) return;
        if (asset.dataUrl.length > Math.ceil(MAX_ASSET_BYTES * 1.45)) {
          sendToSender({
            type: 'error',
            code: 'ASSET_TOO_LARGE',
            message: '自定义素材超过 2MB 限制，无法同步',
          });
          return;
        }
        if (this.p2pAssets.has(asset.hash)) return;
        this.p2pAssets.set(asset.hash, asset);
        this.broadcastP2P(
          { type: 'asset:available', hash: asset.hash, kind: asset.kind },
          senderId,
        );
        return;
      }

      case 'asset:request': {
        const asset = this.p2pAssets.get(msg.hash);
        if (asset) {
          sendToSender({ type: 'asset:data', asset });
        }
        return;
      }
    }
  }

  private broadcastP2P(msg: ServerMessage, excludeId?: string): void {
    if (excludeId !== this.p2pHostId) {
      this.dispatchServerMessage(msg);
    }
    for (const [id, entry] of this.p2pClients.entries()) {
      if (excludeId && id === excludeId) continue;
      if (entry.conn.open) {
        entry.conn.send(msg);
      }
    }
  }

  private broadcastP2PRoomState(): void {
    if (!this.p2pHostMember) return;
    const members: MemberInfo[] = [
      this.p2pHostMember,
      ...Array.from(this.p2pClients.values()).map((c) => c.member),
    ];
    const availableAssets = Array.from(this.p2pAssets.keys());

    this.dispatchServerMessage({
      type: 'room:state',
      state: {
        roomId: this.p2pRoomId,
        hasPassword: this.p2pPassword.length > 0,
        hostId: this.p2pHostId,
        selfId: this.p2pHostId,
        members,
        availableAssets,
      },
    });

    for (const [id, entry] of this.p2pClients.entries()) {
      if (entry.conn.open) {
        entry.conn.send({
          type: 'room:state',
          state: {
            roomId: this.p2pRoomId,
            hasPassword: this.p2pPassword.length > 0,
            hostId: this.p2pHostId,
            selfId: id,
            members,
            availableAssets,
          },
        } satisfies ServerMessage);
      }
    }
  }

  private broadcastP2PSystemChat(text: string): void {
    const message: ChatMessagePayload = {
      id: makeId(),
      roomId: this.p2pRoomId,
      senderId: 'system',
      senderName: '系统',
      senderColor: '#94A3B8',
      text,
      timestamp: Date.now(),
      isSystem: true,
    };
    this.broadcastP2P({ type: 'chat:broadcast', message });
  }

  private dispatchServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'room:state':
        this.callbacks.onRoomState(msg.state);
        break;
      case 'ping:broadcast':
        this.callbacks.onPing(msg.ping);
        break;
      case 'chat:broadcast':
        this.callbacks.onChat(msg.message);
        break;
      case 'asset:data':
        this.callbacks.onAssetData(msg.asset);
        break;
      case 'asset:available':
        this.callbacks.onAssetAvailable(msg.hash, msg.kind);
        break;
      case 'ping:rate_limited':
        this.callbacks.onRateLimited(msg.retryAfterMs);
        break;
      case 'error':
        this.callbacks.onError(msg.message);
        break;
    }
  }
}
