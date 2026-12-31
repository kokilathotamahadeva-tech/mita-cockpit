import http from 'node:http';
import {
  loadSettings,
  saveSettings,
  listRawAccounts,
  getRawAccount,
  readAccountSecret,
  updateAccountRecord,
  switchAccount,
  appendGatewayLog,
  readGatewayLogs,
  newId
} from './account-repo.mjs';

let gatewayServer = null;
let gatewayListening = false;
let currentPort = null;
let startedAt = null;

function readBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body exceeds limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
  });
  res.end(JSON.stringify(data, null, 2));
}

export function inferModelGroup(requestedModel, fallbackGroup = 'codex') {
  const m = String(requestedModel || '').toLowerCase();
  if (!m) return fallbackGroup;
  if (/^(gpt-|o1|o3|o4|codex|chatgpt|text-embedding)/.test(m)) return 'codex';
  if (/^claude/.test(m)) return 'claude';
  if (/^gemini/.test(m)) return 'gemini';
  if (/^(deepseek|qwen|glm|kimi|moonshot|minimax|doubao)/.test(m)) return 'deepseek';
  return fallbackGroup;
}

function resolveCandidateAccounts(settings, requestedModel) {
  const group = inferModelGroup(requestedModel, settings.gateway.defaultModelGroup || 'codex');
  const pool = listRawAccounts().filter(a => a.accountType !== 'ide_profile' && a.baseUrl && a.inGatewayPool !== false);
  const groupPool = pool.filter(a => a.modelGroup === group);
  const chosen = groupPool.length > 0 ? groupPool : pool;
  return {
    modelGroup: group,
    candidates: [...chosen].sort((a, b) => {
      if (a.isActive && !b.isActive) return -1;
      if (!a.isActive && b.isActive) return 1;
      return (a.priority || 99) - (b.priority || 99);
    })
  };
}

function recordAccountUsage(accountId, promptTokens, completionTokens, isError, wasFailover = false) {
  const settings = loadSettings();
  settings.stats.totalGatewayRequests = (settings.stats.totalGatewayRequests || 0) + 1;
  settings.stats.totalGatewayPromptTokens = (settings.stats.totalGatewayPromptTokens || 0) + (promptTokens || 0);
  settings.stats.totalGatewayCompletionTokens = (settings.stats.totalGatewayCompletionTokens || 0) + (completionTokens || 0);
  if (isError) settings.stats.totalGatewayErrors = (settings.stats.totalGatewayErrors || 0) + 1;
  if (wasFailover) settings.stats.totalAutoFailovers = (settings.stats.totalAutoFailovers || 0) + 1;
  saveSettings(settings);

  const acc = getRawAccount(accountId);
  if (acc) {
    const totalTokens = (promptTokens || 0) + (completionTokens || 0);
    updateAccountRecord(accountId, {
      gatewayRequests: (Number(acc.gatewayRequests) || 0) + 1,
      gatewayTokensUsed: (Number(acc.gatewayTokensUsed) || 0) + totalTokens
    });
  }
}

