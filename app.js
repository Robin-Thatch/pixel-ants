/*
 * Pixel Ants — app.js
 * Canvas rendering, input, UI, persistence, modals, service worker registration.
 * All game rules live in core.js (window.PixelAntsCore).
 */
(function () {
  'use strict';

  const Core = window.PixelAntsCore;
  if (!Core) throw new Error('PixelAntsCore missing');

  const STORAGE_KEY = 'pixel-ants-state-v1';
  const BOOSTER_LABELS = { bonus: 'Bonus Ants', autoload: 'Auto-Load', quick: 'Quick Finish', blast: 'Ant Blast', slot: 'Extra Slot' };
  const BOOSTER_INFO = {
    bonus: 'Removes up to 12 random accessible blocks in a quick swarm.',
    autoload: 'Fills empty slots with first-row circles whose colours can still reach a block.',
    quick: "Clears loaded slots: removes up to their outstanding ants' worth of accessible blocks.",
    blast: 'Removes up to 25 accessible blocks, biased to the colours with the most outside.',
    slot: 'Adds one extra active slot pocket for this level (up to 6 slots).',
  };
  const BOOSTER_HOLD_MS = 380; // hold a booster button this long to see what it does
  const RETURN_SPEED_CELLS = 7.5; // carrying ants walk to the hole ~25% quicker than the board pace
  const APPROACH_PACE = 1.18; // ants on the ant road walk ~18% quicker than on the board

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  function roundedRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }
  function ellipsePath(ctx, cx, cy, rx, ry) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  }
  function colorInkClass(colorKey) {
    return Core.COLORS[colorKey].ink === '#3b3a44';
  }
  function antTint(colorKey) {
    const c = Core.COLORS[colorKey];
    if (!c) return '#2a2420';
    if (colorKey === 'white' || colorKey === 'yellow' || colorKey === 'cyan') return c.dark;
    return c.hex;
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  function defaultSave() {
    return { highestUnlocked: 1, solved: {}, speed: 1, seenHowTo: false, snapshot: null };
  }

  function loadSave() {
    const out = defaultSave();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return out;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return out;
      if (Number.isInteger(obj.highestUnlocked) && obj.highestUnlocked >= 1) {
        out.highestUnlocked = Math.min(obj.highestUnlocked, 100000000);
      }
      // Solved marks only: a level is either solved or not. Old saves carried
      // per-level stars/times under `best`; keep their solved status, drop the rest.
      if (obj.solved && typeof obj.solved === 'object') {
        for (const k of Object.keys(obj.solved)) {
          const n = Number(k);
          if (Number.isInteger(n) && n >= 1 && obj.solved[k]) out.solved[String(n)] = true;
        }
      } else if (obj.best && typeof obj.best === 'object') {
        for (const k of Object.keys(obj.best)) {
          const n = Number(k);
          const v = obj.best[k];
          if (!Number.isInteger(n) || n < 1 || !v || typeof v !== 'object') continue;
          if (v.stars >= 1 || Number.isFinite(v.time)) out.solved[String(n)] = true;
        }
      }
      if (obj.speed === 1 || obj.speed === 2 || obj.speed === 3) out.speed = obj.speed;
      out.seenHowTo = !!obj.seenHowTo;
      if (obj.snapshot && typeof obj.snapshot === 'object') out.snapshot = obj.snapshot;
    } catch (err) {
      return defaultSave();
    }
    return out;
  }

  let save = loadSave();
  let saveTimer = 0;
  let lastResult = null;

  function persist() {
    try {
      if (state && !state.complete && !lostShown) {
        save.snapshot = Core.encodeSnapshot(state);
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    } catch (err) {
      /* storage unavailable / full — ignore */
    }
  }
  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = window.setTimeout(function () {
      saveTimer = 0;
      persist();
    }, 260);
  }
  function flushSave() {
    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = 0;
    }
    persist();
  }

  // ---------------------------------------------------------------------------
  // DOM references
  // ---------------------------------------------------------------------------

  const $levelLabel = $('#level-label');
  const $progressPill = $('#progress-pill');
  const $progressText = $('#progress-text');
  const $speedBtn = $('#speed-btn');
  const $boardFrame = $('#board-frame');
  const canvas = $('#board');
  const ctxMain = canvas.getContext('2d');
  const $slotBox = $('#slot-box');
  const $slotRow = $('#slot-row');
  const $slotRodLayer = $('#slot-rod-layer');
  const $hintToast = $('#hint-toast');
  const $trayScroll = $('#tray-scroll');
  const $trayInner = $('#tray-inner');
  const $trayGrid = $('#tray-grid');
  const $rodLayer = $('#rod-layer');
  const $modalRoot = $('#modal-root');
  const $fxLayer = $('#fx-layer');
  const $toolbar = $('#toolbar');

  // ---------------------------------------------------------------------------
  // Game runtime state
  // ---------------------------------------------------------------------------

  let state = null;
  let visual = null; // rendering-only effects (pops, particles, ambient ants, highlights)
  let view = null;
  let matCanvas = document.createElement('canvas');
  let blockCanvas = document.createElement('canvas');
  let matCtx = matCanvas.getContext('2d');
  let blockCtx = blockCanvas.getContext('2d');

  let modalOpen = false;
  let modalName = null;
  let modalOpts = null;
  let lastFocusBeforeModal = null;
  let winShown = false;
  let lostShown = false;
  let completeAt = 0;
  let lastFrameTs = 0;
  let autoSaveTimer = 0;
  let stateDirty = false;
  let rafId = 0;
  let toastTimer = 0;
  let lastTraySig = '';
  let lastSlotsSig = '';
  let lastProgressText = '';
  let trayRodsFollowUntil = 0;
  let drag = null;
  const reducedMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let reducedMotion = !!reducedMotionQuery.matches;

  if (reducedMotionQuery && reducedMotionQuery.addEventListener) {
    reducedMotionQuery.addEventListener('change', function (e) {
      reducedMotion = !!e.matches;
      if (visual) rebuildAmbientAnts();
    });
  }

  // ---------------------------------------------------------------------------
  // Toasts, shakes, hints
  // ---------------------------------------------------------------------------

  function showToast(text, ms) {
    if (!$hintToast) return;
    $hintToast.textContent = text;
    $hintToast.classList.add('show');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      $hintToast.classList.remove('show');
      toastTimer = 0;
    }, ms || 1300);
  }

  function shake(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }
  function nudge(el) {
    if (!el) return;
    el.classList.remove('nudge');
    void el.offsetWidth;
    el.classList.add('nudge');
  }
  function shakeButton(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  // ---------------------------------------------------------------------------
  // View / canvas sizing
  // ---------------------------------------------------------------------------

  function computeView() {
    if (!state) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(40, rect.width);
    const cssH = Math.max(40, rect.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(40, Math.round(cssW * dpr));
    const H = Math.max(40, Math.round(cssH * dpr));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const holeH = Math.round(Math.min(cssH * 0.115, 26) * dpr);
    const margin = Math.round(Math.min(cssW * 0.045, 13) * dpr);
    const availW = W - margin * 2;
    const availH = H - holeH - margin * 2;
    let cell = Math.floor(Math.min(availW / state.w, availH / state.h));
    cell = Math.max(2, cell);
    const matW = cell * state.w;
    const matH = cell * state.h;
    const matX = Math.round((W - matW) / 2);
    const matY = Math.round(holeH + Math.max(0, (H - holeH - matH) / 2));
    const holeCx = Math.round(W / 2);
    const holeCy = Math.round(holeH * 0.5);
    const holeRx = Math.round(Math.min(cssW * 0.135, 50) * dpr);
    const holeRy = Math.max(4, Math.round(holeH * 0.38));
    view = {
      dpr: dpr,
      cssW: cssW,
      cssH: cssH,
      W: W,
      H: H,
      cell: cell,
      matX: matX,
      matY: matY,
      matW: matW,
      matH: matH,
      holeCx: holeCx,
      holeCy: holeCy,
      holeRx: holeRx,
      holeRy: holeRy,
      holeH: holeH,
      margin: margin,
    };
  }

  function cellCenter(cellIdx) {
    const x = cellIdx % state.w;
    const y = Math.floor(cellIdx / state.w);
    return [view.matX + (x + 0.5) * view.cell, view.matY + (y + 0.5) * view.cell];
  }

  // ---------------------------------------------------------------------------
  // Static offscreen layers: mat + blocks
  // ---------------------------------------------------------------------------

  function rebuildStaticCanvases() {
    if (!state || !view) return;
    matCanvas.width = view.W;
    matCanvas.height = view.H;
    blockCanvas.width = view.W;
    blockCanvas.height = view.H;
    matCtx = matCanvas.getContext('2d');
    blockCtx = blockCanvas.getContext('2d');
    drawMatLayer();
    drawAllBlocks();
  }

  function drawMatLayer() {
    const c = matCtx;
    const v = view;
    c.clearRect(0, 0, v.W, v.H);
    const radius = Math.min(16 * v.dpr, v.cell * 2.4, v.matW * 0.08);
    // Soft drop shadow + base fill
    c.save();
    c.shadowColor = 'rgba(30, 12, 2, 0.42)';
    c.shadowBlur = 10 * v.dpr;
    c.shadowOffsetY = 3 * v.dpr;
    roundedRectPath(c, v.matX, v.matY, v.matW, v.matH, radius);
    c.fillStyle = '#fbe9ea';
    c.fill();
    c.restore();

    // Checkerboard clipped to the rounded mat
    c.save();
    roundedRectPath(c, v.matX, v.matY, v.matW, v.matH, radius);
    c.clip();
    const sq = Math.max(3, v.cell);
    const cols = Math.ceil(v.matW / sq) + 1;
    const rows = Math.ceil(v.matH / sq) + 1;
    for (let ry = 0; ry < rows; ry++) {
      for (let rx = 0; rx < cols; rx++) {
        const dark = (rx + ry) % 2 === 0;
        c.fillStyle = dark ? '#f6d7d9' : '#fbe9ea';
        c.fillRect(v.matX + rx * sq, v.matY + ry * sq, sq, sq);
      }
    }
    // Subtle warm vignette at edges
    const grad = c.createLinearGradient(0, v.matY, 0, v.matY + v.matH);
    grad.addColorStop(0, 'rgba(255,255,255,0.22)');
    grad.addColorStop(0.12, 'rgba(255,255,255,0)');
    grad.addColorStop(0.88, 'rgba(120,60,50,0)');
    grad.addColorStop(1, 'rgba(120,60,50,0.10)');
    c.fillStyle = grad;
    c.fillRect(v.matX, v.matY, v.matW, v.matH);
    c.restore();

    // Rim
    c.save();
    c.lineWidth = Math.max(1, v.dpr);
    c.strokeStyle = 'rgba(160, 96, 96, 0.38)';
    roundedRectPath(c, v.matX + 0.5, v.matY + 0.5, v.matW - 1, v.matH - 1, radius);
    c.stroke();
    c.restore();

    // Dotted ant road that runs around the mat edge: ants use it to walk from
    // their slot circle to the board and on to the hole.
    const dotR = Math.max(1, v.cell * 0.1);
    const road = roadOffset();
    const roadLen = 2 * (v.matW + v.matH);
    const dots = Math.max(16, Math.round(roadLen / Math.max(4 * v.dpr, v.cell * 0.85)));
    for (let i = 0; i < dots; i++) {
      const pt = perimeterPoint(i / dots, road);
      c.beginPath();
      c.arc(pt.x, pt.y, dotR, 0, Math.PI * 2);
      c.fillStyle = 'rgba(92, 52, 34, 0.2)';
      c.fill();
    }
  }

  function drawBlockTile(ctx, px, py, size, colorKey) {
    const col = Core.COLORS[colorKey];
    if (!col) return;
    const gap = Math.max(1, Math.round(size * 0.075));
    const inset = gap * 0.5;
    const tx = px + inset;
    const ty = py + inset;
    const ts = size - gap;
    if (ts <= 1) return;
    const r = Math.max(1, ts * 0.24);
    // Matte bead: flat colour fill, no specular sheen or diagonal gloss.
    roundedRectPath(ctx, tx, ty, ts, ts, r);
    ctx.fillStyle = col.hex;
    ctx.fill();
    // Soft matte depth: a low-contrast shade hugging the bottom/right edges.
    ctx.save();
    roundedRectPath(ctx, tx, ty, ts, ts, r);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    roundedRectPath(ctx, tx + ts * 0.58, ty + ts * 0.58, ts * 0.5, ts * 0.5, r * 0.7);
    ctx.fill();
    ctx.restore();
    // Crisp dark outline
    ctx.lineWidth = Math.max(1, Math.min(view.dpr * 0.8, ts * 0.1));
    ctx.strokeStyle = 'rgba(42, 24, 14, 0.62)';
    roundedRectPath(ctx, tx, ty, ts, ts, r);
    ctx.stroke();
  }

  function drawAllBlocks() {
    const c = blockCtx;
    const v = view;
    c.clearRect(0, 0, v.W, v.H);
    for (let idx = 0; idx < state.grid.length; idx++) {
      const val = state.grid[idx];
      if (val === 0) continue;
      const x = idx % state.w;
      const y = Math.floor(idx / state.w);
      drawBlockTile(c, v.matX + x * v.cell, v.matY + y * v.cell, v.cell, state.palette[val - 1]);
    }
  }

  function clearBlockCell(cellIdx) {
    if (!view || !state) return;
    const x = cellIdx % state.w;
    const y = Math.floor(cellIdx / state.w);
    blockCtx.clearRect(view.matX + x * view.cell, view.matY + y * view.cell, view.cell, view.cell);
  }

  // ---------------------------------------------------------------------------
  // Visual effects (pops, crumbs, return ants, ambient ants)
  // ---------------------------------------------------------------------------

  function rebuildAmbientAnts() {
    if (!visual) return;
    const rng = Math.random;
    const ambCount = reducedMotion ? 4 : 9;
    visual.ambient = [];
    for (let i = 0; i < ambCount; i++) {
      if (i < (reducedMotion ? 1 : 3)) {
        visual.ambient.push({
          type: 'hole',
          a: rng() * Math.PI * 2,
          speed: (rng() < 0.5 ? -1 : 1) * (0.22 + rng() * 0.25),
          phase: rng() * 10,
        });
      } else {
        visual.ambient.push({
          type: 'perimeter',
          offsetFactor: 0.5 + rng() * 1.15,
          t01: rng(),
          dir: rng() < 0.5 ? -1 : 1,
          speed: 0.006 + rng() * 0.008,
          phase: rng() * 10,
        });
      }
    }
  }

  function createVisualState() {
    const vis = {
      pops: [],
      returnAnts: [],
      approach: new Map(),
      particles: [],
      particleCursor: 0,
      ambient: [],
      animTime: 0,
      highlightPuck: null,
      highlightGroup: null,
      ambientInit: false,
    };
    for (let i = 0; i < 200; i++) {
      vis.particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 2, color: '#fff', rot: 0, vr: 0 });
    }
    visual = vis;
    rebuildAmbientAnts();
    return vis;
  }

  function addPop(cellIdx, colorKey) {
    if (!visual) return;
    if (visual.pops.length > 70) visual.pops.shift();
    visual.pops.push({ cell: cellIdx, color: colorKey, t: 0, dur: reducedMotion ? 80 : 170 });
  }

  function spawnCrumbs(cellIdx, colorKey, by) {
    if (!visual || !view) return;
    const col = Core.COLORS[colorKey];
    const [cx, cy] = cellCenter(cellIdx);
    let count = reducedMotion ? 2 : 7;
    if (by === 'blast') count = reducedMotion ? 3 : 10;
    else if (by === 'quick') count = reducedMotion ? 2 : 5;
    else if (by === 'bonus') count = reducedMotion ? 3 : 8;
    const radius = Math.max(1.2, view.cell * 0.2);
    for (let i = 0; i < count; i++) {
      let p = null;
      for (let k = 0; k < visual.particles.length; k++) {
        const cand = visual.particles[(visual.particleCursor + k) % visual.particles.length];
        if (!cand.active) {
          p = cand;
          visual.particleCursor = (visual.particleCursor + k + 1) % visual.particles.length;
          break;
        }
      }
      if (!p) {
        p = visual.particles[visual.particleCursor % visual.particles.length];
        visual.particleCursor = (visual.particleCursor + 1) % visual.particles.length;
      }
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.02 + Math.random() * 0.07) * view.cell;
      p.active = true;
      p.x = cx + (Math.random() - 0.5) * view.cell * 0.4;
      p.y = cy + (Math.random() - 0.5) * view.cell * 0.4;
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd - view.cell * 0.02;
      p.maxLife = 320 + Math.random() * 260;
      p.life = p.maxLife;
      p.size = radius * (0.6 + Math.random() * 0.9);
      p.color = Math.random() < 0.35 ? col.light : Math.random() < 0.6 ? col.hex : col.dark;
      p.rot = Math.random() * Math.PI;
      p.vr = (Math.random() - 0.5) * 0.02;
    }
  }

  function spawnPuff(cellIdx, colorKey) {
    if (!visual || !view) return;
    const col = colorKey && Core.COLORS[colorKey] ? Core.COLORS[colorKey] : null;
    const [cx, cy] = cellCenter(cellIdx);
    const count = reducedMotion ? 2 : 5;
    for (let i = 0; i < count; i++) {
      let p = null;
      for (let k = 0; k < visual.particles.length; k++) {
        const cand = visual.particles[(visual.particleCursor + k) % visual.particles.length];
        if (!cand.active) {
          p = cand;
          visual.particleCursor = (visual.particleCursor + k + 1) % visual.particles.length;
          break;
        }
      }
      if (!p) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.015 + Math.random() * 0.04) * view.cell;
      p.active = true;
      p.x = cx;
      p.y = cy;
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd;
      p.maxLife = 260 + Math.random() * 160;
      p.life = p.maxLife;
      p.size = Math.max(1.5, view.cell * 0.14);
      p.color = col ? (Math.random() < 0.5 ? col.dark : '#6b625c') : '#6b625c';
      p.rot = Math.random() * Math.PI;
      p.vr = (Math.random() - 0.5) * 0.02;
    }
  }

  function spawnReturnAnt(ev) {
    if (!visual || !ev.path || ev.path.length < 2) return;
    visual.returnAnts.push({
      cells: ev.path.slice().reverse(),
      progress: 0,
      color: ev.color,
      phase: Math.random() * 10,
      line: null,
    });
    if (visual.returnAnts.length > 48) visual.returnAnts.shift();
  }

  function spawnHolePuff(colorKey) {
    if (!visual || !view) return;
    const col = colorKey && Core.COLORS[colorKey] ? Core.COLORS[colorKey] : null;
    const count = reducedMotion ? 1 : 4;
    for (let i = 0; i < count; i++) {
      let p = null;
      for (let k = 0; k < visual.particles.length; k++) {
        const cand = visual.particles[(visual.particleCursor + k) % visual.particles.length];
        if (!cand.active) {
          p = cand;
          visual.particleCursor = (visual.particleCursor + k + 1) % visual.particles.length;
          break;
        }
      }
      if (!p) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.01 + Math.random() * 0.03) * view.cell;
      p.active = true;
      p.x = view.holeCx + (Math.random() - 0.5) * view.holeRx * 0.8;
      p.y = view.holeCy + (Math.random() - 0.5) * view.holeRy * 0.6;
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd - view.cell * 0.01;
      p.maxLife = 220 + Math.random() * 140;
      p.life = p.maxLife;
      p.size = Math.max(1.5, view.cell * 0.12);
      p.color = col ? (Math.random() < 0.5 ? col.hex : col.dark) : '#6b625c';
      p.rot = Math.random() * Math.PI;
      p.vr = (Math.random() - 0.5) * 0.02;
    }
  }

  // ---------------------------------------------------------------------------
  // Ant flights between a slot circle and the board (DOM overlay in #fx-layer)
  // ---------------------------------------------------------------------------

  function canvasToViewport(x, y) {
    const rect = canvas.getBoundingClientRect();
    const dpr = view ? view.dpr : 1;
    return { x: rect.left + x / dpr, y: rect.top + y / dpr };
  }

  function slotAnchor(slotIndex) {
    if (!state || slotIndex == null) return null;
    const disc = $slotRow.querySelector('.slot[data-slot="' + slotIndex + '"] .slot-disc');
    const el = disc || $slotRow.querySelector('.slot[data-slot="' + slotIndex + '"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function flyingAntMarkup(bodyHex, crumbHex) {
    let html =
      '<svg viewBox="0 0 28 18" aria-hidden="true">' +
      '<g stroke="#2a1c12" stroke-width="1.4" stroke-linecap="round">' +
      '<path d="M11 9 L8 14"/><path d="M14 9 L14 15"/><path d="M17 9 L20 14"/>' +
      '<path d="M12 8 L8 5"/><path d="M15 8 L15 4"/><path d="M18 8 L22 5"/>' +
      '</g>' +
      '<ellipse cx="9" cy="9.5" rx="4.2" ry="3.4" fill="' + bodyHex + '"/>' +
      '<ellipse cx="14.5" cy="9" rx="3" ry="2.6" fill="#2a1f22"/>' +
      '<ellipse cx="19.5" cy="9.2" rx="2.8" ry="2.4" fill="#2a1f22"/>';
    if (crumbHex) {
      html += '<rect x="22" y="6.4" width="4" height="4" rx="1" fill="' + crumbHex + '" stroke="rgba(30,18,10,0.65)" stroke-width="0.8"/>';
    }
    html +=
      '<path d="M21.6 8.2 Q24 6.2 25.6 6.2 M21.6 10.2 Q24 12 25.6 12.2" fill="none" stroke="#2a1c12" stroke-width="1.3" stroke-linecap="round"/>' +
      '</svg>';
    return html;
  }

  function flyerWidthPx() {
    if (!view) return 12;
    const sCss = antSize() / view.dpr;
    return clamp(sCss * 1.9, 10, 20);
  }

  function createFlyerEl(bodyHex, crumbHex) {
    const el = document.createElement('div');
    el.className = 'flying-ant';
    el.style.width = flyerWidthPx() + 'px';
    el.innerHTML = flyingAntMarkup(bodyHex, crumbHex);
    $fxLayer.appendChild(el);
    return el;
  }

  function placeFlyer(el, x, y, angle) {
    const w = parseFloat(el.style.width) || 14;
    const h = (w * 18) / 28;
    el.style.transform =
      'translate(' + (x - w / 2) + 'px,' + (y - h / 2) + 'px) rotate(' + angle + 'rad)';
  }

  function removeFlyerEl(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  // ---------------------------------------------------------------------------
  // Ant routes: slot circle -> ant road around the mat -> board -> hole
  // ---------------------------------------------------------------------------

  function viewToCanvas(x, y) {
    const rect = canvas.getBoundingClientRect();
    const dpr = view ? view.dpr : 1;
    return { x: (x - rect.left) * dpr, y: (y - rect.top) * dpr };
  }

  // Offset of the "ant road" that runs just outside the mat silhouette.
  function roadOffset() {
    if (!view) return 4;
    return Math.max(2 * view.dpr, Math.min(view.margin * 0.62, view.cell * 0.6));
  }

  function perimeterLength() {
    return 2 * (view.matW + view.matH);
  }

  // Perimeter parameter (0..1, clockwise from the mat's top-left corner) that
  // is closest to a canvas-space point.
  function perimeterTFor(px, py) {
    const v = view;
    const left = v.matX;
    const top = v.matY;
    const right = v.matX + v.matW;
    const bottom = v.matY + v.matH;
    const P = perimeterLength();
    const cx = clamp(px, left, right);
    const cy = clamp(py, top, bottom);
    const options = [
      { t: cx - left, d: Math.hypot(px - cx, py - top) },
      { t: v.matW + (cy - top), d: Math.hypot(px - right, py - cy) },
      { t: v.matW + v.matH + (right - cx), d: Math.hypot(px - cx, py - bottom) },
      { t: 2 * v.matW + v.matH + (bottom - cy), d: Math.hypot(px - left, py - cy) },
    ];
    let best = options[0];
    for (let i = 1; i < options.length; i++) if (options[i].d < best.d) best = options[i];
    return ((best.t / P) % 1 + 1) % 1;
  }

  // Where on the ant road an ant steps off the mat for a given border cell.
  // Cells on the outer ring have up to two candidate edges (corners); pick the
  // one nearest `preferT` along the road.
  function cellEdgeT(cellIdx, preferT) {
    const v = view;
    const x = cellIdx % state.w;
    const y = Math.floor(cellIdx / state.w);
    const X = v.matX + (x + 0.5) * v.cell;
    const Y = v.matY + (y + 0.5) * v.cell;
    const P = perimeterLength();
    const raw = [];
    if (x === 0) raw.push(2 * v.matW + v.matH + (v.matY + v.matH - Y));
    if (y === 0) raw.push(X - v.matX);
    if (x === state.w - 1) raw.push(v.matW + (Y - v.matY));
    if (y === state.h - 1) raw.push(v.matW + v.matH + (v.matX + v.matW - X));
    if (!raw.length) return perimeterTFor(X, Y);
    let best = 0;
    let bestD = Infinity;
    for (const r of raw) {
      const t = ((r / P) % 1 + 1) % 1;
      let d = Math.abs(t - preferT);
      if (d > 0.5) d = 1 - d;
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  // Walk along the road from t0 to t1 the short way round, keeping corners.
  function roadArc(t0, t1) {
    const v = view;
    const P = perimeterLength();
    let delta = ((t1 - t0) % 1 + 1) % 1;
    let dir = 1;
    if (delta > 0.5) {
      delta = 1 - delta;
      dir = -1;
    }
    const corners = [0, v.matW / P, (v.matW + v.matH) / P, (2 * v.matW + v.matH) / P];
    const stops = [{ rel: 0, t: t0 }];
    for (const c of corners) {
      for (let pad = -1; pad <= 1; pad++) {
        const tc = c + pad;
        const rel = dir > 0 ? tc - t0 : t0 - tc;
        if (rel > 1e-6 && rel < delta - 1e-6) stops.push({ rel: rel, t: ((tc % 1) + 1) % 1 });
      }
    }
    stops.sort((a, b) => a.rel - b.rel);
    stops.push({ rel: delta, t: t1 });
    const pts = [];
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1];
      const b = stops[i];
      const segLen = (b.rel - a.rel) * P;
      const steps = Math.max(1, Math.ceil(segLen / Math.max(1, v.cell * 0.6)));
      for (let k = 1; k <= steps; k++) {
        const rel = a.rel + (b.rel - a.rel) * (k / steps);
        const t = ((t0 + dir * rel) % 1 + 1) % 1;
        pts.push(perimeterPoint(t, roadOffset()));
      }
    }
    return pts;
  }

  function makeLine(points) {
    const cum = [0];
    let len = 0;
    for (let i = 1; i < points.length; i++) {
      len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      cum.push(len);
    }
    return { points: points, cum: cum, length: len };
  }

  function lineAt(line, dist) {
    const pts = line.points;
    if (!pts.length) return { x: 0, y: 0, angle: 0 };
    if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, angle: 0 };
    const d = clamp(dist, 0, line.length);
    let i = 1;
    while (i < line.cum.length - 1 && line.cum[i] < d) i++;
    const a = pts[i - 1];
    const b = pts[i];
    const seg = line.cum[i] - line.cum[i - 1];
    const f = seg > 0 ? (d - line.cum[i - 1]) / seg : 0;
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
  }

  // Slot circle -> ant road -> border cell the ant enters the board through.
  function approachLine(ant, anchor) {
    let from;
    if (anchor) from = viewToCanvas(anchor.x, anchor.y);
    else {
      const c0 = cellCenter(ant.path[0]);
      from = { x: c0[0], y: c0[1] };
    }
    const entry = ant.path[0];
    const slotT = perimeterTFor(from.x, from.y);
    const entryT = cellEdgeT(entry, slotT);
    const points = [from].concat(roadArc(slotT, entryT));
    const center = cellCenter(entry);
    points.push({ x: center[0], y: center[1] });
    return makeLine(points);
  }

  // Target cell -> back along the corridor -> ant road -> hole at the top.
  function returnLine(cells) {
    const points = [];
    for (const cell of cells) {
      const c = cellCenter(cell);
      points.push({ x: c[0], y: c[1] });
    }
    if (!points.length) return makeLine(points);
    const holeT = perimeterTFor(view.holeCx, view.holeCy);
    const entryT = cellEdgeT(cells[cells.length - 1], holeT);
    points.push.apply(points, roadArc(entryT, holeT));
    points.push({ x: view.holeCx, y: view.holeCy + view.holeRy * 0.1 });
    return makeLine(points);
  }

  function updateAnimations(dtMs) {
    if (!visual) return;
    const speed = state ? state.speed || 1 : 1;
    const dtAnim = dtMs * speed;
    visual.animTime += dtAnim * 0.001;
    // Pops
    for (let i = visual.pops.length - 1; i >= 0; i--) {
      const pop = visual.pops[i];
      pop.t += dtAnim;
      if (pop.t >= pop.dur) visual.pops.splice(i, 1);
    }
    // Particles
    const gravity = view ? view.cell * 0.00035 : 0.02;
    for (const p of visual.particles) {
      if (!p.active) continue;
      p.life -= dtAnim;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dtAnim;
      p.y += p.vy * dtAnim;
      p.vy += gravity * dtAnim;
      p.rot += p.vr * dtAnim;
    }
    // Ants carrying their pixel off the board and into the hole at the top.
    if (view) {
      const returnAdvance = (RETURN_SPEED_CELLS * view.cell * speed * dtMs) / 1000;
      for (let i = visual.returnAnts.length - 1; i >= 0; i--) {
        const ra = visual.returnAnts[i];
        ra.line = returnLine(ra.cells);
        ra.progress += returnAdvance;
        if (ra.progress >= ra.line.length) {
          visual.returnAnts.splice(i, 1);
          spawnHolePuff(ra.color);
        }
      }
    }
    // Ants walking from their slot circle over the ant road onto the board.
    // Core keeps them "outside" for `leadIn` cells; once that is up the
    // canvas-drawn ant takes over at exactly the border cell they entered.
    if (state && view && visual.approach) {
      const active = new Map();
      for (const ant of state.ants) {
        const lead = ant.leadIn || 0;
        if (lead > 0 && ant.progress < lead) active.set(ant.id, ant);
      }
      for (const antId of Array.from(visual.approach.keys())) {
        if (active.has(antId) && !reducedMotion) continue;
        removeFlyerEl(visual.approach.get(antId).el);
        visual.approach.delete(antId);
      }
      if (!reducedMotion && active.size) {
        const anchors = new Map();
        for (const ant of active.values()) {
          let anchor = anchors.get(ant.slotIndex);
          if (anchor === undefined) {
            anchor = slotAnchor(ant.slotIndex);
            anchors.set(ant.slotIndex, anchor);
          }
          const line = approachLine(ant, anchor);
          let fl = visual.approach.get(ant.id);
          if (!fl) {
            fl = { el: createFlyerEl(antTint(ant.color), null) };
            visual.approach.set(ant.id, fl);
          }
          const lead = ant.leadIn || 1;
          const pt = lineAt(line, clamp(ant.progress / lead, 0, 1) * line.length);
          const vp = canvasToViewport(pt.x, pt.y);
          placeFlyer(fl.el, vp.x, vp.y, pt.angle);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Canvas drawing
  // ---------------------------------------------------------------------------

  function drawAntHole(ctx) {
    const v = view;
    ctx.save();
    ellipsePath(ctx, v.holeCx, v.holeCy, v.holeRx, v.holeRy);
    const g = ctx.createRadialGradient(v.holeCx, v.holeCy - v.holeRy * 0.35, v.holeRy * 0.1, v.holeCx, v.holeCy, v.holeRx);
    g.addColorStop(0, '#120803');
    g.addColorStop(0.62, '#2a1409');
    g.addColorStop(1, '#532e16');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = Math.max(2, v.dpr * 1.6);
    ctx.strokeStyle = 'rgba(62, 32, 14, 0.9)';
    ctx.stroke();
    // rim highlight
    ellipsePath(ctx, v.holeCx, v.holeCy + v.holeRy * 0.12, v.holeRx * 0.86, v.holeRy * 0.72);
    ctx.strokeStyle = 'rgba(255, 214, 168, 0.2)';
    ctx.lineWidth = Math.max(1, v.dpr);
    ctx.stroke();
    // little mound shadow
    ellipsePath(ctx, v.holeCx, v.holeCy + v.holeRy * 0.95, v.holeRx * 0.92, v.holeRy * 0.32);
    ctx.fillStyle = 'rgba(50, 24, 10, 0.22)';
    ctx.fill();
    ctx.restore();
  }

  function drawAnt(ctx, x, y, angle, s, bodyHex, timeSec, opts) {
    opts = opts || {};
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const dark = '#262229';
    const phase = opts.phase || 0;
    // Legs (6, animated)
    ctx.strokeStyle = 'rgba(30, 20, 14, 0.92)';
    ctx.lineWidth = Math.max(1, s * 0.11);
    ctx.lineCap = 'round';
    const legAmp = opts.idle ? 0.05 : 0.15;
    for (let i = 0; i < 3; i++) {
      const lx = (-0.26 + i * 0.22) * s;
      const swing = Math.sin(timeSec * 26 + i * 2.1 + phase) * legAmp * s;
      ctx.beginPath();
      ctx.moveTo(lx, -0.02 * s);
      ctx.lineTo(lx + swing, -0.42 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(lx, 0.02 * s);
      ctx.lineTo(lx - swing, 0.42 * s);
      ctx.stroke();
    }
    // Abdomen (tinted), thorax, head
    ctx.fillStyle = bodyHex || dark;
    ctx.strokeStyle = 'rgba(24, 16, 12, 0.85)';
    ctx.lineWidth = Math.max(0.8, s * 0.07);
    ellipsePath(ctx, -0.38 * s, 0, 0.34 * s, 0.27 * s);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = dark;
    ellipsePath(ctx, 0.0, 0, 0.21 * s, 0.18 * s);
    ctx.fill();
    ellipsePath(ctx, 0.33 * s, 0, 0.2 * s, 0.17 * s);
    ctx.fill();
    // Tiny eye glints
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ellipsePath(ctx, 0.39 * s, -0.06 * s, 0.035 * s, 0.035 * s);
    ctx.fill();
    ellipsePath(ctx, 0.39 * s, 0.06 * s, 0.035 * s, 0.035 * s);
    ctx.fill();
    // Antennae
    ctx.strokeStyle = 'rgba(25, 18, 14, 0.9)';
    ctx.lineWidth = Math.max(1, s * 0.075);
    const antWave = Math.sin(timeSec * 9 + phase) * 0.05 * s;
    ctx.beginPath();
    ctx.moveTo(0.44 * s, -0.05 * s);
    ctx.quadraticCurveTo(0.64 * s, -0.26 * s + antWave, 0.78 * s, -0.28 * s + antWave);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0.44 * s, 0.05 * s);
    ctx.quadraticCurveTo(0.64 * s, 0.26 * s - antWave, 0.78 * s, 0.28 * s - antWave);
    ctx.stroke();
    // Carried crumb
    if (opts.crumb) {
      const cs = s * 0.24;
      ctx.save();
      ctx.translate(0.52 * s, 0);
      ctx.rotate(0.3);
      ctx.fillStyle = opts.crumb;
      ctx.strokeStyle = 'rgba(30,18,10,0.65)';
      ctx.lineWidth = Math.max(0.8, s * 0.06);
      roundedRectPath(ctx, -cs / 2, -cs / 2, cs, cs, cs * 0.3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function antSize() {
    if (!view) return 8;
    return Math.max(5 * view.dpr, Math.min(10 * view.dpr, view.cell * 0.66));
  }

  function pathPoint(path, progress) {
    const maxSeg = path.length - 1;
    if (progress <= 0) {
      const p0 = cellCenter(path[0]);
      const p1 = path.length > 1 ? cellCenter(path[1]) : p0;
      return { x: p0[0], y: p0[1], angle: Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) };
    }
    if (progress >= maxSeg) {
      const p0 = cellCenter(path[Math.max(0, path.length - 2)]);
      const p1 = cellCenter(path[path.length - 1]);
      return { x: p1[0], y: p1[1], angle: Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) };
    }
    const i = Math.floor(progress);
    const f = progress - i;
    const a = cellCenter(path[i]);
    const b = cellCenter(path[i + 1]);
    return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }

  function perimeterPoint(t01, offset) {
    const v = view;
    const left = v.matX - offset;
    const top = v.matY - offset;
    const right = v.matX + v.matW + offset;
    const bottom = v.matY + v.matH + offset;
    const w = right - left;
    const h = bottom - top;
    const P = 2 * (w + h);
    let t = ((t01 % 1) + 1) % 1;
    t *= P;
    if (t < w) return { x: left + t, y: top, angle: 0 };
    t -= w;
    if (t < h) return { x: right, y: top + t, angle: Math.PI / 2 };
    t -= h;
    if (t < w) return { x: right - t, y: bottom, angle: Math.PI };
    t -= w;
    return { x: left, y: bottom - t, angle: -Math.PI / 2 };
  }

  function drawAmbientAnts(ctx, timeSec) {
    if (!visual || !view) return;
    const v = view;
    const s = antSize() * 0.78;
    const offsetUnit = Math.max(3 * v.dpr, v.cell * 0.5);
    for (const ant of visual.ambient) {
      if (ant.type === 'hole') {
        const a = ant.a + visual.animTime * ant.speed;
        const rx = v.holeRx * 0.92;
        const ry = v.holeRy * 0.78;
        const x = v.holeCx + Math.cos(a) * rx;
        const y = v.holeCy + Math.sin(a) * ry + v.holeRy * 0.12;
        const angle = Math.atan2(Math.cos(a) * ry, -Math.sin(a) * rx) + (ant.speed < 0 ? Math.PI : 0);
        drawAnt(ctx, x, y, angle, s * 0.9, '#1d1815', timeSec + ant.phase, { phase: ant.phase, idle: true });
      } else {
        const t01 = ant.t01 + visual.animTime * ant.speed * ant.dir;
        const pt = perimeterPoint(t01, offsetUnit * ant.offsetFactor);
        const angle = pt.angle + (ant.dir < 0 ? Math.PI : 0);
        // Keep ants outside the mat silhouette: skip drawing when inside mat bounds
        if (pt.x > v.matX && pt.x < v.matX + v.matW && pt.y > v.matY && pt.y < v.matY + v.matH) continue;
        drawAnt(ctx, pt.x, pt.y, angle, s, '#1b1512', timeSec + ant.phase, { phase: ant.phase });
      }
    }
  }

  function renderFrame(ts) {
    if (!state || !view) return;
    const ctx = ctxMain;
    const v = view;
    const timeSec = (reducedMotion ? 0 : ts / 1000) * (state.speed || 1);
    ctx.clearRect(0, 0, v.W, v.H);
    drawAntHole(ctx);
    ctx.drawImage(matCanvas, 0, 0);
    ctx.drawImage(blockCanvas, 0, 0);

    // Pop animations (scale 1 -> 1.18 -> 0, fading)
    for (const pop of visual.pops) {
      const cell = pop.cell;
      const x = v.matX + (cell % state.w) * v.cell;
      const y = v.matY + Math.floor(cell / state.w) * v.cell;
      const k = pop.t / pop.dur;
      let scale;
      let alpha;
      if (k < 0.32) {
        scale = 1 + 0.18 * (k / 0.32);
        alpha = 1;
      } else {
        const k2 = (k - 0.32) / 0.68;
        scale = 1.18 * (1 - k2 * 0.85);
        alpha = Math.max(0, 1 - k2);
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x + v.cell / 2, y + v.cell / 2);
      ctx.scale(scale, scale);
      drawBlockTile(ctx, -v.cell / 2, -v.cell / 2, v.cell, pop.color);
      ctx.restore();
    }

    // Particles
    for (const p of visual.particles) {
      if (!p.active) continue;
      const k = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }

    // Ambient ants (pure black, slow)
    drawAmbientAnts(ctx, timeSec);

    // Working ants (from core simulation). Ants still walking in over the ant
    // road are drawn as DOM flyers until they step onto the board.
    const s = antSize();
    for (const ant of state.ants) {
      const lead = ant.leadIn || 0;
      if (lead > 0 && ant.progress < lead) {
        if (reducedMotion) {
          const entry = pathPoint(ant.path, 0);
          drawAnt(ctx, entry.x, entry.y, entry.angle, s, antTint(ant.color), timeSec, { phase: ant.id });
        }
        continue;
      }
      const pt = pathPoint(ant.path, ant.progress - lead);
      const wiggle = Math.sin(timeSec * 26 + ant.id) * 0.08;
      drawAnt(ctx, pt.x, pt.y, pt.angle + wiggle, s, antTint(ant.color), timeSec, { phase: ant.id });
    }

    // Ants carrying their pixel off the board and into the hole at the top.
    for (const ra of visual.returnAnts) {
      if (!ra.line) continue;
      const pt = lineAt(ra.line, ra.progress);
      const wiggle = Math.sin(timeSec * 28 + ra.phase) * 0.08;
      drawAnt(ctx, pt.x, pt.y, pt.angle + wiggle, s, antTint(ra.color), timeSec, {
        phase: ra.phase,
        crumb: Core.COLORS[ra.color] ? Core.COLORS[ra.color].hex : '#fff',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // DOM: progress, slots, tray, rods, toolbar
  // ---------------------------------------------------------------------------

  function refreshProgress() {
    if (!state) return;
    const text = state.remaining + ' left';
    if (text !== lastProgressText) {
      lastProgressText = text;
      $progressText.textContent = text;
    }
    const pct = state.totalBlocks > 0 ? Math.round((1 - state.remaining / state.totalBlocks) * 100) : 100;
    $progressPill.setAttribute('aria-label', state.remaining + ' of ' + state.totalBlocks + ' blocks remaining (' + pct + '%)');
    $progressPill.title = state.remaining + ' blocks left';
  }

  function updateSpeedDom() {
    if (!state) return;
    $speedBtn.textContent = 'x' + state.speed + ' »';
    $speedBtn.setAttribute('aria-label', 'Game speed ' + state.speed + 'x. Tap to change');
  }

  // ---------------------------------------------------------------------------
  // Booster info: hold (touch or mouse) a booster button to see what it does
  // ---------------------------------------------------------------------------

  let boosterTipEl = null;
  let boosterTipHideTimer = 0;
  let boosterHold = null;
  let boosterTipSuppressUntil = 0;
  let boosterPointerAt = 0;

  function ensureBoosterTip() {
    if (boosterTipEl) return boosterTipEl;
    const el = document.createElement('div');
    el.id = 'booster-tip';
    el.className = 'booster-tip';
    el.setAttribute('role', 'tooltip');
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    boosterTipEl = el;
    return el;
  }

  function showBoosterTip(kind, btn) {
    if (!BOOSTER_INFO[kind] || !btn) return;
    const el = ensureBoosterTip();
    if (boosterTipHideTimer) {
      window.clearTimeout(boosterTipHideTimer);
      boosterTipHideTimer = 0;
    }
    el.innerHTML = '<b>' + escapeHtml(BOOSTER_LABELS[kind]) + '</b>' + escapeHtml(BOOSTER_INFO[kind]);
    const r = btn.getBoundingClientRect();
    const tw = el.offsetWidth;
    const th = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = clamp(r.left + r.width / 2 - tw / 2, 8, Math.max(8, vw - tw - 8));
    let top = r.top - th - 10;
    if (top < 8) top = Math.min(vh - th - 8, r.bottom + 10);
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(top) + 'px';
    el.classList.add('show');
    el.setAttribute('aria-hidden', 'false');
    btn.classList.add('holding');
  }

  function hideBoosterTip(delayMs) {
    if (!boosterTipEl) return;
    const el = boosterTipEl;
    const doHide = function () {
      if (!el) return;
      el.classList.remove('show');
      el.setAttribute('aria-hidden', 'true');
      for (const b of document.querySelectorAll('.tool-btn.holding')) b.classList.remove('holding');
    };
    if (boosterTipHideTimer) {
      window.clearTimeout(boosterTipHideTimer);
      boosterTipHideTimer = 0;
    }
    if (delayMs > 0) boosterTipHideTimer = window.setTimeout(doHide, delayMs);
    else doHide();
  }

  function endBoosterHold(hideDelay) {
    if (!boosterHold) {
      if (hideDelay != null) hideBoosterTip(hideDelay);
      return;
    }
    const hold = boosterHold;
    boosterHold = null;
    if (hold.timer) window.clearTimeout(hold.timer);
    if (hold.shown) hideBoosterTip(hideDelay == null ? 900 : hideDelay);
  }

  function attachBoosterInfo(btn, kind) {
    btn.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      boosterPointerAt = performance.now();
      endBoosterHold(0);
      const hold = { shown: false, timer: 0, startX: e.clientX, startY: e.clientY, btn: btn };
      hold.timer = window.setTimeout(function () {
        hold.timer = 0;
        if (boosterHold !== hold) return;
        hold.shown = true;
        boosterTipSuppressUntil = performance.now() + 1200;
        showBoosterTip(kind, btn);
      }, BOOSTER_HOLD_MS);
      boosterHold = hold;
    });
    btn.addEventListener('pointermove', function (e) {
      if (!boosterHold || !boosterHold.btn || boosterHold.btn !== btn) return;
      if (Math.hypot(e.clientX - boosterHold.startX, e.clientY - boosterHold.startY) > 12) endBoosterHold(0);
    });
    btn.addEventListener('pointerup', function () {
      const shown = !!(boosterHold && boosterHold.shown);
      if (shown) boosterTipSuppressUntil = Math.max(boosterTipSuppressUntil, performance.now() + 400);
      endBoosterHold(shown ? 1100 : 0);
    });
    btn.addEventListener('pointercancel', function () {
      endBoosterHold(0);
    });
    btn.addEventListener('pointerleave', function () {
      if (boosterHold && boosterHold.btn === btn) endBoosterHold(0);
    });
    btn.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });
    btn.addEventListener('focus', function () {
      // Keyboard focus shows the info too; touch/click focus does not.
      if (performance.now() - boosterPointerAt < 700) return;
      showBoosterTip(kind, btn);
    });
    btn.addEventListener('blur', function () {
      hideBoosterTip(0);
    });
  }

  function updateChargesDom() {
    if (!state) return;
    for (const kind of Core.BOOSTER_KINDS) {
      const btn = document.getElementById('booster-' + kind);
      const badge = document.getElementById('charge-' + kind);
      if (!btn || !badge) continue;
      const n = state.charges[kind] || 0;
      badge.textContent = String(n);
      badge.classList.toggle('zero', n <= 0);
      btn.classList.toggle('depleted', n <= 0);
      btn.setAttribute(
        'aria-label',
        BOOSTER_LABELS[kind] + ' booster, ' + n + (n === 1 ? ' charge left' : ' charges left') + '. ' + BOOSTER_INFO[kind]
      );
    }
  }

  function puckDiscHtml(colorKey, count, extraClass) {
    const col = Core.COLORS[colorKey];
    const light = colorInkClass(colorKey) ? ' light' : '';
    return (
      '<span class="puck-disc' + light + (extraClass ? ' ' + extraClass : '') + '" style="--c:' + col.hex + ';--cl:' + col.light + ';--cd:' + col.dark + '" aria-hidden="true">' +
      '<span class="puck-ring"></span>' +
      '<span class="puck-num">' + count + '</span>' +
      '</span>'
    );
  }

  const LOCK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="11" width="12" height="9" rx="2.5" fill="currentColor"/><path d="M8.5 11V8.5a3.5 3.5 0 017 0V11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.6l4.6 4.6L19 7.4" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ANT_PERCH_SVG = '<svg class="perched-ant" viewBox="0 0 28 18" aria-hidden="true">' +
    '<g stroke="#2a1c12" stroke-width="1.4" stroke-linecap="round">' +
    '<path d="M11 9 L8 14"/><path d="M14 9 L14 15"/><path d="M17 9 L20 14"/>' +
    '<path d="M12 8 L8 5"/><path d="M15 8 L15 4"/><path d="M18 8 L22 5"/>' +
    '</g>' +
    '<ellipse cx="9" cy="9.5" rx="4.2" ry="3.4" fill="#33272b"/>' +
    '<ellipse cx="14.5" cy="9" rx="3" ry="2.6" fill="#2a1f22"/>' +
    '<ellipse cx="19.5" cy="9.2" rx="2.8" ry="2.4" fill="#2a1f22"/>' +
    '<path d="M21.6 8.2 Q24 6.2 25.6 6.2 M21.6 10.2 Q24 12 25.6 12.2" fill="none" stroke="#2a1c12" stroke-width="1.3" stroke-linecap="round"/>' +
    '</svg>';

  function buildSlotDom() {
    $slotRow.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (let i = 0; i < state.slotCount; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot empty';
      btn.dataset.slot = String(i);
      btn.setAttribute('aria-label', 'Slot ' + (i + 1) + ', empty');
      btn.addEventListener('click', function () {
        onSlotClick(i);
      });
      frag.appendChild(btn);
    }
    $slotRow.appendChild(frag);
    lastSlotsSig = '';
  }

  function updateSlotsDom() {
    if (!state) return;
    const sig = state.slots
      .map(function (s, i) {
        return i < state.slotCount
          ? s
            ? s.batchId + ':' + s.color + ':' + s.count + ':' + (s.stalled ? '1' : '0') + ':' + (s.groupId == null ? '-' : s.groupId)
            : '-'
          : 'L';
      })
      .join('|');
    if (sig === lastSlotsSig) return;
    lastSlotsSig = sig;
    for (let i = 0; i < state.slotCount; i++) {
      const el = $slotRow.querySelector('[data-slot="' + i + '"]');
      if (!el) continue;
      const s = state.slots[i];
      if (!s) {
        el.className = 'slot empty';
        el.innerHTML = '<span class="slot-pocket" aria-hidden="true"></span>';
        el.setAttribute('aria-label', 'Slot ' + (i + 1) + ', empty');
        continue;
      }
      const col = Core.COLORS[s.color];
      const light = colorInkClass(s.color) ? ' light' : '';
      const linked = s.groupId != null;
      const awaiting = linked && s.count <= 0;
      el.className = 'slot occupied' + (s.stalled ? ' stalled' : '') + (linked ? ' linked' : '') + (awaiting ? ' awaiting' : '');
      el.innerHTML =
        '<span class="slot-disc' + light + '" style="--c:' + col.hex + ';--cl:' + col.light + ';--cd:' + col.dark + '" aria-hidden="true">' +
        '<span class="slot-ring"></span><span class="slot-num">' + s.count + '</span>' +
        '</span>' +
        ANT_PERCH_SVG +
        '<span class="stall-pip" aria-hidden="true"></span>';
      el.setAttribute(
        'aria-label',
        'Slot ' + (i + 1) + ', ' + col.name + ' puck with ' + s.count + (s.count === 1 ? ' ant' : ' ants') +
          (s.stalled ? ', stalled' : '') +
          (linked ? ', linked group circle' : '') +
          '. Circles stay on the board'
      );
    }
  }

  function traySignature() {
    if (!state) return '';
    let sig = '';
    for (const p of state.tray) {
      sig += p.id + ':' + p.color + ':' + p.count + ':' + (p.groupId == null ? '-' : p.groupId) + ':' + p.column + '|';
    }
    return sig;
  }

  function capturePuckRects() {
    const map = new Map();
    for (const el of $trayGrid.querySelectorAll('.puck')) {
      const id = Number(el.dataset.puckId);
      if (id) map.set(id, el.getBoundingClientRect());
    }
    return map;
  }

  function renderTray() {
    if (!state) return;
    const oldRects = capturePuckRects();
    const scrollTop = $trayScroll.scrollTop;
    const trayColumns = Core.getTrayColumns(state);
    const frag = document.createDocumentFragment();
    const columnEls = [];
    for (let c = 0; c < Core.TRAY_COLUMNS; c++) {
      const colEl = document.createElement('div');
      colEl.className = 'tray-col';
      colEl.dataset.column = String(c);
      columnEls.push(colEl);
    }
    for (let c = 0; c < trayColumns.length; c++) {
      const colPucks = trayColumns[c];
      for (let row = 0; row < colPucks.length; row++) {
        const p = colPucks[row];
        const col = Core.COLORS[p.color];
        const isTop = row === 0;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className =
          'puck' +
          (colorInkClass(p.color) ? ' light' : '') +
          (p.groupId != null ? ' linked' : '') +
          (isTop ? '' : ' planning') +
          (oldRects.size && !oldRects.has(p.id) ? ' fresh' : '');
        btn.dataset.puckId = String(p.id);
        btn.dataset.column = String(c);
        btn.dataset.row = String(row);
        if (!isTop) {
          btn.tabIndex = -1;
          btn.setAttribute('aria-disabled', 'true');
          btn.setAttribute(
            'aria-label',
            col.name + ' puck, ' + p.count + (p.count === 1 ? ' ant' : ' ants') + ' remaining' +
              (p.groupId != null ? ', linked' : '') +
              ', planning row ' + (row + 1) + '. Play the first row to move it up.'
          );
        } else {
          btn.setAttribute(
            'aria-label',
            col.name + ' puck, ' + p.count + (p.count === 1 ? ' ant' : ' ants') + ' remaining' +
              (p.groupId != null ? ', linked' : '') +
              '. Tap to load, drag to a slot'
          );
          attachPuckHandlers(btn, p.id);
        }
        btn.innerHTML = puckDiscHtml(p.color, p.count);
        columnEls[c].appendChild(btn);
      }
    }
    for (const el of columnEls) frag.appendChild(el);
    $trayGrid.innerHTML = '';
    $trayGrid.appendChild(frag);
    $trayGrid.classList.toggle('has-groups', state.tray.some(function (p) { return p.groupId != null; }));
    $trayScroll.scrollTop = scrollTop;
    lastTraySig = traySignature();

    // FLIP animation for pucks that existed before
    let flipped = false;
    if (!reducedMotion && oldRects.size) {
      for (const el of $trayGrid.querySelectorAll('.puck')) {
        const id = Number(el.dataset.puckId);
        const old = oldRects.get(id);
        if (!old) continue;
        const now = el.getBoundingClientRect();
        const dx = old.left - now.left;
        const dy = old.top - now.top;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          flipped = true;
          el.style.transition = 'none';
          el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
          requestAnimationFrame(function () {
            el.style.transition = 'transform 180ms ease-out';
            el.style.transform = '';
            window.setTimeout(function () {
              el.style.transition = '';
              el.style.transform = '';
            }, 220);
          });
        }
      }
    }
    if (flipped) trayRodsFollowUntil = performance.now() + 240;
    applyHighlightClasses();
    updateTrayScrollMode();
    redrawRods();
    requestAnimationFrame(redrawRods);
  }

  function refreshTrayIfChanged() {
    if (!state) return;
    if (traySignature() !== lastTraySig) renderTray();
  }

  function applyHighlightClasses() {
    if (!state || !visual) return;
    const pid = visual.highlightPuck;
    const gid = visual.highlightGroup;
    const groupActive = gid != null;
    for (const el of $trayGrid.querySelectorAll('.puck')) {
      const id = Number(el.dataset.puckId);
      const p = state.tray.find(function (q) {
        return q.id === id;
      });
      const isMember = groupActive && p && p.groupId === gid;
      const on = id === pid || isMember;
      el.classList.toggle('highlight', !!on && (id === pid || groupActive));
      el.classList.toggle('group-muted', groupActive && !isMember);
    }
  }

  function setHighlight(puckId) {
    if (!state) return;
    const p = state.tray.find(function (q) {
      return q.id === puckId;
    });
    visual.highlightPuck = puckId;
    visual.highlightGroup = p && p.groupId != null ? p.groupId : null;
    applyHighlightClasses();
    redrawRods();
  }

  function clearHighlight() {
    if (!visual) return;
    visual.highlightPuck = null;
    visual.highlightGroup = null;
    applyHighlightClasses();
    redrawRods();
  }

  // ---- Link rods overlay ----

  function svgEl(tag, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k of Object.keys(attrs)) el.setAttribute(k, attrs[k]);
    return el;
  }

  function roundedPolylinePath(points, radius) {
    if (!points.length) return '';
    if (points.length === 1) return 'M' + points[0].x.toFixed(2) + ' ' + points[0].y.toFixed(2);
    if (points.length === 2) {
      return (
        'M' + points[0].x.toFixed(2) + ' ' + points[0].y.toFixed(2) +
        ' L' + points[1].x.toFixed(2) + ' ' + points[1].y.toFixed(2)
      );
    }
    let d = 'M' + points[0].x.toFixed(2) + ' ' + points[0].y.toFixed(2);
    for (let i = 1; i < points.length - 1; i++) {
      const prev = points[i - 1];
      const cur = points[i];
      const next = points[i + 1];
      const v1x = prev.x - cur.x;
      const v1y = prev.y - cur.y;
      const v2x = next.x - cur.x;
      const v2y = next.y - cur.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (!l1 || !l2) {
        d += ' L' + cur.x.toFixed(2) + ' ' + cur.y.toFixed(2);
        continue;
      }
      const r = Math.min(radius, l1 / 2, l2 / 2);
      const ax = cur.x + (v1x / l1) * r;
      const ay = cur.y + (v1y / l1) * r;
      const bx = cur.x + (v2x / l2) * r;
      const by = cur.y + (v2y / l2) * r;
      d +=
        ' L' + ax.toFixed(2) + ' ' + ay.toFixed(2) +
        ' Q' + cur.x.toFixed(2) + ' ' + cur.y.toFixed(2) + ' ' + bx.toFixed(2) + ' ' + by.toFixed(2);
    }
    const last = points[points.length - 1];
    d += ' L' + last.x.toFixed(2) + ' ' + last.y.toFixed(2);
    return d;
  }

  function pointSegmentDistSq(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    const qx = ax + dx * t;
    const qy = ay + dy * t;
    const ex = px - qx;
    const ey = py - qy;
    return ex * ex + ey * ey;
  }

  // Route a rod between two group members around any non-member circles that
  // sit between them, so a circle between linked members never looks linked.
  function routeTrayRod(start, end, obstacles, bounds) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5 || !obstacles.length) return [start, end];
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const margin = 7;
    const hits = [];
    for (const o of obstacles) {
      const ox = o.x - start.x;
      const oy = o.y - start.y;
      const t = ox * ux + oy * uy;
      if (t <= 0 || t >= len) continue;
      const perp = Math.abs(ox * nx + oy * ny);
      const clear = o.r + margin;
      if (perp < clear) hits.push({ o: o, t: t, clear: clear });
    }
    if (!hits.length) return [start, end];
    hits.sort(function (a, b) {
      return a.t - b.t;
    });
    function build(side) {
      const pts = [start];
      for (const h of hits) {
        const R = h.clear;
        const cx = h.o.x;
        const cy = h.o.y;
        pts.push({ x: cx - ux * R + nx * side * R, y: cy - uy * R + ny * side * R });
        pts.push({ x: cx + ux * R + nx * side * R, y: cy + uy * R + ny * side * R });
      }
      pts.push(end);
      return pts;
    }
    function score(pts) {
      let s = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        for (const o of obstacles) {
          const rr = o.r + 2;
          if (pointSegmentDistSq(o.x, o.y, a.x, a.y, b.x, b.y) < rr * rr) s += 4;
        }
        if (b.x < 0 || b.x > bounds.w || b.y < 0 || b.y > bounds.h) s += 2;
      }
      return s;
    }
    const plus = build(1);
    const minus = build(-1);
    return score(plus) <= score(minus) ? plus : minus;
  }

  function drawRodRouteInto(parent, points, highlighted) {
    if (!points || points.length < 2) return;
    const g = svgEl('g', { class: 'rod' + (highlighted ? ' highlight' : '') });
    const d = roundedPolylinePath(points, 9);
    g.appendChild(svgEl('path', { d: d, class: 'rod-under', 'stroke-width': highlighted ? 7 : 6, fill: 'none' }));
    g.appendChild(svgEl('path', { d: d, class: 'rod-top', 'stroke-width': highlighted ? 3.4 : 2.6, fill: 'none' }));
    g.appendChild(svgEl('circle', { cx: points[0].x, cy: points[0].y, r: 3.4, class: 'rod-cap' }));
    const last = points[points.length - 1];
    g.appendChild(svgEl('circle', { cx: last.x, cy: last.y, r: 3.4, class: 'rod-cap' }));
    parent.appendChild(g);
  }

  function drawRodInto(parent, x1, y1, x2, y2, highlighted) {
    drawRodRouteInto(parent, [{ x: x1, y: y1 }, { x: x2, y: y2 }], highlighted);
  }

  function redrawTrayRods() {
    if (!state || !$rodLayer) return;
    const groups = Core.getGroups(state);
    while ($rodLayer.firstChild) $rodLayer.removeChild($rodLayer.firstChild);
    if (!groups.length) {
      $rodLayer.style.display = 'none';
      return;
    }
    $rodLayer.style.display = 'block';
    const innerW = Math.max(1, $trayInner.offsetWidth || $trayInner.clientWidth);
    const innerH = Math.max(1, $trayInner.offsetHeight || $trayInner.clientHeight);
    $rodLayer.setAttribute('viewBox', '0 0 ' + innerW + ' ' + innerH);
    $rodLayer.setAttribute('width', String(innerW));
    $rodLayer.setAttribute('height', String(innerH));
    const innerRect = $trayInner.getBoundingClientRect();
    const elById = new Map();
    const puckInfos = [];
    for (const el of $trayGrid.querySelectorAll('.puck')) {
      const id = Number(el.dataset.puckId);
      elById.set(id, el);
      const r = el.getBoundingClientRect();
      puckInfos.push({
        id: id,
        x: r.left + r.width / 2 - innerRect.left,
        y: r.top + r.height / 2 - innerRect.top,
        r: Math.min(r.width, r.height) / 2,
      });
    }
    const bounds = { w: innerW, h: innerH };
    for (const g of groups) {
      const memberIds = new Set(g.puckIds);
      const obstacles = puckInfos.filter(function (info) {
        return !memberIds.has(info.id);
      });
      const pts = [];
      for (const pid of g.puckIds) {
        const info = puckInfos.find(function (p) {
          return p.id === pid;
        });
        if (!info) continue;
        pts.push({ x: info.x, y: info.y });
      }
      if (pts.length < 2) continue;
      const highlighted =
        visual.highlightGroup === g.id || (visual.highlightPuck != null && g.puckIds.indexOf(visual.highlightPuck) >= 0);
      for (let i = 0; i < pts.length - 1; i++) {
        const route = routeTrayRod(pts[i], pts[i + 1], obstacles, bounds);
        drawRodRouteInto($rodLayer, route, highlighted);
      }
    }
  }

  function redrawSlotRods() {
    if (!state || !$slotRodLayer || !$slotBox) return;
    const groups = Core.getSlotGroups(state);
    while ($slotRodLayer.firstChild) $slotRodLayer.removeChild($slotRodLayer.firstChild);
    if (!groups.length) {
      $slotRodLayer.style.display = 'none';
      return;
    }
    $slotRodLayer.style.display = 'block';
    const boxW = Math.max(1, $slotBox.offsetWidth || $slotBox.clientWidth);
    const boxH = Math.max(1, $slotBox.offsetHeight || $slotBox.clientHeight);
    $slotRodLayer.setAttribute('viewBox', '0 0 ' + boxW + ' ' + boxH);
    $slotRodLayer.setAttribute('width', String(boxW));
    $slotRodLayer.setAttribute('height', String(boxH));
    const boxRect = $slotBox.getBoundingClientRect();
    for (const g of groups) {
      const pts = [];
      for (const entry of g.slots) {
        const el = $slotRow.querySelector('[data-slot="' + entry.slotIndex + '"]');
        if (!el) continue;
        const r = el.getBoundingClientRect();
        pts.push({
          x: r.left + r.width / 2 - boxRect.left,
          y: r.top + r.height / 2 - boxRect.top,
        });
      }
      if (pts.length < 2) continue;
      for (let i = 0; i < pts.length - 1; i++) {
        drawRodInto($slotRodLayer, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, true);
      }
    }
  }

  function redrawRods() {
    redrawTrayRods();
    redrawSlotRods();
  }

  function captureGroupRodPoints(groupId) {
    if (groupId == null || !state) return null;
    const groups = Core.getGroups(state);
    const g = groups.find(function (x) {
      return x.id === groupId;
    });
    if (!g) return null;
    const elById = new Map();
    for (const el of $trayGrid.querySelectorAll('.puck')) elById.set(Number(el.dataset.puckId), el);
    const pts = [];
    for (const pid of g.puckIds) {
      const el = elById.get(pid);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      pts.push({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    }
    return pts.length >= 2 ? pts : null;
  }

  function fadeRodsWithPoints(pts) {
    if (!pts || pts.length < 2) return;
    const svg = svgEl('svg', { class: 'rod-fade-layer', 'aria-hidden': 'true' });
    for (let i = 0; i < pts.length - 1; i++) {
      drawRodInto(svg, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, true);
    }
    $fxLayer.appendChild(svg);
    requestAnimationFrame(function () {
      svg.classList.add('out');
    });
    window.setTimeout(function () {
      if (svg.parentNode) svg.parentNode.removeChild(svg);
    }, 300);
  }

  // ---- Flying puck clones ----

  function flyClone(fromRect, toRect, colorKey, count, delayMs) {
    if (!fromRect || !toRect || reducedMotion) return;
    const col = Core.COLORS[colorKey];
    const size = Math.min(fromRect.width, fromRect.height);
    const el = document.createElement('div');
    el.className = 'fly-puck ' + (colorInkClass(colorKey) ? 'light' : '');
    el.style.width = size + 'px';
    el.style.height = size + 'px';
    el.style.left = fromRect.left + (fromRect.width - size) / 2 + 'px';
    el.style.top = fromRect.top + (fromRect.height - size) / 2 + 'px';
    el.style.setProperty('--puck', size + 'px');
    el.style.setProperty('--c', col.hex);
    el.style.setProperty('--cl', col.light);
    el.style.setProperty('--cd', col.dark);
    el.innerHTML = '<span class="puck-disc ' + (colorInkClass(colorKey) ? 'light ' : '') + '" style="--c:' + col.hex + ';--cl:' + col.light + ';--cd:' + col.dark + '"><span class="puck-ring"></span><span class="puck-num">' + count + '</span></span>';
    $fxLayer.appendChild(el);
    const dx = toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2);
    const dy = toRect.top + toRect.height / 2 - (fromRect.top + fromRect.height / 2);
    el.style.transitionDelay = (delayMs || 0) + 'ms';
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        el.classList.add('fly');
        el.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(0.72)';
        el.style.opacity = '0.15';
      });
    });
    window.setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 260 + (delayMs || 0));
  }

  function slotRect(slotIndex) {
    const el = $slotRow.querySelector('[data-slot="' + slotIndex + '"]');
    return el ? el.getBoundingClientRect() : null;
  }

  // ---------------------------------------------------------------------------
  // Drag & drop for tray pucks
  // ---------------------------------------------------------------------------

  function startDragGhost(d, e) {
    if (!state) return;
    const p = state.tray.find(function (q) {
      return q.id === d.puckId;
    });
    if (!p) return;
    const col = Core.COLORS[p.color];
    const size = Math.max(44, Math.min(58, d.el.getBoundingClientRect().width));
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost ' + (colorInkClass(p.color) ? 'light' : '');
    ghost.style.width = size + 'px';
    ghost.style.height = size + 'px';
    ghost.style.setProperty('--puck', size + 'px');
    ghost.innerHTML = puckDiscHtml(p.color, p.count);
    ghost.firstChild.style.setProperty('--c', col.hex);
    ghost.firstChild.style.setProperty('--cl', col.light);
    ghost.firstChild.style.setProperty('--cd', col.dark);
    document.body.appendChild(ghost);
    d.ghost = ghost;
    if (d.el) d.el.classList.add('dragging');
    positionDragGhost(e.clientX, e.clientY);
  }

  function positionDragGhost(x, y) {
    if (!drag || !drag.ghost) return;
    drag.ghost.style.transform = 'translate(' + (x - drag.ghost.offsetWidth / 2) + 'px,' + (y - drag.ghost.offsetHeight / 2) + 'px) scale(1.12)';
  }

  function slotIndexAtPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || !el.closest) return null;
    const slotEl = el.closest('.slot');
    if (!slotEl || slotEl.classList.contains('locked')) return null;
    const idx = Number(slotEl.dataset.slot);
    return Number.isInteger(idx) ? idx : null;
  }

  function highlightSlotUnder(x, y) {
    const idx = slotIndexAtPoint(x, y);
    for (const el of $slotRow.querySelectorAll('.slot')) {
      el.classList.toggle('drop-hover', idx != null && Number(el.dataset.slot) === idx);
    }
  }

  function endDragGhost(d) {
    if (d && d.ghost && d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
    if (d && d.el) d.el.classList.remove('dragging');
    for (const el of $slotRow.querySelectorAll('.slot')) el.classList.remove('drop-hover');
  }

  function trayNeedsScroll() {
    return $trayScroll.scrollHeight > $trayScroll.clientHeight + 2;
  }

  function updateTrayScrollMode() {
    // When the tray overflows, touch drags scroll natively (touch-action: pan-y);
    // when every puck fits, touch drags can pull pucks directly to slots.
    const allowDrag = !trayNeedsScroll();
    $trayScroll.classList.toggle('allow-drag', allowDrag);
  }

  function attachPuckHandlers(el, puckId) {
    el.addEventListener('pointerdown', function (e) {
      if (inputLocked()) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const touchScroll = e.pointerType === 'touch' && trayNeedsScroll();
      if (!touchScroll) e.preventDefault();
      drag = {
        puckId: puckId,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        el: el,
        ghost: null,
        touchScroll: touchScroll,
      };
      setHighlight(puckId);
      if (!touchScroll) {
        try {
          el.setPointerCapture(e.pointerId);
        } catch (err) {
          /* ignore */
        }
      }
    });
    el.addEventListener('pointermove', function (e) {
      if (!drag || drag.pointerId !== e.pointerId || drag.puckId !== puckId) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 8) {
        drag.moved = true;
        if (!drag.touchScroll) startDragGhost(drag, e);
      }
      if (drag.moved && !drag.touchScroll) {
        positionDragGhost(e.clientX, e.clientY);
        highlightSlotUnder(e.clientX, e.clientY);
      }
    });
    function finish(e, cancelled) {
      if (!drag || drag.pointerId !== e.pointerId || drag.puckId !== puckId) return;
      const d = drag;
      drag = null;
      const wasMoved = d.moved;
      endDragGhost(d);
      if (cancelled) {
        clearHighlight();
        return;
      }
      if (wasMoved) {
        const idx = slotIndexAtPoint(e.clientX, e.clientY);
        if (idx == null) {
          clearHighlight();
          return;
        }
        attemptLoad(puckId, idx);
      } else {
        attemptLoad(puckId, null);
      }
      clearHighlight();
    }
    el.addEventListener('pointerup', function (e) {
      finish(e, false);
    });
    el.addEventListener('pointercancel', function (e) {
      finish(e, true);
    });
    el.addEventListener('pointerenter', function (e) {
      if (!drag && e.pointerType === 'mouse') setHighlight(puckId);
    });
    el.addEventListener('pointerleave', function () {
      if (!drag) clearHighlight();
    });
    el.addEventListener('focus', function () {
      if (!drag) setHighlight(puckId);
    });
    el.addEventListener('blur', function () {
      if (!drag) clearHighlight();
    });
    el.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });
    // Keyboard activation (Enter/Space on a focused button fires a detail-0 click)
    el.addEventListener('click', function (e) {
      if (e.detail === 0 && !inputLocked()) {
        attemptLoad(puckId, null);
        clearHighlight();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Input lock & core actions
  // ---------------------------------------------------------------------------

  function inputLocked() {
    return !state || state.complete || modalOpen || lostShown;
  }

  function attemptLoad(puckId, targetSlot) {
    if (inputLocked()) return;
    const oldRects = capturePuckRects();
    const hoverPuck = state.tray.find(function (q) {
      return q.id === puckId;
    });
    const preGroupId = hoverPuck && hoverPuck.groupId != null ? hoverPuck.groupId : null;
    const preRodPts = preGroupId != null ? captureGroupRodPoints(preGroupId) : null;
    const res = Core.loadPuck(state, puckId, targetSlot);
    if (!res.ok) {
      if (res.reason === 'full') {
        shake($slotRow);
        showToast('Slots are full — wait for one to empty');
      } else if (res.reason === 'slots') {
        shake($slotRow);
        shakeGroupPucks(res.groupId);
        showToast('Needs ' + res.need + ' free slots');
      } else if (res.reason === 'occupied') {
        const el = $slotRow.querySelector('[data-slot="' + res.slotIndex + '"]');
        nudge(el);
        showToast('That slot is busy');
      } else if (res.reason === 'group-row') {
        shakeGroupPucks(res.groupId);
        showToast('Linked circles must all be in the first row');
      } else if (res.reason === 'not-top') {
        showToast('Only the first row can be played');
      }
      clearHighlight();
      return;
    }
    void preRodPts;
    void fadeRodsWithPoints;
    const targets = res.loaded.map(function (l) {
      return slotRect(l.slotIndex);
    });
    for (let i = 0; i < res.loaded.length; i++) {
      const l = res.loaded[i];
      flyClone(oldRects.get(l.puckId), targets[i], l.color, l.count, i * 25);
    }
    clearHighlight();
    refreshAllDom();
    stateDirty = true;
    scheduleSave();
  }

  function shakeGroupPucks(groupId) {
    if (groupId == null || !state) return;
    for (const el of $trayGrid.querySelectorAll('.puck')) {
      const id = Number(el.dataset.puckId);
      const p = state.tray.find(function (q) {
        return q.id === id;
      });
      if (p && p.groupId === groupId) {
        el.classList.remove('shake');
        void el.offsetWidth;
        el.classList.add('shake');
      }
    }
  }

  // Loaded circles stay on the board: there are no take-backs. Tapping a
  // loaded slot just reminds the player (and nudges the pocket).
  function onSlotClick(slotIndex) {
    if (inputLocked()) return;
    const slot = state.slots[slotIndex];
    if (!slot) return;
    const el = $slotRow.querySelector('.slot[data-slot="' + slotIndex + '"]');
    nudge(el);
    showToast('No take-backs — circles stay on the board', 900);
  }

  function onBoosterClick(kind) {
    if (inputLocked()) return;
    endBoosterHold(0);
    const btn = document.getElementById('booster-' + kind);
    const res = Core.useBooster(state, kind);
    if (!res.ok) {
      shakeButton(btn);
      if (res.reason === 'empty') showToast('No ' + BOOSTER_LABELS[kind] + ' charges left');
      else if (res.reason === 'noop') showToast('Nothing to do right now');
      else if (res.reason === 'full') showToast('Slots already full');
      else if (res.reason === 'max') showToast('All slots are already active');
      return;
    }
    if (res.events && res.events.length) {
      handleEvents(res.events, null, { fromStep: false });
    }
    if (res.kind === 'slot') {
      buildSlotDom();
      rebuildStaticCanvases();
      showToast('Extra slot added', 900);
    }
    if (res.kind === 'autoload' && res.loaded && res.loaded.length) {
      // subtle pop on the newly filled slots handled by DOM refresh
    }
    refreshAllDom();
    stateDirty = true;
    scheduleSave();
    if (state.complete && !completeAt) onLevelComplete();
  }

  function onSpeedClick() {
    if (!state) return;
    state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 3 : 1;
    save.speed = state.speed;
    updateSpeedDom();
    showToast('Speed x' + state.speed, 650);
    persistSoon();
  }

  function persistSoon() {
    scheduleSave();
  }

  function refreshAllDom() {
    if (!state) return;
    refreshProgress();
    updateSlotsDom();
    updateChargesDom();
    updateSpeedDom();
    refreshTrayIfChanged();
    redrawRods();
  }

  // ---------------------------------------------------------------------------
  // Event handling from core
  // ---------------------------------------------------------------------------

  function handleEvents(events, dt, opts) {
    if (!events || !events.length) return;
    let slotsMaybeChanged = false;
    for (const ev of events) {
      if (ev.type === 'remove') {
        clearBlockCell(ev.cell);
        // Ants simply pick the pixel up and carry it off; no pop/crumb burst.
        if (ev.by !== 'ant') {
          addPop(ev.cell, ev.color);
          spawnCrumbs(ev.cell, ev.color, ev.by);
        }
        stateDirty = true;
        slotsMaybeChanged = true;
      } else if (ev.type === 'arrive') {
        spawnReturnAnt(ev);
      } else if (ev.type === 'despawn') {
        if (ev.target != null && state.grid[ev.target] !== 0) {
          spawnPuff(ev.target, ev.color);
        }
        slotsMaybeChanged = true;
      } else if (ev.type === 'spawn') {
        // Pace the outside walk by its real length so ants on the ant road stay
        // close to the board pace instead of sprinting across long routes.
        const ant = state.ants.find(function (a) { return a.id === ev.antId; });
        if (ant && view && view.cell > 0) {
          const line = approachLine(ant, slotAnchor(ant.slotIndex));
          const jitter = 1 + ((((ant.id * 37) % 11) - 5) * 0.012);
          if (line.length > 0) ant.leadIn = line.length / view.cell / (APPROACH_PACE * jitter);
        }
        slotsMaybeChanged = true;
      } else if (ev.type === 'stall' || ev.type === 'slot-freed' || ev.type === 'slot-decrement') {
        slotsMaybeChanged = true;
      } else if (ev.type === 'tray-removed' || ev.type === 'tray-decrement') {
        slotsMaybeChanged = true;
      } else if (ev.type === 'complete') {
        slotsMaybeChanged = true;
      }
    }
    if (slotsMaybeChanged) {
      refreshProgress();
      updateSlotsDom();
      refreshTrayIfChanged();
      updateChargesDom();
      redrawRods();
    }
    if (state.complete && !completeAt) onLevelComplete();
    void dt;
    void opts;
  }

  // ---------------------------------------------------------------------------
  // Level completion, win flow, progression
  // ---------------------------------------------------------------------------

  function onLevelComplete() {
    if (!state || !state.complete || completeAt) return;
    completeAt = performance.now();
    const levelNum = state.levelNumber;
    const key = String(levelNum);
    save.solved[key] = true;
    if (levelNum + 1 > save.highestUnlocked) save.highestUnlocked = levelNum + 1;
    save.snapshot = null;
    lastResult = {
      levelNumber: levelNum,
      name: state.level.name,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    } catch (err) {
      /* ignore */
    }
    stateDirty = false;
  }

  // Dead end accepted: freeze the level, drop the resume snapshot and show the
  // loss overlay. Progress (unlocked levels) is untouched.
  function onLevelLost() {
    if (!state || state.complete || lostShown) return;
    lostShown = true;
    save.snapshot = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    } catch (err) {
      /* ignore */
    }
    stateDirty = false;
    openModal('lost');
  }

  function showWinModal() {
    winShown = true;
    const r = lastResult;
    if (!r) return;
    openModal('win', r);
  }

  // ---------------------------------------------------------------------------
  // Modals
  // ---------------------------------------------------------------------------

  function modalIsDismissible() {
    return modalName === 'howto' || modalName === 'pause' || modalName === 'levels' || modalName === 'confirm-reset';
  }

  function openModal(name, opts) {
    endBoosterHold(0);
    modalName = name;
    modalOpts = opts || {};
    modalOpen = true;
    lastFocusBeforeModal = document.activeElement;
    $modalRoot.classList.remove('hidden');
    $modalRoot.setAttribute('aria-hidden', 'false');
    renderModal();
    const focusEl = $modalRoot.querySelector('[data-autofocus]') || $modalRoot.querySelector('button');
    if (focusEl) {
      try {
        focusEl.focus({ preventScroll: true });
      } catch (err) {
        focusEl.focus();
      }
    }
  }

  function closeModal(opts) {
    if (!modalOpen) return;
    const wasName = modalName;
    const wasOpts = modalOpts;
    modalOpen = false;
    modalName = null;
    modalOpts = null;
    $modalRoot.classList.add('hidden');
    $modalRoot.setAttribute('aria-hidden', 'true');
    $modalRoot.innerHTML = '';
    if (wasName === 'howto' && save.seenHowTo === false) {
      save.seenHowTo = true;
      persist();
    }
    if (lastFocusBeforeModal && lastFocusBeforeModal.focus) {
      try {
        lastFocusBeforeModal.focus({ preventScroll: true });
      } catch (err) {
        /* ignore */
      }
    }
    lastFocusBeforeModal = null;
    lastFrameTs = 0;
    if (wasName === 'levels' && wasOpts && wasOpts.returnTo && !(opts && opts.skipReturn)) {
      if (wasOpts.returnTo === 'win' && state && state.complete) openModal('win', lastResult);
      else if (wasOpts.returnTo === 'pause' && state && !state.complete) openModal('pause');
    }
  }

  function modalShell(title, bodyHtml, options) {
    options = options || {};
    return (
      '<div class="modal-backdrop" data-action="backdrop"></div>' +
      '<div class="modal-card ' + (options.className || '') + '" role="dialog" aria-modal="true" aria-label="' + (options.ariaLabel || title || 'Dialog') + '">' +
      (title ? '<h2 class="modal-title">' + title + '</h2>' : '') +
      bodyHtml +
      '</div>'
    );
  }

  function renderModal() {
    if (!modalName) return;
    let html = '';
    if (modalName === 'howto') {
      html = modalShell(
        'How to Play',
        '<div class="howto-list">' +
          '<div class="howto-item"><span class="howto-ico block-ico" aria-hidden="true"></span><div><b>Ants remove blocks.</b> Each ant carries away one block of its own color.</div></div>' +
          '<div class="howto-item"><span class="howto-ico edge-ico" aria-hidden="true"></span><div><b>Only from the outside.</b> Blocks touching an open path to the mat edge are reachable. Inner colors are sealed until you open a corridor — that\'s a <b>breakthrough</b>.</div></div>' +
          '<div class="howto-item"><span class="howto-ico slot-ico" aria-hidden="true"></span><div><b>First row only.</b> The tray has four columns. Only the top circle of each column can be played; lower rows are for planning. Loaded circles <b>stay on the board</b> — there are no take-backs.</div></div>' +
          '<div class="howto-item"><span class="howto-ico link-ico" aria-hidden="true"></span><div><b>Linked circles.</b> Rods connect 2–3 circles across columns. They can only be released together when every member is in the first row, and the connection stays until all of them are empty.</div></div>' +
          '<div class="howto-item"><span class="howto-ico boost-ico" aria-hidden="true"></span><div><b>Stuck?</b> If no active circle can reach another block, the level is lost — unless you break through with a booster. <b>Boosters</b> have 2 charges per level — hold a booster button to see what it does. Use <b>x1 »</b> to speed things up.</div></div>' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn primary" data-action="close" data-autofocus>Got it</button></div>',
        { className: 'howto-card' }
      );
    } else if (modalName === 'pause') {
      html = modalShell(
        'Paused',
        '<div class="modal-sub">Level ' + state.levelNumber + (state.level ? ' · ' + escapeHtml(state.level.name) : '') + '</div>' +
          '<div class="modal-actions col">' +
          '<button type="button" class="btn primary" data-action="close" data-autofocus>Resume</button>' +
          '<button type="button" class="btn" data-action="restart">Restart Level</button>' +
          '<button type="button" class="btn" data-action="howto">How to Play</button>' +
          '<button type="button" class="btn" data-action="levels">Levels</button>' +
          '<button type="button" class="btn subtle-danger" data-action="reset-ask">Reset All Progress</button>' +
        '</div>',
        { className: 'pause-card' }
      );
    } else if (modalName === 'win') {
      const r = modalOpts || lastResult;
      html = modalShell(
        '',
        '<div class="win-badge">Level Solved</div>' +
          '<div class="win-level">Level ' + r.levelNumber + ' · ' + escapeHtml(r.name) + '</div>' +
          '<div class="win-solved" aria-label="Solved"><span class="win-check" aria-hidden="true">' + CHECK_SVG + '</span></div>' +
          '<div class="win-sub">Every block cleared — no timer, no stars, just solved.</div>' +
          '<div class="modal-actions col">' +
          '<button type="button" class="btn primary" data-action="next" data-autofocus>Next Level</button>' +
          '<div class="modal-actions row"><button type="button" class="btn" data-action="replay">Replay</button><button type="button" class="btn" data-action="levels">Levels</button></div>' +
          '</div>',
        { className: 'win-card', ariaLabel: 'Level Solved' }
      );
    } else if (modalName === 'stuck') {
      let options = '';
      for (const kind of Core.BOOSTER_KINDS) {
        const n = state && state.charges ? state.charges[kind] || 0 : 0;
        if (n <= 0) continue;
        options +=
          '<button type="button" class="btn stuck-booster" data-action="stuck-booster" data-kind="' + kind + '"' +
          (options ? '' : ' data-autofocus') + '>' +
          '<span class="btn-main">' + BOOSTER_LABELS[kind] + ' <span class="btn-charge">x' + n + '</span></span>' +
          '<span class="btn-sub">' + escapeHtml(BOOSTER_INFO[kind]) + '</span></button>';
      }
      html = modalShell(
        'No moves left',
        '<div class="modal-sub">Every active circle is stuck: none of them can reach another block. Use a booster to break through, or accept the loss.</div>' +
          '<div class="modal-actions col">' +
          (options || '<div class="modal-sub">No booster charges left.</div>') +
          '<button type="button" class="btn subtle-danger" data-action="accept-loss"' + (options ? '' : ' data-autofocus') + '>Accept loss</button>' +
          '</div>',
        { className: 'stuck-card', ariaLabel: 'No moves left' }
      );
    } else if (modalName === 'lost') {
      html = modalShell(
        '',
        '<div class="win-badge lost-badge">Level Lost</div>' +
          '<div class="win-level">Level ' + (state ? state.levelNumber : '') + (state && state.level ? ' · ' + escapeHtml(state.level.name) : '') + '</div>' +
          '<div class="win-sub">The ants are stuck — no active circle can reach another block. Try again or jump to another level.</div>' +
          '<div class="modal-actions col">' +
          '<button type="button" class="btn primary" data-action="restart" data-autofocus>Retry Level</button>' +
          '<button type="button" class="btn" data-action="levels">Levels</button>' +
          '</div>',
        { className: 'win-card lost-card', ariaLabel: 'Level Lost' }
      );
    } else if (modalName === 'levels') {
      const highest = save.highestUnlocked;
      const maxShow = Math.min(1000, Math.max(highest + 23, 24));
      let tiles = '';
      for (let n = 1; n <= maxShow; n++) {
        const locked = n > highest;
        const solved = !!save.solved[String(n)];
        const isCurrent = state && state.levelNumber === n && !state.complete;
        if (locked) {
          tiles +=
            '<button type="button" class="lvl-tile locked" disabled aria-label="Level ' + n + ', locked">' +
            '<span class="lvl-num">' + n + '</span><span class="lvl-lock" aria-hidden="true">' + LOCK_SVG + '</span></button>';
        } else {
          tiles +=
            '<button type="button" class="lvl-tile' + (isCurrent ? ' current' : '') + (solved ? ' solved' : '') + '" data-action="pick" data-lvl="' + n + '" aria-label="Level ' + n + (solved ? ', solved' : ', not solved') + '">' +
            '<span class="lvl-num">' + n + '</span>' +
            '<span class="lvl-mark" aria-hidden="true">' + (solved ? CHECK_SVG : '') + '</span></button>';
        }
      }
      html = modalShell(
        'Levels',
        '<div class="levels-top"><button type="button" class="btn primary small" data-action="jump" data-autofocus>Jump to Level ' + highest + '</button></div>' +
          '<div class="levels-grid">' + tiles + '</div>' +
          '<div class="modal-actions"><button type="button" class="btn" data-action="close">Close</button></div>',
        { className: 'levels-card' }
      );
    } else if (modalName === 'confirm-reset') {
      html = modalShell(
        'Reset all progress?',
        '<div class="modal-sub">This clears your unlocked levels, solved marks and saved progress. This cannot be undone.</div>' +
          '<div class="modal-actions row"><button type="button" class="btn" data-action="close" data-autofocus>Cancel</button><button type="button" class="btn danger" data-action="reset-yes">Reset</button></div>',
        { className: 'confirm-card' }
      );
    }
    $modalRoot.innerHTML = html;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function onModalAction(action, target) {
    if (action === 'backdrop') {
      if (modalIsDismissible()) closeModal();
      return;
    }
    if (action === 'close') {
      closeModal();
      return;
    }
    if (action === 'next') {
      const n = lastResult ? lastResult.levelNumber + 1 : state.levelNumber + 1;
      closeModal({ skipReturn: true });
      startLevel(n, { fresh: true });
      return;
    }
    if (action === 'replay') {
      const n = lastResult ? lastResult.levelNumber : state.levelNumber;
      closeModal({ skipReturn: true });
      startLevel(n, { fresh: true });
      return;
    }
    if (action === 'levels') {
      const returnTo = modalName === 'win' ? 'win' : modalName === 'pause' ? 'pause' : null;
      openModal('levels', returnTo ? { returnTo: returnTo } : {});
      return;
    }
    if (action === 'restart') {
      closeModal({ skipReturn: true });
      startLevel(state.levelNumber, { fresh: true });
      return;
    }
    if (action === 'howto') {
      openModal('howto');
      return;
    }
    if (action === 'stuck-booster') {
      const kind = target && target.dataset ? target.dataset.kind : null;
      closeModal({ skipReturn: true });
      if (kind) onBoosterClick(kind);
      return;
    }
    if (action === 'accept-loss') {
      closeModal({ skipReturn: true });
      onLevelLost();
      return;
    }
    if (action === 'reset-ask') {
      openModal('confirm-reset');
      return;
    }
    if (action === 'reset-yes') {
      const speed = save.speed;
      save = defaultSave();
      save.speed = speed;
      save.seenHowTo = true;
      persist();
      closeModal({ skipReturn: true });
      startLevel(1, { fresh: true });
      return;
    }
    if (action === 'pick') {
      const n = Number(target.dataset.lvl);
      pickLevel(n);
      return;
    }
    if (action === 'jump') {
      pickLevel(save.highestUnlocked);
      return;
    }
  }

  function pickLevel(n) {
    if (!Number.isInteger(n) || n < 1 || n > save.highestUnlocked) return;
    if (state && state.levelNumber === n && !state.complete) {
      closeModal({ skipReturn: true });
      return;
    }
    closeModal({ skipReturn: true });
    startLevel(n, { fresh: true });
  }

  // ---------------------------------------------------------------------------
  // Starting / restarting levels
  // ---------------------------------------------------------------------------

  function startLevel(n, opts) {
    const slotCount = Core.slotsForLevel(n);
    const st = Core.createState(n, { slotCount: slotCount, speed: save.speed });
    startWithState(st, opts);
  }

  function startWithState(st, opts) {
    opts = opts || {};
    state = st;
    save.speed = state.speed;
    winShown = false;
    lostShown = false;
    completeAt = 0;
    lastResult = null;
    autoSaveTimer = 0;
    stateDirty = false;
    lastFrameTs = 0;
    lastTraySig = '';
    lastSlotsSig = '';
    lastProgressText = '';
    trayRodsFollowUntil = 0;
    visual = createVisualState();
    endBoosterHold(0);
    if (drag && drag.ghost && drag.ghost.parentNode) drag.ghost.parentNode.removeChild(drag.ghost);
    drag = null;
    $fxLayer.innerHTML = '';
    $hintToast.classList.remove('show');
    computeView();
    rebuildStaticCanvases();
    buildSlotDom();
    $trayScroll.scrollTop = 0;
    $modalRoot.classList.add('hidden');
    $modalRoot.setAttribute('aria-hidden', 'true');
    $modalRoot.innerHTML = '';
    modalOpen = false;
    modalName = null;
    modalOpts = null;
    $levelLabel.textContent = 'Level ' + state.levelNumber;
    renderTray();
    refreshAllDom();
    if (!opts.silent) {
      showToast('Level ' + state.levelNumber + ' · ' + state.level.name, 1500);
    }
    scheduleSave();
  }

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------

  function loop(ts) {
    rafId = window.requestAnimationFrame(loop);
    if (!state) return;
    if (!lastFrameTs) lastFrameTs = ts;
    let dt = ts - lastFrameTs;
    lastFrameTs = ts;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > 50) dt = 50;

    if (document.hidden) return;

    if (!modalOpen && !state.complete && !winShown && !lostShown && Core.isStuck(state)) {
      openModal('stuck');
    }
    const running = !modalOpen && !state.complete && !winShown && !lostShown;
    if (running) {
      const events = Core.stepSim(state, dt);
      if (events.length) handleEvents(events, dt, { fromStep: true });
      if (state.complete && !completeAt) onLevelComplete();
      autoSaveTimer += dt;
      if (stateDirty && autoSaveTimer >= 650) {
        autoSaveTimer = 0;
        stateDirty = false;
        scheduleSave();
      }
    }
    // Keep finishing effects (pops, crumbs, returning ants) animating after the
    // last block is removed, up until the win overlay opens.
    const animating = !modalOpen && !winShown && !lostShown;
    updateAnimations(animating ? dt : 0);
    renderFrame(ts);
    if (trayRodsFollowUntil) {
      if (performance.now() <= trayRodsFollowUntil) redrawRods();
      else trayRodsFollowUntil = 0;
    }
    if (state.complete && !winShown && !modalOpen) {
      const delay = reducedMotion ? 260 : 720;
      if (completeAt && performance.now() - completeAt >= delay) showWinModal();
    }
  }

  // ---------------------------------------------------------------------------
  // Static UI bindings
  // ---------------------------------------------------------------------------

  function bindStaticUI() {
    $speedBtn.addEventListener('click', onSpeedClick);
    $('#pause-btn').addEventListener('click', function () {
      if (!state || modalOpen || state.complete || winShown) return;
      openModal('pause');
    });
    for (const kind of Core.BOOSTER_KINDS) {
      const btn = document.getElementById('booster-' + kind);
      if (!btn) continue;
      attachBoosterInfo(btn, kind);
      btn.addEventListener('click', function () {
        if (performance.now() < boosterTipSuppressUntil) return; // long-press only showed info
        onBoosterClick(kind);
      });
    }
    $modalRoot.addEventListener('click', function (e) {
      const target = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
      if (!target) return;
      onModalAction(target.dataset.action, target);
    });
    $trayScroll.addEventListener('scroll', function () {
      redrawRods();
    }, { passive: true });
    window.addEventListener('resize', function () {
      endBoosterHold(0);
    });
    window.addEventListener('scroll', function () {
      endBoosterHold(0);
    }, { passive: true });
    $trayScroll.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });
    canvas.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (modalOpen && modalIsDismissible()) {
          e.preventDefault();
          closeModal();
        }
        return;
      }
      if (e.key === 'Tab' && modalOpen) {
        const focusables = $modalRoot.querySelectorAll('button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])');
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        flushSave();
      } else {
        lastFrameTs = 0;
      }
    });
    window.addEventListener('pagehide', flushSave);
    window.addEventListener('blur', function () {
      /* keep running; no-op */
    });
  }

  function setupResizeHandling() {
    let resizeScheduled = false;
    function handleResize() {
      if (resizeScheduled) return;
      resizeScheduled = true;
      window.requestAnimationFrame(function () {
        resizeScheduled = false;
        if (!state) return;
        computeView();
        rebuildStaticCanvases();
        updateTrayScrollMode();
        redrawRods();
      });
    }
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(handleResize);
      ro.observe($boardFrame);
    }
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    window.addEventListener('load', function () {
      try {
        navigator.serviceWorker.register('./sw.js').catch(function () {
          /* offline caching unavailable — game still works */
        });
      } catch (err) {
        /* ignore */
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  function boot() {
    bindStaticUI();
    setupResizeHandling();

    let restored = null;
    if (save.snapshot) {
      const slotCount = Core.slotsForLevel(save.highestUnlocked);
      restored = Core.decodeSnapshot(save.snapshot, { slotCount: slotCount });
      if (!restored || restored.complete) {
        restored = null;
        save.snapshot = null;
        persist();
      }
    }
    if (restored) {
      startWithState(restored, { silent: true });
    } else {
      startLevel(save.highestUnlocked, { fresh: true, silent: true });
    }
    if (!save.seenHowTo) {
      openModal('howto');
    }
    rafId = window.requestAnimationFrame(loop);
    registerServiceWorker();
    void rafId;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
