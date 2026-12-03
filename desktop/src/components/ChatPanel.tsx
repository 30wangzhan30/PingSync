import React, { useEffect, useRef, useState } from 'react';
import type { ChatMessagePayload, RoomStatePayload } from '@pingsync/shared';
import { Crown, Send, Volume2, VolumeX } from 'lucide-react';

interface ChatPanelProps {
  roomState: RoomStatePayload | null;
  messages: ChatMessagePayload[];
  mutedMemberIds: string[];
  onToggleMuteMember: (memberId: string) => void;
  onSendChat: (text: string) => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  roomState,
  messages,
  mutedMemberIds,
  onToggleMuteMember,
  onSendChat,
}) => {
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !roomState) return;
    onSendChat(text);
    setDraft('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, height: '100%', minHeight: 0 }}>
      {/* Members strip */}
      {roomState && (
        <div className="card" style={{ padding: '10px 12px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>
            在线成员（{roomState.members.length}）— 点击喇叭可单独屏蔽其信号与声音
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {roomState.members.map((m) => {
              const isSelf = m.id === roomState.selfId;
              const isMuted = mutedMemberIds.includes(m.id);
              return (
                <div
                  key={m.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 9px',
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.06)',
                    border: `1px solid ${isMuted ? 'rgba(244,63,94,0.45)' : 'rgba(148,163,184,0.2)'}`,
                    fontSize: 12,
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: m.color,
                    }}
                  />
                  <span style={{ fontWeight: 600, opacity: isMuted ? 0.5 : 1 }}>
                    {m.nickname}
                    {isSelf ? ' (我)' : ''}
                  </span>
                  {m.isHost && <Crown size={12} color="#F5C451" />}
                  {!isSelf && (
                    <button
                      type="button"
                      onClick={() => onToggleMuteMember(m.id)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        color: isMuted ? '#f43f5e' : '#94a3b8',
                        display: 'inline-flex',
                      }}
                      title={isMuted ? '取消屏蔽该队友' : '屏蔽该队友的信号与音效'}
                    >
                      {isMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Message list */}
      <div
        className="card"
        style={{
          flex: 1,
          minHeight: 180,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            paddingRight: 4,
          }}
        >
          {messages.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 13, margin: 'auto', textAlign: 'center' }}>
              {roomState ? '房间已就绪，发句话或打个信号试试吧！' : '加入或创建房间后即可实时聊天'}
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                style={{
                  fontSize: 13,
                  lineHeight: 1.45,
                  padding: m.isSystem ? '3px 8px' : '6px 10px',
                  borderRadius: 8,
                  background: m.isSystem ? 'transparent' : 'rgba(255,255,255,0.04)',
                  color: m.isSystem ? 'var(--text-muted)' : 'var(--text-main)',
                  fontStyle: m.isSystem ? 'italic' : 'normal',
                }}
              >
                {!m.isSystem && (
                  <span style={{ color: m.senderColor, fontWeight: 700, marginRight: 6 }}>
                    {m.senderName}
                  </span>
                )}
                <span style={{ wordBreak: 'break-word' }}>{m.text}</span>
                <span style={{ fontSize: 10.5, color: '#64748b', marginLeft: 8 }}>
                  {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 6 }}>
          <input
            className="input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={roomState ? '输入聊天内容，回车发送...' : '请先加入或创建房间'}
            disabled={!roomState}
          />
          <button type="submit" className="btn btn-primary" disabled={!roomState || !draft.trim()}>
            <Send size={14} />
          </button>
        </form>
      </div>
    </div>
  );
};
