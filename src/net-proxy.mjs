import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { DATA_DIR, safeJsonParse } from './crypto-vault.mjs';

const SYSTEM_PROXY_FILE = path.join(DATA_DIR, '.system-proxy.txt');
let darwinProxyCache = { checkedAt: 0, url: '' };

export function normalizeProxyUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(https?|socks5h?):\/\//i.test(s)) {
    try {
      const u = new URL(s);
      if (u.hostname && u.port) return u.toString().replace(/\/+$/, '');
      if (u.hostname) return u.toString().replace(/\/+$/, '');
    } catch { return ''; }
  }
  if (/^[a-zA-Z0-9.\-_:\[\]]+:\d{2,5}$/.test(s)) {
    return `http://${s}`;
  }
  return '';
}

function isLocalhostTarget(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.local');
}

function isBypassedByNoProxy(hostname) {
  if (isLocalhostTarget(hostname)) return true;
  const raw = process.env.NO_PROXY || process.env.no_proxy || '';
  if (!raw.trim()) return false;
  const host = String(hostname || '').toLowerCase();
  for (const part of raw.split(',')) {
    const rule = part.trim().toLowerCase();
    if (!rule) continue;
    if (rule === '*') return true;
    const clean = rule.replace(/^\./, '');
    if (host === clean || host.endsWith('.' + clean)) return true;
  }
  return false;
}

function readWindowsLauncherSystemProxy() {
  // Prefer live file refreshed by Windows WinForms launcher (native WebRequest.GetSystemWebProxy)
  try {
    if (fs.existsSync(SYSTEM_PROXY_FILE)) {
      const text = fs.readFileSync(SYSTEM_PROXY_FILE, 'utf8').trim();
      if (text) return normalizeProxyUrl(text);
      // File exists and is explicitly empty => Windows system proxy is currently disabled
      return '';
    }
  } catch {}
  return normalizeProxyUrl(process.env.MITA_SYSTEM_PROXY || '');
}

function readDarwinSystemProxy() {
  if (process.platform !== 'darwin') return '';
  if (Date.now() - darwinProxyCache.checkedAt < 15000) return darwinProxyCache.url;
  let found = '';
  try {
    const out = execFileSync('scutil', ['--proxy'], { encoding: 'utf8', timeout: 1500 });
    const getVal = (key) => {
      const m = out.match(new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`, 'm'));
      return m ? m[1].trim() : '';
    };
    if (getVal('HTTPSEnable') === '1' && getVal('HTTPSProxy') && getVal('HTTPSPort')) {
      found = normalizeProxyUrl(`http://${getVal('HTTPSProxy')}:${getVal('HTTPSPort')}`);
    } else if (getVal('HTTPEnable') === '1' && getVal('HTTPProxy') && getVal('HTTPPort')) {
      found = normalizeProxyUrl(`http://${getVal('HTTPProxy')}:${getVal('HTTPPort')}`);
    } else if (getVal('SOCKSEnable') === '1' && getVal('SOCKSProxy') && getVal('SOCKSPort')) {
      found = normalizeProxyUrl(`socks5h://${getVal('SOCKSProxy')}:${getVal('SOCKSPort')}`);
    }
  } catch {}
  darwinProxyCache = { checkedAt: Date.now(), url: found };
  return found;
}

export function detectOsSystemProxy() {
  const envRaw =
    process.env.HTTPS_PROXY || process.env.https_proxy ||
    process.env.ALL_PROXY || process.env.all_proxy ||
    process.env.HTTP_PROXY || process.env.http_proxy || '';
  const envUrl = normalizeProxyUrl(envRaw);
  if (envUrl) return { url: envUrl, source: 'env' };

  const winUrl = readWindowsLauncherSystemProxy();
  if (winUrl) return { url: winUrl, source: 'system' };

  const macUrl = readDarwinSystemProxy();
  if (macUrl) return { url: macUrl, source: 'system' };

  return { url: '', source: 'direct' };
}

export function resolveEffectiveProxy(targetUrl, networkSettings = {}) {
  let targetHost = '';
  try { targetHost = new URL(targetUrl).hostname; } catch {}
  if (isLocalhostTarget(targetHost)) return { url: '', source: 'direct' };

  const mode = String(networkSettings?.proxyMode || 'auto').toLowerCase();
  if (mode === 'direct') return { url: '', source: 'direct' };

  const custom = normalizeProxyUrl(networkSettings?.proxyUrl || '');
  if (mode === 'custom' || (mode !== 'direct' && custom)) {
    return custom ? { url: custom, source: 'custom' } : { url: '', source: 'direct' };
  }

  if (isBypassedByNoProxy(targetHost)) return { url: '', source: 'direct' };
  return detectOsSystemProxy();
}

function readSocketUntil(socket, predicate, timeoutMs) {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('代理握手超时'));
    }, timeoutMs);
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      try {
        const res = predicate(buf);
        if (res !== null && res !== undefined) {
          cleanup();
          resolve(res);
        }
      } catch (err) {
        cleanup();
        reject(err);
      }
    };
    const onErr = (err) => { cleanup(); reject(err); };
    const onClose = () => { cleanup(); reject(new Error('代理连接在握手完成前断开')); };
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeListener('data', onData);
      socket.removeListener('error', onErr);
      socket.removeListener('close', onClose);
    };
    socket.on('data', onData);
    socket.on('error', onErr);
    socket.on('close', onClose);
  });
}

