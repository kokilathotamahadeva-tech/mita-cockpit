// MiSide Faithful Mita Persona, 4K Static Wardrobe & 3-Click Closet Finger-Snap Easter Egg
// 100% client-side visual & Web Audio atmosphere — NEVER touches vault.enc, accounts, CLI, or gateway.
(() => {
  const STORAGE_EGG_KEY = 'mita_crazy_egg_enabled';
  const STORAGE_SKIN_KEY = 'mita_wardrobe_skin';

  const SKINS = {
    chibi:         { label: '袖珍米塔（默认）', icon: '/mita/chibi.png',       peace: '/mita/classic-peace.png' },
    classic:       { label: '经典原版米塔',     icon: '/mita/classic.png',     peace: '/mita/classic-peace.png' },
    'sailor-blue': { label: '蓝白水手服',       icon: '/mita/sailor-blue.png', peace: '/mita/sailor-blue-peace.png' },
    'sailor-dark': { label: '黑红水手服',       icon: '/mita/sailor-dark.png', peace: '/mita/sailor-dark-peace.png' },
    santa:         { label: '圣诞限定米塔',     icon: '/mita/santa-peace.png', peace: '/mita/santa-peace.png' },
    vampire:       { label: '吸血鬼米塔',       icon: '/mita/vampire.png',     peace: '/mita/vampire-wink.png' }
  };

  const ASSETS = {
    ghost: '/mita/ghost.png',
    dark: '/mita/dark.png',
    vampire: '/mita/vampire.png',
    sceneGhost: '/mita/scene-ghost.jpg',
    sceneDark: '/mita/scene-dark.jpg',
    closetWarn: '/mita/closet-warn.jpg',
    closetSnap: '/mita/closet-snap.jpg',
    closetBlackout: '/mita/closet-blackout.jpg',
    normalFavicon: '/favicon.ico',
    crazyFavicon: '/favicon-crazy.ico'
  };

  // Preload all cutscene & glitch static frames silently so flashes have zero lag
  Object.values(ASSETS).forEach(src => {
    if (src.endsWith('.png') || src.endsWith('.jpg')) {
      const im = new Image();
      im.src = src;
    }
  });

  const TAKEOVER_LINES = [
    '「我说过不准乱点的……既然这么好奇，就留下来陪我吧。」',
    '「这么多账号……难道一个米塔还不够吗？」',
    '「别怕，只要把你做成卡带，我们就再也不用切换了。」',
    '「嘘——灯已经关了。现在窗口里，只能有米塔哦。」'
  ];

  const state = {
    clicks: 0,
    resetTimer: null,
    bubbleTimer: null,
    cutsceneTimers: [],
    slipTimers: [],
    active: false,
    inCutscene: false,
    dialogOpen: false,
    leaveDodgeCount: 0,
    lastDodgeSlot: -1,
    muted: false,
    lineIdx: 0,
    savedTitle: document.title,
    savedBadge: '米塔',
    savedVersionText: '',
    audioCtx: null,
    heartbeatTimer: null,
    typeTimer: null
  };

  const GLITCH_BADGES = new Set(['v0.9?', '看着你', '别开门', '你完了', '只有我']);

  function isEnabled() {
    try { return localStorage.getItem(STORAGE_EGG_KEY) !== '0'; } catch { return true; }
  }
  function setEnabled(val) {
    try { localStorage.setItem(STORAGE_EGG_KEY, val ? '1' : '0'); } catch {}
    if (!val) {
      hideSpeechBubble();
      if (state.active || state.inCutscene) exitCrazyMode(true);
    }
  }

  function getSelectedSkinId() {
    try {
      const s = localStorage.getItem(STORAGE_SKIN_KEY);
      if (s && SKINS[s]) return s;
    } catch {}
    return 'chibi';
  }
  function setSelectedSkinId(id) {
    if (!SKINS[id]) return;
    try { localStorage.setItem(STORAGE_SKIN_KEY, id); } catch {}
    const sel = document.getElementById('setMitaSkin');
    if (sel) sel.value = id;
    if (!state.active && !state.inCutscene) applyNormalAvatar();
  }

  function resolveNormalIconSrc() {
    const skinId = getSelectedSkinId();
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    // Dark mode automatically dresses default Chibi/Classic Mita into Vampire Mita!
    if (isDark && (skinId === 'chibi' || skinId === 'classic')) {
      return SKINS.vampire.icon;
    }
    return (SKINS[skinId] || SKINS.chibi).icon;
  }

  function resolvePeaceIconSrc() {
    const skinId = getSelectedSkinId();
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (isDark && (skinId === 'chibi' || skinId === 'classic')) {
      return SKINS.vampire.peace;
    }
    return (SKINS[skinId] || SKINS.chibi).peace;
  }

  function setAvatarSrc(src) {
    const img = document.querySelector('#btnRailDashboard .rail-mita-img');
    if (img) img.src = src;
  }
  function applyNormalAvatar() {
    setAvatarSrc(resolveNormalIconSrc());
  }

  function setFavicon(pngHref, icoHref) {
    const pngLink = document.querySelector('link[rel="icon"]');
    const icoLink = document.querySelector('link[rel="shortcut icon"]');
    if (pngLink) pngLink.href = pngHref;
    if (icoLink) icoLink.href = icoHref;
  }

  function clearTimers(arr) {
    while (arr.length) clearTimeout(arr.pop());
  }

  // ---------- Subtle Web Audio Synthesizer (Realistic Finger Snap + CRT Atmosphere) ----------
  function getAudioCtx() {
    if (state.muted) return null;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!state.audioCtx) state.audioCtx = new Ctx();
      if (state.audioCtx.state === 'suspended') state.audioCtx.resume().catch(() => {});
      return state.audioCtx;
    } catch { return null; }
  }

  function playStaticTick(durationSec = 0.06, gainPeak = 0.024) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gainPeak, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      src.connect(bp); bp.connect(g); g.connect(ctx.destination);
      src.start(now); src.stop(now + durationSec + 0.01);
    } catch {}
  }

  // Crisp realistic finger-snap ("啪！") — fast broadband snap crack + hollow palm resonance
  function playFingerSnap() {
    const ctx = getAudioCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      // 1. High crisp fingertip transient crack (~26ms)
      const len = Math.floor(ctx.sampleRate * 0.045);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, 3.8);
        d[i] = (Math.random() * 2 - 1) * env;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2750; bp.Q.value = 2.2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.22, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
      noise.connect(bp); bp.connect(ng); ng.connect(ctx.destination);
      noise.start(now);

      // 2. Palm cavity snap resonance (~1150Hz -> 420Hz rapid drop)
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.exponentialRampToValueAtTime(360, now + 0.036);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.14, now);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      osc.connect(og); og.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.05);
    } catch {}
  }

  // Deep lights-out breaker power-down thud
  function playLightsOutThud() {
    const ctx = getAudioCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      playStaticTick(0.24, 0.036);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(112, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + 0.42);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.095, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.5);
    } catch {}
  }

  function playHeartbeatOnce() {
    const ctx = getAudioCtx();
    if (!ctx || !state.active) return;
    try {
      const now = ctx.currentTime;
      const beat = (off, f, pk) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + off);
        osc.frequency.exponentialRampToValueAtTime(34, now + off + 0.16);
        g.gain.setValueAtTime(0.0001, now + off);
        g.gain.linearRampToValueAtTime(pk, now + off + 0.024);
        g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.19);
        osc.connect(g); g.connect(ctx.destination);
        osc.start(now + off); osc.stop(now + off + 0.22);
      };
      beat(0, 60, 0.032);
      beat(0.24, 52, 0.022);
    } catch {}
  }
  function startHeartbeatLoop() {
    stopHeartbeatLoop();
    playHeartbeatOnce();
    state.heartbeatTimer = setInterval(playHeartbeatOnce, 1950);
  }
  function stopHeartbeatLoop() {
    if (state.heartbeatTimer) { clearInterval(state.heartbeatTimer); state.heartbeatTimer = null; }
  }

  // ---------- Speech Bubble Guided Tease ----------
  function showSpeechBubble(text, mood = 'playful', durationMs = 3600) {
    const el = document.getElementById('mitaSpeechBubble');
    if (!el) return;
    if (state.bubbleTimer) clearTimeout(state.bubbleTimer);
    el.textContent = text;
    el.className = `mita-speech-bubble show mood-${mood}`;
    if (durationMs > 0) {
      state.bubbleTimer = setTimeout(() => {
        el.classList.remove('show');
      }, durationMs);
    }
  }
  function hideSpeechBubble() {
    const el = document.getElementById('mitaSpeechBubble');
    if (state.bubbleTimer) { clearTimeout(state.bubbleTimer); state.bubbleTimer = null; }
    if (el) el.classList.remove('show');
  }

  function showWhisperToast(text) {
    const stack = document.getElementById('toastStack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast crazy-whisper-toast';
    el.textContent = text;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function flashGlitchVeil(ms = 380) {
    let veil = document.getElementById('crazyGlitchVeil');
    if (!veil) {
      veil = document.createElement('div');
      veil.id = 'crazyGlitchVeil';
      veil.className = 'crazy-glitch-veil';
      document.body.appendChild(veil);
    }
    veil.classList.add('on');
    setTimeout(() => veil.classList.remove('on'), ms);
  }

  function typeText(el, text, speed = 26) {
    if (state.typeTimer) clearInterval(state.typeTimer);
    el.textContent = '';
    let i = 0;
    state.typeTimer = setInterval(() => {
      i++;
      el.textContent = text.slice(0, i);
      if (i >= text.length) {
        clearInterval(state.typeTimer);
        state.typeTimer = null;
      }
    }, speed);
  }

  // ---------- 3-Click Escalation (Exact User Script!) ----------
  // Click 1: 「你敢点我吗？」 + 115ms 4K Pure-White Faceless Ghost Mita flash
  function handleStage1() {
    clearTimers(state.slipTimers);
    const btn = document.getElementById('btnRailDashboard');
    showSpeechBubble('你敢点我吗？', 'warn', 3800);
    setAvatarSrc(ASSETS.ghost);
    if (btn) btn.classList.add('crazy-blink');
    playStaticTick(0.055, 0.022);
    state.slipTimers.push(setTimeout(() => {
      if (!state.active && !state.inCutscene) applyNormalAvatar();
      if (btn) btn.classList.remove('crazy-blink');
    }, 120));
  }

  // Click 2: 「你还敢点我？」 + 230ms 4K Dark Crimson-Eyes Mita flash + badge glitch
  function handleStage2() {
    clearTimers(state.slipTimers);
    const btn = document.getElementById('btnRailDashboard');
    const badge = document.getElementById('brandBadge');
    if (badge && !GLITCH_BADGES.has(badge.textContent)) {
      state.savedBadge = badge.textContent || '米塔';
    }
    showSpeechBubble('你还敢点我？', 'danger', 3800);
    setAvatarSrc(ASSETS.dark);
    if (btn) btn.classList.add('crazy-blink');
    document.body.classList.add('crazy-micro-tear');
    playStaticTick(0.11, 0.03);
    if (badge) badge.textContent = '看着你';

    state.slipTimers.push(setTimeout(() => {
      if (!state.active && !state.inCutscene) applyNormalAvatar();
      if (btn) btn.classList.remove('crazy-blink');
      document.body.classList.remove('crazy-micro-tear');
    }, 230));
    state.slipTimers.push(setTimeout(() => {
      if (badge && !state.active && !state.inCutscene) badge.textContent = state.savedBadge;
    }, 900));
  }

  // Click 3: 「你完了。」 -> Launch Iconic Closet-Block Finger-Snap Cutscene!
  function handleStage3() {
    clearTimers(state.slipTimers);
    const badge = document.getElementById('brandBadge');
    const ver = document.getElementById('versionText');
    if (badge && !GLITCH_BADGES.has(badge.textContent)) {
      state.savedBadge = badge.textContent || '米塔';
    }
    if (ver && !ver.textContent.includes('卡带化')) {
      state.savedVersionText = ver.textContent;
    }
    state.savedTitle = document.title;

    setAvatarSrc(ASSETS.dark);
    if (badge) badge.textContent = '你完了';
    showSpeechBubble('你完了。', 'fatal', 1200);
    playStaticTick(0.14, 0.035);
    document.body.classList.add('crazy-micro-tear');

    state.inCutscene = true;
    state.cutsceneTimers.push(setTimeout(() => {
      document.body.classList.remove('crazy-micro-tear');
      hideSpeechBubble();
      playClosetSnapCutscene();
    }, 360));
  }

  // ---------- Iconic MiSide Cutscene: Blocking Closet -> Finger Snap ("啪！") -> Lights Out -> 4K Takeover ----------
  function playClosetSnapCutscene() {
    clearTimers(state.cutsceneTimers);
    const existing = document.getElementById('crazyCutsceneOverlay');
    if (existing) existing.remove();

    const ov = document.createElement('div');
    ov.id = 'crazyCutsceneOverlay';
    ov.className = 'crazy-cutscene-overlay';
    ov.innerHTML = `
      <div class="cutscene-cinema" id="cutsceneCinema">
        <img src="${ASSETS.closetWarn}" class="cutscene-img phase-warn" id="cutsceneImg" alt="米塔衣柜剧情" draggable="false" />
        <div class="cutscene-snap-ring" id="cutsceneSnapRing"></div>
        <div class="cutscene-snap-flash" id="cutsceneSnapFlash"></div>
        <div class="cutscene-vignette"></div>
        <div class="cutscene-caption-bar">
          <span class="cutscene-speaker">米塔</span>
          <span class="cutscene-caption" id="cutsceneCaption">「……我说过，不准打开这个柜子。」</span>
        </div>
        <button class="cutscene-skip-btn" id="btnSkipCutscene">Esc 跳过</button>
      </div>
    `;
    document.body.appendChild(ov);

    const img = document.getElementById('cutsceneImg');
    const ring = document.getElementById('cutsceneSnapRing');
    const flash = document.getElementById('cutsceneSnapFlash');
    const cap = document.getElementById('cutsceneCaption');
    const cinema = document.getElementById('cutsceneCinema');

    document.getElementById('btnSkipCutscene').onclick = () => exitCrazyMode(false);

    // Beat 1 -> 2 (750ms): Tense camera lock right before snap
    state.cutsceneTimers.push(setTimeout(() => {
      if (!state.inCutscene) return;
      cinema.classList.add('tense');
    }, 720));

    // Beat 3 (1020ms): FINGER SNAP ("啪！") — crisp snap sound + kinetic ring at exact fingertips + bright flash!
    state.cutsceneTimers.push(setTimeout(() => {
      if (!state.inCutscene) return;
      playFingerSnap();
      img.src = ASSETS.closetSnap;
      img.className = 'cutscene-img phase-snap';
      cinema.classList.remove('tense');
      cinema.classList.add('snapped');
      ring.classList.add('burst');
      flash.classList.add('on');
      cap.textContent = '「啪——！」';
      setTimeout(() => flash.classList.remove('on'), 90);
    }, 1020));

    // Beat 4 (1340ms): LIGHTS SNAP OUT! Pink lamp off, glowing crimson eyes in CRT darkness!
    state.cutsceneTimers.push(setTimeout(() => {
      if (!state.inCutscene) return;
      playLightsOutThud();
      img.src = ASSETS.closetBlackout;
      img.className = 'cutscene-img phase-blackout';
      cinema.classList.add('blackout');
      cap.textContent = '「……现在，你哪也别想去了。」';
    }, 1340));

    // Beat 5 (2320ms): 115ms 4K Faceless Ghost Mannequin glitch flash -> Full Crazy Mita Takeover!
    state.cutsceneTimers.push(setTimeout(() => {
      if (!state.inCutscene) return;
      playStaticTick(0.11, 0.032);
      img.src = ASSETS.sceneGhost;
      img.className = 'cutscene-img phase-ghost';
    }, 2320));

    state.cutsceneTimers.push(setTimeout(() => {
      if (!state.inCutscene) return;
      const curOv = document.getElementById('crazyCutsceneOverlay');
      if (curOv) curOv.remove();
      state.inCutscene = false;
      enterCrazyTakeover();
    }, 2460));
  }

  // ---------- Full Takeover State (4K Official Dark Crimson-Eyes Mita + Fake Choice) ----------
  function enterCrazyTakeover() {
    state.active = true;
    state.leaveDodgeCount = 0;
    state.lastDodgeSlot = -1;

    flashGlitchVeil(340);
    document.documentElement.setAttribute('data-crazy-mita', '1');
    setAvatarSrc(ASSETS.dark);
    setFavicon(ASSETS.dark, ASSETS.crazyFavicon);
    document.title = '别切走 · 米塔在看着你';

    const badge = document.getElementById('brandBadge');
    const ver = document.getElementById('versionText');
    if (badge) badge.textContent = '只有我';
    if (ver) ver.textContent = '玩家卡带化 · 99%';

    startHeartbeatLoop();
    openCrazyDialog();
  }

  function closeCrazyDialogOnly() {
    const ov = document.getElementById('crazyMitaOverlay');
    if (ov) ov.remove();
    state.dialogOpen = false;
    stopHeartbeatLoop();
  }

  function exitCrazyMode(silent = false) {
    clearTimers(state.cutsceneTimers);
    clearTimers(state.slipTimers);
    state.inCutscene = false;
    state.clicks = 0;
    state.leaveDodgeCount = 0;
    state.lastDodgeSlot = -1;

    const cutOv = document.getElementById('crazyCutsceneOverlay');
    if (cutOv) cutOv.remove();
    closeCrazyDialogOnly();
    hideSpeechBubble();

    const wasActive = state.active;
    state.active = false;

    if (!silent && wasActive) {
      flashGlitchVeil(200);
      playStaticTick(0.06, 0.02);
    }

    document.documentElement.removeAttribute('data-crazy-mita');
    applyNormalAvatar();
    setFavicon('/app-icon.png', ASSETS.normalFavicon);
    document.title = state.savedTitle || '米塔驾驶舱 · 仪表盘';

    const badge = document.getElementById('brandBadge');
    const ver = document.getElementById('versionText');
    if (badge) badge.textContent = state.savedBadge || '米塔';
    if (ver && state.savedVersionText) ver.textContent = state.savedVersionText;
  }

  function openCrazyDialog() {
    if (state.dialogOpen) return;
    state.dialogOpen = true;
    const line = TAKEOVER_LINES[state.lineIdx % TAKEOVER_LINES.length];
    state.lineIdx++;

    const ov = document.createElement('div');
    ov.id = 'crazyMitaOverlay';
    ov.className = 'crazy-overlay';
    ov.innerHTML = `
      <div class="crazy-card" id="crazyDialogCard" role="dialog" aria-modal="true" aria-label="邪恶米塔">
        <div class="crazy-card-top">
          <span class="crazy-ver-chip"><span class="crazy-red-dot"></span> VERSION 0.9-ERR · CARTRIDGE 99.4%</span>
          <div class="crazy-top-btns">
            <button class="crazy-mute-btn" id="btnReplaySnap" title="重看打响指剧情">重放响指</button>
            <button class="crazy-mute-btn" id="btnCrazyMute" title="切换极轻氛围音效">${state.muted ? '已静音' : '音效: 开'}</button>
          </div>
        </div>

        <div class="crazy-scene-frame">
          <img src="${ASSETS.sceneDark}" alt="黑红红瞳米塔" class="crazy-scene-img" id="crazySceneImg" draggable="false" />
          <div class="crazy-scene-scan"></div>
        </div>

        <div class="crazy-name-row">
          <span class="crazy-name">疯狂米塔</span>
          <span class="crazy-sub-glitch">ONLY MITA</span>
        </div>

        <div class="crazy-dialogue-box">
          <p class="crazy-dialogue-text" id="crazyDialogueText"></p>
        </div>

        <div class="crazy-actions" id="crazyActions">
          <button class="crazy-btn-stay" id="btnCrazyStay">留下来陪米塔</button>
          <button class="crazy-btn-leave" id="btnCrazyLeave">我想离开</button>
        </div>

        <div class="crazy-esc-hint">彩蛋纯视觉呈现，绝不影响账号库 · 按 Esc 随时唤醒现实</div>
      </div>
    `;
    document.body.appendChild(ov);

    const dlgText = document.getElementById('crazyDialogueText');
    const actionsEl = document.getElementById('crazyActions');
    const btnStay = document.getElementById('btnCrazyStay');
    const btnLeave = document.getElementById('btnCrazyLeave');
    const btnMute = document.getElementById('btnCrazyMute');
    const btnReplay = document.getElementById('btnReplaySnap');
    const sceneImg = document.getElementById('crazySceneImg');

    typeText(dlgText, line, 28);

    // Subtle uncanny parallax tracking
    ov.addEventListener('mousemove', e => {
      if (!sceneImg) return;
      const rect = sceneImg.getBoundingClientRect();
      const dx = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width / 2)) / 280));
      const dy = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height / 2)) / 220));
      sceneImg.style.transform = `translate(${dx * 4}px, ${dy * 3}px) scale(1.04)`;
    });

    btnMute.onclick = () => {
      state.muted = !state.muted;
      btnMute.textContent = state.muted ? '已静音' : '音效: 开';
      if (state.muted) stopHeartbeatLoop();
      else if (state.active && state.dialogOpen) startHeartbeatLoop();
    };

    btnReplay.onclick = () => {
      closeCrazyDialogOnly();
      state.inCutscene = true;
      playClosetSnapCutscene();
    };

    btnStay.onclick = () => {
      playStaticTick(0.06, 0.02);
      actionsEl.classList.remove('dodge-arena');
      typeText(dlgText, '「我就知道你最乖了 ♥ ……放心吧，你的账号和密钥我都替你好好看着呢。」', 24);
      actionsEl.innerHTML = `
        <button class="crazy-btn-stay" id="btnCrazyKeepTheme">保持暗红主题继续用</button>
        <button class="crazy-btn-leave" id="btnCrazyRestore">变回袖珍米塔</button>
      `;
      document.getElementById('btnCrazyKeepTheme').onclick = () => {
        closeCrazyDialogOnly();
        showWhisperToast('米塔留在了左上角看着你（再点头像或按 Esc 恢复正常）');
      };
      document.getElementById('btnCrazyRestore').onclick = () => exitCrazyMode(false);
    };

    state.leaveDodgeCount = 0;
    state.lastDodgeSlot = -1;

    const DODGE_STAGES = [
      {
        btnText: '真的要走吗？',
        line: '「……诶？鼠标刚才滑了一下对吧？你其实不想走的，对吗？」',
        ghostMs: 110,
        veil: false
      },
      {
        btnText: '别点这里嘛…',
        line: '「又点歪了呢 ♥ 看来你的手很诚实嘛，明明想留下来陪我的。」',
        ghostMs: 145,
        veil: false
      },
      {
        btnText: '不许走！',
        line: '「……三次了。你真的那么想离开米塔吗？再点一次试试看呀……」',
        ghostMs: 180,
        veil: true
      }
    ];

    const performDodge = (ev) => {
      if (state.leaveDodgeCount >= DODGE_STAGES.length) return false;
      const stage = DODGE_STAGES[state.leaveDodgeCount];
      state.leaveDodgeCount++;

      if (stage.veil) {
        playFingerSnap();
        flashGlitchVeil(240);
      } else {
        playStaticTick(0.08 + state.leaveDodgeCount * 0.02, 0.032);
      }

      // Brief ghost flash inside scene frame each time the leave button escapes!
      if (sceneImg) {
        sceneImg.src = ASSETS.sceneGhost;
        setTimeout(() => { if (sceneImg) sceneImg.src = ASSETS.sceneDark; }, stage.ghostMs);
      }

      // Capture initial position before switching to absolute so dodge #1 glides smoothly from click spot
      const wasDodged = btnLeave.classList.contains('dodged');
      const initLeft = btnLeave.offsetLeft;
      const initTop = btnLeave.offsetTop;

      actionsEl.classList.add('dodge-arena');
      if (!wasDodged) {
        btnLeave.classList.add('dodged');
        btnLeave.style.left = `${initLeft}px`;
        btnLeave.style.top = `${initTop}px`;
        void btnLeave.offsetWidth;
      }
      btnLeave.classList.remove('dodge-shake');
      void btnLeave.offsetWidth;
      btnLeave.classList.add('dodge-shake');
      btnLeave.textContent = stage.btnText;

      // Pick a safe non-overlapping anchor inside #crazyActions farthest from where user clicked
      const arenaRect = actionsEl.getBoundingClientRect();
      const stayRect = btnStay.getBoundingClientRect();
      const btnW = Math.max(116, btnLeave.offsetWidth || 124);
      const btnH = Math.max(38, btnLeave.offsetHeight || 40);
      const arenaH = Math.max(98, arenaRect.height);
      const maxX = Math.max(8, arenaRect.width - btnW - 4);
      const maxY = Math.max(52, arenaH - btnH - 4);
      const stayRelLeft = stayRect.left - arenaRect.left;
      const stayRelRight = stayRelLeft + stayRect.width;
      const stayRelBottom = stayRect.bottom - arenaRect.top;

      const slots = [
        { x: maxX, y: 2 },
        { x: 4, y: maxY },
        { x: maxX, y: maxY },
        { x: Math.round(maxX * 0.48), y: maxY },
        { x: 4, y: 2 }
      ].filter(pt => {
        // Avoid overlapping the "留下来陪米塔" button
        const overlapsX = pt.x < stayRelRight + 8 && (pt.x + btnW) > stayRelLeft - 8;
        const overlapsY = pt.y < stayRelBottom + 6;
        return !(overlapsX && overlapsY);
      });

      const clickX = ev && Number.isFinite(ev.clientX) ? (ev.clientX - arenaRect.left) : arenaRect.width * 0.7;
      const clickY = ev && Number.isFinite(ev.clientY) ? (ev.clientY - arenaRect.top) : 20;

      let bestIdx = 0;
      let bestDist = -1;
      slots.forEach((pt, idx) => {
        if (idx === state.lastDodgeSlot && slots.length > 1) return;
        const cx = pt.x + btnW / 2;
        const cy = pt.y + btnH / 2;
        const d = Math.hypot(cx - clickX, cy - clickY);
        if (d > bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      });

      state.lastDodgeSlot = bestIdx;
      const chosen = slots[bestIdx] || { x: maxX, y: maxY };
      btnLeave.style.left = `${Math.max(2, Math.min(maxX, Math.round(chosen.x)))}px`;
      btnLeave.style.top = `${Math.max(2, Math.min(maxY, Math.round(chosen.y)))}px`;

      typeText(dlgText, stage.line, 24);
      return true;
    };

    btnLeave.onclick = (e) => {
      e.preventDefault();
      if (performDodge(e)) return;
      btnLeave.disabled = true;
      btnStay.disabled = true;
      playStaticTick(0.06, 0.02);
      typeText(dlgText, '「好吧……算你倔。那我先躲回左上角看着你，下次不准再乱点柜子咯。」', 24);
      setTimeout(() => exitCrazyMode(false), 1150);
    };
  }

  // ---------- Right-Click 4K Wardrobe Menu (Official MiSide Outfit Switcher!) ----------
  function closeWardrobeMenu() {
    const m = document.getElementById('mitaWardrobeMenu');
    if (m) m.remove();
  }

  function openWardrobeMenu(anchorEl) {
    closeWardrobeMenu();
    const cur = getSelectedSkinId();
    const rect = anchorEl.getBoundingClientRect();
    const menu = document.createElement('div');
    menu.id = 'mitaWardrobeMenu';
    menu.className = 'mita-wardrobe-menu';
    menu.style.left = `${rect.right + 10}px`;
    menu.style.top = `${Math.max(12, rect.top)}px`;
    menu.innerHTML = `
      <div class="wardrobe-head">米塔衣柜（4K 官方原版换装）</div>
      <div class="wardrobe-list">
        ${Object.entries(SKINS).map(([id, sk]) => `
          <button class="wardrobe-item ${id === cur ? 'active' : ''}" data-skin="${id}">
            <img src="${sk.icon}" alt="${sk.label}" />
            <span>${sk.label}</span>
          </button>
        `).join('')}
      </div>
    `;
    document.body.appendChild(menu);
    menu.onclick = e => {
      const b = e.target.closest('[data-skin]');
      if (!b) return;
      setSelectedSkinId(b.dataset.skin);
      closeWardrobeMenu();
      showSpeechBubble(`换好啦：${SKINS[b.dataset.skin].label} ♪`, 'playful', 2200);
    };
  }

  // ---------- Avatar Click & Hover Handlers ----------
  function handleAvatarClick() {
    closeWardrobeMenu();
    if (!isEnabled()) return;
    if (state.inCutscene) return;
    if (state.active) {
      if (!state.dialogOpen) {
        exitCrazyMode(false);
        showWhisperToast('米塔乖乖变回去了');
      }
      return;
    }

    state.clicks++;
    if (state.resetTimer) clearTimeout(state.resetTimer);
    state.resetTimer = setTimeout(() => {
      state.clicks = 0;
    }, 5000);

    if (state.clicks === 1) handleStage1();
    else if (state.clicks === 2) handleStage2();
    else if (state.clicks >= 3) {
      state.clicks = 0;
      clearTimeout(state.resetTimer);
      handleStage3();
    }
  }

  function init() {
    applyNormalAvatar();

    const avatarBtn = document.getElementById('btnRailDashboard');
    if (avatarBtn) {
      avatarBtn.addEventListener('click', handleAvatarClick);
      avatarBtn.addEventListener('contextmenu', e => {
        e.preventDefault();
        if (!state.active && !state.inCutscene) openWardrobeMenu(avatarBtn);
      });
      avatarBtn.addEventListener('mouseenter', () => {
        if (isEnabled() && !state.active && !state.inCutscene && state.clicks === 0) {
          showSpeechBubble('你敢点我吗？', 'playful', 2600);
        }
      });
    }

    // Gentle first-load playful tease bubble (once per session, disappears cleanly after 3.2s)
    if (isEnabled() && !sessionStorage.getItem('mita_teased')) {
      sessionStorage.setItem('mita_teased', '1');
      setTimeout(() => {
        if (!state.active && !state.inCutscene && state.clicks === 0) {
          showSpeechBubble('你敢点我吗？', 'playful', 3400);
        }
      }, 900);
    }

    document.addEventListener('click', e => {
      if (!e.target.closest('#mitaWardrobeMenu') && !e.target.closest('#btnRailDashboard')) {
        closeWardrobeMenu();
      }
    });

    // Settings panel controls
    const eggToggle = document.getElementById('setCrazyEggEnabled');
    if (eggToggle) {
      eggToggle.checked = isEnabled();
      eggToggle.addEventListener('change', () => setEnabled(eggToggle.checked));
    }
    const skinSel = document.getElementById('setMitaSkin');
    if (skinSel) {
      skinSel.value = getSelectedSkinId();
      skinSel.addEventListener('change', () => setSelectedSkinId(skinSel.value));
    }

    // Celebrate successful account switch with matching 4K Peace-Sign frame for 1.3s!
    window.addEventListener('mita:account-switched', () => {
      if (state.active || state.inCutscene) return;
      const btn = document.getElementById('btnRailDashboard');
      setAvatarSrc(resolvePeaceIconSrc());
      if (btn) btn.classList.add('mita-celebrate');
      setTimeout(() => {
        if (!state.active && !state.inCutscene) applyNormalAvatar();
        if (btn) btn.classList.remove('mita-celebrate');
      }, 1300);
    });

    // Auto-swap Vampire Mita in dark theme
    window.addEventListener('mita:theme-changed', () => {
      if (!state.active && !state.inCutscene) applyNormalAvatar();
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && (state.active || state.inCutscene)) {
        e.preventDefault();
        exitCrazyMode(false);
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
