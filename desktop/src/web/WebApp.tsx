import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Image as ImageIcon,
  Maximize2,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Settings,
  Sparkles,
  Users,
  VolumeX,
} from 'lucide-react';
import { decodeInviteCode, PingDefinition } from '@pingsync/shared';
import { usePingSyncSession } from '../hooks/usePingSyncSession';
import { ActivePingItem, PingMarker } from '../components/PingMarker';
import { PingWheel } from '../components/PingWheel';
import { RoomPanel } from '../components/RoomPanel';
import { ChatPanel } from '../components/ChatPanel';
import { PingManager } from '../components/PingManager';
import { SettingsPanel } from '../components/SettingsPanel';
import { ShareGuidePanel } from '../components/ShareGuidePanel';
import { readFileAsDataUrl } from '../utils/hash';

type SidebarTab = 'room' | 'chat' | 'pings' | 'guide' | 'settings';

export const WebApp: React.FC = () => {
  const [activePings, setActivePings] = useState<ActivePingItem[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [tab, setTab] = useState<SidebarTab>('room');
  const [stageBgUrl, setStageBgUrl] = useState<string | null>(null);
  const [wheel, setWheel] = useState<{
    x: number;
    y: number;
    screenX: number;
    screenY: number;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const mousePosRef = useRef<{ x: number; y: number; clientX: number; clientY: number }>({
    x: 0.5,
    y: 0.5,
    clientX: 400,
    clientY: 300,
  });
  const autoJoinedRef = useRef(false);

  const session = usePingSyncSession({
    onIncomingPing: (ping, iconDataUrl) => {
      const item: ActivePingItem = { ping, iconDataUrl };
      setActivePings((prev) => [...prev.slice(-24), item]);
      setTimeout(() => {
        setActivePings((prev) => prev.filter((p) => p.ping.eventId !== ping.eventId));
      }, session.settings.pingDurationMs + 200);
    },
  });

  // Auto-join from GitHub Pages invite link (?mode=p2p&room=XXXXXX&pwd=...)
  useEffect(() => {
    if (!session.settingsLoaded || autoJoinedRef.current) return;
    const invite = decodeInviteCode(window.location.href);
    if (!invite) return;
    autoJoinedRef.current = true;
    session.notify(`正在通过邀请链接加入房间 ${invite.roomId}...`);
    void session.connectRoom({
      mode: invite.mode,
      action: 'join',
      roomId: invite.roomId,
      password: invite.password,
      serverUrl: invite.serverUrl,
    });
    setTab('chat');
  }, [session]);

  const getNormalizedCoords = useCallback((clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return { x: 0.5, y: 0.5 };
    }
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  }, []);

  // Keyboard shortcuts inside Web stage (G = wheel, 1..6 = direct ping)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (e.key.toLowerCase() === 'g') {
        e.preventDefault();
        const pos = mousePosRef.current;
        setWheel({
          x: pos.x,
          y: pos.y,
          screenX: pos.clientX,
          screenY: pos.clientY,
        });
        return;
      }

      const num = Number(e.key);
      if (num >= 1 && num <= Math.min(8, session.settings.pings.length)) {
        e.preventDefault();
        const pingDef = session.settings.pings[num - 1];
        const pos = mousePosRef.current;
        session.sendPing(pingDef, pos.x, pos.y);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session]);

  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const norm = getNormalizedCoords(e.clientX, e.clientY);
    mousePosRef.current = {
      x: norm.x,
      y: norm.y,
      clientX: e.clientX,
      clientY: e.clientY,
    };
  };

  const handleOpenWheelAt = (clientX: number, clientY: number) => {
    const norm = getNormalizedCoords(clientX, clientY);
    setWheel({
      x: norm.x,
      y: norm.y,
      screenX: clientX,
      screenY: clientY,
    });
  };

  const handleWheelSelect = (pingDef: PingDefinition) => {
    if (wheel) {
      session.sendPing(pingDef, wheel.x, wheel.y);
    }
    setWheel(null);
  };

  const handleUploadBg = async (file: File | null) => {
    if (!file) return;
    try {
      const url = await readFileAsDataUrl(file);
      setStageBgUrl(url);
      session.notify('已切换信号画布背景图');
    } catch {
      session.notify('背景图读取失败');
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  };

  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', overflow: 'hidden' }}>
      {/* Main interactive Ping Stage */}
      <div
        ref={stageRef}
        onMouseMove={handleStageMouseMove}
        onContextMenu={(e) => {
          e.preventDefault();
          handleOpenWheelAt(e.clientX, e.clientY);
        }}
        onDoubleClick={(e) => handleOpenWheelAt(e.clientX, e.clientY)}
        style={{
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          backgroundColor: '#070b14',
          backgroundImage: stageBgUrl
            ? `url(${stageBgUrl})`
            : 'radial-gradient(circle at 20% 20%, rgba(56,189,248,0.09), transparent 45%), radial-gradient(circle at 80% 80%, rgba(245,196,81,0.08), transparent 45%), linear-gradient(rgba(148,163,184,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.06) 1px, transparent 1px)',
          backgroundSize: stageBgUrl ? 'contain' : 'auto, auto, 44px 44px, 44px 44px',
          backgroundPosition: 'center',
          backgroundRepeat: stageBgUrl ? 'no-repeat' : 'repeat',
          cursor: 'crosshair',
        }}
      >
        {/* Top floating HUD bar */}
        <div
          style={{
            position: 'absolute',
            top: 14,
            left: 16,
            right: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            pointerEvents: 'none',
            zIndex: 20,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              background: 'rgba(14, 22, 40, 0.85)',
              backdropFilter: 'blur(8px)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: '7px 14px',
              pointerEvents: 'auto',
            }}
          >
            <span style={{ fontWeight: 800, fontSize: 15, color: 'var(--gold)', letterSpacing: 0.5 }}>
              PingSync
            </span>
            <span className={`badge ${session.roomState ? 'badge-online' : ''}`}>
              {session.roomState
                ? `房间 ${session.roomState.roomId} · ${session.roomState.members.length}人`
                : '本地预览（加入房间即可联机）'}
            </span>
            {session.settings.dnd && (
              <span className="badge" style={{ color: '#fda4af' }}>
                <VolumeX size={12} /> 免打扰中
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6, pointerEvents: 'auto' }}>
            <label className="btn btn-sm" style={{ background: 'rgba(14,22,40,0.85)' }}>
              <ImageIcon size={13} /> 换底图
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handleUploadBg(e.target.files?.[0] || null);
                  e.target.value = '';
                }}
              />
            </label>
            {stageBgUrl && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: 'rgba(14,22,40,0.85)' }}
                onClick={() => setStageBgUrl(null)}
              >
                清除底图
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'rgba(14,22,40,0.85)' }}
              onClick={toggleFullscreen}
              title="全屏画布"
            >
              <Maximize2 size={13} />
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'rgba(14,22,40,0.85)' }}
              onClick={() => setSidebarOpen((v) => !v)}
              title={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}
            >
              {sidebarOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            </button>
          </div>
        </div>

        {/* Center hint when empty */}
        {activePings.length === 0 && !stageBgUrl && (
          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
              textAlign: 'center',
              pointerEvents: 'none',
              color: 'var(--text-muted)',
              maxWidth: 420,
              padding: 20,
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 700, color: '#e2e8f0', marginBottom: 8 }}>
              右键 / 双击 / 按 G 键 唤起 LOL 信号轮盘
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.6 }}>
              也可直接按数字键 <b>1 ~ 6</b> 在鼠标位置瞬发信号。
              <br />
              在右侧创建或加入房间后，你的信号与自定义音效将实时同步到队友屏幕上！
            </div>
          </div>
        )}

        {/* Active ping markers */}
        {activePings.map((item) => (
          <PingMarker
            key={item.ping.eventId}
            item={item}
            scale={session.settings.pingScale}
            durationMs={session.settings.pingDurationMs}
          />
        ))}

        {/* Radial Ping Wheel */}
        {wheel && (
          <PingWheel
            screenX={wheel.screenX}
            screenY={wheel.screenY}
            pings={session.settings.pings}
            onSelect={handleWheelSelect}
            onCancel={() => setWheel(null)}
          />
        )}

        {/* Toast notification */}
        {session.toast && (
          <div
            style={{
              position: 'absolute',
              bottom: 20,
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'rgba(14, 22, 40, 0.94)',
              border: '1px solid var(--border-gold)',
              color: '#fef08a',
              padding: '8px 16px',
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 600,
              zIndex: 90,
              boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
            }}
          >
            {session.toast}
          </div>
        )}
      </div>

      {/* Collapsible Right Control Sidebar */}
      {sidebarOpen && (
        <aside
          style={{
            width: 390,
            maxWidth: '92vw',
            height: '100%',
            background: 'var(--bg-panel)',
            borderLeft: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Tabs */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(5, 1fr)',
              gap: 4,
              padding: 8,
              borderBottom: '1px solid var(--border)',
            }}
          >
            {(
              [
                ['room', '房间', Users],
                ['chat', '聊天', MessageSquare],
                ['pings', '信号', Sparkles],
                ['guide', '分享', BookOpen],
                ['settings', '设置', Settings],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                className={`btn btn-sm ${tab === key ? 'btn-primary' : ''}`}
                onClick={() => setTab(key)}
                style={{ flexDirection: 'column', gap: 2, padding: '6px 4px', fontSize: 11.5 }}
              >
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
            {tab === 'room' && (
              <RoomPanel
                settings={session.settings}
                onUpdateSettings={session.updateSettings}
                status={session.status}
                roomState={session.roomState}
                activeMode={session.activeMode}
                activePassword={session.activePassword}
                localHostStatus={null}
                onConnectRoom={session.connectRoom}
                onDisconnect={session.disconnect}
                onNotify={session.notify}
              />
            )}

            {tab === 'chat' && (
              <ChatPanel
                roomState={session.roomState}
                messages={session.messages}
                mutedMemberIds={session.settings.mutedMemberIds}
                onToggleMuteMember={session.toggleMuteMember}
                onSendChat={session.sendChat}
              />
            )}

            {tab === 'pings' && (
              <PingManager
                pings={session.settings.pings}
                volume={session.settings.volume}
                onChangePings={session.changePings}
                onTestPing={(p) => session.sendPing(p, 0.5, 0.5)}
                onNotify={session.notify}
              />
            )}

            {tab === 'guide' && <ShareGuidePanel />}

            {tab === 'settings' && (
              <SettingsPanel
                settings={session.settings}
                displays={[]}
                onUpdateSettings={session.updateSettings}
              />
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
