import http from 'http';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import {
  AssetPayload,
  ChatMessagePayload,
  ClientMessage,
  DEFAULT_ROOM_META,
  MAX_ASSET_BYTES,
  MAX_BACKGROUND_BYTES,
  MAX_ROOM_ASSETS_BYTES,
  MemberInfo,
  PING_RATE_LIMIT_MAX,
  PING_RATE_LIMIT_WINDOW_MS,
  PingEventPayload,
  RoomMetaPayload,
  RoomStatePayload,
  ServerMessage,
  clamp01,
  generateRoomCode,
  sanitizeRoomMeta,
} from '@pingsync/shared';

interface ClientSession {
  id: string;
  ws: WebSocket;
  roomId: string | null;
  nickname: string;
  color: string;
  joinedAt: number;
  pingTimestamps: number[];
}

interface StoredAsset extends AssetPayload {
  byteSize: number;
}

interface RoomRecord {
  id: string;
  password: string;
  hostId: string;
  meta: RoomMetaPayload;
  clients: Map<string, ClientSession>;
  assets: Map<string, StoredAsset>;
  totalAssetBytes: number;
}

export interface PingSyncServerOptions {
  host?: string;
  port?: number;
}

export class PingSyncServer {
  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private rooms = new Map<string, RoomRecord>();
  private sessions = new Map<string, ClientSession>();
  private runningPort: number | null = null;

