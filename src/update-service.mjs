import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { APP_ROOT, DATA_DIR, safeJsonParse } from './crypto-vault.mjs';

// ZERO-AGGRESSION DESIGN (aligned with Mita Detector AV-Hygiene standard):
// - Pure read-only HTTPS JSON checks (GitHub Raw + jsDelivr mirror, 3.5s timeout, 64KB cap)
// - ZERO runtime remote ZIP download / self-overwrite dropper behavior
// - Upgrades guide users safely to the official HTTPS release page / Inno Setup installer (preserving data/)

const PKG_PATH = path.join(APP_ROOT, 'package.json');
const LOCAL_UPDATE_PATH = path.join(APP_ROOT, 'cockpit-update.json');
const LOCAL_ANNOUNCEMENT_PATH = path.join(APP_ROOT, 'cockpit-announcement.json');
const UPDATE_CACHE_PATH = path.join(DATA_DIR, 'update-cache.json');
const ANNOUNCEMENT_CACHE_PATH = path.join(DATA_DIR, 'announcement-cache.json');

const MAX_JSON_BYTES = 64 * 1024;
const FETCH_TIMEOUT_MS = 3500;

let cachedVersion = null;
let lastUpdateResult = null;
let lastAnnouncementResult = null;

export function getAppVersion() {
  if (cachedVersion) return cachedVersion;
  try {
    const pkg = safeJsonParse(fs.readFileSync(PKG_PATH, 'utf8'));
    cachedVersion = String(pkg.version || '3.2.3').trim();
  } catch {
    cachedVersion = '3.2.3';
  }
  return cachedVersion;
}

function cleanStr(val, maxLen = 400, fallback = '') {
  if (val === null || val === undefined) return fallback;
  const s = String(val).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  return s ? s.slice(0, maxLen) : fallback;
}

export function cleanHttpsUrl(val, fallback = '') {
  const s = cleanStr(val, 500, '');
  if (!s) return fallback;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:') return u.toString();
  } catch {}
  return fallback;
}

