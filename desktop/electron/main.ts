import os from 'os';
import path from 'path';
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  Tray,
} from 'electron';
import { PingSyncServer } from '@pingsync/server';
import { LocalStore } from './localStore';

interface HotkeyConfig {
  wheel: string;
  quickChat: string;
  toggleDnd: string;
  slots: string[];
}

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL || process.argv.includes('--dev'));
const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5174';

let dashboardWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let targetDisplayId: number | null = null;

const store = new LocalStore();
const localServer = new PingSyncServer();
let localServerRunning = false;
let localServerPort = 3847;

function getLanUrls(port: number): string[] {
  const urls: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`ws://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

function getTargetDisplay(): Electron.Display {
  const all = screen.getAllDisplays();
  if (targetDisplayId !== null) {
    const found = all.find((d) => d.id === targetDisplayId);
    if (found) return found;
  }
  return screen.getPrimaryDisplay();
}

function positionOverlayToDisplay(): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const display = getTargetDisplay();
  overlayWindow.setBounds(display.bounds);
}

function getNormalizedCursorOnTargetDisplay(): {
  x: number;
  y: number;
  screenX: number;
  screenY: number;
} {
  const cursor = screen.getCursorScreenPoint();
  const display = getTargetDisplay();
  const { x: bx, y: by, width, height } = display.bounds;
  const relX = cursor.x - bx;
  const relY = cursor.y - by;
  const normX = Math.max(0, Math.min(1, relX / Math.max(1, width)));
  const normY = Math.max(0, Math.min(1, relY / Math.max(1, height)));
  return {
    x: normX,
    y: normY,
    screenX: Math.max(0, Math.min(width, relX)),
    screenY: Math.max(0, Math.min(height, relY)),
  };
}

function setOverlayInteractive(interactive: boolean): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  if (interactive) {
    overlayWindow.setIgnoreMouseEvents(false);
    overlayWindow.setFocusable(true);
    overlayWindow.show();
    overlayWindow.focus();
  } else {
    overlayWindow.setIgnoreMouseEvents(true, { forward: true });
    overlayWindow.blur();
    overlayWindow.setFocusable(false);
  }
}

function registerHotkeys(config: HotkeyConfig): { ok: boolean; failed: string[] } {
  globalShortcut.unregisterAll();
  const failed: string[] = [];

  const safeRegister = (accel: string, handler: () => void) => {
    const clean = (accel || '').trim();
    if (!clean) return;
    try {
      const ok = globalShortcut.register(clean, handler);
      if (!ok) failed.push(clean);
    } catch {
      failed.push(clean);
    }
  };

  safeRegister(config.wheel, () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    const pos = getNormalizedCursorOnTargetDisplay();
    setOverlayInteractive(true);
    overlayWindow.webContents.send('overlay:openWheel', pos);
  });

  safeRegister(config.quickChat, () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    setOverlayInteractive(true);
    overlayWindow.webContents.send('overlay:openQuickChat');
  });

  safeRegister(config.toggleDnd, () => {
    dashboardWindow?.webContents.send('dashboard:toggleDnd');
  });

  (config.slots || []).slice(0, 6).forEach((accel, slotIndex) => {
    safeRegister(accel, () => {
      const pos = getNormalizedCursorOnTargetDisplay();
      dashboardWindow?.webContents.send('dashboard:directPing', {
        slotIndex,
        x: pos.x,
        y: pos.y,
      });
    });
  });

  return { ok: failed.length === 0, failed };
}

function createTray(): void {
  // Create a crisp 16x16 gold-ring tray icon via inline SVG data URL
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="13" fill="#0e1628" stroke="#f5c451" stroke-width="3"/><circle cx="16" cy="16" r="5" fill="#38bdf8"/></svg>`;
  const icon = nativeImage.createFromDataURL(
    `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
  );
  tray = new Tray(icon);
  tray.setToolTip('PingSync — 联机打信号覆盖层');
  const menu = Menu.buildFromTemplate([
    {
      label: '打开控制台',
      click: () => {
        dashboardWindow?.show();
        dashboardWindow?.focus();
      },
    },
    {
      label: '切换免打扰',
      click: () => {
        dashboardWindow?.webContents.send('dashboard:toggleDnd');
      },
    },
    { type: 'separator' },
    {
      label: '退出 PingSync',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    dashboardWindow?.show();
    dashboardWindow?.focus();
  });
}

function createWindows(): void {
  const preloadPath = path.join(__dirname, 'preload.js');

  dashboardWindow = new BrowserWindow({
    width: 1060,
    height: 700,
    minWidth: 820,
    minHeight: 560,
    title: 'PingSync 控制台',
    backgroundColor: '#070b14',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  dashboardWindow.setMenuBarVisibility(false);

  dashboardWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      dashboardWindow?.hide();
    }
  });

  const display = getTargetDisplay();
  overlayWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    focusable: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });

  if (isDev) {
    void dashboardWindow.loadURL(`${DEV_URL}/index.html`);
    void overlayWindow.loadURL(`${DEV_URL}/overlay.html`);
  } else {
    void dashboardWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    void overlayWindow.loadFile(path.join(__dirname, '../dist/overlay.html'));
  }
}

function setupIpc(): void {
  ipcMain.handle('settings:load', () => store.load());
  ipcMain.handle('settings:save', (_e, data) => {
    store.save(data);
  });

  ipcMain.handle('displays:list', () => {
    const primaryId = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, idx) => ({
      id: d.id,
      label: d.label || `显示器 ${idx + 1}`,
      width: d.bounds.width,
      height: d.bounds.height,
      isPrimary: d.id === primaryId,
    }));
  });

  ipcMain.handle('displays:select', (_e, id: number | null) => {
    targetDisplayId = id;
    positionOverlayToDisplay();
  });

  ipcMain.handle('hotkeys:update', (_e, config: HotkeyConfig) => {
    return registerHotkeys(config);
  });

  ipcMain.handle('localServer:status', () => ({
    running: localServerRunning,
    port: localServerPort,
    urls: localServerRunning ? getLanUrls(localServerPort) : [],
  }));

  ipcMain.handle('localServer:start', async (_e, port = 3847) => {
    if (!localServerRunning) {
      const started = await localServer.start({ host: '0.0.0.0', port });
      localServerRunning = true;
      localServerPort = started.port;
    }
    return {
      running: localServerRunning,
      port: localServerPort,
      urls: getLanUrls(localServerPort),
    };
  });

  ipcMain.handle('localServer:stop', async () => {
    if (localServerRunning) {
      await localServer.stop();
      localServerRunning = false;
    }
    return {
      running: false,
      port: localServerPort,
      urls: [],
    };
  });

  // Dashboard -> Overlay forwarding
  ipcMain.on('overlay:ping', (_e, payload) => {
    overlayWindow?.webContents.send('overlay:ping', payload);
  });
  ipcMain.on('overlay:chat', (_e, msg) => {
    overlayWindow?.webContents.send('overlay:chat', msg);
  });
  ipcMain.on('overlay:settings', (_e, settings) => {
    overlayWindow?.webContents.send('overlay:settings', settings);
  });
  ipcMain.on('overlay:interactive', (_e, interactive: boolean) => {
    setOverlayInteractive(interactive);
  });

  // Overlay -> Dashboard forwarding
  ipcMain.on('overlay:emitPing', (_e, payload) => {
    dashboardWindow?.webContents.send('dashboard:overlayEmitPing', payload);
  });
  ipcMain.on('overlay:emitChat', (_e, text: string) => {
    dashboardWindow?.webContents.send('dashboard:overlayEmitChat', text);
  });
}

app.whenReady().then(() => {
  setupIpc();
  createWindows();
  createTray();

  screen.on('display-metrics-changed', positionOverlayToDisplay);
  screen.on('display-added', positionOverlayToDisplay);
  screen.on('display-removed', positionOverlayToDisplay);

  app.on('activate', () => {
    dashboardWindow?.show();
  });
});

app.on('before-quit', async () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  if (localServerRunning) {
    await localServer.stop();
    localServerRunning = false;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
