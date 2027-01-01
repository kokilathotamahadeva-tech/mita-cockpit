import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  DATA_DIR,
  writeEncryptedVaultFile,
  readEncryptedVaultFile,
  credentialFingerprint,
  maskSecret,
  safeJsonParse,
  secureWipeDir,
  secureWipeFile
} from './crypto-vault.mjs';
import { scanLocalTools, estimateDirSize } from './discovery.mjs';

export const ACCOUNTS_DIR = path.join(DATA_DIR, 'accounts');
export const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
export const HISTORY_FILE = path.join(DATA_DIR, 'switch-history.json');
export const SNAPSHOTS_DIR = path.join(DATA_DIR, 'snapshots');
export const CLI_BACKUPS_DIR = path.join(DATA_DIR, 'cli-backups');
export const TMP_LOGIN_DIR = path.join(DATA_DIR, 'tmp-login');
export const GATEWAY_LOG_FILE = path.join(DATA_DIR, 'gateway-logs.jsonl');

export const PLATFORMS = [
  { id: 'codex', name: 'Codex', fullName: 'Codex (OpenAI)', category: 'cli', color: '#10b981', tint: '#e6faf5', defaultModel: 'gpt-5.4', defaultBaseUrl: 'https://api.openai.com/v1', defaultPlan: 'PLUS', supportsOfficialLogin: true, cliKind: 'codex', guide: '读取/写入官方 ~/.codex 目录；通过官方 codex login 隔离登录或本机纳管后，可查询真实 5h / Weekly 剩余额度并一键原子切号。' },
  { id: 'claude', name: 'Claude', fullName: 'Claude (Anthropic)', category: 'cli', color: '#ea580c', tint: '#fff2e8', defaultModel: 'claude-sonnet-4-6', defaultBaseUrl: 'https://api.anthropic.com/v1', defaultPlan: 'PRO', supportsOfficialLogin: true, cliKind: 'claude', guide: '仅操作官方 ~/.claude/settings.json 的 env 区块（切号前自动备份）；无账号时保持空状态，绝不伪造账号或假额度。' },
  { id: 'gemini', name: 'Gemini', fullName: 'Gemini API', category: 'api', color: '#2563eb', tint: '#e8f1ff', defaultModel: 'gemini-2.5-pro', defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', defaultPlan: 'API', supportsOfficialLogin: false, cliKind: null, guide: '通过添加你的官方 Gemini API Key 纳管多账号，接入本地网关即可毫秒级切换并记录真实转发 Token 消耗。' },
  { id: 'deepseek', name: 'DeepSeek', fullName: 'DeepSeek / 国产模型', category: 'api', color: '#4f46e5', tint: '#eef2ff', defaultModel: 'deepseek-chat', defaultBaseUrl: 'https://api.deepseek.com/v1', defaultPlan: 'API', supportsOfficialLogin: false, cliKind: null, guide: '支持 DeepSeek / 通义 / 智谱 / Kimi 等 OpenAI 兼容 API 多账号切换与 429 自动故障接管。' },
  { id: 'cursor', name: 'Cursor', fullName: 'Cursor IDE', category: 'ide', color: '#111827', tint: '#f1f5f9', defaultModel: 'cursor', defaultBaseUrl: '', defaultPlan: 'IDE', supportsOfficialLogin: true, cliKind: null, ideToolId: 'cursor', guide: '每个 Cursor 账号独立封装在 data/accounts/<id>/profile/ 中，使用官方 --user-data-dir 隔离登录态，互不串号。' },
  { id: 'copilot', name: 'GitHub Copilot', fullName: 'VS Code / Copilot', category: 'ide', color: '#0284c7', tint: '#e0f2fe', defaultModel: 'vscode', defaultBaseUrl: '', defaultPlan: 'IDE', supportsOfficialLogin: true, cliKind: null, ideToolId: 'vscode', guide: '使用官方 --user-data-dir 为不同 GitHub Copilot 账号创建独立 VS Code 工作区档案。' },
  { id: 'windsurf', name: 'Windsurf', fullName: 'Windsurf IDE', category: 'ide', color: '#0ea5e9', tint: '#e6f7ff', defaultModel: 'windsurf', defaultBaseUrl: '', defaultPlan: 'IDE', supportsOfficialLogin: true, cliKind: null, ideToolId: 'windsurf', guide: '使用官方 --user-data-dir 隔离多账号 Windsurf 登录态。' },
  { id: 'codebuddy', name: 'CodeBuddy', fullName: 'CodeBuddy', category: 'ide', color: '#7c3aed', tint: '#f3e8ff', defaultModel: 'codebuddy', defaultBaseUrl: '', defaultPlan: 'IDE', supportsOfficialLogin: true, cliKind: null, ideToolId: 'codebuddy', guide: '使用官方 --user-data-dir 隔离多账号 CodeBuddy 登录态。' },
  { id: 'workbuddy', name: 'WorkBuddy', fullName: 'WorkBuddy', category: 'ide', color: '#059669', tint: '#e6faf3', defaultModel: 'workbuddy', defaultBaseUrl: '', defaultPlan: 'IDE', supportsOfficialLogin: true, cliKind: null, ideToolId: 'workbuddy', guide: '使用官方 --user-data-dir 隔离多账号 WorkBuddy 登录态。' },
  { id: 'trae', name: 'Trae', fullName: 'Trae IDE', category: 'ide', color: '#14b8a6', tint: '#e6f9f6', defaultModel: 'trae', defaultBaseUrl: '', defaultPlan: 'IDE', supportsOfficialLogin: true, cliKind: null, ideToolId: 'trae', guide: '使用官方 --user-data-dir 隔离多账号 Trae 登录态。' },
  { id: 'kiro', name: 'Kiro', fullName: 'Kiro IDE', category: 'ide', color: '#8b5cf6', tint: '#f2ecff', defaultModel: 'kiro', defaultBaseUrl: '', defaultPlan: 'IDE', supportsOfficialLogin: true, cliKind: null, ideToolId: 'kiro', guide: '使用官方 --user-data-dir 隔离多账号 Kiro 登录态。' },
  { id: 'qoder', name: 'Qoder', fullName: 'Qoder IDE', category: 'ide', color: '#f97316', tint: '#fff3e8', defaultModel: 'qoder', defaultBaseUrl: '', defaultPlan: 'IDE', supportsOfficialLogin: true, cliKind: null, ideToolId: 'qoder', guide: '使用官方 --user-data-dir 隔离多账号 Qoder 登录态。' },
  { id: 'zed', name: 'Zed', fullName: 'Zed Editor', category: 'ide', color: '#334155', tint: '#f1f5f9', defaultModel: 'zed', defaultBaseUrl: '', defaultPlan: 'IDE', supportsOfficialLogin: false, cliKind: null, ideToolId: 'zed', guide: '管理本机 Zed 工作区配置与启动入口。' },
  { id: 'hub', name: '中转站', fullName: '中转站 / 自定义 API', category: 'api', color: '#d97706', tint: '#fffbeb', defaultModel: 'gpt-5.4', defaultBaseUrl: 'http://127.0.0.1:11434/v1', defaultPlan: 'API', supportsOfficialLogin: false, cliKind: null, guide: '纳管个人中转站、Ollama 或任意 OpenAI 兼容 API 端点，支持多账号池与 429 自动故障切换。' }
];

export function getPlatformDef(id) {
  return PLATFORMS.find(p => p.id === id) || PLATFORMS[0];
}

function ensureDirs() {
  for (const d of [DATA_DIR, ACCOUNTS_DIR, SNAPSHOTS_DIR, CLI_BACKUPS_DIR, TMP_LOGIN_DIR]) {
    fs.mkdirSync(d, { recursive: true });
  }
}

export function newId(prefix = 'acc') {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function getCodexHome() {
  return process.env.MITA_CODEX_HOME || process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

export function getClaudeHome() {
  return process.env.MITA_CLAUDE_HOME || process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

export function getAccountDir(accountId) {
  const safe = path.basename(String(accountId || '')).replace(/[^a-zA-Z0-9_\-]/g, '');
  if (!safe) throw new Error('无效账号 ID');
  return path.join(ACCOUNTS_DIR, safe);
}

function writeAtomic(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, filePath);
  } finally { fs.rmSync(tmp, { force:true }); }
}

function backupCliFile(srcPath, tag) {
  if (!fs.existsSync(srcPath)) return null;
  fs.mkdirSync(CLI_BACKUPS_DIR, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const dst = path.join(CLI_BACKUPS_DIR, `${tag}_${ts}_${path.basename(srcPath)}`);
  fs.copyFileSync(srcPath, dst);
  return dst;
}

// ---------- Settings ----------
export function createDefaultSettings() {
  return {
    schemaVersion: 3,
    brand: {
      appName: '米塔驾驶舱',
      badge: '米塔',
      theme: 'light',
      alertThresholdPct: 20 // Alert when remaining quota <= 20%
    },
    visiblePlatforms: ['codex', 'claude', 'gemini', 'deepseek', 'cursor', 'copilot', 'windsurf', 'codebuddy', 'workbuddy', 'trae', 'kiro', 'qoder', 'zed', 'hub'],
    railPlatforms: ['codex', 'claude', 'gemini', 'deepseek', 'cursor', 'workbuddy', 'hub'],
    gateway: {
      enabled: false,
      host: '127.0.0.1',
      port: 18960,
      defaultModelGroup: 'codex',
      autoFailoverOn429: true,
      requireLocalAuth: false,
      localApiKey: 'sk-mita-local-' + crypto.randomBytes(8).toString('hex'),
      logRequests: true,
      timeoutMs: 60000
    },
    scheduler: {
      enabled: false,
      intervalMinutes: 15,
      pingActiveAccounts: true,
      lastRunAt: null,
      lastSummary: '尚未运行'
    },
    update: {
      autoCheckOnStart: true,
      channel: 'stable',
      repo: 'kokilathotamahadeva-tech/mita-cockpit',
      announcementRepo: 'kokilathotamahadeva-tech/mitaaita',
      branch: 'main',
      manifestFile: 'cockpit-update.json',
      announcementFile: 'cockpit-announcement.json',
      customManifestUrl: '',
      customAnnouncementUrl: '',
      skippedVersion: ''
    },
    network: {
      proxyMode: 'auto', // 'auto' (system/env) | 'custom' | 'direct'
      proxyUrl: ''
    },
    toolOverrides: {},
    stats: {
      totalGatewayRequests: 0,
      totalGatewayPromptTokens: 0,
      totalGatewayCompletionTokens: 0,
      totalGatewayErrors: 0,
      totalAutoFailovers: 0
    },
    updatedAt: new Date().toISOString()
  };
}

let cachedSettings = null;

export function loadSettings() {
  ensureDirs();
  if (cachedSettings) return cachedSettings;
  if (!fs.existsSync(SETTINGS_FILE)) {
    cachedSettings = createDefaultSettings();
    saveSettings(cachedSettings);
    return cachedSettings;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    const def = createDefaultSettings();
    cachedSettings = {
      ...def,
      ...parsed,
      brand: { ...def.brand, ...(parsed.brand || {}) },
      gateway: { ...def.gateway, ...(parsed.gateway || {}) },
      scheduler: { ...def.scheduler, ...(parsed.scheduler || {}) },
      update: { ...def.update, ...(parsed.update || {}) },
      network: { ...def.network, ...(parsed.network || {}) },
      stats: { ...def.stats, ...(parsed.stats || {}) },
      visiblePlatforms: Array.isArray(parsed.visiblePlatforms) ? parsed.visiblePlatforms : def.visiblePlatforms,
      railPlatforms: Array.isArray(parsed.railPlatforms) ? parsed.railPlatforms : def.railPlatforms,
      toolOverrides: parsed.toolOverrides && typeof parsed.toolOverrides === 'object' ? parsed.toolOverrides : {}
    };
    return cachedSettings;
  } catch {
    cachedSettings = createDefaultSettings();
    saveSettings(cachedSettings);
    return cachedSettings;
  }
}

export function saveSettings(next) {
  ensureDirs();
  next.updatedAt = new Date().toISOString();
  cachedSettings = next;
  writeAtomic(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return cachedSettings;
}

// ---------- Per-Account Encapsulated CRUD (ZERO FAKE SEEDS!) ----------
function writeAccountRecord(acc) {
  const dir = getAccountDir(acc.id);
  fs.mkdirSync(dir, { recursive: true });
  writeAtomic(path.join(dir, 'account.json'), JSON.stringify(acc, null, 2));
  return acc;
}

export function readAccountSecret(accountId) {
  const dir = getAccountDir(accountId);
  return readEncryptedVaultFile(path.join(dir, 'vault.enc'));
}

export function writeAccountSecret(accountId, secretObj) {
  const dir = getAccountDir(accountId);
  fs.mkdirSync(dir, { recursive: true });
  const prev = readAccountSecret(accountId);
  const merged = { ...prev, ...secretObj, updatedAt: new Date().toISOString() };
  writeEncryptedVaultFile(path.join(dir, 'vault.enc'), merged);
  return merged;
}

export function clearAccountSecret(accountId) {
  const dir = getAccountDir(accountId);
  secureWipeFile(path.join(dir, 'vault.enc'));
}

// STRICT ZERO-FABRICATION: Only returns accounts actually imported/created by the user,
// with live CLI disk state (~/.codex/auth.json & ~/.claude/settings.json) overlaid as single source of truth!
function readStoredAccountsRaw() {
  ensureDirs();
  const dirs = fs.readdirSync(ACCOUNTS_DIR, { withFileTypes: true }).filter(d => d.isDirectory());
  const out = [];
  for (const d of dirs) {
    const file = path.join(ACCOUNTS_DIR, d.name, 'account.json');
    if (!fs.existsSync(file)) continue;
    try {
      const acc = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (acc && acc.id) out.push(acc);
    } catch {}
  }
  return out.sort((a, b) => (a.priority || 99) - (b.priority || 99));
}

function normalizeAnthropicBaseUrl(url) {
  const clean = String(url || '').trim().toLowerCase().replace(/\/+$/, '');
  if (!clean || clean === 'https://api.anthropic.com' || clean === 'https://api.anthropic.com/v1') {
    return 'https://api.anthropic.com';
  }
  return clean;
}

export function getLiveCliDiskIdentity(kind) {
  if (kind === 'codex') {
    const codexHome = getCodexHome();
    const authPath = path.join(codexHome, 'auth.json');
    if (!fs.existsSync(authPath)) {
      return { kind: 'codex', exists: false, filePath: authPath, cid: '', email: '', userId: '', accountId: '', planTag: '', authMode: '', mtime: null };
    }
    try {
      const raw = fs.readFileSync(authPath, 'utf8');
      const mtime = fs.statSync(authPath).mtime.toISOString();
      const meta = extractCodexIdentityFromRaw(raw);
      const cid = computeCanonicalIdentity({ modelGroup: 'codex', codexAuthRaw: raw });
      return {
        kind: 'codex',
        exists: true,
        filePath: authPath,
        cid,
        email: meta.email || '',
        userId: meta.userId || '',
        accountId: meta.accountId || '',
        planTag: meta.planTag || '',
        authMode: meta.authMode || '',
        mtime
      };
    } catch {
      return { kind: 'codex', exists: true, filePath: authPath, cid: '', email: '', userId: '', accountId: '', planTag: '', authMode: '解析失败', mtime: null };
    }
  }
  if (kind === 'claude') {
    const claudeHome = getClaudeHome();
    const settingsPath = path.join(claudeHome, 'settings.json');
    if (!fs.existsSync(settingsPath)) {
      return { kind: 'claude', exists: false, filePath: settingsPath, cid: '', email: '', hint: '', baseUrl: '', model: '', mtime: null };
    }
    try {
      const raw = fs.readFileSync(settingsPath, 'utf8');
      const mtime = fs.statSync(settingsPath).mtime.toISOString();
      const parsed = safeJsonParse(raw);
      const env = parsed?.env && typeof parsed.env === 'object' ? parsed.env : {};
      const apiKey = String(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || '').trim();
      const baseUrl = String(env.ANTHROPIC_BASE_URL || '').trim();
      const model = String(env.ANTHROPIC_MODEL || '').trim();
      const cid = apiKey ? computeCanonicalIdentity({ modelGroup: 'claude', baseUrl, apiKey }) : '';
      return {
        kind: 'claude',
        exists: true,
        filePath: settingsPath,
        cid,
        email: '',
        hint: model || baseUrl || (apiKey ? maskSecret(apiKey) : '已检测到 settings.json'),
        baseUrl,
        model,
        mtime
      };
    } catch {
      return { kind: 'claude', exists: true, filePath: settingsPath, cid: '', email: '', hint: 'settings.json 解析失败', baseUrl: '', model: '', mtime: null };
    }
  }
  return { kind, exists: false, filePath: '', cid: '' };
}

function resolveAccountCanonicalIdentity(acc) {
  if (!acc) return '';
  if (acc.canonicalIdentity) return acc.canonicalIdentity;
  try {
    const sec = readAccountSecret(acc.id);
    if (acc.accountType === 'cli_codex') {
      return computeCanonicalIdentity({
        modelGroup: 'codex',
        userId: acc.userId,
        emailOrLabel: acc.emailOrLabel,
        apiKey: sec.apiKey,
        codexAuthRaw: sec.codexAuthRaw
      });
    }
    if (acc.accountType === 'cli_claude') {
      const envKey = sec.claudeEnv?.ANTHROPIC_API_KEY || sec.claudeEnv?.ANTHROPIC_AUTH_TOKEN || '';
      const envBase = sec.claudeEnv?.ANTHROPIC_BASE_URL || acc.baseUrl || '';
      return computeCanonicalIdentity({
        modelGroup: 'claude',
        baseUrl: envBase,
        apiKey: sec.apiKey || envKey
      });
    }
  } catch {}
  return '';
}

function overlayLiveDiskActiveState(accounts) {
  const liveCodex = getLiveCliDiskIdentity('codex');
  const liveClaude = getLiveCliDiskIdentity('claude');
  for (const acc of accounts) {
    if (acc.accountType === 'cli_codex') {
      const cid = resolveAccountCanonicalIdentity(acc);
      const needsCidSave = Boolean(cid && !acc.canonicalIdentity);
      if (needsCidSave) acc.canonicalIdentity = cid;
      const matched = Boolean(liveCodex.cid && cid && liveCodex.cid === cid);
      const needsActiveSave = Boolean(acc.isActive) !== matched;
      acc.isActive = matched;
      acc.activeSource = 'live_cli_disk';
      acc.diskVerified = matched;
      if (needsCidSave || needsActiveSave) {
        try { writeAccountRecord(acc); } catch {}
      }
    } else if (acc.accountType === 'cli_claude') {
      const cid = resolveAccountCanonicalIdentity(acc);
      const needsCidSave = Boolean(cid && !acc.canonicalIdentity);
      if (needsCidSave) acc.canonicalIdentity = cid;
      const matched = Boolean(liveClaude.cid && cid && liveClaude.cid === cid);
      const needsActiveSave = Boolean(acc.isActive) !== matched;
      acc.isActive = matched;
      acc.activeSource = 'live_cli_disk';
      acc.diskVerified = matched;
      if (needsCidSave || needsActiveSave) {
        try { writeAccountRecord(acc); } catch {}
      }
    } else if (acc.accountType === 'ide_profile') {
      acc.isActive = false;
      acc.activeSource = 'ide_profile';
      acc.diskVerified = false;
    } else {
      acc.activeSource = 'gateway_pool';
      acc.diskVerified = false;
    }
  }
  return accounts;
}

export function listRawAccounts() {
  return overlayLiveDiskActiveState(readStoredAccountsRaw());
}

export function getRawAccount(id) {
  try {
    const file = path.join(getAccountDir(id), 'account.json');
    if (!fs.existsSync(file)) return null;
    const acc = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!acc || !acc.id) return null;
    overlayLiveDiskActiveState([acc]);
    return acc;
  } catch {
    return null;
  }
}

export function sanitizeAccount(acc) {
  const dir = getAccountDir(acc.id);
  const vaultPath = path.join(dir, 'vault.enc');
  const sec = fs.existsSync(vaultPath) ? readAccountSecret(acc.id) : {};
  const hasApiKey = Boolean(sec.apiKey && sec.apiKey.trim());
  const hasCodexSnapshot = Boolean(sec.codexAuthRaw && sec.codexAuthRaw.trim());
  const hasClaudeSnapshot = Boolean(sec.claudeEnv && Object.keys(sec.claudeEnv).length > 0);
  const profileDir = path.join(dir, 'profile');
  return {
    planTag: acc.planTag || getPlatformDef(acc.modelGroup).defaultPlan,
    inGatewayPool: acc.inGatewayPool !== false,
    tags: Array.isArray(acc.tags) ? acc.tags : [],
    primaryRemainingPct: acc.primaryRemainingPct ?? null,
    primaryResetAt: acc.primaryResetAt || null,
    primaryWindowSeconds: acc.primaryWindowSeconds ?? null,
    secondaryRemainingPct: acc.secondaryRemainingPct ?? null,
    secondaryResetAt: acc.secondaryResetAt || null,
    secondaryWindowSeconds: acc.secondaryWindowSeconds ?? null,
    resetCreditsCount: Number(acc.resetCreditsCount) || 0,
    additionalLimits: Array.isArray(acc.additionalLimits) ? acc.additionalLimits : [],
    subscriptionUntil: acc.subscriptionUntil || null,
    userId: acc.userId || '',
    authMode: acc.authMode || (hasCodexSnapshot ? 'OAuth 登录' : hasApiKey ? 'API Key' : acc.accountType === 'ide_profile' ? 'IDE 独立档案' : '未配置'),
    quotaSource: acc.quotaSource || 'unfetched',
    quotaStale: Boolean(acc.quotaStale),
    quotaProxyUsed: acc.quotaProxyUsed || '',
    quotaUpdatedAt: acc.quotaUpdatedAt || null,
    quotaError: acc.quotaError || '',
    activeSource: acc.activeSource || 'gateway_pool',
    diskVerified: Boolean(acc.diskVerified),
    gatewayRequests: Number(acc.gatewayRequests) || 0,
    gatewayTokensUsed: Number(acc.gatewayTokensUsed) || 0,
    ...acc,
    accountDir: dir,
    profileDir: acc.accountType === 'ide_profile' ? profileDir : '',
    encryptedAtRest: fs.existsSync(vaultPath),
    hasApiKey,
    apiKeyMasked: maskSecret(sec.apiKey || ''),
    hasCodexSnapshot,
    hasClaudeSnapshot,
    credentialSource: hasCodexSnapshot
      ? 'AES-256 加密 · Codex 认证凭据'
      : hasClaudeSnapshot
        ? 'AES-256 加密 · Claude CLI 配置'
        : hasApiKey
          ? `AES-256 加密 · ${maskSecret(sec.apiKey)}`
          : acc.accountType === 'ide_profile'
            ? '官方 --user-data-dir 隔离档案'
            : '尚未导入凭据'
  };
}

export function listSanitizedAccounts() {
  return listRawAccounts().map(sanitizeAccount);
}

function decodeJwtClaim(jwt) {
  if (!jwt || typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    return safeJsonParse(Buffer.from(b64 + pad, 'base64').toString('utf8'));
  } catch { return null; }
}

function extractCodexIdentityFromRaw(rawJson) {
  const out = { userId: '', accountId: '', email: '', planTag: '', subscriptionUntil: null, authMode: '', apiKey: '' };
  if (!rawJson || typeof rawJson !== 'string') return out;
  try {
    const parsed = safeJsonParse(rawJson);
    const idTok = parsed?.tokens?.id_token || parsed?.id_token || '';
    const accTok = parsed?.tokens?.access_token || parsed?.access_token || '';
    out.accountId = parsed?.tokens?.account_id || parsed?.account_id || '';
    if (accTok || idTok) out.authMode = 'OAuth 登录';
    if (typeof parsed?.OPENAI_API_KEY === 'string' && parsed.OPENAI_API_KEY.trim()) {
      out.apiKey = parsed.OPENAI_API_KEY.trim();
      if (!out.authMode) out.authMode = 'API Key';
    }
    for (const t of [idTok, accTok]) {
      const p = decodeJwtClaim(t);
      if (!p) continue;
      const auth = p['https://api.openai.com/auth'] || {};
      const prof = p['https://api.openai.com/profile'] || {};
      if (!out.email) out.email = p.email || prof.email || p.preferred_username || '';
      if (!out.userId) out.userId = auth.chatgpt_user_id || auth.user_id || p.sub || '';
      if (!out.accountId && auth.chatgpt_account_id) out.accountId = auth.chatgpt_account_id;
      if (!out.planTag && auth.chatgpt_plan_type) out.planTag = String(auth.chatgpt_plan_type).toUpperCase().slice(0, 10);
      if (!out.subscriptionUntil && auth.chatgpt_subscription_active_until) out.subscriptionUntil = auth.chatgpt_subscription_active_until;
    }
  } catch {}
  return out;
}

export function computeCanonicalIdentity({ modelGroup, userId, emailOrLabel, baseUrl, apiKey, codexAuthRaw }) {
  if (modelGroup === 'codex') {
    const fromRaw = extractCodexIdentityFromRaw(codexAuthRaw);
    const uid = (userId || fromRaw.userId || '').trim().toLowerCase();
    const email = (fromRaw.email || (emailOrLabel && emailOrLabel.includes('@') ? emailOrLabel : '')).trim().toLowerCase();
    const aid = (fromRaw.accountId || '').trim().toLowerCase();
    if (uid) return `codex:uid:${uid}`;
    if (email) return `codex:email:${email}`;
    if (aid) return `codex:aid:${aid}`;
    const effKey = (fromRaw.apiKey || apiKey || '').trim();
    if (effKey) {
      const kh = crypto.createHash('sha256').update(effKey).digest('hex').slice(0, 16);
      return `codex:apikey:${kh}`;
    }
  }
  if (modelGroup === 'claude' && apiKey && apiKey.trim()) {
    const kh = crypto.createHash('sha256').update(apiKey.trim()).digest('hex').slice(0, 12);
    return `claude:${normalizeAnthropicBaseUrl(baseUrl)}:${kh}`;
  }
  return '';
}

export function createAccountRecord(input, secretPayload = null) {
  ensureDirs();
  const now = new Date().toISOString();
  const groupId = (input.modelGroup || 'codex').trim();
  const pDef = getPlatformDef(groupId);
  const id = newId('acc');
  const accountType = input.accountType || (pDef.cliKind === 'codex' ? 'cli_codex' : pDef.cliKind === 'claude' ? 'cli_claude' : pDef.category === 'ide' ? 'ide_profile' : 'api_gateway');

  const existing = readStoredAccountsRaw();
  const peers = existing.filter(a => a.modelGroup === groupId);
  const isCliManaged = accountType === 'cli_codex' || accountType === 'cli_claude';

  let fp = '';
  if (secretPayload) {
    fp = credentialFingerprint(secretPayload);
  }
  const cid = computeCanonicalIdentity({
    modelGroup: groupId,
    userId: input.userId,
    emailOrLabel: input.emailOrLabel,
    baseUrl: input.baseUrl,
    apiKey: secretPayload?.apiKey,
    codexAuthRaw: secretPayload?.codexAuthRaw
  });

  const existingMatch = peers.find(p =>
    (cid && p.canonicalIdentity && p.canonicalIdentity === cid) ||
    (fp && p.credentialFingerprint && p.credentialFingerprint === fp)
  );

  if (existingMatch) {
    if (input.upsertOnSameIdentity) {
      if (!isCliManaged && accountType !== 'ide_profile' && input.setActive) {
        for (const p of peers) {
          if (p.id !== existingMatch.id && p.isActive) {
            p.isActive = false;
            writeAccountRecord(p);
          }
        }
        existingMatch.isActive = true;
      }
      if (input.name && input.name.trim()) existingMatch.name = input.name.trim();
      if (input.emailOrLabel && input.emailOrLabel.trim()) existingMatch.emailOrLabel = input.emailOrLabel.trim();
      if (input.userId && input.userId.trim()) existingMatch.userId = input.userId.trim();
      if (input.authMode && input.authMode.trim()) existingMatch.authMode = input.authMode.trim();
      if (input.planTag && input.planTag.trim()) existingMatch.planTag = input.planTag.trim().toUpperCase().slice(0, 10);
      if (input.subscriptionUntil) existingMatch.subscriptionUntil = input.subscriptionUntil;
      if (input.modelName && input.modelName.trim()) existingMatch.modelName = input.modelName.trim();
      if (cid) existingMatch.canonicalIdentity = cid;
      if (fp) existingMatch.credentialFingerprint = fp;
      existingMatch.updatedAt = now;
      writeAccountRecord(existingMatch);
      if (secretPayload && Object.keys(secretPayload).length > 0) {
        writeAccountSecret(existingMatch.id, secretPayload);
      }
      const liveFresh = getRawAccount(existingMatch.id) || existingMatch;
      return Object.assign({ ...liveFresh }, { _wasUpdated: true });
    }
    if (!input.allowDuplicate) {
      throw new Error(`检测到重复账号或凭据（指纹 ${fp || cid}），已存在账号「${existingMatch.name}」，已阻止重复导入。`);
    }
  }

  // CLI accounts NEVER fake isActive=true on import; their active status is strictly determined by live disk auth!
  let makeActive = false;
  if (isCliManaged) {
    const liveDisk = getLiveCliDiskIdentity(accountType === 'cli_codex' ? 'codex' : 'claude');
    makeActive = Boolean(liveDisk.cid && cid && liveDisk.cid === cid);
  } else if (accountType === 'api_gateway') {
    makeActive = peers.length === 0 || Boolean(input.setActive);
    if (makeActive) {
      for (const p of peers) {
        if (p.isActive) {
          p.isActive = false;
          writeAccountRecord(p);
        }
      }
    }
  }

  const acc = {
    id,
    name: (input.name || `${pDef.name} 账号 ${peers.length + 1}`).trim(),
    emailOrLabel: (input.emailOrLabel || '').trim(),
    userId: (input.userId || '').trim(),
    canonicalIdentity: cid,
    authMode: (input.authMode || '').trim(),
    modelGroup: groupId,
    accountType,
    modelName: (input.modelName || pDef.defaultModel).trim(),
    planTag: (input.planTag || pDef.defaultPlan).trim().toUpperCase().slice(0, 10),
    inGatewayPool: input.inGatewayPool !== undefined ? Boolean(input.inGatewayPool) : (accountType !== 'ide_profile'),
    baseUrl: (input.baseUrl ?? pDef.defaultBaseUrl).trim(),
    syncCliOnSwitch: input.syncCliOnSwitch !== undefined ? Boolean(input.syncCliOnSwitch) : (accountType === 'cli_codex' || accountType === 'cli_claude'),
    ideToolId: accountType === 'ide_profile' ? (input.ideToolId || pDef.ideToolId || 'cursor') : '',
    workspaceDir: (input.workspaceDir || os.homedir()).trim(),
    // HONEST DEFAULTS: null until real quota is fetched! Never fabricate fake percentages!
    primaryRemainingPct: input.primaryRemainingPct ?? null,
    primaryResetAt: input.primaryResetAt || null,
    secondaryRemainingPct: input.secondaryRemainingPct ?? null,
    secondaryResetAt: input.secondaryResetAt || null,
    subscriptionUntil: input.subscriptionUntil || null,
    quotaSource: input.quotaSource || 'unfetched',
    quotaUpdatedAt: input.quotaUpdatedAt || null,
    quotaError: '',
    gatewayRequests: 0,
    gatewayTokensUsed: 0,
    tags: Array.isArray(input.tags) ? input.tags.filter(Boolean).slice(0, 6) : [],
    isActive: makeActive,
    priority: Number(input.priority) || (peers.length + 1),
    notes: (input.notes || '').trim(),
    credentialFingerprint: fp,
    lastPingMs: null,
    lastPingStatus: 'untested',
    lastPingAt: null,
    lastSwitchedAt: makeActive ? now : null,
    switchCount: makeActive ? 1 : 0,
    createdAt: now
  };

  writeAccountRecord(acc);
  if (secretPayload && Object.keys(secretPayload).length > 0) {
    writeAccountSecret(id, secretPayload);
  }
  if (accountType === 'ide_profile') {
    fs.mkdirSync(path.join(getAccountDir(id), 'profile'), { recursive: true });
  }
  return acc;
}

export function updateAccountRecord(id, body) {
  const acc = getRawAccount(id);
  if (!acc) throw new Error('账号不存在');

  const strFields = ['name', 'emailOrLabel', 'userId', 'authMode', 'modelGroup', 'accountType', 'modelName', 'baseUrl', 'ideToolId', 'workspaceDir', 'notes', 'quotaSource', 'quotaError', 'quotaProxyUsed', 'lastPingStatus'];
  for (const k of strFields) {
    if (typeof body[k] === 'string') acc[k] = body[k].trim();
  }
  if (typeof body.planTag === 'string' && body.planTag.trim()) acc.planTag = body.planTag.trim().toUpperCase().slice(0, 10);
  if (typeof body.inGatewayPool === 'boolean') acc.inGatewayPool = body.inGatewayPool;
  if (typeof body.syncCliOnSwitch === 'boolean') acc.syncCliOnSwitch = body.syncCliOnSwitch;
  if (typeof body.quotaStale === 'boolean') acc.quotaStale = body.quotaStale;
  if (Array.isArray(body.tags)) acc.tags = body.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 6);
  if (Array.isArray(body.additionalLimits)) acc.additionalLimits = body.additionalLimits.slice(0, 6);
  if (typeof body.priority === 'number') acc.priority = body.priority;
  if (typeof body.resetCreditsCount === 'number') acc.resetCreditsCount = body.resetCreditsCount;

  // Real quota & telemetry fields (explicitly nullable)
  for (const k of ['primaryRemainingPct', 'secondaryRemainingPct', 'primaryWindowSeconds', 'secondaryWindowSeconds', 'lastPingMs']) {
    if (body[k] === null || typeof body[k] === 'number') acc[k] = body[k];
  }
  for (const k of ['primaryResetAt', 'secondaryResetAt', 'subscriptionUntil', 'quotaUpdatedAt', 'lastPingAt']) {
    if (body[k] === null || typeof body[k] === 'string') acc[k] = body[k];
  }
  if (typeof body.gatewayRequests === 'number') acc.gatewayRequests = body.gatewayRequests;
  if (typeof body.gatewayTokensUsed === 'number') acc.gatewayTokensUsed = body.gatewayTokensUsed;

  if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
    const merged = writeAccountSecret(id, { apiKey: body.apiKey.trim() });
    acc.credentialFingerprint = credentialFingerprint(merged);
  }
  if (body.clearSecrets === true) {
    clearAccountSecret(id);
    acc.credentialFingerprint = '';
  }

  writeAccountRecord(acc);
  return acc;
}

export function deleteAccountRecord(id) {
  const acc = getRawAccount(id);
  if (!acc) throw new Error('账号不存在');
  const dir = getAccountDir(id);
  secureWipeFile(path.join(dir, 'vault.enc'));
  fs.rmSync(dir, { recursive: true, force: true });

  // Only auto-promote next gateway account; NEVER fake-promote CLI accounts whose truth lives on disk!
  if (acc.isActive && acc.accountType === 'api_gateway') {
    const nextPeer = readStoredAccountsRaw().find(a => a.modelGroup === acc.modelGroup && a.accountType === 'api_gateway');
    if (nextPeer) {
      nextPeer.isActive = true;
      writeAccountRecord(nextPeer);
    }
  }
  return acc;
}

// ---------- History ----------
export function loadSwitchHistory() {
  ensureDirs();
  if (!fs.existsSync(HISTORY_FILE)) return [];
  try {
    const arr = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

function appendSwitchHistory(record) {
  const hist = loadSwitchHistory();
  hist.unshift(record);
  if (hist.length > 80) hist.length = 80;
  writeAtomic(HISTORY_FILE, JSON.stringify(hist, null, 2));
}

// ---------- One-Click Switch Engine ----------
function applyCodexCliConfig(acc) {
  const codexHome = getCodexHome();
  const authPath = path.join(codexHome, 'auth.json');
  const sec = readAccountSecret(acc.id);
  const backups = [];
  const actions = [];

  const raw = sec.codexAuthRaw?.trim() ? sec.codexAuthRaw :
    (sec.apiKey?.trim() ? JSON.stringify({ OPENAI_API_KEY: sec.apiKey.trim() }) : '');
  const targetCid = resolveAccountCanonicalIdentity(acc);
  if (!targetCid || computeCanonicalIdentity({ modelGroup:'codex', codexAuthRaw:raw }) !== targetCid) {
    throw new Error('登录信息缺失或与目标账号不匹配，请重新授权');
  }
  const previous = fs.existsSync(authPath) ? fs.readFileSync(authPath,'utf8') : null;
  if (raw !== previous) {
    if (previous !== null) {
      const backup = path.join(CLI_BACKUPS_DIR, 'codex_auth_' + crypto.randomUUID() + '.enc');
      writeEncryptedVaultFile(backup, { codexAuthRaw: previous });
      backups.push(backup);
    }
    writeAtomic(authPath, raw);
  }
  const verified = getLiveCliDiskIdentity('codex');
  const verifiedOnDisk = verified.cid === targetCid;
  if (!verifiedOnDisk) {
    if (fs.existsSync(authPath) && fs.readFileSync(authPath,'utf8') === raw) {
      if (previous === null) fs.unlinkSync(authPath);
      else writeAtomic(authPath, previous);
    }
    throw new Error('本机登录身份核验失败，请检查是否有其他程序在切换账号');
  }
  actions.push('已核验本机 auth.json，保留原有 config.toml');
  return { synced: true, verifiedOnDisk, targetDir: codexHome, backups, actions };
}

function applyClaudeCliConfig(acc) {
  const claudeHome = getClaudeHome();
  const settingsPath = path.join(claudeHome, 'settings.json');
  const sec = readAccountSecret(acc.id);
  const hasSecret = Boolean((sec.apiKey && sec.apiKey.trim()) || (sec.claudeEnv && Object.keys(sec.claudeEnv).length > 0));
  if (!hasSecret) {
    throw new Error(`账号「${acc.name}」尚未保存有效的 Claude 凭据，无法切换本机 ~/.claude/settings.json`);
  }
  let current = {};
  if (fs.existsSync(settingsPath)) {
    try { current = JSON.parse(fs.readFileSync(settingsPath, 'utf8')); } catch { current = {}; }
  }
  const b = backupCliFile(settingsPath, 'claude_settings');
  const envBlock = { ...(current.env && typeof current.env === 'object' ? current.env : {}) };
  if (sec.claudeEnv && typeof sec.claudeEnv === 'object') Object.assign(envBlock, sec.claudeEnv);
  if (sec.apiKey && sec.apiKey.trim()) envBlock.ANTHROPIC_API_KEY = sec.apiKey.trim();
  if (acc.baseUrl && acc.baseUrl.trim()) envBlock.ANTHROPIC_BASE_URL = acc.baseUrl.trim();
  if (acc.modelName && acc.modelName.trim()) envBlock.ANTHROPIC_MODEL = acc.modelName.trim();
  current.env = envBlock;
  writeAtomic(settingsPath, JSON.stringify(current, null, 2));
  const verified = getLiveCliDiskIdentity('claude');
  const targetCid = resolveAccountCanonicalIdentity(acc);
  const verifiedOnDisk = Boolean(verified.exists && verified.cid && (!targetCid || verified.cid === targetCid));
  return {
    synced: true,
    verifiedOnDisk,
    targetDir: claudeHome,
    backups: b ? [b] : [],
    actions: [`已安全同步并核验 ${settingsPath} 官方 env 区块`]
  };
}

export function launchIdeAccount(acc) {
  const settings = loadSettings();
  const scan = scanLocalTools(settings.toolOverrides);
  const toolId = acc.ideToolId || getPlatformDef(acc.modelGroup).ideToolId || 'cursor';
  const tool = scan.items.find(t => t.id === toolId);
  const profileDir = path.join(getAccountDir(acc.id), 'profile');
  fs.mkdirSync(profileDir, { recursive: true });
  const cwd = acc.workspaceDir && fs.existsSync(acc.workspaceDir) ? acc.workspaceDir : process.cwd();

  if (tool && tool.executablePath && fs.existsSync(tool.executablePath)) {
    const args = [];
    if (tool.supportsUserDataDir) args.push('--user-data-dir', profileDir);
    if (acc.workspaceDir && fs.existsSync(acc.workspaceDir)) args.push(acc.workspaceDir);
    const child = spawn(tool.executablePath, args, { cwd, detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    return { launched: true, pid: child.pid || null, profileDir };
  }
  return { launched: false, reason: `未检测到 ${tool?.name || toolId} 可执行文件，请在“本机雷达”指定路径`, profileDir };
}

// Capture rotated OAuth token of WHICHEVER managed Codex account currently lives in ~/.codex/auth.json
function captureRealDiskCodexBeforeSwitch(allAccounts) {
  const authPath = path.join(getCodexHome(), 'auth.json');
  if (!fs.existsSync(authPath)) return null;
  try {
    const diskRaw = fs.readFileSync(authPath, 'utf8');
    if (!diskRaw.trim()) return null;
    const diskCid = computeCanonicalIdentity({ modelGroup: 'codex', codexAuthRaw: diskRaw });
    if (!diskCid) return null;
    const realDiskPeer = allAccounts.find(a =>
      a.accountType === 'cli_codex' &&
      resolveAccountCanonicalIdentity(a) === diskCid
    );
    if (!realDiskPeer) return null;
    const prevSec = readAccountSecret(realDiskPeer.id);
    if (prevSec.codexAuthRaw === diskRaw) return null;
    const time = raw => {
      const auth = safeJsonParse(raw);
      return Math.max(Date.parse(auth?.last_refresh) || 0,
        Number(decodeJwtClaim(auth?.tokens?.access_token || auth?.access_token)?.iat || 0) * 1000);
    };
    if (time(prevSec.codexAuthRaw) > time(diskRaw)) return null;
    const merged = writeAccountSecret(realDiskPeer.id, { codexAuthRaw: diskRaw });
    const meta = extractCodexIdentityFromRaw(diskRaw);
    realDiskPeer.credentialFingerprint = credentialFingerprint(merged);
    if (meta.planTag) realDiskPeer.planTag = meta.planTag;
    if (meta.subscriptionUntil) realDiskPeer.subscriptionUntil = meta.subscriptionUntil;
    realDiskPeer.canonicalIdentity = diskCid;
    writeAccountRecord(realDiskPeer);
    return `切出前已自动回写本机生效账号「${realDiskPeer.name}」的最新 OAuth Token，切回时不掉登录态`;
  } catch {
    throw new Error('未能保存当前账号的最新登录信息，已停止切换');
  }
}

export function switchAccount(id, options = {}) {
  const all = listRawAccounts();
  const target = all.find(a => a.id === id);
  if (!target) throw new Error('目标账号不存在');

  const isCliManaged = target.accountType === 'cli_codex' || target.accountType === 'cli_claude';
  const prevActive = all.find(a => a.modelGroup === target.modelGroup && a.isActive) || null;
  const shouldSyncCli = options.syncCli !== false && target.syncCliOnSwitch;
  let preSwitchCaptureNote = null;

  // 1. Perform REAL disk switch FIRST (if CLI write fails, nothing in metadata lies!)
  let cliSync = { synced: false, verifiedOnDisk: false, actions: [] };
  let ideLaunch = null;
  if (isCliManaged) {
    if (!shouldSyncCli) {
      throw new Error('该 CLI 账号已关闭「切号时同步写入本机 CLI 配置」，为避免界面与本机实际账号不一致，已拒绝空切；请先在编辑中开启 CLI 同步。');
    }
    if (target.accountType === 'cli_codex') {
      preSwitchCaptureNote = captureRealDiskCodexBeforeSwitch(all);
      cliSync = applyCodexCliConfig(target);
    } else if (target.accountType === 'cli_claude') {
      cliSync = applyClaudeCliConfig(target);
    }
  } else if (target.accountType === 'ide_profile' && options.launchIde !== false) {
    ideLaunch = launchIdeAccount(target);
  }
  if (preSwitchCaptureNote) cliSync.actions = [preSwitchCaptureNote, ...(cliSync.actions || [])];

  // 2. Update persisted records (for CLI accounts, isActive matches verified real disk state)
  const storedAll = readStoredAccountsRaw();
  const now = new Date().toISOString();
  for (const a of storedAll) {
    if (a.modelGroup === target.modelGroup) {
      const nextActive = a.id === target.id && (target.accountType !== 'ide_profile');
      if (a.id === target.id) {
        a.isActive = nextActive;
        a.lastSwitchedAt = now;
        a.switchCount = (a.switchCount || 0) + 1;
        writeAccountRecord(a);
      } else if (a.isActive) {
        a.isActive = false;
        writeAccountRecord(a);
      }
    }
  }

  if (target.accountType !== 'ide_profile') {
    const settings = loadSettings();
    settings.gateway.defaultModelGroup = target.modelGroup;
    saveSettings(settings);
  }

  const liveAfter = getRawAccount(target.id) || target;
  const record = {
    id: newId('sw'),
    ts: now,
    modelGroup: target.modelGroup,
    fromId: prevActive?.id || null,
    fromName: prevActive?.name || (isCliManaged ? '本机原登录态' : '无'),
    toId: target.id,
    toName: target.name,
    reason: options.reason || 'manual',
    cliSynced: cliSync.synced,
    verifiedOnDisk: Boolean(cliSync.verifiedOnDisk),
    actions: cliSync.actions
  };
  appendSwitchHistory(record);
  return { ok: true, switched: record, account: sanitizeAccount(liveAfter), cliSync, ideLaunch };
}

export function nextAccount(modelGroup) {
  const peers = listRawAccounts()
    .filter(a => a.modelGroup === modelGroup)
    .sort((a, b) => (a.priority || 99) - (b.priority || 99));
  if (peers.length === 0) throw new Error(`平台 ${modelGroup} 暂无已导入账号`);
  const idx = peers.findIndex(a => a.isActive);
  return peers[(idx + 1) % peers.length];
}

export function cycleNextAccount(modelGroup, options = {}) {
  return switchAccount(nextAccount(modelGroup).id, options);
}

export function cleanIdeAccountCache(id) {
  const acc = getRawAccount(id);
  if (!acc || acc.accountType !== 'ide_profile') throw new Error('仅支持清理桌面 IDE 档案缓存');
  const profileDir = path.join(getAccountDir(id), 'profile');
  const cacheSubdirs = ['Cache', 'CachedData', 'Code Cache', 'GPUCache', 'logs', 'Crashpad'];
  let freedBytes = 0;
  for (const sub of cacheSubdirs) {
    const p = path.join(profileDir, sub);
    if (fs.existsSync(p)) {
      freedBytes += estimateDirSize(p, 5000).bytes;
      fs.rmSync(p, { recursive: true, force: true });
    }
  }
  return { id, freedBytes };
}

export function getTraySummary() {
  const accounts = listSanitizedAccounts();
  const groups = PLATFORMS.map(p => ({
    id: p.id,
    label: p.name,
    items: accounts
      .filter(a => a.modelGroup === p.id)
      .sort((a, b) => (a.priority || 99) - (b.priority || 99))
      .map(a => ({ id: a.id, name: a.name, modelName: a.modelName,
        desktopSwitch: a.accountType === 'cli_codex' && a.hasCodexSnapshot && a.authMode !== 'API Key',
        isActive: Boolean(a.isActive) }))
  })).filter(g => g.items.length > 0);
  return { groups };
}

export function appendGatewayLog(entry) {
  ensureDirs();
  fs.appendFileSync(GATEWAY_LOG_FILE, JSON.stringify({ ...entry, ts: entry.ts || new Date().toISOString() }) + '\n', 'utf8');
}

export function readGatewayLogs(limit = 80) {
  ensureDirs();
  if (!fs.existsSync(GATEWAY_LOG_FILE)) return [];
  const raw = fs.readFileSync(GATEWAY_LOG_FILE, 'utf8').trim();
  if (!raw) return [];
  const out = [];
  for (const line of raw.split('\n').slice(-limit).reverse()) {
    try { out.push(JSON.parse(line)); } catch {}
  }
  return out;
}

export function clearGatewayLogs() {
  ensureDirs();
  fs.writeFileSync(GATEWAY_LOG_FILE, '', 'utf8');
}

export function createRedactedSnapshot(label = '') {
  ensureDirs();
  const settings = loadSettings();
  const accounts = listRawAccounts();
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const id = `snap_${ts}`;
  const safeSettings = JSON.parse(JSON.stringify(settings));
  safeSettings.gateway.localApiKey = '';
  const snap = {
    id,
    label: label.trim() || `自动快照 ${new Date().toLocaleString('zh-CN')}`,
    createdAt: new Date().toISOString(),
    summary: { accounts: accounts.length, activeAccounts: accounts.filter(a => a.isActive).length },
    settings: safeSettings,
    accounts
  };
  const fp = path.join(SNAPSHOTS_DIR, `${id}.json`);
  writeAtomic(fp, JSON.stringify(snap, null, 2));
  return { id, label: snap.label, createdAt: snap.createdAt, summary: snap.summary, bytes: fs.statSync(fp).size };
}

export function listSnapshots() {
  ensureDirs();
  return fs.readdirSync(SNAPSHOTS_DIR).filter(f => f.endsWith('.json')).sort().reverse().map(f => {
    const full = path.join(SNAPSHOTS_DIR, f);
    try {
      const p = JSON.parse(fs.readFileSync(full, 'utf8'));
      return { id: p.id || f.replace(/\.json$/, ''), label: p.label || f, createdAt: p.createdAt, summary: p.summary || {}, bytes: fs.statSync(full).size };
    } catch { return null; }
  }).filter(Boolean);
}

export function restoreRedactedSnapshot(snapshotId) {
  const safeId = path.basename(snapshotId).replace(/[^a-zA-Z0-9_\-]/g, '');
  const full = path.join(SNAPSHOTS_DIR, `${safeId}.json`);
  if (!fs.existsSync(full)) throw new Error('快照文件不存在');
  const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
  createRedactedSnapshot('还原前自动保护快照');
  if (parsed.settings) {
    const cur = loadSettings();
    const merged = { ...createDefaultSettings(), ...parsed.settings };
    if (!merged.gateway.localApiKey) merged.gateway.localApiKey = cur.gateway.localApiKey;
    saveSettings(merged);
  }
  if (Array.isArray(parsed.accounts)) {
    for (const acc of parsed.accounts) {
      if (acc && acc.id) writeAccountRecord(acc);
    }
  }
  return { ok: true };
}

export function sweepStaleTempLogins() {
  ensureDirs();
  const dirs = fs.readdirSync(TMP_LOGIN_DIR, { withFileTypes: true }).filter(d => d.isDirectory());
  const cutoff = Date.now() - 3600 * 1000;
  for (const d of dirs) {
    const full = path.join(TMP_LOGIN_DIR, d.name);
    try {
      if (fs.statSync(full).mtimeMs < cutoff) secureWipeDir(full);
    } catch {}
  }
}
