import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOME = os.homedir();
const LOCAL = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const ROAMING = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const PF = process.env.ProgramFiles || 'C:\\Program Files';
const PF86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

export const TOOL_CATALOG = [
  {
    id: 'antigravity',
    name: 'Antigravity',
    category: 'AI IDE / Agent',
    color: '#2563eb',
    supportsUserDataDir: false,
    launchMode: 'gui',
    exeCandidates: [
      path.join(LOCAL, 'Programs', 'Antigravity', 'Antigravity.exe'),
      path.join(LOCAL, 'Antigravity', 'Antigravity.exe')
    ],
    cliNames: ['agy'],
    configDirs: [path.join(HOME, '.gemini', 'config'), path.join(HOME, '.gemini', 'antigravity')],
    processNames: ['antigravity.exe'],
    description: 'Google Antigravity Agentic IDE 与 CLI 生态'
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    category: 'AI CLI',
    color: '#10b981',
    supportsUserDataDir: false,
    launchMode: 'cli',
    exeCandidates: [
      path.join(ROAMING, 'npm', 'codex.cmd'),
      path.join(HOME, '.cargo', 'bin', 'codex.exe')
    ],
    cliNames: ['codex'],
    configDirs: [path.join(HOME, '.codex')],
    processNames: ['codex.exe'],
    description: 'OpenAI Codex CLI（支持自定义 OPENAI_BASE_URL 本地网关接入）'
  },
  {
    id: 'claude',
    name: 'Claude Desktop / Code',
    category: 'AI App & CLI',
    color: '#d97706',
    supportsUserDataDir: false,
    launchMode: 'cli',
    exeCandidates: [
      path.join(LOCAL, 'AnthropicClaude', 'claude.exe'),
      path.join(ROAMING, 'npm', 'claude.cmd')
    ],
    cliNames: ['claude'],
    configDirs: [path.join(HOME, '.claude'), path.join(LOCAL, 'Claude-Data'), path.join(ROAMING, 'Claude')],
    processNames: ['claude.exe'],
    description: 'Anthropic Claude Desktop 与 Claude Code CLI'
  },
  {
    id: 'cursor',
    name: 'Cursor',
    category: 'AI IDE',
    color: '#6366f1',
    supportsUserDataDir: true,
    launchMode: 'gui',
    exeCandidates: [
      path.join(LOCAL, 'Programs', 'cursor', 'Cursor.exe'),
      path.join(PF, 'cursor', 'Cursor.exe')
    ],
    cliNames: ['cursor'],
    configDirs: [path.join(HOME, '.cursor'), path.join(ROAMING, 'Cursor')],
    processNames: ['cursor.exe'],
    description: 'AI 原生代码编辑器（支持官方 --user-data-dir 隔离多实例）'
  },
  {
    id: 'vscode',
    name: 'VS Code / Copilot',
    category: 'AI IDE',
    color: '#0284c7',
    supportsUserDataDir: true,
    launchMode: 'gui',
    exeCandidates: [
      path.join(LOCAL, 'Programs', 'Microsoft VS Code', 'Code.exe'),
      path.join(PF, 'Microsoft VS Code', 'Code.exe')
    ],
    cliNames: ['code'],
    configDirs: [path.join(HOME, '.vscode'), path.join(ROAMING, 'Code')],
    processNames: ['code.exe'],
    description: 'Visual Studio Code 与 GitHub Copilot（支持 --user-data-dir）'
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    category: 'AI IDE',
    color: '#0ea5e9',
    supportsUserDataDir: true,
    launchMode: 'gui',
    exeCandidates: [
      path.join(LOCAL, 'Programs', 'Windsurf', 'Windsurf.exe'),
      path.join(PF, 'Windsurf', 'Windsurf.exe')
    ],
    cliNames: ['windsurf'],
    configDirs: [path.join(HOME, '.codeium'), path.join(ROAMING, 'Windsurf')],
    processNames: ['windsurf.exe'],
    description: 'Codeium Windsurf IDE（支持 --user-data-dir 隔离）'
  },
  {
    id: 'codebuddy',
    name: 'CodeBuddy',
    category: 'AI IDE / CLI',
    color: '#7c3aed',
    supportsUserDataDir: true,
    launchMode: 'gui',
    exeCandidates: [
      path.join(LOCAL, 'Programs', 'CodeBuddy', 'CodeBuddy.exe'),
      path.join(LOCAL, 'Programs', 'CodeBuddy CN', 'CodeBuddy CN.exe')
    ],
    cliNames: ['codebuddy'],
    configDirs: [path.join(HOME, '.codebuddy'), path.join(ROAMING, 'CodeBuddy')],
    processNames: ['codebuddy.exe'],
    description: 'CodeBuddy AI 编程助手（国际版 / 国内版）'
  },
  {
    id: 'workbuddy',
    name: 'WorkBuddy',
    category: 'AI Assistant',
    color: '#ec4899',
    supportsUserDataDir: true,
    launchMode: 'gui',
    exeCandidates: [
      path.join(LOCAL, 'Programs', 'WorkBuddy', 'WorkBuddy.exe')
    ],
    cliNames: ['workbuddy'],
    configDirs: [path.join(HOME, '.workbuddy'), path.join(ROAMING, 'WorkBuddy')],
    processNames: ['workbuddy.exe'],
    description: 'WorkBuddy 智能办公与协作助手'
  },
  {
    id: 'gemini_cli',
    name: 'Gemini CLI',
    category: 'AI CLI',
    color: '#1d4ed8',
    supportsUserDataDir: false,
    launchMode: 'cli',
    exeCandidates: [path.join(ROAMING, 'npm', 'gemini.cmd')],
    cliNames: ['gemini'],
    configDirs: [path.join(HOME, '.gemini')],
    processNames: [],
    description: 'Google Gemini CLI 终端智能体'
  },
  {
    id: 'trae',
    name: 'Trae',
    category: 'AI IDE',
    color: '#14b8a6',
    supportsUserDataDir: true,
    launchMode: 'gui',
    exeCandidates: [
      path.join(LOCAL, 'Programs', 'Trae', 'Trae.exe'),
      path.join(LOCAL, 'Programs', 'Trae CN', 'Trae CN.exe')
    ],
    cliNames: ['trae'],
    configDirs: [path.join(ROAMING, 'Trae'), path.join(ROAMING, 'Trae CN')],
    processNames: ['trae.exe', 'trae cn.exe'],
    description: 'Trae AI IDE（支持官方 --user-data-dir 多工作区）'
  },
  {
    id: 'kiro',
    name: 'Kiro',
    category: 'AI IDE',
    color: '#8b5cf6',
    supportsUserDataDir: true,
    launchMode: 'gui',
    exeCandidates: [path.join(LOCAL, 'Programs', 'Kiro', 'Kiro.exe')],
    cliNames: ['kiro'],
    configDirs: [path.join(HOME, '.kiro'), path.join(ROAMING, 'Kiro')],
    processNames: ['kiro.exe'],
    description: 'Kiro Spec-Driven AI IDE'
  },
  {
    id: 'qoder',
    name: 'Qoder',
    category: 'AI IDE',
    color: '#f97316',
    supportsUserDataDir: true,
    launchMode: 'gui',
    exeCandidates: [path.join(LOCAL, 'Programs', 'Qoder', 'Qoder.exe')],
    cliNames: ['qoder'],
    configDirs: [path.join(HOME, '.qoder'), path.join(ROAMING, 'Qoder')],
    processNames: ['qoder.exe'],
    description: 'Qoder AI 编程环境'
  },
  {
    id: 'zed',
    name: 'Zed',
    category: 'AI IDE',
    color: '#334155',
    supportsUserDataDir: false,
    launchMode: 'gui',
    exeCandidates: [path.join(LOCAL, 'Programs', 'Zed', 'Zed.exe')],
    cliNames: ['zed'],
    configDirs: [path.join(ROAMING, 'Zed'), path.join(LOCAL, 'Zed')],
    processNames: ['zed.exe'],
    description: 'Rust 高性能协作编辑器 Zed'
  },
  {
    id: 'cockpit_upstream',
    name: 'Cockpit Tools（原版参考）',
    category: 'Reference',
    color: '#64748b',
    supportsUserDataDir: false,
    launchMode: 'gui',
    exeCandidates: [path.join(LOCAL, 'Cockpit Tools', 'cockpit-tools.exe')],
    cliNames: [],
    configDirs: [path.join(LOCAL, 'Cockpit Tools')],
    processNames: ['cockpit-tools.exe'],
    description: '本机已安装的 Cockpit Tools 原版（REA 拆解分析对象，只读探测不读取其凭据库）'
  }
];

