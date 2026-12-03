import React, { useEffect, useRef, useState } from 'react';
import type { ChatMessagePayload, PingDefinition } from '@pingsync/shared';
import type { AppSettings, WheelTriggerPayload } from '../types';
import { createDefaultSettings } from '../utils/storage';
import { ActivePingItem, PingMarker } from '../components/PingMarker';
import { PingWheel } from '../components/PingWheel';
import { ChatHud } from '../components/ChatHud';

export const OverlayApp: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const [activePings, setActivePings] = useState<ActivePingItem[]>([]);
  const [messages, setMessages] = useState<ChatMessagePayload[]>([]);
  const [wheel, setWheel] = useState<WheelTriggerPayload | null>(null);
  const [quickChatOpen, setQuickChatOpen] = useState(false);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    const bridge = window.pingSync;
    if (!bridge) return;

    const unsubSettings = bridge.onOverlaySettings((next) => {
      setSettings(next);
    });

    const unsubPing = bridge.onOverlayPing(({ ping, iconDataUrl }) => {
      const item: ActivePingItem = { ping, iconDataUrl };
      setActivePings((prev) => [...prev.slice(-24), item]);
      setTimeout(() => {
        setActivePings((prev) => prev.filter((p) => p.ping.eventId !== ping.eventId));
      }, settingsRef.current.pingDurationMs + 250);
    });

    const unsubChat = bridge.onOverlayChat((msg) => {
      setMessages((prev) => [...prev.slice(-49), msg]);
    });

    const unsubWheel = bridge.onOpenWheel((payload) => {
      setQuickChatOpen(false);
      setWheel(payload);
    });

    const unsubQuickChat = bridge.onOpenQuickChat(() => {
      setWheel(null);
      setQuickChatOpen(true);
    });

    return () => {
      unsubSettings();
      unsubPing();
      unsubChat();
      unsubWheel();
      unsubQuickChat();
    };
  }, []);

  const closeInteractive = () => {
    setWheel(null);
    setQuickChatOpen(false);
    window.pingSync?.setOverlayInteractive(false);
  };

  const handleSelectPing = (pingDef: PingDefinition) => {
    if (wheel) {
      window.pingSync?.overlayEmitPing({
        pingId: pingDef.id,
        x: wheel.x,
        y: wheel.y,
      });
    }
    closeInteractive();
  };

  const handleSendQuickChat = (text: string) => {
    window.pingSync?.overlayEmitChat(text);
    closeInteractive();
  };

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: 'transparent' }}>
      {activePings.map((item) => (
        <PingMarker
          key={item.ping.eventId}
          item={item}
          scale={settings.pingScale}
          durationMs={settings.pingDurationMs}
        />
      ))}

      {wheel && (
        <PingWheel
          screenX={wheel.screenX}
          screenY={wheel.screenY}
          pings={settings.pings}
          onSelect={handleSelectPing}
          onCancel={closeInteractive}
        />
      )}

      <ChatHud
        messages={messages}
        visible={settings.showChatHud && !settings.dnd}
        inputOpen={quickChatOpen}
        onSend={handleSendQuickChat}
        onCloseInput={closeInteractive}
      />
    </div>
  );
};
