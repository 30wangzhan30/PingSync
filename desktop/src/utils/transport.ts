import mqtt, { MqttClient } from 'mqtt';
import {
  AssetKind,
  AssetPayload,
  ChatMessagePayload,
  ClientMessage,
  ConnectionMode,
  DEFAULT_ROOM_META,
  MAX_ASSET_BYTES,
  MAX_BACKGROUND_BYTES,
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

export type TransportStatus = 'disconnected' | 'connecting' | 'connected';

export interface AssetSyncProgress {
  hash: string;
  kind: AssetKind;
  percent: number; // 0..100
}

export interface TransportCallbacks {
  onStatusChange: (status: TransportStatus) => void;
  onRoomState: (state: RoomStatePayload | null) => void;
  onRoomMeta: (meta: RoomMetaPayload) => void;
  onPing: (ping: PingEventPayload) => void;
  onChat: (message: ChatMessagePayload) => void;
  onAssetData: (asset: AssetPayload) => void;
  onAssetAvailable: (hash: string, kind: AssetKind) => void;
  onAssetProgress?: (progress: AssetSyncProgress | null) => void;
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

/**
 * China Mainland EMQX WSS broker first (low latency, no VPN needed),
 * with global EMQX WSS broker as automatic fallback.
 */
export const CLOUD_MQTT_BROKERS = [
  'wss://broker-cn.emqx.io:8084/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
];

// 96KB chunks pipelined in small batches give fast ~3-5MB/s transfer over WSS without hitting EMQX packet limits
const ASSET_CHUNK_SIZE = 96 * 1024;
const CHUNKS_PER_BURST = 5;
const BURST_DELAY_MS = 18;

type CloudBusEnvelope =
  | {
      senderId: string;
      kind: 'presence:hello';
      member: MemberInfo;
      availableAssets: string[];
    }
  | {
      senderId: string;
      kind: 'presence:ack';
      member: MemberInfo;
      availableAssets: string[];
      meta?: RoomMetaPayload;
    }
  | {
      senderId: string;
      kind: 'presence:leave';
      nickname: string;
    }
  | {
      senderId: string;
      kind: 'room:meta';
      meta: RoomMetaPayload;
    }
  | {
      senderId: string;
      kind: 'ping';
      ping: PingEventPayload;
    }
  | {
      senderId: string;
      kind: 'chat';
      message: ChatMessagePayload;
    }
  | {
      senderId: string;
      kind: 'asset:available';
      hash: string;
      assetKind: AssetKind;
    }
  | {
      senderId: string;
      kind: 'asset:request';
      hash: string;
    }
  | {
      senderId: string;
      kind: 'asset:chunk';
      hash: string;
      assetKind: AssetKind;
      mimeType: string;
      chunkIndex: number;
      totalChunks: number;
      data: string;
    };

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function hashPasswordSegment(password: string): string {
  const clean = password.trim();
  if (!clean) return 'open';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619);
    h2 = Math.imul(h2 ^ ch, 2246822507);
  }
  return `p${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

/**
 * Unified room client supporting both:
 * - Zero-backend Cloud WSS Relay (MQTT over WSS via broker-cn.emqx.io + fallback) — 100% firewall/NAT proof
 * - Self-hosted / LAN WebSocket Relay Server (ws:// or wss://)
 */
export class RoomClient {
  private callbacks: TransportCallbacks;
  private mode: ConnectionMode | null = null;
  private status: TransportStatus = 'disconnected';

  // Custom WebSocket server state
  private ws: WebSocket | null = null;
  private wsHeartbeatTimer: ReturnType<typeof setInterval> | null = null;

  // Cloud WSS (MQTT) state
  private mqttClient: MqttClient | null = null;
  private cloudTopic = '';
  private cloudMetaTopic = '';
  private cloudRoomId = '';
  private cloudHasPassword = false;
  private cloudSelfMember: MemberInfo | null = null;
  private cloudRoomMeta: RoomMetaPayload = { ...DEFAULT_ROOM_META };
  private cloudMembers = new Map<string, MemberInfo>();
  private cloudAssets = new Map<string, AssetPayload>();
  private cloudKnownAssetHashes = new Set<string>();
  private cloudPingTimestamps: number[] = [];
  private cloudActiveUploads = new Set<string>();
  private cloudPendingReuploads = new Set<string>();
  private cloudChunkBuffers = new Map<
    string,
    { kind: AssetKind; mimeType: string; totalChunks: number; chunks: Map<number, string> }
  >();
  private cloudPresenceTimer: ReturnType<typeof setInterval> | null = null;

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
      await this.connectCloudRelay(params);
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

    if (this.cloudPresenceTimer) {
      clearInterval(this.cloudPresenceTimer);
      this.cloudPresenceTimer = null;
    }
    if (this.mqttClient) {
      if (this.cloudTopic && this.cloudSelfMember && this.mqttClient.connected) {
        try {
          const leaveMsg: CloudBusEnvelope = {
            senderId: this.cloudSelfMember.id,
            kind: 'presence:leave',
            nickname: this.cloudSelfMember.nickname,
          };
          this.mqttClient.publish(this.cloudTopic, JSON.stringify(leaveMsg));
        } catch {
          // ignore
        }
      }
      try {
        this.mqttClient.end(true);
      } catch {
        // ignore
      }
      this.mqttClient = null;
    }

    this.cloudTopic = '';
    this.cloudMetaTopic = '';
    this.cloudRoomId = '';
    this.cloudHasPassword = false;
    this.cloudSelfMember = null;
    this.cloudRoomMeta = { ...DEFAULT_ROOM_META };
    this.cloudMembers.clear();
    this.cloudAssets.clear();
    this.cloudKnownAssetHashes.clear();
    this.cloudChunkBuffers.clear();
    this.cloudActiveUploads.clear();
    this.cloudPendingReuploads.clear();
    this.cloudPingTimestamps = [];
    this.callbacks.onAssetProgress?.(null);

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
      this.handleCloudOutgoing(msg);
    }
  }

  // ==================== Custom WebSocket Server Mode ====================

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

  // ==================== Zero-Backend Cloud WSS Relay Mode (MQTT) ====================

  private async connectCloudRelay(params: ConnectRoomParams): Promise<void> {
    const requestedRoom = (params.roomId || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');

    let roomId = requestedRoom;
    if (params.action === 'create') {
      roomId = requestedRoom.length >= 2 ? requestedRoom.slice(0, 16) : generateRoomCode(6);
    } else if (!roomId) {
      this.setStatus('disconnected');
      const msg = '请输入房间号';
      this.callbacks.onError(msg);
      throw new Error(msg);
    }

    const password = (params.password || '').trim();
    const pwdSeg = hashPasswordSegment(password);
    const topicBase = `pingsync/v2/${roomId}/${pwdSeg}`;
    const topic = `${topicBase}/bus`;
    const metaTopic = `${topicBase}/meta`;

    const selfId = makeId();
    const selfMember: MemberInfo = {
      id: selfId,
      nickname: (params.nickname || '玩家').trim().slice(0, 20) || '玩家',
      color: params.color || '#38BDF8',
      isHost: params.action === 'create',
      joinedAt: Date.now(),
    };

    const willPayload: CloudBusEnvelope = {
      senderId: selfId,
      kind: 'presence:leave',
      nickname: selfMember.nickname,
    };

    // Prepare room state BEFORE subscribing so retained meta messages arriving
    // right on subscribe are never missed!
    const isCreator = params.action === 'create';
    this.cloudTopic = topic;
    this.cloudMetaTopic = metaTopic;
    this.cloudRoomId = roomId;
    this.cloudHasPassword = password.length > 0;
    this.cloudSelfMember = selfMember;
    this.cloudRoomMeta = { ...DEFAULT_ROOM_META, revision: 0, updatedAt: isCreator ? Date.now() : 0 };
    this.cloudMembers.clear();
    this.cloudMembers.set(selfId, selfMember);

    const handleRawMqttMessage = (receivedTopic: string, payloadBuf: Buffer | Uint8Array | string) => {
      try {
        const text =
          typeof payloadBuf === 'string'
            ? payloadBuf
            : new TextDecoder().decode(payloadBuf);
        if (receivedTopic === this.cloudMetaTopic) {
          // A host creating a fresh room overwrites any stale retained meta rather than adopting it
          if (isCreator && this.cloudMembers.size <= 1 && this.cloudRoomMeta.revision === 0) {
            return;
          }
          const parsed = JSON.parse(text) as { senderId?: string; meta?: RoomMetaPayload };
          if (parsed?.meta) {
            this.applyCloudIncomingMeta(parsed.meta, parsed.senderId, true);
          }
          return;
        }
        const env = JSON.parse(text) as CloudBusEnvelope;
        if (env && typeof env === 'object' && 'kind' in env) {
          this.handleCloudIncoming(env);
        }
      } catch {
        // ignore malformed packets
      }
    };

    let connectedClient: MqttClient | null = null;
    let lastError = '无法连接云端中继服务器，请检查网络连接';

    for (const brokerUrl of CLOUD_MQTT_BROKERS) {
      try {
        connectedClient = await this.tryConnectMqttBroker(
          brokerUrl,
          [topic, metaTopic],
          topic,
          selfId,
          willPayload,
          handleRawMqttMessage,
        );
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    if (!connectedClient) {
      this.cloudTopic = '';
      this.cloudMetaTopic = '';
      this.cloudRoomId = '';
      this.cloudSelfMember = null;
      this.cloudMembers.clear();
      this.setStatus('disconnected');
      const friendly = `云端直连超时（${lastError}），请检查网络或切换自定义 WebSocket 服务器模式`;
      this.callbacks.onError(friendly);
      throw new Error(friendly);
    }

    this.mqttClient = connectedClient;

    connectedClient.on('close', () => {
      if (this.mqttClient === connectedClient && this.status === 'connected') {
        this.setStatus('connecting');
      }
    });

    connectedClient.on('reconnect', () => {
      if (this.mqttClient === connectedClient) {
        this.setStatus('connecting');
      }
    });

    connectedClient.on('connect', () => {
      if (this.mqttClient === connectedClient) {
        this.setStatus('connected');
        connectedClient.subscribe([topic, metaTopic]);
        this.publishCloudHello();
      }
    });

    this.setStatus('connected');

    // If creating a fresh room, publish clean retained room meta so stale retained meta from old sessions is cleared
    if (isCreator) {
      this.publishRetainedCloudMeta(this.cloudRoomMeta);
    }

    this.emitCloudRoomState();
    this.publishCloudHello();

    this.callbacks.onChat({
      id: makeId(),
      roomId,
      senderId: 'system',
      senderName: '系统',
      senderColor: '#94A3B8',
      text:
        params.action === 'create'
          ? `${selfMember.nickname} 创建了云端房间 ${roomId}`
          : `${selfMember.nickname} 加入了云端房间 ${roomId}`,
      timestamp: Date.now(),
      isSystem: true,
    });

    // Periodic presence refresh every 20s to keep member list accurate
    this.cloudPresenceTimer = setInterval(() => {
      if (this.mqttClient?.connected && this.cloudSelfMember) {
        this.publishCloudEnvelope({
          senderId: this.cloudSelfMember.id,
          kind: 'presence:ack',
          member: this.cloudSelfMember,
          availableAssets: Array.from(this.cloudAssets.keys()),
          ...(this.isCloudSelfHost() ? { meta: this.cloudRoomMeta } : {}),
        });
      }
    }, 20000);
  }

  private tryConnectMqttBroker(
    brokerUrl: string,
    subscribeTopics: string[],
    willTopic: string,
    selfId: string,
    willPayload: CloudBusEnvelope,
    onMessage: (topic: string, payload: Buffer | Uint8Array | string) => void,
  ): Promise<MqttClient> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const client = mqtt.connect(brokerUrl, {
        clientId: `pingsync_${selfId.slice(0, 12)}_${Math.random().toString(36).slice(2, 6)}`,
        clean: true,
        connectTimeout: 10000,
        reconnectPeriod: 3000,
        keepalive: 30,
        will: {
          topic: willTopic,
          payload: JSON.stringify(willPayload) as unknown as Buffer,
          qos: 0,
          retain: false,
        },
      });

      // Bind message handler BEFORE subscribing so retained room meta is never missed
      client.on('message', onMessage);

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            client.end(true);
          } catch {
            // ignore
          }
          reject(new Error(`连接 ${brokerUrl} 超时`));
        }
      }, 10500);

      client.once('connect', () => {
        client.subscribe(subscribeTopics, { qos: 0 }, (err) => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          if (err) {
            try {
              client.end(true);
            } catch {
              // ignore
            }
            reject(err);
          } else {
            resolve(client);
          }
        });
      });

      client.once('error', (err) => {
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          try {
            client.end(true);
          } catch {
            // ignore
          }
          reject(err);
        }
      });
    });
  }

  private isCloudSelfHost(): boolean {
    if (!this.cloudSelfMember) return false;
    const hostId = this.getCloudHostId();
    return hostId === this.cloudSelfMember.id;
  }

  private getCloudHostId(): string {
    const members = Array.from(this.cloudMembers.values()).sort((a, b) => a.joinedAt - b.joinedAt);
    return (
      members.find((m) => m.isHost)?.id ||
      members[0]?.id ||
      this.cloudSelfMember?.id ||
      ''
    );
  }

  private publishCloudEnvelope(env: CloudBusEnvelope): void {
    if (!this.mqttClient || !this.mqttClient.connected || !this.cloudTopic) return;
    this.mqttClient.publish(this.cloudTopic, JSON.stringify(env), { qos: 0 });
  }

  private publishRetainedCloudMeta(meta: RoomMetaPayload): void {
    if (!this.mqttClient || !this.mqttClient.connected || !this.cloudMetaTopic || !this.cloudSelfMember) return;
    this.mqttClient.publish(
      this.cloudMetaTopic,
      JSON.stringify({ senderId: this.cloudSelfMember.id, meta }),
      { qos: 0, retain: true },
    );
  }

  private publishCloudHello(): void {
    if (!this.cloudSelfMember) return;
    this.publishCloudEnvelope({
      senderId: this.cloudSelfMember.id,
      kind: 'presence:hello',
      member: this.cloudSelfMember,
      availableAssets: Array.from(this.cloudAssets.keys()),
    });
  }

  private emitCloudRoomState(): void {
    if (!this.cloudSelfMember) return;
    const members = Array.from(this.cloudMembers.values()).sort((a, b) => a.joinedAt - b.joinedAt);
    const hostId = this.getCloudHostId();
    this.callbacks.onRoomState({
      roomId: this.cloudRoomId,
      hasPassword: this.cloudHasPassword,
      hostId,
      selfId: this.cloudSelfMember.id,
      members,
      availableAssets: Array.from(this.cloudKnownAssetHashes),
      meta: this.cloudRoomMeta,
    });
  }

  private applyCloudIncomingMeta(
    meta: RoomMetaPayload,
    senderId?: string,
    fromRetained = false,
  ): void {
    if (!meta) return;
    const incomingRev = typeof meta.revision === 'number' ? meta.revision : 0;
    const currentRev = typeof this.cloudRoomMeta.revision === 'number' ? this.cloudRoomMeta.revision : 0;

    // Ignore strictly older revisions (monotonic revision avoids cross-PC clock skew bugs)
    if (incomingRev < currentRev) return;

    // Skip duplicate identical snapshots (e.g. periodic presence:ack or retained replay)
    if (
      incomingRev === currentRev &&
      meta.title === this.cloudRoomMeta.title &&
      meta.announcement === this.cloudRoomMeta.announcement &&
      meta.backgroundUrl === this.cloudRoomMeta.backgroundUrl &&
      meta.backgroundHash === this.cloudRoomMeta.backgroundHash &&
      meta.backgroundFit === this.cloudRoomMeta.backgroundFit
    ) {
      return;
    }

    // If live update (not retained initial sync), verify sender is host if known
    if (!fromRetained && senderId && this.cloudMembers.has(senderId)) {
      const hostId = this.getCloudHostId();
      const sender = this.cloudMembers.get(senderId);
      if (senderId !== hostId && !sender?.isHost) return;
    }

    this.cloudRoomMeta = {
      ...DEFAULT_ROOM_META,
      ...meta,
      revision: incomingRev,
    };
    if (meta.backgroundHash) {
      this.cloudKnownAssetHashes.add(meta.backgroundHash);
    }
    this.callbacks.onRoomMeta(this.cloudRoomMeta);
    this.emitCloudRoomState();
  }

  private async streamAssetChunks(asset: AssetPayload): Promise<void> {
    if (!this.cloudSelfMember || !this.mqttClient?.connected) return;
    if (this.cloudActiveUploads.has(asset.hash)) {
      this.cloudPendingReuploads.add(asset.hash);
      return;
    }
    this.cloudActiveUploads.add(asset.hash);

    try {
      const totalChunks = Math.max(1, Math.ceil(asset.dataUrl.length / ASSET_CHUNK_SIZE));
      for (let i = 0; i < totalChunks; i++) {
        if (!this.mqttClient?.connected || !this.cloudSelfMember) break;
        const chunk = asset.dataUrl.slice(i * ASSET_CHUNK_SIZE, (i + 1) * ASSET_CHUNK_SIZE);
        this.publishCloudEnvelope({
          senderId: this.cloudSelfMember.id,
          kind: 'asset:chunk',
          hash: asset.hash,
          assetKind: asset.kind,
          mimeType: asset.mimeType,
          chunkIndex: i,
          totalChunks,
          data: chunk,
        });
        if (totalChunks > CHUNKS_PER_BURST && (i + 1) % CHUNKS_PER_BURST === 0) {
          await new Promise<void>((res) => setTimeout(res, BURST_DELAY_MS));
        }
      }
    } finally {
      this.cloudActiveUploads.delete(asset.hash);
      if (this.cloudPendingReuploads.has(asset.hash)) {
        this.cloudPendingReuploads.delete(asset.hash);
        const latest = this.cloudAssets.get(asset.hash);
        if (latest) {
          void this.streamAssetChunks(latest);
        }
      }
    }
  }

  private handleCloudOutgoing(msg: ClientMessage): void {
    if (!this.cloudSelfMember || !this.mqttClient?.connected) return;

    switch (msg.type) {
      case 'room:update_meta': {
        if (!this.isCloudSelfHost()) {
          this.callbacks.onError('仅房主可修改房间标题、公告和共享底图');
          return;
        }
        const nextMeta = sanitizeRoomMeta(this.cloudRoomMeta, msg.patch || {});
        this.cloudRoomMeta = nextMeta;
        if (nextMeta.backgroundHash) {
          this.cloudKnownAssetHashes.add(nextMeta.backgroundHash);
        }
        this.publishRetainedCloudMeta(nextMeta);
        this.publishCloudEnvelope({
          senderId: this.cloudSelfMember.id,
          kind: 'room:meta',
          meta: nextMeta,
        });
        this.callbacks.onRoomMeta(nextMeta);
        this.emitCloudRoomState();
        return;
      }

      case 'ping:send': {
        const now = Date.now();
        this.cloudPingTimestamps = this.cloudPingTimestamps.filter(
          (ts) => now - ts < PING_RATE_LIMIT_WINDOW_MS,
        );
        if (this.cloudPingTimestamps.length >= PING_RATE_LIMIT_MAX) {
          const retryAfterMs = Math.max(
            200,
            PING_RATE_LIMIT_WINDOW_MS - (now - this.cloudPingTimestamps[0]),
          );
          this.callbacks.onRateLimited(retryAfterMs);
          return;
        }
        this.cloudPingTimestamps.push(now);

        const ping: PingEventPayload = {
          eventId: makeId(),
          roomId: this.cloudRoomId,
          senderId: this.cloudSelfMember.id,
          senderName: this.cloudSelfMember.nickname,
          senderColor: this.cloudSelfMember.color,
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
        this.publishCloudEnvelope({
          senderId: this.cloudSelfMember.id,
          kind: 'ping',
          ping,
        });
        return;
      }

      case 'chat:send': {
        const text = (msg.text || '').trim().slice(0, 500);
        if (!text) return;
        const message: ChatMessagePayload = {
          id: makeId(),
          roomId: this.cloudRoomId,
          senderId: this.cloudSelfMember.id,
          senderName: this.cloudSelfMember.nickname,
          senderColor: this.cloudSelfMember.color,
          text,
          timestamp: Date.now(),
        };
        this.publishCloudEnvelope({
          senderId: this.cloudSelfMember.id,
          kind: 'chat',
          message,
        });
        return;
      }

      case 'asset:upload': {
        const asset = msg.asset;
        if (!asset || !asset.hash || !asset.dataUrl) return;
        if (asset.kind === 'background' && !this.isCloudSelfHost()) {
          this.callbacks.onError('仅房主可上传或修改共享底图');
          return;
        }
        const maxBinary = asset.kind === 'background' ? MAX_BACKGROUND_BYTES : MAX_ASSET_BYTES;
        const maxLabel = asset.kind === 'background' ? '10MB' : '2MB';
        if (asset.dataUrl.length > Math.ceil(maxBinary * 1.45)) {
          this.callbacks.onError(`自定义素材超过 ${maxLabel} 限制，无法同步`);
          return;
        }
        const alreadyStored = this.cloudAssets.has(asset.hash);
        this.cloudAssets.set(asset.hash, asset);
        this.cloudKnownAssetHashes.add(asset.hash);
        if (!alreadyStored) {
          this.publishCloudEnvelope({
            senderId: this.cloudSelfMember.id,
            kind: 'asset:available',
            hash: asset.hash,
            assetKind: asset.kind,
          });
        }
        return;
      }

      case 'asset:request': {
        this.publishCloudEnvelope({
          senderId: this.cloudSelfMember.id,
          kind: 'asset:request',
          hash: msg.hash,
        });
        return;
      }

      case 'room:leave': {
        this.disconnect();
        return;
      }
    }
  }

  private handleCloudIncoming(env: CloudBusEnvelope): void {
    if (!this.cloudSelfMember) return;
    const isSelf = env.senderId === this.cloudSelfMember.id;

    switch (env.kind) {
      case 'presence:hello': {
        if (isSelf) return;
        const isNew = !this.cloudMembers.has(env.member.id);
        this.cloudMembers.set(env.member.id, env.member);
        for (const h of env.availableAssets || []) {
          this.cloudKnownAssetHashes.add(h);
        }
        this.emitCloudRoomState();

        // Reply with our own presence (and current room meta if we are host)
        this.publishCloudEnvelope({
          senderId: this.cloudSelfMember.id,
          kind: 'presence:ack',
          member: this.cloudSelfMember,
          availableAssets: Array.from(this.cloudAssets.keys()),
          ...(this.isCloudSelfHost() ? { meta: this.cloudRoomMeta } : {}),
        });

        if (isNew) {
          this.callbacks.onChat({
            id: makeId(),
            roomId: this.cloudRoomId,
            senderId: 'system',
            senderName: '系统',
            senderColor: '#94A3B8',
            text: `${env.member.nickname} 加入了房间`,
            timestamp: Date.now(),
            isSystem: true,
          });
        }
        return;
      }

      case 'presence:ack': {
        if (isSelf) return;
        const existed = this.cloudMembers.has(env.member.id);
        this.cloudMembers.set(env.member.id, env.member);
        for (const h of env.availableAssets || []) {
          this.cloudKnownAssetHashes.add(h);
        }
        if (env.meta) {
          this.applyCloudIncomingMeta(env.meta, env.senderId, false);
        }
        if (!existed) {
          this.emitCloudRoomState();
        }
        return;
      }

      case 'presence:leave': {
        if (isSelf) return;
        const existed = this.cloudMembers.delete(env.senderId);
        if (existed) {
          this.emitCloudRoomState();
          this.callbacks.onChat({
            id: makeId(),
            roomId: this.cloudRoomId,
            senderId: 'system',
            senderName: '系统',
            senderColor: '#94A3B8',
            text: `${env.nickname || '成员'} 离开了房间`,
            timestamp: Date.now(),
            isSystem: true,
          });
        }
        return;
      }

      case 'room:meta': {
        if (isSelf) return;
        this.applyCloudIncomingMeta(env.meta, env.senderId, false);
        return;
      }

      case 'ping': {
        this.callbacks.onPing(env.ping);
        return;
      }

      case 'chat': {
        this.callbacks.onChat(env.message);
        return;
      }

      case 'asset:available': {
        if (isSelf) return;
        this.cloudKnownAssetHashes.add(env.hash);
        this.callbacks.onAssetAvailable(env.hash, env.assetKind);
        return;
      }

      case 'asset:request': {
        if (isSelf) return;
        const asset = this.cloudAssets.get(env.hash);
        if (!asset) return;
        // Host streams immediately; non-host peers only stream icons/sounds they own or fallback if host is absent
        if (asset.kind === 'background' && !this.isCloudSelfHost()) {
          return;
        }
        void this.streamAssetChunks(asset);
        return;
      }

      case 'asset:chunk': {
        if (isSelf || this.cloudAssets.has(env.hash)) return;
        let buf = this.cloudChunkBuffers.get(env.hash);
        if (!buf) {
          buf = {
            kind: env.assetKind,
            mimeType: env.mimeType,
            totalChunks: env.totalChunks,
            chunks: new Map(),
          };
          this.cloudChunkBuffers.set(env.hash, buf);
        }
        buf.chunks.set(env.chunkIndex, env.data);
        const percent = Math.min(100, Math.round((buf.chunks.size / buf.totalChunks) * 100));
        if (buf.kind === 'background') {
          this.callbacks.onAssetProgress?.({
            hash: env.hash,
            kind: buf.kind,
            percent,
          });
        }

        if (buf.chunks.size >= buf.totalChunks) {
          let fullDataUrl = '';
          for (let i = 0; i < buf.totalChunks; i++) {
            fullDataUrl += buf.chunks.get(i) || '';
          }
          this.cloudChunkBuffers.delete(env.hash);
          const assembled: AssetPayload = {
            hash: env.hash,
            kind: buf.kind,
            mimeType: buf.mimeType,
            dataUrl: fullDataUrl,
          };
          this.cloudAssets.set(env.hash, assembled);
          if (buf.kind === 'background') {
            this.callbacks.onAssetProgress?.(null);
          }
          this.callbacks.onAssetData(assembled);
        }
        return;
      }
    }
  }

  private dispatchServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'room:state':
        this.callbacks.onRoomState(msg.state);
        if (msg.state.meta) {
          this.callbacks.onRoomMeta(msg.state.meta);
        }
        break;
      case 'room:meta':
        this.callbacks.onRoomMeta(msg.meta);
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
