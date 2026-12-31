import { PLATFORMS, loadSettings, listSanitizedAccounts, switchAccount, cycleNextAccount, createRedactedSnapshot, listSnapshots } from './account-repo.mjs';
import { importCurrentCliAccount } from './import-flows.mjs';
import { refreshAccountQuota } from './quota-refresh.mjs';
import { scanLocalTools } from './discovery.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'help';
const asJson = args.includes('--json');

function out(data) {
  console.log(typeof data === 'string' && !asJson ? data : JSON.stringify(data, null, 2));
}

if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
  console.log(`米塔驾驶舱 CLI v3.1 (零假数据 · 按账号 AES-256-GCM 独立封装 · 同模型一键切号)

用法:
  mita-cockpit accounts [--group <id>] [--json]  列出已真实导入的各平台账号（[*] 为当前生效）
  mita-cockpit switch <accountId> [--no-cli]     一键切换指定账号为当前生效
  mita-cockpit next <platform> [--no-cli]        一键轮换同平台下一个账号
  mita-cockpit refresh <accountId> [--json]      主动刷新该账号的真实额度与连通性
  mita-cockpit import-cli <codex|claude> [名称]  安全加密纳管本机当前 CLI 登录态
  mita-cockpit scan [--json]                     只读扫描本机已安装的 AI IDE / CLI
  mita-cockpit status [--json]                   查看各平台激活账号与网关统计
  mita-cockpit backup [备注] [--json]            创建脱敏元数据快照
  mita-cockpit snapshots [--json]                查看快照列表
`);
  process.exit(0);
}

if (cmd === 'accounts') {
  const all = listSanitizedAccounts();
  const gIdx = args.indexOf('--group');
  const gf = gIdx >= 0 ? args[gIdx + 1] : null;
  const items = gf ? all.filter(a => a.modelGroup === gf) : all;
  if (asJson) out(items);
  else if (items.length === 0) {
    console.log('暂无已导入账号。请打开桌面端点击“+ 添加账号”，或执行 mita-cockpit import-cli codex 纳管本机登录态。');
  } else {
    for (const p of PLATFORMS) {
      const peers = items.filter(a => a.modelGroup === p.id);
      if (!peers.length) continue;
      console.log(`\n[${p.id}] ${p.fullName} (${peers.length} 个账号)`);
      for (const a of peers) {
        const mark = a.isActive ? '[*]' : '[ ]';
        const q5 = a.primaryRemainingPct != null ? `5h:${a.primaryRemainingPct}%` : '5h:--';
        const qw = a.secondaryRemainingPct != null ? `周:${a.secondaryRemainingPct}%` : '周:--';
        console.log(`  ${mark} ${a.id.padEnd(18)} ${a.name.padEnd(24)} ${a.planTag.padEnd(5)} ${q5.padEnd(8)} ${qw.padEnd(8)} | ${a.credentialSource}`);
      }
    }
  }
} else if (cmd === 'switch') {
  const id = args[1];
  if (!id) { console.error('请指定 accountId'); process.exit(1); }
  const res = switchAccount(id, { syncCli: !args.includes('--no-cli'), launchIde: false });
  if (asJson) out(res);
  else {
    console.log(`已切换 [${res.switched.modelGroup}]: ${res.switched.fromName} -> ${res.switched.toName}`);
    for (const act of res.cliSync.actions || []) console.log(`  - ${act}`);
  }
} else if (cmd === 'next') {
  const group = args[1];
  if (!group) { console.error('请指定平台，如 next codex'); process.exit(1); }
  const res = cycleNextAccount(group, { syncCli: !args.includes('--no-cli'), launchIde: false });
  if (asJson) out(res);
  else console.log(`[${group}] 已轮换: ${res.switched.fromName} -> ${res.switched.toName}`);
} else if (cmd === 'refresh') {
  const id = args[1];
  if (!id) { console.error('请指定 accountId'); process.exit(1); }
  out(await refreshAccountQuota(id));
} else if (cmd === 'import-cli') {
  out(await importCurrentCliAccount(args[1], args.filter(a => a !== '--json').slice(2).join(' ')));
} else if (cmd === 'scan') {
  out(scanLocalTools(loadSettings().toolOverrides));
} else if (cmd === 'status') {
  const s = loadSettings();
  const activeByGroup = {};
  for (const a of listSanitizedAccounts()) {
    if (a.isActive) activeByGroup[a.modelGroup] = { id: a.id, name: a.name, encrypted: a.encryptedAtRest, primaryRemainingPct: a.primaryRemainingPct, secondaryRemainingPct: a.secondaryRemainingPct };
  }
  out({ brand: s.brand.appName, totalAccounts: listSanitizedAccounts().length, activeByGroup, gatewayPort: s.gateway.port, stats: s.stats });
} else if (cmd === 'backup') {
  out(createRedactedSnapshot(args.filter(a => a !== '--json').slice(1).join(' ') || 'CLI 快照'));
} else if (cmd === 'snapshots') {
  out(listSnapshots());
} else {
  console.error(`未知命令: ${cmd}`);
  process.exit(1);
}
