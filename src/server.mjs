import { createSwitcher, desktopAvailable } from './codex-switch.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { APP_ROOT, DATA_DIR, safeJsonParse, getVaultSecurityInfo } from './crypto-vault.mjs';
import {
  PLATFORMS,
  ACCOUNTS_DIR,
  CLI_BACKUPS_DIR,
  loadSettings,
  saveSettings,
  listRawAccounts,
  listSanitizedAccounts,
  getRawAccount,
  createAccountRecord,
  updateAccountRecord,
  deleteAccountRecord,
  sanitizeAccount,
  loadSwitchHistory,
  switchAccount,
  cycleNextAccount,
  nextAccount,
  launchIdeAccount,
  cleanIdeAccountCache,
  getTraySummary,
  clearGatewayLogs,
  readGatewayLogs,
  createRedactedSnapshot,
  listSnapshots,
  restoreRedactedSnapshot,
  sweepStaleTempLogins
} from './account-repo.mjs';
import {
  getCliStatusSummary,
  startOfficialLoginSession,
  getLoginSession,
  cancelLoginSession,
  importCurrentCliAccount,
  importFromJsonPayload,
  exportEncryptedAccountPackage,
  importEncryptedAccountPackage
} from './import-flows.mjs';
import { detectDefaultBrowser, openUrlInDefaultBrowser } from './browser-launcher.mjs';
import { scanLocalTools } from './discovery.mjs';
import { getGatewayStatus, startGateway, stopGateway } from './gateway.mjs';
import { refreshAccountQuota, testCodexNetworkConnectivity } from './quota-refresh.mjs';
import { detectOsSystemProxy, resolveEffectiveProxy, normalizeProxyUrl } from './net-proxy.mjs';
import {
  getAppVersion,
  checkForUpdates,
  getCachedUpdateStatus,
  getRemoteAnnouncement,
  getCachedAnnouncementSummary,
  prefetchUpdateAndAnnouncement,
  cleanHttpsUrl
} from './update-service.mjs';

const PUBLIC_DIR = path.join(APP_ROOT, 'public');
const PORT_FILE = path.join(DATA_DIR, 'active-port.txt');
const REA_REPORT_FILE = path.resolve(APP_ROOT, '..', 'rea-toolkit', 'reports', 'cockpit-tools', 'COCKPIT_TOOLS_REA_REPORT.md');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8'
};

