import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  MessageSquare,
  Radio,
  Settings,
  Sparkles,
  Users,
  VolumeX,
} from 'lucide-react';
import { usePingSyncSession } from '../hooks/usePingSyncSession';
import { RoomPanel } from '../components/RoomPanel';
import { ChatPanel } from '../components/ChatPanel';
import { PingManager } from '../components/PingManager';
import { SettingsPanel } from '../components/SettingsPanel';
import { ShareGuidePanel } from '../components/ShareGuidePanel';
import type { DisplayOption, LocalHostStatus } from '../types';

type TabKey = 'room' | 'chat' | 'pings' | 'guide' | 'settings';

export const DashboardApp: React.FC = () => {
  const [tab, setTab] = useState<TabKey>('room');
  const [displays, setDisplays] = useState<DisplayOption[]>([]);
  const [localHostStatus, setLocalHostStatus] = useState<LocalHostStatus>({
    running: false,
    port: 3847,
    urls: [],
  });

  const session = usePingSyncSession({
    onIncomingPing: (ping, iconDataUrl) => {
      window.pingSync?.sendPingToOverlay(ping, iconDataUrl);
    },
    onIncomingChat: (message) => {
      window.pingSync?.sendChatToOverlay(message);
    },
  });

  // Sync settings to overlay whenever changed
  useEffect(() => {
    if (!session.settingsLoaded) return;
    window.pingSync?.syncSettingsToOverlay(session.settings);
  }, [session.settings, session.settingsLoaded]);

  // Initial Electron queries (displays, local host status, hotkeys)
  useEffect(() => {
    const bridge = window.pingSync;
    if (!bridge) return;
    void bridge.getDisplays().then(setDisplays);
    void bridge.getLocalServerStatus().then(setLocalHostStatus);
  }, []);

  useEffect(() => {
    const bridge = window.pingSync;
    if (!bridge || !session.settingsLoaded) return;
    void bridge.updateHotkeys(session.settings.hotkeys);
    void bridge.setTargetDisplay(session.settings.targetDisplayId);
  }, [session.settingsLoaded]);

  // Listen to global hotkey triggers & overlay actions
  useEffect(() => {
    const bridge = window.pingSync;
    if (!bridge) return;

    const unsubDirect = bridge.onDirectPing(({ slotIndex, x, y }) => {
      const pingDef = session.settings.pings[slotIndex];
      if (pingDef) {
        session.sendPing(pingDef, x, y);
      }
    });

    const unsubOverlayPing = bridge.onOverlayEmitPing(({ pingId, x, y }) => {
      const pingDef = session.settings.pings.find((p) => p.id === pingId);
      if (pingDef) {
        session.sendPing(pingDef, x, y);
      }
    });

    const unsubOverlayChat = bridge.onOverlayEmitChat((text) => {
      session.sendChat(text);
    });

    const unsubDnd = bridge.onToggleDnd(() => {
      session.updateSettings({ dnd: !session.settings.dnd });
      session.notify(!session.settings.dnd ? '已开启免打扰模式' : '已关闭免打扰模式');
    });

    return () => {
      unsubDirect();
      unsubOverlayPing();
      unsubOverlayChat();
      unsubDnd();
    };
  }, [session]);

  const handleStartLocalHost = async () => {
    if (!window.pingSync) return;
    try {
      const st = await window.pingSync.startLocalServer(3847);
      setLocalHostStatus(st);
      session.notify(`本机开房服务已启动（端口 ${st.port}）`);
    } catch {
      session.notify('启动本机服务失败，请检查端口 3847 是否被占用');
    }
  };

  const handleStopLocalHost = async () => {
    if (!window.pingSync) return;
    const st = await window.pingSync.stopLocalServer();
    setLocalHostStatus(st);
    session.notify('已停止本机开房服务');
  };

  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', overflow: 'hidden' }}>
      {/* Left Navigation Rail */}
      <nav
        style={{
          width: 196,
          background: 'var(--bg-panel)',
          borderRight: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          padding: 14,
          gap: 8,
        }}
      >
        <div style={{ padding: '4px 6px 12px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--gold)', letterSpacing: 0.6 }}>
            {session.roomMeta.title || 'PingSync'}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            {session.roomMeta.announcement || 'LOL 联机屏幕信号覆盖层'}
          </div>
        </div>

        {(
          [
            ['room', '联机房间', Users],
            ['chat', '房间聊天室', MessageSquare],
            ['pings', '自定义信号', Sparkles],
            ['guide', '联机与分发指南', BookOpen],
            ['settings', '快捷键与设置', Settings],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            className={`btn ${tab === key ? 'btn-primary' : ''}`}
            onClick={() => setTab(key)}
            style={{ justifyContent: 'flex-start', padding: '10px 12px' }}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}

        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="card" style={{ padding: 10, fontSize: 11.5, color: 'var(--text-muted)' }}>
            <div style={{ color: '#e2e8f0', fontWeight: 700, marginBottom: 4 }}>
              <Radio size={12} style={{ verticalAlign: -2, marginRight: 4, color: 'var(--cyan)' }} />
              全局快捷键
            </div>
            <div>轮盘：<b>{session.settings.hotkeys.wheel}</b></div>
            <div>直发：<b>Alt+1 ~ 6</b></div>
            <div>快聊：<b>{session.settings.hotkeys.quickChat}</b></div>
          </div>

          {session.settings.dnd && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => session.updateSettings({ dnd: false })}
            >
              <VolumeX size={13} /> 免打扰中（点击恢复）
            </button>
          )}
        </div>
      </nav>

      {/* Main Content */}
      <main style={{ flex: 1, overflowY: 'auto', padding: 18, position: 'relative' }}>
        {tab === 'room' && (
          <div style={{ maxWidth: 680, margin: '0 auto' }}>
            <RoomPanel
              settings={session.settings}
              onUpdateSettings={session.updateSettings}
              status={session.status}
              roomState={session.roomState}
              roomMeta={session.roomMeta}
              isHost={session.isHost}
              hasSharedBackground={Boolean(session.sharedBackgroundUrl)}
              activeMode={session.activeMode}
              activePassword={session.activePassword}
              localHostStatus={localHostStatus}
              onStartLocalHost={handleStartLocalHost}
              onStopLocalHost={handleStopLocalHost}
              onConnectRoom={session.connectRoom}
              onDisconnect={session.disconnect}
              onUpdateRoomMeta={session.updateRoomMeta}
              onUploadRoomBackground={session.uploadRoomBackground}
              onSetRoomBackgroundByUrl={session.setRoomBackgroundByUrl}
              onClearRoomBackground={session.clearRoomBackground}
              onNotify={session.notify}
            />
          </div>
        )}

        {tab === 'chat' && (
          <div style={{ maxWidth: 780, margin: '0 auto', height: '100%' }}>
            <ChatPanel
              roomState={session.roomState}
              messages={session.messages}
              mutedMemberIds={session.settings.mutedMemberIds}
              onToggleMuteMember={session.toggleMuteMember}
              onSendChat={session.sendChat}
            />
          </div>
        )}

        {tab === 'pings' && (
          <div style={{ maxWidth: 780, margin: '0 auto' }}>
            <PingManager
              pings={session.settings.pings}
              volume={session.settings.volume}
              onChangePings={session.changePings}
              onTestPing={(p) => session.sendPing(p, 0.5, 0.5)}
              onNotify={session.notify}
            />
          </div>
        )}

        {tab === 'guide' && (
          <div style={{ maxWidth: 760, margin: '0 auto' }}>
            <ShareGuidePanel />
          </div>
        )}

        {tab === 'settings' && (
          <div style={{ maxWidth: 680, margin: '0 auto' }}>
            <SettingsPanel
              settings={session.settings}
              displays={displays}
              onUpdateSettings={session.updateSettings}
              onApplyHotkeys={(hk) => {
                void window.pingSync?.updateHotkeys(hk).then((res) => {
                  if (res && !res.ok && res.failed.length > 0) {
                    session.notify(`部分快捷键注册失败（可能被占用）：${res.failed.join(', ')}`);
                  }
                });
              }}
              onSelectDisplay={(id) => {
                void window.pingSync?.setTargetDisplay(id);
              }}
            />
          </div>
        )}

        {session.toast && (
          <div
            style={{
              position: 'fixed',
              bottom: 20,
              right: 24,
              background: 'rgba(14, 22, 40, 0.96)',
              border: '1px solid var(--border-gold)',
              color: '#fef08a',
              padding: '9px 16px',
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 600,
              boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
              zIndex: 90,
            }}
          >
            {session.toast}
          </div>
        )}
      </main>
    </div>
  );
};
