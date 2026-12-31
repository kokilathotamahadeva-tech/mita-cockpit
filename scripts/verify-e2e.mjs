import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(APP_ROOT, 'data');
const ACCOUNTS_DIR = path.join(DATA_DIR, 'accounts');
const TMP_ROOT = path.join(DATA_DIR, '_e2e_v31');
const CODEX_HOME = path.join(TMP_ROOT, 'codex');
const CLAUDE_HOME = path.join(TMP_ROOT, 'claude');

function makeFakeJwt(payloadObj) {
  const hdr = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const pay = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  return `${hdr}.${pay}.sig`;
}

fs.rmSync(TMP_ROOT, { recursive: true, force: true });
fs.mkdirSync(path.join(CODEX_HOME, 'sessions', '2026', '12', '31'), { recursive: true });
fs.mkdirSync(CLAUDE_HOME, { recursive: true });

// Clean slate for deterministic E2E test
fs.rmSync(ACCOUNTS_DIR, { recursive: true, force: true });
fs.rmSync(path.join(DATA_DIR, 'settings.json'), { force: true });
fs.rmSync(path.join(DATA_DIR, 'switch-history.json'), { force: true });
fs.rmSync(path.join(DATA_DIR, 'gateway-logs.jsonl'), { force: true });

// Seed sandboxed Codex OAuth auth.json with synthetic JWT claims + official local session rate_limits
const syntheticIdToken = makeFakeJwt({
  email: 'real-user@example.com',
  sub: 'user_abc123',
  'https://api.openai.com/auth': {
    chatgpt_user_id: 'uid_real_999',
    chatgpt_plan_type: 'plus',
    chatgpt_subscription_active_until: '2027-01-17T20:42:00Z'
  }
});
fs.writeFileSync(path.join(CODEX_HOME, 'auth.json'), JSON.stringify({
  OPENAI_API_KEY: null,
  tokens: { id_token: syntheticIdToken, access_token: 'tok-sandbox-offline', account_id: 'acct_001' }
}, null, 2));
fs.writeFileSync(path.join(CODEX_HOME, 'config.toml'), 'model = "gpt-5.4"\n');
fs.writeFileSync(
  path.join(CODEX_HOME, 'sessions', '2026', '12', '31', 'rollout-latest.jsonl'),
  JSON.stringify({
    type: 'event_msg',
    payload: {
      type: 'token_count',
      rate_limits: {
        plan_type: 'plus',
        primary: { used_percent: 100, resets_at: Math.floor(Date.now() / 1000) + 7200 },
        secondary: { used_percent: 60, resets_at: Math.floor(Date.now() / 1000) + 500000 }
      }
    }
  }) + '\n'
);

const mockUpstream = http.createServer((req, res) => {
  const auth = req.headers.authorization || '';
  if (auth.includes('sk-rate-limited-A')) {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: { message: 'rate limit' } }));
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    id: 'chatcmpl_v31',
    choices: [{ index: 0, message: { role: 'assistant', content: 'ok from backup B' } }],
    usage: { prompt_tokens: 20, completion_tokens: 30, total_tokens: 50 }
  }));
});
await new Promise(r => mockUpstream.listen(18997, '127.0.0.1', r));

const srv = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'server.mjs')], {
  env: { ...process.env, MITA_COCKPIT_PORT: '18956', MITA_CODEX_HOME: CODEX_HOME, MITA_CLAUDE_HOME: CLAUDE_HOME },
  stdio: 'pipe'
});

async function waitHealth() {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch('http://127.0.0.1:18956/api/health'); if (r.ok) return await r.json(); } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Server timeout');
}

