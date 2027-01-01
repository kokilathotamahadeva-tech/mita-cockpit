(() => {
  const { ui, brand } = window.MitaIcons;

  const S = {
    page: 'dashboard', // 'dashboard' | 'accounts'
    subtab: 'grid',    // 'grid' | 'gateway' | 'radar' | 'settings' | 'rea'
    platform: 'codex', // 'all' or platform id
    viewMode: 'card',
    privacyMode: false,
    showGwKey: false,
    hiddenDashPlatforms: new Set(),
    selectedIds: new Set(),
    boot: null,
    reaLoaded: false,
    autoRefreshedOnce: false,
    modalLocked: false,
    justImportedId: null,
    loginPollTimer: null,
    twofaTimer: null,
    activeLoginSessionId: null
  };

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtNum = n => (Number(n) || 0).toLocaleString('zh-CN');
  function fmtBytes(b) {
    const n = Number(b) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
    return `${(n / 1024 ** 3).toFixed(2)} GB`;
  }
  function fmtShortTime(iso) {
    if (!iso) return '尚未切换';
    const d = new Date(iso);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function fmtCountdown(iso) {
    if (!iso) return '未设置';
    const targetMs = new Date(iso).getTime();
    if (!Number.isFinite(targetMs)) return '未设置';
    const diff = targetMs - Date.now();
    const dObj = new Date(targetMs);
    const p = n => String(n).padStart(2, '0');
    const hhmm = `${p(dObj.getHours())}:${p(dObj.getMinutes())}`;
    const md = `${p(dObj.getMonth() + 1)}/${p(dObj.getDate())}`;
    if (diff <= 0) return `已过重置点 (${md} ${hhmm}) · 点刷新`;
    const sec = Math.floor(diff / 1000);
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (d > 0) return `${d}天 ${h}小时后重置 (${md} ${hhmm})`;
    if (h > 0) return `${h}小时 ${m}分钟后重置 (${hhmm})`;
    return `${m}分 ${sec % 60}秒后重置 (${hhmm})`;
  }
  function isResetExpired(iso) {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return Number.isFinite(t) && t <= Date.now();
  }
  function fmtWindowLabel(sec, fallback) {
    const n = Number(sec);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    if (n === 18000) return '5h';
    if (n === 604800) return 'Weekly';
    if (n >= 86400) return `${Math.round(n / 86400)}d`;
    if (n >= 3600) return `${Math.round(n / 3600)}h`;
    return `${Math.round(n / 60)}m`;
  }
  function maskText(txt) {
    if (!S.privacyMode || !txt) return txt;
    if (txt.length <= 4) return '••••';
    return txt.slice(0, 3) + '••••••' + txt.slice(-2);
  }
  function fmtSubDays(iso) {
    if (!iso) return '';
    const diff = new Date(iso).getTime() - Date.now();
    const days = Math.ceil(diff / 86400000);
    return days > 0 ? `订阅有效期 ${days}天` : '订阅已到期';
  }
  function remCls(pct) {
    if (pct == null) return '';
    return pct >= 60 ? 'ok' : pct >= 25 ? 'mid' : 'low';
  }
  function bestRemaining(acc) {
    const vals = [acc.primaryRemainingPct, acc.secondaryRemainingPct].filter(v => typeof v === 'number');
    return vals.length ? Math.min(...vals) : -1;
  }

  function toast(msg, kind = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    $('toastStack').appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  async function api(url, opts = {}) {
    let res;
    try {
      res = await fetch(url, {
        headers: { 'Content-Type': 'application/json' },
        ...opts,
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
    } catch (err) {
      throw new Error('无法连接本地米塔驾驶舱服务（后台可能已退出）。请重新双击「米塔驾驶舱」启动后再刷新操作。');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function updateModalLockBadge(customState = '') {
    const badge = $('modalLockBadge');
    if (!badge) return;
    badge.classList.remove('active-auth', 'done-auth');
    if (customState === 'done') {
      badge.classList.remove('hidden');
      badge.classList.add('done-auth');
      badge.textContent = '✓ 登录成功 · 已加密入库';
      return;
    }
    if (!S.modalLocked) {
      badge.classList.add('hidden');
      return;
    }
    badge.classList.remove('hidden');
    if (S.activeLoginSessionId) {
      badge.classList.add('active-auth');
      badge.textContent = '🔒 正在等待登录授权 · 已锁定防误触';
    } else {
      badge.textContent = '🔒 防误触保护（点空白处不关闭）';
    }
  }

  function nudgeLockedModal() {
    const card = $('modalCard');
    if (!card) return;
    card.classList.remove('modal-lock-nudge');
    void card.offsetWidth;
    card.classList.add('modal-lock-nudge');
    toast(
      S.activeLoginSessionId
        ? '正在等待官方浏览器完成登录授权，窗口已防误触锁定（如需终止请点「取消本次登录」）'
        : '登录界面已防误触保护，点击空白区域不会关闭（如需关闭请点右上角 ×）',
      'info'
    );
  }

  function openModal(title, bodyHtml, buttons = [], wide = false, opts = {}) {
    $('modalCard').classList.toggle('wide', wide === true);
    $('modalCard').classList.toggle('with-2fa', wide === 'split');
    S.modalLocked = Boolean(opts.preventBackdropClose || wide === 'split');
    updateModalLockBadge();
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = bodyHtml;
    const foot = $('modalFoot');
    foot.innerHTML = '';
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.className = b.className || 'pill-btn';
      btn.textContent = b.label;
      btn.onclick = () => b.onClick();
      foot.appendChild(btn);
    }
    $('modalBackdrop').classList.remove('hidden');
  }

  function closeModal(force = false) {
    if (!force && S.activeLoginSessionId) {
      const ok = confirm('当前正在等待官方浏览器完成登录授权，关闭窗口将中止本次登录并释放本地回调端口。\n\n确定要取消本次登录并关闭吗？');
      if (!ok) return false;
    }
    if (S.loginPollTimer) { clearInterval(S.loginPollTimer); S.loginPollTimer = null; }
    if (S.twofaTimer) { clearInterval(S.twofaTimer); S.twofaTimer = null; }
    if (S.activeLoginSessionId) {
      const sid = S.activeLoginSessionId;
      S.activeLoginSessionId = null;
      api(`/api/import/official-login/${encodeURIComponent(sid)}/cancel`, { method: 'POST', body: {} }).catch(() => {});
    }
    S.modalLocked = false;
    updateModalLockBadge();
    $('modalCard').classList.remove('with-2fa', 'modal-lock-nudge');
    $('modalBackdrop').classList.add('hidden');
    return true;
  }

  // Built-in offline RFC 6238 TOTP fallback helper (used when switching 2FA panel to offline mode)
  function extractBase32Secret(raw) {
    const txt = String(raw || '').trim();
    if (!txt) return '';
    if (/^otpauth:\/\//i.test(txt)) {
      try {
        const u = new URL(txt);
        return (u.searchParams.get('secret') || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
      } catch {}
    }
    return txt.toUpperCase().replace(/[^A-Z2-7]/g, '');
  }

  function decodeBase32(b32) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = '';
    for (const ch of b32) {
      const idx = alphabet.indexOf(ch);
      if (idx === -1) continue;
      bits += idx.toString(2).padStart(5, '0');
    }
    const bytes = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) {
      bytes.push(parseInt(bits.slice(i, i + 8), 2));
    }
    return new Uint8Array(bytes);
  }

  async function computeOfflineTotp(rawSecret, stepSec = 30, digits = 6) {
    const clean = extractBase32Secret(rawSecret);
    if (clean.length < 8) return null;
    const keyBytes = decodeBase32(clean);
    if (!keyBytes.length || !window.crypto?.subtle) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    const counter = Math.floor(nowSec / stepSec);
    const remainSec = stepSec - (nowSec % stepSec);
    const counterBuf = new ArrayBuffer(8);
    const dv = new DataView(counterBuf);
    dv.setUint32(0, Math.floor(counter / 0x100000000), false);
    dv.setUint32(4, counter >>> 0, false);
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBuf));
    const offset = sig[sig.length - 1] & 0x0f;
    const bin = ((sig[offset] & 0x7f) << 24) | ((sig[offset + 1] & 0xff) << 16) | ((sig[offset + 2] & 0xff) << 8) | (sig[offset + 3] & 0xff);
    const code = String(bin % (10 ** digits)).padStart(digits, '0');
    return { code, remainSec, stepSec };
  }

  function hydrateStaticIcons() {
    $('btnDashHelp').innerHTML = ui('info', 'svg-ico-sm');
    $('icoBell').innerHTML = ui('bell', 'svg-ico-sm');
    $('icoSearch').innerHTML = ui('search', 'svg-ico-sm');
    $('btnViewCard').innerHTML = ui('grid', 'svg-ico-sm');
    $('btnViewList').innerHTML = ui('list', 'svg-ico-sm');
    $('btnOpenImportModal').innerHTML = ui('plus');
    $('btnExportVaultAll').innerHTML = ui('upload');
    $('btnTogglePrivacy').innerHTML = ui('eye');
    $('btnRefreshGrid').innerHTML = ui('refresh');
    $('btnStripRefresh').innerHTML = ui('refresh', 'svg-ico-sm');
    $('btnCloseModal').innerHTML = ui('x');
  }

  function renderRail() {
    const { platforms, settings, gateway } = S.boot;
    const pinnedIds = settings.railPlatforms || ['codex', 'claude', 'gemini', 'deepseek', 'cursor', 'workbuddy', 'hub'];

    const dashBtn = `<button class="rail-ico ${S.page === 'dashboard' ? 'active' : ''}" data-go-dashboard="1" title="仪表盘">${ui('gauge')}</button>`;
    const platBtns = pinnedIds.map(id => {
      const p = platforms.find(x => x.id === id);
      if (!p) return '';
      const active = S.page === 'accounts' && S.subtab === 'grid' && S.platform === p.id;
      return `<button class="rail-ico ${active ? 'active' : ''}" data-open-platform="${esc(p.id)}" title="${esc(p.fullName)}">${brand(p.id, 21)}</button>`;
    }).join('');
    const allBtn = `<button class="rail-ico ${S.page === 'accounts' && S.subtab === 'grid' && S.platform === 'all' ? 'active' : ''}" data-open-platform="all" title="全部平台账号">${ui('grid')}</button>`;
    $('railPlatforms').innerHTML = dashBtn + platBtns + allBtn;

    $('railBottom').innerHTML = `
      <button class="rail-ico ${S.page === 'accounts' && S.subtab === 'gateway' ? 'active' : ''}" data-open-subtab="gateway" title="本地多模型网关"><span class="rail-dot ${gateway.running ? 'on' : ''}"></span>${ui('zap')}</button>
      <button class="rail-ico ${S.page === 'accounts' && S.subtab === 'radar' ? 'active' : ''}" data-open-subtab="radar" title="本机 AI 工具雷达">${ui('radar')}</button>
      <button class="rail-ico ${S.page === 'accounts' && S.subtab === 'rea' ? 'active' : ''}" data-open-subtab="rea" title="REA 静态拆解档案">${ui('fileText')}</button>
      <button class="rail-ico" id="btnRailTheme" title="切换浅色磨砂 / 深色主题">${ui('moon')}</button>
      <button class="rail-ico ${S.page === 'accounts' && S.subtab === 'settings' ? 'active' : ''}" data-open-subtab="settings" title="设置与快照备份">${ui('settings')}</button>
    `;
  }

  function showDashboard() {
    S.page = 'dashboard';
    $('view-dashboard').classList.add('active');
    $('view-accounts').classList.remove('active');
    renderRail();
    renderDashboard();
  }

  function showAccountsPage(platformId = S.platform, subtab = 'grid') {
    S.page = 'accounts';
    S.platform = platformId;
    S.subtab = subtab;
    $('view-dashboard').classList.remove('active');
    $('view-accounts').classList.add('active');
    document.querySelectorAll('.sub-tab').forEach(b => b.classList.toggle('active', b.dataset.subtab === subtab));
    document.querySelectorAll('.subtab-panel').forEach(p => p.classList.toggle('active', p.id === `subtab-${subtab}`));
    renderRail();
    renderAccountsHeader();
    if (subtab === 'grid') renderAccountsGrid();
    if (subtab === 'gateway') renderGatewayTab();
    if (subtab === 'radar') renderRadarTab();
    if (subtab === 'settings') renderSettingsTab();
    if (subtab === 'rea' && !S.reaLoaded) loadReaReport();
  }

  // =========================================================================
  // VIEW 1: COCKPIT DASHBOARD (Screenshot 4 & 5!)
  // =========================================================================
  function renderDashboard() {
    const { platforms, accounts, settings, gateway } = S.boot;
    const vis = new Set(settings.visiblePlatforms || platforms.map(p => p.id));

    // Quota Alert Banner (ONLY on real fetched low-remaining quota <= threshold!)
    const thr = settings.brand.alertThresholdPct ?? 20;
    const hot = accounts.filter(a => a.isActive && (
      (typeof a.primaryRemainingPct === 'number' && a.primaryRemainingPct <= thr) ||
      (typeof a.secondaryRemainingPct === 'number' && a.secondaryRemainingPct <= thr)
    ));
    const ab = $('dashAlertBanner');
    if (hot.length > 0) {
      ab.classList.remove('hidden');
      ab.textContent = `额度偏低预警（剩余 ≤ ${thr}%）：` + hot.map(a => `${a.name} (5h:${a.primaryRemainingPct ?? '--'}% / 周:${a.secondaryRemainingPct ?? '--'}%)`).join('；') + ' — 建议切换备用号';
    } else ab.classList.add('hidden');

    // 4-Column Stat Tiles
    const poolCount = accounts.filter(a => a.accountType !== 'ide_profile' && a.inGatewayPool !== false).length;
    let tilesHtml = `
      <div class="stat-tile" data-open-platform="all">
        <div class="tile-icon-box" style="background:#e8f1ff;color:#2563eb">${ui('users')}</div>
        <div class="tile-meta">
          <div class="tile-label">账号总数</div>
          <div class="tile-val">${accounts.length}</div>
        </div>
      </div>
      <div class="stat-tile" data-open-subtab="gateway">
        <div class="tile-icon-box" style="background:#fff7ed">${brand('hub', 22)}</div>
        <div class="tile-meta">
          <div class="tile-label">本地 API 网关池</div>
          <div class="tile-val">${poolCount}</div>
        </div>
        <span class="tile-plus" style="${gateway.running ? 'background:#e7faee;color:#16a34a' : ''}">${gateway.running ? '运行中' : '已停'}</span>
      </div>
    `;

    for (const p of platforms) {
      if (!vis.has(p.id)) continue;
      const cnt = accounts.filter(a => a.modelGroup === p.id).length;
      const standby = Math.max(0, cnt - 1);
      tilesHtml += `
        <div class="stat-tile" data-open-platform="${esc(p.id)}">
          <div class="tile-icon-box" style="background:${esc(p.tint)}">${brand(p.id, 22)}</div>
          <div class="tile-meta">
            <div class="tile-label">${esc(p.name)}</div>
            <div class="tile-val">${cnt}</div>
          </div>
          ${standby > 0 ? `<span class="tile-plus">+${standby}</span>` : ''}
        </div>
      `;
    }
    $('dashStatTiles').innerHTML = tilesHtml;

    // Per-Platform Side-by-Side Cards: ONLY show platforms with real imported accounts, or clean welcome empty state!
    const activePlatforms = platforms.filter(p => vis.has(p.id) && accounts.some(a => a.modelGroup === p.id));
    if (activePlatforms.length === 0) {
      const cli = S.boot.cliStatus;
      $('dashPlatformSections').innerHTML = `
        <div class="empty-state-card">
          <img class="empty-chibi-img" src="/mita/chibi.png" alt="袖珍米塔" draggable="false" />
          <div class="empty-title">尚未导入任何账号</div>
          <div class="empty-sub">米塔驾驶舱严格遵循<strong>零假数据原则</strong>：绝不预置或虚构不存在的账号与额度。请像 Cockpit Tools 一样，手动导入你自己的真实账号开始管理与一键切换。</div>
          <div class="row-gap" style="margin-top:8px">
            <button class="empty-cta" data-quick-import="codex">${ui('plus', 'svg-ico-sm')} 添加 Codex 账号</button>
            <button class="pill-btn" data-quick-import="claude">添加 Claude 账号</button>
            <button class="pill-btn" data-quick-import="gemini">添加 Gemini / API 账号</button>
          </div>
          ${cli.codex.hasAuth ? `
            <div class="empty-detect-hint">
              <span>检测到本机存在 <code>${esc(cli.codex.dir)}\\auth.json</code>（${esc(cli.codex.hint)}），尚未导入</span>
              <button class="btn-blue btn-sm" id="btnDashQuickImportCodex">一键安全纳管到米塔</button>
            </div>
          ` : ''}
        </div>
      `;
      const qBtn = $('btnDashQuickImportCodex');
      if (qBtn) {
        qBtn.onclick = async () => {
          qBtn.disabled = true; qBtn.textContent = '正在加密纳管并拉取真实额度...';
          try {
            const r = await api('/api/import/cli', { method: 'POST', body: { kind: 'codex', name: '' } });
            await refreshBootstrap(true);
            toast(r.item.wasUpdated ? `已同步刷新现有账号最新登录态：${r.item.name}` : `已安全纳管真实 Codex 账号：${r.item.name}`, 'ok');
          } catch (err) {
            qBtn.disabled = false; qBtn.textContent = '一键安全纳管到米塔';
            toast(err.message, 'err');
          }
        };
      }
      return;
    }

    $('dashPlatformSections').innerHTML = activePlatforms.map(p => {
      const peers = accounts.filter(a => a.modelGroup === p.id);
      const isCliPlat = p.id === 'codex' || p.id === 'claude';
      const isIdePlat = p.category === 'ide';
      const current = isIdePlat
        ? ([...peers].sort((a, b) => new Date(b.lastSwitchedAt || 0) - new Date(a.lastSwitchedAt || 0))[0] || null)
        : (peers.find(a => a.isActive) || null);
      const standbys = peers.filter(a => !current || a.id !== current.id)
        .sort((a, b) => bestRemaining(b) - bestRemaining(a));
      const recommended = standbys[0] || null;
      const hidden = S.hiddenDashPlatforms.has(p.id);
      const diskInfo = isCliPlat ? (S.boot.cliStatus?.[p.id] || null) : null;

      const renderMiniSlot = (acc, isRec) => {
        if (!acc) {
          if (!isRec && isCliPlat) {
            const hasDisk = p.id === 'codex' ? diskInfo?.hasAuth : diskInfo?.hasSettings;
            if (hasDisk) {
              return `
                <div class="compare-slot empty-slot" style="align-items:flex-start;text-align:left;gap:8px">
                  <div class="row-gap" style="width:100%;justify-content:space-between">
                    <strong style="color:var(--text)">${esc(diskInfo.hint || '本机已登录账号')}</strong>
                    <span class="mini-tag" style="color:#d97706">未纳管到米塔</span>
                  </div>
                  <div class="muted-small">本机真实文件 <code>${esc(diskInfo.filePath || diskInfo.dir)}</code> 当前生效的是此账号，与下方已导入账号不一致。</div>
                  <button class="btn-blue btn-sm" data-quick-cli="${esc(p.id)}">一键安全纳管当前本机账号</button>
                </div>
              `;
            }
            return `<div class="compare-slot empty-slot">本机尚未激活任何 ${esc(p.name)} 账号（点击右侧账号的 ▶ 可一键写入并激活）</div>`;
          }
          return `<div class="compare-slot empty-slot">${isRec ? '暂无更好推荐（可点击下方添加备用号）' : '当前未激活账号'}</div>`;
        }
        const pCls = acc.planTag === 'PRO' ? 'pro' : acc.planTag === 'API' ? 'api' : '';
        const hasRealQ = (typeof acc.primaryRemainingPct === 'number' || typeof acc.secondaryRemainingPct === 'number') && acc.quotaSource !== 'local_session';
        const pLabel = fmtWindowLabel(acc.primaryWindowSeconds, '5h');
        const sLabel = fmtWindowLabel(acc.secondaryWindowSeconds, 'Weekly');
        const staleWarn = acc.quotaSource === 'local_session'
          ? '检测到旧版会话缓存，请点击右上角「刷新」拉取官方实时额度'
          : (acc.quotaStale && acc.quotaError) ? `上次实时数据可能过期 · ${acc.quotaError}` : '';
        return `
          <div class="compare-slot">
            <div class="compare-slot-top">
              <span class="compare-slot-name" title="${esc(acc.name)}">${esc(maskText(acc.name))}</span>
              <div class="row-gap" style="gap:5px">
                ${!isRec && acc.diskVerified ? '<span class="badge-current" title="实时比对本机 CLI 认证文件一致">本机生效</span>' : ''}
                <span class="badge-plan ${pCls}">${esc(acc.planTag)}</span>
              </div>
            </div>
            ${hasRealQ ? `
              ${typeof acc.primaryRemainingPct === 'number' ? `
                <div class="q-col">
                  <div class="q-head"><span>${esc(pLabel)} 剩余</span><span class="q-pct ${remCls(acc.primaryRemainingPct)}">${acc.primaryRemainingPct}%</span></div>
                  <div class="q-track"><div class="q-fill ${remCls(acc.primaryRemainingPct)}" style="width:${acc.primaryRemainingPct}%"></div></div>
                  <div class="q-cd ${isResetExpired(acc.primaryResetAt) ? 'expired' : ''}" data-cd="${esc(acc.primaryResetAt || '')}">${acc.primaryResetAt ? fmtCountdown(acc.primaryResetAt) : ''}</div>
                </div>` : ''}
              ${typeof acc.secondaryRemainingPct === 'number' ? `
                <div class="q-col">
                  <div class="q-head"><span>${esc(sLabel)} 剩余</span><span class="q-pct ${remCls(acc.secondaryRemainingPct)}">${acc.secondaryRemainingPct}%</span></div>
                  <div class="q-track"><div class="q-fill ${remCls(acc.secondaryRemainingPct)}" style="width:${acc.secondaryRemainingPct}%"></div></div>
                  <div class="q-cd ${isResetExpired(acc.secondaryResetAt) ? 'expired' : ''}" data-cd="${esc(acc.secondaryResetAt || '')}">${acc.secondaryResetAt ? fmtCountdown(acc.secondaryResetAt) : ''}</div>
                </div>` : ''}
              ${staleWarn ? `<div class="q-warn-banner">${esc(staleWarn)}</div>` : ''}
            ` : `
              <div class="q-unknown-row">
                <span>${staleWarn ? esc(staleWarn) : acc.quotaError ? esc(acc.quotaError) : acc.gatewayRequests > 0 ? `网关实测：${acc.gatewayRequests} 次 / ${fmtNum(acc.gatewayTokensUsed)} Tokens` : '尚未拉取官方实时额度（点右下角 ↻ 刷新）'}</span>
              </div>
            `}
            <div class="compare-slot-foot">
              <span class="muted-small">${esc(acc.quotaSource === 'live_api' && !acc.quotaStale ? `官方实时 · ${acc.modelName}` : acc.modelName)}</span>
              <div class="mini-ico-row">
                <button class="mini-ico-btn act-play" data-switch="${esc(acc.id)}" title="${isRec ? '一键切换为此账号（原子写入本机配置）' : '重新同步当前账号'}">${ui('play', 'svg-ico-sm')}</button>
                <button class="mini-ico-btn" data-ping="${esc(acc.id)}" title="刷新官方实时额度与连通性">${ui('refresh', 'svg-ico-sm')}</button>
                <button class="mini-ico-btn" data-editacc="${esc(acc.id)}" title="编辑账号">${ui('tag', 'svg-ico-sm')}</button>
              </div>
            </div>
          </div>
        `;
      };

      const col1Title = isIdePlat
        ? '最近启动档案'
        : isCliPlat
          ? '本机当前实际生效账户'
          : '网关当前主账号';

      return `
        <div class="plat-section-card">
          <div class="plat-sec-head">
            <div class="plat-sec-title">
              ${brand(p.id, 22)}
              <span>${esc(p.name)}</span>
              <span class="mini-tag">${peers.length} 个账号</span>
              ${isCliPlat && diskInfo?.filePath ? `<span class="mini-tag" title="实时比对本机认证文件：${esc(diskInfo.filePath)}">实测：${esc(diskInfo.matchedAccountName || diskInfo.hint || '未登录')}</span>` : ''}
            </div>
            <div class="row-gap">
              <button class="pill-btn" data-refresh-group="${esc(p.id)}">${ui('refresh', 'svg-ico-sm')} 刷新</button>
              <button class="icon-sq" data-toggle-dash-hide="${esc(p.id)}" title="折叠/展开">${ui(hidden ? 'eye' : 'eyeOff', 'svg-ico-sm')}</button>
            </div>
          </div>
          ${hidden ? '' : `
            <div class="plat-compare-grid">
              <div class="compare-col">
                <div class="compare-col-label">${ui('clock', 'svg-ico-sm')} ${col1Title}</div>
                ${renderMiniSlot(current, false)}
              </div>
              <div class="compare-col">
                <div class="compare-col-label">${ui('sparkle', 'svg-ico-sm')} 推荐账号</div>
                ${renderMiniSlot(recommended, true)}
              </div>
            </div>
            <button class="view-all-bar" data-open-platform="${esc(p.id)}">查看所有 ${esc(p.name)} 账号</button>
          `}
        </div>
      `;
    }).join('');
  }

  // =========================================================================
  // VIEW 2: ACCOUNT MANAGEMENT (Screenshot 1 & 3!)
  // =========================================================================
  function renderUpdateIndicators() {
    const upd = S.boot.updateStatus;
    const ver = S.boot.appVersion || '3.2.0';
    const hasNew = Boolean(upd && upd.hasUpdate && !upd.isSkipped);
    const railPill = $('btnRailUpdatePill');
    if (railPill) {
      railPill.classList.toggle('hidden', !hasNew);
      if (hasNew) railPill.title = `发现新版本 v${upd.latestVersion}，点击更新`;
    }
    const dashBtn = $('btnDashUpdate');
    if (dashBtn) {
      dashBtn.textContent = hasNew ? `有新版 v${upd.latestVersion}` : `检查更新 (v${ver})`;
    }
    const vp = $('versionPill');
    if (vp) vp.classList.toggle('has-update', hasNew);
    if (document.documentElement.getAttribute('data-crazy-mita') !== '1') {
      const gw = S.boot.gateway;
      $('versionText').textContent = hasNew
        ? `有新版本 v${upd.latestVersion}`
        : (gw.running ? `桌面版 v${ver} · 网关 :${gw.port}` : `桌面版 v${ver}`);
    }
  }

  function renderAccountsHeader() {
    const { platforms } = S.boot;
    renderUpdateIndicators();
    $('platPillIco').innerHTML = S.platform === 'all' ? ui('grid', 'svg-ico-sm') : brand(S.platform, 18);
    const sel = $('platformSelectPill');
    const opts = [{ id: 'all', name: '全部平台' }].concat(platforms.map(p => ({ id: p.id, name: p.name })));
    sel.innerHTML = opts.map(o => `<option value="${esc(o.id)}" ${o.id === S.platform ? 'selected' : ''}>${esc(o.name)}</option>`).join('');
  }

  function getFilteredAccounts() {
    const kw = ($('accountSearch').value || '').trim().toLowerCase();
    const flt = $('accountFilterSel').value;
    const sortBy = $('accountSortSel').value;

    let list = S.boot.accounts.filter(a => {
      if (S.platform !== 'all' && a.modelGroup !== S.platform) return false;
      if (flt === 'active' && !a.isActive) return false;
      if (flt === 'pool' && !a.inGatewayPool) return false;
      if (flt === 'encrypted' && !a.encryptedAtRest) return false;
      if (kw && !`${a.name} ${a.emailOrLabel} ${a.modelName} ${a.notes} ${a.planTag}`.toLowerCase().includes(kw)) return false;
      return true;
    });

    list.sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (sortBy === 'remaining') return bestRemaining(b) - bestRemaining(a);
      if (sortBy === 'switched') return new Date(b.lastSwitchedAt || 0).getTime() - new Date(a.lastSwitchedAt || 0).getTime();
      if (sortBy === 'created') return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      return (a.priority || 99) - (b.priority || 99);
    });
    return list;
  }

  function buildApiServiceCard() {
    const { gateway, settings, accounts, platforms } = S.boot;
    const pDef = platforms.find(p => p.id === S.platform);
    const label = S.platform === 'all' ? '全部模型' : (pDef?.name || S.platform);
    const peers = accounts.filter(a => (S.platform === 'all' ? a.accountType !== 'ide_profile' : a.modelGroup === S.platform));
    const poolCount = peers.filter(a => a.inGatewayPool !== false && a.accountType !== 'ide_profile').length;
    const activeAcc = peers.find(a => a.isActive) || null;
    const keyDisplay = S.showGwKey ? (gateway.localApiKey || 'sk-mita-local') : `${(gateway.localApiKey || 'sk-mita-local').slice(0, 10)}••••••••••`;
    const knownVals = peers.map(a => a.secondaryRemainingPct).filter(v => typeof v === 'number');
    const avgSummary = knownVals.length
      ? `周均剩余 ${Math.round(knownVals.reduce((s, v) => s + v, 0) / knownVals.length)}%`
      : '待刷新实时额度';

    return `
      <div class="cp-card">
        <div class="cp-card-head">
          <div class="cp-head-left"><span class="cp-title">API 服务</span></div>
          <div class="cp-head-right">
            <button class="micro-pill" data-subtab-jump="gateway">${ui('zap', 'svg-ico-sm')} 实例网关</button>
            <button class="${gateway.running ? 'badge-running' : 'badge-stopped'}" data-gw-toggle="1">${gateway.running ? '运行中' : '已停止'}</button>
          </div>
        </div>

        <div class="cp-sub-meta-row">
          <button class="micro-pill ${settings.gateway.autoFailoverOn429 ? 'in-pool' : ''}" data-toggle-failover="1">${ui('shield', 'svg-ico-sm')} 429 自动切号：${settings.gateway.autoFailoverOn429 ? '开启' : '关闭'}</button>
          <span class="mini-tag">仅本机 127.0.0.1</span>
        </div>

        <div class="api-kv-row">
          <div class="api-kv-left"><span class="mini-tag">本机</span><span class="api-mono">${esc(gateway.endpoint)}</span></div>
          <button class="icon-sq" data-copy="${esc(gateway.endpoint)}" title="复制本地端点">${ui('copy')}</button>
        </div>

        <div class="api-kv-row">
          <div class="api-kv-left"><span class="muted-small" style="width:32px">密钥</span><span class="api-mono">${esc(keyDisplay)}</span></div>
          <div class="row-gap">
            <button class="icon-sq" data-toggle-gwkey="1" title="显示/隐藏密钥">${ui(S.showGwKey ? 'eyeOff' : 'eye')}</button>
            <button class="icon-sq" data-copy="${esc(gateway.localApiKey || 'sk-mita-local')}" title="复制本地密钥">${ui('copy')}</button>
          </div>
        </div>

        <div class="blue-summary-box">
          <span>${esc(label)} (${peers.length})</span>
          <span>${esc(avgSummary)} · 当前：${esc(activeAcc ? activeAcc.name.slice(0, 14) : '无')}</span>
        </div>

        <div class="api-kv-row">
          <span class="muted-small">网关账号池</span>
          <span style="font-size:12px;font-weight:700;color:#d97706">可用 ${poolCount}/${peers.length} · 自动切号 ${fmtNum(gateway.stats.totalAutoFailovers || 0)}</span>
        </div>

        <div class="cp-bottom-7" style="margin-top:auto">
          <button class="icon-sq" data-openpath="${esc(S.boot.accountsRootDir)}" title="打开账号封装根目录">${ui('folder')}</button>
          <button class="icon-sq" data-copy-gw-snippet="1" title="复制 PowerShell 接入命令">${ui('terminal')}</button>
          <button class="icon-sq" data-subtab-jump="gateway" title="查看网关日志">${ui('database')}</button>
          <button class="icon-sq" data-cycle-now="1" title="一键轮换同组下一个账号">${ui('refresh')}</button>
          <button class="icon-sq ${gateway.running ? 'play-active' : 'play-standby'}" data-gw-toggle="1" title="${gateway.running ? '停止本地网关' : '启动本地网关'}">${ui(gateway.running ? 'power' : 'play')}</button>
        </div>
      </div>
    `;
  }

  function buildAccountCard(a) {
    const pDef = S.boot.platforms.find(p => p.id === a.modelGroup) || S.boot.platforms[0];
    const isLegacyLocal = a.quotaSource === 'local_session';
    const hasPrimary = !isLegacyLocal && typeof a.primaryRemainingPct === 'number';
    const hasSecondary = !isLegacyLocal && typeof a.secondaryRemainingPct === 'number';
    const hasRealQuota = hasPrimary || hasSecondary;
    const planCls = a.planTag === 'PRO' ? 'pro' : a.planTag === 'API' ? 'api' : '';
    const checked = S.selectedIds.has(a.id) ? 'checked' : '';
    const pLabel = fmtWindowLabel(a.primaryWindowSeconds, '5h');
    const sLabel = fmtWindowLabel(a.secondaryWindowSeconds, 'Weekly');
    const sourceBadge = a.quotaSource === 'live_api'
      ? (a.quotaStale ? '官方实时（上次快照）' : '官方实时')
      : isLegacyLocal
        ? '旧版缓存（待刷新）'
        : a.quotaSource === 'ratelimit_header'
          ? '响应头实测'
          : a.gatewayRequests > 0
            ? `网关实测 ${a.gatewayRequests} 次 / ${fmtNum(a.gatewayTokensUsed)} tok`
            : '尚未获取真实额度';

    const extraLimitsHtml = Array.isArray(a.additionalLimits) && a.additionalLimits.length > 0
      ? a.additionalLimits.map(ex => `
          <div class="q-col" style="margin-top:6px">
            <div class="q-head"><span>${esc(ex.name)}</span><span class="q-pct ${remCls(ex.remainingPct)}">${ex.remainingPct}%</span></div>
            <div class="q-track"><div class="q-fill ${remCls(ex.remainingPct)}" style="width:${ex.remainingPct}%"></div></div>
            ${ex.resetAt ? `<div class="q-cd ${isResetExpired(ex.resetAt) ? 'expired' : ''}" data-cd="${esc(ex.resetAt)}">${fmtCountdown(ex.resetAt)}</div>` : ''}
          </div>
        `).join('')
      : '';

    const quotaSectionHtml = hasRealQuota ? `
      <div class="model-quota-line">
        <div class="mq-brand">
          ${brand(a.modelGroup, 24)}
          <span>${esc(pDef.name)}</span>
        </div>
        <div class="mq-bars">
          ${hasPrimary ? `
          <div class="q-col">
            <div class="q-head"><span>${esc(pLabel)}</span><span class="q-pct ${remCls(a.primaryRemainingPct)}">${a.primaryRemainingPct}%</span></div>
            <div class="q-track"><div class="q-fill ${remCls(a.primaryRemainingPct)}" style="width:${a.primaryRemainingPct}%"></div></div>
            <div class="q-cd ${isResetExpired(a.primaryResetAt) ? 'expired' : ''}" data-cd="${esc(a.primaryResetAt || '')}">${a.primaryResetAt ? fmtCountdown(a.primaryResetAt) : '无重置时间'}</div>
          </div>` : ''}
          ${hasSecondary ? `
          <div class="q-col">
            <div class="q-head"><span>${esc(sLabel)}</span><span class="q-pct ${remCls(a.secondaryRemainingPct)}">${a.secondaryRemainingPct}%</span></div>
            <div class="q-track"><div class="q-fill ${remCls(a.secondaryRemainingPct)}" style="width:${a.secondaryRemainingPct}%"></div></div>
            <div class="q-cd ${isResetExpired(a.secondaryResetAt) ? 'expired' : ''}" data-cd="${esc(a.secondaryResetAt || '')}">${a.secondaryResetAt ? fmtCountdown(a.secondaryResetAt) : '无重置时间'}</div>
          </div>` : ''}
        </div>
      </div>
      ${extraLimitsHtml}
      ${a.quotaStale && a.quotaError ? `<div class="q-warn-banner">上次实时数据可能已过期 · ${esc(a.quotaError)}</div>` : ''}
    ` : `
      <div class="q-unknown-row">
        <span style="display:inline-flex;align-items:center;gap:7px">
          ${brand(a.modelGroup, 18)}
          <span>${isLegacyLocal ? '检测到旧版会话缓存，请点下方 ↻ 获取官方实时额度' : a.quotaError ? esc(a.quotaError) : a.accountType === 'ide_profile' ? 'IDE 官方隔离档案（无订阅额度接口）' : a.gatewayRequests > 0 ? `本地网关实测：${a.gatewayRequests} 次转发 / ${fmtNum(a.gatewayTokensUsed)} Tokens` : '尚未查询官方实时额度 — 点击下方 ↻ 刷新获取'}</span>
        </span>
      </div>
    `;

    return `
      <div class="cp-card ${a.isActive ? 'is-active' : ''} ${S.justImportedId === a.id ? 'just-imported' : ''}">
        <div class="cp-card-head">
          <div class="cp-head-left">
            <input type="checkbox" data-sel="${esc(a.id)}" ${checked} style="width:auto" />
            <span class="cp-title" title="${esc(a.name)}">${esc(maskText(a.name))}</span>
          </div>
          <div class="cp-head-right">
            ${a.isActive ? `<span class="badge-current" title="${a.diskVerified ? '已与本机 CLI 认证文件实时比对一致' : '本地 API 网关当前主账号'}">${a.diskVerified ? '本机生效' : '网关当前'}</span>` : ''}
            <span class="badge-plan ${planCls}">${esc(a.planTag)}</span>
          </div>
        </div>

        <div class="cp-sub-meta-row">
          <span class="meta-time">${ui('clock', 'svg-ico-sm')} 切换时间：${fmtShortTime(a.lastSwitchedAt)}</span>
          <div class="row-gap">
            <button class="micro-pill" data-editacc="${esc(a.id)}">${ui('fileText', 'svg-ico-sm')} 加备注</button>
            ${a.accountType !== 'ide_profile'
              ? `<button class="micro-pill ${a.inGatewayPool !== false ? 'in-pool' : ''}" data-toggle-pool="${esc(a.id)}">${ui('shield', 'svg-ico-sm')} ${a.inGatewayPool !== false ? 'API池' : '未入池'}</button>`
              : `<button class="micro-pill" data-openpath="${esc(a.profileDir)}">${ui('folder', 'svg-ico-sm')} 独立目录</button>`}
          </div>
        </div>

        ${a.userId ? `<div class="muted-small" style="font-size:11px">方式：${esc(a.authMode)} | ID：${esc(maskText(a.userId))}</div>` : ''}

        <div class="cp-quota-divider">
          ${quotaSectionHtml}
        </div>

        <div class="cp-enc-line">
          <span class="cp-enc-left" title="${esc(a.credentialSource)}">${ui('lock', 'svg-ico-sm')} ${a.subscriptionUntil ? `${fmtSubDays(a.subscriptionUntil)} · ${a.subscriptionUntil.slice(0, 10)}` : esc(sourceBadge)}</span>
          <span class="muted-small">${a.lastPingMs != null ? `${a.lastPingMs}ms` : esc(a.modelName)}</span>
        </div>

        <div class="cp-bottom-7">
          <button class="icon-sq" data-infoacc="${esc(a.id)}" title="账号封装详情与目录路径">${ui('info')}</button>
          <button class="icon-sq" data-editacc="${esc(a.id)}" title="编辑账号、标签与套餐">${ui('tag')}</button>
          <button class="icon-sq" data-copy-acc-cli="${esc(a.id)}" title="复制该账号一键切号 CLI 命令">${ui('fileText')}</button>
          <button class="icon-sq ${a.isActive ? 'play-active' : 'play-standby'}" data-switch="${esc(a.id)}" title="${a.isActive ? (a.accountType === 'ide_profile' ? '启动此账号 IDE' : '重新同步当前账号') : '一键切换为当前生效账号'}">${ui('play')}</button>
          <button class="icon-sq" data-ping="${esc(a.id)}" title="立即刷新真实额度与连通性">${ui('refresh')}</button>
          <button class="icon-sq" data-export-one="${esc(a.id)}" title="口令加密导出该单账号包 (.mita-vault)">${ui('upload')}</button>
          <button class="icon-sq danger-sq" data-delacc="${esc(a.id)}" title="安全擦除并删除该账号">${ui('trash')}</button>
        </div>
      </div>
    `;
  }

  function renderAccountsGrid() {
    const { accounts, platforms, gateway, cliStatus } = S.boot;
    const filtered = getFilteredAccounts();
    const totalTok = (gateway.stats.totalGatewayPromptTokens || 0) + (gateway.stats.totalGatewayCompletionTokens || 0);
    const pDef = platforms.find(p => p.id === S.platform);
    $('stripGroupTag').textContent = S.platform === 'all' ? '全部平台' : (pDef?.name || S.platform);
    $('stripTotalTokens').textContent = fmtNum(totalTok);
    $('stripTotalReqs').textContent = fmtNum(gateway.stats.totalGatewayRequests || 0);
    $('stripTotalFailovers').textContent = fmtNum(gateway.stats.totalAutoFailovers || 0);
    $('stripCliInfo').textContent = `本机实时核验：Codex ${cliStatus.codex.hasAuth ? (cliStatus.codex.matchedAccountName ? `当前生效 ${cliStatus.codex.matchedAccountName}` : `发现未纳管账号 ${cliStatus.codex.hint}`) : '未登录'} · Claude ${cliStatus.claude.hasSettings ? (cliStatus.claude.matchedAccountName ? `当前生效 ${cliStatus.claude.matchedAccountName}` : `发现未纳管配置`) : '未配置'}`;

    const pills = [{ id: 'all', name: '全部', cnt: accounts.length }].concat(
      platforms.map(p => ({ id: p.id, name: p.name, cnt: accounts.filter(a => a.modelGroup === p.id).length })).filter(x => x.cnt > 0)
    );
    $('subfilterGroupPills').innerHTML = pills.map(p => `
      <button class="tag-pill ${S.platform === p.id ? 'active' : ''}" data-open-platform="${esc(p.id)}">${esc(p.name)} ${p.cnt}</button>
    `).join('');

    const isCard = S.viewMode === 'card';
    $('btnViewCard').classList.toggle('active', isCard);
    $('btnViewList').classList.toggle('active', !isCard);

    // Exact Cockpit Empty State (Screenshot #4!) when selected platform has 0 imported accounts
    if (filtered.length === 0) {
      $('cardsGrid').classList.remove('hidden');
      $('listViewWrap').classList.add('hidden');
      const platName = pDef ? pDef.name : '任何平台';
      const guideText = pDef?.guide || '账号严格采用手动安全导入，绝不预置假账号或编造额度。所有凭据使用 AES-256-GCM 独立封装在 data/accounts/<id>/vault.enc 中。';
      const showCodexHint = (S.platform === 'codex' || S.platform === 'all') && cliStatus.codex.hasAuth;
      const showClaudeHint = (S.platform === 'claude' || S.platform === 'all') && cliStatus.claude.hasSettings;

      $('cardsGrid').style.gridTemplateColumns = '1fr';
      $('cardsGrid').innerHTML = `
        <div class="plat-guide-box">
          <div class="plat-guide-head">${ui('info', 'svg-ico-sm')} ${esc(platName)} 账号管理与安全说明</div>
          <ul class="plat-guide-list">
            <li>${esc(guideText)}</li>
            <li>账号存在判断逻辑：<strong>仅以你手动导入并保存在 <code>data/accounts/</code> 的真实加密档案为准</strong>，绝不自动伪造不存在的账号或虚拟百分比。</li>
            <li>真实额度来源：Codex OAuth 账号通过你的授权 Token 经系统代理/自定义代理直查官方实时接口（过期自动 OAuth 续签），绝不跨账号读取本地会话日志；API Key 账号通过本地网关记录真实 Token 消耗。</li>
          </ul>
        </div>
        <div class="empty-state-card">
          <img class="empty-chibi-img" src="/mita/chibi.png" alt="袖珍米塔" draggable="false" />
          <div class="empty-title">暂无账号</div>
          <div class="empty-sub">暂无 ${esc(platName)} 账号，请点击下方按钮手动安全导入。</div>
          <div class="row-gap">
            <button class="empty-cta" data-quick-import="${esc(S.platform === 'all' ? 'codex' : S.platform)}">${ui('plus', 'svg-ico-sm')} 添加账号</button>
            <button class="pill-btn" id="btnEmptyGuide">${ui('info', 'svg-ico-sm')} 新手引导</button>
          </div>
          ${showCodexHint ? `<div class="empty-detect-hint">检测到本机 <code>${esc(cliStatus.codex.dir)}\\auth.json</code>（${esc(cliStatus.codex.hint)}）<button class="btn-blue btn-sm" data-quick-cli="codex">立即安全纳管</button></div>` : ''}
          ${showClaudeHint ? `<div class="empty-detect-hint">检测到本机 <code>${esc(cliStatus.claude.dir)}\\settings.json</code><button class="btn-blue btn-sm" data-quick-cli="claude">立即安全纳管</button></div>` : ''}
        </div>
      `;
      $('footerCountText').textContent = '显示 0 - 0 条，共 0 条';
      return;
    }

    $('cardsGrid').style.gridTemplateColumns = '';
    $('cardsGrid').classList.toggle('hidden', !isCard);
    $('listViewWrap').classList.toggle('hidden', isCard);

    if (isCard) {
      const showApi = !pDef || pDef.category !== 'ide';
      const unmatchedCodexBanner = (S.platform === 'codex' || S.platform === 'all') && cliStatus.codex.hasAuth && !cliStatus.codex.matchedAccountId
        ? `<div class="alert-banner" style="grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
             <span>检测到本机 <code>${esc(cliStatus.codex.filePath || cliStatus.codex.dir)}</code> 当前实际登录为 <strong>${esc(cliStatus.codex.hint)}</strong>（尚未纳管到米塔），因此下方账号均显示为备用。</span>
             <button class="btn-blue btn-sm" data-quick-cli="codex">一键纳管当前本机账号</button>
           </div>`
        : '';
      $('cardsGrid').innerHTML = unmatchedCodexBanner + (showApi ? buildApiServiceCard() : '') + filtered.map(buildAccountCard).join('');
    } else {
      $('accountsTableBody').innerHTML = filtered.map(a => `
        <tr>
          <td>${a.isActive ? '<span class="badge-current">当前</span>' : '<span class="mini-tag">备用</span>'}</td>
          <td><strong>${esc(maskText(a.name))}</strong></td>
          <td><span class="row-gap">${brand(a.modelGroup, 16)} <code>${esc(a.modelName)}</code></span></td>
          <td><span class="badge-plan">${esc(a.planTag)}</span></td>
          <td><strong class="q-pct ${remCls(a.primaryRemainingPct)}">${a.primaryRemainingPct != null ? a.primaryRemainingPct + '%' : '--'}</strong></td>
          <td><strong class="q-pct ${remCls(a.secondaryRemainingPct)}">${a.secondaryRemainingPct != null ? a.secondaryRemainingPct + '%' : '--'}</strong></td>
          <td class="muted-small">${esc(a.credentialSource)}</td>
          <td>
            <div class="row-gap">
              <button class="icon-sq ${a.isActive ? 'play-active' : 'play-standby'}" data-switch="${esc(a.id)}" title="一键切换">${ui('play', 'svg-ico-sm')}</button>
              <button class="icon-sq" data-ping="${esc(a.id)}" title="刷新真实额度">${ui('refresh', 'svg-ico-sm')}</button>
              <button class="icon-sq" data-export-one="${esc(a.id)}" title="加密导出">${ui('upload', 'svg-ico-sm')}</button>
              <button class="icon-sq danger-sq" data-delacc="${esc(a.id)}" title="删除">${ui('trash', 'svg-ico-sm')}</button>
            </div>
          </td>
        </tr>
      `).join('');
    }
    $('footerCountText').textContent = `显示 1 - ${filtered.length} 条，共 ${filtered.length} 条`;
  }

  // =========================================================================
  // 5-TAB SECURE ADD / IMPORT ACCOUNT MODAL (Exact Screenshot 6!)
  // =========================================================================
  const OFFICIAL_PORTALS = {
    deepseek: { url: 'https://platform.deepseek.com/api_keys', label: 'DeepSeek 官方开放平台' },
    gemini: { url: 'https://aistudio.google.com/apikey', label: 'Google AI Studio 官方控制台' },
    hub: { url: 'https://openrouter.ai/keys', label: 'OpenRouter / 中转站控制台' }
  };

  function openSecureImportModal(defaultPlat = S.platform === 'all' ? 'codex' : S.platform) {
    const { platforms, cliStatus } = S.boot;
    const pDef = platforms.find(p => p.id === defaultPlat) || platforms[0];
    // ALWAYS default to 官方登录 (most frequently used tab!)
    let activeImpTab = 'official';

    const platOptions = platforms.map(p => `<option value="${esc(p.id)}" ${p.id === pDef.id ? 'selected' : ''}>${esc(p.fullName)}</option>`).join('');

    openModal(`添加 ${pDef.name} 账号`, `
      <div class="import-split-layout" id="impSplitLayout">
        <div class="import-main-pane">
          <div class="form-row-2" style="align-items:end">
            <label>目标平台<select id="impPlatSel">${platOptions}</select></label>
            <label>账号备注名（可选）<input type="text" id="impAccName" placeholder="例如：主力工作号 / 备用号 B" /></label>
          </div>

          <div class="import-tabs" id="impTabBar">
            <button class="imp-tab active" data-imptab="official">${ui('monitor', 'svg-ico-sm')} 官方登录</button>
            <button class="imp-tab" data-imptab="local">${ui('globe', 'svg-ico-sm')} 本机纳管</button>
            <button class="imp-tab" data-imptab="json">${ui('fileText', 'svg-ico-sm')} Token / JSON</button>
            <button class="imp-tab" data-imptab="apikey">${ui('key', 'svg-ico-sm')} 调用 API Key</button>
            <button class="imp-tab" data-imptab="vault">${ui('database', 'svg-ico-sm')} 加密导入</button>
          </div>

          <div class="twofa-collapsed-bar hidden" id="twofaCollapsedBar">
            <span class="muted-small">登录需要 2FA 6 位动态验证码？可随时展开内嵌的 2fa.fun 面板</span>
            <button class="pill-btn accent-pill" id="btnExpand2fa" type="button">${ui('shield', 'svg-ico-sm')} 展开 2fa.fun</button>
          </div>

          <div id="impTabBody" class="form-stack"></div>
        </div>

        <aside class="twofa-side-panel" id="twofaSidePanel">
          <div class="twofa-head">
            <div class="twofa-title-wrap">
              ${ui('shield', 'svg-ico-sm')}
              <span>2FA 验证码助手</span>
              <span class="mini-tag">2fa.fun</span>
            </div>
            <div class="row-gap" style="gap:4px">
              <button class="twofa-mini-btn" id="btnReload2fa" type="button" title="重新加载 2fa.fun">${ui('refresh', 'svg-ico-sm')}</button>
              <button class="twofa-mini-btn" id="btnPopout2fa" type="button" title="在默认浏览器中打开 https://2fa.fun/">${ui('globe', 'svg-ico-sm')}</button>
              <button class="twofa-mini-btn" id="btnCollapse2fa" type="button" title="收起 2FA 侧栏">✕</button>
            </div>
          </div>

          <div class="twofa-mode-bar">
            <button class="twofa-mode-tab active" data-twofamode="web" type="button">2fa.fun 在线界面</button>
            <button class="twofa-mode-tab" data-twofamode="offline" type="button">本地离线算码 (备用)</button>
          </div>

          <div class="twofa-web-wrap" id="twofaWebWrap">
            <iframe
              id="twofaIframe"
              class="twofa-iframe"
              src="https://2fa.fun/"
              title="2FA.FUN 在线 2FA 验证码生成器"
              loading="eager"
              allow="clipboard-read; clipboard-write"
              referrerpolicy="no-referrer"
            ></iframe>
          </div>

          <div class="twofa-offline-wrap hidden" id="twofaOfflineWrap">
            <div class="muted-small">纯浏览器本地计算 RFC 6238 动态 6 位验证码（离线可用，不上传密钥）。</div>
            <label>粘贴 2FA 密钥（Base32 或 otpauth:// 链接）
              <input type="text" id="twofaOfflineSecret" placeholder="例如：JBSWY3DPEHPK3PXP" autocomplete="off" />
            </label>
            <div class="twofa-code-card">
              <div class="twofa-code-val" id="twofaOfflineCode">------</div>
              <div class="twofa-code-meta">
                <span id="twofaOfflineCountdown">请输入有效 2FA 密钥</span>
                <button class="btn-blue btn-sm" id="btnCopyOffline2fa" type="button" disabled>复制验证码</button>
              </div>
              <div class="q-track"><div class="q-fill ok" id="twofaOfflineBar" style="width:0%"></div></div>
            </div>
          </div>
        </aside>
      </div>
    `, [], 'split');

    // Bind 2FA side panel controls (persists across left-side tab/platform switches!)
    let twofaMode = 'web';
    let lastOfflineCode = '';
    const setTwofaOpen = (open) => {
      $('twofaSidePanel')?.classList.toggle('hidden', !open);
      $('twofaCollapsedBar')?.classList.toggle('hidden', open);
      $('modalCard')?.classList.toggle('with-2fa', open);
      $('modalCard')?.classList.toggle('wide', !open);
    };
    const updateOfflineTotpUi = async () => {
      const inp = $('twofaOfflineSecret');
      if (!inp) return;
      const res = await computeOfflineTotp(inp.value).catch(() => null);
      if (!res) {
        lastOfflineCode = '';
        if ($('twofaOfflineCode')) $('twofaOfflineCode').textContent = '------';
        if ($('twofaOfflineCountdown')) $('twofaOfflineCountdown').textContent = inp.value.trim() ? '密钥格式无效（需 Base32 字符）' : '请输入有效 2FA 密钥';
        if ($('twofaOfflineBar')) $('twofaOfflineBar').style.width = '0%';
        if ($('btnCopyOffline2fa')) $('btnCopyOffline2fa').disabled = true;
        return;
      }
      lastOfflineCode = res.code;
      $('twofaOfflineCode').textContent = `${res.code.slice(0, 3)} ${res.code.slice(3)}`;
      $('twofaOfflineCountdown').textContent = `${res.remainSec} 秒后刷新`;
      const pct = Math.round((res.remainSec / res.stepSec) * 100);
      const bar = $('twofaOfflineBar');
      bar.style.width = `${pct}%`;
      bar.className = `q-fill ${res.remainSec <= 6 ? 'low' : res.remainSec <= 12 ? 'mid' : 'ok'}`;
      $('btnCopyOffline2fa').disabled = false;
    };

    $('btnCollapse2fa').onclick = () => setTwofaOpen(false);
    $('btnExpand2fa').onclick = () => setTwofaOpen(true);
    $('btnReload2fa').onclick = () => {
      const f = $('twofaIframe');
      if (f) { f.src = 'https://2fa.fun/'; toast('正在重新加载 2fa.fun...', 'info'); }
    };
    $('btnPopout2fa').onclick = () => {
      api('/api/open-url', { method: 'POST', body: { url: 'https://2fa.fun/', privateMode: false } })
        .catch(err => toast(err.message, 'err'));
    };
    document.querySelectorAll('.twofa-mode-tab').forEach(btn => {
      btn.onclick = () => {
        twofaMode = btn.dataset.twofamode;
        document.querySelectorAll('.twofa-mode-tab').forEach(b => b.classList.toggle('active', b.dataset.twofamode === twofaMode));
        $('twofaWebWrap').classList.toggle('hidden', twofaMode !== 'web');
        $('twofaOfflineWrap').classList.toggle('hidden', twofaMode !== 'offline');
        if (twofaMode === 'offline') updateOfflineTotpUi();
      };
    });
    $('twofaOfflineSecret').oninput = () => updateOfflineTotpUi();
    $('btnCopyOffline2fa').onclick = async () => {
      if (!lastOfflineCode) return;
      await navigator.clipboard.writeText(lastOfflineCode);
      toast(`已复制 2FA 验证码：${lastOfflineCode}`, 'ok');
    };
    if (S.twofaTimer) clearInterval(S.twofaTimer);
    S.twofaTimer = setInterval(() => {
      if (twofaMode === 'offline' && $('twofaOfflineSecret')?.value.trim()) {
        updateOfflineTotpUi();
      }
    }, 1000);

    const markJustImported = (accId, platId) => {
      if (!accId) return;
      S.justImportedId = accId;
      if (platId) showAccountsPage(platId, 'grid');
      setTimeout(() => {
        if (S.justImportedId === accId) {
          S.justImportedId = null;
          renderCurrentPage();
        }
      }, 4000);
    };

    const renderLoginSuccessPanel = (importedAcc, curP, summaryMsg = '') => {
      updateModalLockBadge('done');
      window.dispatchEvent(new CustomEvent('mita:account-switched', { detail: { id: importedAcc?.id } }));
      const acc = importedAcc || {};
      const isUpd = Boolean(acc.wasUpdated);
      const hasPrimary = typeof acc.primaryRemainingPct === 'number';
      const hasSecondary = typeof acc.secondaryRemainingPct === 'number';
      const quotaPreviewHtml = (hasPrimary || hasSecondary) ? `
        <div class="login-success-quotas">
          ${hasPrimary ? `<span class="mini-tag">5h 剩余：<strong class="q-pct ${remCls(acc.primaryRemainingPct)}">${acc.primaryRemainingPct}%</strong></span>` : ''}
          ${hasSecondary ? `<span class="mini-tag">Weekly 剩余：<strong class="q-pct ${remCls(acc.secondaryRemainingPct)}">${acc.secondaryRemainingPct}%</strong></span>` : ''}
          ${acc.subscriptionUntil ? `<span class="mini-tag">${esc(fmtSubDays(acc.subscriptionUntil))}</span>` : ''}
        </div>
      ` : `<div class="muted-small" style="margin-top:6px">凭据已加密保存，返回列表可随时点击 ↻ 查询官方实时额度。</div>`;

      const statusExplain = acc.diskVerified
        ? '本机 CLI 认证文件已与此账号一致（当前正在生效）'
        : (acc.accountType === 'cli_codex' || acc.accountType === 'cli_claude')
          ? '已安全保存为备用账号，未改动你本机当前正在使用的账号（如需启用请点击下方「立即切换」）'
          : '已安全加密封装入库';

      $('impTabBody').innerHTML = `
        <div class="login-success-panel">
          <div class="login-success-hero">
            <div class="login-success-check">✓</div>
            <div>
              <div class="login-success-title">${isUpd ? '官方登录成功 · 已更新现有账号凭据' : '官方登录成功 · 新账号已安全入库'}</div>
              <div class="muted-small">${esc(summaryMsg || statusExplain)}</div>
            </div>
          </div>

          <div class="login-success-acc-card">
            <div class="login-success-acc-top">
              <div class="row-gap">
                ${brand(acc.modelGroup || curP.id, 24)}
                <div>
                  <div class="login-success-acc-name">${esc(acc.name || `${curP.name} 账号`)}</div>
                  <div class="muted-small">${esc(acc.emailOrLabel || curP.fullName)} · ${esc(acc.authMode || '官方隔离登录')}</div>
                </div>
              </div>
              <div class="row-gap" style="gap:5px">
                ${acc.diskVerified ? '<span class="badge-current">本机生效</span>' : '<span class="mini-tag">备用（未自动切换）</span>'}
                <span class="badge-plan">${esc(acc.planTag || curP.defaultPlan)}</span>
              </div>
            </div>
            ${quotaPreviewHtml}
            <div class="cp-enc-line" style="margin-top:8px">
              <span class="cp-enc-left">${ui('lock', 'svg-ico-sm')} ${esc(statusExplain)}</span>
              <span class="muted-small">${esc(acc.modelName || curP.defaultModel)}</span>
            </div>
          </div>

          <div class="login-success-actions">
            ${acc.id && !acc.diskVerified ? `<button class="grad-cta-btn" id="btnSuccSwitchNow" type="button">${ui('play', 'svg-ico-sm')} 立即切换为本机当前生效账号并关闭</button>` : ''}
            <div class="row-gap" style="width:100%;justify-content:space-between">
              <button class="pill-btn accent-pill" id="btnSuccAddNext" type="button" style="flex:1;justify-content:center">${ui('plus', 'svg-ico-sm')} 继续登录下一个账号</button>
              <button class="pill-btn" id="btnSuccDoneClose" type="button" style="flex:1;justify-content:center">完成并查看账号列表</button>
            </div>
          </div>
        </div>
      `;

      const swBtn = $('btnSuccSwitchNow');
      if (swBtn && acc.id) {
        swBtn.onclick = async () => {
          swBtn.disabled = true;
          swBtn.textContent = '正在切换并同步本机 CLI...';
          closeModal(true);
          await doSwitch(acc.id);
          markJustImported(acc.id, acc.modelGroup || curP.id);
        };
      }
      const nextBtn = $('btnSuccAddNext');
      if (nextBtn) {
        nextBtn.onclick = () => {
          if ($('impAccName')) $('impAccName').value = '';
          updateModalLockBadge();
          renderImpTab('official');
        };
      }
      const doneBtn = $('btnSuccDoneClose');
      if (doneBtn) {
        doneBtn.onclick = () => {
          closeModal(true);
          markJustImported(acc.id, acc.modelGroup || curP.id);
        };
      }
    };

    function renderImpTab(tab) {
      activeImpTab = tab;
      const curPlatId = $('impPlatSel').value;
      const curP = platforms.find(p => p.id === curPlatId) || platforms[0];
      $('modalTitle').textContent = `添加 ${curP.name} 账号`;
      document.querySelectorAll('.imp-tab').forEach(b => b.classList.toggle('active', b.dataset.imptab === tab));

      if (tab === 'official') {
        const dbInfo = S.boot?.defaultBrowser || {};
        const privLabel = dbInfo.supportsPrivateMode
          ? `默认使用系统默认浏览器隐私模式打开（${dbInfo.name} · ${dbInfo.privateArgs.join(' ')}，多账号防串号）`
          : '默认使用系统默认浏览器隐私/无痕模式打开（多账号防串号）';

        if (!curP.supportsOfficialLogin) {
          const portal = OFFICIAL_PORTALS[curP.id] || { url: curP.defaultBaseUrl || 'https://openrouter.ai/keys', label: `${curP.name} 官方控制台` };
          $('impTabBody').innerHTML = `
            <div class="muted-small">由官方网页控制台在默认浏览器隐私窗口完成登录并签发凭据，不与主浏览器已有账号串号，米塔驾驶舱永不触碰账号密码。</div>
            <div class="step-list">
              <div class="step-row done"><span class="step-num">1</span><span>目标平台：${esc(curP.fullName)}（默认模型 <code>${esc(curP.defaultModel)}</code>）</span></div>
              <div class="step-row active"><span class="step-num">2</span><span>点击下方按钮在默认浏览器<strong>隐私窗口</strong>打开 <strong>${esc(portal.label)}</strong> 完成官方登录</span></div>
              <div class="step-row"><span class="step-num">3</span><span>在官方页面创建或复制你的官方 API Key 并粘贴到下方</span></div>
              <div class="step-row"><span class="step-num">4</span><span>米塔驾驶舱自动校验并 AES-256-GCM 加密封装至 <code>data/accounts/&lt;id&gt;/vault.enc</code></span></div>
            </div>
            <label class="chk-plain"><input type="checkbox" id="impUsePrivateBrowser" checked /> ${esc(privLabel)}</label>
            <button class="grad-cta-btn" id="btnOpenWebPortal">${ui('globe')} 隐私窗口打开 ${esc(portal.label)} 并登录</button>
            <div class="form-row-2" style="align-items:end;margin-top:4px">
              <label>粘贴官方签发的 API Key<input type="password" id="impWebKey" placeholder="sk-..." /></label>
              <button class="btn-blue" id="btnSaveWebOfficial" style="height:36px">${ui('lock', 'svg-ico-sm')} 加密保存入库</button>
            </div>
            <div class="muted-small">说明：该平台为官方 API 控制台模式；如需自定义 Base URL 或套餐徽标，可切换到上方“调用 API Key”标签。</div>
          `;
          $('btnOpenWebPortal').onclick = async () => {
            try {
              const usePriv = $('impUsePrivateBrowser').checked;
              const r = await api('/api/open-url', { method: 'POST', body: { url: portal.url, privateMode: usePriv } });
              const modeTxt = r.launch?.privateMode ? `${r.launch.browserName} 隐私模式` : '默认浏览器';
              toast(`已在 ${modeTxt} 打开 ${portal.label}`, 'ok');
            } catch (err) { toast(err.message, 'err'); }
          };
          $('btnSaveWebOfficial').onclick = async () => {
            const key = ($('impWebKey').value || '').trim();
            if (!key) return toast('请先粘贴官方控制台签发的 API Key', 'err');
            try {
              const r = await api('/api/accounts', {
                method: 'POST',
                body: {
                  modelGroup: curPlatId,
                  name: $('impAccName').value || `${curP.name} 官方账号`,
                  modelName: curP.defaultModel,
                  planTag: curP.defaultPlan,
                  baseUrl: curP.defaultBaseUrl,
                  apiKey: key,
                  authMode: '官方控制台 Key',
                  notes: `通过 ${portal.label} 官方流程导入`
                }
              });
              await refreshBootstrap(true);
              renderLoginSuccessPanel(r.item, curP, `已通过 ${portal.label} 官方流程加密保存账号「${r.item.name}」。`);
              toast(`登录成功：${r.item.name} 已加密保存入库`, 'ok');
            } catch (err) { toast(err.message, 'err'); }
          };
          return;
        }
        $('impTabBody').innerHTML = `
          <div class="muted-small">由官方客户端在临时隔离目录启动授权，默认通过<strong>默认浏览器的隐私/无痕模式</strong>打开登录页，防止与主浏览器已登录账号串号；导入完成后立即加密落盘并安全擦除临时目录。</div>
          <div class="step-list" id="officialSteps">
            <div class="step-row"><span class="step-num">1</span><span>准备临时隔离配置目录（data/tmp-login/）</span></div>
            <div class="step-row"><span class="step-num">2</span><span>启动官方 ${esc(curP.name)} 隔离授权并用默认浏览器隐私模式打开登录页</span></div>
            <div class="step-row"><span class="step-num">3</span><span>等待你在隐私浏览器窗口中完成登录授权</span></div>
            <div class="step-row"><span class="step-num">4</span><span>关闭临时客户端会话</span></div>
            <div class="step-row"><span class="step-num">5</span><span>校验并 AES-256-GCM 加密写入独立账号目录</span></div>
            <div class="step-row"><span class="step-num">6</span><span>安全覆写擦除并清理临时配置目录</span></div>
          </div>
          <label class="chk-plain"><input type="checkbox" id="impUsePrivateBrowser" checked /> ${esc(privLabel)}</label>
          <button class="grad-cta-btn" id="btnStartOfficialLogin">${ui('monitor')} 使用默认浏览器隐私模式登录</button>
          <div class="row-gap hidden" id="officialAuthUrlRow" style="justify-content:space-between;flex-wrap:wrap">
            <div class="row-gap">
              <button class="pill-btn accent-pill" id="btnReopenPrivateAuth">${ui('globe', 'svg-ico-sm')} 重新在隐私窗口打开授权页</button>
              <button class="pill-btn" id="btnCopyAuthUrl">${ui('copy', 'svg-ico-sm')} 复制官方授权链接</button>
            </div>
            <button class="pill-btn danger-pill" id="btnCancelOfficialLogin" type="button">取消本次登录</button>
          </div>
          <div class="muted-small" id="officialLoginHint">成功导入后会安全覆写并清理临时配置与运行目录；导入失败时保留供排查重试。默认实例和多开实例完全不受影响。</div>
        `;
        $('btnStartOfficialLogin').onclick = async () => {
          $('btnStartOfficialLogin').disabled = true;
          const usePriv = $('impUsePrivateBrowser').checked;
          try {
            const r = await api('/api/import/official-login', {
              method: 'POST',
              body: { platformId: curPlatId, name: $('impAccName').value, privateBrowser: usePriv }
            });
            S.activeLoginSessionId = r.session.id;
            updateModalLockBadge();
            const row = $('officialAuthUrlRow');
            if (row) row.classList.remove('hidden');
            const cancelBtn = $('btnCancelOfficialLogin');
            if (cancelBtn) {
              cancelBtn.onclick = async () => {
                if (!S.activeLoginSessionId) return;
                const sid = S.activeLoginSessionId;
                S.activeLoginSessionId = null;
                if (S.loginPollTimer) { clearInterval(S.loginPollTimer); S.loginPollTimer = null; }
                updateModalLockBadge();
                try { await api(`/api/import/official-login/${encodeURIComponent(sid)}/cancel`, { method: 'POST', body: {} }); } catch {}
                if ($('btnStartOfficialLogin')) $('btnStartOfficialLogin').disabled = false;
                if ($('officialLoginHint')) $('officialLoginHint').textContent = '已手动取消本次登录并释放本地回调端口，可随时重新登录。';
                toast('已取消本次官方登录', 'info');
              };
            }
            const updateStepsUi = sess => {
              $('officialSteps').innerHTML = sess.steps.map(s => `
                <div class="step-row ${s.status}">
                  <span class="step-num">${s.status === 'done' ? '✓' : s.id}</span>
                  <span>${esc(s.title)}</span>
                </div>
              `).join('');
              $('officialLoginHint').textContent = sess.message || '';
              if (sess.authUrl) {
                const urlRow = $('officialAuthUrlRow');
                if (urlRow) {
                  urlRow.classList.remove('hidden');
                  $('btnReopenPrivateAuth').onclick = () =>
                    api('/api/open-url', { method: 'POST', body: { url: sess.authUrl, privateMode: $('impUsePrivateBrowser')?.checked !== false } })
                      .then(() => toast('已重新在隐私窗口打开授权页', 'ok'))
                      .catch(e => toast(e.message, 'err'));
                  $('btnCopyAuthUrl').onclick = () =>
                    navigator.clipboard.writeText(sess.authUrl).then(() => toast('已复制官方授权链接，可粘贴到任意隐私窗口', 'ok'));
                }
              }
            };
            updateStepsUi(r.session);
            if (r.session.status === 'done') {
              S.activeLoginSessionId = null;
              await refreshBootstrap(true);
              renderLoginSuccessPanel(r.session.importedAccount, curP, r.session.message);
              toast(`登录成功：${r.session.importedAccount?.name || curP.name} 已安全加密入库`, 'ok');
              return;
            }
            if (r.session.status === 'error') {
              S.activeLoginSessionId = null;
              updateModalLockBadge();
              $('btnStartOfficialLogin').disabled = false;
              return toast(r.session.error, 'err');
            }
            S.loginPollTimer = setInterval(async () => {
              try {
                const pr = await api(`/api/import/official-login/${encodeURIComponent(r.session.id)}`);
                updateStepsUi(pr.session);
                if (pr.session.status === 'done') {
                  clearInterval(S.loginPollTimer); S.loginPollTimer = null; S.activeLoginSessionId = null;
                  await refreshBootstrap(true);
                  renderLoginSuccessPanel(pr.session.importedAccount, curP, pr.session.message);
                  toast(`登录成功：${pr.session.importedAccount?.name || curP.name} 已加密入库！`, 'ok');
                } else if (pr.session.status === 'error' || pr.session.status === 'cancelled') {
                  clearInterval(S.loginPollTimer); S.loginPollTimer = null; S.activeLoginSessionId = null;
                  updateModalLockBadge();
                  $('btnStartOfficialLogin').disabled = false;
                  if (pr.session.error) toast(pr.session.error, 'err');
                }
              } catch {}
            }, 700);
          } catch (err) {
            S.activeLoginSessionId = null;
            updateModalLockBadge();
            $('btnStartOfficialLogin').disabled = false;
            toast(err.message, 'err');
          }
        };
      } else if (tab === 'local') {
        $('impTabBody').innerHTML = `
          <div class="muted-small">安全读取本机已有的官方 CLI 配置文件，校验去重后 AES-256-GCM 加密封装至独立账号目录，绝不向页面或日志回显明文凭据。</div>
          <div class="cp-enc-line" style="flex-direction:column;align-items:flex-start;gap:6px">
            <div><strong>Codex CLI：</strong>${cliStatus.codex.hasAuth ? `已发现 <code>${esc(cliStatus.codex.dir)}</code> (${esc(cliStatus.codex.hint)})` : `未检测到 auth.json (${esc(cliStatus.codex.dir)})`}</div>
            <div><strong>Claude CLI：</strong>${cliStatus.claude.hasSettings ? `已发现 <code>${esc(cliStatus.claude.dir)}</code> (${esc(cliStatus.claude.hint)})` : `未检测到 settings.json`}</div>
          </div>
          <div class="row-gap">
            <button class="btn-blue" id="btnDoCliCodex">加密纳管本机 Codex</button>
            <button class="pill-btn accent-pill" id="btnDoCliClaude">加密纳管本机 Claude</button>
          </div>
        `;
        $('btnDoCliCodex').onclick = async () => {
          try {
            const r = await api('/api/import/cli', { method: 'POST', body: { kind: 'codex', name: $('impAccName').value } });
            await refreshBootstrap(true);
            renderLoginSuccessPanel(r.item, platforms.find(p => p.id === 'codex') || curP, r.item.wasUpdated ? `已同步刷新现有 Codex 账号「${r.item.name}」。` : `已安全纳管本机 Codex 账号「${r.item.name}」。`);
            toast(r.item.wasUpdated ? `已刷新同步现有 Codex 账号：${r.item.name}` : `已加密纳管：${r.item.name}`, 'ok');
          } catch (err) { toast(err.message, 'err'); }
        };
        $('btnDoCliClaude').onclick = async () => {
          try {
            const r = await api('/api/import/cli', { method: 'POST', body: { kind: 'claude', name: $('impAccName').value } });
            await refreshBootstrap(true);
            renderLoginSuccessPanel(r.item, platforms.find(p => p.id === 'claude') || curP, r.item.wasUpdated ? `已同步刷新现有 Claude 账号「${r.item.name}」。` : `已安全纳管本机 Claude 账号「${r.item.name}」。`);
            toast(r.item.wasUpdated ? `已刷新同步现有 Claude 账号：${r.item.name}` : `已加密纳管：${r.item.name}`, 'ok');
          } catch (err) { toast(err.message, 'err'); }
        };
      } else if (tab === 'json') {
        $('impTabBody').innerHTML = `
          <div class="muted-small">严格 Schema 校验 + 防原型污染解析 + SHA-256 指纹去重；粘贴官方 <code>auth.json</code> 或标准凭据 JSON，立即加密存入独立账号文件夹。</div>
          <label>凭据 JSON 内容<textarea id="impJsonText" rows="6" placeholder='{"OPENAI_API_KEY":"sk-..."} 或 {"apiKey":"sk-...","baseUrl":"https://...","model":"..."}'></textarea></label>
          <div class="form-row-2">
            <label>套餐徽标<input type="text" id="impJsonPlan" value="${esc(curP.defaultPlan)}" maxlength="10" /></label>
            <label class="chk-plain" style="align-self:end;padding-bottom:6px"><input type="checkbox" id="impJsonAllowDup" /> 允许重复指纹导入</label>
          </div>
          <button class="grad-cta-btn" id="btnDoJsonImport">${ui('lock')} 校验并加密导入</button>
        `;
        $('btnDoJsonImport').onclick = async () => {
          try {
            const r = await api('/api/import/json', {
              method: 'POST',
              body: {
                modelGroup: curPlatId,
                name: $('impAccName').value,
                jsonText: $('impJsonText').value,
                planTag: $('impJsonPlan').value,
                allowDuplicate: $('impJsonAllowDup').checked
              }
            });
            await refreshBootstrap(true);
            renderLoginSuccessPanel(r.item, curP, `已通过 Schema 安全校验并加密导入「${r.item.name}」。`);
            toast(`已通过安全校验并导入：${r.item.name}`, 'ok');
          } catch (err) { toast(err.message, 'err'); }
        };
      } else if (tab === 'apikey') {
        $('impTabBody').innerHTML = `
          <div class="form-row-2">
            <label>默认模型名<input type="text" id="impAkModel" value="${esc(curP.defaultModel)}" /></label>
            <label>套餐徽标<input type="text" id="impAkPlan" value="${esc(curP.defaultPlan)}" maxlength="10" /></label>
          </div>
          <label>API Base URL<input type="text" id="impAkUrl" value="${esc(curP.defaultBaseUrl)}" /></label>
          <label>API Key（AES-256-GCM 加密写入 vault.enc，页面不回显明文）<input type="password" id="impAkKey" placeholder="sk-..." /></label>
          <div class="form-row-2">
            <label>周期预算上限<input type="number" id="impAkLimit" value="1000000" min="1" /></label>
            <label>重置周期<select id="impAkWin"><option value="daily">Daily</option><option value="weekly" selected>Weekly</option><option value="monthly">Monthly</option></select></label>
          </div>
          <button class="grad-cta-btn" id="btnDoAkImport">${ui('key')} 加密保存此 API Key 账号</button>
        `;
        $('btnDoAkImport').onclick = async () => {
          try {
            const r = await api('/api/accounts', {
              method: 'POST',
              body: {
                modelGroup: curPlatId,
                name: $('impAccName').value || `${curP.name} 新账号`,
                modelName: $('impAkModel').value,
                planTag: $('impAkPlan').value,
                baseUrl: $('impAkUrl').value,
                apiKey: $('impAkKey').value,
                quotaLimit: Number($('impAkLimit').value) || 1000000,
                windowType: $('impAkWin').value
              }
            });
            await refreshBootstrap(true);
            renderLoginSuccessPanel(r.item, curP, `已使用 AES-256-GCM 加密保存 API Key 账号「${r.item.name}」。`);
            toast(`已加密封装账号：${r.item.name}`, 'ok');
          } catch (err) { toast(err.message, 'err'); }
        };
      } else if (tab === 'vault') {
        $('impTabBody').innerHTML = `
          <div class="muted-small">导入由米塔驾驶舱导出的 <code>.mita-vault</code> 口令加密包（PBKDF2-SHA256 20万次迭代 + AES-256-GCM 完整性防篡改校验）。</div>
          <label>选择或粘贴加密包 JSON<textarea id="impVaultText" rows="5" placeholder='{"format":"mita-cockpit-encrypted-bundle",...}'></textarea></label>
          <label>解密口令<input type="password" id="impVaultPass" placeholder="输入导出时设置的口令" /></label>
          <button class="grad-cta-btn" id="btnDoVaultImport">${ui('database')} 解密校验并批量导入</button>
        `;
        $('btnDoVaultImport').onclick = async () => {
          try {
            const r = await api('/api/import/vault-bundle', {
              method: 'POST',
              body: { bundleText: $('impVaultText').value, passphrase: $('impVaultPass').value }
            });
            closeModal(); await refreshBootstrap(true);
            toast(`解密导入完成：成功 ${r.result.importedCount} 个，跳过重复 ${r.result.skippedCount} 个`, 'ok');
          } catch (err) { toast(err.message, 'err'); }
        };
      }
    }

    let lastSelectedPlat = pDef.id;
    $('impPlatSel').onchange = () => {
      if (S.activeLoginSessionId) {
        $('impPlatSel').value = lastSelectedPlat;
        return toast('官方登录授权正在进行中，请先完成或点击「取消本次登录」后再切换平台', 'info');
      }
      lastSelectedPlat = $('impPlatSel').value;
      renderImpTab(activeImpTab);
    };
    $('impTabBar').onclick = e => {
      const b = e.target.closest('[data-imptab]');
      if (!b) return;
      if (S.activeLoginSessionId && b.dataset.imptab !== activeImpTab) {
        return toast('官方登录授权正在进行中，请先完成或点击「取消本次登录」后再切换方式', 'info');
      }
      renderImpTab(b.dataset.imptab);
    };
    renderImpTab(activeImpTab);
  }

  function openEncryptedExportModal(accountIds = []) {
    const label = accountIds.length === 1 ? '单账号加密导出' : '批量账号加密导出';
    openModal(`${label} (.mita-vault)`, `
      <div class="muted-small">使用 PBKDF2-HMAC-SHA256（200,000 次迭代）+ AES-256-GCM 认证加密封装所选账号元数据与凭据，迁移备份安全无明文。</div>
      <label>设置加密口令（至少 6 位）<input type="password" id="expPass1" placeholder="输入强口令..." /></label>
      <label>确认加密口令<input type="password" id="expPass2" placeholder="再次输入..." /></label>
    `, [
      { label: '取消', onClick: closeModal },
      {
        label: '生成并下载 .mita-vault',
        className: 'btn-blue btn-sm',
        onClick: async () => {
          const p1 = $('expPass1').value;
          if (!p1 || p1.length < 6) return toast('加密口令至少 6 位', 'err');
          if (p1 !== $('expPass2').value) return toast('两次输入的口令不一致', 'err');
          try {
            const r = await api('/api/export/vault-bundle', { method: 'POST', body: { accountIds, passphrase: p1 } });
            const blob = new Blob([JSON.stringify(r.bundle, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = accountIds.length === 1 ? `${accountIds[0]}.mita-vault.json` : `mita-accounts-backup.mita-vault.json`;
            a.click();
            URL.revokeObjectURL(a.href);
            closeModal();
            toast('AES-256-GCM 加密账号包已导出下载', 'ok');
          } catch (err) { toast(err.message, 'err'); }
        }
      }
    ]);
  }

  function openEditAccountModal(acc) {
    openModal(`编辑账号：${acc.name}`, `
      <div class="form-row-2">
        <label>账号名称<input type="text" id="edName" value="${esc(acc.name)}" /></label>
        <label>套餐徽标<input type="text" id="edPlan" value="${esc(acc.planTag)}" maxlength="10" /></label>
      </div>
      <div class="form-row-2">
        <label>默认模型<input type="text" id="edModel" value="${esc(acc.modelName)}" /></label>
        <label>优先级（越小越优先）<input type="number" id="edPrio" value="${acc.priority || 1}" min="1" max="99" /></label>
      </div>
      <label>Base URL<input type="text" id="edUrl" value="${esc(acc.baseUrl || '')}" /></label>
      <label>更新 API Key（留空保持原加密凭据不变）<input type="password" id="edKey" placeholder="留空不修改" /></label>
      <label>备注<input type="text" id="edNotes" value="${esc(acc.notes || '')}" /></label>
      <label class="chk-plain"><input type="checkbox" id="edSyncCli" ${acc.syncCliOnSwitch ? 'checked' : ''} /> 切号时同步写入本机 CLI 官方配置</label>
    `, [
      { label: '取消', onClick: closeModal },
      {
        label: '保存修改',
        className: 'btn-blue btn-sm',
        onClick: async () => {
          try {
            await api(`/api/accounts/${encodeURIComponent(acc.id)}`, {
              method: 'PUT',
              body: {
                name: $('edName').value,
                planTag: $('edPlan').value,
                modelName: $('edModel').value,
                priority: Number($('edPrio').value) || 1,
                baseUrl: $('edUrl').value,
                apiKey: $('edKey').value,
                notes: $('edNotes').value,
                syncCliOnSwitch: $('edSyncCli').checked
              }
            });
            closeModal(); await refreshBootstrap(true); toast('账号设置已更新', 'ok');
          } catch (err) { toast(err.message, 'err'); }
        }
      }
    ]);
  }

  function openAccountInfoModal(acc) {
    const vs = S.boot?.vaultSecurity || { algorithm: 'AES-256-GCM', keyProtection: 'Pure-Node 本机用户绑定加密' };
    openModal(`账号安全封装档案`, `
      <div class="form-stack">
        <div><strong>账号名称：</strong>${esc(acc.name)} <span class="badge-plan">${esc(acc.planTag)}</span></div>
        <div><strong>独立封装目录：</strong><code>${esc(acc.accountDir)}</code></div>
        <div><strong>加密状态：</strong>${acc.encryptedAtRest ? `✅ ${esc(vs.algorithm)} 密文存储（vault.enc · ${esc(vs.keyProtection)}）` : '尚未写入凭据文件'}</div>
        <div><strong>规范身份标识：</strong><code>${esc(acc.canonicalIdentity || '无')}</code></div>
        <div><strong>凭据去重指纹：</strong><code>${esc(acc.credentialFingerprint || '无')}</code></div>
        <div><strong>切换次数：</strong>${acc.switchCount || 0} 次 · 最近切换：${fmtShortTime(acc.lastSwitchedAt)}</div>
        ${acc.notes ? `<div><strong>备注：</strong>${esc(acc.notes)}</div>` : ''}
      </div>
    `, [
      { label: '打开该账号封装目录', onClick: () => api('/api/open-path', { method: 'POST', body: { path: acc.accountDir } }) },
      { label: '关闭', className: 'btn-blue btn-sm', onClick: closeModal }
    ]);
  }

  function openLayoutModal() {
    const { platforms, settings } = S.boot;
    const vis = new Set(settings.visiblePlatforms || []);
    openModal('平台布局设置（自定义仪表盘显示的厂商）', `
      <div class="muted-small">勾选需要在仪表盘统计磁贴中显示的平台：</div>
      <div class="layout-grid" id="layoutChecks">
        ${platforms.map(p => `
          <label class="layout-opt">
            <input type="checkbox" value="${esc(p.id)}" ${vis.has(p.id) ? 'checked' : ''} style="width:auto" />
            ${brand(p.id, 18)}
            <span>${esc(p.name)}</span>
          </label>
        `).join('')}
      </div>
    `, [
      { label: '取消', onClick: closeModal },
      {
        label: '保存布局',
        className: 'btn-blue btn-sm',
        onClick: async () => {
          const checked = [...document.querySelectorAll('#layoutChecks input:checked')].map(el => el.value);
          await api('/api/settings/layout', { method: 'PUT', body: { visiblePlatforms: checked } });
          closeModal(); await refreshBootstrap(true); toast('仪表盘平台布局已保存', 'ok');
        }
      }
    ]);
  }

  function openHistoryModal() {
    const hist = S.boot.switchHistory || [];
    const html = hist.length === 0
      ? '<div class="muted-small">尚无切号记录。</div>'
      : `<div class="history-stack">${hist.slice(0, 20).map(h => `
          <div class="hist-row">
            <div><span class="mini-tag">${esc(h.modelGroup)}</span> <strong>${esc(h.fromName)}</strong> → <strong style="color:var(--green)">${esc(h.toName)}</strong> ${h.cliSynced ? '<span class="mini-tag">CLI已同步</span>' : ''}</div>
            <span class="muted-small">${fmtShortTime(h.ts)}</span>
          </div>
        `).join('')}</div>`;
    openModal('最近切号审计日志', html, [{ label: '关闭', className: 'btn-blue btn-sm', onClick: closeModal }], true);
  }

  async function openUpdateModal(triggerFreshCheck = false) {
    let st = S.boot.updateStatus;
    if (triggerFreshCheck) {
      openModal('软件更新中心', `<div class="muted-small" style="padding:18px;text-align:center">正在连接更新源检查最新版本（3.5s 超时保护）...</div>`, [{ label: '关闭', onClick: closeModal }], true);
      try {
        const r = await api('/api/update/check', { method: 'POST' });
        st = r.status;
        S.boot.updateStatus = st;
        renderUpdateIndicators();
      } catch (err) {
        toast('检查更新失败：' + err.message, 'err');
      }
    }
    if (!st) return;
    const m = st.manifest || {};
    const notes = Array.isArray(m.releaseNotes) && m.releaseNotes.length
      ? `<ul class="upd-notes-list">${m.releaseNotes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`
      : '<div class="muted-small">暂无更新说明。</div>';
    const srcLabel = st.source === 'remote' ? '远端双源清单' : st.source === 'cache' ? '本地缓存' : '内置版本清单';

    openModal('米塔驾驶舱 · 软件更新中心', `
      <div class="upd-hero">
        <div>
          <div class="muted-small">当前版本 / 最新版本</div>
          <div class="upd-ver-big">v${esc(st.currentVersion)} ${st.hasUpdate ? `→ <span style="color:var(--blue)">v${esc(st.latestVersion)}</span>` : '<span class="badge-current" style="vertical-align:middle">已是最新</span>'}</div>
        </div>
        <div style="text-align:right">
          <span class="mini-tag">${esc(srcLabel)}</span>
          <div class="muted-small" style="margin-top:4px">发布日期：${esc(m.publishedAt || '-')}</div>
        </div>
      </div>

      ${st.remoteNote ? `<div class="muted-small">${esc(st.remoteNote)}</div>` : ''}

      <div class="cp-enc-line">
        <span class="cp-enc-left">${ui('shield', 'svg-ico-sm')} 零攻击性升级保障：只读 HTTPS 版本核对 · 通过标准安装包覆盖升级将自动保留 data/ 加密账号库</span>
      </div>

      <div>
        <div style="font-weight:800;font-size:13px;margin-bottom:6px">版本更新内容（v${esc(st.latestVersion)}）</div>
        ${notes}
      </div>

      ${m.sha256 ? `<div class="muted-small">官方安装包校验码 (SHA-256)：<code>${esc(m.sha256)}</code></div>` : ''}
      ${m.downloadPageUrl ? `<button class="grad-cta-btn" id="btnGoOfficialRelease">${ui('globe')} 前往官方发布页安全下载最新版</button>` : ''}
    `, [
      { label: '重新检查', onClick: () => openUpdateModal(true) },
      { label: '关闭', className: 'btn-blue btn-sm', onClick: closeModal }
    ], true);

    const goBtn = $('btnGoOfficialRelease');
    if (goBtn && m.downloadPageUrl) {
      goBtn.onclick = () => api('/api/open-url', { method: 'POST', body: { url: m.downloadPageUrl } });
    }
  }

  function renderBillboard() {
    const bb = S.boot?.announcement?.data?.billboard;
    const bar = $('mitaBillboard');
    if (!bar) return;
    if (!bb || !bb.title || !bb.url) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    $('bbPill').textContent = bb.pill || '🔥 推荐广告';
    $('bbTitle').textContent = bb.title;
    $('bbDesc').textContent = bb.desc || '';
    $('bbCtaBtn').textContent = bb.ctaText || '立即访问 →';
    $('bbMainLink').href = bb.url;
    $('bbMainLink').onclick = e => {
      e.preventDefault();
      api('/api/open-url', { method: 'POST', body: { url: bb.url } }).catch(() => {});
    };
    $('bbCtaBtn').onclick = () => api('/api/open-url', { method: 'POST', body: { url: bb.url } }).catch(() => {});
  }

  function closeWelcomeAnnouncement() {
    $('welcomeAnnBackdrop')?.classList.add('hidden');
  }

  async function openAnnouncementModal(forceRefresh = false) {
    let annWrap = S.boot.announcement;
    if (forceRefresh || !annWrap) {
      try {
        const r = await api(`/api/announcement${forceRefresh ? '?refresh=1' : ''}`);
        annWrap = r.announcement;
        S.boot.announcement = annWrap;
        renderBillboard();
      } catch (err) {
        toast('获取远程公告失败：' + err.message, 'err');
      }
    }
    const a = annWrap?.data;
    if (!a) return;
    const srcText = annWrap.source === 'remote' ? '云端实时公告' : annWrap.source === 'cache' ? '本地缓存公告' : '内置公告';

    const renderBlock = b => {
      if (b.type === 'grid2') {
        return `<div class="ann-grid2">${b.items.map(it => `
          <div class="ann-item-card">
            <div class="ann-item-title">${esc(it.icon)} ${esc(it.title)}</div>
            <div class="ann-item-text">${esc(it.text)}</div>
          </div>
        `).join('')}</div>`;
      }
      if (b.type === 'bullets') {
        return `<div>${b.title ? `<div style="font-weight:800;margin-bottom:5px">${esc(b.title)}</div>` : ''}<ul class="upd-notes-list">${b.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
      }
      if (b.type === 'paragraph') {
        return `<div>${b.title ? `<div style="font-weight:800;margin-bottom:4px">${esc(b.title)}</div>` : ''}<div class="muted-small" style="font-size:13px;line-height:1.65;color:var(--text-secondary);white-space:pre-line">${esc(b.text)}</div></div>`;
      }
      if (b.type === 'callout') {
        return `<div class="ann-callout tone-${esc(b.tone || 'blue')}">${b.title ? `<strong>${esc(b.title)}：</strong>` : ''}${esc(b.text)}</div>`;
      }
      if (b.type === 'image') {
        const imgTag = `<img src="${esc(b.src)}" alt="${esc(b.alt)}" style="max-width:100%;border-radius:12px;border:1px solid var(--border)" />`;
        return `<div style="text-align:center">${b.href ? `<a href="${esc(b.href)}" target="_blank" rel="noopener">${imgTag}</a>` : imgTag}</div>`;
      }
      return '';
    };

    $('waBadge').textContent = a.badge || '米塔驾驶舱 · 官方公告';
    $('waUpdatedAt').textContent = a.updatedAt ? `${srcText} · ${a.updatedAt}` : srcText;
    $('waPrivacyTag').textContent = a.privacyTag || '';
    $('waTitle').textContent = a.title || '欢迎使用「米塔驾驶舱」';
    $('waSubtitle').textContent = a.subtitle || '';
    $('waFooterNote').textContent = a.footerNote || '';
    $('btnWaConfirm').textContent = a.confirmText || '我知道了，开始使用米塔驾驶舱';

    const bodyParts = [];
    if (a.notice?.text) {
      const tone = a.notice.type === 'warn' ? 'amber' : a.notice.type === 'tip' ? 'green' : 'blue';
      const ico = a.notice.type === 'warn' ? '⚠️' : a.notice.type === 'tip' ? '💡' : '📢';
      bodyParts.push(`<div class="ann-callout tone-${tone}">${ico} ${esc(a.notice.text)}</div>`);
    }
    (a.blocks || []).forEach(b => bodyParts.push(renderBlock(b)));
    if (a.adCard) {
      bodyParts.push(`
        <div class="ann-ad-card">
          <div style="min-width:0;flex:1">
            <div class="mini-tag" style="margin-bottom:4px">${esc(a.adCard.tag)}</div>
            <div style="font-weight:800;font-size:14px">${esc(a.adCard.title)}</div>
            <div class="muted-small" style="margin-top:2px">${esc(a.adCard.description)}</div>
          </div>
          <button class="btn-blue btn-sm" id="btnOpenAnnAdUrl" type="button">${esc(a.adCard.ctaText || '立即访问 →')}</button>
        </div>
      `);
    }
    $('waDynamicBody').innerHTML = bodyParts.join('');
    $('welcomeAnnBackdrop').classList.remove('hidden');

    const adBtn = $('btnOpenAnnAdUrl');
    if (adBtn && a.adCard?.url) {
      adBtn.onclick = () => api('/api/open-url', { method: 'POST', body: { url: a.adCard.url } });
    }
  }

  // Secondary Tabs
  function renderGatewayTab() {
    const { gateway, settings, platforms } = S.boot;
    $('gwStatusPill').textContent = gateway.running ? '运行中' : '已停止';
    $('gwStatusPill').className = `status-pill ${gateway.running ? 'ok' : ''}`;
    $('gwEndpointText').textContent = gateway.endpoint;
    $('btnGwToggle').textContent = gateway.running ? '停止网关' : '启动网关';
    $('gwPortInput').value = settings.gateway.port || 18960;
    $('gwDefaultGroupInput').innerHTML = platforms.filter(p => p.category !== 'ide').map(p => `<option value="${esc(p.id)}" ${p.id === settings.gateway.defaultModelGroup ? 'selected' : ''}>${esc(p.fullName)}</option>`).join('');
    $('gwFailoverInput').checked = Boolean(settings.gateway.autoFailoverOn429);
    $('gwRequireAuthInput').checked = Boolean(settings.gateway.requireLocalAuth);
    $('gwLocalKeyInput').value = settings.gateway.localApiKey || '';
    $('gwLogReqsInput').checked = Boolean(settings.gateway.logRequests);
    $('gwCodeSnippet').textContent =
`$env:OPENAI_BASE_URL="${gateway.endpoint}"
$env:OPENAI_API_KEY="${settings.gateway.localApiKey || 'sk-mita-local'}"

# 终端一键切号 / 轮换（在安装目录或已配置 PATH 时）：
mita-cockpit next codex
mita-cockpit next claude`;

    const logs = gateway.recentLogs || [];
    $('gatewayLogsBody').innerHTML = logs.length === 0
      ? '<tr><td colspan="7" class="muted-small" style="text-align:center;padding:18px">暂无转发日志。</td></tr>'
      : logs.map(l => `
        <tr>
          <td>${new Date(l.ts).toLocaleTimeString('zh-CN')}</td>
          <td><span class="mini-tag">${esc(l.modelGroup)}</span></td>
          <td>${esc(l.accountName)} ${l.failover ? '<span class="mini-tag" style="color:#d97706">自动切号</span>' : ''}</td>
          <td><code>${esc(l.model)}</code></td>
          <td><span class="status-pill ${l.status >= 200 && l.status < 300 ? 'ok' : ''}">${esc(l.status)}</span></td>
          <td>${l.latencyMs ?? '-'} ms</td>
          <td>${fmtNum((l.promptTokens || 0) + (l.completionTokens || 0))}</td>
        </tr>
      `).join('');
  }

  function renderRadarTab() {
    const { tools } = S.boot;
    const kw = ($('radarSearch').value || '').trim().toLowerCase();
    const onlyInst = $('radarOnlyInstalled').checked;
    $('radarDiskSummary').textContent = `发现 ${tools.summary.installedCount} 款工具 · 配置占 ${fmtBytes(tools.summary.totalConfigBytes)}`;
    const items = tools.items.filter(t => (!onlyInst || t.installed) && (!kw || `${t.name} ${t.description}`.toLowerCase().includes(kw)));
    $('radarGrid').innerHTML = items.map(t => `
      <div class="cp-card">
        <div class="cp-card-head">
          <span class="cp-title">${esc(t.name)}</span>
          <span class="${t.running ? 'badge-running' : 'badge-stopped'}">${t.running ? `运行中 ${t.processMemMb}MB` : t.installed ? '已安装' : '未安装'}</span>
        </div>
        <div class="muted-small">${esc(t.description)}</div>
        <div class="muted-small">EXE: ${esc(t.executablePath || '未自动检测')}</div>
        <div class="row-gap">
          ${t.configDirs[0] ? `<button class="pill-btn" data-openpath="${esc(t.configDirs[0].path)}">打开目录</button>` : ''}
          <button class="pill-btn" data-setexe="${esc(t.id)}">指定路径</button>
        </div>
      </div>
    `).join('');
  }

  function renderSettingsTab() {
    const { settings, snapshots, accountsRootDir, updateStatus, appVersion } = S.boot;
    $('setBrandName').value = settings.brand.appName || '';
    $('setBrandBadge').value = settings.brand.badge || '米塔';
    $('setAlertPct').value = settings.brand.alertThresholdPct ?? 80;
    $('accountsRootHint').textContent = accountsRootDir || '';
    $('setSchedEnabled').checked = Boolean(settings.scheduler.enabled);
    $('setSchedInterval').value = settings.scheduler.intervalMinutes || 15;
    $('setSchedPing').checked = Boolean(settings.scheduler.pingActiveAccounts);
    $('setSchedReset').checked = Boolean(settings.scheduler.autoResetExpiredQuotas);
    $('schedStatusNote').textContent = `上次运行：${settings.scheduler.lastRunAt ? fmtShortTime(settings.scheduler.lastRunAt) : '尚未运行'} · ${settings.scheduler.lastSummary || ''}`;

    const u = settings.update || {};
    $('setUpdRepo').value = u.repo || 'kokilathotamahadeva-tech/mita-cockpit';
    $('setUpdBranch').value = u.branch || 'main';
    $('setUpdManifest').value = u.manifestFile || 'cockpit-update.json';
    $('setUpdAnnFile').value = u.announcementFile || 'cockpit-announcement.json';
    $('setUpdCustomUrl').value = u.customManifestUrl || '';
    $('setUpdCustomAnnUrl').value = u.customAnnouncementUrl || '';
    $('setUpdAutoCheck').checked = u.autoCheckOnStart !== false;

    const net = settings.network || { proxyMode: 'auto', proxyUrl: '' };
    const ns = S.boot.networkStatus || {};
    if ($('setNetProxyMode')) $('setNetProxyMode').value = net.proxyMode || 'auto';
    if ($('setNetProxyUrl')) $('setNetProxyUrl').value = net.proxyUrl || '';
    if ($('netProxyStatusLine')) {
      const eff = ns.effectiveProxy || {};
      const osP = ns.osSystemProxy || {};
      $('netProxyStatusLine').textContent = eff.url
        ? `当前生效代理：${eff.url}（来源：${eff.source === 'custom' ? '自定义' : eff.source === 'env' ? '环境变量' : '系统代理'}）`
        : `当前为直连模式（系统代理检测：${osP.url || '未开启'}）`;
    }
    if (updateStatus) {
      $('updateStatusLine').textContent = updateStatus.hasUpdate
        ? `发现新版本 v${updateStatus.latestVersion}（当前 v${appVersion || updateStatus.currentVersion}）`
        : `当前 v${appVersion || updateStatus.currentVersion} 已是最新（清单 v${updateStatus.latestVersion}）`;
      $('updateMirrorsHint').textContent = updateStatus.checkedAt
        ? `上次检查：${fmtShortTime(updateStatus.checkedAt)}`
        : '双源：GitHub Raw + jsDelivr';
    }

    $('snapshotsList').innerHTML = snapshots.length === 0
      ? '<div class="muted-small">暂无脱敏快照。</div>'
      : snapshots.map(s => `
        <div class="hist-row">
          <div><strong>${esc(s.label)}</strong> <span class="mini-tag">${fmtBytes(s.bytes)}</span> <span class="muted-small">${fmtShortTime(s.createdAt)}</span></div>
          <button class="pill-btn" data-restoresnap="${esc(s.id)}">还原</button>
        </div>
      `).join('');
  }

  async function loadReaReport() {
    try {
      const r = await api('/api/rea-report');
      $('reaReportContent').textContent = r.markdown || '';
      S.reaLoaded = true;
    } catch (err) { $('reaReportContent').textContent = '加载失败：' + err.message; }
  }

  function applyThemeAndBrand() {
    const b = S.boot.settings.brand;
    document.documentElement.dataset.theme = b.theme === 'dark' ? 'dark' : 'light';
    if (document.documentElement.getAttribute('data-crazy-mita') !== '1') {
      document.title = `${b.appName} · ${S.page === 'dashboard' ? '仪表盘' : '账号管理'}`;
      $('brandBadge').textContent = (b.badge || '米塔').slice(0, 4);
    }
    window.dispatchEvent(new CustomEvent('mita:theme-changed', { detail: { theme: document.documentElement.dataset.theme } }));
  }

  function renderCurrentPage() {
    applyThemeAndBrand();
    renderUpdateIndicators();
    renderBillboard();
    renderRail();
    if (S.page === 'dashboard') renderDashboard();
    else {
      renderAccountsHeader();
      if (S.subtab === 'grid') renderAccountsGrid();
      if (S.subtab === 'gateway') renderGatewayTab();
      if (S.subtab === 'radar') renderRadarTab();
      if (S.subtab === 'settings') renderSettingsTab();
    }
  }

  async function refreshBootstrap(silent = false) {
    try {
      S.boot = await api('/api/bootstrap');
      renderCurrentPage();
      if (!silent) toast('已同步最新账号状态', 'ok');
    } catch (err) { toast('同步失败：' + err.message, 'err'); }
  }

  async function toggleGateway() {
    try {
      if (S.boot.gateway.running) {
        await api('/api/gateway/stop', { method: 'POST' });
        toast('本地网关已停止');
      } else {
        await api('/api/gateway/start', { method: 'POST', body: { port: S.boot.settings.gateway.port || 18960 } });
        toast('本地网关已启动', 'ok');
      }
      await refreshBootstrap(true);
    } catch (err) { toast(err.message, 'err'); }
  }

  function desktopDialog(account) {
    const stages = ['检查目标实例','检查绑定账号','检查账号占用','停止原实例','准备登录凭据','写入实例配置','启动 Codex 客户端'];
    const root = '/api/codex-switch';
    const target = maskText(account.name || account.emailOrLabel);
    const quotas = [
      [fmtWindowLabel(account.primaryWindowSeconds,'5h'),account.primaryRemainingPct,account.primaryResetAt],
      [fmtWindowLabel(account.secondaryWindowSeconds,'Weekly'),account.secondaryRemainingPct,account.secondaryResetAt]
    ].filter(([,pct])=>Number.isFinite(pct));
    const quotaHint = quotas.map(([label,pct,reset]) => {
      const exhausted = pct === 0 && !account.quotaStale && (!reset || Date.parse(reset) > Date.now());
      const value = exhausted ? '已用完' + (reset ? ' · ' + fmtCountdown(reset) + ' 重置' : '') : '剩余 ' + pct + '%';
      return `<span class="${exhausted ? 'exhausted' : ''}">${esc(label)} ${esc(value)}</span>`;
    }).join('');
    let task;
    let busy = false;
    function render(job) {
      const pct = job.state === 'done' ? 100 : Math.floor(Math.max(job.index,0) * 100 / stages.length);
      $('switchPercent').textContent = pct + '%';
      $('switchMeter').value = pct;
      $('switchSteps').innerHTML = stages.map((label,i) => {
        const done = i < job.index || job.state === 'done';
        const active = i === job.index && !done;
        const skip = job.skipped.includes(i);
        const status = skip ? '已跳过' : done ? '已完成' : !active ? '等待' :
          ({running:'处理中',cancelled:'已取消',failed:'失败'})[job.state];
        const cls = skip ? '' : done ? 'done' : active ? job.state : '';
        return `<li class="${cls}"><b>${skip ? '–' : done ? '✓' : active ? '●' : ''}</b>
          <strong>${label}</strong><span>${status}</span><small>${esc(job.notes[i] || '等待前序步骤完成')}</small></li>`;
      }).join('');
      $('switchSteps').children[job.index]?.scrollIntoView({block:'nearest'});
      cancel.disabled = !job.key || job.written || job.cancelled;
      cancel.textContent = job.cancelled ? '取消中…' : '取消';
    }
    async function start() {
      if (busy) return;
      busy = true;
      $('btnCloseModal').disabled = true;
      primary.hidden = cli.hidden = true;
      $('switchHint').hidden = true;
      try {
        task = await api(root, {method:'POST',body:{id:account.id,restart:true}});
        while (true) {
          render(task);
          if (task.state !== 'running') break;
          await new Promise(resolve => setTimeout(resolve, 330));
          task = await api(root + '/' + task.key);
        }
        if (task.state === 'done') {
          $('modalTitle').textContent = 'Codex 实例已启动';
          window.dispatchEvent(new CustomEvent('mita:account-switched',{detail:{id:account.id}}));
        } else $('modalTitle').textContent = task.state === 'cancelled' ? '已取消切换' : '切换未完成';
      } catch (err) {
        $('switchHint').hidden = false;
        $('switchHint').textContent = err.message;
      } finally {
        busy = false;
        $('btnCloseModal').disabled = false;
        cancel.textContent = '关闭';
        cancel.disabled = false;
        await refreshBootstrap(true);
      }
    }
    async function stop() {
      if (!busy) return closeModal();
      if (!task?.key || task.written) return;
      cancel.disabled = true;
      try { await api(root + '/' + task.key + '/cancel', {method:'POST'}); }
      catch (err) { toast(err.message,'err'); }
    }
    openModal('启动 Codex 实例',`
      <div id="desktopSwitch">
        <div class="switch-target">${ui('refresh')}<span>默认实例</span><strong>${esc(target)}</strong></div>
        <div class="switch-quota">${quotaHint || '额度待确认'}${account.quotaStale ? ' · 上次记录' : ''}</div>
        <p id="switchHint">切换时会自动退出并重启 Codex，请先保存工作。仅同步 CLI 会保留已打开的桌面会话。</p>
        <div class="switch-progress" aria-live="polite">启动进度<span id="switchPercent"></span></div>
        <progress id="switchMeter" max="100" value="0"></progress>
        <ol id="switchSteps"></ol>
      </div>`, [
        {label:'取消',onClick:stop},
        {label:'仅同步 CLI',onClick:()=>{closeModal();doSwitch(account.id,true);}},
        {label:'切换并重启 Codex',className:'btn-blue btn-sm',onClick:start}
      ], false, {preventBackdropClose:true});
    const [cancel,cli,primary] = $('modalFoot').children;
    $('modalLockBadge').classList.add('hidden');
    render({state:'ready', index:-1, notes:[], skipped:[]});
    cancel.disabled = false;
  }

  async function doSwitch(id, cliOnly = false) {
    const account = S.boot.accounts.find(a => a.id === id);
    if (!cliOnly && S.boot.desktopAvailable && account?.accountType === 'cli_codex' && account.hasCodexSnapshot && account.authMode !== 'API Key') {
      return desktopDialog(account);
    }
    try {
      const r = await api(`/api/accounts/${encodeURIComponent(id)}/switch`, { method: 'POST', body: {} });
      const res = r.result;
      let msg = `已切换 [${res.switched.modelGroup}] → ${res.switched.toName}`;
      if (res.cliSync?.actions?.length) msg += `（${res.cliSync.actions[0]}）`;
      if (res.ideLaunch?.launched) msg += `（已拉起独立 IDE）`;
      toast(msg, 'ok');
      window.dispatchEvent(new CustomEvent('mita:account-switched', { detail: { id } }));
      await refreshBootstrap(true);
    } catch (err) { toast('切号失败：' + err.message, 'err'); }
  }

  async function doCycleCurrent() {
    const target = S.platform === 'all' ? (S.boot.settings.gateway.defaultModelGroup || 'codex') : S.platform;
    try {
      if (target === 'codex' && S.boot.desktopAvailable) {
        const next = await api('/api/accounts/group/codex/next');
        return doSwitch(next.id);
      }
      const r = await api(`/api/accounts/group/${encodeURIComponent(target)}/next`, { method: 'POST', body: {} });
      toast(`[${target}] 已轮换：${r.result.switched.fromName} → ${r.result.switched.toName}`, 'ok');
      window.dispatchEvent(new CustomEvent('mita:account-switched', { detail: { group: target } }));
      await refreshBootstrap(true);
    } catch (err) { toast(err.message, 'err'); }
  }

  // Event delegation
  document.addEventListener('click', async e => {
    const goDash = e.target.closest('[data-go-dashboard]');
    if (goDash) return showDashboard();

    const openPlat = e.target.closest('[data-open-platform]');
    if (openPlat) return showAccountsPage(openPlat.dataset.openPlatform, 'grid');

    const openSub = e.target.closest('[data-open-subtab]');
    if (openSub) return showAccountsPage(S.platform, openSub.dataset.openSubtab);

    const subTabBtn = e.target.closest('.sub-tab');
    if (subTabBtn) return showAccountsPage(S.platform, subTabBtn.dataset.subtab);

    const subJump = e.target.closest('[data-subtab-jump]');
    if (subJump) return showAccountsPage(S.platform, subJump.dataset.subtabJump);

    if (e.target.closest('#btnRailTheme')) {
      const next = S.boot.settings.brand.theme === 'dark' ? 'light' : 'dark';
      await api('/api/settings/brand', { method: 'PUT', body: { theme: next } });
      return refreshBootstrap(true);
    }

    const refGroup = e.target.closest('[data-refresh-group]');
    if (refGroup) {
      if (refGroup.disabled) return;
      refGroup.disabled = true;
      const origHtml = refGroup.innerHTML;
      refGroup.textContent = '刷新中...';
      try {
        toast('正在向官方接口刷新真实额度...', 'info');
        const r = await api('/api/accounts/refresh-group', { method: 'POST', body: { modelGroup: refGroup.dataset.refreshGroup } });
        await refreshBootstrap(true);
        if (r.failCount > 0 && r.okCount === 0) {
          toast(`刷新失败：${r.firstError || '未能获取官方实时额度'}`, 'err');
        } else if (r.failCount > 0) {
          toast(`部分刷新成功（${r.okCount} 成功 / ${r.failCount} 失败：${r.firstError}）`, 'err');
        } else if (r.count === 0) {
          toast('该平台暂无已导入账号', 'info');
        } else {
          toast(`已同步 ${r.okCount} 个账号的官方实时额度`, 'ok');
        }
      } catch (err) {
        toast('刷新失败：' + err.message, 'err');
      } finally {
        refGroup.disabled = false;
        refGroup.innerHTML = origHtml;
      }
      return;
    }

    const qImp = e.target.closest('[data-quick-import]');
    if (qImp) return openSecureImportModal(qImp.dataset.quickImport);

    const qCli = e.target.closest('[data-quick-cli]');
    if (qCli) {
      qCli.disabled = true;
      qCli.textContent = '纳管中...';
      try {
        const r = await api('/api/import/cli', { method: 'POST', body: { kind: qCli.dataset.quickCli, name: '' } });
        await refreshBootstrap(true);
        toast(`已加密纳管真实账号：${r.item.name}`, 'ok');
      } catch (err) {
        qCli.disabled = false; qCli.textContent = '立即安全纳管';
        toast(err.message, 'err');
      }
      return;
    }

    if (e.target.closest('#btnEmptyGuide')) return $('btnDashHelp').click();

    const refBtn = e.target.closest('[data-refresh-all]');
    if (refBtn) return refreshBootstrap(false);

    const togHide = e.target.closest('[data-toggle-dash-hide]');
    if (togHide) {
      const pid = togHide.dataset.toggleDashHide;
      if (S.hiddenDashPlatforms.has(pid)) S.hiddenDashPlatforms.delete(pid);
      else S.hiddenDashPlatforms.add(pid);
      return renderDashboard();
    }

    const sw = e.target.closest('[data-switch]');
    if (sw) return doSwitch(sw.dataset.switch);

    const gwT = e.target.closest('[data-gw-toggle]');
    if (gwT) return toggleGateway();

    const cycNow = e.target.closest('[data-cycle-now]');
    if (cycNow) return doCycleCurrent();

    const togFo = e.target.closest('[data-toggle-failover]');
    if (togFo) {
      await api('/api/gateway/config', { method: 'PUT', body: { autoFailoverOn429: !S.boot.settings.gateway.autoFailoverOn429 } });
      await refreshBootstrap(true);
      return toast('已切换 429 自动故障切号', 'ok');
    }

    const togKey = e.target.closest('[data-toggle-gwkey]');
    if (togKey) { S.showGwKey = !S.showGwKey; return renderAccountsGrid(); }

    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) { await navigator.clipboard.writeText(copyBtn.dataset.copy); return toast('已复制到剪贴板', 'ok'); }

    const copyGw = e.target.closest('[data-copy-gw-snippet]');
    if (copyGw) {
      const s = `$env:OPENAI_BASE_URL="${S.boot.gateway.endpoint}"\n$env:OPENAI_API_KEY="${S.boot.settings.gateway.localApiKey || 'sk-mita-local'}"`;
      await navigator.clipboard.writeText(s);
      return toast('已复制网关接入命令', 'ok');
    }

    const copyAccCli = e.target.closest('[data-copy-acc-cli]');
    if (copyAccCli) {
      await navigator.clipboard.writeText(`node src/cli.mjs switch ${copyAccCli.dataset.copyAccCli}`);
      return toast('已复制该账号一键切号命令', 'ok');
    }

    const togPool = e.target.closest('[data-toggle-pool]');
    if (togPool) {
      const acc = S.boot.accounts.find(a => a.id === togPool.dataset.togglePool);
      if (acc) {
        await api(`/api/accounts/${encodeURIComponent(acc.id)}`, { method: 'PUT', body: { inGatewayPool: !(acc.inGatewayPool !== false) } });
        await refreshBootstrap(true);
        toast(acc.inGatewayPool !== false ? '已移出 API 网关池' : '已加入 API 网关池', 'ok');
      }
      return;
    }

    const infoBtn = e.target.closest('[data-infoacc]');
    if (infoBtn) {
      const acc = S.boot.accounts.find(a => a.id === infoBtn.dataset.infoacc);
      if (acc) openAccountInfoModal(acc);
      return;
    }

    const editBtn = e.target.closest('[data-editacc]');
    if (editBtn) {
      const acc = S.boot.accounts.find(a => a.id === editBtn.dataset.editacc);
      if (acc) openEditAccountModal(acc);
      return;
    }

    const expOne = e.target.closest('[data-export-one]');
    if (expOne) return openEncryptedExportModal([expOne.dataset.exportOne]);

    const delBtn = e.target.closest('[data-delacc]');
    if (delBtn) {
      if (!confirm('确认安全擦除并删除该账号的独立封装目录（含 vault.enc 加密凭据）？')) return;
      await api(`/api/accounts/${encodeURIComponent(delBtn.dataset.delacc)}`, { method: 'DELETE' });
      await refreshBootstrap(true);
      return toast('账号已安全擦除删除', 'ok');
    }

    const pingBtn = e.target.closest('[data-ping]');
    if (pingBtn) {
      if (pingBtn.disabled) return;
      pingBtn.disabled = true;
      try {
        toast('正在向官方接口查询真实额度...', 'info');
        const r = await api(`/api/accounts/${encodeURIComponent(pingBtn.dataset.ping)}/refresh`, { method: 'POST' });
        await refreshBootstrap(true);
        if (r.result.ok) {
          const proxyTag = r.result.usedProxy && r.result.usedProxy !== 'direct' ? ` · 经代理` : '';
          const msg = r.result.source === 'live_api'
            ? `已同步官方实时额度 (5h: ${r.result.primary?.remainingPct ?? '--'}% / 周: ${r.result.secondary?.remainingPct ?? '--'}% · ${r.result.latencyMs ?? 0}ms${proxyTag})`
            : `连通正常 (${r.result.latencyMs ?? 0}ms)`;
          toast(msg, 'ok');
        } else {
          toast(`未能获取官方实时额度：${r.result.error || r.result.status}`, 'err');
        }
      } catch (err) { toast(err.message, 'err'); }
      finally { pingBtn.disabled = false; }
      return;
    }

    const openP = e.target.closest('[data-openpath]');
    if (openP) {
      try { await api('/api/open-path', { method: 'POST', body: { path: openP.dataset.openpath } }); }
      catch (err) { toast(err.message, 'err'); }
      return;
    }

    const setExe = e.target.closest('[data-setexe]');
    if (setExe) {
      const tid = setExe.dataset.setexe;
      const cur = S.boot.tools.items.find(x => x.id === tid);
      openModal(`指定 ${cur?.name || tid} 可执行文件`, `<label>绝对路径<input type="text" id="mExe" value="${esc(cur?.executablePath || '')}" /></label>`, [
        { label: '取消', onClick: closeModal },
        {
          label: '保存', className: 'btn-blue btn-sm',
          onClick: async () => {
            await api('/api/tools/override', { method: 'POST', body: { toolId: tid, exePath: $('mExe').value } });
            closeModal(); await refreshBootstrap(true); toast('路径已保存', 'ok');
          }
        }
      ]);
      return;
    }

    const rs = e.target.closest('[data-restoresnap]');
    if (rs) {
      if (!confirm('确认还原此脱敏快照？')) return;
      await api(`/api/snapshots/${encodeURIComponent(rs.dataset.restoresnap)}/restore`, { method: 'POST' });
      await refreshBootstrap(true);
      toast('快照还原完成', 'ok');
    }
  });

  document.addEventListener('change', e => {
    if (e.target.matches('[data-sel]')) {
      const id = e.target.dataset.sel;
      if (e.target.checked) S.selectedIds.add(id);
      else S.selectedIds.delete(id);
      const cnt = $('selectedCounter');
      cnt.classList.toggle('hidden', S.selectedIds.size === 0);
      cnt.textContent = `已选 ${S.selectedIds.size} 项`;
    }
  });

  // Top & Control Bindings
  $('btnRailUpdatePill').onclick = () => openUpdateModal(false);
  $('btnBrandHome').onclick = showDashboard;
  $('btnRailDashboard').onclick = showDashboard;
  $('btnDashAllAccounts').onclick = () => showAccountsPage('all', 'grid');
  $('btnOpenLayoutModal').onclick = openLayoutModal;
  $('btnOpenHistoryDrawer').onclick = openHistoryModal;
  $('btnOpenAnnouncement').onclick = () => openAnnouncementModal(false);
  $('btnAcctAnnouncement').onclick = () => openAnnouncementModal(false);
  $('bbAnnBtn').onclick = () => openAnnouncementModal(false);
  $('btnWaCloseX').onclick = closeWelcomeAnnouncement;
  $('btnWaConfirm').onclick = closeWelcomeAnnouncement;
  $('btnWaRefresh').onclick = () => openAnnouncementModal(true);
  $('welcomeAnnBackdrop').onclick = e => { if (e.target === $('welcomeAnnBackdrop')) closeWelcomeAnnouncement(); };
  $('btnDashUpdate').onclick = () => openUpdateModal(true);
  $('versionPill').onclick = () => openUpdateModal(true);
  $('btnSetViewAnn').onclick = () => openAnnouncementModal(true);
  $('btnSetCheckUpdate').onclick = () => openUpdateModal(true);
  $('btnSaveUpdateCfg').onclick = async () => {
    try {
      await api('/api/update/config', {
        method: 'PUT',
        body: {
          repo: $('setUpdRepo').value,
          branch: $('setUpdBranch').value,
          manifestFile: $('setUpdManifest').value,
          announcementFile: $('setUpdAnnFile').value,
          customManifestUrl: $('setUpdCustomUrl').value,
          customAnnouncementUrl: $('setUpdCustomAnnUrl').value,
          autoCheckOnStart: $('setUpdAutoCheck').checked
        }
      });
      await refreshBootstrap(true);
      toast('更新源与远程公告配置已保存', 'ok');
    } catch (err) { toast(err.message, 'err'); }
  };
  if ($('btnSaveNetProxy')) {
    $('btnSaveNetProxy').onclick = async () => {
      try {
        await api('/api/settings/network', {
          method: 'PUT',
          body: { proxyMode: $('setNetProxyMode').value, proxyUrl: $('setNetProxyUrl').value }
        });
        await refreshBootstrap(true);
        toast('网络代理配置已保存', 'ok');
      } catch (err) { toast(err.message, 'err'); }
    };
  }
  if ($('btnTestNetProxy')) {
    $('btnTestNetProxy').onclick = async () => {
      const btn = $('btnTestNetProxy');
      btn.disabled = true;
      btn.textContent = '测试中...';
      try {
        const r = await api('/api/network/test', {
          method: 'POST',
          body: { proxyMode: $('setNetProxyMode').value, proxyUrl: $('setNetProxyUrl').value }
        });
        toast(r.result.message, r.result.ok ? 'ok' : 'err');
      } catch (err) { toast(err.message, 'err'); }
      finally { btn.disabled = false; btn.textContent = '测试 chatgpt.com 连通性'; }
    };
  }
  $('btnDashHelp').onclick = () => openModal('米塔驾驶舱 v3.0 安全封装说明', `
    <div class="form-stack">
      <div><strong>1. 以账号为单位独立封装：</strong>每个账号独占 <code>data/accounts/&lt;id&gt;/</code> 目录，分离存储公开元数据 <code>account.json</code> 与加密凭据 <code>vault.enc</code>。</div>
      <div><strong>2. 静态加密与权限隔离：</strong>所有密钥与登录快照均使用 <code>AES-256-GCM</code> 加密落盘，主密钥通过 Windows NTFS ACL 锁定为仅当前用户可读。</div>
      <div><strong>3. 官方隔离导入与安全擦除：</strong>官方登录流在独立 <code>data/tmp-login/</code> 运行，绝不干扰默认实例；导入成功后立即零字节覆写擦除临时文件。</div>
      <div><strong>4. 迁移安全：</strong>导出包采用 <code>PBKDF2-SHA256 (200,000次) + AES-256-GCM</code> 口令认证加密，导入时自动执行去重指纹与原型污染防护。</div>
    </div>
  `, [{ label: '明白了', className: 'btn-blue btn-sm', onClick: closeModal }]);

  $('platformSelectPill').onchange = () => showAccountsPage($('platformSelectPill').value, S.subtab);
  $('accountSearch').oninput = () => renderAccountsGrid();
  $('accountFilterSel').onchange = () => renderAccountsGrid();
  $('accountSortSel').onchange = () => renderAccountsGrid();
  $('btnViewCard').onclick = () => { S.viewMode = 'card'; renderAccountsGrid(); };
  $('btnViewList').onclick = () => { S.viewMode = 'list'; renderAccountsGrid(); };
  $('btnOpenImportModal').onclick = () => openSecureImportModal();
  $('btnExportVaultAll').onclick = () => openEncryptedExportModal([...S.selectedIds]);
  $('btnTogglePrivacy').onclick = () => { S.privacyMode = !S.privacyMode; renderCurrentPage(); toast(S.privacyMode ? '已开启隐私遮罩' : '已关闭隐私遮罩'); };
  $('btnRefreshGrid').onclick = () => refreshBootstrap(false);
  $('btnStripRefresh').onclick = () => refreshBootstrap(false);
  $('btnCyclePlatform').onclick = doCycleCurrent;
  $('chkSelectAll').onchange = e => {
    const f = getFilteredAccounts();
    if (e.target.checked) f.forEach(a => S.selectedIds.add(a.id));
    else S.selectedIds.clear();
    renderAccountsGrid();
  };

  $('btnGwToggle').onclick = toggleGateway;
  $('btnCopyGwSnippet').onclick = async () => { await navigator.clipboard.writeText($('gwCodeSnippet').textContent); toast('已复制', 'ok'); };
  $('btnSaveGwCfg').onclick = async () => {
    await api('/api/gateway/config', {
      method: 'PUT',
      body: {
        port: Number($('gwPortInput').value) || 18960,
        defaultModelGroup: $('gwDefaultGroupInput').value,
        autoFailoverOn429: $('gwFailoverInput').checked,
        requireLocalAuth: $('gwRequireAuthInput').checked,
        localApiKey: $('gwLocalKeyInput').value,
        logRequests: $('gwLogReqsInput').checked
      }
    });
    await refreshBootstrap(true);
    toast('网关配置已保存', 'ok');
  };
  $('btnRefreshLogs').onclick = () => refreshBootstrap(true);
  $('btnClearLogs').onclick = async () => { await api('/api/gateway/logs', { method: 'DELETE' }); await refreshBootstrap(true); toast('日志已清空', 'ok'); };

  $('radarSearch').oninput = () => renderRadarTab();
  $('radarOnlyInstalled').onchange = () => renderRadarTab();
  $('btnRescanRadar').onclick = () => refreshBootstrap(false);

  $('btnSaveBrand').onclick = async () => {
    await api('/api/settings/brand', {
      method: 'PUT',
      body: { appName: $('setBrandName').value, badge: $('setBrandBadge').value, alertThresholdPct: Number($('setAlertPct').value) || 80 }
    });
    await refreshBootstrap(true);
    toast('外观设置已保存', 'ok');
  };
  $('btnOpenAccountsRoot').onclick = () => api('/api/open-path', { method: 'POST', body: { path: S.boot.accountsRootDir } });
  $('btnOpenBackupsDir').onclick = () => api('/api/open-path', { method: 'POST', body: { path: S.boot.cliBackupsDir || S.boot.accountsRootDir } });
  $('btnSaveSched').onclick = async () => {
    await api('/api/scheduler', {
      method: 'PUT',
      body: {
        enabled: $('setSchedEnabled').checked,
        intervalMinutes: Number($('setSchedInterval').value) || 15,
        pingActiveAccounts: $('setSchedPing').checked,
        autoResetExpiredQuotas: $('setSchedReset').checked
      }
    });
    await refreshBootstrap(true);
    toast('巡检设置已保存', 'ok');
  };
  $('btnRunSchedNow').onclick = async () => {
    const r = await api('/api/scheduler/run', { method: 'POST' });
    await refreshBootstrap(true);
    toast('巡检完成：' + r.scheduler.lastSummary, 'ok');
  };
  $('btnCreateSnapshot').onclick = async () => {
    await api('/api/snapshots', { method: 'POST', body: { label: $('snapLabelInput').value } });
    $('snapLabelInput').value = '';
    await refreshBootstrap(true);
    toast('脱敏快照已创建', 'ok');
  };
  $('btnReloadRea').onclick = () => { S.reaLoaded = false; loadReaReport(); };
  $('btnOpenReaFolder').onclick = () => api('/api/open-path', { method: 'POST', body: { path: S.boot.reaReportDir || S.boot.accountsRootDir } });
  $('btnCloseModal').onclick = () => closeModal(false);
  $('modalBackdrop').onclick = e => {
    if (e.target !== $('modalBackdrop')) return;
    if (S.modalLocked || S.activeLoginSessionId) {
      nudgeLockedModal();
      return;
    }
    closeModal(false);
  };
  window.addEventListener('beforeunload', e => {
    if (S.activeLoginSessionId) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  setInterval(() => {
    document.querySelectorAll('[data-cd]').forEach(el => {
      if (!el.dataset.cd) return;
      el.textContent = fmtCountdown(el.dataset.cd);
      el.classList.toggle('expired', isResetExpired(el.dataset.cd));
    });
  }, 1000);

  async function autoRefreshStaleCodexOnLoad() {
    if (S.autoRefreshedOnce || !S.boot?.accounts?.length) return;
    S.autoRefreshedOnce = true;
    const now = Date.now();
    const staleCodex = S.boot.accounts.filter(a => {
      if (a.accountType !== 'cli_codex' || !a.hasCodexSnapshot) return false;
      if (a.quotaSource === 'local_session' || a.quotaSource === 'unfetched') return true;
      if (isResetExpired(a.primaryResetAt) || isResetExpired(a.secondaryResetAt)) return true;
      if (!a.quotaUpdatedAt || (now - Date.parse(a.quotaUpdatedAt)) > 5 * 60 * 1000) return true;
      return false;
    });
    if (staleCodex.length === 0) return;
    let changed = false;
    for (const acc of staleCodex.slice(0, 4)) {
      try {
        await api(`/api/accounts/${encodeURIComponent(acc.id)}/refresh`, { method: 'POST' });
        changed = true;
      } catch {}
    }
    if (changed) await refreshBootstrap(true);
  }

  // Real-time passive disk-state sync: catches external account switches (e.g. CLI / Cockpit Tools) immediately on focus or every 12s
  let lastPassiveSyncAt = 0;
  function passiveSyncLiveState() {
    const now = Date.now();
    if (now - lastPassiveSyncAt < 1800) return;
    if (document.hidden) return;
    const modalOpen = !$('modalBackdrop')?.classList.contains('hidden');
    if (modalOpen) return;
    lastPassiveSyncAt = now;
    refreshBootstrap(true).catch(() => {});
  }
  window.addEventListener('focus', passiveSyncLiveState);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) passiveSyncLiveState(); });
  setInterval(passiveSyncLiveState, 12000);

  hydrateStaticIcons();
  refreshBootstrap(true).then(() => {
    const request = new URLSearchParams(location.search).get('switch');
    if (request && S.boot?.desktopAvailable) {
      history.replaceState(null,'','/');
      const account = S.boot.accounts.find(a=>a.id === request && a.accountType === 'cli_codex');
      if (account) {
        showAccountsPage('codex','grid');
        return desktopDialog(account);
      }
    }
    autoRefreshStaleCodexOnLoad().catch(() => {});
    if (!sessionStorage.getItem('mita_cockpit_ann_shown') && S.boot?.announcement?.data) {
      sessionStorage.setItem('mita_cockpit_ann_shown', '1');
      openAnnouncementModal(true);
    }
  });
})();
