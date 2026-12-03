import { contextBridge, ipcRenderer } from 'electron';

function subscribe(channel: string, cb: (...args: unknown[]) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => cb(...args);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

contextBridge.exposeInMainWorld('pingSync', {
  isElectron: true,
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (settings: unknown) => ipcRenderer.invoke('settings:save', settings),
  getDisplays: () => ipcRenderer.invoke('displays:list'),
  setTargetDisplay: (displayId: number | null) => ipcRenderer.invoke('displays:select', displayId),
  updateHotkeys: (hotkeys: unknown) => ipcRenderer.invoke('hotkeys:update', hotkeys),
  startLocalServer: (port?: number) => ipcRenderer.invoke('localServer:start', port),
  stopLocalServer: () => ipcRenderer.invoke('localServer:stop'),
  getLocalServerStatus: () => ipcRenderer.invoke('localServer:status'),

  sendPingToOverlay: (ping: unknown, iconDataUrl?: string) =>
    ipcRenderer.send('overlay:ping', { ping, iconDataUrl }),
  sendChatToOverlay: (message: unknown) => ipcRenderer.send('overlay:chat', message),
  syncSettingsToOverlay: (settings: unknown) => ipcRenderer.send('overlay:settings', settings),
  setOverlayInteractive: (interactive: boolean) =>
    ipcRenderer.send('overlay:interactive', interactive),
  overlayEmitPing: (payload: unknown) => ipcRenderer.send('overlay:emitPing', payload),
  overlayEmitChat: (text: string) => ipcRenderer.send('overlay:emitChat', text),

  onOverlayPing: (cb: (data: unknown) => void) => subscribe('overlay:ping', cb),
  onOverlayChat: (cb: (msg: unknown) => void) => subscribe('overlay:chat', cb),
  onOverlaySettings: (cb: (settings: unknown) => void) => subscribe('overlay:settings', cb),
  onOpenWheel: (cb: (payload: unknown) => void) => subscribe('overlay:openWheel', cb),
  onDirectPing: (cb: (payload: unknown) => void) => subscribe('dashboard:directPing', cb),
  onOpenQuickChat: (cb: () => void) => subscribe('overlay:openQuickChat', cb),
  onToggleDnd: (cb: () => void) => subscribe('dashboard:toggleDnd', cb),
  onOverlayEmitPing: (cb: (payload: unknown) => void) => subscribe('dashboard:overlayEmitPing', cb),
  onOverlayEmitChat: (cb: (text: unknown) => void) => subscribe('dashboard:overlayEmitChat', cb),
});
