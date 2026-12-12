/* ============================================================
   NEXUS · 星穹导航  |  前台交互
   ============================================================ */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const state = {
    data: null,
    query: '',
    category: 'all',
    engineIndex: 0,
    loading: true,
  };

  const PALETTE = [
    ['#00e5ff', '#7c4dff'],
    ['#39ff88', '#00b4d8'],
    ['#ff8a3d', '#ff2e63'],
    ['#7c4dff', '#ff4fd8'],
    ['#00d4ff', '#0066ff'],
    ['#ffd166', '#ff6b6b'],
    ['#00f5a0', '#00d9f5'],
    ['#a78bfa', '#22d3ee'],
  ];

  /* ---------------------------- 工具 ---------------------------- */
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlight(text) {
    const safe = escapeHtml(text);
    const q = state.query.trim();
    if (!q) return safe;
    try {
      return safe.replace(new RegExp(`(${escapeRegExp(escapeHtml(q))})`, 'gi'), '<mark>$1</mark>');
    } catch (e) {
      return safe;
    }
  }

  function pickColor(name) {
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
    return PALETTE[hash % PALETTE.length];
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  /* ---------------------------- 交互音效 ---------------------------- */
  /* Web Audio 实时合成，零外部音频文件；受浏览器策略限制，首次点击后才能发声 */
  const sfx = {
    enabled: (() => {
      try { return localStorage.getItem('nexus_sfx') !== 'off'; } catch (_) { return true; }
    })(),
    ctx: null,
    lastHover: 0,

    /** 首次用户交互时创建 / 恢复音频上下文 */
    wake() {
      if (!this.enabled) return;
      try {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          this.ctx = new AC();
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
      } catch (_) {
        this.ctx = null;
      }
    },

    /** 合成一个短促滑音 */
    tone(freq, slide, vol, dur, type) {
      if (!this.enabled) return;
      this.wake();
      if (!this.ctx) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(slide, t + dur);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    },

    /** 划过卡片：极轻的短 tick，带节流 */
    hover() {
      const now = performance.now();
      if (now - this.lastHover < 90) return;
      this.lastHover = now;
      this.tone(1150, 820, 0.035, 0.06, 'sine');
    },

    /** 点击卡片：清脆的科技 blip */
    click() {
      this.tone(560, 960, 0.1, 0.13, 'triangle');
      this.tone(1180, 1560, 0.028, 0.08, 'sine');
    },
  };

  /* ---------------------------- 数据 ---------------------------- */
  async function loadData() {
    state.loading = true;
    loadStart();
    renderSkeleton();
    try {
      const res = await fetch('/api/data', { headers: { accept: 'application/json' } });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
      state.data = data;
      state.loading = false;
      applySettings(data.settings);
      renderAll();
      loadEnd();
      finishBoot();
    } catch (err) {
      state.loading = false;
      loadEnd();
      finishBoot();
      $('#grid').innerHTML = '';
      $('#emptyBox').hidden = true;
      $('#errorBox').hidden = false;
      $('#errorTip').textContent = `接口返回：${err.message}`;
      console.error('[NEXUS] 加载失败', err);
    }
  }

  function applySettings(settings) {
    if (!settings) return;
    if (settings.title) {
      const [main, ...rest] = settings.title.split(/\s+/);
      $('#brandTitle').textContent = main || 'NEXUS';
      if (rest.length) $('#brandSub').textContent = rest.join(' ');
      document.title = settings.title;
      const heroMain = $('#heroTitleMain');
      const heroSub = $('#heroTitleSub');
      if (heroMain) heroMain.textContent = main || 'NEXUS';
      if (heroSub) heroSub.textContent = rest.join(' ');
    }
    if (settings.subtitle) $('#heroSub').textContent = settings.subtitle;
    if (settings.footerText) $('#footerText').textContent = settings.footerText;

    if (settings.logo) {
      const mark = $('#brandMark');
      mark.innerHTML = `<img src="${escapeHtml(settings.logo)}" alt="" style="width:100%;height:100%;object-fit:cover" />`;
      mark.style.clipPath = 'none';
      mark.style.borderRadius = '11px';
      mark.style.background = 'transparent';
    }

    if (Array.isArray(settings.engines) && settings.engines.length) {
      state.engines = settings.engines;
      state.engineIndex = 0;
      renderEngineMenu();
      $('#engineLabel').textContent = settings.engines[0].name;
    } else {
      state.engines = [{ name: '百度', url: 'https://www.baidu.com/s?wd=' }];
    }

    // 背景动效开关：canvas、网格、星云、极光一起控制
    const bgOff = settings.bgEffect === false;
    ['#bg', '.grid-overlay', '.nebula', '.aurora'].forEach((sel) => {
      const el = $(sel);
      if (el) el.style.display = bgOff ? 'none' : '';
    });
  }

  /* ---------------------------- 渲染 ---------------------------- */
  function renderSkeleton() {
    const grid = $('#grid');
    grid.innerHTML = Array.from({ length: 8 }, () => '<div class="skeleton"></div>').join('');
    $('#emptyBox').hidden = true;
    $('#errorBox').hidden = true;
    $('#catBar').innerHTML = '';
  }

  function renderAll() {
    renderCatBar();
    renderGrid();
    const sites = state.data.sites.length;
    const cats = state.data.categories.length;
    $('#statText').textContent = `已收录 ${sites} 个站点 · ${cats} 个分类`;
  }

  function renderCatBar() {
    if (!state.data) return;
    const { categories, sites } = state.data;
    const counts = {};
    sites.forEach((s) => { counts[s.category_id] = (counts[s.category_id] || 0) + 1; });

    const items = [
      `<button class="cat-pill ${state.category === 'all' ? 'active' : ''}" data-cat="all">
         <span>全部</span><span class="cnt">${sites.length}</span>
       </button>`,
      ...categories.map(
        (c) => `<button class="cat-pill ${state.category === c.id ? 'active' : ''}" data-cat="${escapeHtml(c.id)}">
                  <span>${escapeHtml(c.icon || '')} ${escapeHtml(c.name)}</span>
                  <span class="cnt">${counts[c.id] || 0}</span>
                </button>`
      ),
    ];
    $('#catBar').innerHTML = items.join('');

    $('#catBar').querySelectorAll('.cat-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.click();
        state.category = btn.dataset.cat;
        renderCatBar();
        renderGrid();
      });
    });
  }

  function getFiltered() {
    if (!state.data) return [];
    const q = state.query.trim().toLowerCase();
    return state.data.sites.filter((s) => {
      if (state.category !== 'all' && s.category_id !== state.category) return false;
      if (!q) return true;
      const haystack = [s.name, s.description, s.url, ...(s.tags || [])].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }

  function renderGrid() {
    const grid = $('#grid');
    const list = getFiltered();

    if (list.length === 0) {
      grid.innerHTML = '';
      $('#emptyBox').hidden = false;
      $('#emptyTip').textContent = state.query
        ? `没有找到与「${state.query}」相关的站点`
        : '这个分类下还没有站点，去后台添加吧';
      return;
    }
    $('#emptyBox').hidden = true;

    grid.innerHTML = list
      .map((s, i) => {
        const [c1, c2] = pickColor(s.name);
        const initial = (s.name || '?').trim().charAt(0).toUpperCase();
        // 没有手动图标时，交给 Worker 自动抓取（带 KV 缓存），失败自动回落为首字母
        const iconSrc = s.icon || `/api/favicon?url=${encodeURIComponent(s.url)}`;
        const iconHtml = `<img src="${escapeHtml(iconSrc)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-f="${escapeHtml(initial)}" onerror="this.parentNode.textContent=this.dataset.f;this.remove()" />`;
        const tags = (s.tags || [])
          .slice(0, 3)
          .map((t) => `<span>${escapeHtml(t)}</span>`)
          .join('');
        return `
          <a class="nav-card" href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer"
             style="--i:${i};--c1:${c1};--c2:${c2}" title="${escapeHtml(s.name)}">
            <div class="card-icon">${iconHtml}</div>
            <div class="card-body">
              <div class="card-name">${highlight(s.name)}<span class="arrow">↗</span></div>
              <div class="card-desc">${highlight(s.description || s.url)}</div>
              ${tags ? `<div class="card-tags">${tags}</div>` : ''}
            </div>
          </a>`;
      })
      .join('');
  }

  /* ---------------------------- 搜索引擎 ---------------------------- */
  function renderEngineMenu() {
    const menu = $('#engineMenu');
    if (!menu) return;
    menu.innerHTML = (state.engines || [])
      .map(
        (e, i) =>
          `<button type="button" data-idx="${i}" class="${i === state.engineIndex ? 'active' : ''}">${escapeHtml(e.name)}</button>`
      )
      .join('');

    menu.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.click();
        state.engineIndex = Number(btn.dataset.idx);
        $('#engineLabel').textContent = state.engines[state.engineIndex].name;
        renderEngineMenu();
        closeEngineMenu();
        $('#heroInput').focus();
      });
    });
  }

  function closeEngineMenu() {
    $('#engineMenu').classList.remove('open');
    $('#engineBtn').setAttribute('aria-expanded', 'false');
  }

  function looksLikeUrl(str) {
    const s = str.trim();
    if (/^https?:\/\//i.test(s)) return true;
    return /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s) && !s.includes(' ');
  }

  function submitSearch(value) {
    const raw = String(value || '').trim();
    if (!raw) return;
    if (looksLikeUrl(raw)) {
      window.open(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`, '_blank', 'noopener');
      return;
    }
    const engine = (state.engines || [])[state.engineIndex] || { name: '百度', url: 'https://www.baidu.com/s?wd=' };
    window.open(engine.url + encodeURIComponent(raw), '_blank', 'noopener');
  }

  /* ---------------------------- 开机动画 ---------------------------- */
  const boot = {
    timer: null,
    started: 0,
    progress: 0,
    done: false,
    lines: ['INITIALIZING', 'LOADING GRID', 'RESOLVING RESOURCES', 'SYSTEM ONLINE'],
  };

  function startBoot() {
    const el = $('#boot');
    if (!el || boot.done) return;
    // 同一浏览器会话只播一次，刷新不再强制等待
    let seen = false;
    try { seen = sessionStorage.getItem('nexus_booted') === '1'; } catch (_) {}
    if (seen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      boot.done = true;
      el.remove();
      const title = $('.hero-title');
      if (title) title.classList.add('reveal');
      return;
    }
    boot.started = Date.now();
    const tick = () => {
      if (boot.done) return;
      boot.progress = Math.min(100, boot.progress + 8 + Math.random() * 16);
      const idx = Math.min(boot.lines.length - 1, Math.floor((boot.progress / 100) * boot.lines.length));
      $('#bootText').textContent = boot.lines[idx];
      $('#bootPercent').textContent = Math.floor(boot.progress) + '%';
      $('#bootFill').style.width = boot.progress + '%';

      if (boot.progress >= 100) {
        boot.timer = null;
        finishBoot();
        return;
      }
      boot.timer = setTimeout(tick, 90 + Math.random() * 60);
    };
    tick();
  }

  function finishBoot() {
    if (boot.done) return;
    if (Date.now() - boot.started < 1100) {
      setTimeout(finishBoot, 200);
      return;
    }
    boot.done = true;
    try { sessionStorage.setItem('nexus_booted', '1'); } catch (_) {}
    if (boot.timer) clearTimeout(boot.timer);
    const el = $('#boot');
    if (el) {
      el.classList.add('done');
      setTimeout(() => el.remove(), 700);
    }
    const title = $('.hero-title');
    if (title) title.classList.add('reveal');
  }

  /* ---------------------------- 加载进度条 ---------------------------- */
  function loadStart() {
    const bar = $('#loadBar');
    if (!bar) return;
    bar.style.transition = 'none';
    bar.style.opacity = '1';
    bar.style.width = '0%';
    requestAnimationFrame(() => {
      bar.style.transition = 'width 0.5s cubic-bezier(0.2,0.8,0.2,1), opacity 0.4s';
      bar.style.width = '38%';
    });
  }

  function loadEnd() {
    const bar = $('#loadBar');
    if (!bar) return;
    bar.style.width = '100%';
    setTimeout(() => { bar.style.opacity = '0'; }, 280);
  }

  /* ---------------------------- 随机站点 ---------------------------- */
  function openRandomSite() {
    if (!state.data) return;
    const pool = getFiltered();
    const list = pool.length ? pool : state.data.sites;
    if (!list.length) { toast('还没有可跳转的站点'); return; }
    const site = list[Math.floor(Math.random() * list.length)];
    window.open(site.url, '_blank', 'noopener');
    toast(`随机打开：${site.name}`);
  }

  /* ---------------------------- 时钟 ---------------------------- */
  function startClock() {
    const timeEl = $('#clockTime');
    const dateEl = $('#clockDate');
    const pad = (n) => String(n).padStart(2, '0');
    const tick = () => {
      const d = new Date();
      timeEl.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      dateEl.textContent = `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${'日一二三四五六'[d.getDay()]}`;
    };
    tick();
    setInterval(tick, 1000);
  }

  /* ---------------------------- 音效开关 ---------------------------- */
  const ICON_SOUND_ON =
    '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 9v6h4l5 4V5L8 9H4Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M16.5 8.6a5 5 0 0 1 0 6.8M19.2 5.8a9 9 0 0 1 0 12.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICON_SOUND_OFF =
    '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 9v6h4l5 4V5L8 9H4Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m17 9 5 6m0-6-5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  function syncSoundIcon() {
    const btn = $('#soundToggle');
    if (!btn) return;
    btn.innerHTML = sfx.enabled ? ICON_SOUND_ON : ICON_SOUND_OFF;
    btn.title = sfx.enabled ? '关闭交互音效' : '开启交互音效';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', String(sfx.enabled));
  }

  function initSfx() {
    syncSoundIcon();
    const btn = $('#soundToggle');
    if (btn) {
      btn.addEventListener('click', () => {
        sfx.enabled = !sfx.enabled;
        try { localStorage.setItem('nexus_sfx', sfx.enabled ? 'on' : 'off'); } catch (_) {}
        syncSoundIcon();
        if (sfx.enabled) { sfx.wake(); sfx.click(); }
        toast(sfx.enabled ? '交互音效已开启' : '交互音效已关闭');
      });
    }
    // 浏览器自动播放策略：首次交互后才唤醒音频上下文
    // pointerdown 覆盖现代浏览器；touchstart/mousedown/keydown 兜底老版 iOS Safari 等
    const wakeEvents = ['pointerdown', 'touchstart', 'mousedown', 'keydown'];
    const wakeOnce = () => {
      sfx.wake();
      wakeEvents.forEach((ev) => document.removeEventListener(ev, wakeOnce));
    };
    wakeEvents.forEach((ev) => document.addEventListener(ev, wakeOnce, { passive: true }));
  }

  /* ---------------------------- 主题 ---------------------------- */
  const ICON_MOON =
    '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  const ICON_SUN =
    '<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  function syncThemeIcon() {
    const btn = $('#themeToggle');
    if (!btn) return;
    const light = document.documentElement.dataset.theme === 'light';
    btn.innerHTML = light ? ICON_SUN : ICON_MOON;
    btn.title = light ? '切换到深色主题' : '切换到浅色主题';
  }

  function initTheme() {
    const saved = localStorage.getItem('nexus_theme');
    if (saved) document.documentElement.dataset.theme = saved;
    syncThemeIcon();

    $('#themeToggle').addEventListener('click', () => {
      sfx.click();
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      localStorage.setItem('nexus_theme', next);
      syncThemeIcon();
      window.dispatchEvent(new Event('nexus-theme'));
    });
  }

  /* ---------------------------- 粒子背景 ---------------------------- */
  function initCanvas() {
    const canvas = $('#bg');
    const ctx = canvas.getContext('2d');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dots = [], stars = [], meteors = [], raf = null;
    let lastMeteor = 0, nextMeteorGap = 4500;
    const mouse = { x: -9999, y: -9999 };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    /* 预渲染发光贴图，避免每帧创建径向渐变 */
    const glowSprite = (() => {
      const size = 64;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.25, 'rgba(190,235,255,0.55)');
      grd.addColorStop(1, 'rgba(120,200,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, size, size);
      return c;
    })();

    function makeStar() {
      const tint = Math.random();
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        r: (0.35 + Math.random() * 1.1) * dpr,
        depth: 0.25 + Math.random() * 0.75,   // 视差深度
        base: 0.35 + Math.random() * 0.55,    // 基础亮度
        phase: Math.random() * Math.PI * 2,   // 闪烁相位
        speed: 0.5 + Math.random() * 1.6,     // 闪烁速度
        vy: (0.008 + Math.random() * 0.022) * dpr,
        glow: Math.random() < 0.07,           // 少量亮星带光晕
        rgb: tint < 0.14 ? '0, 226, 255' : tint < 0.26 ? '176, 158, 255' : '226, 240, 255',
      };
    }

    function spawnMeteor() {
      const dir = Math.random() < 0.5 ? 1 : -1;
      const speed = (5.5 + Math.random() * 5) * dpr;
      const angle = 0.4 + Math.random() * 0.2;
      meteors.push({
        x: dir === 1 ? -30 * dpr : w + 30 * dpr,
        y: Math.random() * h * 0.55,
        vx: dir * speed * Math.cos(angle),
        vy: speed * Math.sin(angle),
        len: (100 + Math.random() * 90) * dpr,
        life: 1,
        decay: 0.009 + Math.random() * 0.006,
      });
      if (meteors.length > 2) meteors.shift();
    }

    function resize() {
      w = canvas.width = Math.floor(window.innerWidth * dpr);
      h = canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = window.innerWidth + 'px';
      canvas.style.height = window.innerHeight + 'px';
      // 移动端降低连线节点数，避免 O(n²) 计算拖慢帧率
      const isSmall = window.innerWidth < 680;
      const count = Math.min(
        isSmall ? 30 : 80,
        Math.max(16, Math.round((window.innerWidth * window.innerHeight) / (isSmall ? 26000 : 20000)))
      );
      dots = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.28 * dpr,
        vy: (Math.random() - 0.5) * 0.28 * dpr,
        r: (Math.random() * 1.3 + 0.5) * dpr,
      }));

      // 星空层：按面积铺密度，移动端自动减量
      const starCount = Math.min(260, Math.max(70, Math.round((window.innerWidth * window.innerHeight) / 9000)));
      stars = Array.from({ length: starCount }, makeStar);
      meteors = [];
    }

    function draw(now) {
      ctx.clearRect(0, 0, w, h);
      const light = document.documentElement.dataset.theme === 'light';
      const dotRGB = light ? '16, 108, 150' : '120, 220, 255';
      const lineRGB = light ? '0, 118, 168' : '0, 200, 255';
      const dotAlpha = light ? 0.45 : 0.55;
      const lineAlpha = light ? 0.1 : 0.13;
      const maxDist = 140 * dpr;
      const maxDist2 = maxDist * maxDist;
      const time = (now || 0) / 1000;

      // 鼠标视差（-0.5 ~ 0.5）
      const px = (mouse.x - w / 2) / (w || 1);
      const py = (mouse.y - h / 2) / (h || 1);

      /* ---------- 1. 星空层：闪烁 + 视差 + 光晕 ---------- */
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];

        if (!reduce) {
          s.y += s.vy;
          if (s.y > h + 2) {
            s.y = -2;
            s.x = Math.random() * w;
          }
        }

        // 正弦闪烁：0.45 ~ 1.0 之间呼吸
        const twinkle = reduce ? 0.85 : 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * s.speed + s.phase));
        const alpha = s.base * twinkle * (light ? 0.42 : 1);
        const srgb = light ? '36, 78, 128' : s.rgb;
        const x = s.x + (reduce ? 0 : px * s.depth * 16 * dpr);
        const y = s.y + (reduce ? 0 : py * s.depth * 16 * dpr);

        if (s.glow && !light) {
          const gs = s.r * 10;
          ctx.globalAlpha = alpha * 0.8;
          ctx.drawImage(glowSprite, x - gs / 2, y - gs / 2, gs, gs);
          ctx.globalAlpha = 1;
        }

        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${srgb}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';

      /* ---------- 2. 星座连线 ---------- */
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        if (!reduce) {
          d.x += d.vx;
          d.y += d.vy;
          // 鼠标轻微排斥
          const dx = d.x - mouse.x;
          const dy = d.y - mouse.y;
          const dist2 = dx * dx + dy * dy;
          if (dist2 < (120 * dpr) ** 2 && dist2 > 0.01) {
            const f = (1 - Math.sqrt(dist2) / (120 * dpr)) * 0.35;
            d.x += (dx / Math.sqrt(dist2)) * f * 2;
            d.y += (dy / Math.sqrt(dist2)) * f * 2;
          }
          if (d.x < 0 || d.x > w) d.vx *= -1;
          if (d.y < 0 || d.y > h) d.vy *= -1;
          d.x = Math.max(0, Math.min(w, d.x));
          d.y = Math.max(0, Math.min(h, d.y));
        }

        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${dotRGB}, ${dotAlpha})`;
        ctx.fill();

        for (let j = i + 1; j < dots.length; j++) {
          const o = dots[j];
          const dx = d.x - o.x;
          if (dx > maxDist || dx < -maxDist) continue; // 廉价排除，避免无效开方
          const dy = d.y - o.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxDist2) {
            const dist = Math.sqrt(d2);
            ctx.beginPath();
            ctx.moveTo(d.x, d.y);
            ctx.lineTo(o.x, o.y);
            ctx.strokeStyle = `rgba(${lineRGB}, ${lineAlpha * (1 - dist / maxDist)})`;
            ctx.lineWidth = 0.6 * dpr;
            ctx.stroke();
          }
        }
      }

      /* ---------- 3. 流星 ---------- */
      if (!reduce) {
        for (let i = meteors.length - 1; i >= 0; i--) {
          const m = meteors[i];
          m.x += m.vx;
          m.y += m.vy;
          m.life -= m.decay;

          if (m.life <= 0 || m.x < -220 * dpr || m.x > w + 220 * dpr || m.y > h + 120 * dpr) {
            meteors.splice(i, 1);
            continue;
          }

          const mag = Math.hypot(m.vx, m.vy) || 1;
          const tx = m.x - (m.vx / mag) * m.len;
          const ty = m.y - (m.vy / mag) * m.len;

          const headRGB = light ? '24, 112, 168' : '215, 246, 255';
          const tailRGB = light ? '70, 150, 200' : '120, 220, 255';

          const grad = ctx.createLinearGradient(m.x, m.y, tx, ty);
          grad.addColorStop(0, `rgba(${headRGB}, ${(0.9 * m.life).toFixed(3)})`);
          grad.addColorStop(0.35, `rgba(${tailRGB}, ${(0.4 * m.life).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${tailRGB}, 0)`);

          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.6 * dpr;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(m.x, m.y);
          ctx.lineTo(tx, ty);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(m.x, m.y, 1.6 * dpr, 0, Math.PI * 2);
          ctx.fillStyle = light
            ? `rgba(24, 112, 168, ${(0.95 * m.life).toFixed(3)})`
            : `rgba(255, 255, 255, ${(0.95 * m.life).toFixed(3)})`;
          ctx.fill();
        }
      }
    }

    function frame(now) {
      const t = now || 0;
      // 不定时来一颗流星
      if (t - lastMeteor > nextMeteorGap) {
        spawnMeteor();
        lastMeteor = t;
        nextMeteorGap = 3500 + Math.random() * 6500;
      }
      draw(t);
      raf = requestAnimationFrame(frame);
    }

    resize();
    lastMeteor = performance.now();
    if (reduce) {
      // 减少动效：只静态绘制一次
      draw();
    } else {
      raf = requestAnimationFrame(frame);
    }

    window.addEventListener('resize', () => {
      cancelAnimationFrame(raf);
      resize();
      lastMeteor = performance.now();
      if (reduce) draw();
      else raf = requestAnimationFrame(frame);
    });
    window.addEventListener('nexus-theme', () => {
      if (reduce) draw();
    });
    window.addEventListener('mousemove', (e) => {
      mouse.x = e.clientX * dpr;
      mouse.y = e.clientY * dpr;
    });
    window.addEventListener('mouseout', () => { mouse.x = -9999; mouse.y = -9999; });
  }

  /* ---------------------------- 事件绑定 ---------------------------- */
  function bindEvents() {
    // 卡片划过 / 点击音效：事件委托，覆盖动态渲染的卡片
    const gridSound = $('#grid');
    if (gridSound) {
      // 触屏设备没有真正的悬停，mouseover 会在点击时合成触发，导致音效叠加，故跳过
      const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      if (canHover) {
        gridSound.addEventListener('mouseover', (e) => {
          const card = e.target.closest('.nav-card');
          if (!card) return;
          const from = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.nav-card') : null;
          if (card !== from) sfx.hover();
        });
      }
      gridSound.addEventListener('click', (e) => {
        if (e.target.closest('.nav-card')) sfx.click();
      });
    }

    $('#heroSearch').addEventListener('submit', (e) => {
      e.preventDefault();
      sfx.click();
      submitSearch($('#heroInput').value);
    });

    $('#engineBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      sfx.click();
      const menu = $('#engineMenu');
      const open = menu.classList.toggle('open');
      $('#engineBtn').setAttribute('aria-expanded', String(open));
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.engine-picker')) closeEngineMenu();
    });

    $('#quickSearch').addEventListener('input', (e) => {
      state.query = e.target.value;
      if (state.data) renderGrid();
    });

    document.addEventListener('keydown', (e) => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        $('#quickSearch').focus();
      }
      if (e.key === 'Escape') {
        closeEngineMenu();
        if (typing) document.activeElement.blur();
      }
    });

    $('#retryBtn').addEventListener('click', loadData);

    // 随机逛一个
    const randomBtn = $('#randomBtn');
    if (randomBtn) randomBtn.addEventListener('click', () => { sfx.click(); openRandomSite(); });

    // 回到顶部
    const toTop = $('#toTop');
    if (toTop) {
      window.addEventListener(
        'scroll',
        () => toTop.classList.toggle('show', window.scrollY > 420),
        { passive: true }
      );
      toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    }

    // 移动端底部导航
    $$('.mobile-nav [data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        if (act === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
        if (act === 'search') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
          setTimeout(() => $('#quickSearch').focus(), 220);
        }
        if (act === 'random') openRandomSite();
      });
    });

    // 效果 1：卡片 3D 鼠标跟随倾斜
    const grid = $('#grid');
    const tiltOK =
      window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (grid && tiltOK) {
      grid.addEventListener('mousemove', (e) => {
        const card = e.target.closest('.nav-card');
        if (!card) return;
        const rect = card.getBoundingClientRect();
        const cx = (e.clientX - rect.left) / rect.width - 0.5;
        const cy = (e.clientY - rect.top) / rect.height - 0.5;
        card.style.setProperty('--rx', `${(-cy * 14).toFixed(2)}deg`);
        card.style.setProperty('--ry', `${(cx * 16).toFixed(2)}deg`);
      });

      grid.addEventListener('mouseleave', () => {
        $$('.nav-card').forEach((c) => {
          c.style.setProperty('--rx', '0deg');
          c.style.setProperty('--ry', '0deg');
        });
      });
    }
  }

  /* ---------------------------- 启动 ---------------------------- */
  function init() {
    initTheme();
    initSfx();
    startClock();
    initCanvas();
    bindEvents();
    startBoot();
    loadData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