let schedulerTimer = null;
const desktopSwitch = createSwitcher();

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on('data', c => {
      bytes += c.length;
      if (bytes > 5 * 1024 * 1024) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try { resolve(safeJsonParse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('Invalid JSON payload')); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function buildBootstrapPayload() {
  const settings = loadSettings();
  return {
    settings,
    desktopAvailable,
    platforms: PLATFORMS,
    accounts: listSanitizedAccounts(),
    accountsRootDir: ACCOUNTS_DIR,
    cliBackupsDir: CLI_BACKUPS_DIR,
    reaReportDir: path.dirname(REA_REPORT_FILE),
    switchHistory: loadSwitchHistory(),
    cliStatus: getCliStatusSummary(),
    tools: scanLocalTools(settings.toolOverrides),
    gateway: getGatewayStatus(),
    snapshots: listSnapshots(),
    vaultSecurity: getVaultSecurityInfo(),
    appVersion: getAppVersion(),
    updateStatus: getCachedUpdateStatus(settings.update),
    announcement: getCachedAnnouncementSummary(),
    networkStatus: {
      osSystemProxy: detectOsSystemProxy(),
      effectiveProxy: resolveEffectiveProxy('https://chatgpt.com/backend-api/wham/usage', settings.network || {})
    },
    defaultBrowser: detectDefaultBrowser(),
    hasReaReport: fs.existsSync(REA_REPORT_FILE)
  };
}

async function runScheduledCheck() {
  const settings = loadSettings();
  const notes = [];
  const now = Date.now();
  if (settings.scheduler.pingActiveAccounts) {
    const actives = listRawAccounts().filter(a => a.isActive && a.accountType !== 'ide_profile');
    for (const a of actives.slice(0, 4)) {
      try {
        const r = await refreshAccountQuota(a.id);
        notes.push(`${a.name}: ${r.ok ? (r.source || 'ok') : (r.error || 'error')}`);
      } catch {}
    }
  }
  const fresh = loadSettings();
  fresh.scheduler.lastRunAt = new Date().toISOString();
  fresh.scheduler.lastSummary = notes.length > 0 ? notes.join(' · ') : '巡检完成（状态正常）';
  saveSettings(fresh);
  return fresh.scheduler;
}

function applyScheduler() {
  if (schedulerTimer) { clearInterval(schedulerTimer); schedulerTimer = null; }
  const s = loadSettings();
  if (s.scheduler.enabled) {
    const ms = Math.max(1, Number(s.scheduler.intervalMinutes) || 15) * 60 * 1000;
    schedulerTimer = setInterval(() => { runScheduledCheck().catch(() => {}); }, ms);
  }
}

function openExplorerPath(targetPath) {
  if (!targetPath) return;
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) throw new Error('目标路径不存在: ' + resolved);
  if (process.platform === 'win32') {
    execFile('explorer.exe', [resolved], { windowsHide: false }, () => {});
  } else if (process.platform === 'darwin') {
    execFile('open', [resolved], () => {});
  } else {
    execFile('xdg-open', [resolved], () => {});
  }
}

async function handleApi(req, res, url, server) {
  const method = req.method || 'GET';
  const pathname = url.pathname;

  const { host, origin } = req.headers;
  if (!/^(127\.0\.0\.1|localhost):\d+$/i.test(host) || (origin && origin !== 'http://' + host)
      || req.headers['sec-fetch-site'] === 'cross-site') {
    return sendJson(res, 403, { error: '仅允许本机同源请求' });
  }

  if (pathname === '/api/health' && method === 'GET') {
    const settings = loadSettings();
    return sendJson(res, 200, {
      ok: true,
      app: 'mita-cockpit',
      version: getAppVersion(),
      brand: settings.brand.appName,
      accounts: listRawAccounts().length,
      gatewayRunning: getGatewayStatus().running,
      now: new Date().toISOString()
    });
  }

  if (pathname === '/api/shutdown' && method === 'POST') {
    sendJson(res, 200, { ok: true, shuttingDown: true });
    setTimeout(async () => {
      try { await stopGateway(); } catch {}
      try { if (fs.existsSync(PORT_FILE)) fs.unlinkSync(PORT_FILE); } catch {}
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 600);
    }, 80);
    return;
  }

  if (pathname === '/api/bootstrap' && method === 'GET') {
    return sendJson(res, 200, buildBootstrapPayload());
  }

  if (pathname === '/api/accounts/tray-summary' && method === 'GET') {
    return sendJson(res, 200, getTraySummary());
  }

  // Accounts CRUD
  if (pathname === '/api/accounts' && method === 'GET') {
    return sendJson(res, 200, { items: listSanitizedAccounts() });
  }
  if (pathname === '/api/accounts' && method === 'POST') {
    const body = await readJsonBody(req);
    const sec = body.apiKey && body.apiKey.trim() ? { apiKey: body.apiKey.trim() } : null;
    const created = createAccountRecord(body, sec);
    return sendJson(res, 201, { ok: true, item: sanitizeAccount(created) });
  }

  // 5-Tab Secure Import & Export Flows
  if (pathname === '/api/import/official-login' && method === 'POST') {
    const body = await readJsonBody(req);
    const session = startOfficialLoginSession(body.platformId || 'codex', body.name || '', {
      privateBrowser: body.privateBrowser !== false
    });
    return sendJson(res, 202, { ok: true, session });
  }
  const loginCancelMatch = pathname.match(/^\/api\/import\/official-login\/([^/]+)\/cancel$/);
  if (loginCancelMatch && method === 'POST') {
    const session = cancelLoginSession(decodeURIComponent(loginCancelMatch[1]));
    return sendJson(res, 200, { ok: true, session });
  }
  const loginSessMatch = pathname.match(/^\/api\/import\/official-login\/([^/]+)$/);
  if (loginSessMatch && method === 'GET') {
    const session = getLoginSession(decodeURIComponent(loginSessMatch[1]));
    if (!session) return sendJson(res, 404, { error: '登录会话不存在或已过期' });
    return sendJson(res, 200, { ok: true, session });
  }
  if (pathname === '/api/import/cli' && method === 'POST') {
    const body = await readJsonBody(req);
    const item = await importCurrentCliAccount(body.kind, body.name || '');
    return sendJson(res, 201, { ok: true, item });
  }
  if (pathname === '/api/import/json' && method === 'POST') {
    const body = await readJsonBody(req);
    const item = await importFromJsonPayload(body);
    return sendJson(res, 201, { ok: true, item });
  }
  if (pathname === '/api/import/vault-bundle' && method === 'POST') {
    const body = await readJsonBody(req);
    const result = importEncryptedAccountPackage(body.bundleText, body.passphrase, Boolean(body.allowDuplicate));
    return sendJson(res, 200, { ok: true, result });
  }
  if (pathname === '/api/export/vault-bundle' && method === 'POST') {
    const body = await readJsonBody(req);
    const bundle = exportEncryptedAccountPackage(body.accountIds || [], body.passphrase || '');
    return sendJson(res, 200, { ok: true, bundle });
  }

  // Switching & per-account actions
  if (pathname === '/api/codex-switch' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!desktopAvailable || body.restart !== true || typeof body.id !== 'string') {
      return sendJson(res, 400, {error:'未确认重启或当前环境不支持桌面换号'});
    }
    if (desktopSwitch.busy()) return sendJson(res, 409, {error:'桌面换号进行中'});
    return sendJson(res, 202, desktopSwitch.start(body.id));
  }
  const task = pathname.match(/^\/api\/codex-switch\/([a-f0-9-]+)(\/cancel)?$/);
  if (task && method === (task[2] ? 'POST' : 'GET')) {
    return sendJson(res, 200, desktopSwitch.status(task[1], Boolean(task[2])));
  }
  if (pathname === '/api/accounts/group/codex/next' && method === 'GET') {
    return sendJson(res, 200, {id:nextAccount('codex').id});
  }
  const accGroupNext = pathname.match(/^\/api\/accounts\/group\/([^/]+)\/next$/);
  if (accGroupNext && method === 'POST') {
    const body = await readJsonBody(req);
    if (desktopSwitch.busy()) return sendJson(res, 409, {error:'桌面换号进行中'});
    const result = cycleNextAccount(decodeURIComponent(accGroupNext[1]), body);
    return sendJson(res, 200, { ok: true, result });
  }
  const accSwitch = pathname.match(/^\/api\/accounts\/([^/]+)\/switch$/);
  if (accSwitch && method === 'POST') {
    const body = await readJsonBody(req);
    if (desktopSwitch.busy()) return sendJson(res, 409, {error:'桌面换号进行中'});
    const result = switchAccount(decodeURIComponent(accSwitch[1]), body);
    return sendJson(res, 200, { ok: true, result });
  }
  const accPing = pathname.match(/^\/api\/accounts\/([^/]+)\/(?:ping|refresh)$/);
  if (accPing && method === 'POST') {
    const result = await refreshAccountQuota(decodeURIComponent(accPing[1]));
    return sendJson(res, 200, { ok: true, result });
  }
  if (pathname === '/api/accounts/refresh-group' && method === 'POST') {
    const body = await readJsonBody(req);
    const targetGroup = body.modelGroup || 'all';
    const list = listRawAccounts().filter(a => targetGroup === 'all' || a.modelGroup === targetGroup);
    const results = [];
    for (const a of list) {
      try { results.push({ id: a.id, name: a.name, ...(await refreshAccountQuota(a.id)) }); }
      catch (err) { results.push({ id: a.id, name: a.name, ok: false, error: err.message }); }
    }
    const okCount = results.filter(r => r.ok).length;
    const failCount = results.length - okCount;
    const firstError = results.find(r => !r.ok)?.error || '';
    return sendJson(res, 200, { ok: true, count: results.length, okCount, failCount, firstError, results });
  }
  const accLaunch = pathname.match(/^\/api\/accounts\/([^/]+)\/launch$/);
  if (accLaunch && method === 'POST') {
    const acc = getRawAccount(decodeURIComponent(accLaunch[1]));
    if (!acc) return sendJson(res, 404, { error: '账号不存在' });
    return sendJson(res, 200, { ok: true, result: launchIdeAccount(acc) });
  }
  const accClean = pathname.match(/^\/api\/accounts\/([^/]+)\/clean$/);
  if (accClean && method === 'POST') {
    return sendJson(res, 200, { ok: true, result: cleanIdeAccountCache(decodeURIComponent(accClean[1])) });
  }
  const accItem = pathname.match(/^\/api\/accounts\/([^/]+)$/);
  if (accItem && method === 'PUT') {
    const body = await readJsonBody(req);
    const updated = updateAccountRecord(decodeURIComponent(accItem[1]), body);
    return sendJson(res, 200, { ok: true, item: sanitizeAccount(updated) });
  }
  if (accItem && method === 'DELETE') {
    const removed = deleteAccountRecord(decodeURIComponent(accItem[1]));
    return sendJson(res, 200, { ok: true, removed });
  }

  // Platform Layout & Settings
  if (pathname === '/api/settings/layout' && method === 'PUT') {
    const body = await readJsonBody(req);
    const s = loadSettings();
    if (Array.isArray(body.visiblePlatforms)) s.visiblePlatforms = body.visiblePlatforms;
    if (Array.isArray(body.railPlatforms)) s.railPlatforms = body.railPlatforms;
    saveSettings(s);
    return sendJson(res, 200, { ok: true, settings: s });
  }
  if (pathname === '/api/settings/brand' && method === 'PUT') {
    const body = await readJsonBody(req);
    const s = loadSettings();
    if (typeof body.appName === 'string' && body.appName.trim()) s.brand.appName = body.appName.trim();
    if (typeof body.badge === 'string' && body.badge.trim()) s.brand.badge = body.badge.trim().slice(0, 4);
    if (body.theme === 'light' || body.theme === 'dark') s.brand.theme = body.theme;
    if (typeof body.alertThresholdPct === 'number') s.brand.alertThresholdPct = Math.min(99, Math.max(10, body.alertThresholdPct));
    saveSettings(s);
    return sendJson(res, 200, { ok: true, settings: s });
  }
  if (pathname === '/api/scheduler' && method === 'PUT') {
    const body = await readJsonBody(req);
    const s = loadSettings();
    if (typeof body.enabled === 'boolean') s.scheduler.enabled = body.enabled;
    if (typeof body.intervalMinutes === 'number') s.scheduler.intervalMinutes = Math.max(1, Math.min(1440, body.intervalMinutes));
    if (typeof body.pingActiveAccounts === 'boolean') s.scheduler.pingActiveAccounts = body.pingActiveAccounts;
    if (typeof body.autoResetExpiredQuotas === 'boolean') s.scheduler.autoResetExpiredQuotas = body.autoResetExpiredQuotas;
    saveSettings(s);
    applyScheduler();
    return sendJson(res, 200, { ok: true, settings: s });
  }
  if (pathname === '/api/scheduler/run' && method === 'POST') {
    return sendJson(res, 200, { ok: true, scheduler: await runScheduledCheck() });
  }

  if (pathname === '/api/settings/network' && method === 'PUT') {
    const body = await readJsonBody(req);
    const s = loadSettings();
    const mode = ['auto', 'custom', 'direct'].includes(body.proxyMode) ? body.proxyMode : 'auto';
    const rawUrl = typeof body.proxyUrl === 'string' ? body.proxyUrl.trim() : '';
    const norm = rawUrl ? normalizeProxyUrl(rawUrl) : '';
    if (mode === 'custom' && rawUrl && !norm) {
      return sendJson(res, 400, { error: '代理地址格式无效，请使用如 http://127.0.0.1:7897 或 socks5://127.0.0.1:7897' });
    }
    s.network = { proxyMode: mode, proxyUrl: norm };
    saveSettings(s);
    return sendJson(res, 200, {
      ok: true,
      network: s.network,
      networkStatus: {
        osSystemProxy: detectOsSystemProxy(),
        effectiveProxy: resolveEffectiveProxy('https://chatgpt.com/backend-api/wham/usage', s.network)
      }
    });
  }
  if (pathname === '/api/network/test' && method === 'POST') {
    const body = await readJsonBody(req);
    const s = loadSettings();
    const probeCfg = body && (body.proxyMode || body.proxyUrl !== undefined)
      ? { proxyMode: body.proxyMode || 'auto', proxyUrl: normalizeProxyUrl(body.proxyUrl || '') }
      : (s.network || {});
    const result = await testCodexNetworkConnectivity(probeCfg);
    return sendJson(res, 200, { ok: true, result });
  }

  // Gateway
  if (pathname === '/api/gateway/status' && method === 'GET') return sendJson(res, 200, getGatewayStatus());
  if (pathname === '/api/gateway/start' && method === 'POST') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, { ok: true, gateway: await startGateway(body.port) });
  }
  if (pathname === '/api/gateway/stop' && method === 'POST') {
    return sendJson(res, 200, { ok: true, gateway: await stopGateway() });
  }
  if (pathname === '/api/gateway/config' && method === 'PUT') {
    const body = await readJsonBody(req);
    const s = loadSettings();
    if (typeof body.port === 'number' && body.port >= 1024 && body.port <= 65535) s.gateway.port = body.port;
    if (typeof body.defaultModelGroup === 'string') s.gateway.defaultModelGroup = body.defaultModelGroup;
    if (typeof body.autoFailoverOn429 === 'boolean') s.gateway.autoFailoverOn429 = body.autoFailoverOn429;
    if (typeof body.requireLocalAuth === 'boolean') s.gateway.requireLocalAuth = body.requireLocalAuth;
    if (typeof body.localApiKey === 'string' && body.localApiKey.trim()) s.gateway.localApiKey = body.localApiKey.trim();
    if (typeof body.logRequests === 'boolean') s.gateway.logRequests = body.logRequests;
    saveSettings(s);
    return sendJson(res, 200, { ok: true, gateway: getGatewayStatus() });
  }
  if (pathname === '/api/gateway/logs' && method === 'GET') return sendJson(res, 200, { items: readGatewayLogs(100) });
  if (pathname === '/api/gateway/logs' && method === 'DELETE') { clearGatewayLogs(); return sendJson(res, 200, { ok: true }); }

  // Local Radar & Explorer
  if (pathname === '/api/tools/scan' && method === 'GET') return sendJson(res, 200, scanLocalTools(loadSettings().toolOverrides));
  if (pathname === '/api/tools/override' && method === 'POST') {
    const body = await readJsonBody(req);
    const s = loadSettings();
    if (!body.toolId) return sendJson(res, 400, { error: '缺少 toolId' });
    s.toolOverrides[body.toolId] = { exePath: (body.exePath || '').trim() };
    saveSettings(s);
    return sendJson(res, 200, { ok: true });
  }
  if (pathname === '/api/open-path' && method === 'POST') {
    const body = await readJsonBody(req);
    openExplorerPath(body.path);
    return sendJson(res, 200, { ok: true });
  }
  if (pathname === '/api/open-url' && method === 'POST') {
    const body = await readJsonBody(req);
    try {
      const launch = openUrlInDefaultBrowser(body.url, { privateMode: Boolean(body.privateMode) });
      return sendJson(res, 200, { ok: true, launch });
    } catch (err) {
      return sendJson(res, 400, { error: String(err?.message || err) });
    }
  }

  // Snapshots & REA Archive
  if (pathname === '/api/snapshots' && method === 'GET') return sendJson(res, 200, { items: listSnapshots() });
  if (pathname === '/api/snapshots' && method === 'POST') {
    const body = await readJsonBody(req);
    return sendJson(res, 201, { ok: true, item: createRedactedSnapshot(body.label || '') });
  }
  const snapRestore = pathname.match(/^\/api\/snapshots\/([^/]+)\/restore$/);
  if (snapRestore && method === 'POST') {
    restoreRedactedSnapshot(decodeURIComponent(snapRestore[1]));
    applyScheduler();
    return sendJson(res, 200, { ok: true });
  }
  if (pathname === '/api/export-config' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="mita-cockpit-metadata.json"'
    });
    return res.end(JSON.stringify({ settings: loadSettings(), accounts: listSanitizedAccounts() }, null, 2));
  }
  if (pathname === '/api/rea-report' && method === 'GET') {
    if (!fs.existsSync(REA_REPORT_FILE)) return sendJson(res, 404, { error: 'REA 报告不存在' });
    return sendJson(res, 200, { ok: true, path: REA_REPORT_FILE, markdown: fs.readFileSync(REA_REPORT_FILE, 'utf8') });
  }

  // Software Update Service & Remote Announcement
  if (pathname === '/api/update/status' && method === 'GET') {
    const s = loadSettings();
    return sendJson(res, 200, {
      ok: true,
      currentVersion: getAppVersion(),
      config: s.update,
      status: getCachedUpdateStatus(s.update)
    });
  }
  if (pathname === '/api/update/check' && method === 'POST') {
    const s = loadSettings();
    const status = await checkForUpdates(s.update, { forceRefresh: true });
    return sendJson(res, 200, { ok: true, status });
  }
  if (pathname === '/api/update/config' && method === 'PUT') {
    const body = await readJsonBody(req);
    const s = loadSettings();
    const next = { ...s.update };
    if (typeof body.autoCheckOnStart === 'boolean') next.autoCheckOnStart = body.autoCheckOnStart;
    if (typeof body.channel === 'string' && body.channel.trim()) next.channel = body.channel.trim().slice(0, 24);
    if (typeof body.repo === 'string' && body.repo.trim()) next.repo = body.repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '').slice(0, 120);
    if (typeof body.branch === 'string' && body.branch.trim()) next.branch = body.branch.trim().slice(0, 60);
    if (typeof body.manifestFile === 'string' && body.manifestFile.trim()) next.manifestFile = body.manifestFile.trim().replace(/^\/+/, '').slice(0, 160);
    if (typeof body.announcementFile === 'string' && body.announcementFile.trim()) next.announcementFile = body.announcementFile.trim().replace(/^\/+/, '').slice(0, 160);
    if (typeof body.customManifestUrl === 'string') {
      const raw = body.customManifestUrl.trim();
      if (raw && !cleanHttpsUrl(raw, '')) return sendJson(res, 400, { error: '自定义更新源 URL 必须为 https:// 协议' });
      next.customManifestUrl = raw ? cleanHttpsUrl(raw, '') : '';
    }
    if (typeof body.customAnnouncementUrl === 'string') {
      const raw = body.customAnnouncementUrl.trim();
      if (raw && !cleanHttpsUrl(raw, '')) return sendJson(res, 400, { error: '自定义公告源 URL 必须为 https:// 协议' });
      next.customAnnouncementUrl = raw ? cleanHttpsUrl(raw, '') : '';
    }
    if (typeof body.skippedVersion === 'string') next.skippedVersion = body.skippedVersion.trim().slice(0, 32);
    s.update = next;
    saveSettings(s);
    return sendJson(res, 200, { ok: true, config: s.update, status: getCachedUpdateStatus(s.update) });
  }
  if (pathname === '/api/announcement' && method === 'GET') {
    const s = loadSettings();
    const force = url.searchParams.get('refresh') === '1';
    const ann = await getRemoteAnnouncement(s.update, { forceRefresh: force });
    return sendJson(res, 200, { ok: true, announcement: ann });
  }

  return sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
}