// Pure Node.js PATH lookup — zero external lookup subprocesses (AV-hygiene clean!)
function findOnPath(cmd) {
  const pathEnv = process.env.PATH || process.env.Path || '';
  const dirs = pathEnv.split(path.delimiter).map(s => s.trim().replace(/^"|"$/g, '')).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, cmd.endsWith(ext) ? cmd : `${cmd}${ext}`);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
      } catch {}
    }
  }
  return null;
}

function getRunningProcesses() {
  // Intentionally passive (no process enumeration subprocess on startup to avoid AV heuristics)
  return new Map();
}

// Fast bounded directory size estimation (metadata-only, NEVER reads file contents!)
export function estimateDirSize(dirPath, maxEntries = 3000) {
  let bytes = 0;
  let files = 0;
  let truncated = false;
  if (!dirPath || !fs.existsSync(dirPath)) return { exists: false, bytes: 0, files: 0, truncated: false };
  const stack = [dirPath];
  let visited = 0;
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      visited++;
      if (visited > maxEntries) {
        truncated = true;
        return { exists: true, bytes, files, truncated };
      }
      const full = path.join(cur, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (ent.isFile()) {
        try {
          bytes += fs.statSync(full).size;
          files++;
        } catch {}
      }
    }
  }
  return { exists: true, bytes, files, truncated };
}

