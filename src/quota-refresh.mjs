import fs from 'node:fs';
import path from 'node:path';
import { safeJsonParse } from './crypto-vault.mjs';
import {
  getRawAccount,
  readAccountSecret,
  updateAccountRecord,
  getCodexHome,
  getAccountDir
} from './account-repo.mjs';
import { estimateDirSize } from './discovery.mjs';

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
    hasOAuthToken: false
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
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (typeof val === 'string') {
    const num = Number(val);
    if (Number.isFinite(num) && num > 1e9) return new Date(num > 1e12 ? num : num * 1000).toISOString();
    const t = Date.parse(val);
    return Number.isFinite(t) ? new Date(t).toISOString() : null;
  }
  return null;
}

function parseWindowObj(win) {
  if (!win || typeof win !== 'object') return null;
  const usedRaw = win.used_percent ?? win.usedPercent;
  if (usedRaw == null || !Number.isFinite(Number(usedRaw))) return null;
  const usedPct = Math.min(100, Math.max(0, Math.round(Number(usedRaw))));
  const remainingPct = Math.max(0, 100 - usedPct);
  let resetAt = toIsoReset(win.reset_at ?? win.resets_at ?? win.resetAt);
  if (!resetAt && Number.isFinite(Number(win.reset_after_seconds))) {
    resetAt = new Date(Date.now() + Number(win.reset_after_seconds) * 1000).toISOString();
  }
  return { remainingPct, usedPct, resetAt };
}

// Read-only fallback: extract the latest official Codex CLI rate_limits event from ~/.codex/sessions
export function readLocalCodexSessionLimits(codexHome = getCodexHome()) {
  const sessionsDir = path.join(codexHome, 'sessions');
  if (!fs.existsSync(sessionsDir)) return null;

  const files = [];
  const stack = [sessionsDir];
  let visited = 0;
  while (stack.length > 0 && visited < 400) {
    const cur = stack.pop();
    let entries;
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      visited++;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else if (ent.isFile() && ent.name.endsWith('.jsonl')) {
        try { files.push({ full, mtime: fs.statSync(full).mtimeMs }); } catch {}
      }
    }
  }
  if (files.length === 0) return null;
  files.sort((a, b) => b.mtime - a.mtime);

  for (const f of files.slice(0, 6)) {
    try {
      const stat = fs.statSync(f.full);
      const readLen = Math.min(stat.size, 256 * 1024);
      const buf = Buffer.alloc(readLen);
      const fd = fs.openSync(f.full, 'r');
      try { fs.readSync(fd, buf, 0, readLen, stat.size - readLen); } finally { fs.closeSync(fd); }
      const lines = buf.toString('utf8').split(/\r?\n/).reverse();
      for (const line of lines) {
        if (!line.includes('rate_limits')) continue;
        let row;
        try { row = safeJsonParse(line); } catch { continue; }
        const rl = row?.payload?.rate_limits || row?.rate_limits || row?.msg?.rate_limits;
        if (!rl) continue;
        const primary = parseWindowObj(rl.primary);
        const secondary = parseWindowObj(rl.secondary);
        if (primary || secondary) {
          return {
            primary,
            secondary,
            planType: rl.plan_type ? String(rl.plan_type).toUpperCase() : '',
            observedAt: new Date(f.mtime).toISOString(),
            sourceFile: path.basename(f.full)
          };
        }
      }
    } catch {}
  }
  return null;
}

async function fetchCodexUsageApi(accessToken, accountId, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startMs = Date.now();
  try {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'User-Agent': 'codex-cli/0.1'
    };
    if (accountId) headers['ChatGPT-Account-Id'] = accountId;

    const resp = await fetch('https://chatgpt.com/backend-api/wham/usage', {
      method: 'GET',
      headers,
      signal: controller.signal
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - startMs;
    if (!resp.ok) {
      return { ok: false, httpStatus: resp.status, latencyMs, error: `官方接口返回 HTTP ${resp.status}` };
    }
    const data = safeJsonParse(await resp.text());
    const rl = data?.rate_limit || data?.rate_limits || {};
    const primary = parseWindowObj(rl.primary_window || rl.primary);
    const secondary = parseWindowObj(rl.secondary_window || rl.secondary);
    return {
      ok: true,
      httpStatus: resp.status,
      latencyMs,
      planType: data?.plan_type ? String(data.plan_type).toUpperCase() : '',
      primary,
      secondary
    };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, httpStatus: 0, latencyMs: Date.now() - startMs, error: String(err?.message || err) };
  }
}

