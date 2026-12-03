import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AssetPayload,
  ChatMessagePayload,
  ConnectionMode,
  PingDefinition,
  PingEventPayload,
  RoomStatePayload,
} from '@pingsync/shared';
import type { AppSettings } from '../types';
import { createDefaultSettings, loadAppSettings, saveAppSettings } from '../utils/storage';
import { RoomClient, TransportStatus } from '../utils/transport';
import { soundEngine } from '../utils/soundEngine';

export interface UsePingSyncSessionOptions {
  onIncomingPing?: (ping: PingEventPayload, iconDataUrl?: string) => void;
  onIncomingChat?: (message: ChatMessagePayload) => void;
}

export function usePingSyncSession(options: UsePingSyncSessionOptions = {}) {
  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [status, setStatus] = useState<TransportStatus>('disconnected');
  const [roomState, setRoomState] = useState<RoomStatePayload | null>(null);
  const [activeMode, setActiveMode] = useState<ConnectionMode | null>(null);
  const [activePassword, setActivePassword] = useState('');
  const [messages, setMessages] = useState<ChatMessagePayload[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Asset cache: hash -> AssetPayload
  const assetCacheRef = useRef<Map<string, AssetPayload>>(new Map());
  const requestedAssetsRef = useRef<Set<string>>(new Set());
  const pendingSoundPlayRef = useRef<Map<string, number>>(new Map());
  const clientRef = useRef<RoomClient | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      // Seed local asset cache with user's own custom icons/sounds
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

  // Initialize RoomClient once
  useEffect(() => {
    const client = new RoomClient({
      onStatusChange: (s) => setStatus(s),
      onRoomState: (state) => {
        setRoomState(state);
        if (state) {
          // Upload local custom assets and prefetch room's available assets
          uploadLocalAssetsToRoom(settingsRef.current.pings);
          for (const hash of state.availableAssets) {
            requestAssetIfMissing(hash);
          }
        }
      },
      onPing: (ping) => {
        const cur = settingsRef.current;
        if (cur.dnd) return;
        if (cur.mutedMemberIds.includes(ping.senderId)) return;

        // Ensure custom assets are fetched
        if (ping.customIconHash) requestAssetIfMissing(ping.customIconHash);
        if (ping.customSoundHash) requestAssetIfMissing(ping.customSoundHash);

        const iconDataUrl = ping.customIconHash
          ? assetCacheRef.current.get(ping.customIconHash)?.dataUrl
          : undefined;

        // Play audio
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
  }, [notify, requestAssetIfMissing, uploadLocalAssetsToRoom]);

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
  }, []);

  const sendPing = useCallback(
    (pingDef: PingDefinition, x: number, y: number) => {
      const client = clientRef.current;
      const cur = settingsRef.current;

      // Ensure local custom assets are cached & uploaded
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
        // Local preview ping even when not in a room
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
    activeMode,
    activePassword,
    messages,
    toast,
    notify,
    connectRoom,
    disconnect,
    sendPing,
    sendChat,
    toggleMuteMember,
    changePings,
  };
}
