#!/usr/bin/env node
/*
 * Pixel Ants — zero-dependency test suite.
 * Run with: node tools/test.js
 * Exits non-zero on failure.
 */
'use strict';

const Core = require('../core.js');

// ---------------------------------------------------------------------------
// Tiny test harness
// ---------------------------------------------------------------------------

let passed = 0;
let failed = 0;
const failures = [];
let currentSection = '';

function section(name) {
  currentSection = name;
  console.log('\n== ' + name + ' ==');
}

function test(name, fn) {
  try {
    fn();
    passed++;
    process.stdout.write('.');
  } catch (err) {
    failed++;
    failures.push({ name: currentSection + ' / ' + name, error: err });
    process.stdout.write('F');
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

function eq(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

function deepEq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ', got ' + a);
}

function throws(fn, msg) {
  let threw = false;
  try {
    fn();
  } catch (err) {
    threw = true;
  }
  if (!threw) throw new Error(msg || 'expected function to throw');
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const LEVEL_CACHE = new Map();
function getLevel(n) {
  if (!LEVEL_CACHE.has(n)) LEVEL_CACHE.set(n, Core.generateLevel(n));
  return LEVEL_CACHE.get(n);
}

const ALL_TEST_LEVELS = [];
for (let i = 1; i <= 300; i++) ALL_TEST_LEVELS.push(i);
const STRESS_LEVELS = [1000, 2000, 5000];

function levelSignature(lv) {
  return JSON.stringify({
    n: lv.number,
    w: lv.w,
    h: lv.h,
    grid: Array.from(lv.grid),
    palette: lv.palette,
    layerCount: lv.layerCount,
    counts: lv.counts,
    pucks: lv.pucks,
    groups: lv.groups,
    name: lv.name,
    motif: lv.motif,
    fold: lv.fold,
    family: lv.family,
  });
}

function makeCustomState(w, h, cellFn, palette, opts) {
  opts = opts || {};
  const grid = new Uint8Array(w * h);
  const counts = {};
  for (const k of palette) counts[k] = 0;
  let total = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = cellFn(x, y);
      if (idx >= 0) {
        const key = palette[idx];
        grid[y * w + x] = idx + 1;
        counts[key]++;
        total++;
      }
    }
  }
  let pucks = opts.pucks;
  if (!pucks) {
    pucks = [];
    let id = 1;
    for (const key of palette) {
      if (counts[key] > 0) pucks.push({ id: id++, color: key, count: counts[key], groupId: null });
    }
  }
  const groups = opts.groups || [];
  const level = {
    number: opts.number || 1,
    w,
    h,
    grid,
    palette: palette.slice(),
    layerCount: 2,
    colors: palette.length,
    totalBlocks: total,
    counts,
    pucks,
    groups,
    name: 'Test Mosaic',
    seed: 1,
  };
  return Core.createStateFromLevel(level, { slotCount: opts.slotCount || Core.BASE_SLOTS, speed: opts.speed || 1 });
}

// Default 9x9 custom board: 2-cell empty border, the 5x5 interior provided by fn.
function make9(cellFn, palette, opts) {
  return makeCustomState(9, 9, (x, y) => {
    if (x < 2 || y < 2 || x > 6 || y > 6) return -1;
    return cellFn(x - 2, y - 2);
  }, palette, opts);
}

function stateComparable(state) {
  return JSON.stringify({
    grid: Array.from(state.grid),
    remaining: state.remaining,
    remainingByColor: state.remainingByColor,
    tray: state.tray,
    slots: state.slots.map((s) => (s ? { batchId: s.batchId, puckId: s.puckId, color: s.color, count: s.count, stalled: s.stalled, groupId: s.groupId, sourceColumn: s.sourceColumn, entry: s.entry } : null)),
    ants: state.ants.map((a) => ({ id: a.id, color: a.color, target: a.target, progress: a.progress, batchId: a.batchId, slotIndex: a.slotIndex })),
    charges: state.charges,
    speed: state.speed,
    nextPuckId: state.nextPuckId,
    nextBatchId: state.nextBatchId,
    nextAntId: state.nextAntId,
    boardVersion: state.boardVersion,
  });
}

function invariantOk(state, ctx) {
  const inv = Core.computeInvariant(state);
  if (!inv.ok) throw new Error((ctx ? ctx + ': ' : '') + 'invariant violated: ' + inv.errors.join('; '));
  return inv;
}

function assertStateValid(state, ctx) {
  invariantOk(state, ctx);
  assert(state.remaining >= 0, (ctx || '') + ' remaining negative');
  let blocks = 0;
  for (let i = 0; i < state.grid.length; i++) if (state.grid[i]) blocks++;
  eq(blocks, state.remaining, (ctx || '') + ' remaining matches grid');
  for (const p of state.tray) {
    assert(p.count > 0, (ctx || '') + ' tray puck count > 0');
    assert(Number.isInteger(p.column) && p.column >= 0 && p.column < Core.TRAY_COLUMNS, 'tray puck column valid');
  }
  for (let i = 1; i < state.tray.length; i++) {
    assert(state.tray[i - 1].column <= state.tray[i].column, 'tray stored column-major');
  }
  for (const s of state.slots) if (s) {
    assert(s.count >= 0, (ctx || '') + ' slot count non-negative');
    if (s.count === 0) assert(s.groupId != null, (ctx || '') + ' only linked slots may wait empty');
  }
  // Groups are always valid, span distinct columns.
  const groups = Core.getGroups(state);
  for (const g of groups) {
    assert(g.pucks.length >= 2 && g.pucks.length <= 3, 'group size 2-3');
    const cols = new Set(g.pucks.map((p) => p.color));
    eq(cols.size, g.pucks.length, 'group colors distinct');
    const trayCols = new Set(g.pucks.map((p) => p.column));
    eq(trayCols.size, g.pucks.length, 'group circles in distinct tray columns');
  }
  for (const g of Core.getSlotGroups(state)) {
    assert(g.slots.length >= 2 && g.slots.length <= 3, 'active group size 2-3');
    const idxs = g.slots.map((s) => s.slotIndex).sort((a, b) => a - b);
    for (let i = 1; i < idxs.length; i++) {
      eq(idxs[i], idxs[i - 1] + 1, (ctx || '') + ' active linked group occupies consecutive slots');
    }
  }
  // reserved matches ants
  let reserved = 0;
  for (let i = 0; i < state.reserved.length; i++) if (state.reserved[i]) reserved++;
  eq(reserved, state.ants.length, (ctx || '') + ' reservations match ants');
}

// Verify that each removal event in order removes a block that was accessible
// in the board state at that moment.
function verifyRemovalOrder(preState, events) {
  const clone = Core.cloneState(preState);
  let removedCount = 0;
  for (const ev of events) {
    if (ev.type !== 'remove') continue;
    const acc = Core.getAccess(clone);
    assert(clone.grid[ev.cell] !== 0, 'event removed an already empty cell ' + ev.cell);
    assert(acc.accessible[ev.cell] === 1, 'event removed inaccessible cell ' + ev.cell + ' via ' + ev.by);
    clone.grid[ev.cell] = 0;
    clone.boardVersion++;
    removedCount++;
  }
  return removedCount;
}

function loadablePuck(state) {
  const acc = Core.getAccess(state);
  return state.tray.find((p) => {
    if (p.groupId != null) return false;
    if (!Core.isFirstRowPuck(state, p)) return false;
    const cells = acc.byColor[p.color] || [];
    for (const c of cells) if (!state.reserved[c]) return true;
    return false;
  });
}

function topUnlinkedPuck(state) {
  return state.tray.find((p) => p.groupId == null && Core.isFirstRowPuck(state, p));
}

function occupyAllBut(state, freeCount) {
  let guard = 0;
  while (state.slots.filter(Boolean).length < state.slotCount - freeCount && guard++ < 100) {
    let si = -1;
    for (let i = 0; i < state.slotCount; i++) {
      if (!state.slots[i]) {
        si = i;
        break;
      }
    }
    if (si < 0) break;
    const p = topUnlinkedPuck(state);
    if (!p) break;
    assert(Core.loadPuck(state, p.id, si).ok, 'occupy load');
  }
}

function rotateTopToBottom(state, column) {
  const top = Core.getTrayColumns(state)[column][0];
  assert(top && top.groupId == null, 'rotatable top puck');
  const res = Core.loadPuck(state, top.id, null);
  assert(res.ok, 'rotate load');
  const cancel = Core.cancelSlot(state, res.slotIndex);
  assert(cancel.ok, 'rotate cancel');
}

function digForLoadable(state) {
  let cursor = 0;
  for (let guard = 0; guard < 300; guard++) {
    const p = loadablePuck(state);
    if (p) return p;
    const cols = Core.getTrayColumns(state);
    let rotated = false;
    for (let off = 0; off < Core.TRAY_COLUMNS; off++) {
      const c = (cursor + off) % Core.TRAY_COLUMNS;
      if (cols[c].length >= 2 && cols[c][0].groupId == null) {
        rotateTopToBottom(state, c);
        cursor = (c + 1) % Core.TRAY_COLUMNS;
        rotated = true;
        break;
      }
    }
    if (!rotated) return null;
  }
  return null;
}

function makeGroupTop(state, groupId) {
  for (let guard = 0; guard < 50; guard++) {
    if (Core.isGroupPlayable(state, groupId)) return true;
    const cols = Core.getTrayColumns(state);
    let acted = false;
    for (const p of state.tray) {
      if (p.groupId !== groupId) continue;
      const col = cols[p.column];
      if (col[0].id !== p.id && col[0].groupId == null && col.length >= 2) {
        rotateTopToBottom(state, p.column);
        acted = true;
        break;
      }
    }
    if (!acted) return false;
  }
  return false;
}

// Legal-move auto-solver (no boosters): only first-row pucks are playable,
// linked groups need all members in first row and enough free slots, and
// columns advance independently. It digs by loading and cancelling blockers.
function slotHasAccessible(state, access, slot) {
  const cells = access.byColor[slot.color] || [];
  for (const c of cells) if (!state.reserved[c]) return true;
  return false;
}

