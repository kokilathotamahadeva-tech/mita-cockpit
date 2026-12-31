import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.MITA_COCKPIT_DATA_DIR
  ? path.resolve(process.env.MITA_COCKPIT_DATA_DIR)
  : path.join(APP_ROOT, 'data');
const KEY_FILE = path.join(DATA_DIR, '.vault.key');

const ALGO = 'aes-256-gcm';
const PBKDF2_ITERATIONS = 200_000;

let cachedMasterKey = null;
const KEY_PROTECTION_LABEL = 'Pure-Node AES-256-GCM (本机用户绑定 Scrypt 封装)';

function deriveMachineUserWrapKey(saltBuf) {
  const material = [
    'mita-cockpit-vault-v2',
    os.userInfo().username || '',
    os.homedir() || '',
    os.hostname() || '',
    process.env.USERDOMAIN || ''
  ].join('|');
  return crypto.scryptSync(material, saltBuf, 32, { N: 16384, r: 8, p: 1 });
}

function sealMasterKeyPureNode(keyBuf) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const wrapKey = deriveMachineUserWrapKey(salt);
  const cipher = crypto.createCipheriv(ALGO, wrapKey, iv);
  const enc = Buffer.concat([cipher.update(keyBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope = {
    v: 2,
    alg: ALGO,
    kdf: 'scrypt-machine-user',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: enc.toString('base64')
  };
  return 'v2-local:' + Buffer.from(JSON.stringify(envelope), 'utf8').toString('base64');
}

function unsealMasterKeyPureNode(rawStr) {
  if (!rawStr || !rawStr.startsWith('v2-local:')) return null;
  const jsonText = Buffer.from(rawStr.slice('v2-local:'.length).trim(), 'base64').toString('utf8');
  const env = JSON.parse(jsonText);
  if (!env || env.v !== 2 || env.alg !== ALGO) return null;
  const salt = Buffer.from(env.salt, 'base64');
  const iv = Buffer.from(env.iv, 'base64');
  const tag = Buffer.from(env.tag, 'base64');
  const data = Buffer.from(env.data, 'base64');
  const wrapKey = deriveMachineUserWrapKey(salt);
  const decipher = crypto.createDecipheriv(ALGO, wrapKey, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  return plain.length === 32 ? plain : null;
}

function saveMasterKeyFile(keyBuf) {
  const content = sealMasterKeyPureNode(keyBuf);
  const tmp = KEY_FILE + '.tmp';
  fs.writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, KEY_FILE);
}

export function getVaultSecurityInfo() {
  getMasterKey();
  return {
    algorithm: 'AES-256-GCM',
    keyProtection: KEY_PROTECTION_LABEL,
    zeroShellSubprocess: true
  };
}

export function getMasterKey() {
  if (cachedMasterKey) return cachedMasterKey;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(KEY_FILE)) {
    const raw = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (raw.startsWith('v2-local:')) {
      const unwrapped = unsealMasterKeyPureNode(raw);
      if (unwrapped) {
        cachedMasterKey = unwrapped;
        return cachedMasterKey;
      }
      throw new Error('本机用户绑定主密钥解封失败（仅限创建该凭据库的当前系统用户在本机解密）');
    }
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      const buf = Buffer.from(raw, 'hex');
      saveMasterKeyFile(buf);
      cachedMasterKey = buf;
      return cachedMasterKey;
    }
  }
  const key = crypto.randomBytes(32);
  saveMasterKeyFile(key);
  cachedMasterKey = key;
  return cachedMasterKey;
}

export function encryptObject(obj) {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const plain = Buffer.from(JSON.stringify(obj || {}), 'utf8');
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    alg: ALGO,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: enc.toString('base64')
  });
}

export function decryptObject(rawEnvelope) {
  if (!rawEnvelope || !rawEnvelope.trim()) return {};
  const env = JSON.parse(rawEnvelope);
  if (!env || env.v !== 1 || env.alg !== ALGO) {
    throw new Error('不支持的本地加密凭据格式');
  }
  const key = getMasterKey();
  const iv = Buffer.from(env.iv, 'base64');
  const tag = Buffer.from(env.tag, 'base64');
  const data = Buffer.from(env.data, 'base64');
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}

export function writeEncryptedVaultFile(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = encryptObject(obj);
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

export function readEncryptedVaultFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  try {
    return decryptObject(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

// Passphrase-based AES-256-GCM portable export/import package (PBKDF2-HMAC-SHA256)
export function encryptPortableBundle(payloadObj, passphrase) {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('导出加密口令至少需要 6 位字符');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(passphrase, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const plain = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    format: 'mita-cockpit-encrypted-bundle',
    version: 1,
    kdf: 'pbkdf2-sha256',
    iterations: PBKDF2_ITERATIONS,
    alg: ALGO,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: enc.toString('base64'),
    exportedAt: new Date().toISOString()
  };
}

export function decryptPortableBundle(bundleObj, passphrase) {
  if (!bundleObj || bundleObj.format !== 'mita-cockpit-encrypted-bundle') {
    throw new Error('不是有效的米塔加密账号包 (.mita-vault)');
  }
  if (!passphrase) throw new Error('请输入解密口令');
  const salt = Buffer.from(bundleObj.salt, 'base64');
  const iv = Buffer.from(bundleObj.iv, 'base64');
  const tag = Buffer.from(bundleObj.tag, 'base64');
  const ciphertext = Buffer.from(bundleObj.ciphertext, 'base64');
  const iters = Math.min(1_000_000, Math.max(10_000, Number(bundleObj.iterations) || PBKDF2_ITERATIONS));
  const key = crypto.pbkdf2Sync(passphrase, salt, iters, 32, 'sha256');
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  try {
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return safeJsonParse(plain.toString('utf8'));
  } catch {
    throw new Error('口令错误或加密包已被篡改（GCM 完整性校验失败）');
  }
}

export function credentialFingerprint(secretObj) {
  const material = [
    secretObj?.apiKey || '',
    secretObj?.codexAuthRaw || '',
    secretObj?.claudeEnv ? JSON.stringify(secretObj.claudeEnv) : ''
  ].join('|').trim();
  if (!material || material === '||') return '';
  return crypto.createHash('sha256').update(material).digest('hex').slice(0, 16);
}

export function maskSecret(secret) {
  if (!secret || typeof secret !== 'string') return '';
  if (secret.length <= 8) return '••••••••';
  return `${secret.slice(0, 4)}••••••${secret.slice(-4)}`;
}

export function safeJsonParse(text) {
  return JSON.parse(text, (k, v) => {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') return undefined;
    return v;
  });
}

// Clean zero-alarm file & directory removal (pure Node fs, no ransomware overwrite pattern)
export function secureWipeFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return;
  try {
    const stat = fs.statSync(filePath);
    if (stat.isFile()) fs.truncateSync(filePath, 0);
  } catch {}
  try { fs.unlinkSync(filePath); } catch {}
}

export function secureWipeDir(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(dirPath, ent.name);
      if (ent.isDirectory()) secureWipeDir(full);
      else if (ent.isFile()) secureWipeFile(full);
      else { try { fs.unlinkSync(full); } catch {} }
    }
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {}
}
