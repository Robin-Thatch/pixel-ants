#!/usr/bin/env node
/*
 * Pixel Ants icon generator — writes icons/icon-192.png and icons/icon-512.png.
 * Pure Node (zlib only), no dependencies, no external assets.
 *
 * Layout mirrors the in-game board: a 7x7 checker mat (48px design cells) with
 * a symmetric 5x5 pixel diamond whose 44px tiles sit inside single mat cells.
 *
 * Usage: node tools/generate-icons.js
 */
'use strict';

const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

// ----- PNG encoding -----
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i++) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ----- Raster helpers (coverage based in 512x512 design units) -----
function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}
function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
function roundedRectCoverage(x, y, rx0, ry0, w, h, r) {
  const cx = rx0 + w / 2;
  const cy = ry0 + h / 2;
  const qx = Math.abs(x - cx) - (w / 2 - r);
  const qy = Math.abs(y - cy) - (h / 2 - r);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  const dist = outside + inside - r;
  return 1 - smoothstep(-0.8, 0.8, dist);
}
function ellipseCoverage(x, y, cx, cy, rx, ry) {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  const d = Math.hypot(dx, dy) - 1;
  const scale = Math.min(rx, ry);
  return 1 - smoothstep(-0.8 / scale, 0.8 / scale, d);
}
function segmentCoverage(x, y, ax, ay, bx, by, width) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = x - ax;
  const wy = y - ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq === 0 ? 0 : clamp01((wx * vx + wy * vy) / lenSq);
  const px = ax + vx * t;
  const py = ay + vy * t;
  const dist = Math.hypot(x - px, y - py) - width / 2;
  return 1 - smoothstep(-0.8, 0.8, dist);
}

