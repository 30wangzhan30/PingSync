import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AssetPayload,
  BackgroundFit,
  ChatMessagePayload,
  ConnectionMode,
  DEFAULT_ROOM_META,
  MAX_BACKGROUND_BYTES,
  PingDefinition,
  PingEventPayload,
  RoomMetaPatch,
  RoomMetaPayload,
  RoomStatePayload,
  isValidImageUrl,
  sanitizeRoomMeta,
} from '@pingsync/shared';
import type { AppSettings } from '../types';
import { createDefaultSettings, loadAppSettings, saveAppSettings } from '../utils/storage';
import { AssetSyncProgress, RoomClient, TransportStatus } from '../utils/transport';
import { soundEngine } from '../utils/soundEngine';
import { readFileAsDataUrl, sha256Hex } from '../utils/hash';
import { fetchExternalImageAsDataUrl, getUrlRelayAssetHash } from '../utils/imageFallback';

export interface UsePingSyncSessionOptions {
  onIncomingPing?: (ping: PingEventPayload, iconDataUrl?: string) => void;
  onIncomingChat?: (message: ChatMessagePayload) => void;
}

export function usePingSyncSession(options: UsePingSyncSessionOptions = {}) {
  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [status, setStatus] = useState<TransportStatus>('disconnected');
  const [roomState, setRoomState] = useState<RoomStatePayload | null>(null);
  const [roomMeta, setRoomMeta] = useState<RoomMetaPayload>(() => ({ ...DEFAULT_ROOM_META }));
  const [sharedBackgroundUrl, setSharedBackgroundUrl] = useState<string | null>(null);
  const [bgSyncProgress, setBgSyncProgress] = useState<AssetSyncProgress | null>(null);
  const [activeMode, setActiveMode] = useState<ConnectionMode | null>(null);
  const [activePassword, setActivePassword] = useState('');
  const [messages, setMessages] = useState<ChatMessagePayload[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const roomStateRef = useRef(roomState);
  roomStateRef.current = roomState;

  const roomMetaRef = useRef(roomMeta);
  roomMetaRef.current = roomMeta;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Asset cache: hash -> AssetPayload
  const assetCacheRef = useRef<Map<string, AssetPayload>>(new Map());
  const requestedAssetsRef = useRef<Set<string>>(new Set());
  const pendingSoundPlayRef = useRef<Map<string, number>>(new Map());
  const pendingUrlRelayHashRef = useRef<string | null>(null);
  const urlRelayTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clientRef = useRef<RoomClient | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isHost = Boolean(roomState && roomState.hostId === roomState.selfId);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  // Load persisted settings on mount
  useEffect(() => {
    void loadAppSettings().then((loaded) => {
      setSettings(loaded);
      setSettingsLoaded(true);
      for (const p of loaded.pings) {
        if (p.customIconHash && p.customIconDataUrl) {
          assetCacheRef.current.set(p.customIconHash, {
            hash: p.customIconHash,
            kind: 'icon',
            mimeType: 'image/*',
            dataUrl: p.customIconDataUrl,
          });
        }
        if (p.customSoundHash && p.customSoundDataUrl) {
          assetCacheRef.current.set(p.customSoundHash, {
            hash: p.customSoundHash,
            kind: 'sound',
            mimeType: 'audio/*',
            dataUrl: p.customSoundDataUrl,
          });
        }
      }
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void saveAppSettings(next);
      return next;
    });
  }, []);

  const uploadLocalAssetsToRoom = useCallback((pings: PingDefinition[]) => {
    const client = clientRef.current;
    if (!client || client.getStatus() !== 'connected') return;
    for (const p of pings) {
      if (p.customIconHash && p.customIconDataUrl) {
        const asset: AssetPayload = {
          hash: p.customIconHash,
          kind: 'icon',
          mimeType: 'image/*',
          dataUrl: p.customIconDataUrl,
        };
        assetCacheRef.current.set(asset.hash, asset);
        client.send({ type: 'asset:upload', asset });
      }
      if (p.customSoundHash && p.customSoundDataUrl) {
        const asset: AssetPayload = {
          hash: p.customSoundHash,
          kind: 'sound',
          mimeType: 'audio/*',
          dataUrl: p.customSoundDataUrl,
        };
        assetCacheRef.current.set(asset.hash, asset);
        client.send({ type: 'asset:upload', asset });
      }
    }
  }, []);

  const requestAssetIfMissing = useCallback((hash?: string) => {
    if (!hash) return;
    if (assetCacheRef.current.has(hash) || requestedAssetsRef.current.has(hash)) return;
    requestedAssetsRef.current.add(hash);
    clientRef.current?.send({ type: 'asset:request', hash });
  }, []);

  const applyResolvedMeta = useCallback(
    (meta: RoomMetaPayload, notifyChange = false) => {
      const prev = roomMetaRef.current;
      const bgUrlChanged = meta.backgroundUrl !== prev.backgroundUrl;
      const bgCleared =
        !meta.backgroundUrl &&
        !meta.backgroundHash &&
        Boolean(prev.backgroundUrl || prev.backgroundHash);
      const titleOrAnnChanged =
        meta.title !== prev.title || meta.announcement !== prev.announcement;

      setRoomMeta(meta);
      if (meta.backgroundUrl) {
        setSharedBackgroundUrl(meta.backgroundUrl);
        setBgSyncProgress(null);
        if (notifyChange && bgUrlChanged) {
          notify('房主已更新共享底图');
        }
      } else if (meta.backgroundHash) {
        const cached = assetCacheRef.current.get(meta.backgroundHash);
        if (cached) {
          setSharedBackgroundUrl(cached.dataUrl);
          setBgSyncProgress(null);
          if (notifyChange && meta.backgroundHash !== prev.backgroundHash) {
            notify('房主已更新共享底图');
          }
        } else {
          // Request original background image from host / server
          requestedAssetsRef.current.delete(meta.backgroundHash);
          requestAssetIfMissing(meta.backgroundHash);
        }
      } else {
        setSharedBackgroundUrl(null);
        setBgSyncProgress(null);
        if (notifyChange && bgCleared) {
          notify('房主已清除共享底图');
        }
      }

      if (notifyChange && titleOrAnnChanged && !bgUrlChanged && !bgCleared) {
        notify(`房主已更新房间信息：${meta.title}`);
      }
    },
    [notify, requestAssetIfMissing],
  );

  // Initialize RoomClient once
  useEffect(() => {
    const client = new RoomClient({
      onStatusChange: (s) => setStatus(s),
      onRoomState: (state) => {
        setRoomState(state);
        if (state) {
          if (state.meta) {
            applyResolvedMeta(state.meta);
          }
          uploadLocalAssetsToRoom(settingsRef.current.pings);
          for (const hash of state.availableAssets) {
            requestAssetIfMissing(hash);
          }
        }
      },
      onRoomMeta: (meta) => {
        const rs = roomStateRef.current;
        const isSelfHost = Boolean(rs && rs.hostId === rs.selfId);
        applyResolvedMeta(meta, !isSelfHost);
      },
      onAssetProgress: (progress) => {
        setBgSyncProgress(progress);
      },
      onPing: (ping) => {
        const cur = settingsRef.current;
        if (cur.dnd) return;
        if (cur.mutedMemberIds.includes(ping.senderId)) return;

        if (ping.customIconHash) requestAssetIfMissing(ping.customIconHash);
        if (ping.customSoundHash) requestAssetIfMissing(ping.customSoundHash);

        const iconDataUrl = ping.customIconHash
          ? assetCacheRef.current.get(ping.customIconHash)?.dataUrl
          : undefined;

        if (ping.customSoundHash) {
          const soundAsset = assetCacheRef.current.get(ping.customSoundHash);
          if (soundAsset) {
            soundEngine.playCustomAudio(soundAsset.dataUrl, cur.volume);
          } else {
            pendingSoundPlayRef.current.set(ping.customSoundHash, Date.now());
            soundEngine.playBuiltin(ping.builtinSound || 'missing', cur.volume);
          }
        } else {
          soundEngine.playBuiltin(ping.builtinSound || 'missing', cur.volume);
        }

        optionsRef.current.onIncomingPing?.(ping, iconDataUrl);
      },
      onChat: (message) => {
        setMessages((prev) => [...prev.slice(-149), message]);
        optionsRef.current.onIncomingChat?.(message);
      },
      onAssetAvailable: (hash) => {
        requestAssetIfMissing(hash);
      },
      onAssetData: (asset) => {
        assetCacheRef.current.set(asset.hash, asset);
        requestedAssetsRef.current.delete(asset.hash);

        if (
          asset.kind === 'background' &&
          (roomMetaRef.current.backgroundHash === asset.hash ||
            pendingUrlRelayHashRef.current === asset.hash)
        ) {
          if (pendingUrlRelayHashRef.current === asset.hash) {
            pendingUrlRelayHashRef.current = null;
            if (urlRelayTimeoutRef.current) {
              clearTimeout(urlRelayTimeoutRef.current);
              urlRelayTimeoutRef.current = null;
            }
          }
          setSharedBackgroundUrl(asset.dataUrl);
          setBgSyncProgress(null);
          notify('已同步房主共享底图');
        }

        const pendingTs = pendingSoundPlayRef.current.get(asset.hash);
        if (pendingTs && Date.now() - pendingTs < 1500) {
          pendingSoundPlayRef.current.delete(asset.hash);
          if (!settingsRef.current.dnd) {
            soundEngine.playCustomAudio(asset.dataUrl, settingsRef.current.volume);
          }
        }
      },
      onRateLimited: (retryAfterMs) => {
        notify(`打信号太频繁啦，请 ${(retryAfterMs / 1000).toFixed(1)} 秒后再试`);
      },
      onError: (msg) => {
        notify(msg);
      },
    });

    clientRef.current = client;
    return () => {
      client.disconnect();
    };
  }, [applyResolvedMeta, notify, requestAssetIfMissing, uploadLocalAssetsToRoom]);

  const connectRoom = useCallback(
    async (opts: {
      mode: ConnectionMode;
      action: 'create' | 'join';
      roomId?: string;
      password?: string;
      serverUrl?: string;
    }) => {
      const cur = settingsRef.current;
      setMessages([]);
      setRoomMeta({ ...DEFAULT_ROOM_META });
      setSharedBackgroundUrl(null);
      setBgSyncProgress(null);
      requestedAssetsRef.current.clear();
      setActiveMode(opts.mode);
      setActivePassword(opts.password || '');
      try {
        await clientRef.current?.connect({
          mode: opts.mode,
          action: opts.action,
          roomId: opts.roomId,
          password: opts.password,
          serverUrl: opts.serverUrl,
          nickname: cur.nickname || '玩家',
          color: cur.color || '#38BDF8',
        });
      } catch {
        // Error already toasted by onError callback
      }
    },
    [],
  );

  const disconnect = useCallback(() => {
    clientRef.current?.disconnect();
    setActiveMode(null);
    setActivePassword('');
    setRoomState(null);
    setRoomMeta({ ...DEFAULT_ROOM_META });
    setSharedBackgroundUrl(null);
    setBgSyncProgress(null);
  }, []);

  const updateRoomMeta = useCallback(
    (patch: RoomMetaPatch) => {
      const rs = roomStateRef.current;
      const client = clientRef.current;
      if (rs && client && client.getStatus() === 'connected') {
        if (rs.hostId !== rs.selfId) {
          notify('仅房主可修改房间标题、公告和共享底图');
          return;
        }
        client.send({ type: 'room:update_meta', patch });
      } else {
        // Local preview mode when not in a room
        const next = sanitizeRoomMeta(roomMetaRef.current, patch);
        applyResolvedMeta(next);
      }
    },
    [applyResolvedMeta, notify],
  );

  const uploadRoomBackground = useCallback(
    async (file: File | null, fit?: BackgroundFit) => {
      if (!file) return;
      const rs = roomStateRef.current;
      if (rs && rs.hostId !== rs.selfId) {
        notify('仅房主可修改共享底图');
        return;
      }
      if (file.size > MAX_BACKGROUND_BYTES) {
        notify(`底图超过 10MB 上限（当前 ${(file.size / 1024 / 1024).toFixed(2)}MB），请换一张较小的图片`);
        return;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const hash = await sha256Hex(dataUrl);
        const asset: AssetPayload = {
          hash,
          kind: 'background',
          mimeType: file.type || 'image/*',
          dataUrl,
        };
        assetCacheRef.current.set(hash, asset);

        const client = clientRef.current;
        if (rs && client && client.getStatus() === 'connected') {
          client.send({ type: 'asset:upload', asset });
          client.send({
            type: 'room:update_meta',
            patch: {
              backgroundHash: hash,
              ...(fit ? { backgroundFit: fit } : {}),
            },
          });
          notify('原图底图已更新并同步给全员');
        } else {
          const next = sanitizeRoomMeta(roomMetaRef.current, {
            backgroundHash: hash,
            ...(fit ? { backgroundFit: fit } : {}),
          });
          applyResolvedMeta(next);
          notify('已切换本地预览底图');
        }
      } catch {
        notify('读取底图文件失败，请重试');
      }
    },
    [applyResolvedMeta, notify],
  );

  const setRoomBackgroundByUrl = useCallback(
    (rawUrl: string, fit?: BackgroundFit) => {
      const trimmed = rawUrl.trim();
      if (!isValidImageUrl(trimmed)) {
        notify('请输入有效的 http:// 或 https:// 图片链接');
        return false;
      }
      updateRoomMeta({
        backgroundUrl: trimmed,
        ...(fit ? { backgroundFit: fit } : {}),
      });
      notify('已设置在线底图并同步给全员');

      // Background best-effort host-side capture so teammates who cannot reach origin/CDN
      // can still pull the image via WSS room relay automatically
      const rs = roomStateRef.current;
      const client = clientRef.current;
      if (rs && rs.hostId === rs.selfId && client && client.getStatus() === 'connected') {
        void (async () => {
          const relayHash = await getUrlRelayAssetHash(trimmed);
          if (assetCacheRef.current.has(relayHash)) return;
          const fetched = await fetchExternalImageAsDataUrl(trimmed, MAX_BACKGROUND_BYTES);
          if (!fetched) return;
          const asset: AssetPayload = {
            hash: relayHash,
            kind: 'background',
            mimeType: fetched.mimeType,
            dataUrl: fetched.dataUrl,
          };
          assetCacheRef.current.set(relayHash, asset);
          if (clientRef.current?.getStatus() === 'connected') {
            clientRef.current.send({ type: 'asset:upload', asset });
          }
        })();
      }
      return true;
    },
    [notify, updateRoomMeta],
  );

  const requestBackgroundRelayFallback = useCallback(
    async (rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (!trimmed || trimmed.startsWith('data:')) return;
      const relayHash = await getUrlRelayAssetHash(trimmed);
      const cached = assetCacheRef.current.get(relayHash);
      if (cached) {
        setSharedBackgroundUrl(cached.dataUrl);
        return;
      }

      const client = clientRef.current;
      if (roomStateRef.current && client && client.getStatus() === 'connected') {
        pendingUrlRelayHashRef.current = relayHash;
        requestedAssetsRef.current.delete(relayHash);
        requestAssetIfMissing(relayHash);
        if (urlRelayTimeoutRef.current) clearTimeout(urlRelayTimeoutRef.current);
        urlRelayTimeoutRef.current = setTimeout(() => {
          if (pendingUrlRelayHashRef.current === relayHash) {
            pendingUrlRelayHashRef.current = null;
            notify('该底图外链无法访问，建议房主直接复制图片后按 Ctrl+V 粘贴或上传原图');
          }
        }, 5500);
      } else {
        notify('该底图外链无法加载，建议复制图片后按 Ctrl+V 粘贴或上传本地原图');
      }
    },
    [notify, requestAssetIfMissing],
  );

  const clearRoomBackground = useCallback(() => {
    updateRoomMeta({ backgroundUrl: null, backgroundHash: null });
    notify('已清除共享底图');
  }, [notify, updateRoomMeta]);

  const sendPing = useCallback(
    (pingDef: PingDefinition, x: number, y: number) => {
      const client = clientRef.current;
      const cur = settingsRef.current;

      if (pingDef.customIconHash && pingDef.customIconDataUrl) {
        const asset: AssetPayload = {
          hash: pingDef.customIconHash,
          kind: 'icon',
          mimeType: 'image/*',
          dataUrl: pingDef.customIconDataUrl,
        };
        assetCacheRef.current.set(asset.hash, asset);
        if (client?.getStatus() === 'connected') {
          client.send({ type: 'asset:upload', asset });
        }
      }
      if (pingDef.customSoundHash && pingDef.customSoundDataUrl) {
        const asset: AssetPayload = {
          hash: pingDef.customSoundHash,
          kind: 'sound',
          mimeType: 'audio/*',
          dataUrl: pingDef.customSoundDataUrl,
        };
        assetCacheRef.current.set(asset.hash, asset);
        if (client?.getStatus() === 'connected') {
          client.send({ type: 'asset:upload', asset });
        }
      }

      if (client && client.getStatus() === 'connected' && roomState) {
        client.send({
          type: 'ping:send',
          x,
          y,
          pingId: pingDef.id,
          label: pingDef.label,
          color: pingDef.color,
          builtinIcon: pingDef.builtinIcon,
          builtinSound: pingDef.builtinSound,
          customIconHash: pingDef.customIconHash,
          customSoundHash: pingDef.customSoundHash,
        });
      } else {
        const localPing: PingEventPayload = {
          eventId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          roomId: 'local',
          senderId: 'self',
          senderName: cur.nickname || '我',
          senderColor: cur.color || '#38BDF8',
          x,
          y,
          pingId: pingDef.id,
          label: pingDef.label,
          color: pingDef.color,
          builtinIcon: pingDef.builtinIcon,
          builtinSound: pingDef.builtinSound,
          customIconHash: pingDef.customIconHash,
          customSoundHash: pingDef.customSoundHash,
          timestamp: Date.now(),
        };
        if (pingDef.customSoundDataUrl) {
          soundEngine.playCustomAudio(pingDef.customSoundDataUrl, cur.volume);
        } else {
          soundEngine.playBuiltin(pingDef.builtinSound || 'missing', cur.volume);
        }
        optionsRef.current.onIncomingPing?.(localPing, pingDef.customIconDataUrl);
      }
    },
    [roomState],
  );

  const sendChat = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    clientRef.current?.send({ type: 'chat:send', text: trimmed });
  }, []);

  const toggleMuteMember = useCallback(
    (memberId: string) => {
      const cur = settingsRef.current.mutedMemberIds;
      const next = cur.includes(memberId)
        ? cur.filter((id) => id !== memberId)
        : [...cur, memberId];
      updateSettings({ mutedMemberIds: next });
    },
    [updateSettings],
  );

  const changePings = useCallback(
    (pings: PingDefinition[]) => {
      updateSettings({ pings });
      uploadLocalAssetsToRoom(pings);
    },
    [updateSettings, uploadLocalAssetsToRoom],
  );

  return {
    settings,
    settingsLoaded,
    updateSettings,
    status,
    roomState,
    roomMeta,
    isHost,
    sharedBackgroundUrl,
    bgSyncProgress,
    activeMode,
    activePassword,
    messages,
    toast,
    notify,
    connectRoom,
    disconnect,
    updateRoomMeta,
    uploadRoomBackground,
    setRoomBackgroundByUrl,
    requestBackgroundRelayFallback,
    clearRoomBackground,
    sendPing,
    sendChat,
    toggleMuteMember,
    changePings,
  };
}
