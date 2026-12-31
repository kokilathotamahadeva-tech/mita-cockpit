import fs from 'node:fs';
import path from 'node:path';
import { safeJsonParse } from './crypto-vault.mjs';
import {
  getRawAccount,
  readAccountSecret,
  writeAccountSecret,
  updateAccountRecord,
  loadSettings,
  getCodexHome,
  getAccountDir,
  computeCanonicalIdentity
} from './account-repo.mjs';
import { estimateDirSize } from './discovery.mjs';
import { proxyRequest, detectOsSystemProxy, resolveEffectiveProxy } from './net-proxy.mjs';

const DEFAULT_CODEX_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const CODEX_USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
const OPENAI_TOKEN_URL = 'https://auth.openai.com/oauth/token';

function buildCodexUserAgent() {
  const osTag = process.platform === 'darwin' ? 'macOS' : process.platform === 'linux' ? 'Linux' : 'Windows';
  const archTag = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  return `codex_cli_rs/0.104.0 (${osTag}; ${archTag})`;
}

function decodeJwtPayload(jwt) {
  if (!jwt || typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    return safeJsonParse(Buffer.from(b64 + pad, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

export function parseCodexAuthMetadata(rawJson) {
  const meta = {
    email: '',
    userId: '',
    accountId: '',
    planTag: '',
    subscriptionUntil: null,
    authMode: '未知',
    hasOAuthToken: false,
    clientId: DEFAULT_CODEX_CLIENT_ID,
    accessExpMs: null,
    accessIatMs: null
  };
  if (!rawJson || !rawJson.trim()) return meta;
  let parsed;
  try { parsed = safeJsonParse(rawJson); } catch { return meta; }
  if (!parsed || typeof parsed !== 'object') return meta;

  const accessToken = parsed?.tokens?.access_token || parsed?.access_token || '';
  const idToken = parsed?.tokens?.id_token || parsed?.id_token || '';
  if (accessToken) {
    meta.hasOAuthToken = true;
    meta.authMode = 'OAuth 登录';
  } else if (parsed.OPENAI_API_KEY) {
    meta.authMode = 'API Key';
    meta.planTag = 'API';
  }

  meta.accountId = parsed?.tokens?.account_id || parsed?.account_id || '';

  const accessPayload = decodeJwtPayload(accessToken);
  if (accessPayload) {
    if (typeof accessPayload.exp === 'number') meta.accessExpMs = accessPayload.exp * 1000;
    if (typeof accessPayload.iat === 'number') meta.accessIatMs = accessPayload.iat * 1000;
    if (typeof accessPayload.client_id === 'string' && accessPayload.client_id.trim()) {
      meta.clientId = accessPayload.client_id.trim();
    }
  }

  for (const tok of [idToken, accessToken]) {
    const payload = decodeJwtPayload(tok);
    if (!payload) continue;
    const authClaim = payload['https://api.openai.com/auth'] || {};
    const profileClaim = payload['https://api.openai.com/profile'] || {};

    if (!meta.email) {
      meta.email = payload.email || profileClaim.email || payload.preferred_username || '';
    }
    if (!meta.userId) {
      meta.userId = authClaim.chatgpt_user_id || authClaim.user_id || payload.sub || '';
    }
    if (!meta.accountId && authClaim.chatgpt_account_id) {
      meta.accountId = authClaim.chatgpt_account_id;
    }
    if (!meta.planTag && authClaim.chatgpt_plan_type) {
      meta.planTag = String(authClaim.chatgpt_plan_type).toUpperCase().slice(0, 10);
    }
    if (!meta.subscriptionUntil && authClaim.chatgpt_subscription_active_until) {
      meta.subscriptionUntil = authClaim.chatgpt_subscription_active_until;
    }
  }
  return meta;
}

function toIsoReset(val) {
  if (val == null) return null;
  if (typeof val === 'number') {
    const ms = val > 1e12 ? val : val * 1000;
    return Number.isFinite(ms) && ms > 946684800000 ? new Date(ms).toISOString() : null;
  }
  if (typeof val === 'string') {
    const num = Number(val);
    if (Number.isFinite(num) && num > 1e9) return new Date(num > 1e12 ? num : num * 1000).toISOString();
    const t = Date.parse(val);
    return Number.isFinite(t) ? new Date(t).toISOString() : null;
  }
  return null;
}

export function parseWindowObj(win) {
  if (!win || typeof win !== 'object') return null;
  const usedRaw = win.used_percent ?? win.usedPercent;
  if (usedRaw == null || !Number.isFinite(Number(usedRaw))) return null;
  const usedPct = Math.min(100, Math.max(0, Math.round(Number(usedRaw))));
  const remainingPct = Math.max(0, 100 - usedPct);
  let resetAt = toIsoReset(win.reset_at ?? win.resets_at ?? win.resetAt);
  if (!resetAt && Number.isFinite(Number(win.reset_after_seconds))) {
    resetAt = new Date(Date.now() + Number(win.reset_after_seconds) * 1000).toISOString();
  }
  let windowSeconds = null;
  if (Number.isFinite(Number(win.limit_window_seconds)) && Number(win.limit_window_seconds) > 0) {
    windowSeconds = Math.round(Number(win.limit_window_seconds));
  } else if (Number.isFinite(Number(win.window_minutes)) && Number(win.window_minutes) > 0) {
    windowSeconds = Math.round(Number(win.window_minutes) * 60);
  }
  return { remainingPct, usedPct, resetAt, windowSeconds };
}

// Classify rate_limit windows by actual limit_window_seconds (<= 24h -> primary/short; > 24h -> secondary/weekly)
export function parseCodexUsagePayload(data) {
  const rl = data?.rate_limit || data?.rate_limits || {};
  const rawPrimary = parseWindowObj(rl.primary_window || rl.primary);
  const rawSecondary = parseWindowObj(rl.secondary_window || rl.secondary);

  let primary = rawPrimary;
  let secondary = rawSecondary;

  if (rawPrimary && rawSecondary) {
    const pSec = rawPrimary.windowSeconds || 18000;
    const sSec = rawSecondary.windowSeconds || 604800;
    if (pSec > 86400 && sSec <= 86400) {
      primary = rawSecondary;
      secondary = rawPrimary;
    }
  } else if (rawPrimary && !rawSecondary) {
    // Single-window plans (e.g. weekly-only Free/Go) must map to secondary (Weekly), not 5h!
    if (rawPrimary.windowSeconds && rawPrimary.windowSeconds > 86400) {
      primary = null;
      secondary = rawPrimary;
    }
  } else if (!rawPrimary && rawSecondary) {
    if (rawSecondary.windowSeconds && rawSecondary.windowSeconds <= 86400) {
      primary = rawSecondary;
      secondary = null;
    }
  }

  // Respect explicit limit_reached flag when used_percent hits 100
  if (rl.limit_reached === true) {
    if (primary && primary.usedPct >= 100) primary.remainingPct = 0;
    if (secondary && secondary.usedPct >= 100) secondary.remainingPct = 0;
  }

  const additionalLimits = [];
  if (Array.isArray(data?.additional_rate_limits)) {
    for (const item of data.additional_rate_limits.slice(0, 4)) {
      const subRl = item?.rate_limit || item;
      const win = parseWindowObj(subRl?.primary_window || subRl?.primary || subRl?.secondary_window);
      if (!win) continue;
      additionalLimits.push({
        name: String(item?.limit_name || item?.metered_feature || '附加额度').slice(0, 40),
        remainingPct: win.remainingPct,
        resetAt: win.resetAt,
        windowSeconds: win.windowSeconds
      });
    }
  }

  const resetCreditsCount = Number(data?.rate_limit_reset_credits?.available_count) || 0;

  return {
    email: typeof data?.email === 'string' ? data.email.trim() : '',
    userId: typeof data?.user_id === 'string' ? data.user_id.trim() : '',
    planType: data?.plan_type ? String(data.plan_type).toUpperCase().slice(0, 10) : '',
    primary,
    secondary,
    additionalLimits,
    resetCreditsCount
  };
}

function getTokenFreshnessMs(rawJson) {
  if (!rawJson) return 0;
  try {
    const parsed = safeJsonParse(rawJson);
    const meta = parseCodexAuthMetadata(rawJson);
    const lr = parsed?.last_refresh ? Date.parse(parsed.last_refresh) : 0;
    return Math.max(Number.isFinite(lr) ? lr : 0, meta.accessIatMs || 0);
  } catch {
    return 0;
  }
}

// Sync fresher token from ~/.codex/auth.json ONLY when it strictly belongs to the exact same canonical account
function syncNewerDiskCodexAuthIfSameAccount(acc, currentRaw) {
  const authPath = path.join(getCodexHome(), 'auth.json');
  if (!fs.existsSync(authPath)) return currentRaw;
  try {
    const diskRaw = fs.readFileSync(authPath, 'utf8');
    if (!diskRaw || !diskRaw.trim() || diskRaw === currentRaw) return currentRaw;
    const diskCid = computeCanonicalIdentity({ modelGroup: 'codex', codexAuthRaw: diskRaw });
    const accCid = acc.canonicalIdentity || computeCanonicalIdentity({
      modelGroup: 'codex',
      userId: acc.userId,
      emailOrLabel: acc.emailOrLabel,
      codexAuthRaw: currentRaw
    });
    if (!diskCid || !accCid || diskCid !== accCid) return currentRaw;
    if (getTokenFreshnessMs(diskRaw) > getTokenFreshnessMs(currentRaw)) {
      writeAccountSecret(acc.id, { codexAuthRaw: diskRaw });
      return diskRaw;
    }
  } catch {}
  return currentRaw;
}

function syncRefreshedAuthToDiskIfActive(acc, newRaw) {
  if (!acc.isActive) return;
  const authPath = path.join(getCodexHome(), 'auth.json');
  if (!fs.existsSync(authPath)) return;
  try {
    const diskRaw = fs.readFileSync(authPath, 'utf8');
    const diskCid = computeCanonicalIdentity({ modelGroup: 'codex', codexAuthRaw: diskRaw });
    const newCid = computeCanonicalIdentity({ modelGroup: 'codex', codexAuthRaw: newRaw });
    if (diskCid && newCid && diskCid === newCid) {
      const tmp = authPath + '.tmp';
      fs.writeFileSync(tmp, newRaw, 'utf8');
      fs.renameSync(tmp, authPath);
    }
  } catch {}
}

async function refreshCodexOAuthToken(refreshToken, clientId, networkSettings, timeoutMs) {
  if (!refreshToken) return { ok: false, error: '缺少 refresh_token' };
  const payload = JSON.stringify({
    client_id: clientId || DEFAULT_CODEX_CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    scope: 'openid profile email'
  });
  const resp = await proxyRequest(OPENAI_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': buildCodexUserAgent()
    },
    body: payload,
    timeoutMs,
    networkSettings
  });
  if (!resp.ok) {
    let detail = resp.error || `HTTP ${resp.status}`;
    try {
      const j = resp.json();
      if (j?.error_description) detail = j.error_description;
      else if (j?.error?.message) detail = j.error.message;
      else if (typeof j?.error === 'string') detail = j.error;
    } catch {}
    return { ok: false, status: resp.status, error: detail, usedProxy: resp.usedProxy };
  }
  const data = resp.json();
  if (!data?.access_token) {
    return { ok: false, status: resp.status, error: '续签响应缺少 access_token', usedProxy: resp.usedProxy };
  }
  return {
    ok: true,
    access_token: data.access_token,
    id_token: data.id_token || '',
    refresh_token: data.refresh_token || '',
    usedProxy: resp.usedProxy
  };
}

function applyRefreshedTokensToRaw(codexAuthRaw, refreshed) {
  const parsed = safeJsonParse(codexAuthRaw) || {};
  if (!parsed.tokens || typeof parsed.tokens !== 'object') parsed.tokens = {};
  parsed.tokens.access_token = refreshed.access_token;
  if (refreshed.id_token) parsed.tokens.id_token = refreshed.id_token;
  if (refreshed.refresh_token) parsed.tokens.refresh_token = refreshed.refresh_token;
  parsed.last_refresh = new Date().toISOString();
  return JSON.stringify(parsed, null, 2);
}

async function fetchCodexUsageApi(accessToken, accountId, networkSettings, timeoutMs = 12000) {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
    'User-Agent': buildCodexUserAgent(),
    originator: 'codex_cli_rs'
  };
  if (accountId) headers['ChatGPT-Account-Id'] = accountId;

  const resp = await proxyRequest(CODEX_USAGE_URL, {
    method: 'GET',
    headers,
    timeoutMs,
    networkSettings
  });

  if (!resp.ok) {
    let reason = resp.error || `HTTP ${resp.status}`;
    if (resp.status === 0) {
      reason = resp.usedProxy
        ? `经代理 ${resp.usedProxy} 连接 chatgpt.com 失败（${resp.error || '网络超时'}），请检查代理软件状态`
        : `无法直连 chatgpt.com（${resp.error || '网络超时'}），请开启系统代理或在「备份与设置 → 网络代理」配置代理`;
    } else if (resp.status === 401) {
      reason = 'OAuth Token 已过期或失效 (HTTP 401)';
    } else if (resp.status === 403) {
      reason = '官方接口拒绝访问 (HTTP 403，可能被节点风控，请尝试更换代理节点)';
    } else if (resp.status === 429) {
      reason = '官方额度接口限流 (HTTP 429)，请稍后再试';
    }
    return {
      ok: false,
      httpStatus: resp.status,
      latencyMs: resp.latencyMs,
      usedProxy: resp.usedProxy,
      proxySource: resp.proxySource,
      error: reason
    };
  }

  let data;
  try {
    data = resp.json();
  } catch {
    return {
      ok: false,
      httpStatus: resp.status,
      latencyMs: resp.latencyMs,
      usedProxy: resp.usedProxy,
      proxySource: resp.proxySource,
      error: '官方接口返回非 JSON 响应（可能被 Cloudflare 质询拦截，请切换代理节点）'
    };
  }

  const parsed = parseCodexUsagePayload(data);
  if (!parsed.primary && !parsed.secondary) {
    return {
      ok: false,
      httpStatus: resp.status,
      latencyMs: resp.latencyMs,
      usedProxy: resp.usedProxy,
      proxySource: resp.proxySource,
      error: '官方接口未返回有效额度窗口数据'
    };
  }

  return {
    ok: true,
    httpStatus: resp.status,
    latencyMs: resp.latencyMs,
    usedProxy: resp.usedProxy,
    proxySource: resp.proxySource,
    ...parsed
  };
}

export async function testCodexNetworkConnectivity(networkSettings = {}) {
  const effective = resolveEffectiveProxy(CODEX_USAGE_URL, networkSettings);
  const detectedOs = detectOsSystemProxy();
  const resp = await proxyRequest(CODEX_USAGE_URL, {
    method: 'GET',
    headers: { Accept: 'application/json', 'User-Agent': buildCodexUserAgent(), originator: 'codex_cli_rs' },
    timeoutMs: 8000,
    networkSettings
  });
  // Without Bearer token, chatgpt.com returns 401/403 when reachable; status > 0 means TLS & proxy path works!
  const reachable = resp.status > 0;
  return {
    ok: reachable,
    httpStatus: resp.status,
    latencyMs: resp.latencyMs,
    effectiveProxy: effective.url || '',
    proxySource: resp.proxySource || effective.source,
    usedProxy: resp.usedProxy || '',
    osDetectedProxy: detectedOs.url || '',
    osDetectedSource: detectedOs.source,
    message: reachable
      ? `已连通 chatgpt.com (${resp.latencyMs}ms · ${resp.usedProxy ? `经代理 ${resp.usedProxy}` : '直连'} · HTTP ${resp.status})`
      : `无法连接 chatgpt.com：${resp.error || '超时'}`
  };
}

export async function refreshAccountQuota(accountId, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 12000;
  const acc = getRawAccount(accountId);
  if (!acc) throw new Error('账号不存在');
  const settings = loadSettings();
  const networkSettings = settings.network || {};
  const now = new Date().toISOString();

  // 1. Desktop IDE isolated profile: measure real disk profile status (never fake quota)
  if (acc.accountType === 'ide_profile') {
    const profileDir = path.join(getAccountDir(acc.id), 'profile');
    const sz = estimateDirSize(profileDir, 3000);
    updateAccountRecord(acc.id, {
      lastPingMs: 0,
      lastPingStatus: sz.exists ? 'profile_ready' : 'not_initialized',
      lastPingAt: now,
      quotaSource: 'ide_profile',
      quotaStale: false,
      quotaUpdatedAt: now,
      quotaError: ''
    });
    return { ok: true, mode: 'ide_profile', profileBytes: sz.bytes, profileExists: sz.exists };
  }

  const sec = readAccountSecret(acc.id);

  // 2. Codex OAuth Account: STRICT live official wham/usage API + OAuth auto-refresh (ZERO cross-account local_session pollution!)
  if (acc.accountType === 'cli_codex' && sec.codexAuthRaw) {
    let codexAuthRaw = syncNewerDiskCodexAuthIfSameAccount(acc, sec.codexAuthRaw);
    let meta = parseCodexAuthMetadata(codexAuthRaw);
    let parsedAuth = {};
    try { parsedAuth = safeJsonParse(codexAuthRaw) || {}; } catch {}

    let accessToken = parsedAuth?.tokens?.access_token || parsedAuth?.access_token || '';
    const refreshToken = parsedAuth?.tokens?.refresh_token || parsedAuth?.refresh_token || '';
    let didRefreshToken = false;
    let tokenRefreshError = '';

    // Pre-flight refresh if access_token is missing or expired / expiring within 120s
    const needsPreflightRefresh = (!accessToken || (meta.accessExpMs && meta.accessExpMs <= Date.now() + 120_000)) && Boolean(refreshToken);
    if (needsPreflightRefresh) {
      const refRes = await refreshCodexOAuthToken(refreshToken, meta.clientId, networkSettings, timeoutMs);
      didRefreshToken = true;
      if (refRes.ok) {
        codexAuthRaw = applyRefreshedTokensToRaw(codexAuthRaw, refRes);
        writeAccountSecret(acc.id, { codexAuthRaw });
        syncRefreshedAuthToDiskIfActive(acc, codexAuthRaw);
        meta = parseCodexAuthMetadata(codexAuthRaw);
        accessToken = refRes.access_token;
      } else {
        tokenRefreshError = refRes.error || '续签失败';
      }
    }

    const patch = {
      emailOrLabel: meta.email || acc.emailOrLabel,
      userId: meta.userId || acc.userId || '',
      authMode: meta.authMode || acc.authMode || 'OAuth 登录',
      subscriptionUntil: meta.subscriptionUntil || acc.subscriptionUntil || null
    };
    if (meta.planTag) patch.planTag = meta.planTag;

    if (accessToken) {
      let apiRes = await fetchCodexUsageApi(accessToken, meta.accountId, networkSettings, timeoutMs);

      // On HTTP 401, automatically refresh OAuth token once and retry wham/usage immediately!
      if (!apiRes.ok && apiRes.httpStatus === 401 && !didRefreshToken && refreshToken) {
        const refRes = await refreshCodexOAuthToken(refreshToken, meta.clientId, networkSettings, timeoutMs);
        didRefreshToken = true;
        if (refRes.ok) {
          codexAuthRaw = applyRefreshedTokensToRaw(codexAuthRaw, refRes);
          writeAccountSecret(acc.id, { codexAuthRaw });
          syncRefreshedAuthToDiskIfActive(acc, codexAuthRaw);
          meta = parseCodexAuthMetadata(codexAuthRaw);
          accessToken = refRes.access_token;
          if (meta.subscriptionUntil) patch.subscriptionUntil = meta.subscriptionUntil;
          apiRes = await fetchCodexUsageApi(accessToken, meta.accountId, networkSettings, timeoutMs);
        } else {
          tokenRefreshError = refRes.error || '续签失败';
        }
      }

      if (apiRes.ok) {
        if (apiRes.email) patch.emailOrLabel = apiRes.email;
        if (apiRes.userId) patch.userId = apiRes.userId;
        if (apiRes.planType) patch.planTag = apiRes.planType;
        patch.primaryRemainingPct = apiRes.primary ? apiRes.primary.remainingPct : null;
        patch.primaryResetAt = apiRes.primary ? apiRes.primary.resetAt : null;
        patch.primaryWindowSeconds = apiRes.primary ? apiRes.primary.windowSeconds : null;
        patch.secondaryRemainingPct = apiRes.secondary ? apiRes.secondary.remainingPct : null;
        patch.secondaryResetAt = apiRes.secondary ? apiRes.secondary.resetAt : null;
        patch.secondaryWindowSeconds = apiRes.secondary ? apiRes.secondary.windowSeconds : null;
        patch.resetCreditsCount = apiRes.resetCreditsCount || 0;
        patch.additionalLimits = apiRes.additionalLimits || [];
        patch.quotaSource = 'live_api';
        patch.quotaStale = false;
        patch.quotaProxyUsed = apiRes.usedProxy || 'direct';
        patch.quotaUpdatedAt = now;
        patch.quotaError = '';
        patch.lastPingMs = apiRes.latencyMs;
        patch.lastPingStatus = 'ok';
        patch.lastPingAt = now;
        updateAccountRecord(acc.id, patch);
        return {
          ok: true,
          source: 'live_api',
          tokenRefreshed: didRefreshToken,
          usedProxy: apiRes.usedProxy || 'direct',
          latencyMs: apiRes.latencyMs,
          primary: apiRes.primary,
          secondary: apiRes.secondary,
          additionalLimits: apiRes.additionalLimits,
          resetCreditsCount: apiRes.resetCreditsCount
        };
      }

      // Live API failed — NEVER fall back to unverified ~/.codex/sessions (cross-account contamination)!
      const errMsg = tokenRefreshError && apiRes.httpStatus === 401
        ? `登录态已过期且 OAuth 自动续签失败（${tokenRefreshError}），请重新官方登录`
        : (apiRes.error || '未能获取官方实时额度');

      // Wipe any legacy poisoned 'local_session' numbers so stale/wrong-account data never persists
      if (acc.quotaSource === 'local_session') {
        patch.primaryRemainingPct = null;
        patch.primaryResetAt = null;
        patch.secondaryRemainingPct = null;
        patch.secondaryResetAt = null;
        patch.quotaSource = 'error';
        patch.quotaStale = false;
      } else if (acc.quotaSource === 'live_api') {
        // Keep last real API snapshot ONLY with explicit stale warning flag
        patch.quotaStale = true;
      } else {
        patch.quotaSource = 'error';
        patch.quotaStale = false;
      }

      patch.quotaError = errMsg;
      patch.quotaProxyUsed = apiRes.usedProxy || 'direct';
      patch.lastPingMs = apiRes.latencyMs;
      patch.lastPingStatus = apiRes.httpStatus ? `http_${apiRes.httpStatus}` : 'unreachable';
      patch.lastPingAt = now;
      updateAccountRecord(acc.id, patch);
      return {
        ok: false,
        source: 'error',
        error: errMsg,
        usedProxy: apiRes.usedProxy || 'direct',
        httpStatus: apiRes.httpStatus,
        latencyMs: apiRes.latencyMs
      };
    }
  }

  // 3. Standard API Key accounts: real /models connectivity probe via proxy-aware client
  if (!acc.baseUrl) {
    updateAccountRecord(acc.id, { lastPingStatus: 'no_baseurl', lastPingAt: now, quotaSource: 'unfetched' });
    return { ok: false, error: '未配置 Base URL' };
  }

  const probeUrl = `${acc.baseUrl.replace(/\/+$/, '')}/models`;
  const headers = { Accept: 'application/json' };
  if (sec.apiKey && sec.apiKey.trim()) {
    headers.Authorization = `Bearer ${sec.apiKey.trim()}`;
    headers['x-api-key'] = sec.apiKey.trim();
  }
  const resp = await proxyRequest(probeUrl, { method: 'GET', headers, timeoutMs: 8000, networkSettings });

  if (resp.status === 0) {
    updateAccountRecord(acc.id, {
      lastPingMs: resp.latencyMs,
      lastPingStatus: 'unreachable',
      lastPingAt: now,
      quotaError: resp.error || '无法连接端点',
      quotaProxyUsed: resp.usedProxy || 'direct',
      quotaUpdatedAt: now
    });
    return { ok: false, httpStatus: 0, latencyMs: resp.latencyMs, status: 'unreachable', error: resp.error || '无法连接端点' };
  }

  const patch = {
    lastPingMs: resp.latencyMs,
    lastPingStatus: resp.ok ? 'ok' : `http_${resp.status}`,
    lastPingAt: now,
    quotaProxyUsed: resp.usedProxy || 'direct',
    quotaUpdatedAt: now,
    quotaStale: false,
    quotaError: resp.ok ? '' : `端点返回 HTTP ${resp.status}`
  };

  const limReq = Number(resp.headers['x-ratelimit-limit-requests']);
  const remReq = Number(resp.headers['x-ratelimit-remaining-requests']);
  const limTok = Number(resp.headers['x-ratelimit-limit-tokens']);
  const remTok = Number(resp.headers['x-ratelimit-remaining-tokens']);
  if (Number.isFinite(limReq) && limReq > 0 && Number.isFinite(remReq)) {
    patch.primaryRemainingPct = Math.min(100, Math.max(0, Math.round((remReq / limReq) * 100)));
    patch.quotaSource = 'ratelimit_header';
  }
  if (Number.isFinite(limTok) && limTok > 0 && Number.isFinite(remTok)) {
    patch.secondaryRemainingPct = Math.min(100, Math.max(0, Math.round((remTok / limTok) * 100)));
    patch.quotaSource = 'ratelimit_header';
  }
  if (!patch.quotaSource) patch.quotaSource = 'gateway_metered';

  updateAccountRecord(acc.id, patch);
  return { ok: resp.ok, httpStatus: resp.status, latencyMs: resp.latencyMs, status: patch.lastPingStatus };
}