function openHttpConnectTunnel(proxyUri, targetHost, targetPort, timeoutMs) {
  return new Promise((resolve, reject) => {
    const proxyHost = proxyUri.hostname;
    const proxyPort = Number(proxyUri.port) || (proxyUri.protocol === 'https:' ? 443 : 8080);
    const isHttpsProxy = proxyUri.protocol === 'https:';

    const socket = isHttpsProxy
      ? tls.connect({ host: proxyHost, port: proxyPort, servername: proxyHost })
      : net.connect({ host: proxyHost, port: proxyPort });

    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      reject(err);
    };

    const timer = setTimeout(() => fail(new Error(`连接代理 ${proxyHost}:${proxyPort} 超时`)), timeoutMs);

    socket.once('error', (err) => { clearTimeout(timer); fail(err); });
    socket.once(isHttpsProxy ? 'secureConnect' : 'connect', async () => {
      try {
        const authHeader = (proxyUri.username || proxyUri.password)
          ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(proxyUri.username)}:${decodeURIComponent(proxyUri.password)}`).toString('base64')}\r\n`
          : '';
        const connectReq =
          `CONNECT ${targetHost}:${targetPort} HTTP/1.1\r\n` +
          `Host: ${targetHost}:${targetPort}\r\n` +
          `Proxy-Connection: Keep-Alive\r\n` +
          authHeader +
          `\r\n`;
        socket.write(connectReq);

        const head = await readSocketUntil(socket, (buf) => {
          const idx = buf.indexOf('\r\n\r\n');
          if (idx === -1) return null;
          return { headStr: buf.subarray(0, idx).toString('latin1'), rest: buf.subarray(idx + 4) };
        }, timeoutMs);

        clearTimeout(timer);
        const statusLine = head.headStr.split('\r\n')[0] || '';
        const m = statusLine.match(/^HTTP\/\d\.\d\s+(\d+)/i);
        const code = m ? Number(m[1]) : 0;
        if (code !== 200) {
          return fail(new Error(`代理 CONNECT 拒绝 (${statusLine || 'unknown'})`));
        }
        if (head.rest.length > 0) socket.unshift(head.rest);
        settled = true;
        resolve(socket);
      } catch (err) {
        clearTimeout(timer);
        fail(err);
      }
    });
  });
}

