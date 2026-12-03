import React from 'react';
import type { AppSettings, DisplayOption } from '../types';

interface SettingsPanelProps {
  settings: AppSettings;
  displays: DisplayOption[];
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onApplyHotkeys?: (hotkeys: AppSettings['hotkeys']) => void;
  onSelectDisplay?: (displayId: number | null) => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  displays,
  onUpdateSettings,
  onApplyHotkeys,
  onSelectDisplay,
}) => {
  const isElectron = Boolean(window.pingSync?.isElectron);

  const updateHotkey = (key: 'wheel' | 'quickChat' | 'toggleDnd', value: string) => {
    const next = { ...settings.hotkeys, [key]: value };
    onUpdateSettings({ hotkeys: next });
    onApplyHotkeys?.(next);
  };

  const updateSlotHotkey = (index: number, value: string) => {
    const slots = [...settings.hotkeys.slots];
    slots[index] = value;
    const next = { ...settings.hotkeys, slots };
    onUpdateSettings({ hotkeys: next });
    onApplyHotkeys?.(next);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Audio & Visual */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--gold)' }}>音效与画面</div>

        <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
          <span>全局免打扰（暂停显示信号与音效）</span>
          <input
            type="checkbox"
            checked={settings.dnd}
            onChange={(e) => onUpdateSettings({ dnd: e.target.checked })}
          />
        </label>

        {isElectron && (
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
            <span>显示屏幕左下角半透明聊天浮窗</span>
            <input
              type="checkbox"
              checked={settings.showChatHud}
              onChange={(e) => onUpdateSettings({ showChatHud: e.target.checked })}
            />
          </label>
        )}

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
            <span>信号音量</span>
            <span>{Math.round(settings.volume * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.volume}
            onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) })}
            style={{ width: '100%' }}
          />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
            <span>信号图标缩放</span>
            <span>{settings.pingScale.toFixed(1)}x</span>
          </div>
          <input
            type="range"
            min={0.6}
            max={1.6}
            step={0.1}
            value={settings.pingScale}
            onChange={(e) => onUpdateSettings({ pingScale: Number(e.target.value) })}
            style={{ width: '100%' }}
          />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
            <span>信号停留时长</span>
            <span>{(settings.pingDurationMs / 1000).toFixed(1)} 秒</span>
          </div>
          <input
            type="range"
            min={1500}
            max={5000}
            step={200}
            value={settings.pingDurationMs}
            onChange={(e) => onUpdateSettings({ pingDurationMs: Number(e.target.value) })}
            style={{ width: '100%' }}
          />
        </div>
      </div>

      {/* Share URL setting */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--cyan)' }}>
          GitHub Pages 网页邀请基础地址（可选）
        </div>
        <input
          className="input"
          value={settings.webShareBaseUrl}
          onChange={(e) => onUpdateSettings({ webShareBaseUrl: e.target.value })}
          placeholder="例如 https://你的用户名.github.io/仓库名/"
        />
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          填入后，点击“复制网页邀请链接”会生成带房间号的完整 HTTPS 链接，好友点开即可直接加入。
        </span>
      </div>

      {/* Electron-only Display & Global Hotkeys */}
      {isElectron && (
        <>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--gold)' }}>目标显示器</div>
            <select
              className="input"
              value={settings.targetDisplayId ?? ''}
              onChange={(e) => {
                const val = e.target.value ? Number(e.target.value) : null;
                onUpdateSettings({ targetDisplayId: val });
                onSelectDisplay?.(val);
              }}
            >
              <option value="">自动使用主显示器</option>
              {displays.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} ({d.width}×{d.height}){d.isPrimary ? ' [主屏]' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--gold)' }}>
              全局快捷键（格式如 Alt+G / Ctrl+Shift+P）
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>呼出信号轮盘</label>
                <input
                  className="input"
                  value={settings.hotkeys.wheel}
                  onChange={(e) => updateHotkey('wheel', e.target.value)}
                />
              </div>
              <div>
                <label style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>快捷聊天回复</label>
                <input
                  className="input"
                  value={settings.hotkeys.quickChat}
                  onChange={(e) => updateHotkey('quickChat', e.target.value)}
                />
              </div>
              <div>
                <label style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>切换免打扰</label>
                <input
                  className="input"
                  value={settings.hotkeys.toggleDnd}
                  onChange={(e) => updateHotkey('toggleDnd', e.target.value)}
                />
              </div>
            </div>

            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
              直发信号快捷键（槽位 1~6）
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {settings.hotkeys.slots.slice(0, 6).map((hk, i) => (
                <input
                  key={i}
                  className="input"
                  value={hk}
                  onChange={(e) => updateSlotHotkey(i, e.target.value)}
                  placeholder={`槽位 ${i + 1}`}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