function solveLevel(state, opts) {
  opts = opts || {};
  const dt = opts.dt || 500;
  let guard = 0;
  let digCursor = 0;
  while (!state.complete && guard++ < 3000000) {
    if (opts.check !== false) invariantOk(state, 'solver pre');
    let acted = false;
    // Cancel stalled slots (for an active linked group, cancel the group).
    for (let i = 0; i < state.slotCount; i++) {
      const s = state.slots[i];
      if (!s || !s.stalled) continue;
      const batchIds = new Set();
      if (s.groupId != null) {
        for (const idx of state.slots) if (idx && idx.groupId === s.groupId) batchIds.add(idx.batchId);
      } else {
        batchIds.add(s.batchId);
      }
      let inFlight = false;
      for (const a of state.ants) {
        if (batchIds.has(a.batchId)) {
          inFlight = true;
          break;
        }
      }
      if (!inFlight) {
        const res = Core.cancelSlot(state, i);
        assert(res.ok, 'cancel stalled slot must always work');
        acted = true;
        break;
      }
    }
    if (state.complete) break;
    if (acted) continue;

    const access = Core.getAccess(state);
    let empty = 0;
    for (let i = 0; i < state.slotCount; i++) if (!state.slots[i]) empty++;
    if (empty > 0) {
      // 1. Play a first-row unlinked puck whose colour is accessible.
      let picked = null;
      for (const p of state.tray) {
        if (p.groupId != null) continue;
        if (!Core.isFirstRowPuck(state, p)) continue;
        const cells = access.byColor[p.color] || [];
        let unreserved = 0;
        for (const c of cells) if (!state.reserved[c]) unreserved++;
        if (unreserved > 0) {
          picked = p;
          break;
        }
      }
      if (picked) {
        const res = Core.loadPuck(state, picked.id, null);
        assert(res.ok, 'legal solver load must succeed');
        acted = true;
      }
      if (!picked) {
        // 2. Dispatch a fully-aligned linked group with an accessible member.
        const groups = Core.getGroups(state);
        for (const g of groups) {
          if (!g.playable) continue;
          if (empty < g.pucks.length) continue;
          let anyAccess = false;
          for (const p of g.pucks) {
            const cells = access.byColor[p.color] || [];
            for (const c of cells) {
              if (!state.reserved[c]) {
                anyAccess = true;
                break;
              }
            }
            if (anyAccess) break;
          }
          if (anyAccess) {
            const res = Core.loadPuck(state, g.pucks[0].id, null);
            assert(res.ok, 'legal group dispatch must succeed');
            acted = true;
            break;
          }
        }
      }
      let hasActive = state.ants.length > 0;
      for (let i = 0; i < state.slotCount; i++) {
        if (state.slots[i]) hasActive = true;
      }
      if (!picked && !acted && !hasActive) {
        // 3. Dig: rotate a top-row unlinked blocker to the bottom of its column
        // by loading and immediately cancelling it (no time passes). Only a
        // column with another circle below it actually reveals something new.
        const columns = Core.getTrayColumns(state);
        let blocker = null;
        for (let off = 0; off < Core.TRAY_COLUMNS; off++) {
          const c = (digCursor + off) % Core.TRAY_COLUMNS;
          const col = columns[c];
          if (col.length < 2) continue;
          const top = col[0];
          if (top.groupId == null) {
            blocker = top;
            digCursor = (c + 1) % Core.TRAY_COLUMNS;
            break;
          }
        }
        if (blocker) {
          const res = Core.loadPuck(state, blocker.id, null);
          assert(res.ok, 'dig load must succeed');
          const cancel = Core.cancelSlot(state, res.slotIndex);
          assert(cancel.ok, 'dig cancel must succeed');
          acted = true;
        }
      }
      if (!picked && !acted && !hasActive) {
        // 4. A fully-aligned group whose colours are buried: load it (it will
        // stall), then the cancel rule below turns it into unlinked blockers
        // that can be rotated out of the way.
        const groups = Core.getGroups(state);
        for (const g of groups) {
          if (!g.playable) continue;
          if (empty < g.pucks.length) continue;
          const res = Core.loadPuck(state, g.pucks[0].id, null);
          if (res.ok) {
            acted = true;
            break;
          }
        }
      }
    }
    if (acted) continue;
    Core.stepSim(state, dt);
    if (opts.check !== false) invariantOk(state, 'solver tick');
  }
  if (!state.complete) throw new Error('solver did not complete level ' + state.levelNumber + ' (remaining ' + state.remaining + ')');
  if (opts.check !== false) {
    assertStateValid(state, 'solver final L' + state.levelNumber);
    eq(state.remaining, 0, 'solver remaining');
  }
  return state;
}

// ===========================================================================
// 1. GENERATION
// ===========================================================================

section('Generation — determinism & structure (levels 1..300 + stress)');

test('deterministic across separate calls for every level', () => {
  for (const n of ALL_TEST_LEVELS.concat(STRESS_LEVELS)) {
    const a = Core.generateLevel(n);
    const b = Core.generateLevel(n);
    if (levelSignature(a) !== levelSignature(b)) throw new Error('level ' + n + ' not deterministic');
  }
});

test('odd dimensions, >=2-cell empty border, valid palette, every color used', () => {
  for (const n of ALL_TEST_LEVELS.concat(STRESS_LEVELS)) {
    const lv = getLevel(n);
    eq(lv.w % 2, 1, 'L' + n + ' odd width');
    eq(lv.h % 2, 1, 'L' + n + ' odd height');
    eq(lv.w, lv.h, 'L' + n + ' square');
    eq(lv.w, Core.levelSize(n), 'L' + n + ' size curve');
    const w = lv.w;
    const h = lv.h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) {
          eq(lv.grid[y * w + x], 0, 'L' + n + ' border empty at ' + x + ',' + y);
        }
      }
    }
    eq(new Set(lv.palette).size, lv.palette.length, 'L' + n + ' palette unique');
    for (const key of lv.palette) assert(Core.COLORS[key], 'L' + n + ' valid color key ' + key);
    const gridCounts = {};
    for (const key of lv.palette) gridCounts[key] = 0;
    for (let i = 0; i < lv.grid.length; i++) {
      const v = lv.grid[i];
      assert(v >= 0 && v <= lv.palette.length, 'L' + n + ' palette index in range');
      if (v > 0) gridCounts[lv.palette[v - 1]]++;
    }
    for (const key of lv.palette) assert(gridCounts[key] > 0, 'L' + n + ' color ' + key + ' present in grid');
    let total = 0;
    for (const key of lv.palette) total += gridCounts[key];
    eq(total, lv.totalBlocks, 'L' + n + ' totalBlocks');
    assert(lv.palette.length === Core.colorsForLevel(n), 'L' + n + ' color count curve');
    assert(lv.layerCount === Core.layersForLevel(n), 'L' + n + ' layer count curve');
    assert(lv.layerCount >= 2 && lv.layerCount <= 6, 'L' + n + ' layers 2..6');
  }
});

test('pucks sum exactly to block counts; batch sizes roughly 4..28', () => {
  for (const n of ALL_TEST_LEVELS.concat(STRESS_LEVELS)) {
    const lv = getLevel(n);
    const gridCounts = {};
    for (const key of lv.palette) gridCounts[key] = 0;
    for (const v of lv.grid) if (v) gridCounts[lv.palette[v - 1]]++;
    const puckCounts = {};
    for (const key of lv.palette) puckCounts[key] = 0;
    const seenIds = new Set();
    for (const p of lv.pucks) {
      assert(!seenIds.has(p.id), 'L' + n + ' unique puck id');
      seenIds.add(p.id);
      assert(lv.palette.indexOf(p.color) >= 0, 'L' + n + ' puck color valid');
      assert(Number.isInteger(p.count) && p.count >= 1 && p.count <= 28, 'L' + n + ' puck size ' + p.count);
      const minExpected = Math.min(4, gridCounts[p.color]);
      assert(p.count >= minExpected, 'L' + n + ' batch at least ' + minExpected + ' (got ' + p.count + ')');
      puckCounts[p.color] += p.count;
    }
    for (const key of lv.palette) {
      eq(puckCounts[key], gridCounts[key], 'L' + n + ' puck sum for ' + key);
      assert(puckCounts[key] > 0, 'L' + n + ' pucks exist for ' + key);
    }
  }
});

test('linked-group properties (sizes, columns, planning row, occasional)', () => {
  let levelsWithGroups = 0;
  let levelsWithoutGroups = 0;
  for (const n of ALL_TEST_LEVELS.concat(STRESS_LEVELS)) {
    const lv = getLevel(n);
    const puckById = new Map(lv.pucks.map((p) => [p.id, p]));
    for (const p of lv.pucks) {
      assert(Number.isInteger(p.column) && p.column >= 0 && p.column < Core.TRAY_COLUMNS, 'L' + n + ' puck column');
    }
    for (let i = 1; i < lv.pucks.length; i++) {
      assert(lv.pucks[i - 1].column <= lv.pucks[i].column, 'L' + n + ' puck list is column-major');
    }
    if (n === 1) eq(lv.groups.length, 0, 'L1 has no groups');
    if (n > 1) {
      if (lv.groups.length) levelsWithGroups++;
      else levelsWithoutGroups++;
    }
    const cols = [[], [], [], []];
    for (const p of lv.pucks) cols[p.column].push(p);
    const rowOf = new Map();
    for (let c = 0; c < 4; c++) for (let r = 0; r < cols[c].length; r++) rowOf.set(cols[c][r].id, r);
    const seen = new Set();
    for (const g of lv.groups) {
      assert(g.puckIds.length >= 2 && g.puckIds.length <= 3, 'L' + n + ' group size 2-3');
      assert(g.puckIds.length <= Core.BASE_SLOTS, 'L' + n + ' group <= base slots');
      const colors = new Set();
      const columns = new Set();
      const rows = new Set();
      for (const pid of g.puckIds) {
        const p = puckById.get(pid);
        assert(p, 'L' + n + ' group references existing puck');
        eq(p.groupId, g.id, 'L' + n + ' group label on puck');
        assert(!colors.has(p.color), 'L' + n + ' group colors distinct');
        colors.add(p.color);
        assert(!columns.has(p.column), 'L' + n + ' group columns distinct');
        columns.add(p.column);
        rows.add(rowOf.get(pid));
        assert(!seen.has(pid), 'L' + n + ' puck in one group only');
        seen.add(pid);
      }
      eq(rows.size, 1, 'L' + n + ' group starts on one planning row');
    }
  }
  assert(levelsWithGroups > 0, 'some levels have linked circles');
  assert(levelsWithoutGroups > 10, 'links are occasional, not on every level');
});

test('group presence is occasional and triples appear; depth mixing', () => {
  const bucketAvg = (from, to) => {
    let sum = 0;
    let count = 0;
    for (let n = from; n <= to; n++) {
      const lv = getLevel(n);
      const grouped = lv.pucks.filter((p) => p.groupId != null).length;
      sum += grouped / lv.pucks.length;
      count++;
    }
    return sum / count;
  };
  const early = bucketAvg(2, 20);
  const high = bucketAvg(21, 300);
  assert(early > 0.04 && early < 0.15, 'early group fraction ' + early);
  assert(high > 0.15 && high < 0.28, 'high group fraction ' + high);
  assert(early < high, 'group presence grows gently with level');
  for (let n = 1; n <= 300; n++) {
    const lv = getLevel(n);
    const grouped = lv.pucks.filter((p) => p.groupId != null).length;
    assert(grouped / lv.pucks.length <= 0.3, 'L' + n + ' grouped fraction <= 30%');
  }
  let triples = 0;
  let pairsHigh = 0;
  let mixed = 0;
  let totalGroups = 0;
  for (let n = 4; n <= 300; n++) {
    const lv = getLevel(n);
    const puckById = new Map(lv.pucks.map((p) => [p.id, p]));
    for (const g of lv.groups) {
      totalGroups++;
      if (g.puckIds.length === 3) triples++;
      else if (n >= 21) pairsHigh++;
      const depths = g.puckIds.map((pid) => lv.colorDepths[puckById.get(pid).color]);
      if (depths.includes(0) && depths.some((d) => d > 0)) mixed++;
    }
  }
  assert(triples > 0, 'triples appear, but rarely');
  assert(triples / totalGroups < 0.4, 'triples are not the norm');
  assert(pairsHigh > 0, 'pairs remain at high levels');
  assert(mixed / totalGroups > 0.9, 'groups mix outer/deep colors (' + mixed + '/' + totalGroups + ')');
});

