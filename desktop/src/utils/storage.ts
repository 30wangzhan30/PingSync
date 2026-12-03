import { AVATAR_COLORS, DEFAULT_PINGS } from '@pingsync/shared';
import type { AppSettings } from '../types';

const STORAGE_KEY = 'pingsync_settings_v1';

export function createDefaultSettings(): AppSettings {
  const randomColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
  const randomNum = Math.floor(100 + Math.random() * 900);
  const defaultShareUrl =
    typeof window !== 'undefined' && window.location.protocol.startsWith('http')
      ? `${window.location.origin}${window.location.pathname}`
      : '';

  return {
    nickname: `召唤师${randomNum}`,
    color: randomColor,
    lastMode: 'p2p',
    lastServerUrl: 'ws://localhost:3847',
    lastRoomId: '',
    webShareBaseUrl: defaultShareUrl,
    volume: 0.8,
    pingScale: 1.0,
    pingDurationMs: 2600,
    dnd: false,
    showChatHud: true,
    targetDisplayId: null,
    hotkeys: {
      wheel: 'Alt+G',
      quickChat: 'Alt+Enter',
      toggleDnd: 'Alt+Shift+M',
      slots: ['Alt+1', 'Alt+2', 'Alt+3', 'Alt+4', 'Alt+5', 'Alt+6'],
    },
    pings: DEFAULT_PINGS.map((p) => ({ ...p })),
    mutedMemberIds: [],
  };
}

export async function loadAppSettings(): Promise<AppSettings> {
  const defaults = createDefaultSettings();
  try {
    if (window.pingSync?.isElectron) {
      const saved = await window.pingSync.loadSettings();
      if (saved) {
        return mergeSettings(defaults, saved);
      }
      return defaults;
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    return mergeSettings(defaults, JSON.parse(raw) as Partial<AppSettings>);
  } catch {
    return defaults;
  }
}

export async function saveAppSettings(settings: AppSettings): Promise<void> {
  try {
    if (window.pingSync?.isElectron) {
      await window.pingSync.saveSettings(settings);
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Fallback if localStorage quota exceeded by large custom assets:
    // Save settings without inline dataUrls if needed
    try {
      const slim: AppSettings = {
        ...settings,
        pings: settings.pings.map((p) => ({
          ...p,
          customIconDataUrl: p.customIconDataUrl && p.customIconDataUrl.length < 400_000 ? p.customIconDataUrl : undefined,
          customSoundDataUrl: p.customSoundDataUrl && p.customSoundDataUrl.length < 400_000 ? p.customSoundDataUrl : undefined,
        })),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
    } catch {
      // ignore
    }
  }
}

function mergeSettings(defaults: AppSettings, saved: Partial<AppSettings>): AppSettings {
  return {
    ...defaults,
    ...saved,
    hotkeys: {
      ...defaults.hotkeys,
      ...(saved.hotkeys || {}),
      slots:
        Array.isArray(saved.hotkeys?.slots) && saved.hotkeys.slots.length > 0
          ? saved.hotkeys.slots
          : defaults.hotkeys.slots,
    },
    pings:
      Array.isArray(saved.pings) && saved.pings.length > 0
        ? saved.pings
        : defaults.pings,
    mutedMemberIds: Array.isArray(saved.mutedMemberIds) ? saved.mutedMemberIds : [],
  };
}
