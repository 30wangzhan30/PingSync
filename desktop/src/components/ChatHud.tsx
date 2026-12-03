import React, { useEffect, useRef, useState } from 'react';
import type { ChatMessagePayload } from '@pingsync/shared';

interface ChatHudProps {
  messages: ChatMessagePayload[];
  visible: boolean;
  inputOpen: boolean;
  onSend: (text: string) => void;
  onCloseInput: () => void;
}

export const ChatHud: React.FC<ChatHudProps> = ({
  messages,
  visible,
  inputOpen,
  onSend,
  onCloseInput,
}) => {
  const [draft, setDraft] = useState('');
  const [recentActive, setRecentActive] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (messages.length === 0) return;
    setRecentActive(true);
    const timer = setTimeout(() => setRecentActive(false), 6500);
    return () => clearTimeout(timer);
  }, [messages]);

  useEffect(() => {
    if (inputOpen) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [inputOpen]);

  if (!visible && !inputOpen) return null;
  const showList = inputOpen || recentActive;

  const recentMessages = messages.slice(-6);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text) {
      onSend(text);
    }
    setDraft('');
    onCloseInput();
  };

  return (
    <div
      style={{
        position: 'fixed',
        left: 20,
        bottom: 24,
        width: 340,
        zIndex: 60,
        pointerEvents: inputOpen ? 'auto' : 'none',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      {showList && recentMessages.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            background: 'rgba(7, 11, 20, 0.72)',
            backdropFilter: 'blur(6px)',
            border: '1px solid rgba(148, 163, 184, 0.22)',
            borderRadius: 10,
            padding: '8px 10px',
          }}
        >
          {recentMessages.map((m) => (
            <div key={m.id} style={{ fontSize: 12.5, lineHeight: 1.4, wordBreak: 'break-word' }}>
              {m.isSystem ? (
                <span style={{ color: '#94a3b8', fontStyle: 'italic' }}>[系统] {m.text}</span>
              ) : (
                <>
                  <span style={{ color: m.senderColor, fontWeight: 700 }}>{m.senderName}</span>
                  <span style={{ color: '#64748b' }}>: </span>
                  <span style={{ color: '#f1f5f9' }}>{m.text}</span>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {inputOpen && (
        <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 6 }}>
          <input
            ref={inputRef}
            className="input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setDraft('');
                onCloseInput();
              }
            }}
            placeholder="输入聊天消息，回车发送，Esc 取消..."
            style={{
              background: 'rgba(7, 11, 20, 0.92)',
              borderColor: 'rgba(56, 189, 248, 0.65)',
            }}
          />
          <button type="submit" className="btn btn-primary btn-sm">
            发送
          </button>
        </form>
      )}
    </div>
  );
};