test('breakthrough property: start accessible colors < total colors, nested layers', () => {
  for (const n of ALL_TEST_LEVELS.concat(STRESS_LEVELS)) {
    const lv = getLevel(n);
    const start = Core.computeStartAccess(lv);
    assert(start.accessibleCount > 0, 'L' + n + ' has accessible blocks');
    if (n >= 2) {
      assert(start.accessColors.size < lv.palette.length, 'L' + n + ' inner colors sealed');
    }
    assert(start.accessColors.size >= 2, 'L' + n + ' at least 2 accessible colors at start');
    assert(start.accessColors.size <= 3, 'L' + n + ' outer band colors compact');
    assert(start.accessColors.size < lv.palette.length || n === 1, 'L' + n + ' not all accessible');
    // Design gate: at least 3 colours are buried at the start of every level,
    // so blind slot filling can clog and require a cancel/read of the board.
    assert(lv.palette.length - start.accessColors.size >= 3, 'L' + n + ' at least 3 sealed colors');
  }
  let avgEarlyLayers = 0;
  let avgLateLayers = 0;
  for (let n = 1; n <= 10; n++) avgEarlyLayers += getLevel(n).layerCount;
  for (let n = 25; n <= 40; n++) avgLateLayers += getLevel(n).layerCount;
  avgEarlyLayers /= 10;
  avgLateLayers /= 16;
  assert(avgLateLayers > avgEarlyLayers + 1, 'deeper nesting at higher levels');
  assert(getLevel(1).layerCount === 3, 'level 1 has 3 layers');
  assert(getLevel(1).palette.length === 5, 'level 1 has 5 colors');
  assert(getLevel(25).layerCount >= 5 && getLevel(5000).layerCount >= 5, 'high levels have 5-6 layers');
});

test('block counts and size curve meet targets', () => {
  for (const n of [1, 2]) {
    const lv = getLevel(n);
    assert(lv.totalBlocks >= 100 && lv.totalBlocks <= 260, 'L' + n + ' blocks ' + lv.totalBlocks);
  }
  for (let n = 40; n <= 300; n++) {
    const lv = getLevel(n);
    assert(lv.totalBlocks >= 800 && lv.totalBlocks <= 1500, 'L' + n + ' cap blocks ' + lv.totalBlocks);
  }
  eq(getLevel(1).w, 21);
  eq(getLevel(37).w, 49);
  eq(getLevel(5000).w, 49);
});

test('consecutive levels vary motif and palette family', () => {
  for (let n = 1; n <= 60; n++) {
    const a = getLevel(n);
    const b = getLevel(n + 1);
    assert(a.motif !== b.motif, 'consecutive motif differs at ' + n);
    assert(a.family !== b.family, 'consecutive family differs at ' + n);
  }
});

test('validateLevel rejects corrupted levels', () => {
  const lv = Core.generateLevel(5);
  const copy = JSON.parse(JSON.stringify({ ...lv, grid: Array.from(lv.grid) }));
  copy.grid[0] = 1; // border block
  throws(() => Core.validateLevel(copy), 'border block rejected');
  const lv2 = Core.generateLevel(5);
  const copy2 = { ...lv2, grid: new Uint8Array(lv2.grid) };
  copy2.totalBlocks = lv2.totalBlocks + 1;
  throws(() => Core.validateLevel(copy2), 'totalBlocks mismatch rejected');
});

test('generation performance sanity (cap levels average a few ms)', () => {
  // Warm up
  Core.generateLevel(49);
  const t0 = Date.now();
  let max = 0;
  for (let n = 37; n <= 76; n++) {
    const s = process.hrtime.bigint();
    Core.generateLevel(n);
    const ms = Number(process.hrtime.bigint() - s) / 1e6;
    if (ms > max) max = ms;
  }
  const total = Date.now() - t0;
  const avg = total / 40;
  assert(avg < 40, 'average generation ' + avg.toFixed(1) + 'ms too slow');
  assert(max < 200, 'max generation ' + max.toFixed(1) + 'ms too slow');
});

// ===========================================================================
// 2. ACCESSIBILITY
// ===========================================================================

section('Accessibility — flood fill & breakthroughs');

test('boundary rules: flood fill only from empty border cells', () => {
  // 9x9 with a 5x5 ring of blocks and an empty enclosed centre.
  const st = make9((x, y) => {
    if (x === 0 || y === 0 || x === 4 || y === 4) return 0; // ring of red
    return -1;
  }, ['red']);
  const access = Core.getAccess(st);
  const w = st.w;
  // Centre (4,4) is empty but enclosed -> not reachable
  const center = 4 * w + 4;
  eq(st.grid[center], 0, 'centre empty');
  eq(access.reachable[center], 0, 'enclosed cavity not reachable');
  // Ring blocks are accessible from outside
  eq(access.accessible[2 * w + 2], 1, 'ring block accessible');
  // Empty corridor outside is reachable
  eq(access.reachable[0], 1, 'border empty reachable');
  // Every accessible cell is a block adjacent to reachable space
  for (const cell of access.list) {
    eq(st.grid[cell] !== 0, true, 'accessible is a block');
  }
});

test('enclosed inner block is sealed until a corridor opens', () => {
  // 9x9: red ring on 5x5 interior perimeter, blue single block in the centre.
  const st = make9((x, y) => {
    if (x === 0 || y === 0 || x === 4 || y === 4) return 0;
    if (x === 2 && y === 2) return 1;
    return -1;
  }, ['red', 'blue']);
  let access = Core.getAccess(st);
  const center = 4 * st.w + 4;
  eq(access.accessible[center], 0, 'inner blue block sealed');
  eq(access.byColor.blue.length, 0, 'blue has no accessible blocks');
  eq(access.byColor.red.length > 0, true, 'outer red accessible');
  // Break through one side of the ring: open (0,2) -> grid coord (2,4)
  const hole = 4 * st.w + 2;
  eq(st.grid[hole] !== 0, true, 'corridor cell is a block');
  st.grid[hole] = 0;
  st.boardVersion++;
  access = Core.getAccess(st);
  eq(access.reachable[center - 1] !== undefined, true, 'recomputed');
  eq(access.accessible[center], 1, 'blue now accessible through corridor');
  eq(access.byColor.blue.length, 1, 'blue accessible list');
});

test('removal opens neighbours as a breakthrough', () => {
  // 9x9: two concentric rings: outer red, inner blue, centre empty.
  const st = make9((x, y) => {
    if (x === 0 || y === 0 || x === 4 || y === 4) return 0;
    if (x === 1 || y === 1 || x === 3 || y === 3) return 1;
    return -1;
  }, ['red', 'blue']);
  let access = Core.getAccess(st);
  eq(access.byColor.blue.length, 0, 'blue sealed at start');
  eq(access.byColor.red.length, 16, 'all outer red accessible');
  // Remove an outer ring cell at (2,0) -> grid (4,2)
  const cell = 2 * st.w + 4;
  st.grid[cell] = 0;
  st.boardVersion++;
  access = Core.getAccess(st);
  // The blue cell at interior (2,1) -> grid (4,3) is now adjacent to reachable empty.
  const inner = 3 * st.w + 4;
  eq(access.accessible[inner], 1, 'inner blue exposed by breakthrough');
  eq(access.byColor.blue.length >= 1, true, 'blue accessible');
});

test('accessible list is row-major and cached per board version', () => {
  const st = Core.createState(7, {});
  const a1 = Core.getAccess(st);
  const a2 = Core.getAccess(st);
  eq(a1, a2, 'same cached access object');
  for (let i = 1; i < a1.list.length; i++) assert(a1.list[i] > a1.list[i - 1], 'row-major sorted');
  const total = Object.values(a1.byColor).reduce((s, arr) => s + arr.length, 0);
  eq(total, a1.list.length, 'byColor partitions accessible list');
});

// ===========================================================================
// 3. SOLVABILITY
// ===========================================================================

section('Solvability — legal-move auto-solver (no boosters)');

test('auto-solver completes levels 1..300 and stress levels with invariant after every tick', () => {
  const levels = ALL_TEST_LEVELS.concat(STRESS_LEVELS);
  for (const n of levels) {
    const st = Core.createState(n, { speed: 3 });
    eq(st.slotCount, Core.BASE_SLOTS, 'base slots used');
    eq(st.tray.length + st.slots.filter(Boolean).length > 0, true, 'level has pucks');
    try {
      solveLevel(st, { dt: 500, check: true });
    } catch (err) {
      throw new Error('level ' + n + ': ' + err.message);
    }
    assert(st.complete, 'level complete');
  }
});

test('randomized partial states are recoverable and completable (fuzz)', () => {
  function fuzz(level, seed, steps) {
    const rng = Core.makeRng(seed);
    const st = Core.createState(level, { speed: 1 });
    for (let i = 0; i < steps && !st.complete; i++) {
      const action = Math.floor(rng.next() * 8);
      if (action === 0) {
        if (st.tray.length) {
          const p = rng.pick(st.tray);
          const target = rng.next() < 0.3 ? rng.int(0, st.slotCount - 1) : null;
          const before = stateComparable(st);
          const res = Core.loadPuck(st, p.id, target);
          if (!res.ok) eq(stateComparable(st), before, 'rejected load must not change state');
        }
      } else if (action === 1) {
        if (rng.next() < 0.6) {
          const res = Core.cancelSlot(st, rng.int(0, st.slotCount - 1));
          assert(res.ok || res.reason === 'empty', 'cancel may only fail on empty slot');
        }
      } else if (action === 2 || action === 3) {
        const kind = Core.BOOSTER_KINDS[Math.floor(rng.next() * Core.BOOSTER_KINDS.length)];
        const pre = Core.cloneState(st);
        const preAcc = Core.getAccess(st).list.slice();
        const res = Core.useBooster(st, kind);
        if (res.ok) {
          verifyRemovalOrder(pre, res.events || []);
          if (kind !== 'quick') {
            for (const r of res.removed || []) assert(preAcc.includes(r.cell), kind + ' removed inaccessible block');
          }
        }
      } else if (action === 4) {
        if (st.tray.length) Core.loadPuck(st, rng.pick(st.tray).id, rng.next() < 0.5 ? rng.int(0, st.slotCount - 1) : null);
      } else {
        Core.stepSim(st, 20 + rng.next() * 600);
      }
      assertStateValid(st, 'fuzz L' + level + ' step ' + i);
    }
    if (!st.complete) {
      solveLevel(st, { dt: 500, check: true });
    }
    assertStateValid(st, 'fuzz final L' + level);
  }
  for (let l = 1; l <= 30; l++) {
    for (let s = 0; s < 2; s++) fuzz(l, 1000 * l + s, 40);
  }
  for (const l of [100, 300, 1000]) fuzz(l, 777 + l, 60);
});

// ===========================================================================
// 4. TRAY COLUMNS & LINKED GROUPS
// ===========================================================================

section('Tray columns — first row playable, independent pushes');

function makeAccessibleState(colorCounts, pucks, opts) {
  const palette = Object.keys(colorCounts);
  const cells = [];
  for (let iy = 0; iy < 5; iy++) {
    for (let ix = 0; ix < 5; ix++) {
      if (ix === 0 || ix === 4 || iy === 0 || iy === 4) cells.push([ix, iy]);
    }
  }
  const map = new Map();
  let k = 0;
  for (let ci = 0; ci < palette.length; ci++) {
    const key = palette[ci];
    for (let i = 0; i < colorCounts[key]; i++) {
      const [ix, iy] = cells[k++];
      map.set(ix + ',' + iy, ci);
    }
  }
  assert(k <= cells.length, 'test board has enough accessible cells');
  return make9((ix, iy) => {
    const v = map.get(ix + ',' + iy);
    return v == null ? -1 : v;
  }, palette, Object.assign({ pucks }, opts || {}));
}