  public async start(options: PingSyncServerOptions = {}): Promise<{ port: number; host: string }> {
    if (this.httpServer) {
      throw new Error('PingSyncServer is already running');
    }

    const host = options.host ?? '0.0.0.0';
    const port = options.port ?? 3847;

    this.httpServer = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ok',
            rooms: this.rooms.size,
            connections: this.sessions.size,
            uptimeSec: Math.floor(process.uptime()),
          }),
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('PingSync WebSocket Relay Server is running.\n');
    });

    this.wss = new WebSocketServer({
      server: this.httpServer,
      maxPayload: 18 * 1024 * 1024, // 18MB max frame for up to 10MB original base64 backgrounds
    });

    this.wss.on('connection', (ws) => {
      const session: ClientSession = {
        id: crypto.randomUUID(),
        ws,
        roomId: null,
        nickname: '玩家',
        color: '#38BDF8',
        joinedAt: Date.now(),
        pingTimestamps: [],
      };
      this.sessions.set(session.id, session);

      ws.on('message', (raw) => {
        try {
          const text = typeof raw === 'string' ? raw : raw.toString('utf8');
          const msg = JSON.parse(text) as ClientMessage;
          this.handleMessage(session, msg);
        } catch {
          this.send(ws, {
            type: 'error',
            code: 'INVALID_JSON',
            message: '消息格式无效',
          });
        }
      });

      ws.on('close', () => {
        this.leaveCurrentRoom(session);
        this.sessions.delete(session.id);
      });

      ws.on('error', () => {
        this.leaveCurrentRoom(session);
        this.sessions.delete(session.id);
      });
    });

    await new Promise<void>((resolve, reject) => {
      this.httpServer!.once('error', reject);
      this.httpServer!.listen(port, host, () => {
        this.httpServer!.off('error', reject);
        resolve();
      });
    });

    const address = this.httpServer.address();
    const actualPort = typeof address === 'object' && address ? address.port : port;
    this.runningPort = actualPort;
    return { port: actualPort, host };
  }

  public async stop(): Promise<void> {
    if (!this.httpServer) return;
    for (const session of this.sessions.values()) {
      try {
        session.ws.close(1001, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    this.sessions.clear();
    this.rooms.clear();

    if (this.wss) {
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()));
      this.wss = null;
    }

    await new Promise<void>((resolve) => this.httpServer!.close(() => resolve()));
    this.httpServer = null;
    this.runningPort = null;
  }

  public getPort(): number | null {
    return this.runningPort;
  }

  public getStats(): { rooms: number; connections: number } {
    return { rooms: this.rooms.size, connections: this.sessions.size };
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcastToRoom(room: RoomRecord, msg: ServerMessage, excludeId?: string): void {
    const payload = JSON.stringify(msg);
    for (const client of room.clients.values()) {
      if (excludeId && client.id === excludeId) continue;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(payload);
      }
    }
  }

  private broadcastRoomState(room: RoomRecord): void {
    const members: MemberInfo[] = Array.from(room.clients.values()).map((c) => ({
      id: c.id,
      nickname: c.nickname,
      color: c.color,
      isHost: c.id === room.hostId,
      joinedAt: c.joinedAt,
    }));
    const availableAssets = Array.from(room.assets.keys());

    for (const client of room.clients.values()) {
      const state: RoomStatePayload = {
        roomId: room.id,
        hasPassword: room.password.length > 0,
        hostId: room.hostId,
        selfId: client.id,
        members,
        availableAssets,
        meta: room.meta,
      };
      this.send(client.ws, { type: 'room:state', state });
    }
  }

  private broadcastSystemChat(room: RoomRecord, text: string): void {
    const message: ChatMessagePayload = {
      id: crypto.randomUUID(),
      roomId: room.id,
      senderId: 'system',
      senderName: '系统',
      senderColor: '#94A3B8',
      text,
      timestamp: Date.now(),
      isSystem: true,
    };
    this.broadcastToRoom(room, { type: 'chat:broadcast', message });
  }

  private handleMessage(session: ClientSession, msg: ClientMessage): void {
    switch (msg.type) {
      case 'heartbeat':
        this.send(session.ws, { type: 'heartbeat:ack' });
        return;

      case 'room:create': {
        this.leaveCurrentRoom(session);
        const requestedId = msg.roomId?.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        let roomId = requestedId && requestedId.length >= 2 ? requestedId.slice(0, 16) : generateRoomCode(6);
        if (this.rooms.has(roomId)) {
          if (requestedId) {
            this.send(session.ws, {
              type: 'error',
              code: 'ROOM_EXISTS',
              message: `房间 ${roomId} 已存在，请换一个房间号或直接加入`,
            });
            return;
          }
          while (this.rooms.has(roomId)) {
            roomId = generateRoomCode(6);
          }
        }

        session.nickname = (msg.nickname || '玩家').trim().slice(0, 20) || '玩家';
        session.color = msg.color || '#38BDF8';
        session.joinedAt = Date.now();
        session.roomId = roomId;

        const room: RoomRecord = {
          id: roomId,
          password: (msg.password || '').trim(),
          hostId: session.id,
          meta: { ...DEFAULT_ROOM_META, updatedAt: Date.now() },
          clients: new Map([[session.id, session]]),
          assets: new Map(),
          totalAssetBytes: 0,
        };
        this.rooms.set(roomId, room);
        this.broadcastRoomState(room);
        this.broadcastSystemChat(room, `${session.nickname} 创建了房间 ${roomId}`);
        return;
      }

      case 'room:join': {
        const roomId = (msg.roomId || '').trim().toUpperCase();
        const room = this.rooms.get(roomId);
        if (!room) {
          this.send(session.ws, {
            type: 'error',
            code: 'ROOM_NOT_FOUND',
            message: `未找到房间 ${roomId}，请确认房间号是否正确`,
          });
          return;
        }
        if (room.password && room.password !== (msg.password || '').trim()) {
          this.send(session.ws, {
            type: 'error',
            code: 'INVALID_PASSWORD',
            message: '房间密码不正确',
          });
          return;
        }

        this.leaveCurrentRoom(session);
        session.nickname = (msg.nickname || '玩家').trim().slice(0, 20) || '玩家';
        session.color = msg.color || '#38BDF8';
        session.joinedAt = Date.now();
        session.roomId = roomId;
        room.clients.set(session.id, session);

        this.broadcastRoomState(room);
        this.broadcastSystemChat(room, `${session.nickname} 加入了房间`);
        return;
      }

      case 'room:leave': {
        this.leaveCurrentRoom(session);
        return;
      }

      case 'room:update_meta': {
        if (!session.roomId) return;
        const room = this.rooms.get(session.roomId);
        if (!room) return;
        if (session.id !== room.hostId) {
          this.send(session.ws, {
            type: 'error',
            code: 'NOT_HOST',
            message: '仅房主可修改房间标题、公告和共享底图',
          });
          return;
        }
        room.meta = sanitizeRoomMeta(room.meta, msg.patch || {});
        this.broadcastToRoom(room, { type: 'room:meta', meta: room.meta });
        return;
      }

      case 'ping:send': {
        if (!session.roomId) return;
        const room = this.rooms.get(session.roomId);
        if (!room) return;

        const now = Date.now();
        session.pingTimestamps = session.pingTimestamps.filter(
          (ts) => now - ts < PING_RATE_LIMIT_WINDOW_MS,
        );
        if (session.pingTimestamps.length >= PING_RATE_LIMIT_MAX) {
          const oldest = session.pingTimestamps[0];
          const retryAfterMs = Math.max(200, PING_RATE_LIMIT_WINDOW_MS - (now - oldest));
          this.send(session.ws, { type: 'ping:rate_limited', retryAfterMs });
          return;
        }
        session.pingTimestamps.push(now);

        const ping: PingEventPayload = {
          eventId: crypto.randomUUID(),
          roomId: room.id,
          senderId: session.id,
          senderName: session.nickname,
          senderColor: session.color,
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
        this.broadcastToRoom(room, { type: 'ping:broadcast', ping });
        return;
      }

      case 'chat:send': {
        if (!session.roomId) return;
        const room = this.rooms.get(session.roomId);
        if (!room) return;
        const text = (msg.text || '').trim().slice(0, 500);
        if (!text) return;

        const message: ChatMessagePayload = {
          id: crypto.randomUUID(),
          roomId: room.id,
          senderId: session.id,
          senderName: session.nickname,
          senderColor: session.color,
          text,
          timestamp: Date.now(),
        };
        this.broadcastToRoom(room, { type: 'chat:broadcast', message });
        return;
      }

      case 'asset:upload': {
        if (!session.roomId) return;
        const room = this.rooms.get(session.roomId);
        if (!room) return;
        const asset = msg.asset;
        if (!asset || !asset.hash || !asset.dataUrl) return;
        if (room.assets.has(asset.hash)) return;

        if (asset.kind === 'background' && session.id !== room.hostId) {
          this.send(session.ws, {
            type: 'error',
            code: 'NOT_HOST',
            message: '仅房主可上传或修改共享底图',
          });
          return;
        }

        const byteSize = Buffer.byteLength(asset.dataUrl, 'utf8');
        const maxBinary = asset.kind === 'background' ? MAX_BACKGROUND_BYTES : MAX_ASSET_BYTES;
        const maxLabel = asset.kind === 'background' ? '10MB' : '2MB';
        // Base64 overhead is ~1.37x
        if (byteSize > Math.ceil(maxBinary * 1.45)) {
          this.send(session.ws, {
            type: 'error',
            code: 'ASSET_TOO_LARGE',
            message: `自定义素材超过 ${maxLabel} 限制，无法同步`,
          });
          return;
        }

        // Evict oldest assets if room cache exceeds limit (prefer keeping active background)
        while (room.totalAssetBytes + byteSize > MAX_ROOM_ASSETS_BYTES && room.assets.size > 0) {
          let evictKey: string | undefined;
          for (const key of room.assets.keys()) {
            if (key !== room.meta.backgroundHash) {
              evictKey = key;
              break;
            }
          }
          if (!evictKey) {
            evictKey = room.assets.keys().next().value;
          }
          if (!evictKey) break;
          const removed = room.assets.get(evictKey);
          room.assets.delete(evictKey);
          if (removed) room.totalAssetBytes -= removed.byteSize;
        }

        room.assets.set(asset.hash, { ...asset, byteSize });
        room.totalAssetBytes += byteSize;
        this.broadcastToRoom(
          room,
          { type: 'asset:available', hash: asset.hash, kind: asset.kind },
          session.id,
        );
        return;
      }

      case 'asset:request': {
        if (!session.roomId) return;
        const room = this.rooms.get(session.roomId);
        if (!room) return;
        const stored = room.assets.get(msg.hash);
        if (stored) {
          this.send(session.ws, {
            type: 'asset:data',
            asset: {
              hash: stored.hash,
              kind: stored.kind,
              mimeType: stored.mimeType,
              dataUrl: stored.dataUrl,
            },
          });
        }
        return;
      }
    }
  }

  private leaveCurrentRoom(session: ClientSession): void {
    if (!session.roomId) return;
    const room = this.rooms.get(session.roomId);
    session.roomId = null;
    if (!room) return;

    room.clients.delete(session.id);
    if (room.clients.size === 0) {
      this.rooms.delete(room.id);
      return;
    }

    if (room.hostId === session.id) {
      const nextHost = room.clients.values().next().value;
      if (nextHost) {
        room.hostId = nextHost.id;
        this.broadcastSystemChat(room, `${nextHost.nickname} 成为新房主`);
      }
    }
    this.broadcastSystemChat(room, `${session.nickname} 离开了房间`);
    this.broadcastRoomState(room);
  }
}
