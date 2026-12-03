import type { ConnectionMode, PingDefinition, PingEventPayload, ChatMessagePayload } from '@pingsync/shared';

export interface AppSettings {
  nickname: string;
  color: string;
  lastMode: ConnectionMode;
  lastServerUrl: string;
  lastRoomId: string;
  webShareBaseUrl: string;
  volume: number; // 0 ~ 1
  pingScale: number; // 0.6 ~ 1.6
  pingDurationMs: number; // 1500 ~ 5000
  dnd: boolean;
  showChatHud: boolean;
  targetDisplayId: number | null;
  hotkeys: {
    wheel: string;
    quickChat: string;
    toggleDnd: string;
    slots: string[]; // up to 6 quick ping hotkeys
  };
  pings: PingDefinition[];
  mutedMemberIds: string[];
}

export interface DisplayOption {
  id: number;
  label: string;
  width: number;
  height: number;
  isPrimary: boolean;
}

export interface LocalHostStatus {
  running: boolean;
  port: number;
  urls: string[];
}

export interface WheelTriggerPayload {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  screenX: number; // px relative to overlay window
  screenY: number; // px relative to overlay window
}

export interface DirectPingTriggerPayload {
  slotIndex: number;
  x: number;
  y: number;
}

export interface ElectronPingSyncBridge {
  isElectron: true;
  loadSettings: () => Promise<Partial<AppSettings> | null>;
  saveSettings: (settings: AppSettings) => Promise<void>;
  getDisplays: () => Promise<DisplayOption[]>;
  setTargetDisplay: (displayId: number | null) => Promise<void>;
  updateHotkeys: (hotkeys: AppSettings['hotkeys']) => Promise<{ ok: boolean; failed: string[] }>;
  startLocalServer: (port?: number) => Promise<LocalHostStatus>;
  stopLocalServer: () => Promise<LocalHostStatus>;
  getLocalServerStatus: () => Promise<LocalHostStatus>;

  // Dashboard <-> Overlay IPC
  sendPingToOverlay: (ping: PingEventPayload, iconDataUrl?: string) => void;
  sendChatToOverlay: (message: ChatMessagePayload) => void;
  syncSettingsToOverlay: (settings: AppSettings) => void;
  setOverlayInteractive: (interactive: boolean) => void;
  overlayEmitPing: (payload: { pingId: string; x: number; y: number }) => void;
  overlayEmitChat: (text: string) => void;

  // Event listeners
  onOverlayPing: (cb: (data: { ping: PingEventPayload; iconDataUrl?: string }) => void) => () => void;
  onOverlayChat: (cb: (message: ChatMessagePayload) => void) => () => void;
  onOverlaySettings: (cb: (settings: AppSettings) => void) => () => void;
  onOpenWheel: (cb: (payload: WheelTriggerPayload) => void) => () => void;
  onDirectPing: (cb: (payload: DirectPingTriggerPayload) => void) => () => void;
  onOpenQuickChat: (cb: () => void) => () => void;
  onToggleDnd: (cb: () => void) => () => void;
  onOverlayEmitPing: (cb: (payload: { pingId: string; x: number; y: number }) => void) => () => void;
  onOverlayEmitChat: (cb: (text: string) => void) => () => void;
}

declare global {
  interface Window {
    pingSync?: ElectronPingSyncBridge;
  }
}