test('only first row is playable; lower rows wait and advance per column', () => {
  const st = makeAccessibleState({ red: 4, blue: 4 }, [
    { id: 1, color: 'red', count: 2, groupId: null, column: 0 },
    { id: 2, color: 'red', count: 2, groupId: null, column: 0 },
    { id: 3, color: 'blue', count: 4, groupId: null, column: 1 },
  ]);
  const cols0 = Core.getTrayColumns(st);
  eq(cols0[0].length, 2, 'column 0 has two circles');
  eq(cols0[1].length, 1, 'column 1 has one circle');
  assert(Core.isFirstRowPuck(st, cols0[0][0]), 'top circle playable');
  assert(!Core.isFirstRowPuck(st, cols0[0][1]), 'second row is planning only');
  const before = stateComparable(st);
  const rejected = Core.loadPuck(st, 2, null);
  eq(rejected.ok, false, 'lower circle not loadable');
  eq(rejected.reason, 'not-top');
  eq(stateComparable(st), before, 'rejected lower load leaves state unchanged');
  const res = Core.loadPuck(st, 1, 2);
  eq(res.ok, true, 'top circle loads');
  eq(res.slotIndex, 2);
  const cols1 = Core.getTrayColumns(st);
  eq(cols1[0].length, 1, 'same column shifts up');
  eq(cols1[0][0].id, 2, 'next circle pushed into first row');
  eq(cols1[1].length, 1, 'other column unchanged');
  eq(cols1[1][0].id, 3, 'other column keeps its top circle');
  invariantOk(st);
});

test('linked group only playable when all members are in first row', () => {
  const st = makeAccessibleState({ red: 2, blue: 2, yellow: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: 1, column: 0 },
    { id: 2, color: 'yellow', count: 2, groupId: null, column: 1 },
    { id: 3, color: 'blue', count: 2, groupId: 1, column: 1 },
  ]);
  eq(Core.getGroups(st).length, 1);
  assert(!Core.getGroups(st)[0].playable, 'linked group not ready while member buried');
  const before = stateComparable(st);
  let res = Core.loadPuck(st, 1, null);
  eq(res.ok, false, 'top member alone rejected');
  eq(res.reason, 'group-row');
  eq(stateComparable(st), before, 'rejected group leaves state unchanged');
  // Rotate the yellow blocker in column 1 to the bottom of its column.
  rotateTopToBottom(st, 1);
  const cols = Core.getTrayColumns(st);
  eq(cols[1][0].id, 3, 'linked blue member rises to first row');
  assert(Core.isGroupPlayable(st, 1), 'group now playable');
  res = Core.loadPuck(st, 1, null);
  eq(res.ok, true, 'aligned group dispatches');
  eq(res.kind, 'group');
  eq(res.loaded.length, 2);
  eq(st.slots.filter(Boolean).length, 2, 'both circles occupy slots');
  for (const s of st.slots) {
    if (s) eq(s.groupId, 1, 'active circles stay linked');
  }
  invariantOk(st);
  assertStateValid(st, 'group dispatch');
});

test('active linked group resolves only when all circles are empty', () => {
  const st = makeAccessibleState({ red: 1, blue: 2 }, [
    { id: 1, color: 'red', count: 1, groupId: 1, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: 1, column: 1 },
  ]);
  const res = Core.loadPuck(st, 1, null);
  eq(res.ok, true);
  const redSlot = res.loaded.find((l) => l.color === 'red').slotIndex;
  const blueSlot = res.loaded.find((l) => l.color === 'blue').slotIndex;
  Core.stepSim(st, 210);
  eq(st.slots[redSlot] !== null, true, 'empty red circle still holds its slot');
  eq(st.slots[redSlot].count, 0, 'red circle is empty');
  eq(st.slots[redSlot].groupId, 1, 'connection persists');
  eq(st.slots[blueSlot] !== null, true, 'blue circle still working');
  eq(st.slots[blueSlot].groupId, 1, 'blue stays connected');
  invariantOk(st, 'partial group');
  let sawEmptyMember = true;
  let guard = 0;
  let prevGroupSlots = [redSlot, blueSlot].filter((i) => st.slots[i]).length;
  while (!st.complete && guard++ < 500) {
    Core.stepSim(st, 40);
    invariantOk(st, 'group step');
    const now = [redSlot, blueSlot].filter((i) => st.slots[i]).length;
    if (now !== prevGroupSlots) {
      if (now === 0) eq(prevGroupSlots, 2, 'both group slots free together');
      prevGroupSlots = now;
    }
  }
  assert(st.complete, 'board cleared');
  eq(st.slots[redSlot], null, 'red slot freed');
  eq(st.slots[blueSlot], null, 'blue slot freed');
  assert(sawEmptyMember, 'observed empty member waiting');
  assertStateValid(st, 'group resolved');
});

test('cancelling one active linked slot cancels the whole group unlinked', () => {
  const st = makeAccessibleState({ red: 2, blue: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: 1, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: 1, column: 1 },
  ]);
  const res = Core.loadPuck(st, 1, null);
  eq(res.ok, true);
  Core.stepSim(st, 210); // some ants spawn and start walking
  const slotIndex = res.loaded[0].slotIndex;
  const cancel = Core.cancelSlot(st, slotIndex);
  eq(cancel.ok, true);
  eq(cancel.groupCancel, true);
  eq(cancel.returnedAll.length, 2, 'both group members returned');
  for (const ret of cancel.returnedAll) eq(ret.groupId, null, 'returned unlinked');
  eq(st.slots.filter(Boolean).length, 0, 'all group slots freed');
  eq(st.tray.length, 2, 'two unlinked pucks in tray');
  for (const p of st.tray) eq(p.groupId, null, 'tray group dissolved on cancel');
  eq(Core.getGroups(st).length, 0);
  assertStateValid(st, 'group cancel');
  solveLevel(st, { dt: 500, check: true });
});

test('group dispatch rejected when too few free slots (state unchanged)', () => {
  const st = makeAccessibleState({ red: 2, blue: 2, yellow: 2, green: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: 1, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: 1, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: null, column: 2 },
    { id: 4, color: 'green', count: 2, groupId: null, column: 3 },
  ]);
  occupyAllBut(st, 1);
  eq(st.slots.filter(Boolean).length, st.slotCount - 1, 'all but one slot occupied');
  const before = stateComparable(st);
  const res = Core.loadPuck(st, 1, null);
  eq(res.ok, false, 'dispatch rejected');
  eq(res.reason, 'slots', 'reason slots');
  eq(res.need, 2, 'needs two slots');
  eq(res.have, 1, 'one free slot');
  eq(stateComparable(st), before, 'state unchanged by rejected dispatch');
  invariantOk(st);
});

test('triple group rejected with 2 free slots, accepted with 3', () => {
  const st = makeAccessibleState({ red: 2, blue: 2, yellow: 2, green: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: 1, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: 1, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: 1, column: 2 },
    { id: 4, color: 'green', count: 2, groupId: null, column: 3 },
  ]);
  occupyAllBut(st, 2);
  const before = stateComparable(st);
  let res = Core.loadPuck(st, 1, null);
  eq(res.ok, false, 'triple rejected with 2 slots');
  eq(res.reason, 'slots');
  eq(res.need, 3);
  eq(res.have, 2);
  eq(stateComparable(st), before, 'state unchanged');
  let freed = false;
  for (let i = 0; i < st.slotCount; i++) {
    if (st.slots[i]) {
      assert(Core.cancelSlot(st, i).ok);
      freed = true;
      break;
    }
  }
  assert(freed, 'cancelled a slot');
  res = Core.loadPuck(st, 1, null);
  eq(res.ok, true, 'triple accepted with 3 slots');
  eq(res.kind, 'group');
  eq(res.loaded.length, 3, 'three pucks loaded');
  invariantOk(st);
});

test('linked group dispatch compacts occupied slots first (x1 o x1 o -> x1 x1 x2 x2)', () => {
  const st = makeAccessibleState({ red: 2, blue: 2, yellow: 2, green: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: null, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: null, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: 1, column: 2 },
    { id: 4, color: 'green', count: 2, groupId: 1, column: 3 },
  ], { slotCount: 4 });
  eq(Core.loadPuck(st, 1, 0).ok, true, 'load x1 into slot 0');
  eq(Core.loadPuck(st, 2, 2).ok, true, 'load x1 into slot 2');
  const redSlot = st.slots[0];
  const blueSlot = st.slots[2];
  eq(st.slots[0].color, 'red');
  eq(st.slots[1], null, 'slot 1 free before compaction');
  eq(st.slots[2].color, 'blue');
  eq(st.slots[3], null, 'slot 3 free before compaction');
  const res = Core.loadPuck(st, 3, null);
  eq(res.ok, true, 'group dispatches');
  eq(res.kind, 'group');
  eq(st.slots[0], redSlot, 'slot 0 keeps its existing batch');
  eq(st.slots[1], blueSlot, 'slot 2 batch compacts to slot 1');
  eq(st.slots[0].color, 'red');
  eq(st.slots[1].color, 'blue');
  eq(st.slots[2].color, 'yellow');
  eq(st.slots[3].color, 'green');
  eq(st.slots[2].groupId, 1);
  eq(st.slots[3].groupId, 1);
  eq(res.loaded[0].slotIndex, 2, 'group starts right after compacted occupied slots');
  eq(res.loaded[1].slotIndex, 3, 'group sits in consecutive slots');
  for (let i = 0; i < st.slotCount; i++) {
    eq(st.slots[i].entry, Core.entryCell(st.w, st.h, i), 'entry updated for slot ' + i);
  }
  invariantOk(st);
  assertStateValid(st, 'compacted group dispatch');
});

test('slot compaction preserves order, entries, source columns and walking ant slot refs', () => {
  const st = makeAccessibleState({ red: 4, blue: 4, yellow: 2, green: 2 }, [
    { id: 1, color: 'red', count: 4, groupId: null, column: 0 },
    { id: 2, color: 'blue', count: 4, groupId: null, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: 1, column: 2 },
    { id: 4, color: 'green', count: 2, groupId: 1, column: 3 },
  ], { slotCount: 4 });
  eq(Core.loadPuck(st, 1, 0).ok, true);
  eq(Core.loadPuck(st, 2, 2).ok, true);
  const redSlot = st.slots[0];
  const blueSlot = st.slots[2];
  const redBatch = redSlot.batchId;
  const blueBatch = blueSlot.batchId;
  const redEntry0 = redSlot.entry;
  const blueSource = blueSlot.sourceColumn;
  Core.stepSim(st, 210);
  const blueCount = blueSlot.count;
  const redAnt = st.ants.find((a) => a.batchId === redBatch);
  const blueAnt = st.ants.find((a) => a.batchId === blueBatch);
  assert(redAnt && blueAnt, 'ants walking from both occupied slots');
  eq(redAnt.slotIndex, 0, 'red ant starts on slot 0');
  eq(blueAnt.slotIndex, 2, 'blue ant starts on slot 2');
  const beforeBlueEntry = blueSlot.entry;
  assert(beforeBlueEntry !== Core.entryCell(st.w, st.h, 1), 'old slot 2 entry differs from slot 1 entry');
  const res = Core.loadPuck(st, 3, null);
  eq(res.ok, true, 'group dispatches and compacts');
  eq(st.slots[0], redSlot, 'first occupied slot stays in place');
  eq(st.slots[1], blueSlot, 'second occupied slot moves left preserving order');
  eq(redSlot.entry, redEntry0, 'slot 0 entry unchanged');
  eq(redSlot.batchId, redBatch, 'red batchId intact');
  eq(blueSlot.batchId, blueBatch, 'blue batchId intact');
  eq(blueSlot.sourceColumn, blueSource, 'source column intact');
  eq(blueSlot.count, blueCount, 'count intact');
  eq(blueSlot.entry, Core.entryCell(st.w, st.h, 1), 'moved slot entry follows new index');
  eq(redAnt.slotIndex, 0, 'red walking ant still points at slot 0');
  eq(blueAnt.slotIndex, 1, 'blue walking ant follows batch to slot 1');
  eq(st.slots[2].entry, Core.entryCell(st.w, st.h, 2), 'group slot 2 entry');
  eq(st.slots[3].entry, Core.entryCell(st.w, st.h, 3), 'group slot 3 entry');
  invariantOk(st);
  assertStateValid(st, 'compaction with walking ants');
});

