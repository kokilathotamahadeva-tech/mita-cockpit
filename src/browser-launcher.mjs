import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';

let cachedBrowserInfo = null;
let cachedAt = 0;

function getWindowsBrowserCandidates() {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  return [
    { name: 'Microsoft Edge', privateArgs: ['-inprivate'], paths: [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    ] },
    { name: 'Google Chrome', privateArgs: ['--incognito'], paths: [
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe')
    ] },
    { name: 'Brave', privateArgs: ['--incognito'], paths: [
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
    ] },
    { name: 'Mozilla Firefox', privateArgs: ['-private-window'], paths: [
      path.join(pf, 'Mozilla Firefox', 'firefox.exe'),
      path.join(pf86, 'Mozilla Firefox', 'firefox.exe')
    ] },
    { name: 'Vivaldi', privateArgs: ['--incognito'], paths: [
      path.join(local, 'Vivaldi', 'Application', 'vivaldi.exe'),
      path.join(pf, 'Vivaldi', 'Application', 'vivaldi.exe')
    ] }
  ];
}

function getMacBrowserCandidates() {
  return [
    { name: 'Google Chrome', privateArgs: ['--incognito'], paths: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] },
    { name: 'Microsoft Edge', privateArgs: ['-inprivate'], paths: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'] },
    { name: 'Brave', privateArgs: ['--incognito'], paths: ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'] },
    { name: 'Mozilla Firefox', privateArgs: ['-private-window'], paths: ['/Applications/Firefox.app/Contents/MacOS/firefox'] }
  ];
}

function findLinuxBin(names) {
  const dirs = (process.env.PATH || '').split(':').filter(Boolean);
  for (const name of names) {
    for (const d of dirs) {
      const full = path.join(d, name);
      try { if (fs.existsSync(full) && fs.statSync(full).isFile()) return full; } catch {}
    }
  }
  return '';
}

function getLinuxBrowserCandidates() {
  return [
    { name: 'Google Chrome', privateArgs: ['--incognito'], bins: ['google-chrome', 'google-chrome-stable'] },
    { name: 'Microsoft Edge', privateArgs: ['-inprivate'], bins: ['microsoft-edge', 'microsoft-edge-stable'] },
    { name: 'Chromium', privateArgs: ['--incognito'], bins: ['chromium', 'chromium-browser'] },
    { name: 'Brave', privateArgs: ['--incognito'], bins: ['brave-browser'] },
    { name: 'Mozilla Firefox', privateArgs: ['-private-window'], bins: ['firefox'] }
  ];
}

// Pure filesystem cross-platform browser detection — zero external helper subprocesses!
export function detectDefaultBrowser(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedBrowserInfo && now - cachedAt < 60_000) {
    return cachedBrowserInfo;
  }

  if (process.platform === 'win32' || process.platform === 'darwin') {
    const list = process.platform === 'win32' ? getWindowsBrowserCandidates() : getMacBrowserCandidates();
    for (const cand of list) {
      for (const p of cand.paths) {
        if (fs.existsSync(p)) {
          cachedBrowserInfo = { detected: true, name: cand.name, exePath: p, privateArgs: cand.privateArgs, supportsPrivateMode: true };
          cachedAt = now;
          return cachedBrowserInfo;
        }
      }
    }
  } else {
    for (const cand of getLinuxBrowserCandidates()) {
      const found = findLinuxBin(cand.bins);
      if (found) {
        cachedBrowserInfo = { detected: true, name: cand.name, exePath: found, privateArgs: cand.privateArgs, supportsPrivateMode: true };
        cachedAt = now;
        return cachedBrowserInfo;
      }
    }
  }

  cachedBrowserInfo = { detected: false, name: '系统浏览器', exePath: '', privateArgs: [], supportsPrivateMode: false };
  cachedAt = now;
  return cachedBrowserInfo;
}

export function openUrlInDefaultBrowser(rawUrl, { privateMode = false } = {}) {
  const cleaned = String(rawUrl || '').trim();
  let parsed;
  try { parsed = new URL(cleaned); } catch { throw new Error('无效的 URL 格式'); }
  if (parsed.protocol !== 'https:') throw new Error('仅允许打开安全的 https:// 官方地址');

  const info = detectDefaultBrowser();
  if (privateMode && info.exePath && fs.existsSync(info.exePath) && info.privateArgs.length > 0) {
    const child = spawn(info.exePath, [...info.privateArgs, parsed.href], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
    return { ok: true, privateMode: true, browserName: info.name, privateFlag: info.privateArgs.join(' '), url: parsed.href };
  }

  if (process.platform === 'win32') {
    execFile('explorer.exe', [parsed.href], { windowsHide: false }, () => {});
  } else if (process.platform === 'darwin') {
    execFile('open', [parsed.href], () => {});
  } else {
    execFile('xdg-open', [parsed.href], () => {});
  }
  return { ok: true, privateMode: false, browserName: '默认浏览器', privateFlag: '', url: parsed.href };
}