function openSocks5Tunnel(proxyUri, targetHost, targetPort, timeoutMs) {
  return new Promise((resolve, reject) => {
    const proxyHost = proxyUri.hostname;
    const proxyPort = Number(proxyUri.port) || 1080;
    const socket = net.connect({ host: proxyHost, port: proxyPort });
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      reject(err);
    };

    const timer = setTimeout(() => fail(new Error(`连接 SOCKS5 代理 ${proxyHost}:${proxyPort} 超时`)), timeoutMs);
    socket.once('error', (err) => { clearTimeout(timer); fail(err); });
    socket.once('connect', async () => {
      try {
        const hasAuth = Boolean(proxyUri.username || proxyUri.password);
        socket.write(hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]));
        const methodResp = await readSocketUntil(socket, (buf) => (buf.length >= 2 ? buf.subarray(0, 2) : null), timeoutMs);
        if (methodResp[0] !== 0x05 || methodResp[1] === 0xff) {
          throw new Error('SOCKS5 代理不支持无认证或用户名密码认证');
        }
        if (methodResp[1] === 0x02) {
          const u = Buffer.from(decodeURIComponent(proxyUri.username || ''), 'utf8');
          const p = Buffer.from(decodeURIComponent(proxyUri.password || ''), 'utf8');
          socket.write(Buffer.concat([Buffer.from([0x01, u.length]), u, Buffer.from([p.length]), p]));
          const authResp = await readSocketUntil(socket, (buf) => (buf.length >= 2 ? buf.subarray(0, 2) : null), timeoutMs);
          if (authResp[1] !== 0x00) throw new Error('SOCKS5 代理认证失败');
        }

        // Send CONNECT using domain name (0x03) so DNS resolves at proxy side
        const hostBuf = Buffer.from(targetHost, 'utf8');
        if (hostBuf.length > 255) throw new Error('目标域名过长');
        const portBuf = Buffer.alloc(2);
        portBuf.writeUInt16BE(targetPort, 0);
        socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]), hostBuf, portBuf]));

        const connResp = await readSocketUntil(socket, (buf) => {
          if (buf.length < 5) return null;
          const atyp = buf[3];
          let need = 6;
          if (atyp === 0x01) need = 4 + 4 + 2;
          else if (atyp === 0x03) need = 4 + 1 + buf[4] + 2;
          else if (atyp === 0x04) need = 4 + 16 + 2;
          else throw new Error(`未知 SOCKS5 地址类型: ${atyp}`);
          if (buf.length < need) return null;
          return { rep: buf[1], rest: buf.subarray(need) };
        }, timeoutMs);

        clearTimeout(timer);
        if (connResp.rep !== 0x00) {
          return fail(new Error(`SOCKS5 CONNECT 失败 (code ${connResp.rep})`));
        }
        if (connResp.rest.length > 0) socket.unshift(connResp.rest);
        settled = true;
        resolve(socket);
      } catch (err) {
        clearTimeout(timer);
        fail(err);
      }
    });
  });
}

function decompressBody(buf, encoding) {
  const enc = String(encoding || '').toLowerCase().trim();
  if (!buf || buf.length === 0) return buf;
  try {
    if (enc === 'gzip') return zlib.gunzipSync(buf);
    if (enc === 'br') return zlib.brotliDecompressSync(buf);
    if (enc === 'deflate') return zlib.inflateSync(buf);
  } catch {}
  return buf;
}

