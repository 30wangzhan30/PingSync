import React from 'react';
import { Globe, Monitor, Server, Share2 } from 'lucide-react';

export const ShareGuidePanel: React.FC = () => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13, lineHeight: 1.65 }}>
      <div className="card" style={{ borderColor: 'var(--border-gold)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--gold)', fontSize: 14 }}>
          <Globe size={16} /> 方式一：GitHub Pages 链接直接用（最省心，零安装）
        </div>
        <ol style={{ margin: '8px 0 0 18px', padding: 0, color: '#cbd5e1' }}>
          <li>将项目代码推送到你的 GitHub 仓库（<code>main</code> 分支）。</li>
          <li>在仓库 <b>Settings → Pages → Source</b> 选择 <b>GitHub Actions</b>，等待约 1 分钟自动部署完成。</li>
          <li>你和好友直接打开生成的 <code>https://你的用户名.github.io/仓库名/</code> 链接即可使用。</li>
          <li>
            任意一方在 <b>云端免部署直连</b> 模式下点击<b>“创建房间”</b>，然后点<b>“复制网页邀请链接”</b>发给别人，对方点开链接就能跨电脑秒连同步打信号与聊天！
          </li>
        </ol>
      </div>

      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--cyan)', fontSize: 14 }}>
          <Monitor size={16} /> 方式二：发绿色便携版 .exe 给好友（支持悬浮覆盖桌面/游戏）
        </div>
        <ol style={{ margin: '8px 0 0 18px', padding: 0, color: '#cbd5e1' }}>
          <li>在你本地项目根目录运行 <code>npm.cmd run build:desktop:win</code>。</li>
          <li>在 <code>desktop/release/</code> 中找到 <code>PingSync-Portable-*.exe</code> 直接发给好友。</li>
          <li>好友<b>无需安装 Node.js 或任何环境</b>，双击即用！游戏内建议开启<b>无边框窗口化</b>。</li>
          <li>桌面版与 GitHub Pages 网页版<b>完全互通</b>：你可以在桌面透明层看信号，好友直接用浏览器链接给你打信号。</li>
        </ol>
      </div>

      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--emerald)', fontSize: 14 }}>
          <Server size={16} /> 方式三：别人如何自己建房（跨电脑联机）
        </div>
        <ul style={{ margin: '8px 0 0 18px', padding: 0, color: '#cbd5e1' }}>
          <li>
            <b>云端免部署直连（默认，推荐）</b>：基于国内 WSS 云中继，免代理、穿防火墙，任何人打开网页或桌面端都可以直接创建/加入房间。
          </li>
          <li>
            <b>同局域网 / Tailscale 异地组网</b>：在桌面端切换到 WebSocket 模式，点击<b>“一键启动本机服务”</b>，把自动识别出的 <code>ws://IP:3847</code> 发给好友即可。
          </li>
          <li>
            <b>部署公网中继服（最稳定）</b>：将 <code>server/</code> 目录用 Docker 或 Render（已内置 <code>render.yaml</code>）一键部署，大家填入同一个 <code>wss://...</code> 地址即可随时自由建房。
          </li>
        </ul>
      </div>

      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 12 }}>
        <Share2 size={15} />
        提示：在“设置”中填入你的 GitHub Pages 链接后，即使在 Electron 桌面端也能一键生成可直接点开的网页邀请链接！
      </div>
    </div>
  );
};