function serveStatic(req, res, url) {
  let reqPath = url.pathname === '/' ? '/index.html' : url.pathname;
  reqPath = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
  const full = path.join(PUBLIC_DIR, reqPath);
  if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not Found');
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(full).pipe(res);
}

async function listenWithFallback(server, startPort) {
  for (let p = startPort; p < startPort + 20; p++) {
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(p, '127.0.0.1', () => resolve());
      });
      return p;
    } catch (err) {
      if (err.code !== 'EADDRINUSE') throw err;
    }
  }
  throw new Error('无法找到可用端口');
}

async function main() {
  sweepStaleTempLogins();
  const settings = loadSettings();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, url, server).catch(err => {
        if (!res.headersSent) sendJson(res, 500, { error: String(err?.message || err) });
      });
      return;
    }
    serveStatic(req, res, url);
  });

  const preferredPort = Number(process.env.MITA_COCKPIT_PORT || 18950);
  const actualPort = await listenWithFallback(server, preferredPort);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PORT_FILE, String(actualPort), 'utf8');
  if (settings.gateway.enabled) startGateway(settings.gateway.port).catch(() => {});
  applyScheduler();
  setTimeout(() => prefetchUpdateAndAnnouncement(loadSettings().update), 1200);
  console.log(`[mita-cockpit v${getAppVersion()}] Ready on http://127.0.0.1:${actualPort}`);
}

main().catch(err => {
  console.error('[mita-cockpit] Fatal startup error:', err);
  process.exit(1);
});