async function forwardOnce(account, req, url, rawBody, parsedBody, timeoutMs) {
  const sec = readAccountSecret(account.id);
  const base = account.baseUrl.replace(/\/+$/, '');
  const subPath = url.pathname.startsWith('/v1/') && base.endsWith('/v1')
    ? url.pathname.slice(3)
    : url.pathname;
  const targetUrl = `${base}${subPath}${url.search}`;

  const bodyObj = parsedBody ? { ...parsedBody } : null;
  if (bodyObj && !bodyObj.model && account.modelName) bodyObj.model = account.modelName;

  const upstreamHeaders = {
    'Content-Type': req.headers['content-type'] || 'application/json',
    'Accept': req.headers.accept || '*/*'
  };
  if (sec.apiKey && sec.apiKey.trim()) {
    upstreamHeaders.Authorization = `Bearer ${sec.apiKey.trim()}`;
    upstreamHeaders['x-api-key'] = sec.apiKey.trim();
  } else if (req.headers.authorization) {
    upstreamHeaders.Authorization = req.headers.authorization;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 60000);
  try {
    const bodyToSend = req.method === 'GET' || req.method === 'HEAD'
      ? undefined
      : (bodyObj ? JSON.stringify(bodyObj) : rawBody);
    const resp = await fetch(targetUrl, {
      method: req.method,
      headers: upstreamHeaders,
      body: bodyToSend,
      signal: controller.signal
    });
    clearTimeout(timer);
    return { resp, resolvedModel: bodyObj?.model || account.modelName || '-' };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function handleGatewayRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
    });
    return res.end();
  }

  const settings = loadSettings();
  const url = new URL(req.url || '/', `http://127.0.0.1:${currentPort || 18960}`);

  if (url.pathname === '/health' || url.pathname === '/') {
    const activeByGroup = {};
    for (const a of listRawAccounts()) {
      if (a.isActive && a.accountType !== 'ide_profile') {
        activeByGroup[a.modelGroup] = { id: a.id, name: a.name, modelName: a.modelName };
      }
    }
    return sendJson(res, 200, {
      ok: true,
      service: 'mita-cockpit-account-gateway',
      host: settings.gateway.host,
      port: currentPort,
      startedAt,
      autoFailoverOn429: Boolean(settings.gateway.autoFailoverOn429),
      activeByGroup,
      stats: settings.stats
    });
  }

  if (settings.gateway.requireLocalAuth) {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (token !== settings.gateway.localApiKey) {
      return sendJson(res, 401, { error: { message: 'Invalid Mita Gateway local API key', type: 'auth_error' } });
    }
  }

  if (url.pathname === '/v1/models' && req.method === 'GET') {
    const seen = new Set();
    const data = [];
    for (const a of listRawAccounts()) {
      if (a.accountType === 'ide_profile' || !a.modelName) continue;
      const key = `${a.modelName}::${a.modelGroup}`;
      if (seen.has(key)) continue;
      seen.add(key);
      data.push({ id: a.modelName, object: 'model', owned_by: `${a.modelGroup} (${a.name})` });
    }
    return sendJson(res, 200, { object: 'list', data });
  }

  const startMs = Date.now();
  const reqId = newId('req');
  let rawBody;
  try { rawBody = await readBody(req); }
  catch (err) { return sendJson(res, 413, { error: { message: err.message } }); }

  let parsedBody = null;
  if (rawBody.length > 0 && (req.headers['content-type'] || '').includes('json')) {
    try { parsedBody = JSON.parse(rawBody.toString('utf8')); } catch {}
  }

  const { modelGroup, candidates } = resolveCandidateAccounts(settings, parsedBody?.model);
  if (candidates.length === 0) {
    return sendJson(res, 503, { error: { message: '当前网关账号池为空' } });
  }

  const allowFailover = Boolean(settings.gateway.autoFailoverOn429);
  const maxAttempts = allowFailover ? Math.min(candidates.length, 3) : 1;

  let chosenAccount = candidates[0];
  let upstream = null;
  let resolvedModel = parsedBody?.model || chosenAccount.modelName || '-';
  let didFailover = false;
  let lastError = null;

  for (let i = 0; i < maxAttempts; i++) {
    const candidate = candidates[i];
    try {
      const result = await forwardOnce(candidate, req, url, rawBody, parsedBody, settings.gateway.timeoutMs);
      chosenAccount = candidate;
      upstream = result.resp;
      resolvedModel = result.resolvedModel;

      if (allowFailover && (upstream.status === 429 || upstream.status === 402) && i + 1 < maxAttempts) {
        const nextAcc = candidates[i + 1];
        didFailover = true;
        try {
          switchAccount(nextAcc.id, { syncCli: false, reason: `429/402 自动切号 (${candidate.name})` });
        } catch {}
        continue;
      }
      break;
    } catch (err) {
      lastError = err;
      if (allowFailover && i + 1 < maxAttempts) {
        didFailover = true;
        continue;
      }
    }
  }

  if (!upstream) {
    const latencyMs = Date.now() - startMs;
    recordAccountUsage(chosenAccount.id, 0, 0, true, didFailover);
    if (settings.gateway.logRequests) {
      appendGatewayLog({
        id: reqId, method: req.method, path: url.pathname, modelGroup,
        accountId: chosenAccount.id, accountName: chosenAccount.name,
        model: resolvedModel, status: 502, latencyMs, failover: didFailover,
        error: String(lastError?.message || lastError)
      });
    }
    return sendJson(res, 502, { error: { message: `Mita Gateway upstream error: ${lastError?.message || lastError}` } });
  }

  const contentType = upstream.headers.get('content-type') || 'application/json';
  const isStream = contentType.includes('text/event-stream');
  res.writeHead(upstream.status, {
    'Content-Type': contentType,
    'Access-Control-Allow-Origin': '*',
    'X-Mita-Account-Id': chosenAccount.id,
    'X-Mita-Model-Group': modelGroup,
    'X-Mita-Failover': didFailover ? '1' : '0'
  });

  if (isStream && upstream.body) {
    let promptTokens = 0, completionTokens = 0;
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
      const text = decoder.decode(value, { stream: true });
      const m = text.match(/"prompt_tokens"\s*:\s*(\d+).*"completion_tokens"\s*:\s*(\d+)/);
      if (m) { promptTokens = Number(m[1]) || 0; completionTokens = Number(m[2]) || 0; }
    }
    res.end();
    recordAccountUsage(chosenAccount.id, promptTokens, completionTokens, upstream.status >= 400, didFailover);
    if (settings.gateway.logRequests) {
      appendGatewayLog({
        id: reqId, method: req.method, path: url.pathname, modelGroup,
        accountId: chosenAccount.id, accountName: chosenAccount.name,
        model: resolvedModel, status: upstream.status, latencyMs: Date.now() - startMs,
        stream: true, failover: didFailover, promptTokens, completionTokens
      });
    }
    return;
  }

  const respBuf = Buffer.from(await upstream.arrayBuffer());
  res.end(respBuf);

  let promptTokens = 0, completionTokens = 0;
  if (contentType.includes('json')) {
    try {
      const j = JSON.parse(respBuf.toString('utf8'));
      promptTokens = Number(j?.usage?.prompt_tokens ?? j?.usage?.input_tokens ?? 0) || 0;
      completionTokens = Number(j?.usage?.completion_tokens ?? j?.usage?.output_tokens ?? 0) || 0;
    } catch {}
  }
  recordAccountUsage(chosenAccount.id, promptTokens, completionTokens, upstream.status >= 400, didFailover);
  if (settings.gateway.logRequests) {
    appendGatewayLog({
      id: reqId, method: req.method, path: url.pathname, modelGroup,
      accountId: chosenAccount.id, accountName: chosenAccount.name,
      model: resolvedModel, status: upstream.status, latencyMs: Date.now() - startMs,
      stream: false, failover: didFailover, promptTokens, completionTokens
    });
  }
}