test('compaction moves active linked-group slots including an empty waiting circle', () => {
  const st = makeAccessibleState({ red: 1, blue: 4, yellow: 2, green: 2 }, [
    { id: 1, color: 'red', count: 1, groupId: 1, column: 0 },
    { id: 2, color: 'blue', count: 4, groupId: 1, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: 2, column: 2 },
    { id: 4, color: 'green', count: 2, groupId: 2, column: 3 },
  ], { slotCount: 6 });
  let res = Core.loadPuck(st, 1, 1);
  eq(res.ok, true, 'first group loads at slots 1,2');
  eq(st.slots[1].groupId, 1);
  eq(st.slots[2].groupId, 1);
  Core.stepSim(st, 210);
  eq(st.slots[1].count, 0, 'red waiting circle is empty');
  eq(st.slots[1].groupId, 1, 'empty waiting circle keeps its active group link');
  assert(st.slots[2].count > 0, 'blue member still working');
  const redWaiting = st.slots[1];
  const blueWorking = st.slots[2];
  const redBatch = redWaiting.batchId;
  const blueBatch = blueWorking.batchId;
  res = Core.loadPuck(st, 3, null);
  eq(res.ok, true, 'second group loads');
  eq(st.slots[0], redWaiting, 'empty waiting group slot compacts to 0');
  eq(st.slots[1], blueWorking, 'working group slot compacts to 1');
  eq(st.slots[0].count, 0, 'empty waiting count preserved');
  eq(st.slots[0].groupId, 1, 'empty waiting groupId preserved');
  eq(st.slots[0].entry, Core.entryCell(st.w, st.h, 0));
  eq(st.slots[1].entry, Core.entryCell(st.w, st.h, 1));
  eq(st.slots[2].groupId, 2);
  eq(st.slots[3].groupId, 2);
  for (const ant of st.ants) {
    if (ant.batchId === redBatch) eq(ant.slotIndex, 0, 'red ant follows empty waiting slot');
    if (ant.batchId === blueBatch) eq(ant.slotIndex, 1, 'blue ant follows working slot');
  }
  invariantOk(st);
  assertStateValid(st, 'active group compaction');
});

test('rejected group loads leave slots, entries, and ants unchanged', () => {
  const st = makeAccessibleState({ red: 2, blue: 2, yellow: 2, green: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: null, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: null, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: 1, column: 2 },
    { id: 4, color: 'green', count: 2, groupId: 1, column: 3 },
  ], { slotCount: 4 });
  eq(Core.loadPuck(st, 1, 0).ok, true);
  eq(Core.loadPuck(st, 2, 2).ok, true);
  Core.stepSim(st, 210);
  const before = stateComparable(st);
  // Slot 1 is free before compaction but becomes occupied after slots 0,2 compact to 0,1.
  let res = Core.loadPuck(st, 3, 1);
  eq(res.ok, false, 'group dragged to collapsing gap rejected');
  eq(res.reason, 'occupied');
  eq(res.slotIndex, 1);
  eq(stateComparable(st), before, 'rejected target leaves state completely unchanged (no compaction)');
  // Slot 3 is free, but after compaction only one slot remains from index 3 onward.
  res = Core.loadPuck(st, 3, 3);
  eq(res.ok, false, 'group with no contiguous room after target rejected');
  eq(res.reason, 'slots');
  eq(res.need, 2);
  eq(res.have, 1);
  eq(stateComparable(st), before, 'second rejection still leaves state unchanged');
  eq(st.tray.filter((p) => p.groupId === 1).length, 2, 'no partial group removal');
  eq(st.slots[0].color, 'red');
  eq(st.slots[1], null, 'rejected load did not compact');
  eq(st.slots[2].color, 'blue');
  invariantOk(st);
  // The same group still dispatches cleanly with no explicit target.
  res = Core.loadPuck(st, 3, null);
  eq(res.ok, true, 'group loads with automatic placement');
  eq(st.slots.map((s) => (s ? s.color : null)).join(','), 'red,blue,yellow,green');
  assertStateValid(st, 'after successful retry');
});

test('group dragged to a free target compacts first and fills consecutive slots there', () => {
  const st = makeAccessibleState({ red: 2, blue: 2, yellow: 2, green: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: null, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: null, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: 1, column: 2 },
    { id: 4, color: 'green', count: 2, groupId: 1, column: 3 },
  ], { slotCount: 5 });
  eq(Core.loadPuck(st, 1, 0).ok, true);
  eq(Core.loadPuck(st, 2, 2).ok, true);
  const res = Core.loadPuck(st, 3, 3);
  eq(res.ok, true, 'group loads at requested free target after compaction');
  eq(st.slots[0].color, 'red', 'old slot 0 stays');
  eq(st.slots[1].color, 'blue', 'old slot 2 compacts to slot 1');
  eq(st.slots[2], null, 'slot before requested target remains free');
  eq(st.slots[3].color, 'yellow', 'group starts at requested slot 3');
  eq(st.slots[4].color, 'green', 'group occupies consecutive slot 4');
  eq(res.loaded[0].slotIndex, 3);
  eq(res.loaded[1].slotIndex, 4);
  for (let i = 0; i < st.slotCount; i++) {
    if (st.slots[i]) eq(st.slots[i].entry, Core.entryCell(st.w, st.h, i), 'entry for slot ' + i);
  }
  invariantOk(st);
  assertStateValid(st, 'drag group to free target');
});

test('drag load: occupied target rejected, empty target accepted, insufficient slots rejected', () => {
  const st = makeAccessibleState({ red: 2, blue: 2, yellow: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: null, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: null, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: null, column: 2 },
  ]);
  let res = Core.loadPuck(st, 1, 2);
  eq(res.ok, true);
  eq(res.slotIndex, 2);
  const p2 = st.tray.find((p) => p.id === 2);
  const before = stateComparable(st);
  res = Core.loadPuck(st, p2.id, 2);
  eq(res.ok, false);
  eq(res.reason, 'occupied');
  eq(stateComparable(st), before);
  res = Core.loadPuck(st, p2.id, 0);
  eq(res.ok, true);
  eq(res.slotIndex, 0);
  eq(st.slots[0].color, p2.color);
  invariantOk(st);
  // Group dragged to an occupied target is rejected before changing state.
  const st2 = makeAccessibleState({ red: 2, blue: 2, yellow: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: 1, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: 1, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: null, column: 2 },
  ]);
  Core.loadPuck(st2, 3, 1);
  const before2 = stateComparable(st2);
  res = Core.loadPuck(st2, 1, 1);
  eq(res.ok, false);
  eq(res.reason, 'occupied');
  eq(stateComparable(st2), before2);
});

test('tray full rejects unlinked load', () => {
  const st = makeAccessibleState({ red: 2, blue: 2, yellow: 2, green: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: null, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: null, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: null, column: 2 },
    { id: 4, color: 'green', count: 2, groupId: null, column: 3 },
  ]);
  occupyAllBut(st, 0);
  eq(st.slots.filter(Boolean).length, st.slotCount, 'all slots occupied');
  const p = topUnlinkedPuck(st);
  assert(p, 'an unlinked first-row puck remains');
  const before = stateComparable(st);
  const res = Core.loadPuck(st, p.id, null);
  eq(res.ok, false);
  eq(res.reason, 'full');
  eq(stateComparable(st), before);
});

test('cancelling a slot returns unspawned + walking ants as an unlinked puck', () => {
  const st = makeAccessibleState({ red: 3 }, [
    { id: 1, color: 'red', count: 3, groupId: null, column: 0 },
  ]);
  const puck = st.tray[0];
  const total = puck.count;
  const res = Core.loadPuck(st, puck.id, null);
  eq(res.ok, true);
  const si = res.slotIndex;
  Core.stepSim(st, 300);
  assert(st.ants.length > 0, 'ants walking');
  const walking = st.ants.filter((a) => a.batchId === st.slots[si].batchId).length;
  const unspawned = st.slots[si].count;
  assert(walking > 0 && unspawned < total, 'ants spawning');
  const cancel = Core.cancelSlot(st, si);
  eq(cancel.ok, true);
  eq(cancel.returned.color, puck.color);
  eq(cancel.returned.count, total, 'full outstanding returned');
  eq(cancel.returned.groupId, null, 'returned puck is unlinked');
  eq(cancel.cancelledAnts, walking);
  eq(st.ants.filter((a) => a.color === puck.color).length, 0, 'walking ants cancelled');
  eq(st.slots[si], null, 'slot freed');
  eq(st.tray.some((p) => p.id === cancel.returned.id), true, 'puck back in tray');
  invariantOk(st);
  assertStateValid(st);
  const emptyRes = Core.cancelSlot(st, si);
  eq(emptyRes.ok, false);
  eq(emptyRes.reason, 'empty');
});

test('Auto-Load respects first row and leaves linked groups intact', () => {
  const st = makeAccessibleState({ red: 2, blue: 2, yellow: 2 }, [
    { id: 1, color: 'red', count: 2, groupId: 1, column: 0 },
    { id: 2, color: 'blue', count: 2, groupId: 1, column: 1 },
    { id: 3, color: 'yellow', count: 2, groupId: null, column: 2 },
  ]);
  const res = Core.useBooster(st, 'autoload');
  eq(res.ok, true, 'autoload loads an eligible first-row puck');
  eq(res.loaded.length, 1, 'only the unlinked first-row puck is eligible');
  eq(res.loaded[0].puckId, 3, 'linked group members skipped');
  eq(st.slots[res.loaded[0].slotIndex].groupId, null, 'autoloaded slot unlinked');
  const groups = Core.getGroups(st);
  eq(groups.length, 1, 'group remains linked');
  eq(groups[0].pucks.length, 2, 'group did not shrink');
  assertStateValid(st, 'autoload group intact');
  const res2 = Core.useBooster(st, 'autoload');
  eq(res2.ok, false, 'nothing else to load from first row');
  eq(st.charges.autoload, 1, 'no-op autoload spends no charge');
  solveLevel(st, { dt: 500, check: true });
});

test('booster deletion shrinks a linked group and unlinks the survivor', () => {
  const st = make9((ix, iy) => {
    if (ix === 0 && iy === 2) return -1;
    if (ix === 2 && iy === 2) return 1;
    if (ix === 0 || iy === 0 || ix === 4 || iy === 4) return 0;
    return -1;
  }, ['red', 'blue'], {
    pucks: [
      { id: 1, color: 'red', count: 15, groupId: 1, column: 0 },
      { id: 2, color: 'blue', count: 1, groupId: 1, column: 1 },
    ],
    groups: [{ id: 1, puckIds: [1, 2] }],
  });
  eq(Core.getGroups(st).length, 1, 'linked group present');
  eq(Core.getAccess(st).list.length, 16, 'all 16 blocks accessible');
  const pre = Core.cloneState(st);
  const res = Core.useBooster(st, 'blast');
  eq(res.ok, true);
  verifyRemovalOrder(pre, res.events);
  eq(st.remaining, 0, 'all blocks removed');
  eq(st.complete, true);
  eq(Core.getGroups(st).length, 0, 'group removed/unlinked');
  eq(st.tray.length, 0, 'exhausted tray pucks cleaned up');
  assertStateValid(st, 'blast group shrink');
});

test('group dispatch/cancel churn keeps groups valid and invariant intact', () => {
  const st = Core.createState(25, {});
  const rng = Core.makeRng(4242);
  for (let i = 0; i < 80 && !st.complete; i++) {
    const action = rng.next();
    if (action < 0.5 && st.tray.length) {
      const p = rng.pick(st.tray);
      Core.loadPuck(st, p.id, null);
    } else if (action < 0.75) {
      const idxs = [];
      for (let j = 0; j < st.slotCount; j++) if (st.slots[j]) idxs.push(j);
      if (idxs.length) Core.cancelSlot(st, rng.pick(idxs));
    } else {
      Core.stepSim(st, 150);
    }
    assertStateValid(st, 'group churn step ' + i);
  }
  if (!st.complete) solveLevel(st, { dt: 500, check: true });
});