async function executeSingleRequest(targetUrl, opts, proxyUrl) {
  const u = new URL(targetUrl);
  const isHttps = u.protocol === 'https:';
  const targetPort = Number(u.port) || (isHttps ? 443 : 80);
  const method = (opts.method || 'GET').toUpperCase();
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 12000;
  const bodyBuf = opts.body == null ? null : Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(String(opts.body), 'utf8');
  const headers = {
    'Accept-Encoding': 'gzip, deflate, br',
    ...(opts.headers || {})
  };
  if (bodyBuf && headers['Content-Length'] == null && headers['content-length'] == null) {
    headers['Content-Length'] = String(bodyBuf.length);
  }

  let tunnelTlsSocket = null;
  let proxyUri = null;
  if (proxyUrl) {
    proxyUri = new URL(proxyUrl);
    if (isHttps || proxyUri.protocol.startsWith('socks5')) {
      const rawSock = proxyUri.protocol.startsWith('socks5')
        ? await openSocks5Tunnel(proxyUri, u.hostname, targetPort, timeoutMs)
        : await openHttpConnectTunnel(proxyUri, u.hostname, targetPort, timeoutMs);

      if (isHttps) {
        tunnelTlsSocket = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            try { rawSock.destroy(); } catch {}
            reject(new Error('TLS 握手超时'));
          }, timeoutMs);
          const tlsSock = tls.connect({
            socket: rawSock,
            servername: u.hostname,
            ALPNProtocols: ['http/1.1']
          }, () => {
            clearTimeout(timer);
            resolve(tlsSock);
          });
          tlsSock.once('error', (err) => {
            clearTimeout(timer);
            try { rawSock.destroy(); } catch {}
            reject(err);
          });
        });
      } else {
        tunnelTlsSocket = rawSock;
      }
    }
  }

  return await new Promise((resolve, reject) => {
    let req;
    let settled = false;
    const done = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(val);
    };

    const onResponse = (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks);
        const decoded = decompressBody(raw, res.headers['content-encoding']);
        const text = decoded.toString('utf8');
        done(resolve, {
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode || 0,
          headers: res.headers || {},
          text,
          json: () => safeJsonParse(text)
        });
      });
      res.on('error', (err) => done(reject, err));
    };

    if (tunnelTlsSocket) {
      const oneShotAgent = new http.Agent({ keepAlive: false });
      oneShotAgent.createConnection = () => tunnelTlsSocket;
      req = http.request({
        host: u.hostname,
        port: targetPort,
        path: `${u.pathname}${u.search}`,
        method,
        headers: { Host: u.host, ...headers },
        agent: oneShotAgent
      }, onResponse);
    } else if (proxyUri && !isHttps) {
      // Plain HTTP over HTTP proxy
      const pHeaders = { Host: u.host, ...headers };
      if (proxyUri.username || proxyUri.password) {
        pHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(`${decodeURIComponent(proxyUri.username)}:${decodeURIComponent(proxyUri.password)}`).toString('base64')}`;
      }
      req = http.request({
        host: proxyUri.hostname,
        port: Number(proxyUri.port) || 8080,
        path: targetUrl,
        method,
        headers: pHeaders,
        agent: false
      }, onResponse);
    } else {
      const mod = isHttps ? https : http;
      req = mod.request({
        hostname: u.hostname,
        port: targetPort,
        path: `${u.pathname}${u.search}`,
        method,
        headers,
        agent: false
      }, onResponse);
    }

    const timer = setTimeout(() => {
      try { req.destroy(new Error('请求超时')); } catch {}
      done(reject, new Error(`请求超时 (${Math.round(timeoutMs / 1000)}s)`));
    }, timeoutMs);

    req.on('error', (err) => done(reject, err));
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

export async function proxyRequest(targetUrl, opts = {}) {
  const startMs = Date.now();
  const resolved = opts.proxyOverride !== undefined
    ? { url: normalizeProxyUrl(opts.proxyOverride), source: opts.proxyOverride ? 'override' : 'direct' }
    : resolveEffectiveProxy(targetUrl, opts.networkSettings || {});

  const maxRedirects = Number.isInteger(opts.maxRedirects) ? opts.maxRedirects : 2;
  let currentUrl = targetUrl;

  const runWithProxy = async (proxyUrl, proxySource) => {
    let url = currentUrl;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const resp = await executeSingleRequest(url, opts, proxyUrl);
      if ([301, 302, 303, 307, 308].includes(resp.status) && resp.headers.location && hop < maxRedirects) {
        url = new URL(resp.headers.location, url).toString();
        continue;
      }
      return {
        ...resp,
        latencyMs: Date.now() - startMs,
        usedProxy: proxyUrl || '',
        proxySource
      };
    }
    throw new Error('重定向次数过多');
  };

  try {
    return await runWithProxy(resolved.url, resolved.source);
  } catch (err) {
    // If an auto-detected OS/env proxy refused connection (e.g. proxy software closed while OS flag lingered), try direct once!
    const isProxyUnreachable = resolved.url && (resolved.source === 'system' || resolved.source === 'env') &&
      /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|代理连接|连接代理/i.test(String(err?.message || err));
    if (isProxyUnreachable) {
      try {
        return await runWithProxy('', 'direct_fallback');
      } catch {}
    }
    return {
      ok: false,
      status: 0,
      headers: {},
      text: '',
      json: () => null,
      latencyMs: Date.now() - startMs,
      usedProxy: resolved.url || '',
      proxySource: resolved.source,
      error: String(err?.message || err)
    };
  }
}
