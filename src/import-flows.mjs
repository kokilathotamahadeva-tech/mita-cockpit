import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  TMP_LOGIN_DIR,
  getCodexHome,
  getClaudeHome,
  getLiveCliDiskIdentity,
  getPlatformDef,
  getRawAccount,
  listRawAccounts,
  readAccountSecret,
  createAccountRecord,
  sanitizeAccount,
  loadSettings
} from './account-repo.mjs';
import {
  encryptPortableBundle,
  decryptPortableBundle,
  safeJsonParse,
  secureWipeDir,
  maskSecret
} from './crypto-vault.mjs';
import { parseCodexAuthMetadata, refreshAccountQuota } from './quota-refresh.mjs';
import { scanLocalTools } from './discovery.mjs';
import { detectDefaultBrowser, openUrlInDefaultBrowser } from './browser-launcher.mjs';

const activeSessions = new Map();
const sessionProcesses = new Map();

// Pure Node.js npm .cmd shim resolver — launches Node JS entrypoint directly with ZERO cmd/powershell!
function resolveCliLaunch(exePath, args = []) {
  if (exePath && /\.(cmd|bat)$/i.test(exePath) && fs.existsSync(exePath)) {
    try {
      const content = fs.readFileSync(exePath, 'utf8');
      const m = content.match(/"%dp0%\\([^"]+\.(?:js|mjs|cjs))"/i);
      if (m && m[1]) {
        const jsPath = path.resolve(path.dirname(exePath), m[1]);
        if (fs.existsSync(jsPath)) {
          return { bin: process.execPath, args: [jsPath, ...args] };
        }
      }
      const exeMatch = content.match(/"%dp0%\\([^"]+\.exe)"/i);
      if (exeMatch && exeMatch[1]) {
        const directExe = path.resolve(path.dirname(exePath), exeMatch[1]);
        if (fs.existsSync(directExe)) {
          return { bin: directExe, args };
        }
      }
    } catch {}
  }
  return { bin: exePath, args };
}

export function cancelLoginSession(sessionId) {
  const proc = sessionProcesses.get(sessionId);
  if (proc) {
    try { proc.kill(); } catch {}
    sessionProcesses.delete(sessionId);
  }
  const sess = activeSessions.get(sessionId);
  if (sess && sess.status === 'running') {
    sess.status = 'cancelled';
    sess.message = '已取消本次登录并释放本地授权端口。';
    sess.finishedAt = new Date().toISOString();
    try { secureWipeDir(sess.tempDir); } catch {}
  }
  return sess || null;
}

function extractModelFromToml(tomlText) {
  if (!tomlText) return '';
  const m = tomlText.match(/^\s*model\s*=\s*["']([^"']+)["']/m);
  return m ? m[1] : '';
}

export function getCliStatusSummary() {
  const codexHome = getCodexHome();
  const codexCfg = path.join(codexHome, 'config.toml');
  const claudeHome = getClaudeHome();
  const liveCodex = getLiveCliDiskIdentity('codex');
  const liveClaude = getLiveCliDiskIdentity('claude');
  const allAccounts = listRawAccounts();

  const matchedCodex = allAccounts.find(a => a.accountType === 'cli_codex' && a.isActive) || null;
  const matchedClaude = allAccounts.find(a => a.accountType === 'cli_claude' && a.isActive) || null;

  return {
    codex: {
      dir: codexHome,
      filePath: liveCodex.filePath,
      hasAuth: liveCodex.exists,
      hasConfig: fs.existsSync(codexCfg),
      hint: liveCodex.exists ? (liveCodex.email || liveCodex.authMode || '已检测到 auth.json') : null,
      email: liveCodex.email || '',
      userId: liveCodex.userId || '',
      planTag: liveCodex.planTag || '',
      authMode: liveCodex.authMode || '',
      mtime: liveCodex.mtime,
      matchedAccountId: matchedCodex ? matchedCodex.id : null,
      matchedAccountName: matchedCodex ? matchedCodex.name : ''
    },
    claude: {
      dir: claudeHome,
      filePath: liveClaude.filePath,
      hasSettings: liveClaude.exists,
      hint: liveClaude.exists ? (liveClaude.hint || '已检测到 settings.json') : null,
      mtime: liveClaude.mtime,
      matchedAccountId: matchedClaude ? matchedClaude.id : null,
      matchedAccountName: matchedClaude ? matchedClaude.name : ''
    }
  };
}