// ===========================================================================
// 5. BOOSTERS & CANCEL
// ===========================================================================

section('Boosters — scripted scenarios');

test('charges: start at 2, decrement per use, 0-charge use rejected', () => {
  const st = Core.createState(4, {});
  for (const kind of Core.BOOSTER_KINDS) eq(st.charges[kind], 2, kind + ' starts at 2');
  // Bonus Ants twice
  let res = Core.useBooster(st, 'bonus');
  eq(res.ok, true, 'first bonus ok');
  eq(st.charges.bonus, 1);
  res = Core.useBooster(st, 'bonus');
  eq(res.ok, true, 'second bonus ok');
  eq(st.charges.bonus, 0);
  const before = stateComparable(st);
  res = Core.useBooster(st, 'bonus');
  eq(res.ok, false);
  eq(res.reason, 'empty');
  eq(st.charges.bonus, 0);
  eq(stateComparable(st), before, 'empty booster does not change state');
  invariantOk(st);
});

test('Bonus Ants removes up to 12 accessible blocks and keeps the invariant', () => {
  const st = Core.createState(10, {});
  const pre = Core.cloneState(st);
  const preAcc = Core.getAccess(st).list.slice();
  const res = Core.useBooster(st, 'bonus');
  eq(res.ok, true);
  assert(res.removed.length > 0 && res.removed.length <= 12, 'removes 1..12 blocks');
  eq(st.remaining, pre.remaining - res.removed.length, 'remaining decreased');
  verifyRemovalOrder(pre, res.events);
  for (const r of res.removed) assert(preAcc.includes(r.cell), 'only accessible blocks removed');
  assertStateValid(st, 'bonus');
  solveLevel(st, { dt: 500, check: true });
});

test('Bonus Ants with walking ants / reserved targets keeps invariant', () => {
  const st = makeAccessibleState({ red: 3, blue: 3 }, [
    { id: 1, color: 'red', count: 3, groupId: null, column: 0 },
    { id: 2, color: 'blue', count: 3, groupId: null, column: 1 },
  ]);
  eq(Core.loadPuck(st, 1, 0).ok, true, 'first puck load');
  eq(Core.loadPuck(st, 2, 1).ok, true, 'second puck load');
  Core.stepSim(st, 210);
  assert(st.ants.length > 0, 'ants walking');
  const pre = Core.cloneState(st);
  const walkingBefore = st.ants.length;
  const res = Core.useBooster(st, 'bonus');
  eq(res.ok, true);
  verifyRemovalOrder(pre, res.events);
  assertStateValid(st, 'bonus mid-flight');
  assert(st.ants.length <= walkingBefore, 'ants may only despawn');
  for (const a of st.ants) eq(st.reserved[a.target], 1, 'surviving ants keep reservations');
  solveLevel(st, { dt: 500, check: true });
});

test('Bonus Ants with zero accessible blocks is a no-op and consumes no charge', () => {
  // Craft a fully packed grid with no reachable empty cells at all.
  const st = makeCustomState(5, 5, () => 0, ['red'], { pucks: [{ id: 1, color: 'red', count: 25, groupId: null }] });
  eq(Core.getAccess(st).list.length, 0, 'no accessible blocks');
  const res = Core.useBooster(st, 'bonus');
  eq(res.ok, false);
  eq(res.reason, 'noop');
  eq(st.charges.bonus, 2, 'charge not spent');
  invariantOk(st);
});

test('Auto-Load fills empty slots with accessible colors, unlinked, reshuffles tray', () => {
  const st = Core.createState(15, {});
  const accessBefore = Core.getAccess(st);
  const accessibleColors = new Set(Object.keys(accessBefore.byColor).filter((k) => accessBefore.byColor[k].length > 0));
  const res = Core.useBooster(st, 'autoload');
  eq(res.ok, true);
  assert(res.loaded.length > 0 && res.loaded.length <= st.slotCount, 'loaded 1..slotCount pucks');
  for (const l of res.loaded) {
    assert(accessibleColors.has(l.color), 'loaded color has accessible blocks');
    const s = st.slots[l.slotIndex];
    assert(s, 'slot occupied');
    eq(s.color, l.color);
    eq(s.groupId, null, 'loaded slot unlinked');
    eq(l.count, s.count);
  }
  assertStateValid(st, 'autoload');
  // Auto-load fills all remaining empty slots when eligible pucks exist
  const res2 = Core.useBooster(st, 'autoload');
  if (res2.ok) assert(res2.loaded.length > 0, 'second autoload');
  assertStateValid(st, 'autoload2');
  solveLevel(st, { dt: 500, check: true });
});

test('Auto-Load with full slots is rejected without spending a charge', () => {
  const st = Core.createState(5, {});
  occupyAllBut(st, 0);
  const before = stateComparable(st);
  const res = Core.useBooster(st, 'autoload');
  eq(res.ok, false);
  eq(res.reason, 'full');
  eq(st.charges.autoload, 2);
  eq(stateComparable(st), before);
});

test('Quick Finish empties slots, cancels walking ants, frees slots, respects accessible blocks', () => {
  const st = Core.createState(14, {});
  const p1 = loadablePuck(st);
  Core.loadPuck(st, p1.id, 0);
  const p2 = loadablePuck(st);
  if (p2) Core.loadPuck(st, p2.id, 1);
  Core.stepSim(st, 420);
  const pre = Core.cloneState(st);
  const outstanding = pre.slots.reduce((s, slot) => s + (slot ? slot.count : 0), 0) + pre.ants.length;
  const res = Core.useBooster(st, 'quick');
  eq(res.ok, true);
  assert(res.removed.length > 0, 'removed blocks');
  assert(res.removed.length <= outstanding, 'removes at most outstanding ants');
  verifyRemovalOrder(pre, res.events);
  eq(st.remaining, pre.remaining - res.removed.length, 'remaining consistent');
  for (let i = 0; i < st.slotCount; i++) {
    if (st.slots[i]) {
      // leftover only allowed if there were not enough accessible blocks; invariant must hold
      assert(st.slots[i].count > 0, 'leftover positive');
    }
  }
  eq(st.ants.length, 0, 'walking ants cancelled by quick finish');
  assertStateValid(st, 'quick');
  // All slots that had enough accessible blocks are freed; leftover only when starved.
  invariantOk(st);
  solveLevel(st, { dt: 500, check: true });
});

test('Quick Finish with no occupied slots is a no-op', () => {
  const st = Core.createState(4, {});
  const res = Core.useBooster(st, 'quick');
  eq(res.ok, false);
  eq(res.reason, 'noop');
  eq(st.charges.quick, 2);
});

test('Quick Finish keeps leftover when fewer accessible blocks exist than outstanding', () => {
  // Crafted 11x11 board: blue ring (16 blocks) seals 3 red blocks, plus 2
  // accessible red blocks outside the ring. Red puck has 5 ants: Quick Finish
  // can remove only the 2 accessible red blocks and must keep 3 as leftover.
  const st = makeCustomState(11, 11, (x, y) => {
    if (x < 2 || y < 2 || x > 8 || y > 8) return -1; // 2-cell empty border
    const ix = x - 2;
    const iy = y - 2; // 0..6 interior
    if (ix >= 1 && ix <= 5 && iy >= 1 && iy <= 5) {
      const onRing = ix === 1 || ix === 5 || iy === 1 || iy === 5;
      if (onRing) return 1; // blue ring
      if (ix === 3 && iy === 3) return 0; // sealed red
      if (ix === 2 && iy === 3) return 0;
      if (ix === 4 && iy === 3) return 0;
      return -1;
    }
    if ((ix === 0 && iy === 0) || (ix === 6 && iy === 6)) return 0; // accessible red
    return -1;
  }, ['red', 'blue'], {
    pucks: [
      { id: 1, color: 'red', count: 5, groupId: null },
      { id: 2, color: 'blue', count: 16, groupId: null },
    ],
  });
  const acc0 = Core.getAccess(st);
  eq(acc0.byColor.red.length, 2, 'two accessible red blocks');
  eq(acc0.byColor.blue.length, 16, 'blue ring accessible');
  const redPuck = st.tray.find((p) => p.color === 'red');
  const res = Core.loadPuck(st, redPuck.id, null);
  eq(res.ok, true);
  const si = res.slotIndex;
  const quick = Core.useBooster(st, 'quick');
  eq(quick.ok, true);
  eq(quick.removed.length, 2, 'removes exactly the two accessible red blocks');
  eq(st.slots[si] !== null, true, 'slot keeps leftover count');
  eq(st.slots[si].count, 3, 'leftover count correct');
  eq(st.charges.quick, 1, 'charge spent');
  assertStateValid(st, 'quick leftover');
  // Leftover puck can be cancelled back to tray.
  const cancel = Core.cancelSlot(st, si);
  eq(cancel.ok, true);
  eq(cancel.returned.color, 'red');
  eq(cancel.returned.count, 3);
  eq(cancel.returned.groupId, null);
  invariantOk(st);
  solveLevel(st, { dt: 500, check: true });
});

test('Quick Finish with other slots\u2019 ants targeting removed blocks keeps invariant', () => {
  const st = Core.createState(18, {});
  // Load up to four loadable pucks, let ants walk, then quick finish.
  let loaded = 0;
  for (let guard = 0; guard < 40 && loaded < 4; guard++) {
    const p = loadablePuck(st);
    if (!p) break;
    const r = Core.loadPuck(st, p.id, null);
    if (r.ok) loaded++;
  }
  assert(loaded >= 2, 'loaded at least two pucks');
  Core.stepSim(st, 500);
  assert(st.ants.length >= 2, 'multiple ants walking');
  const pre = Core.cloneState(st);
  const res = Core.useBooster(st, 'quick');
  eq(res.ok, true);
  verifyRemovalOrder(pre, res.events);
  assertStateValid(st, 'quick multi-slot');
  invariantOk(st);
  solveLevel(st, { dt: 500, check: true });
});

test('Ant Blast removes up to 25 accessible blocks biased to abundant colors', () => {
  // Custom board: 11x11 red block square (accessible red perimeter = 36), 1 blue block.
  const st = makeCustomState(15, 15, (x, y) => {
    if (x >= 2 && x <= 12 && y >= 2 && y <= 12) return 0; // red
    if (x === 1 && y === 1) return -1;
    if (x === 13 && y === 13) return 1; // blue accessible single block
    return -1;
  }, ['red', 'blue'], {
    pucks: [
      { id: 1, color: 'red', count: 121, groupId: null },
      { id: 2, color: 'blue', count: 1, groupId: null },
    ],
  });
  const preAcc = Core.getAccess(st).list.slice();
  const pre = Core.cloneState(st);
  const res = Core.useBooster(st, 'blast');
  eq(res.ok, true);
  assert(res.removed.length > 0 && res.removed.length <= 25, 'blast removes <= 25');
  const reds = res.removed.filter((r) => r.color === 'red').length;
  assert(reds >= 18, 'biased toward the abundant red color (got ' + reds + ')');
  for (const r of res.removed) assert(preAcc.includes(r.cell), 'only accessible blocks removed');
  verifyRemovalOrder(pre, res.events);
  assertStateValid(st, 'blast');
  eq(st.remaining, st.totalBlocks - res.removed.length);
});

