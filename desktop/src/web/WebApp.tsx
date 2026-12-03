import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Eye,
  EyeOff,
  Image as ImageIcon,
  ImagePlus,
  Maximize2,
  Megaphone,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Settings,
  Sparkles,
  Trash2,
  Users,
  VolumeX,
  X,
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
import { buildImageCandidateUrls } from '../utils/imageFallback';

type SidebarTab = 'room' | 'chat' | 'pings' | 'guide' | 'settings';

export const WebApp: React.FC = () => {
  const [activePings, setActivePings] = useState<ActivePingItem[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [tab, setTab] = useState<SidebarTab>('room');
  const [hideBgLocally, setHideBgLocally] = useState(false);
  const [bgCandidateIdx, setBgCandidateIdx] = useState(0);
  const [bgExhausted, setBgExhausted] = useState(false);

  // Quick popovers on the stage for host
  const [titlePopoverOpen, setTitlePopoverOpen] = useState(false);
  const [bgPopoverOpen, setBgPopoverOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState('PingSync');
  const [announcementDraft, setAnnouncementDraft] = useState('');
  const [bgUrlDraft, setBgUrlDraft] = useState('');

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

  const canEditRoomMeta = !session.roomState || session.isHost;
  const effectiveBgUrl = hideBgLocally ? null : session.sharedBackgroundUrl;
  const bgCandidates = useMemo(
    () => (effectiveBgUrl ? buildImageCandidateUrls(effectiveBgUrl) : []),
    [effectiveBgUrl],
  );
  const activeBgSrc = !bgExhausted ? bgCandidates[bgCandidateIdx] || null : null;

  // Sync browser tab title & quick popover drafts with roomMeta
  useEffect(() => {
    const t = session.roomMeta.title || 'PingSync';
    document.title = t === 'PingSync' ? 'PingSync — LOL 风格联机打信号 & 房间聊天室' : `${t} — PingSync`;
    setTitleDraft(t);
    setAnnouncementDraft(session.roomMeta.announcement || '');
    setBgUrlDraft(session.roomMeta.backgroundUrl || '');
  }, [session.roomMeta]);

  // Reset local hide toggle & proxy candidate index whenever background changes
  useEffect(() => {
    setHideBgLocally(false);
    setBgCandidateIdx(0);
    setBgExhausted(false);
  }, [session.sharedBackgroundUrl]);

  // Global Ctrl+V clipboard image paste for host (or local preview)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!canEditRoomMeta) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void session.uploadRoomBackground(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [canEditRoomMeta, session]);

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

      if (e.key === 'Escape') {
        setTitlePopoverOpen(false);
        setBgPopoverOpen(false);
      }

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
          backgroundImage: activeBgSrc
            ? 'none'
            : 'radial-gradient(circle at 20% 20%, rgba(56,189,248,0.09), transparent 45%), radial-gradient(circle at 80% 80%, rgba(245,196,81,0.08), transparent 45%), linear-gradient(rgba(148,163,184,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.06) 1px, transparent 1px)',
          backgroundSize: activeBgSrc ? 'auto' : 'auto, auto, 44px 44px, 44px 44px',
          backgroundPosition: 'center',
          backgroundRepeat: activeBgSrc ? 'no-repeat' : 'repeat',
          cursor: 'crosshair',
        }}
      >
        {/* Multi-layer self-healing <img>: Direct -> wsrv.nl -> images.weserv.nl -> Host WSS relay */}
        {activeBgSrc && (
          <img
            key={activeBgSrc}
            src={activeBgSrc}
            alt="room-background"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => {
              if (bgCandidateIdx + 1 < bgCandidates.length) {
                // Silently advance to next CDN proxy candidate (wsrv.nl / images.weserv.nl)
                setBgCandidateIdx((idx) => idx + 1);
                return;
              }
              setBgExhausted(true);
              if (effectiveBgUrl && !effectiveBgUrl.startsWith('data:')) {
                void session.requestBackgroundRelayFallback(effectiveBgUrl);
              }
            }}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: session.roomMeta.backgroundFit === 'cover' ? 'cover' : 'contain',
              objectPosition: 'center',
              pointerEvents: 'none',
              userSelect: 'none',
              zIndex: 0,
            }}
          />
        )}
        {/* Top floating HUD bar */}
        <div
          style={{
            position: 'absolute',
            top: 14,
            left: 16,
            right: 16,
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 8,
            pointerEvents: 'none',
            zIndex: 25,
          }}
        >
          {/* Left: Room Brand Title + Announcement + Room Status */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, pointerEvents: 'auto', maxWidth: '62%' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                background: 'rgba(14, 22, 40, 0.88)',
                backdropFilter: 'blur(8px)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: '7px 12px',
              }}
            >
              <span style={{ fontWeight: 800, fontSize: 15, color: 'var(--gold)', letterSpacing: 0.4 }}>
                {session.roomMeta.title || 'PingSync'}
              </span>

              {canEditRoomMeta && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '3px 6px', fontSize: 11 }}
                  onClick={() => {
                    setBgPopoverOpen(false);
                    setTitlePopoverOpen((v) => !v);
                  }}
                  title="房主自定义标题与公告（同步给全员）"
                >
                  <Pencil size={12} />
                </button>
              )}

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

            {session.roomMeta.announcement && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  background: 'rgba(14, 22, 40, 0.84)',
                  backdropFilter: 'blur(8px)',
                  border: '1px solid rgba(56, 189, 248, 0.32)',
                  borderRadius: 10,
                  padding: '5px 11px',
                  fontSize: 12,
                  color: '#e2e8f0',
                  width: 'fit-content',
                  maxWidth: '100%',
                }}
              >
                <Megaphone size={13} color="#38bdf8" style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {session.roomMeta.announcement}
                </span>
              </div>
            )}

            {/* Host inline quick-edit popover for Title & Announcement */}
            {titlePopoverOpen && canEditRoomMeta && (
              <div
                className="card"
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                style={{
                  width: 310,
                  background: 'rgba(14, 22, 40, 0.96)',
                  borderColor: 'var(--border-gold)',
                  boxShadow: '0 12px 32px rgba(0,0,0,0.65)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--gold)' }}>
                    自定义房间标题与公告（同步全员）
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ padding: 3 }}
                    onClick={() => setTitlePopoverOpen(false)}
                  >
                    <X size={12} />
                  </button>
                </div>
                <input
                  className="input"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value.slice(0, 24))}
                  placeholder="标题名称（默认 PingSync）"
                />
                <input
                  className="input"
                  value={announcementDraft}
                  onChange={(e) => setAnnouncementDraft(e.target.value.slice(0, 80))}
                  placeholder="公告 / 副标题（可选）"
                />
                <button
                  type="button"
                  className="btn btn-gold btn-sm"
                  onClick={() => {
                    session.updateRoomMeta({
                      title: titleDraft,
                      announcement: announcementDraft,
                    });
                    session.notify('已更新标题与公告并同步给全员');
                    setTitlePopoverOpen(false);
                  }}
                >
                  <Check size={13} /> 保存并同步
                </button>
              </div>
            )}
          </div>

          {/* Right: Background Controls + Fullscreen + Sidebar Toggle */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, pointerEvents: 'auto' }}>
            <div style={{ display: 'flex', gap: 6 }}>
              {canEditRoomMeta ? (
                <button
                  type="button"
                  className={`btn btn-sm ${bgPopoverOpen ? 'btn-primary' : ''}`}
                  style={{ background: bgPopoverOpen ? undefined : 'rgba(14,22,40,0.88)' }}
                  onClick={() => {
                    setTitlePopoverOpen(false);
                    setBgPopoverOpen((v) => !v);
                  }}
                >
                  <ImageIcon size={13} /> {session.roomState ? '共享底图' : '换底图'}
                </button>
              ) : (
                session.sharedBackgroundUrl && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ background: 'rgba(14,22,40,0.88)' }}
                    onClick={() => setHideBgLocally((v) => !v)}
                    title="仅本地切换显示/隐藏房主共享底图"
                  >
                    {hideBgLocally ? <Eye size={13} /> : <EyeOff size={13} />}
                    {hideBgLocally ? '显示底图' : '隐藏底图'}
                  </button>
                )
              )}

              <button
                type="button"
                className="btn btn-sm"
                style={{ background: 'rgba(14,22,40,0.88)' }}
                onClick={toggleFullscreen}
                title="全屏画布"
              >
                <Maximize2 size={13} />
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: 'rgba(14,22,40,0.88)' }}
                onClick={() => setSidebarOpen((v) => !v)}
                title={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}
              >
                {sidebarOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
              </button>
            </div>

            {/* Host Background Popover */}
            {bgPopoverOpen && canEditRoomMeta && (
              <div
                className="card"
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                style={{
                  width: 330,
                  background: 'rgba(14, 22, 40, 0.96)',
                  borderColor: 'var(--border-gold)',
                  boxShadow: '0 12px 32px rgba(0,0,0,0.65)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--gold)' }}>
                    共享底图设置（原图 ≤10MB · 同步全员）
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ padding: 3 }}
                    onClick={() => setBgPopoverOpen(false)}
                  >
                    <X size={12} />
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <label className="btn btn-primary btn-sm" style={{ margin: 0, flex: 1 }}>
                    <ImagePlus size={13} /> 上传本地原图（≤10MB）
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        void session.uploadRoomBackground(e.target.files?.[0] || null);
                        e.target.value = '';
                        setBgPopoverOpen(false);
                      }}
                    />
                  </label>
                  {session.sharedBackgroundUrl && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => {
                        session.clearRoomBackground();
                        setBgPopoverOpen(false);
                      }}
                    >
                      <Trash2 size={13} /> 清除
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    value={bgUrlDraft}
                    onChange={(e) => setBgUrlDraft(e.target.value)}
                    placeholder="或粘贴在线图片 URL (https://...)"
                  />
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    style={{ whiteSpace: 'nowrap' }}
                    disabled={!bgUrlDraft.trim()}
                    onClick={() => {
                      if (session.setRoomBackgroundByUrl(bgUrlDraft)) {
                        setBgPopoverOpen(false);
                      }
                    }}
                  >
                    应用
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${session.roomMeta.backgroundFit === 'contain' ? 'btn-primary' : ''}`}
                    onClick={() => session.updateRoomMeta({ backgroundFit: 'contain' })}
                  >
                    完整显示
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${session.roomMeta.backgroundFit === 'cover' ? 'btn-primary' : ''}`}
                    onClick={() => session.updateRoomMeta({ backgroundFit: 'cover' })}
                  >
                    铺满画布
                  </button>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  提示：支持在页面任意处直接 <b>Ctrl + V</b> 粘贴截图/复制的图片；外链自动通过代理防盗链加载。
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Live Original Background Sync Progress Pill */}
        {session.bgSyncProgress && (
          <div
            style={{
              position: 'absolute',
              top: 66,
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'rgba(14, 22, 40, 0.94)',
              border: '1px solid rgba(56, 189, 248, 0.55)',
              color: '#bae6fd',
              padding: '7px 16px',
              borderRadius: 999,
              fontSize: 12.5,
              fontWeight: 600,
              zIndex: 85,
              boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <span>正在同步房主原图底图... {session.bgSyncProgress.percent}%</span>
            <div
              style={{
                width: 80,
                height: 6,
                borderRadius: 999,
                background: 'rgba(255,255,255,0.14)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${session.bgSyncProgress.percent}%`,
                  height: '100%',
                  background: 'var(--cyan)',
                  transition: 'width 0.1s linear',
                }}
              />
            </div>
          </div>
        )}

        {/* Center hint when empty */}
        {activePings.length === 0 && !effectiveBgUrl && (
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
              在右侧创建或加入房间后，房主可自定义标题、公告与共享底图并实时同步给全员！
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
                roomMeta={session.roomMeta}
                isHost={session.isHost}
                hasSharedBackground={Boolean(session.sharedBackgroundUrl)}
                activeMode={session.activeMode}
                activePassword={session.activePassword}
                localHostStatus={null}
                onConnectRoom={session.connectRoom}
                onDisconnect={session.disconnect}
                onUpdateRoomMeta={session.updateRoomMeta}
                onUploadRoomBackground={session.uploadRoomBackground}
                onSetRoomBackgroundByUrl={session.setRoomBackgroundByUrl}
                onClearRoomBackground={session.clearRoomBackground}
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
