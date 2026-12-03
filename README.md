# PingSync — LOL 风格联机打信号 & 房间聊天室

支持 **GitHub Pages 静态网页版（点链接即用）** 与 **Electron 桌面透明覆盖层版（悬浮在游戏/桌面任意窗口上方）**，双端协议完全互通！

---

## 核心功能

- **LOL 风格打信号**：支持径向信号轮盘（网页版右键/双击/`G` 键，桌面版全局快捷键 `Alt+G`）与数字键直发（网页 `1~6`，桌面全局 `Alt+1~6`）。
- **跨屏归一化同步**：自动按显示器 `0%~100%` 相对坐标映射到队友屏幕，兼容 1080p / 2K / 4K 与多屏切换。
- **自定义图标与音效自动同步**：内置 6 套经典 LOL 风格信号及 Web Audio 合成音效，支持上传自定义 PNG / GIF / WebP 图标与 MP3 / WAV / OGG 音效（单文件 ≤ 2MB），按内容哈希自动缓存同步给同房间队友。
- **房间聊天室与悬浮弹幕**：免注册即开即用（昵称 + 房间号 + 可选密码），桌面端自带左下角半透明聊天浮窗（新消息自动浮现渐隐，`Alt+Enter` 快捷回复）。
- **防打扰与防刷屏**：内置滑动窗口防刷屏冷却、单独静音/屏蔽指定队友、全局免打扰开关（`Alt+Shift+M`）。

---

## 一、如何部署到 GitHub Pages（让你和别人都通过 HTTP 链接直接使用）

项目已内置 GitHub Actions 自动部署配置（`.github/workflows/deploy-pages.yml`）：

1. 在 GitHub 创建一个新仓库，将本项目代码推送到 `main`（或 `master`）分支：
   ```powershell
   git init
   git add .
   git commit -m "feat: initial PingSync"
   git branch -M main
   git remote add origin https://github.com/你的用户名/你的仓库名.git
   git push -u origin main
   ```
2. 打开仓库页面 → **Settings** → **Pages** → **Build and deployment / Source** 选择 **GitHub Actions**。
3. 等待约 1 分钟部署完成，即可获得公开访问链接：`https://你的用户名.github.io/你的仓库名/`。
4. **如何让别人加入或自己建房**：
   - 任何人打开该链接后，在默认的 **「P2P 零后端直连」** 模式下点击 **「创建房间」**（无需自建服务器！）。
   - 点击 **「复制网页邀请链接」** 发给好友，好友点开链接就会自动带入房间号并进入同一个房间，实时互打信号与聊天！

> **提示**：你也可以在本地构建静态文件测试网页版：`npm.cmd run build:web`，产物在根目录 `dist-web/`。

---

## 二、如何打包 Windows 便携版 `.exe` 发给好友（桌面透明悬浮层）

如果你或好友希望信号**直接悬浮在电脑桌面 / 游戏画面上方**：

1. 在项目根目录执行：
   ```powershell
   npm.cmd install
   npm.cmd run build:desktop:win
   ```
2. 打包完成后，在 `desktop/release/` 目录找到 `PingSync-Portable-1.0.0.exe`。
3. 直接把该 `.exe` 发给好友，**好友无需安装 Node.js 或任何依赖**，双击即可运行！
4. **游戏内显示提示**：在游戏中使用桌面覆盖层时，请将游戏显示模式设为 **无边框窗口化（Borderless Windowed）**。
5. **双端互通**：你用桌面端悬浮看信号，好友直接点你的 GitHub Pages 网页链接加入同一房间，双方可以实时互相打信号和聊天！

---

## 三、跨电脑联机与别人自建房间的 3 种方式

| 方式 | 适用场景 | 操作方法 |
| --- | --- | --- |
| **1. P2P 零后端直连（默认）** | GitHub Pages 网页版 / 桌面版零部署跨公网直连 | 任意一方选 **P2P 零后端直连** → 点 **创建房间** → 复制邀请链接或口令发给好友 |
| **2. 本机一键开房（局域网 / Tailscale）** | 同 Wi-Fi / 宿舍 / 办公室 / Tailscale 异地组网 | 桌面端切到 **WebSocket 服务器** → 点 **一键启动本机服务** → 复制自动识别的 `ws://IP:3847` 与房间号发给好友 |
| **3. 独立云端中继服务器（最稳定）** | 复杂路由器 NAT / 多人长期稳定联机 | 将 `server/` 目录通过 `server/Dockerfile` 或 `server/render.yaml` 部署到 Render / Railway / 云服务器，大家填入同一个 `wss://你的域名` 即可自由建房 |

---

## 四、本地开发与测试命令

```powershell
# 1. 安装所有工作区依赖
npm.cmd install

# 2. 运行服务端自动化集成测试
npm.cmd test

# 3. 本地开发网页版（浏览器打开 http://localhost:5173）
npm.cmd run dev:web

# 4. 本地开发 Electron 桌面透明覆盖层版
npm.cmd run dev:desktop

# 5. 单独启动独立 WebSocket 中继服务端（默认端口 3847）
npm.cmd run dev:server

# 6. 构建 GitHub Pages 静态网页产物 (输出至 dist-web/)
npm.cmd run build:web

# 7. 打包 Windows 绿色便携版 .exe (输出至 desktop/release/)
npm.cmd run build:desktop:win
```

---

## 五、默认快捷键一览

- **桌面透明覆盖层（全局生效，可在设置中修改）**：
  - `Alt + G`：在当前鼠标位置呼出 LOL 信号轮盘
  - `Alt + 1` ~ `Alt + 6`：在当前鼠标位置瞬发对应槽位信号（不抢占游戏焦点）
  - `Alt + Enter`：唤起屏幕左下角半透明快捷聊天回复框
  - `Alt + Shift + M`：一键切换全局免打扰模式
- **网页版信号画布**：
  - 鼠标 **右键** / **双击** / 按 **`G`** 键：在鼠标位置呼出信号轮盘
  - 数字键 **`1` ~ `6`**：在鼠标位置瞬发对应信号