export function compareSemver(a, b) {
  const parse = (v) => {
    const cleaned = String(v || '0.0.0').trim().replace(/^v/i, '');
    const [core, pre = ''] = cleaned.split('-', 2);
    const nums = core.split('.').map(n => {
      const x = parseInt(n, 10);
      return Number.isFinite(x) ? x : 0;
    });
    while (nums.length < 3) nums.push(0);
    return { nums: nums.slice(0, 3), pre };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

export function buildMirrorUrls(updateCfg = {}, kind = 'update') {
  const envUrl = kind === 'update'
    ? String(process.env.MITA_COCKPIT_UPDATE_URL || '').trim()
    : String(process.env.MITA_ANNOUNCEMENT_URL || process.env.MITA_COCKPIT_ANNOUNCEMENT_URL || '').trim();
  const customUrl = kind === 'update'
    ? cleanHttpsUrl(updateCfg.customManifestUrl, '')
    : cleanHttpsUrl(updateCfg.customAnnouncementUrl, '');

  const urls = [];
  if (envUrl && cleanHttpsUrl(envUrl, '')) urls.push(cleanHttpsUrl(envUrl, ''));
  if (customUrl) urls.push(customUrl);

  const repo = cleanStr(
    kind === 'announcement' ? (updateCfg.announcementRepo || 'kokilathotamahadeva-tech/mitaaita') : updateCfg.repo,
    120,
    kind === 'announcement' ? 'kokilathotamahadeva-tech/mitaaita' : 'kokilathotamahadeva-tech/mita-cockpit'
  )
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\/+$/, '');
  const branch = cleanStr(updateCfg.branch, 60, 'main');

  if (repo.includes('/')) {
    if (kind === 'update') {
      const filePath = cleanStr(updateCfg.manifestFile, 160, 'cockpit-update.json').replace(/^\/+/, '');
      urls.push(`https://raw.githubusercontent.com/${repo}/${branch}/${filePath}`);
      urls.push(`https://cdn.jsdelivr.net/gh/${repo}@${branch}/${filePath}`);
    } else {
      // Primary: dedicated cockpit-announcement.json managed by 米塔公告管理台.exe
      // Secondary fallback: shared announcement.json (so default publish in 米塔公告管理台 works immediately too!)
      const primary = cleanStr(updateCfg.announcementFile, 160, 'cockpit-announcement.json').replace(/^\/+/, '');
      urls.push(`https://raw.githubusercontent.com/${repo}/${branch}/${primary}`);
      urls.push(`https://cdn.jsdelivr.net/gh/${repo}@${branch}/${primary}`);
      if (primary !== 'announcement.json') {
        urls.push(`https://raw.githubusercontent.com/${repo}/${branch}/announcement.json`);
        urls.push(`https://cdn.jsdelivr.net/gh/${repo}@${branch}/announcement.json`);
      }
    }
  }
  return [...new Set(urls)];
}

async function fetchJsonWithCap(url, forceRefresh = false) {
  const target = forceRefresh
    ? `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`
    : url;
  const res = await fetch(target, {
    headers: {
      Accept: 'application/json',
      'User-Agent': `Mita-Cockpit/${getAppVersion()}`
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_JSON_BYTES) throw new Error('远端 JSON 超过 64KB 安全上限');
  return safeJsonParse(buf.toString('utf8'));
}

// =========================================================================
// PART 1: READ-ONLY SOFTWARE VERSION CHECK (Zero self-overwrite / Zero dropper)
// =========================================================================
function readLocalDefaultUpdate() {
  try {
    if (fs.existsSync(LOCAL_UPDATE_PATH)) {
      return sanitizeUpdateManifest(safeJsonParse(fs.readFileSync(LOCAL_UPDATE_PATH, 'utf8')));
    }
  } catch {}
  return sanitizeUpdateManifest({});
}

export function sanitizeUpdateManifest(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const ver = getAppVersion();
  const sha = cleanStr(src.sha256, 64, '').toLowerCase();
  return {
    product: cleanStr(src.product, 40, 'mita-cockpit'),
    channel: cleanStr(src.channel, 24, 'stable'),
    latestVersion: cleanStr(src.latestVersion || src.version, 32, ver),
    minSupportedVersion: cleanStr(src.minSupportedVersion, 32, '3.0.0'),
    publishedAt: cleanStr(src.publishedAt || src.updatedAt, 32, new Date().toISOString().slice(0, 10)),
    releaseNotes: Array.isArray(src.releaseNotes)
      ? src.releaseNotes.slice(0, 16).map(x => cleanStr(x, 260, '')).filter(Boolean)
      : [],
    downloadPageUrl: cleanHttpsUrl(src.downloadPageUrl, 'https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/latest'),
    sha256: /^[0-9a-f]{64}$/.test(sha) ? sha : '',
    forceUpdate: Boolean(src.forceUpdate)
  };
}

export async function checkForUpdates(updateCfg = {}, { forceRefresh = false } = {}) {
  const currentVersion = getAppVersion();
  const urls = buildMirrorUrls(updateCfg, 'update');
  const nowIso = new Date().toISOString();

  let manifest = null;
  let source = 'builtin';
  let sourceUrl = '';
  let lastError = '';

  for (const url of urls) {
    try {
      const raw = await fetchJsonWithCap(url, forceRefresh);
      manifest = sanitizeUpdateManifest(raw);
      source = 'remote';
      sourceUrl = url;
      try {
        await fsp.mkdir(DATA_DIR, { recursive: true });
        await fsp.writeFile(UPDATE_CACHE_PATH, JSON.stringify({ manifest, checkedAt: nowIso, sourceUrl }, null, 2), 'utf8');
      } catch {}
      break;
    } catch (err) {
      lastError = String(err?.message || err);
    }
  }

  if (!manifest) {
    try {
      if (fs.existsSync(UPDATE_CACHE_PATH)) {
        const cached = safeJsonParse(fs.readFileSync(UPDATE_CACHE_PATH, 'utf8'));
        if (cached?.manifest) {
          manifest = sanitizeUpdateManifest(cached.manifest);
          source = 'cache';
          sourceUrl = cached.sourceUrl || '';
        }
      }
    } catch {}
  }

  if (!manifest) {
    manifest = readLocalDefaultUpdate();
    source = 'builtin';
  }

  const hasUpdate = compareSemver(manifest.latestVersion, currentVersion) > 0;
  lastUpdateResult = {
    currentVersion,
    latestVersion: manifest.latestVersion,
    hasUpdate,
    isSkipped: Boolean(hasUpdate && updateCfg.skippedVersion && updateCfg.skippedVersion === manifest.latestVersion),
    source,
    sourceUrl,
    checkedAt: nowIso,
    remoteNote: source === 'remote' ? '' : (lastError ? `远端清单暂不可达（${lastError}），已回退本地状态` : '当前使用内置版本清单'),
    manifest,
    mirrors: urls
  };
  return lastUpdateResult;
}

export function getCachedUpdateStatus(updateCfg = {}) {
  if (lastUpdateResult) {
    return {
      ...lastUpdateResult,
      isSkipped: Boolean(lastUpdateResult.hasUpdate && updateCfg.skippedVersion === lastUpdateResult.latestVersion)
    };
  }
  const manifest = readLocalDefaultUpdate();
  const currentVersion = getAppVersion();
  return {
    currentVersion,
    latestVersion: manifest.latestVersion,
    hasUpdate: compareSemver(manifest.latestVersion, currentVersion) > 0,
    isSkipped: false,
    source: 'builtin',
    sourceUrl: '',
    checkedAt: null,
    remoteNote: '尚未检查远端更新',
    manifest,
    mirrors: buildMirrorUrls(updateCfg, 'update')
  };
}

// =========================================================================
// PART 2: REMOTE ANNOUNCEMENT (100% Parity with 米塔检测 & 米塔公告管理台.exe!)
// =========================================================================
const FALLBACK_ANNOUNCEMENT = {
  id: 'cockpit-builtin-3.2.0',
  updatedAt: '2026-12-31',
  badge: '米塔驾驶舱 · 官方公告',
  privacyTag: '所有账号与凭据均在本机离线 AES-256-GCM 加密封装 · 隐私零上传',
  title: '👋 欢迎使用「米塔驾驶舱」',
  subtitle: '本机同模型多账号一键切换台 · 零假数据 · 独立目录加密封装',
  notice: {
    type: 'info',
    text: '本公告已接入「米塔公告管理台」，支持 GitHub Raw + jsDelivr 双源实时同步与离线自动降级。'
  },
  blocks: [
    {
      type: 'grid2',
      items: [
        { icon: '🔐', title: '纯本地加密独立封装', text: '每个账号独占目录与 vault.enc 密文库，主密钥绑定本机用户身份，切出前自动回写最新 OAuth Token。' },
        { icon: '⚡', title: '同模型一键切号 & 429 接管', text: '支持 Codex / Claude CLI 原子热切、系统托盘右键秒切与本地 API 网关 429 自动故障切号。' },
        { icon: '🕵️', title: '默认浏览器隐私模式登录', text: '官方登录自动调用默认浏览器隐私/无痕窗口，多账号登录互不串号。' },
        { icon: '🎀', title: '《MiSide》官方还原彩蛋', text: '右键左上角袖珍米塔可换装 4K 原版米塔，连点 3 次解锁经典衣柜打响指剧情彩蛋。' }
      ]
    }
  ],
  adCard: {
    tag: '🔥 官方推荐 · AI 模型对比平台',
    title: '米塔对比站',
    url: 'https://compare.mitaaita.com/',
    description: '想知道不同大模型谁更稳、谁更强？上米塔对比站直观横向对比，搭配「米塔驾驶舱」多账号切换更高效！',
    ctaText: '🚀 立即访问对比站 →'
  },
  billboard: {
    pill: '🔥 推荐广告',
    title: '米塔 AI 模型对比站',
    url: 'https://compare.mitaaita.com/',
    desc: '主流大模型横向对比与选型参考，搭配「米塔驾驶舱」多账号管理更顺手',
    ctaText: '立即访问 →'
  },
  footerNote: '每次启动均会展示最新公告，也可随时点击顶部「📢 公告」按钮查看',
  confirmText: '我知道了，开始使用米塔驾驶舱'
};

function sanitizeAnnouncementBlock(b) {
  if (!b || typeof b !== 'object') return null;
  const type = cleanStr(b.type, 24, '').toLowerCase();
  if (type === 'grid2') {
    const items = Array.isArray(b.items)
      ? b.items.slice(0, 8).map(it => ({
        icon: cleanStr(it?.icon, 8, '✨'),
        title: cleanStr(it?.title, 80, ''),
        text: cleanStr(it?.text, 300, '')
      })).filter(it => it.title || it.text)
      : [];
    return items.length ? { type: 'grid2', items } : null;
  }
  if (type === 'bullets') {
    const items = Array.isArray(b.items) ? b.items.slice(0, 12).map(x => cleanStr(x, 260, '')).filter(Boolean) : [];
    return items.length ? { type: 'bullets', title: cleanStr(b.title, 80, ''), items } : null;
  }
  if (type === 'paragraph') {
    const text = cleanStr(b.text, 800, '');
    return text ? { type: 'paragraph', title: cleanStr(b.title, 80, ''), text } : null;
  }
  if (type === 'callout') {
    const text = cleanStr(b.text, 500, '');
    const toneRaw = cleanStr(b.tone, 16, 'blue').toLowerCase();
    const tone = ['blue', 'green', 'amber', 'rose'].includes(toneRaw) ? toneRaw : 'blue';
    return text ? { type: 'callout', tone, title: cleanStr(b.title, 80, ''), text } : null;
  }
  if (type === 'image') {
    const src = cleanHttpsUrl(b.src, '');
    return src ? { type: 'image', src, alt: cleanStr(b.alt, 120, '公告配图'), href: cleanHttpsUrl(b.href, '') } : null;
  }
  return null;
}

export function sanitizeAnnouncement(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const base = FALLBACK_ANNOUNCEMENT;
  let notice = null;
  if (src.notice && typeof src.notice === 'object') {
    const text = cleanStr(src.notice.text, 300, '');
    if (text) {
      const t = cleanStr(src.notice.type, 16, 'info').toLowerCase();
      notice = { type: ['info', 'tip', 'warn'].includes(t) ? t : 'info', text };
    }
  } else if (src.notice === undefined) {
    notice = base.notice;
  }

  const blocks = Array.isArray(src.blocks)
    ? src.blocks.slice(0, 10).map(sanitizeAnnouncementBlock).filter(Boolean)
    : base.blocks;

  let adCard = null;
  if (src.adCard === undefined) {
    adCard = base.adCard;
  } else if (src.adCard && typeof src.adCard === 'object') {
    const safeUrl = cleanHttpsUrl(src.adCard.url, base.adCard.url);
    adCard = {
      tag: cleanStr(src.adCard.tag, 60, base.adCard.tag),
      title: cleanStr(src.adCard.title, 80, base.adCard.title),
      url: safeUrl,
      description: cleanStr(src.adCard.description, 320, base.adCard.description),
      ctaText: cleanStr(src.adCard.ctaText, 40, base.adCard.ctaText)
    };
  }

  const bbSrc = src.billboard && typeof src.billboard === 'object' ? src.billboard : base.billboard;
  const billboard = src.billboard === null ? null : {
    pill: cleanStr(bbSrc.pill, 32, base.billboard.pill),
    title: cleanStr(bbSrc.title, 60, base.billboard.title),
    url: cleanHttpsUrl(bbSrc.url, base.billboard.url),
    desc: cleanStr(bbSrc.desc, 160, base.billboard.desc),
    ctaText: cleanStr(bbSrc.ctaText, 24, base.billboard.ctaText)
  };

  return {
    id: cleanStr(src.id, 64, base.id),
    updatedAt: cleanStr(src.updatedAt, 32, base.updatedAt),
    badge: cleanStr(src.badge, 48, base.badge),
    privacyTag: cleanStr(src.privacyTag, 120, base.privacyTag),
    title: cleanStr(src.title, 100, base.title),
    subtitle: cleanStr(src.subtitle, 220, base.subtitle),
    notice,
    blocks: blocks.length ? blocks : base.blocks,
    adCard,
    billboard,
    footerNote: cleanStr(src.footerNote, 160, base.footerNote),
    confirmText: cleanStr(src.confirmText, 40, base.confirmText)
  };
}

function readLocalDefaultAnnouncement() {
  try {
    if (fs.existsSync(LOCAL_ANNOUNCEMENT_PATH)) {
      return sanitizeAnnouncement(safeJsonParse(fs.readFileSync(LOCAL_ANNOUNCEMENT_PATH, 'utf8')));
    }
  } catch {}
  return sanitizeAnnouncement(FALLBACK_ANNOUNCEMENT);
}

export async function getRemoteAnnouncement(updateCfg = {}, { forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && lastAnnouncementResult && now - lastAnnouncementResult.fetchedAtMs < 60_000) {
    return lastAnnouncementResult;
  }
  const urls = buildMirrorUrls(updateCfg, 'announcement');
  for (const url of urls) {
    try {
      const raw = await fetchJsonWithCap(url, forceRefresh);
      const data = sanitizeAnnouncement(raw);
      try {
        await fsp.mkdir(DATA_DIR, { recursive: true });
        await fsp.writeFile(ANNOUNCEMENT_CACHE_PATH, JSON.stringify(data, null, 2), 'utf8');
      } catch {}
      lastAnnouncementResult = { source: 'remote', sourceUrl: url, fetchedAt: new Date(now).toISOString(), fetchedAtMs: now, data };
      return lastAnnouncementResult;
    } catch {}
  }

  try {
    if (fs.existsSync(ANNOUNCEMENT_CACHE_PATH)) {
      const cached = sanitizeAnnouncement(safeJsonParse(fs.readFileSync(ANNOUNCEMENT_CACHE_PATH, 'utf8')));
      lastAnnouncementResult = { source: 'cache', sourceUrl: '', fetchedAt: new Date(now).toISOString(), fetchedAtMs: now, data: cached };
      return lastAnnouncementResult;
    }
  } catch {}

  const fallback = readLocalDefaultAnnouncement();
  lastAnnouncementResult = { source: 'builtin', sourceUrl: '', fetchedAt: new Date(now).toISOString(), fetchedAtMs: now, data: fallback };
  return lastAnnouncementResult;
}

export function getCachedAnnouncementSummary() {
  if (lastAnnouncementResult) return lastAnnouncementResult;
  return { source: 'builtin', sourceUrl: '', fetchedAt: null, fetchedAtMs: 0, data: readLocalDefaultAnnouncement() };
}

export function prefetchUpdateAndAnnouncement(updateCfg = {}) {
  if (updateCfg.autoCheckOnStart !== false) {
    checkForUpdates(updateCfg, { forceRefresh: false }).catch(() => {});
  }
  getRemoteAnnouncement(updateCfg, { forceRefresh: false }).catch(() => {});
}