export function getGatewayStatus() {
  const settings = loadSettings();
  const activeByGroup = {};
  for (const a of listRawAccounts()) {
    if (a.isActive && a.accountType !== 'ide_profile') {
      activeByGroup[a.modelGroup] = { id: a.id, name: a.name, modelName: a.modelName };
    }
  }
  return {
    running: gatewayListening,
    host: settings.gateway.host || '127.0.0.1',
    port: currentPort || settings.gateway.port || 18960,
    endpoint: `http://${settings.gateway.host || '127.0.0.1'}:${currentPort || settings.gateway.port || 18960}/v1`,
    startedAt,
    autoFailoverOn429: Boolean(settings.gateway.autoFailoverOn429),
    defaultModelGroup: settings.gateway.defaultModelGroup || 'codex',
    requireLocalAuth: Boolean(settings.gateway.requireLocalAuth),
    localApiKey: settings.gateway.localApiKey,
    activeByGroup,
    stats: settings.stats,
    recentLogs: readGatewayLogs(40)
  };
}

export async function startGateway(portOverride) {
  if (gatewayListening) return getGatewayStatus();
  const settings = loadSettings();
  const host = settings.gateway.host || '127.0.0.1';
  const port = Number(portOverride || settings.gateway.port || 18960);

  await new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      handleGatewayRequest(req, res).catch(err => {
        if (!res.headersSent) sendJson(res, 500, { error: { message: String(err) } });
      });
    });
    srv.once('error', reject);
    srv.listen(port, host, () => {
      gatewayServer = srv;
      gatewayListening = true;
      currentPort = port;
      startedAt = new Date().toISOString();
      settings.gateway.enabled = true;
      settings.gateway.port = port;
      saveSettings(settings);
      resolve();
    });
  });
  return getGatewayStatus();
}

export async function stopGateway() {
  const settings = loadSettings();
  if (gatewayServer) {
    await new Promise(resolve => gatewayServer.close(() => resolve()));
    gatewayServer = null;
  }
  gatewayListening = false;
  currentPort = null;
  startedAt = null;
  settings.gateway.enabled = false;
  saveSettings(settings);
  return getGatewayStatus();
}

export async function pingAccount(accountId) {
  const acc = getRawAccount(accountId);
  if (!acc) throw new Error('账号不存在');
  if (!acc.baseUrl) {
    return { ok: true, httpStatus: 0, latencyMs: 0, status: 'local_profile', testedAt: new Date().toISOString() };
  }
  const sec = readAccountSecret(acc.id);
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
    const status = resp.ok ? 'ok' : `http_${resp.status}`;
    const testedAt = new Date().toISOString();
    updateAccountRecord(acc.id, { lastPingMs: ms, lastPingStatus: status, lastPingAt: testedAt });
    return { ok: resp.ok, httpStatus: resp.status, latencyMs: ms, status, probeUrl, testedAt };
  } catch (err) {
    clearTimeout(timer);
    const ms = Date.now() - startMs;
    const testedAt = new Date().toISOString();
    updateAccountRecord(acc.id, { lastPingMs: ms, lastPingStatus: 'unreachable', lastPingAt: testedAt });
    return { ok: false, httpStatus: 0, latencyMs: ms, status: 'unreachable', probeUrl, error: String(err?.message || err), testedAt };
  }
}