export async function refreshAccountQuota(accountId, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 10000;
  const acc = getRawAccount(accountId);
  if (!acc) throw new Error('账号不存在');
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
      quotaUpdatedAt: now,
      quotaError: ''
    });
    return { ok: true, mode: 'ide_profile', profileBytes: sz.bytes, profileExists: sz.exists };
  }

  const sec = readAccountSecret(acc.id);

  // 2. Codex OAuth Account: real official usage endpoint + local Codex CLI session fallback
  if (acc.accountType === 'cli_codex' && sec.codexAuthRaw) {
    const meta = parseCodexAuthMetadata(sec.codexAuthRaw);
    const patch = {
      emailOrLabel: meta.email || acc.emailOrLabel,
      userId: meta.userId || acc.userId || '',
      authMode: meta.authMode || acc.authMode || 'OAuth 登录',
      subscriptionUntil: meta.subscriptionUntil || acc.subscriptionUntil || null
    };
    if (meta.planTag) patch.planTag = meta.planTag;

    let accessToken = '';
    try {
      const parsed = safeJsonParse(sec.codexAuthRaw);
      accessToken = parsed?.tokens?.access_token || parsed?.access_token || '';
    } catch {}

    if (accessToken) {
      const apiRes = await fetchCodexUsageApi(accessToken, meta.accountId, timeoutMs);
      if (apiRes.ok && (apiRes.primary || apiRes.secondary)) {
        if (apiRes.planType) patch.planTag = apiRes.planType;
        patch.primaryRemainingPct = apiRes.primary ? apiRes.primary.remainingPct : null;
        patch.primaryResetAt = apiRes.primary ? apiRes.primary.resetAt : null;
        patch.secondaryRemainingPct = apiRes.secondary ? apiRes.secondary.remainingPct : null;
        patch.secondaryResetAt = apiRes.secondary ? apiRes.secondary.resetAt : null;
        patch.quotaSource = 'live_api';
        patch.quotaUpdatedAt = now;
        patch.quotaError = '';
        patch.lastPingMs = apiRes.latencyMs;
        patch.lastPingStatus = 'ok';
        patch.lastPingAt = now;
        updateAccountRecord(acc.id, patch);
        return { ok: true, source: 'live_api', latencyMs: apiRes.latencyMs, primary: apiRes.primary, secondary: apiRes.secondary };
      }

      // Fallback: if this is the active Codex account, read official local ~/.codex/sessions rate_limits
      if (acc.isActive) {
        const local = readLocalCodexSessionLimits();
        if (local && (local.primary || local.secondary)) {
          if (local.planType) patch.planTag = local.planType;
          patch.primaryRemainingPct = local.primary ? local.primary.remainingPct : null;
          patch.primaryResetAt = local.primary ? local.primary.resetAt : null;
          patch.secondaryRemainingPct = local.secondary ? local.secondary.remainingPct : null;
          patch.secondaryResetAt = local.secondary ? local.secondary.resetAt : null;
          patch.quotaSource = 'local_session';
          patch.quotaUpdatedAt = local.observedAt;
          patch.quotaError = `实时接口不可达(${apiRes.error})，已读取本机 Codex 会话实测记录`;
          patch.lastPingMs = apiRes.latencyMs;
          patch.lastPingStatus = `fallback_${apiRes.httpStatus || 'local'}`;
          patch.lastPingAt = now;
          updateAccountRecord(acc.id, patch);
          return { ok: true, source: 'local_session', note: patch.quotaError, primary: local.primary, secondary: local.secondary };
        }
      }

      // Honestly report unavailability — NEVER fabricate fake quota!
      patch.quotaSource = 'error';
      patch.quotaError = apiRes.error || '未能获取实时额度';
      patch.quotaUpdatedAt = now;
      patch.lastPingMs = apiRes.latencyMs;
      patch.lastPingStatus = apiRes.httpStatus ? `http_${apiRes.httpStatus}` : 'unreachable';
      patch.lastPingAt = now;
      updateAccountRecord(acc.id, patch);
      return { ok: false, source: 'error', error: patch.quotaError, httpStatus: apiRes.httpStatus, latencyMs: apiRes.latencyMs };
    }
  }

  // 3. Standard API Key accounts: real /models connectivity probe + capture real x-ratelimit headers if returned
  if (!acc.baseUrl) {
    updateAccountRecord(acc.id, { lastPingStatus: 'no_baseurl', lastPingAt: now, quotaSource: 'unfetched' });
    return { ok: false, error: '未配置 Base URL' };
  }

  const probeUrl = `${acc.baseUrl.replace(/\/+$/, '')}/models`;
  const startMs = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const headers = { Accept: 'application/json' };
    if (sec.apiKey && sec.apiKey.trim()) {
      headers.Authorization = `Bearer ${sec.apiKey.trim()}`;
      headers['x-api-key'] = sec.apiKey.trim();
    }
    const resp = await fetch(probeUrl, { method: 'GET', headers, signal: controller.signal });
    clearTimeout(timer);
    const ms = Date.now() - startMs;

    const patch = {
      lastPingMs: ms,
      lastPingStatus: resp.ok ? 'ok' : `http_${resp.status}`,
      lastPingAt: now,
      quotaUpdatedAt: now,
      quotaError: resp.ok ? '' : `端点返回 HTTP ${resp.status}`
    };

    const limReq = Number(resp.headers.get('x-ratelimit-limit-requests'));
    const remReq = Number(resp.headers.get('x-ratelimit-remaining-requests'));
    const limTok = Number(resp.headers.get('x-ratelimit-limit-tokens'));
    const remTok = Number(resp.headers.get('x-ratelimit-remaining-tokens'));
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
    return { ok: resp.ok, httpStatus: resp.status, latencyMs: ms, status: patch.lastPingStatus };
  } catch (err) {
    clearTimeout(timer);
    const ms = Date.now() - startMs;
    updateAccountRecord(acc.id, {
      lastPingMs: ms,
      lastPingStatus: 'unreachable',
      lastPingAt: now,
      quotaError: String(err?.message || err),
      quotaUpdatedAt: now
    });
    return { ok: false, httpStatus: 0, latencyMs: ms, status: 'unreachable', error: String(err?.message || err) };
  }
}
