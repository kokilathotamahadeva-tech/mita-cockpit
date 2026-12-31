<div align="center">

# 米塔驾驶舱 (Mita Cockpit)

**跨平台本地同模型多账号独立封装 · AES-256-GCM 离线加密 · 隐私模式官方登录 · 系统代理实时额度同步与 429 自动故障接管**

**全平台桌面版：Windows · macOS (Apple Silicon / Intel) · Linux (x64 / ARM64)**

*Cross-Platform Local Multi-Account AI Switcher, AES-256-GCM Isolated Vault, Private-Browser Official Login, Proxy-Aware Live Quota Sync & Local 429-Failover API Gateway for Windows, macOS, and Linux*

[![Latest Release](https://img.shields.io/badge/版本-v3.2.1%20全平台正式版-2563eb?style=for-the-badge)](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/latest)
[![Windows](https://img.shields.io/badge/Windows-Inno%20Setup%20安装包%20(29.8MB)-16a34a?style=for-the-badge)](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Setup-v3.2.1.exe)
[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon%20%2F%20Intel-0f172a?style=for-the-badge)](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-macOS-arm64-v3.2.1.tar.gz)
[![Linux](https://img.shields.io/badge/Linux-.deb%20%2F%20.tar.gz-d97706?style=for-the-badge)](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Linux-x64-v3.2.1.deb)
[![Official Site](https://img.shields.io/badge/官方模型对比站-compare.mitaaita.com-7c3aed?style=for-the-badge)](https://compare.mitaaita.com/)

</div>

---

## ⬇️ 全平台一键下载（内置运行时 · 免装 Node.js · 零攻击性纯净构建）

> 🔗 **官方 AI 模型对比站**：[https://compare.mitaaita.com/](https://compare.mitaaita.com/)  
> 🧪 **兄弟项目 · 米塔检测 (Mita Detector)**：[kokilathotamahadeva-tech/mitaaita](https://github.com/kokilathotamahadeva-tech/mitaaita)  
> 🚀 **Releases 发行页（始终指向最新版）**：[https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/latest](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/latest)

| 平台 | 架构 / 适用系统 | 安装包类型 | 大小 | 一键直链下载 |
| :--- | :--- | :--- | :---: | :---: |
| **Windows** | Windows 10 / 11 (x64) | 标准 Inno Setup 简体中文安装包（推荐，免管理员） | 29.76 MB | [**⬇️ 下载 Setup.exe**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Setup-v3.2.1.exe) |
| **Windows** | Windows 10 / 11 (x64) | 免安装便携压缩包 | 39.05 MB | [**📦 下载 Portable.zip**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Portable-v3.2.1.zip) |
| **macOS** | Apple Silicon (M1 / M2 / M3 / M4) | `米塔驾驶舱.app` + 一键安装脚本 | 38.59 MB | [**🍎 下载 macOS ARM64**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-macOS-arm64-v3.2.1.tar.gz) |
| **macOS** | Intel Mac (x64) | `米塔驾驶舱.app` + 一键安装脚本 | 39.85 MB | [**🍎 下载 macOS Intel**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-macOS-x64-v3.2.1.tar.gz) |
| **Linux** | Ubuntu / Debian / Mint (x64 / amd64) | 标准 `.deb` 安装包 | 43.86 MB | [**🐧 下载 Linux x64 .deb**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Linux-x64-v3.2.1.deb) |
| **Linux** | 全发行版通用 (x64：Arch / Fedora / CentOS 等) | 免 root 便携压缩包 | 43.86 MB | [**📦 下载 Linux x64 .tar.gz**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Linux-x64-v3.2.1.tar.gz) |
| **Linux** | Ubuntu / Debian / 树莓派 (ARM64) | 标准 `.deb` 安装包 | 43.64 MB | [**🐧 下载 Linux ARM64 .deb**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Linux-arm64-v3.2.1.deb) |
| **Linux** | 全发行版通用 (ARM64) | 免 root 便携压缩包 | 43.64 MB | [**📦 下载 Linux ARM64 .tar.gz**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Linux-arm64-v3.2.1.tar.gz) |

---

### ⚡ 三端一行命令自动下载并安装

#### Windows (PowerShell)
```powershell
Invoke-WebRequest -Uri "https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Setup-v3.2.1.exe" -OutFile "$env:USERPROFILE\Downloads\Mita-Cockpit-Setup-v3.2.1.exe"; Start-Process "$env:USERPROFILE\Downloads\Mita-Cockpit-Setup-v3.2.1.exe"
```

#### macOS (终端 · 自动识别 Apple Silicon / Intel，自动安装至 `/Applications` 并启动)
```bash
curl -fsSL https://raw.githubusercontent.com/kokilathotamahadeva-tech/mita-cockpit/main/scripts/install-macos.sh | bash
```
> 若手动下载解压 `.tar.gz`，直接双击里面的 `安装到应用程序.command` 即可自动安装并打开 `米塔驾驶舱.app`。账号加密库保存于 `~/Library/Application Support/MitaCockpit`，覆盖升级不会丢失账号。

#### Linux (终端 · 自动识别 x64 / ARM64，免 sudo 安装至 `~/.local` 与桌面菜单)
```bash
curl -fsSL https://raw.githubusercontent.com/kokilathotamahadeva-tech/mita-cockpit/main/scripts/install-linux.sh | bash
```
> Ubuntu / Debian 也可下载 `.deb` 后执行 `sudo apt install ./Mita-Cockpit-Linux-x64-v3.2.1.deb`，装完后运行 `mita-cockpit` 或从应用菜单点「米塔驾驶舱」启动（无图形环境支持 `mita-cockpit --no-browser`，停止服务运行 `mita-cockpit --stop`）。账号加密库保存于 `~/.local/share/mita-cockpit`。

---

### 🔒 全平台 SHA-256 校验值（`v3.2.1`）

```text
321b7b83df213d015d2db480f11ca869f82a2b55983ada0d5ad28cf96a370836  Mita-Cockpit-Setup-v3.2.1.exe
59aec3f6a6c47b3dcc2371a6bade409a4cd4103a044d53003b90b4114fdf5fe2  Mita-Cockpit-Portable-v3.2.1.zip
fddb7194fc3da074909f7dc54d2e92d0e598f0c96f0900f2e81d3492bc4f8bf2  Mita-Cockpit-macOS-arm64-v3.2.1.tar.gz
e3ae83b89ef37190c9c8b3b65c7a2047cd8a647b51323b0e58174f9b1e204e09  Mita-Cockpit-macOS-x64-v3.2.1.tar.gz
75f13c5349d531ddfe7693654df065768319743b2f270892e45029189ad895b0  Mita-Cockpit-Linux-x64-v3.2.1.deb
1280a4841e3808af08128d2e61dcca49041434553367bfcec75d36503bcfd4c2  Mita-Cockpit-Linux-x64-v3.2.1.tar.gz
bcfb5ec6469fc7878061e0cb0e91e2c8fbfc9cf987a741d61d8b636062b08e56  Mita-Cockpit-Linux-arm64-v3.2.1.deb
098b80787f084b31f20fa7fb28651a4b47f29dcb92e71071258f10721c2b5f75  Mita-Cockpit-Linux-arm64-v3.2.1.tar.gz
```

---

## ✨ 核心功能 / Key Features

### 1. 零假数据 · 独立目录 AES-256-GCM 账号封装
- **严守零假数据原则**：绝不虚构未导入的账号与假额度，完全像 Cockpit Tools 一样由用户主动导入或安全纳管本机真实凭据。
- **单账号独立封装**：每个账号独占 `data/accounts/<account_id>/{account.json, vault.enc, profile/}`，私钥与 OAuth Token 经纯 Node.js 本机用户绑定主密钥（Scrypt + AES-256-GCM）加密落盘，页面绝不回显明文。
- **规范身份去重与防串号**：按规范邮箱 / Account ID / Token 指纹自动 Upsert；切号前自动反向回写当前生效账号的最新 OAuth Token，防止 Refresh Token 轮换导致掉登录。

### 2. 系统代理实时额度同步 & OAuth 自动续签（v3.2.1 全面升级）
- **严格对齐官方实时接口**：直接通过纯 Node.js 零依赖代理隧道（支持 HTTP CONNECT / HTTPS / SOCKS5h 远程 DNS）请求官方 `chatgpt.com/backend-api/wham/usage`，自动跟随 Windows 原生 WinINet 系统代理、macOS `scutil` 系统代理与环境变量代理，也支持在「备份与设置 → 网络代理」中自定义代理与一键测速。
- **OAuth 自动续签 & 杜绝跨账号串额度**：请求前自动同步同身份磁盘新 Token，过期或遇 `401` 自动向 `auth.openai.com/oauth/token` 续签并加密写回；按 `limit_window_seconds` 精准归类 5h / 周额度及附加试用窗口，彻底不读取可能跨账号污染的本机历史会话日志。

### 3. 默认浏览器隐私模式官方登录 & 同模型一键切换
- **隐私模式防串号登录**：添加账号默认进入「官方登录」，启动隔离临时配置并自动识别系统默认浏览器（Edge `-inprivate` / Chrome `--incognito` / Firefox `-private-window` / Brave / Vivaldi，兼容 Win / macOS / Linux）以隐私窗口打开授权页，关闭弹窗即自动清理临时子进程与端口。
- **多平台官方矢量图标与热切换**：内置 14 个高清官方厂商 SVG（Codex / Claude / Gemini / Cursor / Windsurf / Antigravity / Kiro / GitHub Copilot / Trae / Qoder / DeepSeek / 通义千问 / 智谱 / CodeBuddy），支持 Codex / Claude CLI 原子热切、Windows 托盘右键秒切同模型账号，以及本地 OpenAI 兼容 API 网关（`http://127.0.0.1:18960/v1`）遇 `429` 自动切换下个健康账号。

### 4. 《MiSide》袖珍米塔图标、4K 原版衣柜与衣柜彩蛋
- 全平台桌面图标采用高清无字版袖珍米塔（Windows 多尺寸 `.ico` / macOS Retina `.icns` / Linux `.png`）。
- 右键左上角米塔头像可自由换装 4K 原版《MiSide》米塔衣柜；连续点击 3 次将触发贴合原作的「衣柜打响指」过场动画与疯狂米塔接管彩蛋。

### 5. 零攻击性纯净安全架构 & 双源云端公告
- **针对杀毒软件高兼容性优化**：通过静态安全审计（`npm run verify:av`）强制零 LOLBin（彻底移除 `powershell.exe` / `cmd.exe` / `rundll32.exe` / `icacls` / `reg.exe` / `taskkill` / `.vbs`），移除应用内自覆写更新器（改为纯只读检查更新 + 跳转官方 GitHub Release 下载校验），Windows 采用 `PrivilegesRequired=lowest` 非固实压缩 Inno Setup 标准安装包。
- **接入「米塔公告管理台」**：与「米塔检测」共享双源远程公告机制（GitHub Raw + jsDelivr 自动容灾 + 离线缓存回退），严格拦截非 `https://` 外链。

---

## 🌐 English Overview (Windows · macOS · Linux)

**Mita Cockpit (米塔驾驶舱)** is an open-source, 100% local cross-platform desktop tool for **Windows, macOS (Apple Silicon & Intel), and Linux (x64 & ARM64)** to manage and one-click switch multiple accounts for the same AI coding model/CLI:

- **Isolated Per-Account AES-256-GCM Vault**: Every account is isolated in its own directory with pure-Node machine+user-bound encryption (`v2-local`), canonical identity deduplication, and automatic reverse-sync of rotated OAuth tokens before switching out.
- **Proxy-Aware Live Quota Sync & OAuth Auto-Refresh**: Queries `chatgpt.com/backend-api/wham/usage` directly via a zero-dependency HTTP CONNECT / HTTPS / SOCKS5h proxy client that automatically honors OS system proxies (Windows WinINet / macOS `scutil` / env vars) and auto-refreshes expired OAuth tokens via `auth.openai.com/oauth/token`.
- **Private-Browser Official Login & 429 Failover Gateway**: Launches your default browser in Incognito/InPrivate mode, atomically hot-switches local Codex / Claude CLI configs, and runs a local `127.0.0.1:18960/v1` gateway with automatic 429 failover.
- **Zero-Aggression Security Posture**: Verified by `scripts/verify-av-hygiene.mjs` — zero shell/LOLBin execution, zero self-overwriting dropper logic, read-only HTTPS update check.
- **Direct Downloads (`v3.2.1`)**:
  - Windows Installer (Inno Setup, 29.76 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Setup-v3.2.1.exe
  - Windows Portable (ZIP, 39.05 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Portable-v3.2.1.zip
  - macOS Apple Silicon (ARM64, 38.59 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-macOS-arm64-v3.2.1.tar.gz
  - macOS Intel (x64, 39.85 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-macOS-x64-v3.2.1.tar.gz
  - Linux Debian/Ubuntu (x64 `.deb`, 43.86 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Linux-x64-v3.2.1.deb
  - Linux Universal Portable (x64 `.tar.gz`, 43.86 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.1/Mita-Cockpit-Linux-x64-v3.2.1.tar.gz
- **Official AI Model Comparison Site**: https://compare.mitaaita.com/

---

## 🛠️ 源码运行与全平台打包（开发者）

```bash
# 1. 本地启动服务（需要 Node.js >= 22.0.0）
node src/server.mjs

# 2. 运行零攻击性安全静态审计
npm run verify:av

# 3. 编译多平台图标并打包 macOS + Linux 发行包
python3 launcher/make-icon.py
python3 scripts/build-unix-packages.py --version "3.2.1"
```

```powershell
# 4. 在 Windows 上编译独立启动器 + Inno Setup 安装包 + 便携包 ZIP
powershell -ExecutionPolicy Bypass -File scripts/build-installer.ps1 -Version "3.2.1"
```

## 📄 隐私承诺与开源协议

- 所有账号配置、加密凭据库、主密钥与本地 CLI 备份均仅存于本机数据目录（Windows 便携目录 `data/`、macOS `~/Library/Application Support/MitaCockpit`、Linux `~/.local/share/mita-cockpit`），绝不上传任何用户凭据或对话内容。
- 本项目基于 MIT 协议开源，详见 [LICENSE](LICENSE)。
