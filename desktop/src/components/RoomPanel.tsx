import React, { useEffect, useState } from 'react';
import {
  AVATAR_COLORS,
  BackgroundFit,
  ConnectionMode,
  RoomMetaPatch,
  RoomMetaPayload,
  RoomStatePayload,
  buildWebInviteUrl,
  decodeInviteCode,
  encodeInviteCode,
} from '@pingsync/shared';
import {
  Check,
  Copy,
  Crown,
  Globe,
  ImagePlus,
  KeyRound,
  Link2,
  LogOut,
  Radio,
  Server,
  Trash2,
  Users,
} from 'lucide-react';
import type { AppSettings, LocalHostStatus } from '../types';
import type { TransportStatus } from '../utils/transport';

interface RoomPanelProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  status: TransportStatus;
  roomState: RoomStatePayload | null;
  roomMeta: RoomMetaPayload;
  isHost: boolean;
  hasSharedBackground: boolean;
  activeMode: ConnectionMode | null;
  activePassword: string;
  localHostStatus: LocalHostStatus | null;
  onStartLocalHost?: () => void;
  onStopLocalHost?: () => void;
  onConnectRoom: (opts: {
    mode: ConnectionMode;
    action: 'create' | 'join';
    roomId?: string;
    password?: string;
    serverUrl?: string;
  }) => Promise<void>;
  onDisconnect: () => void;
  onUpdateRoomMeta: (patch: RoomMetaPatch) => void;
  onUploadRoomBackground: (file: File | null, fit?: BackgroundFit) => Promise<void>;
  onSetRoomBackgroundByUrl: (url: string, fit?: BackgroundFit) => boolean;
  onClearRoomBackground: () => void;
  onNotify: (msg: string) => void;
}