function blend(dst, rgb, alpha) {
  if (alpha <= 0) return;
  dst[0] = dst[0] * (1 - alpha) + rgb[0] * alpha;
  dst[1] = dst[1] * (1 - alpha) + rgb[1] * alpha;
  dst[2] = dst[2] * (1 - alpha) + rgb[2] * alpha;
  dst[3] = Math.max(dst[3], alpha);
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

const C = {
  woodTop: hexToRgb('#c9894d'),
  woodBot: hexToRgb('#96582a'),
  grain: hexToRgb('#5a3012'),
  matA: hexToRgb('#f6d7d9'),
  matB: hexToRgb('#fbe9ea'),
  matRim: hexToRgb('#a86262'),
  outline: hexToRgb('#2a1810'),
  blue: [hexToRgb('#8fbff7'), hexToRgb('#4f8fe0'), hexToRgb('#2c61ab')],
  gold: [hexToRgb('#ffe88f'), hexToRgb('#f7c948'), hexToRgb('#cf951d')],
  pink: [hexToRgb('#ffb8cb'), hexToRgb('#f58ca8'), hexToRgb('#c65c7b')],
  ant: hexToRgb('#2b2125'),
  antAbdomen: hexToRgb('#3a2b33'),
  antDark: hexToRgb('#1c1513'),
  white: [255, 255, 255],
};

// ----- Board geometry (design units) -----
const CELL = 48; // checker cell == block cell
const TILE_INSET = 2;
const TILE = CELL - TILE_INSET * 2; // 44
const MAT_X = 88;
const MAT_Y = 88;
const MAT_SIZE = CELL * 7; // 336
const MAT_R = 40;
const GRID_X = MAT_X + CELL; // 5x5 mandala occupies the central 5x5 mat cells
const GRID_Y = MAT_Y + CELL;

// Symmetric 5x5 pixel diamond: Manhattan distance from centre -> colour ring.
const TILES = [
  [2, 0, C.blue],
  [0, 2, C.blue],
  [4, 2, C.blue],
  [2, 4, C.blue],
  [1, 1, C.blue],
  [3, 1, C.blue],
  [1, 3, C.blue],
  [3, 3, C.blue],
  [1, 2, C.gold],
  [2, 1, C.gold],
  [2, 3, C.gold],
  [3, 2, C.gold],
  [2, 2, C.pink],
];

// ----- Ant transform -----
const ANT_CX = 256;
const ANT_CY = 380;
const ANT_ANGLE = (-14 * Math.PI) / 180;
const ANT_SCALE = 0.84;
const ANT_COS = Math.cos(-ANT_ANGLE);
const ANT_SIN = Math.sin(-ANT_ANGLE);

function toLocal(x, y) {
  const dx = (x - ANT_CX) / ANT_SCALE;
  const dy = (y - ANT_CY) / ANT_SCALE;
  return [dx * ANT_COS - dy * ANT_SIN, dx * ANT_SIN + dy * ANT_COS];
}
function localToWorld(lx, ly) {
  const cos = Math.cos(ANT_ANGLE);
  const sin = Math.sin(ANT_ANGLE);
  return [ANT_CX + (lx * cos - ly * sin) * ANT_SCALE, ANT_CY + (lx * sin + ly * cos) * ANT_SCALE];
}

const LEGS = [
  [-12, -8, -28, -28, -42, -36],
  [-12, 8, -28, 28, -42, 36],
  [8, -8, 16, -30, 28, -40],
  [8, 8, 16, 30, 28, 40],
  [24, -6, 40, -24, 58, -28],
  [24, 6, 40, 24, 58, 28],
  [78, -8, 94, -26, 108, -30],
  [78, 8, 94, 26, 108, 30],
];
const ANTENNAE = [
  [96, -10, 112, -28, 130, -32],
  [96, 10, 112, 28, 130, 32],
];

const LEG_SEGMENTS = [];
for (const leg of LEGS) {
  const p0 = localToWorld(leg[0], leg[1]);
  const p1 = localToWorld(leg[2], leg[3]);
  const p2 = localToWorld(leg[4], leg[5]);
  LEG_SEGMENTS.push([p0[0], p0[1], p1[0], p1[1]]);
  LEG_SEGMENTS.push([p1[0], p1[1], p2[0], p2[1]]);
}
const ANTENNA_SEGMENTS = [];
for (const a of ANTENNAE) {
  const p0 = localToWorld(a[0], a[1]);
  const p1 = localToWorld(a[2], a[3]);
  const p2 = localToWorld(a[4], a[5]);
  ANTENNA_SEGMENTS.push([p0[0], p0[1], p1[0], p1[1]]);
  ANTENNA_SEGMENTS.push([p1[0], p1[1], p2[0], p2[1]]);
}

function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = size / 512;
  const lwLeg = 8 * ANT_SCALE;
  const lwAntenna = 6 * ANT_SCALE;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / scale;
      const py = (y + 0.5) / scale;
      const out = [0, 0, 0, 0];

      // Wooden background rounded tile
      const bg = roundedRectCoverage(px, py, 0, 0, 512, 512, 112);
      if (bg > 0) {
        const wood = mix(C.woodTop, C.woodBot, clamp01(py / 512));
        blend(out, wood, bg);
        const line = Math.abs(((py + 4) % 84) - 42);
        if (line > 39) blend(out, C.grain, bg * 0.12);
      }

      // Checker mat: 7x7 cells of 48px aligned to the mat origin
      const mat = roundedRectCoverage(px, py, MAT_X, MAT_Y, MAT_SIZE, MAT_SIZE, MAT_R);
      if (mat > 0) {
        const cx = Math.floor((px - MAT_X) / CELL);
        const cy = Math.floor((py - MAT_Y) / CELL);
        const checker = (cx + cy) % 2 === 0 ? C.matA : C.matB;
        blend(out, checker, mat);
        const inner = roundedRectCoverage(px, py, MAT_X + 3, MAT_Y + 3, MAT_SIZE - 6, MAT_SIZE - 6, MAT_R - 3);
        const rim = mat - inner;
        if (rim > 0) blend(out, C.matRim, rim * 0.38);
      }

      // Pixel mandala tiles, one tile per mat cell (44px tile inside a 48px cell)
      for (const [gx, gy, grad] of TILES) {
        const cellX = GRID_X + gx * CELL;
        const cellY = GRID_Y + gy * CELL;
        const tx = cellX + TILE_INSET;
        const ty = cellY + TILE_INSET;
        const outlineCov = roundedRectCoverage(px, py, tx - 1.5, ty - 1.5, TILE + 3, TILE + 3, 11.5);
        if (outlineCov <= 0) continue;
        const tileCov = roundedRectCoverage(px, py, tx, ty, TILE, TILE, 10);
        if (outlineCov > tileCov) blend(out, C.outline, (outlineCov - tileCov) * 0.62);
        if (tileCov > 0) {
          const t = clamp01((px - tx + (py - ty)) / (2 * TILE));
          const col = t < 0.45 ? mix(grad[0], grad[1], t / 0.45) : mix(grad[1], grad[2], (t - 0.45) / 0.55);
          blend(out, col, tileCov);
          const hl = roundedRectCoverage(px, py, tx + 7, ty + 7, 13, 7, 3.5);
          if (hl > 0) blend(out, C.white, hl * tileCov * 0.34);
        }
      }

      // Ant (clipped to the rounded mat)
      if (mat > 0) {
        const A = (cov, rgb, alpha) => blend(out, rgb, cov * (alpha == null ? 1 : alpha) * mat);
        const [lx, ly] = toLocal(px, py);
        for (const seg of LEG_SEGMENTS) {
          const cov = segmentCoverage(px, py, seg[0], seg[1], seg[2], seg[3], lwLeg);
          if (cov > 0) A(cov, C.antDark);
        }
        for (const seg of ANTENNA_SEGMENTS) {
          const cov = segmentCoverage(px, py, seg[0], seg[1], seg[2], seg[3], lwAntenna);
          if (cov > 0) A(cov, C.antDark);
        }
        const bodyParts = [
          [-52, 0, 44, 33, C.antAbdomen],
          [8, 0, 30, 25, C.ant],
          [72, 0, 28, 24, C.ant],
        ];
        for (const [bx, by, brx, bry, col] of bodyParts) {
          const outlineCov = ellipseCoverage(lx, ly, bx, by, brx + 5, bry + 5);
          const fillCov = ellipseCoverage(lx, ly, bx, by, brx, bry);
          if (outlineCov > 0) A(outlineCov, C.antDark);
          if (fillCov > 0) A(fillCov, col);
        }
        const hl1 = ellipseCoverage(lx, ly, -62, -14, 14, 7);
        if (hl1 > 0) A(hl1, C.white, 0.22);
        const hl2 = ellipseCoverage(lx, ly, 62, -16, 7, 4);
        if (hl2 > 0) A(hl2, C.white, 0.22);
        const eye = ellipseCoverage(lx, ly, 82, -8, 4, 4);
        if (eye > 0) A(eye, C.white, 0.65);

        // Crumb cube held in front of the mandibles
        const crumbCx = 112;
        const crumbCy = 0;
        const crumbAngle = (18 * Math.PI) / 180;
        const cdx = lx - crumbCx;
        const cdy = ly - crumbCy;
        const clx = cdx * Math.cos(crumbAngle) - cdy * Math.sin(crumbAngle);
        const cly = cdx * Math.sin(crumbAngle) + cdy * Math.cos(crumbAngle);
        if (Math.abs(clx) < 30 && Math.abs(cly) < 30) {
          const oCov = roundedRectCoverage(clx, cly, -23, -23, 46, 46, 12);
          if (oCov > 0) A(oCov, C.outline, 0.7);
          const fCov = roundedRectCoverage(clx, cly, -20, -20, 40, 40, 10);
          if (fCov > 0) {
            const t = clamp01((clx + cly + 40) / 80);
            const col = t < 0.45 ? mix(C.pink[0], C.pink[1], t / 0.45) : mix(C.pink[1], C.pink[2], (t - 0.45) / 0.55);
            A(fCov, col);
            const hl = roundedRectCoverage(clx, cly, -13, -14, 12, 7, 3);
            if (hl > 0) A(hl, C.white, 0.4);
          }
        }
      }

      const off = (y * size + x) * 4;
      rgba[off] = Math.round(out[0]);
      rgba[off + 1] = Math.round(out[1]);
      rgba[off + 2] = Math.round(out[2]);
      rgba[off + 3] = Math.round(out[3] * 255);
    }
  }
  return rgba;
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const size of [192, 512]) {
  const png = encodePng(size, drawIcon(size));
  const file = path.join(outDir, `icon-${size}.png`);
  fs.writeFileSync(file, png);
  console.log(`wrote ${file} (${png.length} bytes)`);
}