export function scanLocalTools(toolOverrides = {}) {
  const running = getRunningProcesses();
  const scannedAt = new Date().toISOString();

  const items = TOOL_CATALOG.map(tool => {
    const overrideExe = toolOverrides?.[tool.id]?.exePath;
    let executablePath = null;
    if (overrideExe && fs.existsSync(overrideExe)) {
      executablePath = overrideExe;
    } else {
      for (const c of tool.exeCandidates) {
        if (fs.existsSync(c)) {
          executablePath = c;
          break;
        }
      }
      if (!executablePath) {
        for (const cli of tool.cliNames) {
          const found = findOnPath(cli);
          if (found) {
            executablePath = found;
            break;
          }
        }
      }
    }

    const existingConfigs = [];
    let totalConfigBytes = 0;
    let totalConfigFiles = 0;
    for (const cd of tool.configDirs) {
      if (fs.existsSync(cd)) {
        const sz = estimateDirSize(cd, 2000);
        existingConfigs.push({ path: cd, bytes: sz.bytes, files: sz.files, truncated: sz.truncated });
        totalConfigBytes += sz.bytes;
        totalConfigFiles += sz.files;
      }
    }

    let processCount = 0;
    let processMemMb = 0;
    let pids = [];
    for (const pname of tool.processNames) {
      const info = running.get(pname.toLowerCase());
      if (info) {
        processCount += info.count;
        processMemMb += Math.round(info.memKb / 1024);
        pids = pids.concat(info.pids.slice(0, 6));
      }
    }

    const installed = Boolean(executablePath || existingConfigs.length > 0);
    return {
      id: tool.id,
      name: tool.name,
      category: tool.category,
      color: tool.color,
      description: tool.description,
      launchMode: tool.launchMode,
      supportsUserDataDir: tool.supportsUserDataDir,
      installed,
      hasExecutable: Boolean(executablePath),
      executablePath,
      configDirs: existingConfigs,
      totalConfigBytes,
      totalConfigFiles,
      running: processCount > 0,
      processCount,
      processMemMb,
      pids
    };
  });

  return {
    scannedAt,
    host: {
      hostname: os.hostname(),
      platform: `${os.platform()} ${os.arch()}`,
      nodeVersion: process.version,
      cpus: os.cpus().length,
      totalMemGb: Number((os.totalmem() / (1024 ** 3)).toFixed(1)),
      freeMemGb: Number((os.freemem() / (1024 ** 3)).toFixed(1))
    },
    summary: {
      totalCatalog: items.length,
      installedCount: items.filter(x => x.installed).length,
      executableCount: items.filter(x => x.hasExecutable).length,
      runningCount: items.filter(x => x.running).length,
      totalConfigBytes: items.reduce((acc, x) => acc + x.totalConfigBytes, 0)
    },
    items
  };
}
