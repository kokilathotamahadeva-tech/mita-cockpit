import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { getCodexHome, getRawAccount, readAccountSecret, computeCanonicalIdentity, switchAccount } from './account-repo.mjs';
import { parseCodexAuthMetadata, refreshAccountQuota } from './quota-refresh.mjs';

const bridge = path.join(import.meta.dirname, 'DesktopBridge.exe');
export const desktopAvailable = process.platform === 'win32' && fs.existsSync(bridge)
  && path.resolve(getCodexHome()) === path.join(os.homedir(), '.codex');

async function command(action) {
  if (!desktopAvailable) throw new Error('桌面换号需要 Windows 默认 Codex 目录和桌面组件，可选择仅同步 CLI');
  try {
    const {stdout} = await promisify(execFile)(bridge, [action], {windowsHide:true, timeout:action === 'quit' ? 35000 : 5000});
    if (action !== 'start' && !['window','running','stopped','missing'].includes(stdout)) throw new Error();
    return stdout;
  } catch {
    if (action === 'quit') throw new Error('Codex 未接受退出请求，已停止切换。请检查客户端是否有待处理的对话框');
    throw new Error('无法操作桌面实例，请检查 Codex 是否以同一用户启动');
  }
}

function credentials(id) {
  const a = getRawAccount(id);
  if (a?.accountType !== 'cli_codex' || a.id !== id) throw new Error('找不到 Codex 账号');
  if (!a.syncCliOnSwitch) throw new Error('请先在账号设置中开启切号时同步本机 CLI');
  const raw = readAccountSecret(id).codexAuthRaw;
  const meta = parseCodexAuthMetadata(raw);
  const cid = computeCanonicalIdentity({modelGroup:'codex', codexAuthRaw:raw});
  if (!cid || cid !== a.canonicalIdentity || !meta.hasOAuthToken) throw new Error('请先导入匹配的 Codex OAuth 登录信息');
  return { exp:meta.accessExpMs, status:a.lastPingStatus, active:a.isActive };
}

export function createSwitcher({ desktop = command, refresh = refreshAccountQuota, pause = delay } = {}) {
  let current;
  async function run(job, id) {
    const step = (index, info) => {
      if (job.cancelled) throw new Error('已取消，未切换账号');
      job.index = index;
      job.notes[index] = info;
    };
    try {
      step(0, '检查 Windows 默认桌面实例');
      const initial = await desktop('status');
      if (initial === 'missing') throw new Error('没有找到 Windows 商店版 Codex，可选择仅同步 CLI');
      const config = path.join(getCodexHome(), 'config.toml');
      if (fs.existsSync(config) && /^\s*cli_auth_credentials_store\s*=\s*['"](keyring|ephemeral|auto)['"]/mi.test(fs.readFileSync(config, 'utf8'))) {
        throw new Error('此实例未明确使用文件登录，无法保证桌面身份同步');
      }
      job.notes[0] = initial === 'stopped' ? '默认实例未运行' : '已找到默认实例';
      step(1, '正在核验 OAuth 登录信息');
      const before = credentials(id);
      const renew = !before.exp || before.exp <= Date.now() + 120000 || ['http_401','auth_required'].includes(before.status);
      if (renew) {
        job.notes[1] = '正在刷新并核验登录信息';
        const result = await refresh(id);
        if (!result.ok) throw new Error('登录信息验证失败，请检查网络或重新授权');
      }
      const checked = credentials(id);
      if (checked.exp && checked.exp <= Date.now()) throw new Error('登录已过期，请重新授权');
      job.notes[1] = checked.exp ? '登录有效期至 ' + new Date(checked.exp).toLocaleString('zh-CN') : '已通过在线验证';
      step(2, '检查实例占用');
      const state = await desktop('status');
      if (state === 'missing') throw new Error('未找到默认实例');
      job.notes[2] = checked.active ? '将重新加载当前账号' : '已锁定本次切换';
      step(3, '正在自动关闭原实例');
      if (state !== 'stopped') {
        if (state === 'window') await desktop('close');
        let stopped = false;
        for (let i = 0; i < 36; i++) {
          if (i === (state === 'window' ? 2 : 0)) {
            step(3, '正在请求 Windows 自动退出后台的 Codex');
            await desktop('quit');
          }
          step(3, '正在等待原实例完成退出');
          await pause(550);
          const status = await desktop('status');
          if (status === 'missing') throw new Error('无法确认原实例状态，已停止切换');
          if (status === 'stopped') {
            stopped = true;
            break;
          }
        }
        if (!stopped) throw new Error('原实例退出超时，未写入新账号。请检查客户端是否有待处理的对话框');
        job.notes[3] = '原实例已退出';
      } else { job.notes[3] = '无需停止'; job.skipped.push(3); }
      step(4, '复核账号和登录状态');
      if (await desktop('status') !== 'stopped') throw new Error('实例重新启动，已停止写入');
      const latest = credentials(id);
      if (latest.exp && latest.exp <= Date.now()) throw new Error('目标账号登录已过期');
      job.notes[4] = renew ? '已重新验证登录信息' : '凭据有效，无需续签';
      step(5, '保存原账号并写入新登录信息');
      const r = switchAccount(id, {reason:'desktop'});
      job.written = true;
      job.notes[5] = r.cliSync.backups.length ? '已加密备份并核验本机身份' : '已核验本机身份';
      step(6, '正在启动 Codex 客户端');
      await desktop('start');
      for (let i = 0; i < 36; i++) {
        await pause(550);
        if (await desktop('status') !== 'window') continue;
        if (!getRawAccount(id)?.isActive) throw new Error('客户端启动后本机身份已变化，请重新检查登录状态');
        job.notes[6] = '已检测到新窗口，本机登录文件与目标账号一致';
        job.state = 'done';
        return;
      }
      throw new Error('未检测到新窗口，请手动打开 Codex 检查账号');
    } catch (err) {
      job.state = job.cancelled ? 'cancelled' : 'failed';
      job.notes[job.index] = (job.written ? '本机登录文件已切换。' : '') + err.message;
    }
  }
  return {
    busy: () => current?.state === 'running',
    start(id) {
      if (current?.state === 'running') throw new Error('已有换号任务进行中');
      const job = {key:randomUUID(), state:'running', index:0, notes:[], skipped:[], written:false};
      current = job;
      void run(job, id);
      return job;
    },
    status(key, cancel = false) {
      if (!current || current.key !== key) throw new Error('换号任务不存在或已结束');
      if (cancel && !current.written && current.state === 'running') current.cancelled = true;
      return current;
    }
  };
}
