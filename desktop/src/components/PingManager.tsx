import React, { useState } from 'react';
import { DEFAULT_PINGS, MAX_ASSET_BYTES, PingDefinition } from '@pingsync/shared';
import { ImagePlus, Music, Play, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { PingIcon } from './PingIcon';
import { readFileAsDataUrl, sha256Hex } from '../utils/hash';
import { soundEngine } from '../utils/soundEngine';

interface PingManagerProps {
  pings: PingDefinition[];
  volume: number;
  onChangePings: (pings: PingDefinition[]) => void;
  onTestPing: (ping: PingDefinition) => void;
  onNotify: (msg: string) => void;
}

export const PingManager: React.FC<PingManagerProps> = ({
  pings,
  volume,
  onChangePings,
  onTestPing,
  onNotify,
}) => {
  const [newLabel, setNewLabel] = useState('');
  const [newColor, setNewColor] = useState('#38BDF8');

  const updatePing = (id: string, patch: Partial<PingDefinition>) => {
    onChangePings(pings.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleUploadAsset = async (
    pingId: string,
    kind: 'icon' | 'sound',
    file: File | null,
  ) => {
    if (!file) return;
    if (file.size > MAX_ASSET_BYTES) {
      onNotify(`文件过大（${(file.size / 1024 / 1024).toFixed(2)}MB），请控制在 2MB 以内`);
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const hash = await sha256Hex(dataUrl);
      if (kind === 'icon') {
        updatePing(pingId, {
          customIconHash: hash,
          customIconDataUrl: dataUrl,
        });
        onNotify('已更新自定义图标，联机打信号时会自动同步给房间队友');
      } else {
        updatePing(pingId, {
          customSoundHash: hash,
          customSoundDataUrl: dataUrl,
        });
        soundEngine.playCustomAudio(dataUrl, volume);
        onNotify('已更新自定义音效，联机打信号时会自动同步给房间队友');
      }
    } catch {
      onNotify('读取文件失败，请重试');
    }
  };

  const handleAddCustomPing = () => {
    if (pings.length >= 8) {
      onNotify('轮盘最多支持 8 个信号槽位，请先删除或编辑已有槽位');
      return;
    }
    const label = newLabel.trim() || `自定义信号 ${pings.length + 1}`;
    const created: PingDefinition = {
      id: `custom-${Date.now().toString(36)}`,
      label,
      shortLabel: label.slice(0, 4),
      color: newColor,
      builtinIcon: 'celebrate',
      builtinSound: 'celebrate',
      isCustom: true,
    };
    onChangePings([...pings, created]);
    setNewLabel('');
  };

  const handleRemovePing = (id: string) => {
    if (pings.length <= 2) {
      onNotify('至少保留 2 个信号槽位');
      return;
    }
    onChangePings(pings.filter((p) => p.id !== id));
  };

  const handleResetDefaults = () => {
    onChangePings(DEFAULT_PINGS.map((p) => ({ ...p })));
    onNotify('已恢复默认 LOL 经典信号包');
  };

  const previewSound = (ping: PingDefinition) => {
    if (ping.customSoundDataUrl) {
      soundEngine.playCustomAudio(ping.customSoundDataUrl, volume);
    } else {
      soundEngine.playBuiltin(ping.builtinSound || 'missing', volume);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--gold)' }}>
            自定义信号图标与音效（最多 8 个轮盘槽位）
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
            支持上传 PNG/GIF/WebP 图标 与 MP3/WAV/OGG 音效（单文件 ≤ 2MB），自动同步给队友
          </div>
        </div>
        <button type="button" className="btn btn-sm" onClick={handleResetDefaults}>
          <RotateCcw size={13} /> 恢复默认
        </button>
      </div>

      {/* Add new slot */}
      <div className="card" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          className="input"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="新增自定义信号名称（如：打大龙 / 集合）"
        />
        <input
          type="color"
          value={newColor}
          onChange={(e) => setNewColor(e.target.value)}
          style={{ width: 38, height: 34, border: 'none', background: 'transparent', cursor: 'pointer' }}
          title="主题色"
        />
        <button type="button" className="btn btn-gold btn-sm" onClick={handleAddCustomPing} style={{ whiteSpace: 'nowrap' }}>
          <Plus size={14} /> 新增槽位
        </button>
      </div>

      {/* Slots list */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {pings.map((ping, index) => (
          <div
            key={ping.id}
            className="card"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              padding: 12,
            }}
          >
            <div style={{ position: 'relative' }}>
              <PingIcon
                builtinIcon={ping.builtinIcon}
                customIconDataUrl={ping.customIconDataUrl}
                color={ping.color}
                size={44}
              />
              <span
                style={{
                  position: 'absolute',
                  top: -6,
                  left: -6,
                  width: 18,
                  height: 18,
                  borderRadius: '50%',
                  background: '#0f172a',
                  border: '1px solid var(--border-gold)',
                  fontSize: 10,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--gold)',
                }}
              >
                {index + 1}
              </span>
            </div>

            <div style={{ flex: 1, minWidth: 160, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                className="input"
                value={ping.label}
                onChange={(e) =>
                  updatePing(ping.id, {
                    label: e.target.value.slice(0, 20),
                    shortLabel: e.target.value.slice(0, 4) || ping.shortLabel,
                  })
                }
                style={{ padding: '6px 9px' }}
              />
              <input
                type="color"
                value={ping.color}
                onChange={(e) => updatePing(ping.id, { color: e.target.value })}
                style={{ width: 32, height: 32, border: 'none', background: 'transparent', cursor: 'pointer' }}
              />
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <label className="btn btn-sm" style={{ margin: 0 }}>
                <ImagePlus size={13} /> {ping.customIconDataUrl ? '换图标' : '传图标'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handleUploadAsset(ping.id, 'icon', e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
              </label>

              <label className="btn btn-sm" style={{ margin: 0 }}>
                <Music size={13} /> {ping.customSoundDataUrl ? '换音效' : '传音效'}
                <input
                  type="file"
                  accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handleUploadAsset(ping.id, 'sound', e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
              </label>

              <button type="button" className="btn btn-sm" onClick={() => previewSound(ping)} title="试听音效">
                <Play size={13} />
              </button>

              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onTestPing(ping)}
                title="立即测试打信号"
              >
                <Sparkles size={13} /> 测试
              </button>

              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => handleRemovePing(ping.id)}
                title="删除槽位"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