// Flow 1: 6-Step Official Isolated Login Flow (Default Browser Private/Incognito Mode by default!)
export function startOfficialLoginSession(platformId, customName = '', options = {}) {
  const pDef = getPlatformDef(platformId);
  const privateBrowser = options.privateBrowser !== false;
  const browserInfo = detectDefaultBrowser();
  const browserDesc = privateBrowser && browserInfo.supportsPrivateMode
    ? `${browserInfo.name} 隐私模式 (${browserInfo.privateArgs.join(' ')})`
    : `${browserInfo.name || '默认浏览器'}`;

  // Clean up any stale running Codex/Claude login subprocess so localhost callback port (1455) is free
  for (const [sid, s] of activeSessions.entries()) {
    if (s.platformId === pDef.id && s.status === 'running') {
      cancelLoginSession(sid);
    }
  }

  const sessionId = 'login_' + crypto.randomBytes(5).toString('hex');
  const tempDir = path.join(TMP_LOGIN_DIR, sessionId);
  fs.mkdirSync(tempDir, { recursive: true });

  const steps = [
    { id: 1, title: '准备临时隔离配置目录（不影响默认实例）', status: 'done' },
    { id: 2, title: `启动官方 ${pDef.name} 隔离授权并用${privateBrowser ? '默认浏览器隐私模式' : '默认浏览器'}打开登录页`, status: 'pending' },
    { id: 3, title: `等待你在${privateBrowser ? '隐私浏览器窗口' : '官方浏览器'}中完成登录授权`, status: 'pending' },
    { id: 4, title: '登录完成并关闭临时客户端进程', status: 'pending' },
    { id: 5, title: '解析真实账号信息并 AES-256-GCM 加密封装', status: 'pending' },
    { id: 6, title: '安全覆写擦除并清理临时隔离目录', status: 'pending' }
  ];

  const session = {
    id: sessionId,
    platformId: pDef.id,
    platformName: pDef.name,
    customName: customName.trim(),
    privateBrowser,
    browserDesc,
    authUrl: '',
    tempDir,
    status: 'running',
    steps,
    message: '正在启动官方隔离登录会话...',
    importedAccount: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null
  };
  activeSessions.set(sessionId, session);

  if (pDef.category === 'ide') {
    const acc = createAccountRecord({
      name: customName.trim() || `${pDef.name} 独立账号`,
      emailOrLabel: '官方独立档案',
      authMode: 'IDE --user-data-dir',
      modelGroup: pDef.id,
      accountType: 'ide_profile',
      ideToolId: pDef.ideToolId || pDef.id,
      setActive: false,
      notes: '通过官方 --user-data-dir 创建的独立隔离档案'
    });
    const scan = scanLocalTools(loadSettings().toolOverrides);
    const tool = scan.items.find(t => t.id === (pDef.ideToolId || pDef.id));
    const profileDir = path.join(path.dirname(path.dirname(tempDir)), 'accounts', acc.id, 'profile');
    fs.mkdirSync(profileDir, { recursive: true });
    for (let i = 1; i < 6; i++) steps[i].status = 'done';
    secureWipeDir(tempDir);
    if (tool && tool.executablePath && fs.existsSync(tool.executablePath)) {
      const args = tool.supportsUserDataDir ? ['--user-data-dir', profileDir] : [];
      const child = spawn(tool.executablePath, args, { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      session.message = `已创建独立账号目录并拉起官方 ${pDef.name} 窗口（PID ${child.pid}）。`;
    } else {
      session.message = `已创建独立封装账号目录，未检测到 ${pDef.name} 本地安装路径，可在“本机雷达”指定后启动。`;
    }
    session.status = 'done';
    session.importedAccount = sanitizeAccount(acc);
    session.finishedAt = new Date().toISOString();
    return session;
  }

  if (pDef.id === 'codex') {
    const scan = scanLocalTools(loadSettings().toolOverrides);
    const codexTool = scan.items.find(t => t.id === 'codex');
    const codexExe = codexTool?.executablePath || 'codex';
    steps[1].status = 'active';

    // Hint CLI not to auto-open a normal non-private browser when privateBrowser is requested,
    // while capturing the official OAuth URL from stdout/stderr and launching it in Default Browser Private Mode!
    const env = {
      ...process.env,
      CODEX_HOME: tempDir,
      ...(privateBrowser ? {
        SSH_CONNECTION: '127.0.0.1 1 127.0.0.1 22',
        SSH_CLIENT: '127.0.0.1 1 22',
        SSH_TTY: '/dev/pts/0',
        NO_BROWSER: '1',
        BROWSER: 'none'
      } : {})
    };

    try {
      const target = resolveCliLaunch(codexExe, ['login']);
      const child = spawn(target.bin, target.args, {
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });

      sessionProcesses.set(sessionId, child);
      let outputBuf = '';
      let browserOpened = false;

      const inspectChunk = (chunk) => {
        outputBuf += chunk.toString('utf8');
        if (!browserOpened) {
          const m = outputBuf.match(/https:\/\/auth\.openai\.com\/[^\s"'<>]+/);
          if (m && m[0]) {
            browserOpened = true;
            session.authUrl = m[0];
            try {
              const launched = openUrlInDefaultBrowser(session.authUrl, { privateMode: privateBrowser });
              steps[1].status = 'done';
              steps[2].status = 'active';
              session.message = launched.privateMode
                ? `已使用 ${launched.browserName} 隐私模式（${launched.privateFlag}）打开官方登录页，请在隐私窗口完成登录授权...`
                : `已使用 ${launched.browserName} 打开官方登录页，请完成登录授权...`;
            } catch (err) {
              steps[1].status = 'done';
              steps[2].status = 'active';
              session.message = `已获取官方授权链接，请点击下方按钮打开或复制：${err.message}`;
            }
          }
        }
      };

      child.stdout?.on('data', inspectChunk);
      child.stderr?.on('data', inspectChunk);
      session.message = `正在启动官方 codex login 隔离授权服务（${browserDesc}）...`;

      child.on('exit', async () => {
        sessionProcesses.delete(sessionId);
        if (session.status === 'cancelled') return;
        try {
          steps[1].status = 'done';
          steps[2].status = 'done';
          steps[3].status = 'done';
          steps[4].status = 'active';
          const authPath = path.join(tempDir, 'auth.json');
          const cfgPath = path.join(tempDir, 'config.toml');
          if (!fs.existsSync(authPath)) {
            throw new Error('未检测到完成的 auth.json 凭据（可能未在浏览器完成授权或端口 1455 被占用），临时目录已保留供排查。');
          }
          const authRaw = fs.readFileSync(authPath, 'utf8');
          const parsedAuth = safeJsonParse(authRaw);
          const cfgRaw = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath, 'utf8') : '';
          const meta = parseCodexAuthMetadata(authRaw);
          const model = extractModelFromToml(cfgRaw) || 'gpt-5.4';

          const acc = createAccountRecord({
            name: session.customName || meta.email || 'Codex 账号',
            emailOrLabel: meta.email || '个人账户',
            userId: meta.userId,
            authMode: meta.authMode,
            planTag: meta.planTag || 'PLUS',
            subscriptionUntil: meta.subscriptionUntil,
            modelGroup: 'codex',
            accountType: 'cli_codex',
            modelName: model,
            setActive: false,
            upsertOnSameIdentity: true,
            notes: '通过官方隔离登录流程安全导入'
          }, {
            apiKey: typeof parsedAuth?.OPENAI_API_KEY === 'string' ? parsedAuth.OPENAI_API_KEY : '',
            codexAuthRaw: authRaw,
            codexConfigToml: cfgRaw
          });

          // Immediately attempt real quota refresh (via proxy-aware live API)
          try { await refreshAccountQuota(acc.id, { timeoutMs: 8000 }); } catch {}

          steps[4].status = 'done';
          steps[5].status = 'active';
          secureWipeDir(tempDir);
          steps[5].status = 'done';

          session.status = 'done';
          session.importedAccount = { ...sanitizeAccount(getRawAccount(acc.id) || acc), wasUpdated: Boolean(acc._wasUpdated) };
          session.message = acc._wasUpdated
            ? `已刷新同步现有账号「${acc.name}」的最新官方登录态，并安全擦除临时目录。`
            : `导入成功！已加密封装「${acc.name}」并安全擦除临时目录。`;
          session.finishedAt = new Date().toISOString();
        } catch (err) {
          steps[4].status = 'error';
          session.status = 'error';
          session.error = String(err?.message || err);
          session.message = session.error;
          session.finishedAt = new Date().toISOString();
        }
      });
    } catch (err) {
      steps[1].status = 'error';
      session.status = 'error';
      session.error = `无法拉起官方 codex login：${err.message}`;
      session.message = session.error;
      session.finishedAt = new Date().toISOString();
    }
    return session;
  }

  if (pDef.id === 'claude') {
    const scan = scanLocalTools(loadSettings().toolOverrides);
    const claudeTool = scan.items.find(t => t.id === 'claude');
    const claudeExe = claudeTool?.executablePath;
    if (!claudeExe || !fs.existsSync(claudeExe)) {
      secureWipeDir(tempDir);
      steps[1].status = 'error';
      session.status = 'error';
      session.error = '本机未检测到 Claude CLI 可执行文件，请在上方切换到“调用 API Key”或“本机纳管”添加账号。';
      session.message = session.error;
      session.finishedAt = new Date().toISOString();
      return session;
    }
    steps[1].status = 'active';
    const env = { ...process.env, CLAUDE_CONFIG_DIR: tempDir };
    try {
      const target = resolveCliLaunch(claudeExe, []);
      const child = spawn(target.bin, target.args, { env, stdio: 'ignore', windowsHide: false });
      sessionProcesses.set(sessionId, child);
      steps[1].status = 'done';
      steps[2].status = 'active';
      session.message = '已启动官方 Claude 隔离会话，完成配置后关闭窗口即可纳管...';
      child.on('exit', () => {
        sessionProcesses.delete(sessionId);
        if (session.status === 'cancelled') return;
        try {
          steps[2].status = 'done';
          steps[3].status = 'done';
          steps[4].status = 'active';
          const settingsPath = path.join(tempDir, 'settings.json');
          if (!fs.existsSync(settingsPath)) throw new Error('临时目录中未生成 settings.json，请改用“调用 API Key”方式添加。');
          const parsed = safeJsonParse(fs.readFileSync(settingsPath, 'utf8'));
          const envBlock = parsed?.env && typeof parsed.env === 'object' ? parsed.env : {};
          const acc = createAccountRecord({
            name: session.customName || `Claude · ${envBlock.ANTHROPIC_MODEL || '账号'}`,
            emailOrLabel: '官方隔离登录',
            authMode: 'Claude CLI',
            modelGroup: 'claude',
            accountType: 'cli_claude',
            modelName: envBlock.ANTHROPIC_MODEL || 'claude-sonnet-4-6',
            baseUrl: envBlock.ANTHROPIC_BASE_URL || 'https://api.anthropic.com/v1',
            planTag: 'PRO',
            setActive: false
          }, { apiKey: envBlock.ANTHROPIC_API_KEY || envBlock.ANTHROPIC_AUTH_TOKEN || '', claudeEnv: envBlock });
          steps[4].status = 'done';
          steps[5].status = 'active';
          secureWipeDir(tempDir);
          steps[5].status = 'done';
          session.status = 'done';
          session.importedAccount = sanitizeAccount(acc);
          session.message = `导入成功！已加密封装「${acc.name}」并安全擦除临时目录。`;
          session.finishedAt = new Date().toISOString();
        } catch (err) {
          steps[4].status = 'error';
          session.status = 'error';
          session.error = String(err?.message || err);
          session.message = session.error;
          session.finishedAt = new Date().toISOString();
        }
      });
    } catch (err) {
      steps[1].status = 'error';
      session.status = 'error';
      session.error = err.message;
      session.finishedAt = new Date().toISOString();
    }
    return session;
  }

  secureWipeDir(tempDir);
  session.status = 'error';
  session.error = `平台 ${pDef.name} 请使用“调用 API Key”或“Token / JSON”添加账号。`;
  session.message = session.error;
  session.finishedAt = new Date().toISOString();
  return session;
}

export function getLoginSession(sessionId) {
  return activeSessions.get(sessionId) || null;
}

// Flow 2: Safe Local CLI Capture (explicit user trigger only!)
export async function importCurrentCliAccount(kind, customName = '') {
  if (kind === 'codex') {
    const codexHome = getCodexHome();
    const authPath = path.join(codexHome, 'auth.json');
    const cfgPath = path.join(codexHome, 'config.toml');
    if (!fs.existsSync(authPath) && !fs.existsSync(cfgPath)) {
      throw new Error(`未在 ${codexHome} 检测到 auth.json 或 config.toml。`);
    }
    const authRaw = fs.existsSync(authPath) ? fs.readFileSync(authPath, 'utf8') : '';
    const cfgRaw = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath, 'utf8') : '';
    const meta = parseCodexAuthMetadata(authRaw);
    const model = extractModelFromToml(cfgRaw) || 'gpt-5.4';
    let parsedApiKey = '';
    try {
      const j = safeJsonParse(authRaw);
      if (typeof j?.OPENAI_API_KEY === 'string') parsedApiKey = j.OPENAI_API_KEY;
    } catch {}

    const acc = createAccountRecord({
      name: (customName || meta.email || 'Codex 本机账号').trim(),
      emailOrLabel: meta.email || '个人账户',
      userId: meta.userId,
      authMode: meta.authMode,
      planTag: meta.planTag || 'PLUS',
      subscriptionUntil: meta.subscriptionUntil,
      modelGroup: 'codex',
      accountType: 'cli_codex',
      modelName: model,
      setActive: false,
      upsertOnSameIdentity: true,
      notes: `从本机 ${codexHome} 安全纳管`
    }, { apiKey: parsedApiKey, codexAuthRaw: authRaw, codexConfigToml: cfgRaw });

    // Trigger real live API quota fetch (via proxy-aware client)
    if (meta.hasOAuthToken) {
      try { await refreshAccountQuota(acc.id, { timeoutMs: 8000 }); } catch {}
    }
    return { ...sanitizeAccount(getRawAccount(acc.id) || acc), wasUpdated: Boolean(acc._wasUpdated) };
  }

  if (kind === 'claude') {
    const claudeHome = getClaudeHome();
    const settingsPath = path.join(claudeHome, 'settings.json');
    if (!fs.existsSync(settingsPath)) throw new Error(`未在 ${claudeHome} 检测到 settings.json。`);
    const parsed = safeJsonParse(fs.readFileSync(settingsPath, 'utf8'));
    const envBlock = parsed?.env && typeof parsed.env === 'object' ? parsed.env : {};
    const apiKey = envBlock.ANTHROPIC_API_KEY || envBlock.ANTHROPIC_AUTH_TOKEN || '';
    const baseUrl = envBlock.ANTHROPIC_BASE_URL || 'https://api.anthropic.com/v1';
    const model = envBlock.ANTHROPIC_MODEL || 'claude-sonnet-4-6';

    const acc = createAccountRecord({
      name: (customName || `Claude · ${model}`).trim(),
      emailOrLabel: baseUrl.replace(/^https?:\/\//, '').slice(0, 32),
      authMode: 'Claude CLI',
      modelGroup: 'claude',
      accountType: 'cli_claude',
      modelName: model,
      baseUrl,
      planTag: 'PRO',
      setActive: false,
      upsertOnSameIdentity: true,
      notes: `从本机 ${settingsPath} 安全纳管`
    }, { apiKey, claudeEnv: envBlock });
    return { ...sanitizeAccount(acc), wasUpdated: Boolean(acc._wasUpdated) };
  }
  throw new Error(`不支持的本机纳管类型: ${kind}`);
}

// Flow 3: Strict Schema-Validated Token / JSON Import
export async function importFromJsonPayload({ modelGroup, name, jsonText, planTag, allowDuplicate }) {
  if (!jsonText || !jsonText.trim()) throw new Error('请粘贴有效的 JSON 内容');
  if (jsonText.length > 512 * 1024) throw new Error('导入 JSON 体积超过 512KB 安全上限');
  let parsed;
  try { parsed = safeJsonParse(jsonText); } catch { throw new Error('JSON 格式解析失败，请检查语法'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('导入内容必须为 JSON 对象');

  const groupId = modelGroup || 'codex';
  const pDef = getPlatformDef(groupId);

  if (groupId === 'codex') {
    const hasAuth = Boolean(parsed.OPENAI_API_KEY || parsed.tokens?.access_token || parsed.tokens?.refresh_token || parsed.access_token);
    if (!hasAuth) throw new Error('安全校验未通过：Codex JSON 中必须包含 OPENAI_API_KEY 或标准 tokens 字段');
    const rawStr = JSON.stringify(parsed, null, 2);
    const meta = parseCodexAuthMetadata(rawStr);
    const acc = createAccountRecord({
      name: (name || meta.email || 'Codex 账号').trim(),
      emailOrLabel: meta.email || '个人账户',
      userId: meta.userId,
      authMode: meta.authMode,
      planTag: planTag || meta.planTag || 'PLUS',
      subscriptionUntil: meta.subscriptionUntil,
      modelGroup: 'codex',
      accountType: 'cli_codex',
      modelName: pDef.defaultModel,
      allowDuplicate: Boolean(allowDuplicate),
      notes: '通过 Token/JSON 校验导入'
    }, { apiKey: typeof parsed.OPENAI_API_KEY === 'string' ? parsed.OPENAI_API_KEY : '', codexAuthRaw: rawStr });
    if (meta.hasOAuthToken) {
      try { await refreshAccountQuota(acc.id); } catch {}
    }
    return sanitizeAccount(getRawAccount(acc.id) || acc);
  }

  const apiKey = parsed.apiKey || parsed.api_key || parsed.ANTHROPIC_API_KEY || parsed.GEMINI_API_KEY || parsed.OPENAI_API_KEY || parsed?.env?.ANTHROPIC_API_KEY || '';
  if (!apiKey || typeof apiKey !== 'string') throw new Error('安全校验未通过：JSON 中未发现有效的 apiKey / token 字段');
  const acc = createAccountRecord({
    name: (name || parsed.name || `${pDef.name} (${maskSecret(apiKey)})`).trim(),
    emailOrLabel: parsed.email || parsed.label || 'JSON 导入',
    authMode: 'API Key',
    modelGroup: groupId,
    accountType: pDef.cliKind === 'claude' ? 'cli_claude' : 'api_gateway',
    modelName: parsed.model || parsed.modelName || parsed?.env?.ANTHROPIC_MODEL || pDef.defaultModel,
    baseUrl: parsed.baseUrl || parsed.base_url || parsed?.env?.ANTHROPIC_BASE_URL || pDef.defaultBaseUrl,
    planTag: planTag || parsed.planTag || pDef.defaultPlan,
    allowDuplicate: Boolean(allowDuplicate),
    notes: '通过 Token/JSON 校验导入'
  }, { apiKey, claudeEnv: parsed.env && typeof parsed.env === 'object' ? parsed.env : undefined });
  return sanitizeAccount(acc);
}

// Flow 4: Encrypted Portable Account Package Export & Import (.mita-vault)
export function exportEncryptedAccountPackage(accountIds, passphrase) {
  const ids = Array.isArray(accountIds) && accountIds.length > 0
    ? accountIds
    : listRawAccounts().map(a => a.id);
  const items = [];
  for (const id of ids) {
    const acc = getRawAccount(id);
    if (!acc) continue;
    items.push({ account: acc, secret: readAccountSecret(id) });
  }
  if (items.length === 0) throw new Error('当前没有可导出的已导入账号');
  return encryptPortableBundle({ count: items.length, items }, passphrase);
}

export function importEncryptedAccountPackage(bundleJsonText, passphrase, allowDuplicate = false) {
  let bundleObj;
  try { bundleObj = typeof bundleJsonText === 'string' ? safeJsonParse(bundleJsonText) : bundleJsonText; }
  catch { throw new Error('加密包 JSON 格式无效'); }
  const decrypted = decryptPortableBundle(bundleObj, passphrase);
  if (!Array.isArray(decrypted?.items)) throw new Error('加密包内未包含有效账号列表');

  const imported = [];
  const skipped = [];
  for (const entry of decrypted.items) {
    if (!entry?.account) continue;
    try {
      const created = createAccountRecord({ ...entry.account, setActive: false, allowDuplicate }, entry.secret || {});
      imported.push(sanitizeAccount(created));
    } catch (err) {
      skipped.push({ name: entry.account.name || '未知', reason: err.message });
    }
  }
  return { importedCount: imported.length, skippedCount: skipped.length, imported, skipped };
}