test('Ant Blast with walking ants / reserved targets keeps invariant', () => {
  const st = Core.createState(20, {});
  const p = loadablePuck(st);
  assert(p, 'loadable puck');
  Core.loadPuck(st, p.id, null);
  Core.stepSim(st, 420);
  assert(st.ants.length > 0, 'ants walking');
  const pre = Core.cloneState(st);
  const res = Core.useBooster(st, 'blast');
  eq(res.ok, true);
  assert(res.removed.length <= 25);
  verifyRemovalOrder(pre, res.events);
  assertStateValid(st, 'blast mid-flight');
  invariantOk(st);
  solveLevel(st, { dt: 500, check: true });
});

test('Ant Blast is rejected when no blocks are accessible', () => {
  const st = makeCustomState(5, 5, () => 0, ['red'], { pucks: [{ id: 1, color: 'red', count: 25, groupId: null }] });
  const res = Core.useBooster(st, 'blast');
  eq(res.ok, false);
  eq(res.reason, 'noop');
  eq(st.charges.blast, 2);
});

test('stalled slot waits for breakthrough, then resumes automatically', () => {
  // 7x7: red ring (8 blocks), sealed blue centre block.
  const st = makeCustomState(7, 7, (x, y) => {
    if (x < 2 || y < 2 || x > 4 || y > 4) return -1;
    if (x === 3 && y === 3) return 1;
    return 0;
  }, ['red', 'blue'], {
    pucks: [
      { id: 1, color: 'red', count: 8, groupId: null },
      { id: 2, color: 'blue', count: 1, groupId: null },
    ],
  });
  const bluePuck = st.tray.find((p) => p.color === 'blue');
  const load = Core.loadPuck(st, bluePuck.id, null);
  eq(load.ok, true);
  const si = load.slotIndex;
  // Step enough for several spawn ticks: blue is sealed -> stalled, no blocks removed.
  let events = Core.stepSim(st, 600);
  eq(st.slots[si].stalled, true, 'blue slot stalled');
  eq(st.slots[si].count, 1, 'no ant spawned');
  eq(st.ants.length, 0);
  eq(st.remaining, 9, 'no blocks removed while stalled');
  eq(9, 8 + 1, 'ring 8 + centre 1');
  assert(events.some((e) => e.type === 'stall'), 'stall event emitted');
  invariantOk(st, 'stalled');
  // Use Bonus Ants to clear the accessible red ring -> breakthrough exposes blue.
  const bonus = Core.useBooster(st, 'bonus');
  eq(bonus.ok, true);
  eq(st.remaining, 1, 'only sealed blue block remains');
  eq(Core.getAccess(st).accessible[3 * st.w + 3], 1, 'blue block now accessible');
  // Next step: stalled slot wakes automatically, spawns, ant removes blue.
  events = Core.stepSim(st, 100);
  assert(st.ants.length === 1 || st.complete, 'ants resumed');
  for (let i = 0; i < 20 && !st.complete; i++) Core.stepSim(st, 100);
  eq(st.complete, true, 'level completes after breakthrough');
  eq(st.remaining, 0);
  assertStateValid(st, 'post-breakthrough');
});

test('booster removing reserved target despawns its ant in a puff (accounting holds)', () => {
  // Single accessible block: ant spawns targeting it; Bonus Ants removes it.
  const st = makeCustomState(7, 7, (x, y) => (x === 3 && y === 3 ? 0 : -1), ['red'], {
    pucks: [{ id: 1, color: 'red', count: 1, groupId: null }],
  });
  const load = Core.loadPuck(st, 1, null);
  eq(load.ok, true);
  let events = Core.stepSim(st, 200);
  assert(st.ants.length === 1, 'ant spawned');
  eq(st.ants[0].target, 3 * 7 + 3, 'targeting the only block');
  const pre = Core.cloneState(st);
  const res = Core.useBooster(st, 'bonus');
  eq(res.ok, true, 'bonus removes the block');
  verifyRemovalOrder(pre, res.events);
  eq(st.complete, true, 'board complete');
  eq(st.ants.length, 0, 'ant despawned');
  eq(st.reserved[3 * 7 + 3], 0, 'reservation released');
  assert(res.events.some((e) => e.type === 'despawn' && e.reason === 'squashed'), 'despawn squashed event');
  assertStateValid(st, 'squashed ant');
});

test('Extra Slot booster adds one active slot up to the cap and preserves invariant', () => {
  const st = makeAccessibleState({ red: 4, blue: 4 }, [
    { id: 1, color: 'red', count: 4, groupId: null, column: 0 },
    { id: 2, color: 'blue', count: 4, groupId: null, column: 1 },
  ]);
  eq(st.slotCount, 3, 'starts with three active slots');
  eq(st.charges.slot, 2, 'two Extra Slot charges');
  let res = Core.useBooster(st, 'slot');
  eq(res.ok, true, 'slot booster works');
  eq(res.kind, 'slot');
  eq(res.slotIndex, 3, 'new slot is appended');
  eq(st.slotCount, 4, 'slot count increased');
  eq(st.slots.length, 4, 'slots array extended');
  eq(st.slots[3], null, 'new slot is empty and active');
  eq(st.charges.slot, 1, 'charge spent');
  // The newly added slot is immediately usable.
  eq(Core.loadPuck(st, 1, 3).ok, true, 'load into added slot');
  eq(st.slots[3].color, 'red');
  invariantOk(st);
  assertStateValid(st, 'extra slot');
  // Second charge adds another slot, then charges run out.
  res = Core.useBooster(st, 'slot');
  eq(res.ok, true);
  eq(st.slotCount, 5);
  eq(st.charges.slot, 0);
  const before = stateComparable(st);
  res = Core.useBooster(st, 'slot');
  eq(res.ok, false);
  eq(res.reason, 'empty');
  eq(stateComparable(st), before, 'out-of-charge slot booster does not change state');
  // Cap is enforced without spending a charge.
  const cap = Core.createState(2, { slotCount: Core.MAX_SLOTS });
  cap.charges.slot = 2;
  const capBefore = stateComparable(cap);
  res = Core.useBooster(cap, 'slot');
  eq(res.ok, false);
  eq(res.reason, 'max');
  eq(cap.charges.slot, 2, 'no charge spent at max');
  eq(stateComparable(cap), capBefore, 'max rejection changes nothing');
});

test('cancel works on every slot regardless of state (anti-softlock)', () => {
  let st = null;
  let buriedPuck = null;
  for (let n = 3; n < 40 && !st; n++) {
    const cand = Core.createState(n, {});
    const acc = Core.getAccess(cand);
    const buried = cand.palette.find((k) => !(acc.byColor[k] && acc.byColor[k].length));
    if (!buried) continue;
    const p = cand.tray.find((q) => q.color === buried && q.groupId == null);
    if (p) {
      st = cand;
      buriedPuck = p;
    }
  }
  assert(st && buriedPuck, 'found a level with an unlinked buried-color puck');
  const buried = buriedPuck.color;
  const load = Core.loadPuck(st, buriedPuck.id, null);
  eq(load.ok, true);
  const si = load.slotIndex;
  Core.stepSim(st, 300);
  eq(st.slots[si].stalled, true, 'stalled');
  const cancel = Core.cancelSlot(st, si);
  eq(cancel.ok, true);
  eq(cancel.returned.color, buried);
  eq(cancel.returned.groupId, null);
  eq(st.slots[si], null);
  invariantOk(st);
  solveLevel(st, { dt: 500, check: true });
});

// ===========================================================================
// 6. SOLVED-ONLY PROGRESSION & SNAPSHOTS
// ===========================================================================

section('Solved-only progression & snapshot serialization');

test('no timer, par or star scoring anywhere in the core', () => {
  eq(Core.parFor, undefined, 'parFor removed');
  eq(Core.computeStars, undefined, 'computeStars removed');
  const lv = getLevel(1);
  assert(!('par' in lv), 'level carries no par');
  const st = Core.createState(1, {});
  assert(!('elapsedMs' in st), 'state carries no elapsed timer');
  const snap = Core.encodeSnapshot(st);
  assert(!('elapsedMs' in snap), 'snapshot carries no elapsed timer');
});

test('every level starts with 3 active slots; no level-based slot unlocks', () => {
  eq(Core.BASE_SLOTS, 3, 'three base slots');
  eq(Core.slotsForLevel(1), 3);
  eq(Core.slotsForLevel(4), 3);
  eq(Core.slotsForLevel(8), 3);
  eq(Core.slotsForLevel(9), 3);
  eq(Core.slotsForLevel(16), 3);
  eq(Core.slotsForLevel(500), 3);
  eq(Core.unlockedSlots(1), 3);
  eq(Core.unlockedSlots(4), 3);
  eq(Core.unlockedSlots(8), 3);
  eq(Core.unlockedSlots(16), 3);
  eq(Core.unlockedSlots(500), 3);
  eq(Core.slotUnlocked(2, 1), true);
  eq(Core.slotUnlocked(3, 1), false);
  eq(Core.slotUnlocked(3, 4), false);
  eq(Core.slotUnlocked(3, 500), false);
  eq(Core.slotUnlocked(4, 500), false);
  const st = Core.createState(50, { slotCount: Core.slotsForLevel(50) });
  eq(st.slotCount, 3, 'high level state uses 3 slots');
  eq(st.slots.length, 3);
});

test('board bitset encode/decode round-trip', () => {
  const st = Core.createState(21, {});
  // Remove some blocks
  for (let i = 0; i < st.grid.length; i += 7) {
    if (st.grid[i] !== 0) st.grid[i] = 0;
  }
  st.boardVersion++;
  const bits = Core.encodeBoardBitset(st);
  const removed = Core.decodeBoardBitset(bits, st.w * st.h);
  for (let i = 0; i < st.w * st.h; i++) {
    const expected = st.level.grid[i] !== 0 && st.grid[i] === 0 ? 1 : 0;
    eq(removed[i], expected, 'bit ' + i);
  }
});

test('snapshot round-trip on a fresh state preserves everything', () => {
  const st = Core.createState(5, { speed: 2 });
  const snap = Core.encodeSnapshot(st);
  const json = JSON.parse(JSON.stringify(snap));
  const decoded = Core.decodeSnapshot(json, {});
  assert(decoded, 'decoded');
  eq(decoded.levelNumber, st.levelNumber);
  eq(decoded.slotCount, st.slotCount);
  eq(JSON.stringify(Array.from(decoded.grid)), JSON.stringify(Array.from(st.grid)));
  eq(decoded.remaining, st.remaining);
  deepEq(decoded.remainingByColor, st.remainingByColor);
  deepEq(decoded.tray, st.tray);
  deepEq(decoded.charges, st.charges);
  eq(decoded.speed, 2);
  assertStateValid(decoded, 'decoded fresh');
  // Can continue playing
  solveLevel(decoded, { dt: 500, check: true });
});

test('snapshot preserves booster-added extra slots and rejects legacy extra-slot snapshots', () => {
  const st = Core.createState(6, {});
  eq(st.slotCount, 3);
  eq(Core.useBooster(st, 'slot').ok, true, 'add a slot');
  eq(st.slotCount, 4);
  const snap = Core.encodeSnapshot(st);
  eq(snap.extraSlots, 1, 'extra slot count encoded');
  const decoded = Core.decodeSnapshot(JSON.parse(JSON.stringify(snap)), {});
  assert(decoded, 'decoded booster slot snapshot');
  eq(decoded.slotCount, 4, 'booster-added slot preserved');
  eq(decoded.slots.length, 4);
  eq(decoded.charges.slot, 1, 'slot booster charge preserved');
  assertStateValid(decoded, 'decoded extra slot');
  // Legacy snapshots (no extraSlots field) are held to the base 3 slots.
  const legacy = Core.createState(6, {});
  legacy.slotCount = 4;
  legacy.slots.push(null);
  const legacySnap = Core.encodeSnapshot(legacy);
  delete legacySnap.extraSlots;
  const legacyDecoded = Core.decodeSnapshot(JSON.parse(JSON.stringify(legacySnap)), {});
  assert(legacyDecoded, 'legacy snapshot with empty legacy slot still loads');
  eq(legacyDecoded.slotCount, 3, 'legacy extra empty slot dropped');
});