export const RoomPanel: React.FC<RoomPanelProps> = ({
  settings,
  onUpdateSettings,
  status,
  roomState,
  roomMeta,
  isHost,
  hasSharedBackground,
  activeMode,
  activePassword,
  localHostStatus,
  onStartLocalHost,
  onStopLocalHost,
  onConnectRoom,
  onDisconnect,
  onUpdateRoomMeta,
  onUploadRoomBackground,
  onSetRoomBackgroundByUrl,
  onClearRoomBackground,
  onNotify,
}) => {
  const [mode, setMode] = useState<ConnectionMode>(settings.lastMode || 'p2p');
  const [serverUrl, setServerUrl] = useState(settings.lastServerUrl || 'ws://localhost:3847');
  const [roomIdInput, setRoomIdInput] = useState(settings.lastRoomId || '');
  const [passwordInput, setPasswordInput] = useState('');
  const [invitePaste, setInvitePaste] = useState('');
  const [busy, setBusy] = useState(false);

  // Host customization drafts
  const [titleDraft, setTitleDraft] = useState(roomMeta.title);
  const [announcementDraft, setAnnouncementDraft] = useState(roomMeta.announcement);
  const [bgUrlDraft, setBgUrlDraft] = useState(roomMeta.backgroundUrl || '');

  useEffect(() => {
    setTitleDraft(roomMeta.title);
    setAnnouncementDraft(roomMeta.announcement);
    setBgUrlDraft(roomMeta.backgroundUrl || '');
  }, [roomMeta.title, roomMeta.announcement, roomMeta.backgroundUrl]);

  const isElectron = Boolean(window.pingSync?.isElectron);

  const handleAction = async (action: 'create' | 'join') => {
    setBusy(true);
    try {
      onUpdateSettings({
        lastMode: mode,
        lastServerUrl: serverUrl.trim(),
        lastRoomId: roomIdInput.trim().toUpperCase(),
      });
      await onConnectRoom({
        mode,
        action,
        roomId: roomIdInput.trim() || undefined,
        password: passwordInput.trim() || undefined,
        serverUrl: serverUrl.trim() || undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePasteInvite = async () => {
    const parsed = decodeInviteCode(invitePaste);
    if (!parsed) {
      onNotify('邀请链接或口令格式无效，请检查后重试');
      return;
    }
    setMode(parsed.mode);
    if (parsed.serverUrl) setServerUrl(parsed.serverUrl);
    setRoomIdInput(parsed.roomId);
    setPasswordInput(parsed.password || '');
    setInvitePaste('');
    setBusy(true);
    try {
      await onConnectRoom({
        mode: parsed.mode,
        action: 'join',
        roomId: parsed.roomId,
        password: parsed.password,
        serverUrl: parsed.serverUrl,
      });
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`已复制${label}`);
    } catch {
      onNotify(`复制失败，请手动复制：${text}`);
    }
  };

  const currentWebBase =
    settings.webShareBaseUrl ||
    (window.location.protocol.startsWith('http')
      ? `${window.location.origin}${window.location.pathname}`
      : '');

  const shareInviteCode = roomState
    ? encodeInviteCode({
        mode: activeMode || mode,
        roomId: roomState.roomId,
        serverUrl: (activeMode || mode) === 'ws' ? serverUrl : undefined,
        password: activePassword || undefined,
      })
    : '';

  const shareWebUrl =
    roomState && currentWebBase
      ? buildWebInviteUrl(currentWebBase, {
          mode: activeMode || mode,
          roomId: roomState.roomId,
          serverUrl: (activeMode || mode) === 'ws' ? serverUrl : undefined,
          password: activePassword || undefined,
        })
      : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Profile card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--gold)' }}>我的身份</span>
          <span className={`badge ${status === 'connected' ? 'badge-online' : ''}`}>
            {status === 'connected' ? '已连接' : status === 'connecting' ? '连接中...' : '未加入房间'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            className="input"
            value={settings.nickname}
            onChange={(e) => onUpdateSettings({ nickname: e.target.value.slice(0, 20) })}
            placeholder="输入你的昵称"
            disabled={status === 'connected'}
          />
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {AVATAR_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onUpdateSettings({ color: c })}
              disabled={status === 'connected'}
              style={{
                width: 22,
                height: 22,
                borderRadius: '50%',
                border: settings.color === c ? '2px solid #fff' : '2px solid transparent',
                background: c,
                padding: 0,
              }}
              title="选择昵称颜色"
            />
          ))}
        </div>
      </div>

      {/* Active room info */}
      {roomState ? (
        <div
          className="card"
          style={{
            borderColor: 'var(--border-gold)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>当前房间</div>
              <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 1.5, color: 'var(--gold)' }}>
                {roomState.roomId}
              </div>
            </div>
            <button type="button" className="btn btn-danger btn-sm" onClick={onDisconnect}>
              <LogOut size={14} /> 退出房间
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span className="badge badge-gold">
              {activeMode === 'p2p' ? '云端免部署直连' : 'WebSocket 服务器'}
            </span>
            <span className="badge">
              <Users size={12} /> {roomState.members.length} 人在线
            </span>
            {roomState.hasPassword && (
              <span className="badge">
                <KeyRound size={12} /> 有密码
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {shareWebUrl && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => copyText(shareWebUrl, '网页版邀请链接（发给好友点开即用）')}
              >
                <Link2 size={14} /> 复制网页邀请链接（好友打开即加入）
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => copyText(shareInviteCode, '邀请口令')}
            >
              <Copy size={14} /> 复制通用邀请口令（桌面/网页通用）
            </button>
          </div>

          {/* Host room title, announcement & shared background customization */}
          <div
            style={{
              marginTop: 4,
              paddingTop: 10,
              borderTop: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--gold)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Crown size={13} /> 房间自定义（同步全员）
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {isHost ? '你是房主 · 可修改' : '仅房主可修改'}
              </span>
            </div>

            {isHost ? (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <input
                    className="input"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value.slice(0, 24))}
                    placeholder="自定义标题（默认 PingSync）"
                  />
                  <input
                    className="input"
                    value={announcementDraft}
                    onChange={(e) => setAnnouncementDraft(e.target.value.slice(0, 80))}
                    placeholder="房间公告 / 副标题（可选，显示在顶部栏）"
                  />
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    onClick={() => {
                      onUpdateRoomMeta({
                        title: titleDraft,
                        announcement: announcementDraft,
                      });
                      onNotify('已更新房间标题与公告并同步给全员');
                    }}
                  >
                    <Check size={14} /> 保存标题与公告并同步
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    共享底图（支持原图 ≤10MB 或在线图片链接）
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <label className="btn btn-primary btn-sm" style={{ margin: 0, flex: 1 }}>
                      <ImagePlus size={13} /> 上传原图（≤10MB）
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          void onUploadRoomBackground(e.target.files?.[0] || null);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {hasSharedBackground && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={onClearRoomBackground}
                      >
                        <Trash2 size={13} /> 清除底图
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
                      className="btn btn-sm"
                      style={{ whiteSpace: 'nowrap' }}
                      disabled={!bgUrlDraft.trim()}
                      onClick={() => {
                        onSetRoomBackgroundByUrl(bgUrlDraft);
                      }}
                    >
                      应用链接
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${roomMeta.backgroundFit === 'contain' ? 'btn-primary' : ''}`}
                      onClick={() => onUpdateRoomMeta({ backgroundFit: 'contain' })}
                    >
                      完整显示
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${roomMeta.backgroundFit === 'cover' ? 'btn-primary' : ''}`}
                      onClick={() => onUpdateRoomMeta({ backgroundFit: 'cover' })}
                    >
                      铺满画布
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div>
                  标题：<b style={{ color: '#f8fafc' }}>{roomMeta.title}</b>
                </div>
                {roomMeta.announcement && (
                  <div>
                    公告：<span style={{ color: '#e2e8f0' }}>{roomMeta.announcement}</span>
                  </div>
                )}
                <div>
                  共享底图：
                  <span style={{ color: hasSharedBackground ? 'var(--emerald)' : 'var(--text-muted)' }}>
                    {hasSharedBackground
                      ? `已同步 (${roomMeta.backgroundFit === 'cover' ? '铺满画布' : '完整显示'})`
                      : '房主暂未设置'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Mode selector + Create/Join */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button
                type="button"
                className={`btn btn-sm ${mode === 'p2p' ? 'btn-gold' : ''}`}
                onClick={() => setMode('p2p')}
              >
                <Globe size={14} /> 云端免部署直连
              </button>
              <button
                type="button"
                className={`btn btn-sm ${mode === 'ws' ? 'btn-primary' : ''}`}
                onClick={() => setMode('ws')}
              >
                <Server size={14} /> 自定义 WebSocket
              </button>
            </div>

            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {mode === 'p2p'
                ? '国内 WSS 云端直连，无需自建服务器、免代理、不受 NAT/防火墙限制，网页版与桌面端直接互通。'
                : '连接自建中继服（云端 wss:// 或局域网/本机开房 ws://），适合局域网或私有部署。'}
            </div>

            {mode === 'ws' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>服务器地址</label>
                <input
                  className="input"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="例如 wss://your-server.onrender.com 或 ws://192.168.1.5:3847"
                />
                {isElectron && localHostStatus && (
                  <div
                    style={{
                      background: 'rgba(14, 165, 233, 0.08)',
                      border: '1px solid rgba(56, 189, 248, 0.25)',
                      borderRadius: 8,
                      padding: 8,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--cyan)' }}>
                        <Radio size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                        内置本机开房服务
                      </span>
                      {localHostStatus.running ? (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={onStopLocalHost}
                        >
                          停止本机服务
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            onStartLocalHost?.();
                            setServerUrl(`ws://127.0.0.1:${localHostStatus.port || 3847}`);
                          }}
                        >
                          一键启动本机服务
                        </button>
                      )}
                    </div>
                    {localHostStatus.running && localHostStatus.urls.length > 0 && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        局域网 / 组网地址（发给好友填）：
                        {localHostStatus.urls.map((u) => (
                          <div
                            key={u}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              marginTop: 4,
                              color: '#e2e8f0',
                            }}
                          >
                            <code>{u}</code>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                setServerUrl(u);
                                copyText(u, '本机服务地址');
                              }}
                            >
                              选用并复制
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>房间号（创建可留空）</label>
                <input
                  className="input"
                  value={roomIdInput}
                  onChange={(e) => setRoomIdInput(e.target.value.toUpperCase())}
                  placeholder="如 LOL888"
                  style={{ marginTop: 4 }}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>房间密码（可选）</label>
                <input
                  className="input"
                  type="password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="留空则无密码"
                  style={{ marginTop: 4 }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 2 }}>
              <button
                type="button"
                className="btn btn-gold"
                disabled={busy || status === 'connecting'}
                onClick={() => handleAction('create')}
              >
                创建房间
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || status === 'connecting' || !roomIdInput.trim()}
                onClick={() => handleAction('join')}
              >
                加入房间
              </button>
            </div>
          </div>

          {/* Quick paste invite code or URL */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>粘贴邀请链接 / 口令一键加入</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                value={invitePaste}
                onChange={(e) => setInvitePaste(e.target.value)}
                placeholder="粘贴 https://... 或 PINGSYNC:... "
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy || !invitePaste.trim()}
                onClick={handlePasteInvite}
                style={{ whiteSpace: 'nowrap' }}
              >
                一键加入
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
