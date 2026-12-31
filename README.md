<div align="center">

# 米塔驾驶舱 (Mita Cockpit)

**跨平台本地同模型多账号独立封装 · 本机实测生效核验 · 内嵌 2fa.fun 登录助手 · 系统代理实时额度同步与 429 自动故障接管**

**全平台桌面版：Windows · macOS (Apple Silicon / Intel) · Linux (x64 / ARM64)**

*Cross-Platform Local Multi-Account AI Switcher, Live Disk-Verified Active Account Detection, Embedded 2fa.fun Login Assistant, Proxy-Aware Live Quota Sync & Local 429-Failover API Gateway for Windows, macOS, and Linux*

[![Latest Release](https://img.shields.io/badge/版本-v3.2.2%20全平台正式版-2563eb?style=for-the-badge)](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/latest)
[![Windows](https://img.shields.io/badge/Windows-Inno%20Setup%20安装包%20(29.8MB)-16a34a?style=for-the-badge)](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Setup-v3.2.2.exe)
[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon%20%2F%20Intel-0f172a?style=for-the-badge)](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-macOS-arm64-v3.2.2.tar.gz)
[![Linux](https://img.shields.io/badge/Linux-.deb%20%2F%20.tar.gz-d97706?style=for-the-badge)](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Linux-x64-v3.2.2.deb)
[![Official Site](https://img.shields.io/badge/官方模型对比站-compare.mitaaita.com-7c3aed?style=for-the-badge)](https://compare.mitaaita.com/)

</div>

---

## ⬇️ 全平台一键下载（内置运行时 · 免装 Node.js · 零攻击性纯净构建）

> 🔗 **官方 AI 模型对比站**：[https://compare.mitaaita.com/](https://compare.mitaaita.com/)  
> 🧪 **兄弟项目 · 米塔检测 (Mita Detector)**：[kokilathotamahadeva-tech/mitaaita](https://github.com/kokilathotamahadeva-tech/mitaaita)  
> 🚀 **Releases 发行页（始终指向最新版）**：[https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/latest](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/latest)

| 平台 | 架构 / 适用系统 | 安装包类型 | 大小 | 一键直链下载 |
| :--- | :--- | :--- | :---: | :---: |
| **Windows** | Windows 10 / 11 (x64) | 标准 Inno Setup 简体中文安装包（推荐，免管理员） | 29.77 MB | [**⬇️ 下载 Setup.exe**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Setup-v3.2.2.exe) |
| **Windows** | Windows 10 / 11 (x64) | 免安装便携压缩包 | 39.06 MB | [**📦 下载 Portable.zip**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Portable-v3.2.2.zip) |
| **macOS** | Apple Silicon (M1 / M2 / M3 / M4) | `米塔驾驶舱.app` + 一键安装脚本 | 38.60 MB | [**🍎 下载 macOS ARM64**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-macOS-arm64-v3.2.2.tar.gz) |
| **macOS** | Intel Mac (x64) | `米塔驾驶舱.app` + 一键安装脚本 | 39.86 MB | [**🍎 下载 macOS Intel**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-macOS-x64-v3.2.2.tar.gz) |
| **Linux** | Ubuntu / Debian / Mint (x64 / amd64) | 标准 `.deb` 安装包 | 43.87 MB | [**🐧 下载 Linux x64 .deb**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Linux-x64-v3.2.2.deb) |
| **Linux** | 全发行版通用 (x64：Arch / Fedora / CentOS 等) | 免 root 便携压缩包 | 43.87 MB | [**📦 下载 Linux x64 .tar.gz**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Linux-x64-v3.2.2.tar.gz) |
| **Linux** | Ubuntu / Debian / 树莓派 (ARM64) | 标准 `.deb` 安装包 | 43.65 MB | [**🐧 下载 Linux ARM64 .deb**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Linux-arm64-v3.2.2.deb) |
| **Linux** | 全发行版通用 (ARM64) | 免 root 便携压缩包 | 43.65 MB | [**📦 下载 Linux ARM64 .tar.gz**](https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Linux-arm64-v3.2.2.tar.gz) |

---

### ⚡ 三端一行命令自动下载并安装

#### Windows (PowerShell)
```powershell
Invoke-WebRequest -Uri "https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Setup-v3.2.2.exe" -OutFile "$env:USERPROFILE\Downloads\Mita-Cockpit-Setup-v3.2.2.exe"; Start-Process "$env:USERPROFILE\Downloads\Mita-Cockpit-Setup-v3.2.2.exe"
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
> Ubuntu / Debian 也可下载 `.deb` 后执行 `sudo apt install ./Mita-Cockpit-Linux-x64-v3.2.2.deb`，装完后运行 `mita-cockpit` 或从应用菜单点「米塔驾驶舱」启动（无图形环境支持 `mita-cockpit --no-browser`，停止服务运行 `mita-cockpit --stop`）。账号加密库保存于 `~/.local/share/mita-cockpit`。

---

### 🔒 全平台 SHA-256 校验值（`v3.2.2`）

```text
c2242f1cb8cade7785a284f20d7f5dec1e8226e6873336b62cf5f105ceee83fd  Mita-Cockpit-Setup-v3.2.2.exe
c2929dcc8ea84d65e148185d2115f794ed73c361f6d37639d1680543ff36e0ac  Mita-Cockpit-Portable-v3.2.2.zip
befe8240e2a28a6cff498092a23f7ba295c85fe9630278edfa9e07ba1379a167  Mita-Cockpit-macOS-arm64-v3.2.2.tar.gz
c783ef8abc2f2427978e68455e5bbe53a435931b5b952c91b3cc23d2211f20fc  Mita-Cockpit-macOS-x64-v3.2.2.tar.gz
55428e9d4f7f3771f253c0eb538715b738a8f9ff8012dd1a3799e0fb484e7e88  Mita-Cockpit-Linux-x64-v3.2.2.deb
4d926c26b92c431fca6dd90dc66a91a55c5a76e191fa2e53c6d1f92377661bd0  Mita-Cockpit-Linux-x64-v3.2.2.tar.gz
f16e6dd89bc5146090875a495fe604a5ec6fdbee709eaa13129e98bda8f8bffe  Mita-Cockpit-Linux-arm64-v3.2.2.deb
ed731a9a022201add506684cae6c17eaaa6a62b08c11e773c4c6a627114e68db  Mita-Cockpit-Linux-arm64-v3.2.2.tar.gz
```

---

## ✨ 核心功能 / Key Features

### 1. 本机实测生效核验 & 零假数据独立加密封装（v3.2.2 全面重构）
- **以本机真实运行配置为唯一事实来源**：Codex 与 Claude 的「当前生效账号」实时比对本机 `~/.codex/auth.json` 与 `~/.claude/settings.json`（支持窗口获焦与定时自动同步），外部切号瞬间感知，隔离登录新号绝不伪造已切换；切号只原子切换 `auth.json` 绝不覆盖你的 `config.toml`，切出前自动反向回写当前生效账号最新轮换的 OAuth Token。
- **严守零假数据原则**：绝不虚构未导入的账号与假额度，每账号独占 `data/accounts/<account_id>/{account.json, vault.enc, profile/}`，经纯 Node.js 本机用户绑定主密钥（Scrypt + AES-256-GCM）加密落盘。

### 2. 默认浏览器隐私登录 + 内嵌 `2fa.fun` + 防误触锁定（v3.2.2 新增）
- **右侧直嵌 `https://2fa.fun/`**：添加账号弹窗右侧内嵌 `2fa.fun` 2FA 验证码生成器（切换左侧导入标签不重载、支持剪贴板复制），并内置纯浏览器本地离线 RFC 6238 TOTP 算码作为断网备用。
- **防误触锁定 & 登录成功反馈面板**：登录窗开启点外部空白不关闭、授权等待中防误关二次确认与防误切保护；登录成功即展示翠绿反馈卡片（含本机生效/备用状态与 5h/周实时额度），支持一键立即切换或继续登录下个账号。
- **隐私模式官方登录**：自动识别系统默认浏览器（Edge `-inprivate` / Chrome `--incognito` / Firefox `-private-window` / Brave / Vivaldi，兼容 Win / macOS / Linux）以隐私窗口打开授权页。

### 3. 系统代理实时额度同步 & OAuth 自动续签
- **严格对齐官方实时接口**：通过纯 Node.js 零依赖代理隧道（HTTP CONNECT / HTTPS / SOCKS5h）直查 `chatgpt.com/backend-api/wham/usage`，自动跟随 Windows 原生 WinINet 系统代理、macOS `scutil` 系统代理与环境变量代理，并支持自定义代理与一键连通测试。
- **OAuth 自动续签 & 429 自动故障接管**：过期或遇 `401` 自动向 `auth.openai.com/oauth/token` 续签并加密写回；内置本地 OpenAI 兼容 API 网关（`http://127.0.0.1:18960/v1`）与 Windows 系统托盘右键秒切。

### 4. 《MiSide》袖珍米塔图标、4K 原版衣柜与升级版衣柜彩蛋
- 全平台桌面图标采用高清无字版袖珍米塔；右键左上角头像可自由换装 4K 原版《MiSide》米塔衣柜；连点 3 次触发衣柜打响指剧情彩蛋，疯狂米塔对话窗中「我想离开」按钮前 **3 次点击**均会丝滑躲避并伴随逐级台词与闪屏，第 4 次才放行（`Esc` 随时退出）。

### 5. 零攻击性纯净安全架构 & 双源云端公告
- 通过静态安全审计（`npm run verify:av`）强制零 LOLBin、零应用内自覆写更新器；Windows 采用 `PrivilegesRequired=lowest` 非固实压缩 Inno Setup 标准安装包；与「米塔检测」共享「米塔公告管理台」双源云端公告体系。

---

## 🌐 English Overview (Windows · macOS · Linux)

**Mita Cockpit (米塔驾驶舱)** is an open-source, 100% local cross-platform desktop tool for **Windows, macOS (Apple Silicon & Intel), and Linux (x64 & ARM64)** to manage and one-click switch multiple accounts for the same AI coding model/CLI:

- **Live Disk-Verified Active Account Detection**: Always verifies active Codex / Claude accounts directly against live `~/.codex/auth.json` and `~/.claude/settings.json` (never stale flags, never clobbers `config.toml`), automatically syncing external switches on window focus.
- **Embedded `2fa.fun` + Anti-Misclick Login Flow**: Side-by-side embedded `2fa.fun` TOTP panel (plus offline WebCrypto RFC 6238 fallback), anti-misclick backdrop/tab lock during OAuth, and clear post-login success cards with one-click switch.
- **Proxy-Aware Live Quota Sync & OAuth Auto-Refresh**: Queries `chatgpt.com/backend-api/wham/usage` through a zero-dependency HTTP CONNECT / HTTPS / SOCKS5h client honoring OS system proxies and auto-refreshing expired OAuth tokens.
- **Direct Downloads (`v3.2.2`)**:
  - Windows Installer (Inno Setup, 29.77 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Setup-v3.2.2.exe
  - Windows Portable (ZIP, 39.06 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Portable-v3.2.2.zip
  - macOS Apple Silicon (ARM64, 38.60 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-macOS-arm64-v3.2.2.tar.gz
  - macOS Intel (x64, 39.86 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-macOS-x64-v3.2.2.tar.gz
  - Linux Debian/Ubuntu (x64 `.deb`, 43.87 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Linux-x64-v3.2.2.deb
  - Linux Universal Portable (x64 `.tar.gz`, 43.87 MB): https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/download/v3.2.2/Mita-Cockpit-Linux-x64-v3.2.2.tar.gz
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
python3 scripts/build-unix-packages.py --version "3.2.2"
```

```powershell
# 4. 在 Windows 上编译独立启动器 + Inno Setup 安装包 + 便携包 ZIP
powershell -ExecutionPolicy Bypass -File scripts/build-installer.ps1 -Version "3.2.2"
```

## 📄 隐私承诺与开源协议

- 所有账号配置、加密凭据库、主密钥与本地 CLI 备份均仅存于本机数据目录（Windows 便携目录 `data/`、macOS `~/Library/Application Support/MitaCockpit`、Linux `~/.local/share/mita-cockpit`），绝不上传任何用户凭据或对话内容。
- 本项目基于 MIT 协议开源，详见 [LICENSE](LICENSE)。
