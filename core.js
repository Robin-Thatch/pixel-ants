/*
 * Pixel Ants — core.js
 * Pure, deterministic game logic. No DOM, no canvas, no timers.
 * Works in the browser (window.PixelAntsCore) and in Node (module.exports).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PixelAntsCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------

  const SAVE_VERSION = 2;
  const BASE_SLOTS = 3;
  const MAX_SLOTS = 6;
  const TRAY_COLUMNS = 4;
  // Levels no longer unlock extra slot pockets; every level starts with the
  // base three active slots. The Extra Slot booster adds more when needed.
  const SLOT_UNLOCK_LEVELS = [1, 1, 1];
  const BOOSTER_KINDS = ['bonus', 'blast', 'slot'];
  const BOOSTER_START_CHARGES = 2;
  const BONUS_REMOVE = 12;
  const BLAST_REMOVE = 25;
  const ANT_SPEED_CELLS = 6; // grid cells per second at 1x (cozy base pace)
  const ANT_APPROACH_SLOT_CELLS = 5.5; // slot circle across the tray to the ant road
  const ANT_APPROACH_PACE = 0.85; // outside walks take ~15% less time than the same distance on the board
  const SPAWN_BASE_MS = 180;
  const SPAWN_MIN_MS = 80;

  const COLORS = {
    charcoal: { name: 'Charcoal', hex: '#3b3a44', light: '#5f5e6c', dark: '#24232b', ink: '#ffffff' },
    white: { name: 'Ivory', hex: '#f7f1e3', light: '#ffffff', dark: '#d6cdb9', ink: '#3b3a44' },
    pink: { name: 'Pink', hex: '#f58ca8', light: '#ffb8cb', dark: '#c65c7b', ink: '#ffffff' },
    yellow: { name: 'Gold', hex: '#f7c948', light: '#ffe88f', dark: '#cf951d', ink: '#3b3a44' },
    orange: { name: 'Orange', hex: '#f38b3c', light: '#ffb46f', dark: '#c2611a', ink: '#ffffff' },
    green: { name: 'Green', hex: '#5cb85c', light: '#93e493', dark: '#38883d', ink: '#ffffff' },
    blue: { name: 'Blue', hex: '#4f8fe0', light: '#8fbff7', dark: '#2c61ab', ink: '#ffffff' },
    purple: { name: 'Purple', hex: '#9a6fd8', light: '#c8a8f5', dark: '#6c44aa', ink: '#ffffff' },
    red: { name: 'Red', hex: '#e4574f', light: '#ff8d85', dark: '#ac322e', ink: '#ffffff' },
    cyan: { name: 'Cyan', hex: '#45c4d6', light: '#8ee9f5', dark: '#1d8c9c', ink: '#3b3a44' },
    brown: { name: 'Umber', hex: '#b0763f', light: '#dba76d', dark: '#794b20', ink: '#ffffff' },
    magenta: { name: 'Magenta', hex: '#d95fa8', light: '#f79ad0', dark: '#9f3470', ink: '#ffffff' },
  };
  const COLOR_KEYS = Object.keys(COLORS);

  // Harmonious palette families (9 curated colors each).
  const PALETTE_FAMILIES = [
    ['yellow', 'orange', 'red', 'pink', 'magenta', 'purple', 'brown', 'charcoal', 'white'], // sunset
    ['cyan', 'blue', 'green', 'white', 'purple', 'charcoal', 'yellow', 'pink', 'magenta'], // ocean
    ['pink', 'magenta', 'purple', 'blue', 'white', 'cyan', 'red', 'charcoal', 'yellow'], // berry
    ['yellow', 'orange', 'green', 'white', 'brown', 'cyan', 'red', 'charcoal', 'pink'], // citrus
    ['charcoal', 'purple', 'magenta', 'blue', 'cyan', 'white', 'yellow', 'pink', 'red'], // midnight
    ['pink', 'white', 'cyan', 'yellow', 'purple', 'magenta', 'blue', 'red', 'green'], // candy
    ['green', 'yellow', 'brown', 'charcoal', 'white', 'orange', 'cyan', 'red', 'pink'], // forest
    ['purple', 'red', 'yellow', 'charcoal', 'blue', 'white', 'magenta', 'cyan', 'orange'], // royal
  ];

  const MOTIFS = ['lotus', 'star', 'scallop', 'rosette', 'diamond', 'sunburst', 'clover', 'pinwheel'];

  const NAME_ADJECTIVES = [
    'Lotus', 'Starlight', 'Velvet', 'Amber', 'Crimson', 'Misty', 'Golden', 'Coral',
    'Jade', 'Twilight', 'Sakura', 'Ember', 'Frost', 'Lunar', 'Sunlit', 'Mosaic',
    'Opaline', 'Saffron', 'Indigo', 'Peach', 'Willow', 'Cobalt', 'Rose', 'Honey',
    'Dewy', 'Silken', 'Neon', 'Pastel', 'Crystal', 'Dusk', 'Dawn', 'Clover',
  ];
  const NAME_NOUNS = [
    'Bloom', 'Ring', 'Rosette', 'Mandala', 'Star', 'Garden', 'Lattice', 'Petal',
    'Halo', 'Firework', 'Kaleidoscope', 'Medallion', 'Snowflake', 'Blossom', 'Mosaic',
    'Lotus', 'Sunburst', 'Wreath', 'Constellation', 'Corona', 'Spiral', 'Window',
  ];

  const dirs4 = [[0, -1], [1, 0], [0, 1], [-1, 0]];

  // ---------------------------------------------------------------------------
  // Seeded RNG
  // ---------------------------------------------------------------------------

  function hashNumber(n) {
    const s = String(n) + ':pixel-ants';
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
    h = Math.imul(h, 0x27d4eb2f);
    h ^= h >>> 16;
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeRng(seed) {
    const next = mulberry32(seed >>> 0);
    return {
      next,
      int(min, max) {
        return min + Math.floor(next() * (max - min + 1));
      },
      chance(p) {
        return next() < p;
      },
      pick(arr) {
        return arr[Math.floor(next() * arr.length)];
      },
      shuffle(arr) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(next() * (i + 1));
          const tmp = a[i];
          a[i] = a[j];
          a[j] = tmp;
        }
        return a;
      },
    };
  }

  // Per-state RNG (saved in snapshots so booster randomness is reproducible).
  function stateRand(state) {
    state.rngState = (state.rngState + 0x6d2b79f5) | 0;
    let t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Fixed orders so consecutive levels cycle through palettes and motifs.
  const FAMILY_ORDER = makeRng(0xf00d1234).shuffle([0, 1, 2, 3, 4, 5, 6, 7]);
  const MOTIF_ORDER = makeRng(0xa17e5eed).shuffle(MOTIFS.slice());

  // ---------------------------------------------------------------------------
  // Difficulty curves
  // ---------------------------------------------------------------------------

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function slotsForLevel(levelNumber) {
    void levelNumber;
    return BASE_SLOTS;
  }

  function slotUnlocked(slotIndex) {
    return slotIndex >= 0 && slotIndex < BASE_SLOTS;
  }

  function unlockedSlots() {
    return BASE_SLOTS;
  }

  function levelSize(level) {
    // Slightly steeper growth than before: bigger mandalas arrive a few levels sooner.
    const thresholds = [1, 3, 6, 9, 13, 18, 24, 31];
    const sizes = [21, 25, 29, 33, 37, 41, 45, 49];
    let out = sizes[0];
    for (let i = 0; i < thresholds.length; i++) {
      if (level >= thresholds[i]) out = sizes[i];
    }
    return out;
  }

  function colorsForLevel(level) {
    // Start with five colours so the first boards already have buried colours
    // that can clog slots; reach the full nine-colour palette by level 8.
    return Math.min(9, 5 + Math.floor(level / 2));
  }

  function layersForLevel(level) {
    return Math.min(6, 2 + Math.floor((level + 1) / 2));
  }

  // ---------------------------------------------------------------------------
  // Silhouette / mandala generation
  // ---------------------------------------------------------------------------

  function makeBoundary(motif, fold, rng) {
    switch (motif) {
      case 'lotus': {
        const base = 0.68 + rng.next() * 0.06;
        const p = 0.55 + rng.next() * 0.25;
        return (th) => {
          const t = Math.abs(Math.cos((fold * th) / 2));
          return base + (1 - base) * Math.pow(t, p);
        };
      }
      case 'star': {
        const base = 0.56 + rng.next() * 0.06;
        const p = 1.6 + rng.next() * 0.9;
        return (th) => {
          const t = 0.5 + 0.5 * Math.cos(fold * th);
          return base + (1 - base) * Math.pow(t, p);
        };
      }
      case 'scallop': {
        const base = 0.8 + rng.next() * 0.05;
        const p = 0.5 + rng.next() * 0.3;
        return (th) => {
          const t = Math.abs(Math.sin((fold * th) / 2));
          return base + (1 - base) * Math.pow(t, p);
        };
      }
      case 'rosette': {
        const base = 0.58 + rng.next() * 0.06;
        return (th) => {
          const t = Math.abs(Math.cos((fold * th) / 2));
          const u = Math.abs(Math.cos(fold * th));
          return Math.min(1, base + 0.3 * t + 0.12 * u);
        };
      }
      case 'diamond': {
        const p = rng.next() < 0.5 ? 1.15 : 3.0;
        const k = p < 2 ? 1.0 : 0.8;
        return (th) => {
          const c = Math.abs(Math.cos(th));
          const s = Math.abs(Math.sin(th));
          const denom = Math.pow(Math.pow(c, p) + Math.pow(s, p), 1 / p);
          return Math.min(1, k / denom);
        };
      }
      case 'sunburst': {
        const base = 0.62 + rng.next() * 0.05;
        const p = 1.9 + rng.next() * 0.9;
        return (th) => {
          const t = Math.abs(Math.cos((fold * th) / 2));
          return base + (1 - base) * Math.pow(t, p);
        };
      }
      case 'clover': {
        const base = 0.46 + rng.next() * 0.04;
        const p = 0.3 + rng.next() * 0.15;
        return (th) => {
          const t = Math.abs(Math.cos((fold * th) / 2));
          return base + (1 - base) * Math.pow(t, p);
        };
      }
      case 'pinwheel':
      default: {
        const base = 0.68 + rng.next() * 0.06;
        const p = 0.8 + rng.next() * 0.3;
        return (th) => {
          const t = Math.abs(Math.cos((fold * th) / 2));
          return base + (1 - base) * Math.pow(t, p);
        };
      }
    }
  }

  function foldForMotif(motif, rng) {
    const options = {
      lotus: [8, 8, 6, 12],
      star: [6, 8, 4, 8],
      scallop: [8, 6, 12, 8],
      rosette: [8, 12, 8, 6],
      diamond: [4],
      sunburst: [8, 12, 6, 8],
      clover: [4, 6, 8, 4],
      pinwheel: [8, 6, 12, 8],
    }[motif] || [8];
    return options[Math.floor(rng.next() * options.length)];
  }

  const PATTERNS = ['sectors', 'petals', 'swirl', 'rings', 'rings'];

  function buildSilhouette(size, motif, fold, rng) {
    const w = size;
    const h = size;
    const n = w * h;
    const c = (size - 1) / 2;
    const maxR = c - 2; // leaves a >= 2 cell empty border
    const boundary = makeBoundary(motif, fold, rng);
    const mask = new Uint8Array(n);

    for (let y = 0; y < h; y++) {
      const dy = y - c;
      for (let x = 0; x < w; x++) {
        const dx = x - c;
        const r = Math.hypot(dx, dy) / maxR;
        if (r > 1.0) continue;
        if (r === 0) {
          mask[y * w + x] = 1;
          continue;
        }
        const th = Math.atan2(dy, dx);
        if (r <= boundary(th) + 0.015) mask[y * w + x] = 1;
      }
    }

    // Clean up: fill enclosed holes, drop isolated specks, remove disconnected bits.
    fillMaskHoles(mask, w, h);
    removeIsolatedAndDisconnected(mask, w, h);
    fillMaskHoles(mask, w, h);

    return mask;
  }

  function fillMaskHoles(mask, w, h) {
    const n = w * h;
    const seen = new Uint8Array(n);
    const queue = new Int32Array(n);
    let head = 0;
    let tail = 0;
    const push = (i) => {
      if (!seen[i] && !mask[i]) {
        seen[i] = 1;
        queue[tail++] = i;
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur / w) | 0;
      if (x > 0) push(cur - 1);
      if (x < w - 1) push(cur + 1);
      if (y > 0) push(cur - w);
      if (y < h - 1) push(cur + w);
    }
    for (let i = 0; i < n; i++) {
      if (!mask[i] && !seen[i]) mask[i] = 1; // enclosed hole -> fill
    }
  }

  function removeIsolatedAndDisconnected(mask, w, h) {
    const n = w * h;
    // Drop cells with zero orthogonal mask neighbours (two passes).
    for (let pass = 0; pass < 2; pass++) {
      const drop = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!mask[i]) continue;
          let count = 0;
          if (x > 0 && mask[i - 1]) count++;
          if (x < w - 1 && mask[i + 1]) count++;
          if (y > 0 && mask[i - w]) count++;
          if (y < h - 1 && mask[i + w]) count++;
          if (count === 0) drop.push(i);
        }
      }
      for (const i of drop) mask[i] = 0;
    }
    // Keep only the component connected to the centre (or the largest component).
    const comp = new Int32Array(n).fill(-1);
    let best = -1;
    let bestSize = 0;
    let id = 0;
    const queue = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      if (!mask[i] || comp[i] !== -1) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      comp[i] = id;
      let size = 0;
      while (head < tail) {
        const cur = queue[head++];
        size++;
        const x = cur % w;
        const y = (cur / w) | 0;
        const nb = [];
        if (x > 0) nb.push(cur - 1);
        if (x < w - 1) nb.push(cur + 1);
        if (y > 0) nb.push(cur - w);
        if (y < h - 1) nb.push(cur + w);
        for (const j of nb) {
          if (mask[j] && comp[j] === -1) {
            comp[j] = id;
            queue[tail++] = j;
          }
        }
      }
      if (size > bestSize) {
        bestSize = size;
        best = id;
      }
      id++;
    }
    if (best >= 0) {
      for (let i = 0; i < n; i++) {
        if (mask[i] && comp[i] !== best) mask[i] = 0;
      }
    }
  }

  function computeDepths(mask, w, h) {
    const n = w * h;
    const depth = new Int16Array(n).fill(-1);
    const queue = new Int32Array(n);
    let head = 0;
    let tail = 0;
    for (let i = 0; i < n; i++) {
      if (!mask[i]) {
        depth[i] = 0;
        queue[tail++] = i;
      }
    }
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur / w) | 0;
      const d = depth[cur] + 1;
      if (x > 0 && depth[cur - 1] === -1) {
        depth[cur - 1] = d;
        queue[tail++] = cur - 1;
      }
      if (x < w - 1 && depth[cur + 1] === -1) {
        depth[cur + 1] = d;
        queue[tail++] = cur + 1;
      }
      if (y > 0 && depth[cur - w] === -1) {
        depth[cur - w] = d;
        queue[tail++] = cur - w;
      }
      if (y < h - 1 && depth[cur + w] === -1) {
        depth[cur + w] = d;
        queue[tail++] = cur + w;
      }
    }
    return depth;
  }

  function patternIndex(pattern, x, y, depth, theta, fold, m) {
    if (m <= 1) return 0;
    const ang01 = ((theta / (Math.PI * 2)) % 1 + 1) % 1;
    switch (pattern) {
      case 'sectors': {
        const sec = Math.floor(ang01 * 2 * fold + 1e-9);
        return sec % m;
      }
      case 'petals': {
        const lobe = Math.floor(ang01 * fold + 1e-9);
        return lobe % m;
      }
      case 'swirl': {
        const s = (((ang01 + depth * 0.022) % 1) + 1) % 1;
        const sec = Math.floor(s * 2 * fold + 1e-9);
        return sec % m;
      }
      case 'rings': {
        const ring = Math.floor(depth / 2);
        return ring % m;
      }
      case 'checker':
        return (x + y + depth) % m;
      default:
        return 0;
    }
  }

  function splitBatches(n, rng, level) {
    if (n <= 0) return [];
    if (n < 4) return [n];
    const avg = Math.min(20, 8 + Math.floor(level / 4));
    let k = Math.max(1, Math.round(n / avg));
    while (k > 1 && n < 4 * k) k--;
    while (n > 28 * k) k++;
    if (k === 1) return [Math.min(28, n)]; // n<=28 guaranteed for k=1 after loop
    const sizes = new Array(k).fill(4);
    let rem = n - 4 * k;
    const open = [];
    for (let i = 0; i < k; i++) open.push(i);
    while (rem > 0) {
      const oi = Math.floor(rng.next() * open.length);
      const idx = open[oi];
      sizes[idx]++;
      rem--;
      if (sizes[idx] >= 28) {
        open[oi] = open[open.length - 1];
        open.pop();
      }
    }
    return rng.shuffle(sizes);
  }

  // Lay out pucks into four independent vertical columns. Rows beneath the
  // first are planning rows. Linked groups always occupy the same row across
  // distinct columns, so a group becomes playable once every member has risen
  // to the first row — and can never deadlock all columns behind buried links.
  function layoutTrayColumns(all, groups, colorDepth, rng) {
    const byId = new Map();
    for (const p of all) byId.set(p.id, p);
    const groupedIds = new Set();
    const groupUnits = [];
    for (const g of groups) {
      const members = g.puckIds.map((id) => byId.get(id)).filter(Boolean);
      for (const p of members) groupedIds.add(p.id);
      if (members.length >= 2) groupUnits.push({ members });
    }
    const singlePucks = [];
    for (const p of all) if (!groupedIds.has(p.id)) singlePucks.push(p);

    const total = all.length;
    const rowCount = Math.max(1, Math.ceil(total / TRAY_COLUMNS));
    const rows = [];
    for (let r = 0; r < rowCount; r++) {
      const width = r === rowCount - 1 ? total - TRAY_COLUMNS * (rowCount - 1) : TRAY_COLUMNS;
      rows.push({ cells: new Array(width).fill(null), free: width });
    }

    // Place linked groups across distinct columns on one shared row. Keep the
    // first row for single pucks whenever possible so the opening tray always
    // has playable singles and links sit in the planning rows below.
    const shuffledGroups = rng.shuffle(groupUnits);
    shuffledGroups.sort((a, b) => b.members.length - a.members.length);
    for (const unit of shuffledGroups) {
      const size = unit.members.length;
      let candidates = [];
      for (let r = 1; r < rows.length; r++) if (rows[r].free >= size) candidates.push(r);
      if (!candidates.length) {
        for (let r = 0; r < rows.length; r++) if (rows[r].free >= size) candidates.push(r);
      }
      if (!candidates.length) {
        // Tiny synthetic tray fallback: ignore group packing constraints.
        candidates = [];
        for (let r = 0; r < rows.length; r++) if (rows[r].free > 0) candidates.push(r);
      }
      const rowIdx = candidates[Math.floor(rng.next() * candidates.length)];
      const row = rows[rowIdx];
      const freeCols = [];
      for (let c = 0; c < row.cells.length; c++) if (!row.cells[c]) freeCols.push(c);
      const cols = rng.shuffle(freeCols).slice(0, size);
      for (let k = 0; k < unit.members.length; k++) {
        if (k >= cols.length) break;
        row.cells[cols[k]] = unit.members[k];
        row.free--;
      }
    }

    // Fill remaining planning cells with shuffled singles.
    let singles = rng.shuffle(singlePucks);
    const isBuried = (p) => (colorDepth[p.color] || 0) > 0;
    const takeBuried = [];
    const takeExposed = [];
    const defer = [];
    // Lead row 0 with up to BASE_SLOTS buried singles while keeping at least
    // two exposed colours in the playable row when they exist.
    let row0Free = 0;
    for (const cell of rows[0].cells) if (!cell) row0Free++;
    const buriedSingles = singles.filter(isBuried);
    const exposedSingles = singles.filter((p) => !isBuried(p));
    const wantExposed = Math.min(exposedSingles.length, Math.min(2, row0Free));
    const maxBuried = Math.min(BASE_SLOTS, Math.max(0, row0Free - wantExposed));
    for (const p of buriedSingles) {
      if (takeBuried.length < maxBuried) takeBuried.push(p);
    }
    for (const p of exposedSingles) {
      if (takeBuried.length + takeExposed.length < row0Free) takeExposed.push(p);
    }
    for (const p of buriedSingles) {
      if (takeBuried.length + takeExposed.length >= row0Free) break;
      if (takeBuried.indexOf(p) < 0) takeBuried.push(p);
    }
    const row0Queue = takeBuried.concat(takeExposed);
    const usedIds = new Set(row0Queue.map((p) => p.id));
    for (const p of singles) if (!usedIds.has(p.id)) defer.push(p);

    for (let c = 0; c < rows[0].cells.length; c++) {
      if (rows[0].cells[c]) continue;
      const p = row0Queue.shift() || defer.shift();
      if (!p) break;
      rows[0].cells[c] = p;
    }
    for (let r = 1; r < rows.length; r++) {
      for (let c = 0; c < rows[r].cells.length; c++) {
        if (rows[r].cells[c]) continue;
        const p = defer.shift();
        if (!p) break;
        rows[r].cells[c] = p;
      }
    }

    const columns = [[], [], [], []];
    for (const row of rows) {
      for (let c = 0; c < row.cells.length && c < TRAY_COLUMNS; c++) {
        const p = row.cells[c];
        if (!p) continue;
        p.column = c;
        columns[c].push(p);
      }
    }
    const ordered = [];
    for (let c = 0; c < TRAY_COLUMNS; c++) {
      for (const p of columns[c]) {
        ordered.push({ id: p.id, color: p.color, count: p.count, groupId: p.groupId == null ? null : p.groupId, column: c });
      }
    }
    return ordered;
  }

  function buildPucksAndGroups(level, counts, palette, colorDepth) {
    const rng = makeRng(hashNumber(level) ^ 0x9e3779b9);
    const pucks = [];
    let id = 1;
    for (const color of palette) {
      const n = counts[color] || 0;
      if (n <= 0) continue;
      const sizes = splitBatches(n, rng, level);
      for (const size of sizes) {
        pucks.push({ id: id++, color, count: size, groupId: null });
      }
    }
    const all = pucks.map((p) => Object.assign({}, p));
    const groups = [];
    if (level < 2 || all.length < 8) {
      const ordered = all.map((p) => ({
        id: p.id,
        color: p.color,
        count: p.count,
        groupId: p.groupId == null ? null : p.groupId,
        column: null,
      }));
      return { pucks: ordered, groups: [] };
    }

    // Links happen occasionally, not on every circle or every level. Keep
    // enough singles for the first row and for digging.
    const groupRoll = rng.next();
    const hasGroups = level === 2 || groupRoll < Math.min(0.86, 0.58 + (level - 2) * 0.008);
    if (hasGroups) {
      const frac = Math.min(0.26, 0.09 + (level - 2) * 0.005);
      const maxGrouped = Math.min(Math.floor(all.length * 0.26), Math.max(0, all.length - TRAY_COLUMNS));
      const targetGrouped = Math.min(maxGrouped, Math.max(2, Math.round(all.length * frac)));
      const tripleShare = level >= 3 ? Math.min(0.34, 0.14 + (level - 3) * 0.01) : 0;
      const requireMix = level >= 3;
      const pool = rng.shuffle(all);
      let grouped = 0;
      let gid = 1;

      while (pool.length >= 2 && grouped < targetGrouped && grouped + 2 <= maxGrouped) {
        let want = 2;
        if (tripleShare > 0 && pool.length >= 3 && grouped + 3 <= Math.min(maxGrouped, targetGrouped + 1) && rng.next() < tripleShare) {
          want = 3;
        }
        const members = [];
        const usedColors = new Set();
        const firstIdx = Math.floor(rng.next() * pool.length);
        const first = pool.splice(firstIdx, 1)[0];
        members.push(first);
        usedColors.add(first.color);

        while (members.length < want) {
          const usedDepths = new Set(members.map((m) => colorDepth[m.color] || 0));
          let bestIdx = -1;
          let bestScore = -Infinity;
          for (let i = 0; i < pool.length; i++) {
            const p = pool[i];
            if (usedColors.has(p.color)) continue;
            let score = rng.next();
            if (requireMix) {
              const d = colorDepth[p.color] || 0;
              if (!usedDepths.has(d)) score += 2;
              if (usedDepths.has(0) && d > 0) score += 1.5;
              if (!usedDepths.has(0) && d === 0) score += 1.5;
            }
            if (score > bestScore) {
              bestScore = score;
              bestIdx = i;
            }
          }
          if (bestIdx < 0) break;
          const next = pool.splice(bestIdx, 1)[0];
          members.push(next);
          usedColors.add(next.color);
        }

        if (members.length >= 2) {
          for (const m of members) m.groupId = gid;
          groups.push({
            id: gid,
            puckIds: members.map((m) => m.id),
            members,
          });
          grouped += members.length;
          gid++;
        } else {
          pool.push(...members);
          break;
        }
      }
    }

    const ordered = all.map((p) => ({
      id: p.id,
      color: p.color,
      count: p.count,
      groupId: p.groupId == null ? null : p.groupId,
      column: null,
    }));
    const groupsOrdered = groups.map((g) => ({ id: g.id, puckIds: g.puckIds.slice() }));
    groupsOrdered.sort((a, b) => a.id - b.id);
    return { pucks: ordered, groups: groupsOrdered };
  }

  // ---------------------------------------------------------------------------
  // Booster-free solvability planner (ideal tray access -> constructed layout)
  // ---------------------------------------------------------------------------

  // Exact drain of all pending work using batched ant resolution. Matches
  // stepSim(state, hugeDt) while avoiding ant path/event allocation.
  function fastDrain(state) {
    if (state.complete) return;
    if (state.ants.length) throw new Error('fastDrain expects a settled state');
    const w = state.w;
    const h = state.h;
    const n = w * h;
    const palette = state.palette;
    const dummyEvents = [];
    let pending = [];
    const dist = state._dist;
    const queue = state._queue;
    const cost = state._parent;
    for (let guardTick = 0; guardTick < 5000; guardTick++) {
      let boardChanged = false;
      for (let k = pending.length - 1; k >= 0; k--) {
        const target = pending[k].target;
        state.reserved[target] = 0;
        const v = state.grid[target];
        if (v !== 0) {
          const color = palette[v - 1];
          state.grid[target] = 0;
          state.remaining--;
          state.remainingByColor[color]--;
          state.boardVersion++;
          boardChanged = true;
          if (state.remaining <= 0 && !state.complete) state.complete = true;
        }
      }
      pending = [];
      resolveCompletedGroups(state, dummyEvents);
      if (state.complete) {
        wakeStalled(state);
        return;
      }
      let anyActive = false;
      for (let si = 0; si < state.slotCount; si++) {
        const s0 = state.slots[si];
        if (s0 && s0.count > 0) {
          anyActive = true;
          break;
        }
      }
      if (!anyActive) return;
      dist.fill(-1);
      let head = 0;
      let tail = 0;
      const w1 = w - 1;
      const h1 = h - 1;
      for (let x = 0; x < w; x++) {
        if (state.grid[x] === 0) {
          dist[x] = 0;
          queue[tail++] = x;
        }
        const b = h1 * w + x;
        if (state.grid[b] === 0 && dist[b] === -1) {
          dist[b] = 0;
          queue[tail++] = b;
        }
      }
      for (let y = 1; y < h1; y++) {
        const l = y * w;
        if (state.grid[l] === 0 && dist[l] === -1) {
          dist[l] = 0;
          queue[tail++] = l;
        }
        const r = l + w1;
        if (state.grid[r] === 0 && dist[r] === -1) {
          dist[r] = 0;
          queue[tail++] = r;
        }
      }
      while (head < tail) {
        const cur = queue[head++];
        const x = cur % w;
        const y = (cur / w) | 0;
        const d = dist[cur] + 1;
        if (x > 0) {
          const nb = cur - 1;
          if (state.grid[nb] === 0 && dist[nb] === -1) {
            dist[nb] = d;
            queue[tail++] = nb;
          }
        }
        if (x < w1) {
          const nb = cur + 1;
          if (state.grid[nb] === 0 && dist[nb] === -1) {
            dist[nb] = d;
            queue[tail++] = nb;
          }
        }
        if (y > 0) {
          const nb = cur - w;
          if (state.grid[nb] === 0 && dist[nb] === -1) {
            dist[nb] = d;
            queue[tail++] = nb;
          }
        }
        if (y < h1) {
          const nb = cur + w;
          if (state.grid[nb] === 0 && dist[nb] === -1) {
            dist[nb] = d;
            queue[tail++] = nb;
          }
        }
      }
      const accByIndex = new Array(palette.length);
      for (let p2 = 0; p2 < palette.length; p2++) accByIndex[p2] = [];
      for (let y = 0; y < h; y++) {
        const rowBase = y * w;
        for (let x = 0; x < w; x++) {
          const cell = rowBase + x;
          const v = state.grid[cell];
          if (v === 0) continue;
          let minD = Infinity;
          if (x > 0 && dist[cell - 1] >= 0 && dist[cell - 1] < minD) minD = dist[cell - 1];
          if (x < w1 && dist[cell + 1] >= 0 && dist[cell + 1] < minD) minD = dist[cell + 1];
          if (y > 0 && dist[cell - w] >= 0 && dist[cell - w] < minD) minD = dist[cell - w];
          if (y < h1 && dist[cell + w] >= 0 && dist[cell + w] < minD) minD = dist[cell + w];
          if (minD === Infinity) continue;
          cost[cell] = minD + 1;
          accByIndex[v - 1].push(cell);
        }
      }
      let spawnedAny = false;
      for (let si = 0; si < state.slotCount; si++) {
        const slot = state.slots[si];
        if (!slot) continue;
        if (slot.count <= 0) {
          if (slot.groupId == null) state.slots[si] = null;
          continue;
        }
        if (slot.wake) slot.wake = false;
        const pidx = palette.indexOf(slot.color);
        const cells = pidx >= 0 ? accByIndex[pidx] : [];
        let guardSpawn = 0;
        while (guardSpawn < 16 && slot.count > 0 && state.slots[si] === slot) {
          guardSpawn++;
          let bestCell = -1;
          let bestCost = Infinity;
          for (let j = 0; j < cells.length; j++) {
            const cell = cells[j];
            if (state.reserved[cell]) continue;
            const cst = cost[cell];
            if (cst < bestCost) {
              bestCost = cst;
              bestCell = cell;
            }
          }
          if (bestCell < 0) {
            if (!slot.stalled) slot.stalled = true;
            break;
          }
          state.reserved[bestCell] = 1;
          state.reservVersion++;
          slot.stalled = false;
          slot.count--;
          pending.push({ target: bestCell, batchId: slot.batchId });
          spawnedAny = true;
          if (slot.count <= 0) {
            if (slot.groupId == null) state.slots[si] = null;
            break;
          }
        }
      }
      if (boardChanged) wakeStalled(state);
      if (!pending.length && !spawnedAny) return;
    }
    throw new Error('fastDrain did not settle');
  }

  function makePlanScratch(n) {
    return {
      _reach: new Uint8Array(n),
      _acc: new Uint8Array(n),
      _queue: new Int32Array(n),
      _dist: new Int32Array(n),
      _parent: new Int32Array(n),
    };
  }

  function clonePlanState(st, scratch) {
    return {
      levelNumber: st.levelNumber,
      level: st.level,
      w: st.w,
      h: st.h,
      palette: st.palette,
      grid: new Uint8Array(st.grid),
      totalBlocks: st.totalBlocks,
      remaining: st.remaining,
      remainingByColor: Object.assign({}, st.remainingByColor),
      slotCount: st.slotCount,
      slots: st.slots.map((s) => (s ? Object.assign({}, s) : null)),
      tray: st.tray.map((p) => Object.assign({}, p)),
      ants: [],
      charges: st.charges,
      speed: st.speed,
      complete: st.complete,
      boardVersion: st.boardVersion,
      reservVersion: st.reservVersion,
      nextPuckId: st.nextPuckId,
      nextBatchId: st.nextBatchId,
      nextAntId: st.nextAntId,
      rngState: st.rngState,
      reserved: new Uint8Array(st.reserved),
      _reach: scratch._reach,
      _acc: scratch._acc,
      _queue: scratch._queue,
      _dist: scratch._dist,
      _parent: scratch._parent,
      access: null,
    };
  }

  function planMoveIdToTop(st, id) {
    const idx = st.tray.findIndex((q) => q.id === id);
    if (idx < 0) return false;
    const p = st.tray[idx];
    st.tray.splice(idx, 1);
    const ci = st.tray.findIndex((q) => q.column >= p.column);
    st.tray.splice(ci < 0 ? st.tray.length : ci, 0, p);
    return true;
  }

  function planOpenCounts(st) {
    const a = getAccess(st);
    const m = {};
    for (const key of st.palette) m[key] = (a.byColor[key] || []).length;
    return m;
  }

  function planAttempt(baseState, seed, mode, scratch) {
    const next = mulberry32(seed >>> 0);
    const st = clonePlanState(baseState, scratch);
    const plan = [];
    let steps = 0;
    while (!st.complete && steps < 400) {
      const free = st.slots.filter((s) => !s).length;
      if (free <= 0) return null;
      const open = planOpenCounts(st);
      const singles = [];
      const groups = [];
      for (const p of st.tray) {
        if (p.groupId != null) continue;
        const oc = open[p.color] || 0;
        if (oc <= 0) continue;
        const fit = Math.min(oc, p.count);
        const full = oc >= p.count;
        let score = (full ? 1000 : 200) + fit * 2;
        if (mode === 1) score += oc * 0.5;
        else if (mode === 2) score -= oc * 0.3;
        else if (mode === 3) score = full ? 2000 - p.count : oc * 3;
        else if (mode === 4) score = (full ? 1500 : 100) + oc;
        singles.push({ m: { type: 'single', id: p.id }, score });
      }
      for (const g of getGroups(st)) {
        if (g.pucks.length > free) continue;
        let any = false;
        let fit = 0;
        let allFit = true;
        for (const p of g.pucks) {
          const oc = open[p.color] || 0;
          if (oc > 0) any = true;
          fit += Math.min(oc, p.count);
          if (oc < p.count) allFit = false;
        }
        if (!any) continue;
        let score = 500 + fit + g.pucks.length * 10 + (allFit ? 300 : 0);
        if (mode === 1) score += g.pucks.length * 150;
        else if (mode === 2) score -= g.pucks.length * 40;
        else if (mode === 3) score += allFit ? 800 : 0;
        else if (mode === 4) score = 1000 + fit;
        groups.push({ m: { type: 'group', id: g.id }, score });
      }
      const pool = singles.concat(groups);
      if (!pool.length) return null;
      let maxScore = -Infinity;
      for (const o of pool) if (o.score > maxScore) maxScore = o.score;
      let best = null;
      let bestVal = -Infinity;
      for (const o of pool) {
        let v;
        if (mode === 5) v = next() * 1000;
        else if (mode === 6) v = o.score / (maxScore || 1) + next() * 1.2;
        else v = o.score + next() * (mode === 0 ? 100 : maxScore * 0.9);
        if (v > bestVal) {
          bestVal = v;
          best = o.m;
        }
      }
      if (best.type === 'single') {
        if (!planMoveIdToTop(st, best.id)) return null;
        const r = loadPuck(st, best.id, null);
        if (!r.ok) return null;
      } else {
        const g = getGroups(st).find((gr) => gr.id === best.id);
        if (!g) return null;
        const free2 = st.slots.filter((s) => !s).length;
        if (g.pucks.length > free2) return null;
        const ids = g.pucks.map((p) => p.id);
        for (const id of ids) if (!planMoveIdToTop(st, id)) return null;
        const r = loadPuck(st, ids[0], null);
        if (!r.ok) return null;
      }
      plan.push(best);
      if (!st.complete) fastDrain(st);
      steps++;
    }
    return st.complete ? plan : null;
  }

  function planGreedy(baseState, levelNumber, attempts, scratch, salt) {
    for (let a = 0; a < attempts; a++) {
      const seed = ((Math.imul(levelNumber, 2654435761) ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0);
      const plan = planAttempt(baseState, seed, a % 7, scratch);
      if (plan) return plan;
    }
    return null;
  }

  function applyGroupRepair(pucks, groups, kind) {
    const byId = new Map(pucks.map((p) => [p.id, p]));
    if (kind === 'triplesToPairs') {
      const out = [];
      for (const g of groups) {
        if (g.puckIds.length <= 2) {
          out.push({ id: g.id, puckIds: g.puckIds.slice() });
        } else {
          const keep = g.puckIds.slice(0, 2);
          for (const pid of g.puckIds.slice(2)) {
            const p = byId.get(pid);
            if (p) p.groupId = null;
          }
          out.push({ id: g.id, puckIds: keep });
        }
      }
      return out;
    }
    if (kind === 'dropTriples') {
      const out = [];
      for (const g of groups) {
        if (g.puckIds.length >= 3) {
          for (const pid of g.puckIds) {
            const p = byId.get(pid);
            if (p) p.groupId = null;
          }
        } else {
          out.push({ id: g.id, puckIds: g.puckIds.slice() });
        }
      }
      return out;
    }
    if (kind === 'nogroups') {
      for (const p of pucks) p.groupId = null;
      return [];
    }
    return groups;
  }

  function layoutFromPlan(pucks, groups, plan, startAccessColors) {
    const byId = new Map(pucks.map((p) => [p.id, p]));
    const groupById = new Map(groups.map((g) => [g.id, g]));
    const units = [];
    for (const mv of plan) {
      if (mv.type === 'single') {
        const p = byId.get(mv.id);
        if (!p) throw new Error('plan references missing puck ' + mv.id);
        units.push({ kind: 's', pucks: [p] });
      } else {
        const g = groupById.get(mv.id);
        if (!g) throw new Error('plan references missing group ' + mv.id);
        const members = g.puckIds.map((id) => byId.get(id));
        if (members.some((m) => !m)) throw new Error('group references missing puck');
        units.push({ kind: 'g', pucks: members });
      }
    }
    let availableExposed = 0;
    let availableBuried = 0;
    for (const p of pucks) {
      if (p.groupId != null) continue;
      if (startAccessColors.has(p.color)) availableExposed++;
      else availableBuried++;
    }
    const baseNeedExposed = Math.min(2, availableExposed);
    const baseNeedBuried = Math.min(2, availableBuried);
    const colLists = [[], [], [], []];
    const counts = [0, 0, 0, 0];
    let failed = new Set();
    let nodes = 0;
    let needExposed = baseNeedExposed;
    let needBuried = baseNeedBuried;
    function rec(i, exposed, buried) {
      if (i === units.length) return exposed >= needExposed && buried >= needBuried;
      if (++nodes > 12000) return false;
      const sorted = counts.slice().sort((a, b) => a - b).join(',');
      const key = i + '|' + sorted + '|' + exposed + '|' + buried;
      if (failed.has(key)) return false;
      const u = units[i];
      if (u.kind === 's') {
        const p = u.pucks[0];
        const isExposed = startAccessColors.has(p.color);
        const isBuried = !isExposed;
        const order = [0, 1, 2, 3];
        const scoreCol = (c) => {
          const cnt = counts[c];
          if (cnt === 0) {
            if (isBuried && buried < needBuried) return -1000;
            if (isExposed && exposed < needExposed) return -900;
            if (exposed < needExposed || buried < needBuried) return 500;
          }
          return cnt;
        };
        order.sort((a, b) => scoreCol(a) - scoreCol(b) || a - b);
        const tried = new Set();
        for (const c of order) {
          const cnt = counts[c];
          if (tried.has(cnt)) continue;
          tried.add(cnt);
          let nex = exposed;
          let nbur = buried;
          if (cnt === 0) {
            if (isExposed) nex = Math.min(needExposed, exposed + 1);
            else nbur = Math.min(needBuried, buried + 1);
          }
          counts[c]++;
          colLists[c].push(p);
          if (rec(i + 1, nex, nbur)) return true;
          colLists[c].pop();
          counts[c]--;
        }
        failed.add(key);
        return false;
      }
      const m = u.pucks.length;
      const byCount = new Map();
      for (let c = 0; c < 4; c++) {
        const v = counts[c];
        if (!byCount.has(v)) byCount.set(v, []);
        byCount.get(v).push(c);
      }
      const vals = Array.from(byCount.keys()).sort((a, b) => {
        const pa = a === 0 && (exposed < needExposed || buried < needBuried) ? 1 : 0;
        const pb = b === 0 && (exposed < needExposed || buried < needBuried) ? 1 : 0;
        return pa - pb || a - b;
      });
      for (const v of vals) {
        const cols = byCount.get(v);
        if (cols.length < m) continue;
        const chosen = cols.slice(0, m);
        for (let j = 0; j < m; j++) {
          const c = chosen[j];
          counts[c]++;
          colLists[c].push(u.pucks[j]);
        }
        if (rec(i + 1, exposed, buried)) return true;
        for (let j = m - 1; j >= 0; j--) {
          const c = chosen[j];
          colLists[c].pop();
          counts[c]--;
        }
      }
      failed.add(key);
      return false;
    }
    function resetSearch(nexp, nbur) {
      needExposed = nexp;
      needBuried = nbur;
      failed = new Set();
      nodes = 0;
      colLists[0].length = 0;
      colLists[1].length = 0;
      colLists[2].length = 0;
      colLists[3].length = 0;
      counts[0] = counts[1] = counts[2] = counts[3] = 0;
      return rec(0, 0, 0);
    }
    if (!resetSearch(baseNeedExposed, baseNeedBuried) &&
        !resetSearch(baseNeedExposed, 0) &&
        !resetSearch(0, 0)) {
      throw new Error('could not assign tray layout for plan');
    }
    const ordered = [];
    for (let c = 0; c < TRAY_COLUMNS; c++) {
      for (const p of colLists[c]) {
        ordered.push({
          id: p.id,
          color: p.color,
          count: p.count,
          groupId: p.groupId == null ? null : p.groupId,
          column: c,
        });
      }
    }
    const groupsOut = groups.map((g) => ({ id: g.id, puckIds: g.puckIds.slice() }));
    groupsOut.sort((a, b) => a.id - b.id);
    return { pucks: ordered, groups: groupsOut };
  }

  function ensureSolvableTray(levelNumber, w, h, grid, palette, counts, totalBlocks, puckData) {
    const pucks = puckData.pucks.map((p) => ({
      id: p.id,
      color: p.color,
      count: p.count,
      groupId: p.groupId == null ? null : p.groupId,
      column: null,
    }));
    let groups = puckData.groups.map((g) => ({ id: g.id, puckIds: g.puckIds.slice() }));
    const scratch = makePlanScratch(w * h);
    const start = computeStartAccess({ number: levelNumber, w, h, grid, palette });
    const stages = [
      { attempts: levelNumber === 1 ? 2 : 3, repair: null },
      { attempts: 4, repair: 'triplesToPairs' },
      { attempts: 4, repair: 'dropTriples' },
      { attempts: 8, repair: 'nogroups' },
    ];
    for (let si = 0; si < stages.length; si++) {
      const stage = stages[si];
      if (stage.repair) groups = applyGroupRepair(pucks, groups, stage.repair);
      const prov = {
        number: levelNumber,
        w,
        h,
        grid,
        palette,
        counts,
        totalBlocks,
        pucks,
        groups,
      };
      const baseState = createStateFromLevel(prov, { speed: 3, slotCount: BASE_SLOTS });
      for (let a = 0; a < stage.attempts; a++) {
        const seed = ((Math.imul(levelNumber, 2654435761) ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(si + 1, 0x85ebca6b)) >>> 0);
        const plan = planAttempt(baseState, seed, a % 7, scratch);
        if (!plan) continue;
        try {
          const laid = layoutFromPlan(pucks, groups, plan, start.accessColors);
          laid.plan = plan;
          return laid;
        } catch (err) {
          // This particular plan order cannot be aligned across the four
          // tray columns; try the next planning attempt.
        }
      }
    }
    throw new Error('level ' + levelNumber + ' could not be laid out with a booster-free plan');
  }

  // ---------------------------------------------------------------------------
  // Level generation
  // ---------------------------------------------------------------------------

  function generateLevel(levelNumber) {
    const level = Math.max(1, Math.floor(Number(levelNumber) || 1));
    const seed = hashNumber(level);
    const rng = makeRng(seed);

    const size = levelSize(level);
    const w = size;
    const h = size;
    const n = w * h;
    const c = (size - 1) / 2;
    const maxR = c - 2;

    const familyIdx = FAMILY_ORDER[(level - 1) % FAMILY_ORDER.length];
    const family = PALETTE_FAMILIES[familyIdx];
    const motif = MOTIF_ORDER[(level - 1) % MOTIF_ORDER.length];
    const fold = foldForMotif(motif, rng);

    // Palette subset
    const numColors = colorsForLevel(level);
    const palRng = makeRng(seed ^ 0x51ed270b);
    const chosen = palRng.shuffle(family).slice(0, Math.min(numColors, family.length));
    const palette = chosen.slice();

    // Silhouette + depth
    const mask = buildSilhouette(size, motif, fold, palRng);
    const depth = computeDepths(mask, w, h);
    let maxDepth = 0;
    for (let i = 0; i < n; i++) {
      if (mask[i] && depth[i] > maxDepth) maxDepth = depth[i];
    }
    let layerTarget = layersForLevel(level);
    if (layerTarget > maxDepth) layerTarget = Math.max(2, maxDepth);
    if (layerTarget < 2) layerTarget = 2;
    const thickness = Math.max(1, Math.floor(maxDepth / layerTarget));
    const layerOf = new Uint8Array(n);
    let actualLayers = 1;
    for (let i = 0; i < n; i++) {
      if (!mask[i]) continue;
      const l = Math.min(layerTarget - 1, Math.floor((depth[i] - 1) / thickness));
      layerOf[i] = l;
      if (l + 1 > actualLayers) actualLayers = l + 1;
    }
    const layerCount = actualLayers;
    // (If actual layers ended up smaller than target due to a very thin shape, palette still has enough colors.)

    // Assign palette colors to layers
    const L = layerCount;
    const effectiveColors = palette.length;
    // Ensure every layer has a unique primary color, and remaining colors are accents.
    const primaries = palette.slice(0, L);
    const accents = palette.slice(L);
    const layerAccents = [];
    for (let k = 0; k < L; k++) layerAccents.push([]);
    // Always keep the outer band to two colours (primary + one accent): the
    // player starts with two accessible colours and must clear both to break through.
    const outerAccentCount = 1;
    for (let j = 0; j < accents.length; j++) {
      let target;
      if (j < outerAccentCount) target = 0;
      else target = 1 + ((j - outerAccentCount) % Math.max(1, L - 1));
      if (target >= L) target = L - 1;
      layerAccents[target].push(accents[j]);
      // Buried echo: the same colour also appears two layers deeper. Its exposed
      // blocks clear normally, then its ants have to wait for the next breakthrough
      // — loading it early parks a slot mid-way.
      if (L >= 3) {
        const spill = Math.min(L - 1, target + 2);
        if (spill > target) layerAccents[spill].push(accents[j]);
      }
    }

    const layerPattern = [];
    for (let k = 0; k < L; k++) {
      if (layerAccents[k].length === 0) {
        layerPattern[k] = 'plain';
      } else if (k === 0) {
        const outerPatterns = ['sectors', 'swirl', 'petals'];
        layerPattern[k] = outerPatterns[Math.floor(palRng.next() * outerPatterns.length)];
      } else {
        const innerPatterns = thickness >= 2 ? PATTERNS : ['sectors', 'petals', 'swirl'];
        layerPattern[k] = innerPatterns[Math.floor(palRng.next() * innerPatterns.length)];
      }
    }

    const grid = new Uint8Array(n);
    const counts = {};
    for (const key of palette) counts[key] = 0;
    const colorDepth = {};
    const paletteIndex = {};
    palette.forEach((key, i) => {
      paletteIndex[key] = i;
    });

    const boundary = makeBoundary(motif, fold, makeRng(seed ^ 0x7a11)); // same shape family for angles not needed
    void boundary;

    for (let y = 0; y < h; y++) {
      const dy = y - c;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        const k = layerOf[i];
        const dx = x - c;
        const theta = Math.atan2(dy, dx);
        const accs = layerAccents[k];
        const m = accs.length + 1;
        const idx = patternIndex(layerPattern[k], x, y, depth[i], theta, fold, m);
        const key = idx === 0 ? primaries[k] : accs[idx - 1];
        grid[i] = paletteIndex[key] + 1;
        counts[key]++;
        if (colorDepth[key] === undefined || k < colorDepth[key]) colorDepth[key] = k;
      }
    }

    // Safeguard: make sure every palette color is actually present.
    for (let pi = 0; pi < palette.length; pi++) {
      const key = palette[pi];
      if (counts[key] > 0) continue;
      // Find the layer this accent was supposed to live on, and recolor half of its cells.
      let targetLayer = 0;
      for (let k = 0; k < L; k++) {
        if (layerAccents[k].indexOf(key) >= 0) {
          targetLayer = k;
          break;
        }
      }
      // find a pattern with >= 2 colors on that layer (or recolour alternating cells)
      let flip = false;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!mask[i] || layerOf[i] !== targetLayer) continue;
          flip = !flip;
          if (!flip) continue;
          const oldKey = palette[grid[i] - 1];
          if (oldKey === key) continue;
          if (counts[oldKey] <= 1) continue;
          grid[i] = pi + 1;
          counts[oldKey]--;
          counts[key]++;
          if (colorDepth[key] === undefined || targetLayer < colorDepth[key]) colorDepth[key] = targetLayer;
        }
      }
    }

    // Total blocks and layer count sanity
    let totalBlocks = 0;
    for (let i = 0; i < n; i++) if (grid[i]) totalBlocks++;

    const puckData = buildPucksAndGroups(level, counts, palette, colorDepth);
    const trayData = ensureSolvableTray(level, w, h, grid, palette, counts, totalBlocks, puckData);

    // Poetic deterministic name
    const nameRng = makeRng(seed ^ 0x1234abcd);
    const adjective = NAME_ADJECTIVES[Math.floor(nameRng.next() * NAME_ADJECTIVES.length)];
    const noun = NAME_NOUNS[Math.floor(nameRng.next() * NAME_NOUNS.length)];
    const name = adjective + ' ' + noun;

    const out = {
      number: level,
      w,
      h,
      grid,
      palette,
      layerCount,
      colors: effectiveColors,
      totalBlocks,
      counts,
      pucks: trayData.pucks,
      groups: trayData.groups,
      name,
      seed,
      motif,
      fold,
      family: familyIdx,
      colorDepths: colorDepth,
      maxDepth,
    };

    Object.defineProperty(out, 'boosterFreePlan', {
      value: trayData.plan,
      enumerable: false,
      configurable: true,
    });
    validateLevel(out);
    return out;
  }

  // ---------------------------------------------------------------------------
  // Level validation (cheap sanity assertions; also used by tests)
  // ---------------------------------------------------------------------------

  function computeStartAccess(level) {
    const w = level.w;
    const h = level.h;
    const grid = level.grid;
    const n = w * h;
    const reach = new Uint8Array(n);
    const queue = new Int32Array(n);
    let head = 0;
    let tail = 0;
    const push = (i) => {
      if (!reach[i] && grid[i] === 0) {
        reach[i] = 1;
        queue[tail++] = i;
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur / w) | 0;
      if (x > 0) push(cur - 1);
      if (x < w - 1) push(cur + 1);
      if (y > 0) push(cur - w);
      if (y < h - 1) push(cur + w);
    }
    const accessible = new Uint8Array(n);
    const accessColors = new Set();
    let accessibleCount = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (grid[i] === 0) continue;
        let ok = false;
        if (x > 0 && reach[i - 1]) ok = true;
        if (x < w - 1 && reach[i + 1]) ok = true;
        if (y > 0 && reach[i - w]) ok = true;
        if (y < h - 1 && reach[i + w]) ok = true;
        if (ok) {
          accessible[i] = 1;
          accessibleCount++;
          accessColors.add(level.palette[grid[i] - 1]);
        }
      }
    }
    return { reach, accessible, accessColors, accessibleCount };
  }

  function validateLevel(level) {
    const fail = (msg) => {
      throw new Error('Level ' + level.number + ' invalid: ' + msg);
    };
    if (!Number.isInteger(level.number) || level.number < 1) fail('bad number');
    if (level.w !== level.h) fail('grid not square');
    if (level.w % 2 !== 1) fail('dimension not odd');
    if (level.w < 21 || level.w > 49) fail('dimension out of range');
    const w = level.w;
    const h = level.h;
    const n = w * h;
    if (level.grid.length !== n) fail('grid length');
    if (!Array.isArray(level.palette) || !level.palette.length) fail('palette');
    const seenColors = new Set();
    for (const key of level.palette) {
      if (!COLORS[key]) fail('unknown color ' + key);
      if (seenColors.has(key)) fail('duplicate palette color ' + key);
      seenColors.add(key);
    }
    // >=2-cell empty border
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) {
          if (level.grid[y * w + x] !== 0) fail('border not empty at ' + x + ',' + y);
        }
      }
    }
    const gridCounts = {};
    for (const key of level.palette) gridCounts[key] = 0;
    for (let i = 0; i < n; i++) {
      const v = level.grid[i];
      if (v < 0 || v > level.palette.length) fail('grid palette index ' + v);
      if (v > 0) gridCounts[level.palette[v - 1]]++;
    }
    let total = 0;
    for (const key of level.palette) {
      if (gridCounts[key] <= 0) fail('palette color unused in grid: ' + key);
      total += gridCounts[key];
    }
    if (total !== level.totalBlocks) fail('totalBlocks mismatch');
    if (level.layerCount < 2) fail('needs >= 2 layers');
    if ('par' in level) fail('level should not carry a par time');

    // Pucks + four independent tray columns
    const puckById = new Map();
    const puckCounts = {};
    const trayColumns = [[], [], [], []];
    for (const key of level.palette) puckCounts[key] = 0;
    for (const p of level.pucks) {
      if (!Number.isInteger(p.id) || p.id <= 0) fail('puck id');
      if (puckById.has(p.id)) fail('duplicate puck id');
      puckById.set(p.id, p);
      if (!seenColors.has(p.color)) fail('puck color ' + p.color);
      if (!Number.isInteger(p.count) || p.count <= 0 || p.count > 28) fail('puck size ' + p.count);
      if (!Number.isInteger(p.column) || p.column < 0 || p.column >= TRAY_COLUMNS) fail('puck column ' + p.column);
      trayColumns[p.column].push(p);
      puckCounts[p.color] += p.count;
    }
    for (const key of level.palette) {
      if (puckCounts[key] !== gridCounts[key]) fail('puck sum for ' + key);
      if (puckCounts[key] <= 0) fail('no pucks for ' + key);
    }
    const rowOfPuck = new Map();
    for (let c = 0; c < TRAY_COLUMNS; c++) {
      for (let r = 0; r < trayColumns[c].length; r++) rowOfPuck.set(trayColumns[c][r].id, r);
    }

    // Groups: 2-3 members, distinct colours and distinct columns; generated
    // groups start on one planning row so they can always be aligned later.
    if (level.number < 2 && level.groups.length) fail('groups on level 1');
    const groupIds = new Set();
    const groupedPuck = new Map();
    for (const g of level.groups) {
      if (!Number.isInteger(g.id) || groupIds.has(g.id)) fail('group id');
      groupIds.add(g.id);
      if (g.puckIds.length < 2 || g.puckIds.length > 3) fail('group size ' + g.puckIds.length);
      if (g.puckIds.length > BASE_SLOTS) fail('group exceeds base slots');
      const cols = new Set();
      const puckCols = new Set();
      const rows = new Set();
      for (const pid of g.puckIds) {
        const p = puckById.get(pid);
        if (!p) fail('group puck missing');
        if (p.groupId !== g.id) fail('group label mismatch');
        if (cols.has(p.color)) fail('duplicate color in group');
        cols.add(p.color);
        if (puckCols.has(p.column)) fail('group shares a tray column');
        puckCols.add(p.column);
        rows.add(rowOfPuck.get(pid));
        if (groupedPuck.has(pid)) fail('puck in two groups');
        groupedPuck.set(pid, g.id);
      }
      if (rows.size !== 1) fail('group members not on one planning row');
    }
    for (const p of level.pucks) {
      if (p.groupId != null && !groupIds.has(p.groupId)) fail('dangling groupId on puck ' + p.id);
      if (p.groupId == null && groupedPuck.has(p.id)) fail('puck not labeled with group');
    }

    // Breakthrough property
    if (level.number >= 2) {
      const start = computeStartAccess(level);
      if (start.accessColors.size >= level.palette.length) {
        fail('at start all colors accessible (' + start.accessColors.size + '/' + level.palette.length + ')');
      }
      if (start.accessColors.size < 2) {
        fail('fewer than 2 accessible colors at start');
      }
      if (level.palette.length - start.accessColors.size < 3 && level.pucks.length >= 4) {
        fail('fewer than 3 sealed colors at start (' + (level.palette.length - start.accessColors.size) + ')');
      }
    }
    if (!level.name || typeof level.name !== 'string') fail('name');
    return true;
  }

  // ---------------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------------

  function entryCell(w, h, slotIndex) {
    const k = ((slotIndex % 6) + 6) % 6;
    const low = Math.floor((h - 1) * 0.68);
    const high = Math.floor((h - 1) * 0.32);
    switch (k) {
      case 0:
        return low * w;
      case 1:
        return high * w;
      case 2:
        return low * w + (w - 1);
      case 3:
        return high * w + (w - 1);
      case 4:
        return Math.floor(w / 2);
      default:
        return (h - 1) * w + Math.floor(w / 2);
    }
  }

  // Position of a border-ring cell along the ring (clockwise from the top-left
  // corner), or -1 for cells that are not on the outer ring.
  function borderRingPos(w, h, cell) {
    const x = cell % w;
    const y = (cell / w) | 0;
    if (x !== 0 && y !== 0 && x !== w - 1 && y !== h - 1) return -1;
    if (y === 0) return x;
    if (x === w - 1) return w - 1 + y;
    if (y === h - 1) return w - 1 + (h - 1) + (w - 1 - x);
    return (w - 1) * 2 + (h - 1) + (h - 1 - y);
  }

  // Shortest walk around the outer ring between two border cells, in cells.
  function borderArcCells(w, h, a, b) {
    const pa = borderRingPos(w, h, a);
    const pb = borderRingPos(w, h, b);
    if (pa < 0 || pb < 0) return 0;
    const perimeter = 2 * (w - 1) + 2 * (h - 1);
    const d = Math.abs(pa - pb);
    return Math.min(d, perimeter - d);
  }

  // How far an ant walks before it touches the board, expressed in board cells
  // of core progress: slot circle -> ant road -> along the road -> entry cell.
  function approachCells(w, h, slotEntry, entryCell) {
    const road = borderArcCells(w, h, slotEntry, entryCell);
    return (ANT_APPROACH_SLOT_CELLS + road + 1) * ANT_APPROACH_PACE;
  }

  function validTrayColumn(col) {
    return Number.isInteger(col) && col >= 0 && col < TRAY_COLUMNS;
  }

  function prepareTrayPucks(level) {
    const raw = level.pucks.map((p) => ({
      id: p.id,
      color: p.color,
      count: p.count,
      groupId: p.groupId == null ? null : p.groupId,
      column: validTrayColumn(p.column) ? p.column : null,
    }));
    if (raw.some((p) => p.column === null)) {
      const counts = new Array(TRAY_COLUMNS).fill(0);
      const groupCols = new Map();
      for (const p of raw) {
        if (p.column !== null) counts[p.column]++;
        if (p.groupId != null) {
          if (!groupCols.has(p.groupId)) groupCols.set(p.groupId, new Set());
          if (p.column !== null) groupCols.get(p.groupId).add(p.column);
        }
      }
      for (const p of raw) {
        if (p.column !== null || p.groupId == null) continue;
        const used = groupCols.get(p.groupId);
        let pick = 0;
        for (let c = 0; c < TRAY_COLUMNS; c++) {
          if (!used.has(c)) {
            pick = c;
            break;
          }
        }
        p.column = pick;
        used.add(pick);
        counts[pick]++;
      }
      for (const p of raw) {
        if (p.column !== null) continue;
        let pick = 0;
        for (let c = 1; c < TRAY_COLUMNS; c++) if (counts[c] < counts[pick]) pick = c;
        p.column = pick;
        counts[pick]++;
      }
    }
    const decorated = raw.map((p, i) => ({ p, i }));
    decorated.sort((a, b) => a.p.column - b.p.column || a.i - b.i);
    return decorated.map((d) => d.p);
  }

  function createStateFromLevel(level, opts) {
    opts = opts || {};
    const w = level.w;
    const h = level.h;
    const n = w * h;
    const slotCount = clamp(opts.slotCount || BASE_SLOTS, BASE_SLOTS, MAX_SLOTS);
    const trayPucks = prepareTrayPucks(level);
    let maxPuckId = 0;
    for (const p of trayPucks) if (p.id > maxPuckId) maxPuckId = p.id;
    const state = {
      levelNumber: level.number,
      level,
      w,
      h,
      palette: level.palette.slice(),
      grid: new Uint8Array(level.grid),
      totalBlocks: level.totalBlocks,
      remaining: level.totalBlocks,
      remainingByColor: Object.assign({}, level.counts),
      slotCount,
      slots: new Array(slotCount).fill(null),
      tray: trayPucks,
      ants: [],
      charges: BOOSTER_KINDS.reduce((acc, kind) => {
        acc[kind] = BOOSTER_START_CHARGES;
        return acc;
      }, {}),
      speed: clamp(opts.speed || 1, 1, 3),
      complete: false,
      boardVersion: 0,
      reservVersion: 0,
      nextPuckId: maxPuckId + 1,
      nextBatchId: 1,
      nextAntId: 1,
      rngState: hashNumber(level.number) ^ (opts.rngSalt || 0),
      reserved: new Uint8Array(n),
      _reach: new Uint8Array(n),
      _acc: new Uint8Array(n),
      _queue: new Int32Array(n),
      _dist: new Int32Array(n),
      _parent: new Int32Array(n),
      access: null,
    };
    return state;
  }

  function createState(levelNumber, opts) {
    const level = generateLevel(levelNumber);
    return createStateFromLevel(level, { slotCount: opts && opts.slotCount, speed: opts && opts.speed, rngSalt: opts && opts.rngSalt });
  }

  function cloneState(state) {
    const copy = {
      levelNumber: state.levelNumber,
      level: state.level,
      w: state.w,
      h: state.h,
      palette: state.palette.slice(),
      grid: new Uint8Array(state.grid),
      totalBlocks: state.totalBlocks,
      remaining: state.remaining,
      remainingByColor: Object.assign({}, state.remainingByColor),
      slotCount: state.slotCount,
      slots: state.slots.map((s) => (s ? Object.assign({}, s) : null)),
      tray: state.tray.map((p) => Object.assign({}, p)),
      ants: state.ants.map((a) => Object.assign({}, a, { path: a.path.slice() })),
      charges: Object.assign({}, state.charges),
      speed: state.speed,
      complete: state.complete,
      boardVersion: state.boardVersion,
      reservVersion: state.reservVersion,
      nextPuckId: state.nextPuckId,
      nextBatchId: state.nextBatchId,
      nextAntId: state.nextAntId,
      rngState: state.rngState,
      reserved: new Uint8Array(state.reserved),
      _reach: new Uint8Array(state.w * state.h),
      _acc: new Uint8Array(state.w * state.h),
      _queue: new Int32Array(state.w * state.h),
      _dist: new Int32Array(state.w * state.h),
      _parent: new Int32Array(state.w * state.h),
      access: null,
    };
    return copy;
  }

  // True when at least one accessible block of `color` is still unreserved.
  function colorHasOpenTarget(state, access, color) {
    const cells = access.byColor[color] || [];
    for (let i = 0; i < cells.length; i++) {
      if (!state.reserved[cells[i]]) return true;
    }
    return false;
  }

  // Player-legal forward moves only: loaded circles that can still send an ant
  // to an accessible block, or a legal sequence of tray loads (first-row
  // circles / dispatchable linked groups) that eventually loads a colour with
  // an accessible block. Circles cannot be taken back off the board, so digging
  // past a first-row blocker permanently consumes one slot; the search is
  // bounded by the number of free slots (at most MAX_SLOTS).
  function hasProgressMove(state) {
    if (state.complete) return false;
    if (state.ants.length > 0) return true; // walking ants will clear their targets
    const access = getAccess(state);
    const openByColor = {};
    for (const key of state.palette) openByColor[key] = colorHasOpenTarget(state, access, key);

    for (let i = 0; i < state.slotCount; i++) {
      const slot = state.slots[i];
      // Group members stay in their slot at count 0 until the whole group
      // resolves, so ignore spent slots when checking for legal progress.
      if (slot && slot.count > 0 && openByColor[slot.color]) return true;
    }
    let free = 0;
    for (let i = 0; i < state.slotCount; i++) if (!state.slots[i]) free++;
    if (free <= 0) return false;

    const columns = getTrayColumns(state);
    // Locate every linked group inside the tray, preserving member rows so a
    // group counts as dispatchable only when all members reach the first row.
    const groupRows = new Map();
    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      for (let r = 0; r < col.length; r++) {
        const p = col[r];
        if (p.groupId == null) continue;
        let members = groupRows.get(p.groupId);
        if (!members) {
          members = [];
          groupRows.set(p.groupId, members);
        }
        members.push({ column: c, row: r, color: p.color });
      }
    }
    const groups = [];
    const groupById = new Map();
    for (const [id, members] of groupRows) {
      if (members.length < 2) continue; // dangling single links behave as singles
      const group = { id, members };
      groups.push(group);
      groupById.set(id, group);
    }

    const consumed = new Array(TRAY_COLUMNS).fill(0);
    const visited = new Set();
    const search = (used) => {
      const key = consumed.join(',');
      if (visited.has(key)) return false;
      visited.add(key);
      const remainingFree = free - used;
      if (remainingFree <= 0) return false;

      for (let c = 0; c < columns.length; c++) {
        const col = columns[c];
        const idx = consumed[c];
        if (idx >= col.length) continue;
        const p = col[idx];
        if (p.groupId != null && groupById.has(p.groupId)) continue; // handled as a group below
        if (openByColor[p.color]) return true; // load this single: one slot is free
        if (remainingFree < 1 || idx + 1 >= col.length) continue;
        consumed[c]++;
        const ok = search(used + 1);
        consumed[c]--;
        if (ok) return true;
      }

      for (let gi = 0; gi < groups.length; gi++) {
        const g = groups[gi];
        const cost = g.members.length;
        if (remainingFree < cost) continue;
        let aligned = true;
        let anyOpen = false;
        let reveals = false;
        for (let m = 0; m < g.members.length; m++) {
          const member = g.members[m];
          if (consumed[member.column] !== member.row) {
            aligned = false;
            break;
          }
          if (openByColor[member.color]) anyOpen = true;
          if (member.row + 1 < columns[member.column].length) reveals = true;
        }
        if (!aligned) continue;
        if (anyOpen) return true; // dispatch this group: all its slots are free
        if (!reveals) continue;
        for (let m = 0; m < g.members.length; m++) consumed[g.members[m].column]++;
        const ok = search(used + cost);
        for (let m = 0; m < g.members.length; m++) consumed[g.members[m].column]--;
        if (ok) return true;
      }
      return false;
    };
    return search(0);
  }

  // Dead end: the board still has blocks but no player move can clear another
  // pixel. The run is lost unless a booster breaks the deadlock.
  function isStuck(state) {
    if (state.complete) return false;
    return !hasProgressMove(state);
  }

  function getAccess(state) {
    if (state.access && state.access.version === state.boardVersion) return state.access;
    const w = state.w;
    const h = state.h;
    const n = w * h;
    const grid = state.grid;
    const reach = state._reach;
    reach.fill(0);
    const queue = state._queue;
    let head = 0;
    let tail = 0;
    const push = (i) => {
      if (!reach[i] && grid[i] === 0) {
        reach[i] = 1;
        queue[tail++] = i;
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur / w) | 0;
      if (x > 0) push(cur - 1);
      if (x < w - 1) push(cur + 1);
      if (y > 0) push(cur - w);
      if (y < h - 1) push(cur + w);
    }
    const acc = state._acc;
    acc.fill(0);
    const list = [];
    const byColor = {};
    for (const key of state.palette) byColor[key] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (grid[i] === 0) continue;
        let ok = false;
        if (x > 0 && reach[i - 1]) ok = true;
        else if (x < w - 1 && reach[i + 1]) ok = true;
        else if (y > 0 && reach[i - w]) ok = true;
        else if (y < h - 1 && reach[i + w]) ok = true;
        if (ok) {
          acc[i] = 1;
          list.push(i);
          byColor[state.palette[grid[i] - 1]].push(i);
        }
      }
    }
    state.access = {
      version: state.boardVersion,
      reachable: reach,
      accessible: acc,
      list,
      byColor,
      count: list.length,
    };
    return state.access;
  }

  function getTrayColumns(state) {
    const columns = [];
    for (let c = 0; c < TRAY_COLUMNS; c++) columns.push([]);
    for (const p of state.tray) {
      const col = validTrayColumn(p.column) ? p.column : 0;
      columns[col].push(p);
    }
    return columns;
  }

  function getTopPuckOfColumn(state, column) {
    for (const p of state.tray) {
      if (p.column === column) return p;
    }
    return null;
  }

  function isFirstRowPuck(state, puck) {
    if (!puck) return false;
    const top = getTopPuckOfColumn(state, puck.column);
    return !!top && top.id === puck.id;
  }

  function isGroupPlayable(state, groupId) {
    if (groupId == null) return false;
    const members = [];
    for (const p of state.tray) if (p.groupId === groupId) members.push(p);
    if (members.length < 2) return false;
    for (const p of members) if (!isFirstRowPuck(state, p)) return false;
    return true;
  }

  function getGroups(state) {
    const map = new Map();
    for (const p of state.tray) {
      if (p.groupId == null) continue;
      if (!map.has(p.groupId)) map.set(p.groupId, []);
      map.get(p.groupId).push(p);
    }
    const out = [];
    for (const [id, pucks] of map) {
      if (pucks.length >= 2) {
        out.push({
          id,
          puckIds: pucks.map((p) => p.id),
          pucks: pucks.map((p) => Object.assign({}, p)),
          playable: pucks.every((p) => isFirstRowPuck(state, p)),
        });
      }
    }
    return out;
  }

  function getSlotGroups(state) {
    const map = new Map();
    for (let i = 0; i < state.slotCount; i++) {
      const s = state.slots[i];
      if (!s || s.groupId == null) continue;
      if (!map.has(s.groupId)) map.set(s.groupId, []);
      map.get(s.groupId).push({
        slotIndex: i,
        batchId: s.batchId,
        puckId: s.puckId,
        color: s.color,
        count: s.count,
        stalled: !!s.stalled,
      });
    }
    const out = [];
    for (const [id, slots] of map) {
      out.push({ id, slots });
    }
    return out;
  }

  function chooseShortestColumn(state) {
    const counts = new Array(TRAY_COLUMNS).fill(0);
    for (const p of state.tray) if (validTrayColumn(p.column)) counts[p.column]++;
    let pick = 0;
    for (let c = 1; c < TRAY_COLUMNS; c++) if (counts[c] < counts[pick]) pick = c;
    return pick;
  }

  function insertTrayPuckAtColumnBottom(state, puck) {
    if (!validTrayColumn(puck.column)) puck.column = chooseShortestColumn(state);
    let insertAt = state.tray.length;
    for (let i = 0; i < state.tray.length; i++) {
      const col = state.tray[i].column;
      if (col > puck.column) {
        insertAt = i;
        break;
      }
      if (col === puck.column) insertAt = i + 1;
    }
    state.tray.splice(insertAt, 0, puck);
    return puck;
  }

  function removeTrayPuckAt(state, index) {
    const p = state.tray[index];
    if (!p) return null;
    state.tray.splice(index, 1);
    if (p.groupId != null) cleanupGroup(state, p.groupId);
    return p;
  }

  function cleanupGroup(state, groupId) {
    const members = [];
    for (const p of state.tray) if (p.groupId === groupId) members.push(p);
    if (members.length <= 1) {
      for (const p of members) p.groupId = null;
    }
  }

  // Kept as a compatibility no-op: placement is defined by independent columns.
  function ensureGroupContiguity(state) {
    void state;
  }

  function wakeStalled(state) {
    for (let i = 0; i < state.slotCount; i++) {
      const s = state.slots[i];
      if (s && s.stalled) s.wake = true;
    }
  }

  function makeSlot(state, slotIndex, puck, groupId) {
    return {
      batchId: state.nextBatchId++,
      puckId: puck.id,
      color: puck.color,
      count: puck.count,
      groupId: groupId == null ? null : groupId,
      sourceColumn: validTrayColumn(puck.column) ? puck.column : 0,
      timer: 0,
      stalled: false,
      wake: false,
      entry: entryCell(state.w, state.h, slotIndex),
    };
  }

  function findTrayIndex(state, puckId) {
    for (let i = 0; i < state.tray.length; i++) if (state.tray[i].id === puckId) return i;
    return -1;
  }

  // Slide every occupied slot to the left, preserving relative order. Used
  // before dispatching a linked group so the new group always lands in
  // consecutive slots and the active row has no internal gaps. Slot entries
  // and walking-ant slot references follow their slot to its new index.
  function compactActiveSlots(state) {
    const occupied = [];
    for (let i = 0; i < state.slotCount; i++) {
      if (state.slots[i]) occupied.push(state.slots[i]);
    }
    const slotIndexByBatch = new Map();
    state.slots = new Array(state.slotCount).fill(null);
    for (let i = 0; i < occupied.length; i++) {
      const slot = occupied[i];
      state.slots[i] = slot;
      slot.entry = entryCell(state.w, state.h, i);
      slotIndexByBatch.set(slot.batchId, i);
    }
    for (const ant of state.ants) {
      if (slotIndexByBatch.has(ant.batchId)) ant.slotIndex = slotIndexByBatch.get(ant.batchId);
    }
  }

  // ---------------------------------------------------------------------------
  // Player actions: load / cancel
  // ---------------------------------------------------------------------------

  function loadPuck(state, puckId, targetSlotIndex) {
    if (state.complete) return { ok: false, reason: 'complete' };
    const idx = findTrayIndex(state, puckId);
    if (idx < 0) return { ok: false, reason: 'missing' };
    const puck = state.tray[idx];
    let target = null;
    if (targetSlotIndex !== null && targetSlotIndex !== undefined) {
      if (!Number.isInteger(targetSlotIndex) || targetSlotIndex < 0 || targetSlotIndex >= state.slotCount) {
        return { ok: false, reason: 'invalid-slot' };
      }
      target = targetSlotIndex;
    }
    const groupId = puck.groupId;
    const members = groupId != null ? state.tray.filter((p) => p.groupId === groupId) : [];

    if (members.length >= 2) {
      for (const m of members) {
        if (!isFirstRowPuck(state, m)) {
          return { ok: false, reason: 'group-row', groupId };
        }
      }
      if (target !== null && state.slots[target]) {
        return { ok: false, reason: 'occupied', slotIndex: target };
      }
      const free = [];
      for (let i = 0; i < state.slotCount; i++) if (!state.slots[i]) free.push(i);
      if (free.length < members.length) {
        return { ok: false, reason: 'slots', need: members.length, have: free.length, groupId };
      }
      const occupiedCount = state.slotCount - free.length;
      // Validate the drag target against the post-compaction layout before
      // mutating anything, so a rejected group load leaves state untouched.
      if (target !== null) {
        if (target < occupiedCount) {
          return { ok: false, reason: 'occupied', slotIndex: target };
        }
        if (target + members.length > state.slotCount) {
          return {
            ok: false,
            reason: 'slots',
            need: members.length,
            have: state.slotCount - target,
            groupId,
          };
        }
      }
      compactActiveSlots(state);
      const startSlot = target !== null ? target : occupiedCount;
      const memberIds = new Set(members.map((m) => m.id));
      const remaining = state.tray.filter((p) => !memberIds.has(p.id));
      state.tray.length = 0;
      for (const p of remaining) state.tray.push(p);
      const loaded = [];
      for (let k = 0; k < members.length; k++) {
        const m = members[k];
        const si = startSlot + k;
        const slot = makeSlot(state, si, m, groupId);
        state.slots[si] = slot;
        loaded.push({ puckId: m.id, color: m.color, count: m.count, slotIndex: si, batchId: slot.batchId });
      }
      return { ok: true, kind: 'group', groupId, loaded };
    }

    // Unlinked (or a degenerate single-member group)
    if (!isFirstRowPuck(state, puck)) return { ok: false, reason: 'not-top' };
    if (target !== null && state.slots[target]) {
      return { ok: false, reason: 'occupied', slotIndex: target };
    }
    let si = target;
    if (si === null) {
      for (let i = 0; i < state.slotCount; i++) {
        if (!state.slots[i]) {
          si = i;
          break;
        }
      }
    }
    if (si === null) return { ok: false, reason: 'full' };
    state.tray.splice(idx, 1);
    if (puck.groupId != null) cleanupGroup(state, puck.groupId);
    const slot = makeSlot(state, si, puck, null);
    state.slots[si] = slot;
    return {
      ok: true,
      kind: 'single',
      slotIndex: si,
      loaded: [{ puckId: puck.id, color: puck.color, count: puck.count, slotIndex: si, batchId: slot.batchId }],
    };
  }

  function returnPuckToTray(state, color, count, column) {
    if (!(count > 0) || (state.remainingByColor[color] || 0) <= 0) return null;
    const puck = {
      id: state.nextPuckId++,
      color,
      count,
      groupId: null,
      column: validTrayColumn(column) ? column : chooseShortestColumn(state),
    };
    insertTrayPuckAtColumnBottom(state, puck);
    return puck;
  }

  // Not a player move: loaded circles stay on the board. Kept for tooling and
  // tests that inspect the accounting invariants.
  function cancelSlot(state, slotIndex) {
    if (state.complete) return { ok: false, reason: 'complete' };
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= state.slotCount) {
      return { ok: false, reason: 'invalid-slot' };
    }
    const slot = state.slots[slotIndex];
    if (!slot) return { ok: false, reason: 'empty' };

    if (slot.groupId != null) {
      const indices = [];
      for (let i = 0; i < state.slotCount; i++) {
        const s = state.slots[i];
        if (s && s.groupId === slot.groupId) indices.push(i);
      }
      const batchIds = new Set();
      for (const i of indices) batchIds.add(state.slots[i].batchId);
      const cancelledByBatch = new Map();
      let cancelledAnts = 0;
      const keep = [];
      for (const ant of state.ants) {
        if (batchIds.has(ant.batchId)) {
          cancelledAnts++;
          cancelledByBatch.set(ant.batchId, (cancelledByBatch.get(ant.batchId) || 0) + 1);
          state.reserved[ant.target] = 0;
        } else {
          keep.push(ant);
        }
      }
      state.ants = keep;
      const returnedAll = [];
      let primary = null;
      let primaryCount = 0;
      for (const i of indices) {
        const s = state.slots[i];
        const count = s.count + (cancelledByBatch.get(s.batchId) || 0);
        state.slots[i] = null;
        if (i === slotIndex) primaryCount = count;
        const ret = returnPuckToTray(state, s.color, count, s.sourceColumn);
        if (ret) {
          const copy = Object.assign({}, ret);
          returnedAll.push(copy);
          if (i === slotIndex) primary = copy;
        }
      }
      if (!primary && returnedAll.length) primary = returnedAll[0];
      state.reservVersion++;
      wakeStalled(state);
      return {
        ok: true,
        groupCancel: true,
        groupId: slot.groupId,
        returned: primary ? Object.assign({}, primary) : null,
        returnedAll,
        cancelledAnts,
        color: slot.color,
        count: primaryCount,
      };
    }

    let count = slot.count;
    let cancelledAnts = 0;
    const keep = [];
    for (const ant of state.ants) {
      if (ant.batchId === slot.batchId) {
        cancelledAnts++;
        state.reserved[ant.target] = 0;
      } else {
        keep.push(ant);
      }
    }
    state.ants = keep;
    state.slots[slotIndex] = null;
    count += cancelledAnts;
    const created = returnPuckToTray(state, slot.color, count, slot.sourceColumn);
    const returned = created ? Object.assign({}, created) : null;
    state.reservVersion++;
    wakeStalled(state);
    return {
      ok: true,
      returned,
      returnedAll: returned ? [Object.assign({}, returned)] : [],
      cancelledAnts,
      color: slot.color,
      count,
    };
  }

  // ---------------------------------------------------------------------------
  // Block removal + boosters
  // ---------------------------------------------------------------------------

  function activeGroupSlotIndices(state, groupId) {
    const out = [];
    for (let i = 0; i < state.slotCount; i++) {
      const s = state.slots[i];
      if (s && s.groupId === groupId) out.push(i);
    }
    return out;
  }

  function tryResolveSlotGroup(state, groupId, events) {
    const indices = activeGroupSlotIndices(state, groupId);
    if (!indices.length) return false;
    for (const i of indices) {
      const s = state.slots[i];
      if (!s) continue;
      if (s.count > 0) return false;
      for (const ant of state.ants) if (ant.batchId === s.batchId) return false;
    }
    for (const i of indices) {
      const s = state.slots[i];
      state.slots[i] = null;
      events.push({ type: 'slot-freed', slotIndex: i, groupId, color: s.color });
    }
    events.push({ type: 'group-resolved', groupId });
    return true;
  }

  function resolveCompletedGroups(state, events) {
    const ids = new Set();
    for (let i = 0; i < state.slotCount; i++) {
      const s = state.slots[i];
      if (s && s.groupId != null) ids.add(s.groupId);
    }
    for (const gid of ids) tryResolveSlotGroup(state, gid, events);
  }

  function despawnAnt(state, index, reason, events) {
    const ant = state.ants[index];
    if (!ant) return;
    state.reserved[ant.target] = 0;
    state.ants.splice(index, 1);
    events.push({
      type: 'despawn',
      antId: ant.id,
      slotIndex: ant.slotIndex,
      batchId: ant.batchId,
      color: ant.color,
      target: ant.target,
      reason,
    });
  }

  function consumeOutstanding(state, color, removedCell, events) {
    // 1. An ant that was targeting this exact block.
    let ai = -1;
    for (let i = 0; i < state.ants.length; i++) {
      if (state.ants[i].target === removedCell && state.ants[i].color === color) {
        ai = i;
        break;
      }
    }
    if (ai >= 0) {
      despawnAnt(state, ai, 'squashed', events);
      resolveCompletedGroups(state, events);
      return true;
    }
    // 2. Any walking ant of the same color.
    ai = -1;
    for (let i = 0; i < state.ants.length; i++) {
      if (state.ants[i].color === color) {
        ai = i;
        break;
      }
    }
    if (ai >= 0) {
      despawnAnt(state, ai, 'consumed', events);
      resolveCompletedGroups(state, events);
      return true;
    }
    // 3. Unspawned count in an active slot.
    for (let i = 0; i < state.slotCount; i++) {
      const s = state.slots[i];
      if (s && s.color === color && s.count > 0) {
        s.count--;
        events.push({ type: 'slot-decrement', slotIndex: i, color, count: s.count });
        if (s.count <= 0) {
          if (s.groupId != null) {
            resolveCompletedGroups(state, events);
          } else {
            state.slots[i] = null;
            events.push({ type: 'slot-freed', slotIndex: i });
          }
        }
        return true;
      }
    }
    // 4. A tray puck.
    for (let i = 0; i < state.tray.length; i++) {
      const p = state.tray[i];
      if (p.color === color && p.count > 0) {
        p.count--;
        events.push({ type: 'tray-decrement', puckId: p.id, color, count: p.count });
        if (p.count <= 0) {
          const removed = removeTrayPuckAt(state, i);
          events.push({ type: 'tray-removed', puckId: removed ? removed.id : p.id, color });
        }
        return true;
      }
    }
    return false;
  }

  function removeBlockInternal(state, cell, by, events, antId) {
    const v = state.grid[cell];
    if (v === 0) return null;
    const color = state.palette[v - 1];
    state.grid[cell] = 0;
    state.remaining--;
    state.remainingByColor[color]--;
    state.boardVersion++;
    events.push({ type: 'remove', cell, color, paletteIndex: v, by, antId: antId || 0 });
    if (state.remaining <= 0 && !state.complete) {
      state.complete = true;
      events.push({ type: 'complete' });
    }
    return color;
  }

  function applyBoosterRemoval(state, cell, by, events) {
    const v = state.grid[cell];
    if (v === 0) return false;
    const color = state.palette[v - 1];
    consumeOutstanding(state, color, cell, events);
    removeBlockInternal(state, cell, by, events, 0);
    return true;
  }

  function boosterBonus(state) {
    const access = getAccess(state);
    const list = access.list.slice();
    if (!list.length) return { ok: false, reason: 'noop' };
    const n = Math.min(BONUS_REMOVE, list.length);
    for (let i = 0; i < n; i++) {
      const j = i + Math.floor(stateRand(state) * (list.length - i));
      const tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    const events = [];
    const removed = [];
    for (let i = 0; i < n; i++) {
      const cell = list[i];
      if (state.grid[cell] === 0) continue;
      const color = state.palette[state.grid[cell] - 1];
      applyBoosterRemoval(state, cell, 'bonus', events);
      removed.push({ cell, color });
    }
    resolveCompletedGroups(state, events);
    wakeStalled(state);
    return { ok: true, kind: 'bonus', removed, events };
  }

  function boosterBlast(state) {
    const access = getAccess(state);
    if (!access.list.length) return { ok: false, reason: 'noop' };
    const pools = {};
    for (const key of state.palette) pools[key] = [];
    for (const cell of access.list) pools[state.palette[state.grid[cell] - 1]].push(cell);
    let total = access.list.length;
    const events = [];
    const removed = [];
    for (let step = 0; step < BLAST_REMOVE && total > 0; step++) {
      let r = stateRand(state) * total;
      let chosenColor = null;
      for (const key of state.palette) {
        const len = pools[key].length;
        if (len === 0) continue;
        if (r < len) {
          chosenColor = key;
          break;
        }
        r -= len;
      }
      if (!chosenColor) break;
      const arr = pools[chosenColor];
      const j = Math.floor(stateRand(state) * arr.length);
      const cell = arr.splice(j, 1)[0];
      total--;
      if (state.grid[cell] === 0) continue;
      applyBoosterRemoval(state, cell, 'blast', events);
      removed.push({ cell, color: chosenColor });
      if (state.complete) break;
    }
    resolveCompletedGroups(state, events);
    wakeStalled(state);
    return { ok: true, kind: 'blast', removed, events };
  }

  function boosterExtraSlot(state) {
    if (state.slotCount >= MAX_SLOTS) return { ok: false, reason: 'max' };
    const slotIndex = state.slotCount;
    state.slots.push(null);
    state.slotCount = slotIndex + 1;
    return { ok: true, kind: 'slot', slotIndex, added: 1 };
  }

  function useBooster(state, kind) {
    if (BOOSTER_KINDS.indexOf(kind) < 0) return { ok: false, reason: 'unknown' };
    if (state.complete) return { ok: false, reason: 'complete' };
    if ((state.charges[kind] || 0) <= 0) return { ok: false, reason: 'empty' };
    let result;
    if (kind === 'bonus') result = boosterBonus(state);
    else if (kind === 'blast') result = boosterBlast(state);
    else if (kind === 'slot') result = boosterExtraSlot(state);
    else result = { ok: false, reason: 'unknown' };
    if (result && result.ok) state.charges[kind]--;
    return result;
  }

  // ---------------------------------------------------------------------------
  // Simulation step
  // ---------------------------------------------------------------------------

  function trySpawn(state, slotIndex, slot, events) {
    const access = getAccess(state);
    const color = slot.color;
    const cells = access.byColor[color] || [];
    const candidates = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!state.reserved[c]) candidates.push(c);
    }
    if (!candidates.length) return false;

    const w = state.w;
    const h = state.h;
    const n = w * h;
    const dist = state._dist;
    dist.fill(-1);
    const parent = state._parent;
    parent.fill(-1);
    const queue = state._queue;
    let head = 0;
    let tail = 0;

    // Every empty cell on the outer border ring is a valid way onto the board.
    // Seeding the flood fill with all of them lets each ant enter from the
    // border cell closest to the block it is after instead of a fixed gate.
    for (let i = 0; i < n; i++) {
      const x = i % w;
      const y = (i / w) | 0;
      if (x !== 0 && y !== 0 && x !== w - 1 && y !== h - 1) continue;
      if (state.grid[i] !== 0 || !access.reachable[i]) continue;
      dist[i] = 0;
      queue[tail++] = i;
    }
    if (tail === 0) return false;
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur / w) | 0;
      const d = dist[cur] + 1;
      if (x > 0) {
        const nb = cur - 1;
        if (state.grid[nb] === 0 && access.reachable[nb] && dist[nb] === -1) {
          dist[nb] = d;
          parent[nb] = cur;
          queue[tail++] = nb;
        }
      }
      if (x < w - 1) {
        const nb = cur + 1;
        if (state.grid[nb] === 0 && access.reachable[nb] && dist[nb] === -1) {
          dist[nb] = d;
          parent[nb] = cur;
          queue[tail++] = nb;
        }
      }
      if (y > 0) {
        const nb = cur - w;
        if (state.grid[nb] === 0 && access.reachable[nb] && dist[nb] === -1) {
          dist[nb] = d;
          parent[nb] = cur;
          queue[tail++] = nb;
        }
      }
      if (y < h - 1) {
        const nb = cur + w;
        if (state.grid[nb] === 0 && access.reachable[nb] && dist[nb] === -1) {
          dist[nb] = d;
          parent[nb] = cur;
          queue[tail++] = nb;
        }
      }
    }

    let bestCell = -1;
    let bestAdj = -1;
    let bestCost = Infinity;
    for (let k = 0; k < candidates.length; k++) {
      const cell = candidates[k];
      const cx = cell % w;
      const cy = (cell / w) | 0;
      let minD = Infinity;
      let adj = -1;
      if (cx > 0 && state.grid[cell - 1] === 0 && dist[cell - 1] >= 0 && dist[cell - 1] < minD) {
        minD = dist[cell - 1];
        adj = cell - 1;
      }
      if (cx < w - 1 && state.grid[cell + 1] === 0 && dist[cell + 1] >= 0 && dist[cell + 1] < minD) {
        minD = dist[cell + 1];
        adj = cell + 1;
      }
      if (cy > 0 && state.grid[cell - w] === 0 && dist[cell - w] >= 0 && dist[cell - w] < minD) {
        minD = dist[cell - w];
        adj = cell - w;
      }
      if (cy < h - 1 && state.grid[cell + w] === 0 && dist[cell + w] >= 0 && dist[cell + w] < minD) {
        minD = dist[cell + w];
        adj = cell + w;
      }
      if (adj < 0) continue;
      const cost = minD + 1;
      if (cost < bestCost) {
        bestCost = cost;
        bestCell = cell;
        bestAdj = adj;
      }
    }
    if (bestCell < 0) return false;

    const path = [];
    let cur = bestAdj;
    let guard = 0;
    while (cur !== -1 && guard < n + 5) {
      path.push(cur);
      const prev = parent[cur];
      if (prev === -1) break;
      cur = prev;
      guard++;
    }
    path.reverse();
    path.push(bestCell);

    state.reserved[bestCell] = 1;
    state.reservVersion++;
    const ant = {
      id: state.nextAntId++,
      batchId: slot.batchId,
      slotIndex,
      color,
      target: bestCell,
      path,
      leadIn: approachCells(w, h, slot.entry, path[0]),
      progress: 0,
    };
    state.ants.push(ant);
    events.push({
      type: 'spawn',
      antId: ant.id,
      slotIndex,
      batchId: slot.batchId,
      color,
      target: bestCell,
      path: path.slice(),
      leadIn: ant.leadIn,
      count: slot.count - 1,
    });
    return true;
  }

  function stepSim(state, dtRealMs) {
    const events = [];
    if (state.complete || !(dtRealMs > 0)) return events;
    const speed = state.speed || 1;

    // 1. Move walking ants and resolve arrivals.
    const advance = ANT_SPEED_CELLS * speed * (dtRealMs / 1000);
    let boardChanged = false;
    for (let i = state.ants.length - 1; i >= 0; i--) {
      const ant = state.ants[i];
      ant.progress += advance;
      const steps = ant.path.length - 1 + (ant.leadIn || 0);
      if (ant.progress >= steps) {
        const target = ant.target;
        state.reserved[target] = 0;
        state.ants.splice(i, 1);
        if (state.grid[target] !== 0) {
          const color = removeBlockInternal(state, target, 'ant', events, ant.id);
          events.push({
            type: 'arrive',
            antId: ant.id,
            slotIndex: ant.slotIndex,
            batchId: ant.batchId,
            color,
            cell: target,
            path: ant.path.slice(),
            leadIn: ant.leadIn || 0,
          });
          boardChanged = true;
        } else {
          events.push({
            type: 'despawn',
            antId: ant.id,
            slotIndex: ant.slotIndex,
            batchId: ant.batchId,
            color: ant.color,
            target,
            reason: 'gone',
          });
        }
      }
    }

    resolveCompletedGroups(state, events);
    if (state.complete) {
      wakeStalled(state);
      return events;
    }

    // 2. Spawn ticks.
    const interval = Math.max(SPAWN_MIN_MS, SPAWN_BASE_MS / speed);
    for (let i = 0; i < state.slotCount; i++) {
      const slot = state.slots[i];
      if (!slot) continue;
      if (slot.count <= 0) {
        if (slot.groupId == null) {
          state.slots[i] = null;
          events.push({ type: 'slot-freed', slotIndex: i });
        }
        continue;
      }
      if (slot.wake) {
        slot.wake = false;
        slot.timer = Math.max(slot.timer, interval);
      }
      // Spawn cadence is measured in real milliseconds: max(90, 200 / speed) ms.
      slot.timer += dtRealMs;
      let guard = 0;
      while (slot.timer >= interval && guard < 16 && slot.count > 0 && state.slots[i] === slot) {
        slot.timer -= interval;
        guard++;
        const spawned = trySpawn(state, i, slot, events);
        if (!spawned) {
          if (!slot.stalled) {
            slot.stalled = true;
            events.push({ type: 'stall', slotIndex: i, color: slot.color });
          }
          if (slot.timer > interval * 0.5) slot.timer = interval * 0.5;
          break;
        }
        slot.stalled = false;
        slot.count--;
        if (slot.count <= 0) {
          if (slot.groupId == null) {
            state.slots[i] = null;
            events.push({ type: 'slot-freed', slotIndex: i });
          }
          break;
        }
      }
      if (state.slots[i] === slot && slot.timer > interval) slot.timer = interval;
    }

    resolveCompletedGroups(state, events);
    if (boardChanged) wakeStalled(state);
    return events;
  }

  // ---------------------------------------------------------------------------
  // Invariant + snapshots
  // ---------------------------------------------------------------------------

  function computeInvariant(state) {
    const errors = [];
    const counts = {};
    const surface = {};
    for (const key of state.palette) {
      counts[key] = 0;
      surface[key] = 0;
    }
    let gridSum = 0;
    for (let i = 0; i < state.grid.length; i++) {
      const v = state.grid[i];
      if (v === 0) continue;
      gridSum++;
      const key = state.palette[v - 1];
      if (key === undefined) {
        errors.push('invalid grid palette index at ' + i);
        continue;
      }
      counts[key]++;
    }
    const ids = new Set();
    for (const p of state.tray) {
      if (!(p.count > 0)) errors.push('tray puck non-positive count ' + p.id);
      if (ids.has(p.id)) errors.push('duplicate puck id ' + p.id);
      ids.add(p.id);
      surface[p.color] = (surface[p.color] || 0) + p.count;
    }
    for (let i = 0; i < state.slots.length; i++) {
      const s = state.slots[i];
      if (!s) continue;
      if (!(s.count >= 0)) errors.push('slot puck negative count at ' + i);
      else if (s.count === 0 && s.groupId == null) errors.push('slot puck non-positive count at ' + i);
      surface[s.color] = (surface[s.color] || 0) + s.count;
    }
    const reservedCount = state.reserved.reduce((a, b) => a + (b ? 1 : 0), 0);
    if (reservedCount !== state.ants.length) errors.push('reserved mismatch ' + reservedCount + ' vs ants ' + state.ants.length);
    const antTargets = new Set();
    for (const a of state.ants) {
      surface[a.color] = (surface[a.color] || 0) + 1;
      if (!state.reserved[a.target]) errors.push('ant target not reserved ' + a.id);
      if (antTargets.has(a.target)) errors.push('duplicate ant target ' + a.target);
      antTargets.add(a.target);
    }
    for (const key of state.palette) {
      if (counts[key] !== surface[key]) {
        errors.push(key + ': blocks ' + counts[key] + ' != pucks+ants ' + surface[key]);
      }
    }
    if (gridSum !== state.remaining) errors.push('remaining mismatch ' + gridSum + ' vs ' + state.remaining);
    for (const key of state.palette) {
      if ((state.remainingByColor[key] || 0) !== counts[key]) {
        errors.push(key + ': remainingByColor mismatch');
      }
    }
    return { ok: errors.length === 0, errors, counts, surface };
  }

  function b64encodeBinary(bin) {
    if (typeof btoa === 'function') return btoa(bin);
    if (typeof Buffer !== 'undefined') return Buffer.from(bin, 'binary').toString('base64');
    throw new Error('No base64 encoder available');
  }

  function b64decodeBinary(str) {
    if (typeof atob === 'function') return atob(str);
    if (typeof Buffer !== 'undefined') return Buffer.from(str, 'base64').toString('binary');
    throw new Error('No base64 decoder available');
  }

  function encodeBoardBitset(state) {
    const n = state.w * state.h;
    const bytes = new Uint8Array(Math.ceil(n / 8));
    const original = state.level.grid;
    for (let i = 0; i < n; i++) {
      if (original[i] !== 0 && state.grid[i] === 0) bytes[i >> 3] |= 1 << (i & 7);
    }
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + chunk)));
    }
    return b64encodeBinary(bin);
  }

  function decodeBoardBitset(str, n) {
    const bin = b64decodeBinary(String(str));
    const bytes = new Uint8Array(Math.ceil(n / 8));
    for (let i = 0; i < bytes.length && i < bin.length; i++) bytes[i] = bin.charCodeAt(i) & 255;
    const bits = new Uint8Array(n);
    for (let i = 0; i < n; i++) bits[i] = (bytes[i >> 3] >> (i & 7)) & 1;
    return bits;
  }

  // Produce a JSON-serializable snapshot. Walking ants are folded back into their
  // slot puck (or, if that slot already freed, into an unlinked tray puck) so the
  // resumed state is at rest and needs no flight reconstruction.
  function encodeSnapshot(state) {
    const tray = state.tray.map((p) => ({
      id: p.id,
      color: p.color,
      count: p.count,
      groupId: p.groupId == null ? null : p.groupId,
      column: p.column,
    }));
    const slots = [];
    for (let i = 0; i < state.slotCount; i++) {
      const s = state.slots[i];
      if (s) {
        slots.push({
          index: i,
          batchId: s.batchId,
          puckId: s.puckId,
          color: s.color,
          count: s.count,
          groupId: s.groupId == null ? null : s.groupId,
          sourceColumn: s.sourceColumn == null ? 0 : s.sourceColumn,
        });
      }
    }
    const fallback = new Map();
    for (const ant of state.ants) {
      let found = null;
      for (const s of slots) {
        if (s.batchId === ant.batchId) {
          found = s;
          break;
        }
      }
      if (found) found.count++;
      else fallback.set(ant.color, (fallback.get(ant.color) || 0) + 1);
    }
    const columnCounts = new Array(TRAY_COLUMNS).fill(0);
    for (const p of tray) if (validTrayColumn(p.column)) columnCounts[p.column]++;
    let nextPuckId = Math.max(1, state.nextPuckId);
    for (const [color, count] of fallback) {
      if (count > 0) {
        let col = 0;
        for (let c = 1; c < TRAY_COLUMNS; c++) if (columnCounts[c] < columnCounts[col]) col = c;
        columnCounts[col]++;
        tray.push({ id: nextPuckId++, color, count, groupId: null, column: col });
      }
    }
    return {
      v: SAVE_VERSION,
      level: state.levelNumber,
      removed: encodeBoardBitset(state),
      slotCount: state.slotCount,
      tray,
      slots,
      extraSlots: Math.max(0, state.slotCount - slotsForLevel(state.levelNumber)),
      charges: BOOSTER_KINDS.reduce((acc, kind) => {
        acc[kind] = state.charges[kind];
        return acc;
      }, {}),
      speed: state.speed,
      nextPuckId: Math.max(nextPuckId, state.nextPuckId),
      nextBatchId: state.nextBatchId,
      nextAntId: state.nextAntId,
      rngState: state.rngState >>> 0,
    };
  }

  function decodeSnapshot(obj, opts) {
    try {
      if (!obj || typeof obj !== 'object') return null;
      if (obj.v !== SAVE_VERSION) return null;
      if (!Number.isInteger(obj.level) || obj.level < 1 || obj.level > 100000000) return null;
      const level = generateLevel(obj.level);
      const baseSlots = slotsForLevel(level.number);
      const extraSlots = Number.isInteger(obj.extraSlots)
        ? clamp(obj.extraSlots, 0, MAX_SLOTS - baseSlots)
        : 0;
      const maxAllowedSlots = Math.min(MAX_SLOTS, baseSlots + extraSlots);
      const slotCount = clamp(obj.slotCount || (opts && opts.slotCount) || baseSlots, baseSlots, maxAllowedSlots);
      const state = createStateFromLevel(level, {
        slotCount,
        speed: clamp(obj.speed || 1, 1, 3),
        rngSalt: 0,
      });
      const n = state.w * state.h;
      if (typeof obj.removed !== 'string') return null;
      if (obj.removed.length > Math.ceil(n / 8) * 2 + 8) return null;
      const removedBits = decodeBoardBitset(obj.removed, n);
      // Reset counts and rebuild grid from removed bits.
      state.grid.set(level.grid);
      state.remaining = level.totalBlocks;
      for (const key of state.palette) state.remainingByColor[key] = level.counts[key];
      for (let i = 0; i < n; i++) {
        if (!removedBits[i]) continue;
        const v = state.grid[i];
        if (v === 0) return null; // removed bit on a cell that was never a block
        const key = state.palette[v - 1];
        state.grid[i] = 0;
        state.remaining--;
        state.remainingByColor[key]--;
      }
      state.boardVersion = 1;

      // Tray
      if (!Array.isArray(obj.tray)) return null;
      if (obj.tray.length > 4096) return null;
      const seenIds = new Set();
      const tray = [];
      for (const raw of obj.tray) {
        if (!raw || typeof raw !== 'object') return null;
        if (!Number.isInteger(raw.id) || raw.id <= 0) return null;
        if (seenIds.has(raw.id)) return null;
        if (state.palette.indexOf(raw.color) < 0) return null;
        if (!Number.isInteger(raw.count) || raw.count <= 0 || raw.count > 100000) return null;
        let groupId = raw.groupId == null ? null : raw.groupId;
        if (groupId !== null && (!Number.isInteger(groupId) || groupId <= 0)) return null;
        let column = raw.column === undefined ? null : raw.column;
        if (column !== null && !validTrayColumn(column)) return null;
        seenIds.add(raw.id);
        tray.push({ id: raw.id, color: raw.color, count: raw.count, groupId, column });
      }
      // Sanitize groups: size 1 -> unlink; size > 3 -> invalid.
      const groupMap = new Map();
      for (const p of tray) {
        if (p.groupId == null) continue;
        if (!groupMap.has(p.groupId)) groupMap.set(p.groupId, []);
        groupMap.get(p.groupId).push(p);
      }
      for (const [gid, members] of groupMap) {
        if (members.length < 2) {
          for (const m of members) m.groupId = null;
        } else if (members.length > 3) {
          return null;
        }
      }
      const preparedTray = prepareTrayPucks({ pucks: tray });
      for (const [gid, members] of groupMap) {
        if (members.length < 2) continue;
        const colsSeen = new Set();
        for (const m of members) {
          const p = preparedTray.find((q) => q.id === m.id);
          if (!p) return null;
          if (colsSeen.has(p.column)) return null;
          colsSeen.add(p.column);
        }
      }
      state.tray.length = 0;
      for (const p of preparedTray) state.tray.push(p);

      // Slots (linked active groups keep their connection and can include
      // empty member circles until the whole group resolves).
      state.slots = new Array(slotCount).fill(null);
      const rawSlots = Array.isArray(obj.slots) ? obj.slots : [];
      const usedSlotIdx = new Set();
      const usedBatch = new Set();
      const activeGroups = new Map();
      let maxBatch = 0;
      for (const raw of rawSlots) {
        if (!raw || typeof raw !== 'object') return null;
        const si = raw.index;
        if (!Number.isInteger(si) || si < 0 || si >= slotCount || usedSlotIdx.has(si)) return null;
        if (state.palette.indexOf(raw.color) < 0) return null;
        if (!Number.isInteger(raw.count) || raw.count < 0 || raw.count > 100000) return null;
        let groupId = raw.groupId == null ? null : raw.groupId;
        if (groupId !== null && (!Number.isInteger(groupId) || groupId <= 0)) return null;
        if (raw.count === 0 && groupId === null) return null;
        let batchId = Number.isInteger(raw.batchId) && raw.batchId > 0 ? raw.batchId : maxBatch + 1;
        if (usedBatch.has(batchId)) batchId = maxBatch + 1;
        usedBatch.add(batchId);
        if (batchId > maxBatch) maxBatch = batchId;
        usedSlotIdx.add(si);
        const sourceColumn = validTrayColumn(raw.sourceColumn) ? raw.sourceColumn : 0;
        state.slots[si] = {
          batchId,
          puckId: Number.isInteger(raw.puckId) && raw.puckId > 0 ? raw.puckId : 0,
          color: raw.color,
          count: raw.count,
          groupId,
          sourceColumn,
          timer: 0,
          stalled: false,
          wake: false,
          entry: entryCell(state.w, state.h, si),
        };
        if (groupId != null) {
          if (!activeGroups.has(groupId)) activeGroups.set(groupId, []);
          activeGroups.get(groupId).push(si);
        }
      }
      for (const [gid, idxs] of activeGroups) {
        if (idxs.length < 2 || idxs.length > 3) return null;
      }

      // Charges
      const ch = obj.charges || {};
      for (const kind of BOOSTER_KINDS) {
        const v = ch[kind];
        state.charges[kind] = Number.isInteger(v) ? clamp(v, 0, BOOSTER_START_CHARGES) : BOOSTER_START_CHARGES;
      }
      state.speed = clamp(obj.speed || 1, 1, 3);
      let maxPuckId = 0;
      for (const p of state.tray) if (p.id > maxPuckId) maxPuckId = p.id;
      state.nextPuckId = Math.max(Number.isInteger(obj.nextPuckId) ? obj.nextPuckId : 1, maxPuckId + 1);
      state.nextBatchId = Math.max(Number.isInteger(obj.nextBatchId) ? obj.nextBatchId : 1, maxBatch + 1);
      state.nextAntId = Math.max(Number.isInteger(obj.nextAntId) ? obj.nextAntId : 1, 1);
      state.rngState = Number.isInteger(obj.rngState) ? obj.rngState >>> 0 : hashNumber(obj.level);
      state.complete = state.remaining <= 0;
      state.boardVersion = 2;

      const inv = computeInvariant(state);
      if (!inv.ok) return null;
      return state;
    } catch (err) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Exports
  // ---------------------------------------------------------------------------

  return {
    SAVE_VERSION,
    BASE_SLOTS,
    MAX_SLOTS,
    TRAY_COLUMNS,
    SLOT_UNLOCK_LEVELS,
    BOOSTER_KINDS,
    BOOSTER_START_CHARGES,
    BONUS_REMOVE,
    BLAST_REMOVE,
    ANT_SPEED_CELLS,
    SPAWN_BASE_MS,
    SPAWN_MIN_MS,
    COLORS,
    COLOR_KEYS,
    PALETTE_FAMILIES,
    MOTIFS,
    hashNumber,
    mulberry32,
    makeRng,
    levelSize,
    colorsForLevel,
    layersForLevel,
    slotsForLevel,
    slotUnlocked,
    unlockedSlots,
    generateLevel,
    validateLevel,
    computeStartAccess,
    entryCell,
    createState,
    createStateFromLevel,
    cloneState,
    getAccess,
    getTrayColumns,
    getTopPuckOfColumn,
    isFirstRowPuck,
    isGroupPlayable,
    getGroups,
    getSlotGroups,
    loadPuck,
    cancelSlot,
    fastDrain,
    hasProgressMove,
    isStuck,
    useBooster,
    stepSim,
    computeInvariant,
    encodeSnapshot,
    decodeSnapshot,
    encodeBoardBitset,
    decodeBoardBitset,
  };
});