try {
  await waitHealth();

  // 1. CRITICAL: Fresh install MUST have ZERO fake accounts & DPAPI master key protection!
  const initialBoot = await (await fetch('http://127.0.0.1:18956/api/bootstrap')).json();
  const initialAccountCount = initialBoot.accounts.length;
  const masterKeyDisk = fs.readFileSync(path.join(DATA_DIR, '.vault.key'), 'utf8').trim();
  const dpapiMasterKeySealed = Boolean(initialBoot.vaultSecurity?.dpapiEnabled) && masterKeyDisk.startsWith('dpapi:');

  // 2. Import local Codex OAuth from sandbox -> verify real JWT email/plan/sub & real session rate_limits (5h=0%, Weekly=40%)!
  const impCodex = await (await fetch('http://127.0.0.1:18956/api/import/cli', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'codex', name: '' })
  })).json();
  const vaultDiskRaw = fs.readFileSync(path.join(ACCOUNTS_DIR, impCodex.item.id, 'vault.enc'), 'utf8');

  // 2b. Canonical Identity Upsert: rotate access_token for the SAME Codex user and re-custody -> MUST update in-place!
  fs.writeFileSync(path.join(CODEX_HOME, 'auth.json'), JSON.stringify({
    OPENAI_API_KEY: null,
    tokens: { id_token: syntheticIdToken, access_token: 'tok-rotated-v2', account_id: 'acct_001' }
  }, null, 2));
  const reImpCodex = await (await fetch('http://127.0.0.1:18956/api/import/cli', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'codex', name: '' })
  })).json();
  const canonicalUpsertOk = reImpCodex.item.id === impCodex.item.id && reImpCodex.item.wasUpdated === true;

  // 2c. Switch-Out Auto-Capture: import Account B, rotate active Account A token on disk, switch A -> B -> A and verify fresh token preserved!
  const backupIdToken = makeFakeJwt({
    email: 'backup-user@example.com',
    sub: 'user_backup_888',
    'https://api.openai.com/auth': { chatgpt_user_id: 'uid_backup_888', chatgpt_plan_type: 'plus' }
  });
  const impCodexB = await (await fetch('http://127.0.0.1:18956/api/import/json', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      modelGroup: 'codex',
      jsonText: JSON.stringify({ OPENAI_API_KEY: null, tokens: { id_token: backupIdToken, access_token: 'tok-backup-B1', account_id: 'acct_002' } })
    })
  })).json();
  fs.writeFileSync(path.join(CODEX_HOME, 'auth.json'), JSON.stringify({
    OPENAI_API_KEY: null,
    tokens: { id_token: syntheticIdToken, access_token: 'tok-live-refreshed-A3', account_id: 'acct_001' }
  }, null, 2));
  const swToB = await (await fetch(`http://127.0.0.1:18956/api/accounts/${encodeURIComponent(impCodexB.item.id)}/switch`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
  })).json();
  const diskWhileB = fs.readFileSync(path.join(CODEX_HOME, 'auth.json'), 'utf8');
  await fetch(`http://127.0.0.1:18956/api/accounts/${encodeURIComponent(impCodex.item.id)}/switch`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
  });
  const diskBackToA = fs.readFileSync(path.join(CODEX_HOME, 'auth.json'), 'utf8');
  const switchOutCaptureOk =
    diskWhileB.includes('tok-backup-B1') &&
    diskBackToA.includes('tok-live-refreshed-A3') &&
    (swToB.result?.cliSync?.actions || []).some(a => a.includes('切出前已自动回写'));

  // 3. Create 2 explicit API accounts for DeepSeek and verify honest null initial quota + 429 Auto-Failover
  const dsA = await (await fetch('http://127.0.0.1:18956/api/accounts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelGroup: 'deepseek', name: 'DS 主号', baseUrl: 'http://127.0.0.1:18997/v1', apiKey: 'sk-rate-limited-A', priority: 1 })
  })).json();
  const dsB = await (await fetch('http://127.0.0.1:18956/api/accounts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelGroup: 'deepseek', name: 'DS 备用号', baseUrl: 'http://127.0.0.1:18997/v1', apiKey: 'sk-healthy-B', priority: 2 })
  })).json();

  await fetch('http://127.0.0.1:18956/api/gateway/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ port: 18966 }) });
  const gwResp = await fetch('http://127.0.0.1:18966/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] })
  });
  const bootAfter = await (await fetch('http://127.0.0.1:18956/api/bootstrap')).json();
  const dsBAfter = bootAfter.accounts.find(a => a.id === dsB.item.id);

  // 4. Test encrypted export & secure delete
  const exp = await (await fetch('http://127.0.0.1:18956/api/export/vault-bundle', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountIds: [impCodex.item.id], passphrase: 'StrongPassword2026!' })
  })).json();
  const delResp = await fetch(`http://127.0.0.1:18956/api/accounts/${encodeURIComponent(impCodex.item.id)}`, { method: 'DELETE' });

  const checks = {
    initialAccountCount,
    dpapiMasterKeySealed,
    codexImportedEmail: impCodex.item.name,
    codexPlanTag: impCodex.item.planTag,
    codexSubUntil: impCodex.item.subscriptionUntil,
    codexReal5hPct: impCodex.item.primaryRemainingPct,
    codexRealWeeklyPct: impCodex.item.secondaryRemainingPct,
    codexQuotaSource: impCodex.item.quotaSource,
    canonicalUpsertOk,
    switchOutCaptureOk,
    encryptedNoPlaintext: !vaultDiskRaw.includes('tok-sandbox-offline') && vaultDiskRaw.includes('aes-256-gcm'),
    newApiAccountNullInitialQuota: dsA.item.primaryRemainingPct === null && dsA.item.secondaryRemainingPct === null,
    gatewayFailoverOk: gwResp.status === 200 && gwResp.headers.get('x-mita-failover') === '1',
    dsBRealGatewayTokens: dsBAfter?.gatewayTokensUsed,
    bundleEncrypted: exp.bundle?.format === 'mita-cockpit-encrypted-bundle',
    deletedCleanly: delResp.ok && !fs.existsSync(path.join(ACCOUNTS_DIR, impCodex.item.id))
  };
  console.log('V32_E2E_CHECKS:', JSON.stringify(checks, null, 2));

  if (
    checks.initialAccountCount !== 0 ||
    !checks.dpapiMasterKeySealed ||
    checks.codexImportedEmail !== 'real-user@example.com' ||
    checks.codexPlanTag !== 'PLUS' ||
    checks.codexReal5hPct !== 0 ||
    checks.codexRealWeeklyPct !== 40 ||
    !checks.canonicalUpsertOk ||
    !checks.switchOutCaptureOk ||
    !checks.encryptedNoPlaintext ||
    !checks.newApiAccountNullInitialQuota ||
    !checks.gatewayFailoverOk ||
    checks.dsBRealGatewayTokens !== 50 ||
    !checks.bundleEncrypted ||
    !checks.deletedCleanly
  ) {
    throw new Error('v3.2 E2E failed!');
  }

  await fetch('http://127.0.0.1:18956/api/gateway/stop', { method: 'POST' });
  await fetch('http://127.0.0.1:18956/api/shutdown', { method: 'POST' });
  await new Promise(r => setTimeout(r, 300));
  console.log('ALL V3.2 DPAPI + UPSERT + SWITCH-OUT SYNC ASSERTIONS PASSED!');
} finally {
  mockUpstream.close();
  try { srv.kill(); } catch {}
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  fs.rmSync(ACCOUNTS_DIR, { recursive: true, force: true });
  fs.rmSync(path.join(DATA_DIR, 'settings.json'), { force: true });
  fs.rmSync(path.join(DATA_DIR, 'switch-history.json'), { force: true });
  fs.rmSync(path.join(DATA_DIR, 'gateway-logs.jsonl'), { force: true });
  fs.rmSync(path.join(DATA_DIR, 'cli-backups'), { recursive: true, force: true });
  fs.mkdirSync(path.join(DATA_DIR, 'cli-backups'), { recursive: true });
}
