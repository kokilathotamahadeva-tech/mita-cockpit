import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeAnnouncement } from '../src/update-service.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'data' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (!exts || exts.some((e) => entry.name.toLowerCase().endsWith(e))) out.push(full);
  }
  return out;
}

const errors = [];

// Scan runtime, frontend, launcher, installer for aggressive / AV-triggering LOLBins & dropper patterns
const scanDirs = ['src', 'public', 'launcher', 'installer'];
const forbiddenPatterns = [
  { name: 'powershell.exe invocation', re: /powershell\.exe/i },
  { name: 'cmd.exe invocation', re: /\bcmd\.exe\b/i },
  { name: 'rundll32.exe LOLBin', re: /rundll32\.exe/i },
  { name: 'icacls ACL mutation', re: /\bicacls\b/i },
  { name: 'reg.exe registry probe', re: /\breg\.exe\b/i },
  { name: 'taskkill invocation', re: /\btaskkill\b/i },
  { name: 'tasklist reconnaissance', re: /\btasklist\b/i },
  { name: 'where.exe invocation', re: /\bwhere\.exe\b/i },
  { name: 'WScript.Shell COM', re: /WScript\.Shell/i },
  { name: 'VBScript file reference', re: /\.vbs\b/i },
  { name: 'PE-in-PE GetManifestResourceStream', re: /GetManifestResourceStream/i },
  { name: 'Cross-process Process.Kill', re: /GetProcessesByName|\b\.Kill\(\)/i, dirs: ['launcher', 'installer'] },
  { name: 'Runtime self-overwrite /api/update/apply', re: /\/api\/update\/apply/i },
  { name: 'Permanent hide announcement key', re: /btn-welcome-never|mita_welcome_dismissed/i }
];

for (const dirName of scanDirs) {
  const files = walkFiles(path.join(ROOT, dirName), ['.mjs', '.js', '.html', '.css', '.cs', '.iss', '.json', '.manifest']);
  for (const fp of files) {
    const rel = path.relative(ROOT, fp).replace(/\\/g, '/');
    const text = fs.readFileSync(fp, 'utf8');
    for (const rule of forbiddenPatterns) {
      if (rule.dirs && !rule.dirs.includes(dirName)) continue;
      if (rule.re.test(text)) {
        errors.push(`[${rule.name}] matched in ${rel}`);
      }
    }
  }
}

// Required standard Windows asInvoker manifest
const manifestPath = path.join(ROOT, 'launcher', 'app.manifest');
if (!fs.existsSync(manifestPath) || !fs.readFileSync(manifestPath, 'utf8').includes('asInvoker')) {
  errors.push('launcher/app.manifest missing or lacks asInvoker declaration');
}

// Required cockpit-announcement.json conforming to 米塔公告管理台 schema
const annPath = path.join(ROOT, 'cockpit-announcement.json');
if (!fs.existsSync(annPath)) {
  errors.push('cockpit-announcement.json missing at repository root');
} else {
  const clean = sanitizeAnnouncement(JSON.parse(fs.readFileSync(annPath, 'utf8')));
  if (!clean.title || !clean.adCard?.url?.startsWith('https://') || !clean.billboard?.url?.startsWith('https://')) {
    errors.push('cockpit-announcement.json failed schema validation');
  }
}

if (errors.length) {
  console.error('[av-hygiene] FAILED:\n - ' + errors.join('\n - '));
  process.exit(1);
}

console.log('[av-hygiene] ALL ZERO-AGGRESSION CHECKS PASSED!');
console.log('[av-hygiene] Verified: 0 powershell.exe | 0 cmd.exe | 0 rundll32.exe | 0 icacls | 0 reg.exe | 0 taskkill/tasklist/where | 0 Process.Kill in launcher | 0 self-overwrite dropper | asInvoker manifest present | announcement schema valid');