test('snapshot round-trip mid-level: linked groups, slots, charges, walking ants folded', () => {
  const st = Core.createState(24, { speed: 2 });
  // Dispatch a loadable puck, step a bit, use a booster, dig up another.
  const p1 = loadablePuck(st);
  assert(p1, 'loadable puck');
  eq(Core.loadPuck(st, p1.id, 1).ok, true);
  Core.stepSim(st, 120);
  Core.useBooster(st, 'bonus');
  const p2 = digForLoadable(st);
  assert(p2, 'second loadable puck');
  eq(Core.loadPuck(st, p2.id, null).ok, true);
  for (let i = 0; i < 30 && st.ants.length === 0 && !st.complete; i++) Core.stepSim(st, 60);
  if (st.ants.length === 0) {
    // If the bonus cleared the board of accessible blocks, the snapshot still
    // tests slot/charge/group folding; load is already reflected in slots.
  }
  assert(st.ants.length > 0 || st.complete, 'ants walking at snapshot time or complete');
  const expectedRemaining = st.remaining;
  const groupsBefore = Core.getGroups(st).map((g) => ({ id: g.id, puckIds: g.puckIds }));
  const snap = Core.encodeSnapshot(st);
  eq(snap.tray.length + snap.slots.reduce((s, x) => s + x.count, 0) > 0, true, 'snapshot has ant counts');
  const decoded = Core.decodeSnapshot(JSON.parse(JSON.stringify(snap)), {});
  assert(decoded, 'decoded mid-level snapshot');
  eq(decoded.remaining, expectedRemaining, 'remaining blocks preserved');
  eq(decoded.speed, 2, 'speed preserved');
  deepEq(decoded.charges, st.charges, 'charges preserved');
  eq(decoded.ants.length, 0, 'walking ants folded away');
  expectNoLostCredits(decoded);
  // Linked group labels for still-tray groups preserved
  const groupsAfter = Core.getGroups(decoded).map((g) => ({ id: g.id, puckIds: g.puckIds }));
  deepEq(groupsAfter, groupsBefore, 'tray groups preserved (ids + puck ids)');
  assertStateValid(decoded, 'decoded mid-level');
  solveLevel(decoded, { dt: 500, check: true });
});

function expectNoLostCredits(decoded) {
  // invariant already verified; also ensure no ants remain and every slot count > 0
  eq(decoded.ants.length, 0);
  for (const s of decoded.slots) if (s) assert(s.count > 0);
}

test('snapshot folding when the batch slot already freed puts ants in an unlinked tray puck', () => {
  const st = Core.createState(10, { speed: 1 });
  // Load a loadable puck and step until the last ant spawns and the slot frees
  // while its ant is still walking.
  const puck = loadablePuck(st);
  const res = Core.loadPuck(st, puck.id, null);
  eq(res.ok, true);
  const si = res.slotIndex;
  let sawFreedSlotWithAnt = false;
  for (let i = 0; i < 600 && !st.complete; i++) {
    Core.stepSim(st, 60);
    if (st.slots[si] === null && st.ants.some((a) => a.batchId === res.loaded[0].batchId)) {
      sawFreedSlotWithAnt = true;
      break;
    }
  }
  assert(sawFreedSlotWithAnt, 'observed a freed slot with an in-flight ant');
  const snap = Core.encodeSnapshot(st);
  const trayIds = snap.tray.map((p) => p.id);
  const decoded = Core.decodeSnapshot(JSON.parse(JSON.stringify(snap)), {});
  assert(decoded, 'decoded fallback snapshot');
  eq(decoded.ants.length, 0);
  assertStateValid(decoded, 'decoded fallback');
  // all credits preserved
  eq(Core.computeInvariant(decoded).ok, true);
  solveLevel(decoded, { dt: 500, check: true });
  void trayIds;
});

test('snapshot corrupt/tampered inputs are rejected cleanly', () => {
  const st = Core.createState(3, {});
  const good = Core.encodeSnapshot(st);
  const clone = () => JSON.parse(JSON.stringify(good));
  eq(Core.decodeSnapshot(null), null);
  eq(Core.decodeSnapshot(undefined), null);
  let bad = clone();
  bad.v = 999;
  eq(Core.decodeSnapshot(bad), null);
  bad = clone();
  bad.level = 0;
  eq(Core.decodeSnapshot(bad), null);
  bad = clone();
  bad.level = 'abc';
  eq(Core.decodeSnapshot(bad), null);
  bad = clone();
  bad.tray = 'nope';
  eq(Core.decodeSnapshot(bad), null);
  bad = clone();
  bad.tray[0].count = 0;
  eq(Core.decodeSnapshot(bad), null);
  bad = clone();
  bad.tray[0].color = 'notacolor';
  eq(Core.decodeSnapshot(bad), null);
  bad = clone();
  bad.tray.push({ id: bad.tray[0].id, color: bad.tray[0].color, count: 1, groupId: null });
  eq(Core.decodeSnapshot(bad), null);
  bad = clone();
  bad.slots = [{ index: 99, batchId: 1, puckId: 0, color: st.palette[0], count: 1 }];
  eq(Core.decodeSnapshot(bad), null);
  bad = clone();
  bad.removed = '!!!!';
  // Could decode to garbage bytes; must never throw and must reject invalid removal.
  let res;
  try {
    res = Core.decodeSnapshot(bad);
  } catch (e) {
    throw new Error('decode threw on corrupt bitset: ' + e.message);
  }
  assert(res === null || Core.computeInvariant(res).ok, 'corrupt bitset handled safely');
  bad = clone();
  // Tamper tray to break the invariant (extra ants not accounted for)
  bad.tray.push({ id: 99999, color: st.palette[0], count: 999, groupId: null });
  eq(Core.decodeSnapshot(bad), null);
  bad = clone();
  bad.charges = { bonus: -5, autoload: 99, quick: 1, blast: 1 };
  const clamped = Core.decodeSnapshot(bad);
  assert(clamped, 'charges clamped and accepted');
  eq(clamped.charges.bonus, 0);
  eq(clamped.charges.autoload, 2);
  eq(clamped.charges.quick, 1);
});

test('snapshot preserves group labels through dispatch of a different group', () => {
  const st = Core.createState(9, {});
  assert(makeGroupTop(st, 2), 'exposed group 2 to first row');
  const g0 = Core.getGroups(st).find((g) => g.id === 2);
  let res = Core.loadPuck(st, g0.pucks[0].id, null);
  eq(res.ok, true);
  const remainingGroups = Core.getGroups(st).map((g) => ({ id: g.id, puckIds: g.puckIds }));
  assert(remainingGroups.some((g) => g.id === 1), 'second group still in tray');
  const decoded = Core.decodeSnapshot(Core.encodeSnapshot(st), {});
  assert(decoded);
  deepEq(Core.getGroups(decoded).map((g) => ({ id: g.id, puckIds: g.puckIds })), remainingGroups, 'remaining linked groups round-trip');
  const active = decoded.slots.filter(Boolean);
  eq(active.length, 2, 'dispatched group slots preserved');
  for (const s of active) eq(s.groupId, 2, 'active linked group id preserved');
  assertStateValid(decoded, 'snapshot group labels');
  solveLevel(decoded, { dt: 500, check: true });
});

test('snapshot preserves an active group with an empty waiting circle', () => {
  const st = Core.createState(3, {});
  assert(makeGroupTop(st, 1), 'exposed group 1 to first row');
  const g0 = Core.getGroups(st).find((g) => g.id === 1);
  const res = Core.loadPuck(st, g0.pucks[0].id, null);
  eq(res.ok, true);
  let found = false;
  for (let i = 0; i < 200 && !st.complete; i++) {
    Core.stepSim(st, 60);
    const active = st.slots.filter(Boolean);
    const settledEmpty = active.find(
      (s) => s.count === 0 && !st.ants.some((a) => a.batchId === s.batchId && a.color === s.color)
    );
    if (active.length === 2 && settledEmpty && active.some((s) => s.count > 0)) {
      found = true;
      break;
    }
  }
  assert(found, 'observed one empty linked circle waiting for the other');
  const snap = Core.encodeSnapshot(st);
  const decoded = Core.decodeSnapshot(JSON.parse(JSON.stringify(snap)), {});
  assert(decoded, 'snapshot with empty group member decoded');
  const active = decoded.slots.filter(Boolean);
  eq(active.length, 2, 'both linked slots retained');
  eq(active.some((s) => s.count === 0), true, 'empty member count preserved');
  eq(active.every((s) => s.groupId === 1), true, 'connection preserved');
  assertStateValid(decoded, 'decoded waiting group');
  solveLevel(decoded, { dt: 500, check: true });
});

test('simulation speed scales spawn and walking pace only', () => {
  const st1 = Core.createState(2, { speed: 1 });
  const st3 = Core.createState(2, { speed: 3 });
  // With a loaded puck, speed 3 spawns more ants in the same real time.
  const p1 = loadablePuck(st1);
  const p3 = loadablePuck(st3);
  Core.loadPuck(st1, p1.id, null);
  Core.loadPuck(st3, p3.id, null);
  Core.stepSim(st1, 600);
  Core.stepSim(st3, 600);
  assert(st3.ants.length > st1.ants.length, 'speed 3 spawns faster');
});

test('spawn cadence is max(SPAWN_MIN_MS, SPAWN_BASE_MS / speed) real milliseconds', () => {
  for (const speed of [1, 2, 3]) {
    const st = Core.createState(4, { speed });
    const p = loadablePuck(st);
    assert(p, 'loadable puck');
    Core.loadPuck(st, p.id, null);
    const interval = Math.max(Core.SPAWN_MIN_MS, Core.SPAWN_BASE_MS / speed);
    Core.stepSim(st, interval - 10);
    eq(st.ants.length, 0, 'no spawn before interval at speed ' + speed);
    Core.stepSim(st, 20);
    eq(st.ants.length, 1, 'exactly one spawn after interval at speed ' + speed);
    Core.stepSim(st, Math.floor(interval * 0.5));
    eq(st.ants.length, 1, 'no second spawn within half an interval at speed ' + speed);
    invariantOk(st, 'cadence speed ' + speed);
  }
});

test('simulation is frozen once complete', () => {
  const st = makeCustomState(7, 7, (x, y) => (x === 3 && y === 3 ? 0 : -1), ['red'], {
    pucks: [{ id: 1, color: 'red', count: 1, groupId: null }],
  });
  Core.loadPuck(st, 1, null);
  for (let i = 0; i < 50 && !st.complete; i++) Core.stepSim(st, 100);
  assert(st.complete, 'completed');
  const events = Core.stepSim(st, 1000);
  eq(events.length, 0, 'no events after completion');
  eq(Core.loadPuck(st, 1, null).ok, false, 'load rejected after completion');
  eq(Core.cancelSlot(st, 0).ok, false, 'cancel rejected after completion');
  eq(Core.useBooster(st, 'bonus').ok, false, 'booster rejected after completion');
});

// ===========================================================================
// Summary
// ===========================================================================

console.log('\n');
if (failures.length) {
  console.log('FAILURES:');
  for (const f of failures) {
    console.log(' - ' + f.name + ': ' + f.error.message);
    if (f.error.stack && process.env.DEBUG) console.log(f.error.stack);
  }
}
console.log('Tests: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exit(1);
