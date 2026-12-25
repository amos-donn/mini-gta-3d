#!/usr/bin/env node
// make-sb3.mjs - builds mini-gta.sb3, a filled-polygon 3D GTA-style game for Scratch 3.
// No dependencies. Run: node make-sb3.mjs
//
// The generated project contains:
//   Stage  : neon sky backdrop, pen extension, all variables and mesh lists.
//   Pen    : one hidden sprite that updates the game and draws every frame
//            inside "run without screen refresh" custom blocks.
//
// Rendering is done with filled triangles (fast incircle raster filler), flat
// shading, painter-order object sorting, near-plane clipping, backface culling,
// and a camera that avoids buildings. Buildings, cars, people and the beacon
// are all triangle meshes. People and car wheels are animated.

import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT = join(__dirname, 'mini-gta.sb3');

// ---------------------------------------------------------------------------
// 1. Scene settings, colours and building definitions
// ---------------------------------------------------------------------------

const FOCAL = 250;
const PITCH_DEG = 22;
const NEAR = 1.0;
const WORLD_LIMIT = 38;
const LOD2 = 31 * 31;          // buildings closer than 31 units draw mid facade details
const NEAR_LOD2 = 17.5 * 17.5; // buildings closer than 17.5 units draw near-only facade extras
const WHEEL_Y = 0.38;
const WHEEL_FRONT = 1.30;
const WHEEL_REAR = -1.32;
const HUMAN_TRIS_EXPECTED = 68;

const BUILDINGS = [
  { id: 1, name: 'HOTEL', x: 12.5, z: 12.5, w: 9, d: 9, h: 19, style: 'hotel',
    body: '#26356e', roof: '#3f5598', accent: '#ff4f9a', win: '#ffd166',
    facades: [0, 3], sign: 'H', glass: ['#ffe29a', '#76e8ff'], billboard: -1 },
  { id: 2, name: 'TOWER', x: 12.5, z: 27.5, w: 10, d: 10, h: 28, style: 'tower',
    body: '#1d4d68', roof: '#2f7796', accent: '#ffd447', win: '#8cf2ff',
    facades: [0, 3], sign: 'T', glass: ['#a8f0ff', '#ffe29a'], spire: true },
  { id: 3, name: 'ARCADE', x: -12.5, z: 12.5, w: 9, d: 9, h: 20, style: 'arcade',
    body: '#4a2878', roof: '#6438a0', accent: '#54f0ff', win: '#ff8fc7',
    facades: [0, 1], sign: 'A', glass: ['#ff8bc7', '#76efff'], billboard: -1 },
  { id: 4, name: 'METRO', x: -28, z: 12.5, w: 9, d: 9, h: 15, style: 'tower',
    body: '#6b2d5c', roof: '#8f3f7e', accent: '#ffb347', win: '#ffd166',
    facades: [0, 1], sign: 'M', glass: ['#ffe29a', '#ffb86b'] },
  { id: 5, name: 'MARKET', x: 12.5, z: -12.5, w: 10, d: 9, h: 10, style: 'market',
    body: '#1f5a54', roof: '#2b7a71', accent: '#ff6b6b', win: '#ffe08a',
    facades: [2, 3], sign: 'M', glass: ['#ffe08a', '#ffb65c'], billboard: 1 },
  { id: 6, name: 'TOWER', x: 12.5, z: -27.5, w: 10, d: 10, h: 23, style: 'tower',
    body: '#3a2f6e', roof: '#514394', accent: '#54f0ff', win: '#ffcf66',
    facades: [2, 3], sign: 'T', glass: ['#ffd98a', '#9cecff'], spire: true },
  { id: 7, name: 'DINER', x: -12.5, z: -12.5, w: 9, d: 9, h: 11, style: 'diner',
    body: '#7a2b3f', roof: '#9c3a55', accent: '#ffe45e', win: '#ffd27a',
    facades: [1, 2], sign: 'D', glass: ['#ffe6a0', '#ffb86b'] },
  { id: 8, name: 'LOFTS', x: -12.5, z: -27.5, w: 10, d: 10, h: 17, style: 'lofts',
    body: '#214a6b', roof: '#2f6792', accent: '#ff7eb6', win: '#ffd98a',
    facades: [1, 2], sign: 'L', glass: ['#ffdfa0', '#ffc16b'] },
  { id: 9, name: 'GARAGE', x: 28.5, z: -12.5, w: 9, d: 9, h: 8.6, style: 'market',
    body: '#3b3b5c', roof: '#53537a', accent: '#ff9f43', win: '#ffd166',
    facades: [2, 3], sign: 'G', glass: ['#ffd166', '#ffb86b'] },
  { id: 10, name: 'CAFE', x: -28.5, z: -12.5, w: 9, d: 9, h: 9, style: 'diner',
    body: '#5b3a2e', roof: '#7a503f', accent: '#5ff2c8', win: '#ffd9a0',
    facades: [1, 2], sign: 'C', glass: ['#ffe6a0', '#5ff2c8'] }
];

// Delivery stops on the roads. Stop 1 is straight ahead of the start point.
const MARKERS = [
  { x: 0, z: 10 },
  { x: 14, z: 0 },
  { x: -14, z: 0 },
  { x: 0, z: -15 },
  { x: 26, z: 0 },
  { x: 0, z: 25 },
  { x: -26, z: 0 },
  { x: 0, z: -27 }
];

const COLORS = {
  plaza: '#2e2a52',
  road: '#1c1b35',
  curb: '#5d588e',
  yellow: '#ffd447',
  white: '#dfe4ff',
  dark: '#0d1026',
  dimWindow: '#1b2147'
};

const STYLE_GLYPH_BARS = {
  H: [[0.04, 0, 0.26, 1], [0.74, 0, 0.96, 1], [0.26, 0.40, 0.74, 0.60]],
  T: [[0, 0.82, 1, 1], [0.38, 0, 0.62, 1]],
  A: [[0.04, 0, 0.26, 0.86], [0.74, 0, 0.96, 0.86], [0.26, 0.74, 0.74, 0.92], [0.26, 0.30, 0.74, 0.48]],
  M: [[0.04, 0, 0.24, 1], [0.76, 0, 0.96, 1], [0.20, 0.56, 0.42, 0.86], [0.58, 0.56, 0.80, 0.86]],
  D: [[0.04, 0, 0.24, 1], [0.24, 0.82, 0.72, 1], [0.72, 0.14, 0.96, 0.86], [0.24, 0, 0.72, 0.18]],
  L: [[0.04, 0, 0.26, 1], [0.26, 0, 0.94, 0.20]],
  G: [[0.04, 0.10, 0.26, 0.90], [0.26, 0.82, 0.90, 1], [0.26, 0, 0.90, 0.18], [0.68, 0.32, 0.92, 1], [0.42, 0.44, 0.92, 0.60]],
  C: [[0.04, 0.10, 0.26, 0.90], [0.26, 0.82, 0.90, 1], [0.26, 0, 0.90, 0.18]]
};

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function shade(hex, f) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ar = (pa >> 16) & 255, ag = (pa >> 8) & 255, ab = pa & 255;
  const br = (pb >> 16) & 255, bg = (pb >> 8) & 255, bb = pb & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return '#' + [r, g, bl].map(v => v.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// 2. Triangle mesh helpers
// ---------------------------------------------------------------------------

function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vcross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}
function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

// Front faces must appear counter-clockwise on screen, which for this camera
// means cross(b-a, c-a) points against the outward normal. Swap if needed.
function orientTri(a, b, c, n) {
  const cr = vcross(vsub(b, a), vsub(c, a));
  const d = vdot(cr, n);
  return d < 0 ? [a, b, c] : [a, c, b];
}

// World triangles and wall groups.
const WORLD_TRIS = [];   // { a,b,c,color }
const GROUPS = [];       // { start, det, end, nx, nz, px, pz } (1-based triangle indices)

function addWTri(out, a, b, c, color, n) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Bad colour ' + color);
  const [p, q, r] = orientTri(a, b, c, n);
  out.push({ a: p, b: q, c: r, color });
}
function addWQuad(out, p0, p1, p2, p3, color, n) {
  addWTri(out, p0, p1, p2, color, n);
  addWTri(out, p0, p2, p3, color, n);
}
function addGroundRect(out, x0, x1, z0, z1, y, color) {
  addWQuad(out, [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], color, [0, 1, 0]);
}

function addWBox(out, x0, y0, z0, x1, y1, z1, colors) {
  // colors: { top, south, north, east, west } (south = -z, north = +z)
  addWQuad(out, [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], colors.top, [0, 1, 0]);
  addWQuad(out, [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], colors.south, [0, 0, -1]);
  addWQuad(out, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], colors.north, [0, 0, 1]);
  addWQuad(out, [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], colors.east, [1, 0, 0]);
  addWQuad(out, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], colors.west, [-1, 0, 0]);
}

// Wall helpers: walls 0=(-z), 1=(+x), 2=(+z), 3=(-x). u is the fraction
// from -1 to 1 along the wall, left to right when seen from outside.
const WALL_N = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]];
const WALL_SHADE = [1.0, 0.86, 0.62, 0.82];

function wallHalf(b, w) { return (w === 0 || w === 2) ? b.w / 2 : b.d / 2; }
function wallPoint(b, w, u, y, off = 0) {
  if (w === 0) return [b.x + u * b.w / 2, y, b.z - b.d / 2 - off];
  if (w === 1) return [b.x + b.w / 2 + off, y, b.z + u * b.d / 2];
  if (w === 2) return [b.x - u * b.w / 2, y, b.z + b.d / 2 + off];
  return [b.x - b.w / 2 - off, y, b.z - u * b.d / 2];
}
function addWallRect(out, b, w, u0, u1, y0, y1, off, color) {
  addWQuad(out,
    wallPoint(b, w, u0, y0, off), wallPoint(b, w, u1, y0, off),
    wallPoint(b, w, u1, y1, off), wallPoint(b, w, u0, y1, off),
    color, WALL_N[w]);
}

function hash01(b, wall, row, col) {
  let x = (Math.imul(b.id, 73856093) ^ Math.imul(wall + 3, 19349663) ^
           Math.imul(row + 7, 83492791) ^ Math.imul(col + 11, 2654435761)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 2246822519) >>> 0;
  x = (x ^ (x >>> 13)) >>> 0;
  return (x % 1000) / 1000;
}

function pickWindowColor(b, wall, row, col) {
  const r = hash01(b, wall, row, col);
  if (r < 0.13) return COLORS.dimWindow;
  if (b.style === 'arcade') {
    if (r < 0.48) return b.accent;
    if (r < 0.72) return '#ff8fc7';
    if (r < 0.9) return b.win;
    return '#76efff';
  }
  if (r < 0.58) return b.win;
  if (r < 0.76) return '#fff0c2';
  if (r < 0.86) return '#7ee9ff';
  return mixHex(b.accent, '#ffffff', 0.35);
}

function windowRows(b) {
  const avail = b.h - 5.4 - 1.45 - 1.1;
  if (avail < 0.4) return [];
  let rows = Math.floor(avail / 2.9) + 1;
  rows = clamp(rows, 1, 4);
  const step = rows > 1 ? avail / (rows - 1) : 0;
  const out = [];
  for (let r = 0; r < rows; r++) {
    const y0 = 5.4 + r * step;
    out.push({ y0, y1: y0 + 1.45 });
  }
  return out;
}

// Mid-distance windows: one dark curtain-wall strip per wall plus one wide glowing
// pane per row. This looks like a recessed window column and costs only 2 + 2*rows
// triangles instead of 4*rows.
function addWindowRowsMid(out, b, wall) {
  const rows = windowRows(b);
  if (!rows.length) return;
  addWallRect(out, b, wall, -0.72, 0.72, rows[0].y0 - 0.20, rows[rows.length - 1].y1 + 0.20, 0.03, COLORS.dark);
  for (let r = 0; r < rows.length; r++) {
    addWallRect(out, b, wall, -0.63, 0.63, rows[r].y0, rows[r].y1, 0.06, pickWindowColor(b, wall, r, 0));
  }
}

// Near-only window mullions: turn the wide pane into two panes (2 tris per row).
function addWindowRowsNear(out, b, wall) {
  const rows = windowRows(b);
  for (const row of rows) {
    addWallRect(out, b, wall, -0.055, 0.055, row.y0, row.y1, 0.085, COLORS.dark);
  }
}

// Near-only shop shelf and goods drawn over the big storefront window.
function addShopDetails(out, b, wall) {
  addWallRect(out, b, wall, -0.74, 0.12, 0.98, 1.06, 0.105, '#1a1735');
  addWallRect(out, b, wall, -0.58, -0.47, 1.06, 1.58, 0.115, b.accent);
  addWallRect(out, b, wall, -0.35, -0.23, 1.06, 1.44, 0.115, b.glass[1]);
}

// Near-only neon strip on the main facade corner.
function addWallNeon(out, b, wall) {
  addWallRect(out, b, wall, 0.84, 0.90, 5.45, b.h - 0.95, 0.10, mixHex(b.accent, '#ffffff', 0.35));
}

function addStorefront(out, b, wall) {
  const L = wallHalf(b, wall);
  const doorHalf = 0.60 / L;
  const doorU = 0.44;
  // Dark frame with two bright shop windows and a glass door. The dark frame
  // itself forms the door surround, so the door needs no extra backing quad.
  addWallRect(out, b, wall, -0.86, 0.86, 0.20, 3.18, 0.05, '#11122b');
  addWallRect(out, b, wall, -0.80, doorU - doorHalf - 0.10, 0.72, 2.95, 0.07, b.glass[0]);
  addWallRect(out, b, wall, doorU + doorHalf + 0.10, 0.80, 0.72, 2.95, 0.07, b.glass[1]);
  addWallRect(out, b, wall, doorU - doorHalf * 0.55, doorU + doorHalf * 0.55, 1.15, 2.32, 0.11, b.glass[0]);
  // Striped awning.
  const stripe = shade(b.accent, 0.95);
  const stripe2 = mixHex(b.accent, '#fff3d6', 0.45);
  addWallRect(out, b, wall, -0.92, 0.0, 3.14, 3.70, 0.22, stripe);
  addWallRect(out, b, wall, 0.0, 0.92, 3.14, 3.70, 0.22, stripe2);
}

function addFacadeSign(out, b, wall) {
  const L = wallHalf(b, wall);
  const bw = 1.9 / L;
  addWallRect(out, b, wall, -bw, bw, 3.95, 5.15, 0.12, '#140f2a');
  const bars = STYLE_GLYPH_BARS[b.sign] || STYLE_GLYPH_BARS.C;
  for (const [x0, y0, x1, y1] of bars) {
    const u0 = (-0.70 + x0 * 1.40) * bw;
    const u1 = (-0.70 + x1 * 1.40) * bw;
    const yy0 = 4.12 + y0 * 0.86;
    const yy1 = 4.12 + y1 * 0.86;
    addWallRect(out, b, wall, u0, u1, yy0, yy1, 0.16, b.accent);
  }
}

function addRoofBillboard(out, b) {
  const face = b.billboard; // -1 faces -z, +1 faces +z
  const cz = b.z + face * 1.15;
  const y0 = b.h + 1.22, y1 = b.h + 2.60;
  const cx = b.x;
  const hw = 1.9;
  const nFront = face < 0 ? [0, 0, -1] : [0, 0, 1];
  const zFront = cz + face * 0.04;
  const zBack = cz - face * 0.04;
  // Front and back panels.
  addWQuad(out, [cx - hw, y0, zFront], [cx + hw, y0, zFront], [cx + hw, y1, zFront], [cx - hw, y1, zFront], '#120d26', nFront);
  addWQuad(out, [cx - hw, y0, zBack], [cx + hw, y0, zBack], [cx + hw, y1, zBack], [cx - hw, y1, zBack], '#120d26', [-nFront[0], 0, -nFront[2]]);
  const bars = STYLE_GLYPH_BARS[b.sign] || STYLE_GLYPH_BARS.H;
  for (let side = 0; side < 2; side++) {
    const z = side === 0 ? zFront + face * 0.03 : zBack - face * 0.03;
    const n = side === 0 ? nFront : [-nFront[0], 0, -nFront[2]];
    for (const [x0, yy0, x1, yy1] of bars) {
      let ax = cx - 1.45 + x0 * 2.90, bx = cx - 1.45 + x1 * 2.90;
      if (side === 1) { const t = ax; ax = cx - 1.45 + (1 - x1) * 2.90; bx = cx - 1.45 + (1 - x0) * 2.90; }
      const ay0 = y0 + 0.16 + yy0 * 1.06, ay1 = y0 + 0.16 + yy1 * 1.06;
      addWQuad(out, [ax, ay0, z], [bx, ay0, z], [bx, ay1, z], [ax, ay1, z], b.accent, n);
    }
  }
  // Two slim support posts (front and back faces of each post).
  const py1 = y0;
  for (const sx of [-1.25, 1.25]) {
    const px = cx + sx;
    addWQuad(out, [px - 0.09, b.h + 0.10, zFront], [px + 0.09, b.h + 0.10, zFront], [px + 0.09, py1, zFront], [px - 0.09, py1, zFront], '#2a2548', nFront);
    addWQuad(out, [px - 0.09, b.h + 0.10, zBack], [px + 0.09, b.h + 0.10, zBack], [px + 0.09, py1, zBack], [px - 0.09, py1, zBack], '#2a2548', [-nFront[0], 0, -nFront[2]]);
  }
}

function addRoofProps(out, b) {
  // Roof surface.
  const y = b.h + 0.10;
  addWQuad(out, [b.x - b.w / 2, y, b.z - b.d / 2], [b.x + b.w / 2, y, b.z - b.d / 2],
    [b.x + b.w / 2, y, b.z + b.d / 2], [b.x - b.w / 2, y, b.z + b.d / 2], b.roof, [0, 1, 0]);
  // Air-conditioning unit, near the back corner.
  const ax = b.x + b.w * 0.22, az = b.z + b.d * 0.22;
  addWBox(out, ax - 0.78, y, az - 0.60, ax + 0.78, y + 0.95, az + 0.60, {
    top: '#8f8bbd', south: '#5f5b92', north: '#494677', east: '#55518a', west: '#6b679e'
  });
  // Small glowing vent/light for extra detail.
  addWQuad(out, [ax - 0.42, y + 0.42, az + 0.605], [ax + 0.42, y + 0.42, az + 0.605],
    [ax + 0.42, y + 0.72, az + 0.605], [ax - 0.42, y + 0.72, az + 0.605],
    shade(b.accent, 0.85), [0, 0, 1]);
  if (b.spire) {
    const sx = b.x - b.w * 0.18, sz = b.z - b.d * 0.18;
    const baseY = y + 0.05, apexY = b.h + 5.6, midY = b.h + 4.7;
    const r = 0.34;
    const corners = [[sx - r, sz - r], [sx + r, sz - r], [sx + r, sz + r], [sx - r, sz + r]];
    for (let i = 0; i < 4; i++) {
      const p = corners[i], q = corners[(i + 1) % 4];
      const mid = [(p[0] + q[0]) / 2 - sx, 0, (p[1] + q[1]) / 2 - sz];
      addWQuad(out, [p[0], baseY, p[1]], [q[0], baseY, q[1]], [q[0], midY, q[1]], [p[0], midY, p[1]], '#5d5a8c', mid);
      addWTri(out, [p[0], midY, p[1]], [q[0], midY, q[1]], [sx, apexY, sz], b.accent, [mid[0] + 0.001, 0.7, mid[2] + 0.001]);
    }
  }
  if (b.billboard) addRoofBillboard(out, b);
}

function buildWorld() {
  const T = WORLD_TRIS;
  // --- Ground surface details (the plaza base is baked into the backdrop) ---
  addGroundRect(T, -4.6, 4.6, -44, 44, 0.010, COLORS.road);
  addGroundRect(T, -44, 44, -4.6, 4.6, 0.012, COLORS.road);
  // Direction arrows on both approaches and a respray pad in front of the garage.
  const addGroundArrow = (x, z, dir) => {
    // dir +1 points north (+z), -1 points south (-z).
    const s = dir;
    addGroundRect(T, x - 0.14, x + 0.14, z - s * 1.25, z + s * 0.15, 0.052, COLORS.white);
    addWTri(T, [x - 0.46, 0.052, z + s * 0.15], [x + 0.46, 0.052, z + s * 0.15], [x, 0.052, z + s * 1.05], COLORS.white, [0, 1, 0]);
  };
  addGroundArrow(2.25, 12.0, 1);
  addGroundArrow(-2.25, -12.0, -1);
  addGroundArrow(2.25, -22.0, 1);
  addGroundArrow(-2.25, 22.0, -1);
  // Pay 'n' Spray pad: dark teal slab with bright corner stripes.
  addGroundRect(T, 26.7, 30.3, -4.35, -0.85, 0.070, '#123541');
  addGroundRect(T, 26.95, 30.05, -4.20, -3.98, 0.078, '#58f0b0');
  addGroundRect(T, 26.95, 30.05, -1.22, -1.00, 0.078, '#58f0b0');
  addGroundRect(T, 26.95, 27.17, -3.98, -1.22, 0.078, '#2a8f78');
  addGroundRect(T, 29.83, 30.05, -3.98, -1.22, 0.078, '#2a8f78');
  // Curbs around the four corners of the intersection.
  for (const side of [-1, 1]) {
    for (const seg of [[-44, -5.0], [5.0, 44]]) {
      addGroundRect(T, side * 4.6 - (side < 0 ? 0.4 : 0), side * 4.6 + (side > 0 ? 0.4 : 0), seg[0], seg[1], 0.030, COLORS.curb);
      addGroundRect(T, seg[0], seg[1], side * 4.6 - (side < 0 ? 0.4 : 0), side * 4.6 + (side > 0 ? 0.4 : 0), 0.032, COLORS.curb);
    }
  }
  // Double yellow centre lines, split around the intersection.
  for (const cx of [-0.24, 0.24]) {
    addGroundRect(T, cx - 0.075, cx + 0.075, -44, -9.2, 0.045, COLORS.yellow);
    addGroundRect(T, cx - 0.075, cx + 0.075, 9.2, 44, 0.045, COLORS.yellow);
    addGroundRect(T, -44, -9.2, cx - 0.075, cx + 0.075, 0.046, COLORS.yellow);
    addGroundRect(T, 9.2, 44, cx - 0.075, cx + 0.075, 0.046, COLORS.yellow);
  }
  // White lane dashes.
  for (const lane of [-2.3, 2.3]) {
    for (const p of [-24, 24]) {
      addGroundRect(T, lane - 0.09, lane + 0.09, p - 1.25, p + 1.25, 0.050, COLORS.white);
      addGroundRect(T, p - 1.25, p + 1.25, lane - 0.09, lane + 0.09, 0.050, COLORS.white);
    }
  }
  // Zebra crossings on all four sides of the intersection (4 bold stripes each).
  for (const zc of [-6.9, 6.9]) {
    for (const xc of [-3.15, -1.05, 1.05, 3.15]) {
      addGroundRect(T, xc - 0.5, xc + 0.5, zc - 1.25, zc + 1.25, 0.060, COLORS.white);
    }
  }
  for (const xc of [-6.9, 6.9]) {
    for (const zc of [-3.15, -1.05, 1.05, 3.15]) {
      addGroundRect(T, xc - 1.25, xc + 1.25, zc - 0.5, zc + 0.5, 0.060, COLORS.white);
    }
  }
  const groundEnd = T.length;

  // --- Buildings: 4 wall groups + 1 roof/prop group each ---
  for (const b of BUILDINGS) {
    const facadeSet = new Set(b.facades);
    for (let w = 0; w < 4; w++) {
      const grp = { start: T.length + 1, det: 0, near: 0, end: 0, nx: WALL_N[w][0], nz: WALL_N[w][2], px: 0, pz: 0 };
      GROUPS.push(grp);
      const p = wallPoint(b, w, 0, 0, 0);
      grp.px = p[0]; grp.pz = p[2];
      // Shell: main wall, plinth and cornice.
      addWallRect(T, b, w, -1, 1, 0, b.h, 0, shade(b.body, WALL_SHADE[w]));
      addWallRect(T, b, w, -1, 1, 0, 0.55, 0.05, shade(b.body, WALL_SHADE[w] * 0.6));
      addWallRect(T, b, w, -1.03, 1.03, b.h - 0.75, b.h + 0.15, 0.08, shade(b.accent, 0.78 * (0.72 + 0.28 * WALL_SHADE[w])));
      grp.det = T.length + 1;
      // Mid details: wide-pane windows on every wall, storefront/sign on street facades.
      addWindowRowsMid(T, b, w);
      if (facadeSet.has(w)) {
        addStorefront(T, b, w);
        if (w === b.facades[0]) addFacadeSign(T, b, w);
      }
      grp.near = T.length + 1;
      // Near-only extras: window mullions, shop shelf and goods on the main storefront, corner neon.
      addWindowRowsNear(T, b, w);
      if (facadeSet.has(w)) {
        if (w === b.facades[b.facades.length - 1]) addShopDetails(T, b, w);
        if (w === b.facades[0]) addWallNeon(T, b, w);
      }
      grp.end = T.length;
    }
    const roofGrp = { start: T.length + 1, det: 0, near: 0, end: 0, nx: 0, nz: 0, px: b.x, pz: b.z };
    GROUPS.push(roofGrp);
    addRoofProps(T, b);
    roofGrp.det = roofGrp.start;
    roofGrp.near = roofGrp.start; // roof group is never level-of-detail trimmed
    roofGrp.end = T.length;
  }
  return { groundEnd, total: T.length };
}


const WORLD_BUILD = buildWorld();

// ---------------------------------------------------------------------------
// 3. Triangle-built human template (local coordinates, faces +z)
// Template triangle: { a,b,c, slot, part }
// part 0 = torso/head, 1 = left leg, 2 = right leg, 3 = left arm, 4 = right arm
// colour slots: 0 skin, 1 hair, 2 shirt, 3 trousers, 4 shoes, 5 trim, 6 eyes
// ---------------------------------------------------------------------------

function buildHumanTemplate() {
  const tris = [];
  const push = (a, b, c, slot, part, n) => {
    const [p, q, r] = orientTri(a, b, c, n);
    tris.push({ a: p, b: q, c: r, slot, part });
  };
  const quad = (p0, p1, p2, p3, slot, part, n) => {
    push(p0, p1, p2, slot, part, n); push(p0, p2, p3, slot, part, n);
  };
  const S = [0, 0, 1], N = [0, 0, -1], LX = [-1, 0, 0], RX = [1, 0, 0], UP = [0, 1, 0];

  // ----- Legs and shoes -----
  for (const s of [-1, 1]) {
    const part = s < 0 ? 1 : 2;
    const cx = s * 0.155;
    const tw0 = 0.105, td0 = 0.115, yTop = 0.82;
    const tw1 = 0.082, td1 = 0.100, yBot = 0.10;
    const top = {
      fl: [cx - tw0, yTop, td0], fr: [cx + tw0, yTop, td0],
      bl: [cx - tw0, yTop, -td0], br: [cx + tw0, yTop, -td0]
    };
    const bot = {
      fl: [cx - tw1, yBot, td1], fr: [cx + tw1, yBot, td1],
      bl: [cx - tw1, yBot, -td1], br: [cx + tw1, yBot, -td1]
    };
    quad(bot.fl, bot.fr, top.fr, top.fl, 3, part, S);
    quad(bot.bl, bot.br, top.br, top.bl, 3, part, N);
    quad(bot.fl, bot.bl, top.bl, top.fl, 3, part, LX);
    quad(bot.fr, bot.br, top.br, top.fr, 3, part, RX);
    // Shoe: top and toe face.
    const shoeX0 = cx - 0.10, shoeX1 = cx + 0.10;
    quad([shoeX0, 0.145, 0.08], [shoeX1, 0.145, 0.08], [shoeX1, 0.145, 0.38], [shoeX0, 0.145, 0.38], 4, part, UP);
    quad([shoeX0, 0.02, 0.38], [shoeX1, 0.02, 0.38], [shoeX1, 0.155, 0.38], [shoeX0, 0.155, 0.38], 4, part, S);
  }

  // ----- Arms (3 visible sides + hand wedge) -----
  for (const s of [-1, 1]) {
    const part = s < 0 ? 3 : 4;
    const cx = s * 0.405;
    const tw = 0.075, td = 0.09, yTop = 1.36, yBot = 0.86;
    const t = { fl: [cx - tw, yTop, td], fr: [cx + tw, yTop, td], bl: [cx - tw, yTop, -td], br: [cx + tw, yTop, -td] };
    const b = { fl: [cx - tw, yBot, td], fr: [cx + tw, yBot, td], bl: [cx - tw, yBot, -td], br: [cx + tw, yBot, -td] };
    quad(b.fl, b.fr, t.fr, t.fl, 2, part, S);
    quad(b.bl, b.br, t.br, t.bl, 2, part, N);
    if (s < 0) quad(b.fl, b.bl, t.bl, t.fl, 2, part, LX);
    else quad(b.fr, b.br, t.br, t.fr, 2, part, RX);
    // Hand wedge at the bottom of the arm.
    const hx0 = cx - 0.06, hx1 = cx + 0.06;
    push([hx0, yBot + 0.04, td + 0.01], [hx1, yBot + 0.04, td + 0.01], [cx, yBot - 0.11, td + 0.01], 0, part, S);
  }

  // ----- Torso (tapered jacket) -----
  {
    const yB = 0.78, yT = 1.40;
    const wB = 0.25, dB = 0.145, wT = 0.34, dT = 0.185;
    const b = { fl: [-wB, yB, dB], fr: [wB, yB, dB], bl: [-wB, yB, -dB], br: [wB, yB, -dB] };
    const t = { fl: [-wT, yT, dT], fr: [wT, yT, dT], bl: [-wT, yT, -dT], br: [wT, yT, -dT] };
    quad(b.fl, b.fr, t.fr, t.fl, 2, 0, S);
    quad(b.bl, b.br, t.br, t.bl, 2, 0, N);
    quad(b.fl, b.bl, t.bl, t.fl, 2, 0, LX);
    quad(b.fr, b.br, t.br, t.fr, 2, 0, RX);
    quad(t.fl, t.fr, t.br, t.bl, 2, 0, UP);
    // Jacket zipper and chest badge.
    quad([-0.035, 0.84, 0.195], [0.035, 0.84, 0.195], [0.035, 1.34, 0.195], [-0.035, 1.34, 0.195], 5, 0, S);
    quad([0.10, 1.10, 0.205], [0.21, 1.10, 0.205], [0.21, 1.22, 0.205], [0.10, 1.22, 0.205], 5, 0, S);
  }

  // ----- Head, hair and eyes -----
  {
    const x0 = -0.16, x1 = 0.16, y0 = 1.43, y1 = 1.75, z0 = -0.16, z1 = 0.16;
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, S);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], 0, 0, N);
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], 0, 0, LX);
    quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], 0, 0, RX);
    // Hair: top cap, back and fringe.
    quad([-0.17, y1 + 0.012, z0 - 0.01], [0.17, y1 + 0.012, z0 - 0.01], [0.17, y1 + 0.012, z1 + 0.01], [-0.17, y1 + 0.012, z1 + 0.01], 1, 0, UP);
    quad([-0.17, 1.46, z0 - 0.012], [0.17, 1.46, z0 - 0.012], [0.17, 1.765, z0 - 0.012], [-0.17, 1.765, z0 - 0.012], 1, 0, N);
    quad([-0.17, 1.66, z1 + 0.012], [0.17, 1.66, z1 + 0.012], [0.17, 1.765, z1 + 0.012], [-0.17, 1.765, z1 + 0.012], 1, 0, S);
    // Two small eye triangles.
    push([-0.10, 1.58, z1 + 0.014], [-0.04, 1.58, z1 + 0.014], [-0.07, 1.64, z1 + 0.014], 6, 0, S);
    push([0.04, 1.58, z1 + 0.014], [0.10, 1.58, z1 + 0.014], [0.07, 1.64, z1 + 0.014], 6, 0, S);
  }
  return tris;
}

const HUMAN_TEMPLATE = buildHumanTemplate();
if (HUMAN_TEMPLATE.length !== HUMAN_TRIS_EXPECTED) {
  throw new Error(`Human template has ${HUMAN_TEMPLATE.length} triangles, expected ${HUMAN_TRIS_EXPECTED}`);
}

const HUMAN_PALETTES = [
  // 0 skin, 1 hair, 2 shirt, 3 trousers, 4 shoes, 5 trim, 6 eyes
  ['#f0c39a', '#261a3d', '#33d6ff', '#263a7a', '#f5f5ff', '#ffffff', '#141126'], // player
  ['#f6cfa8', '#1c1630', '#ff5d8f', '#2c2a52', '#ffe9d6', '#ffd166', '#16122a'], // pedestrian 1
  ['#c68642', '#22140c', '#7b61ff', '#1a2340', '#eaeaea', '#4df0c0', '#131024'], // pedestrian 2
  ['#ffd7b3', '#b84a2a', '#ffb703', '#24324f', '#2b1b3d', '#ff5d8f', '#1a1230'], // pedestrian 3
  ['#8d5a3c', '#101018', '#2ec4b6', '#3a2f57', '#f2f2f2', '#ff7b54', '#0f0d1c']  // pedestrian 4
];

// ---------------------------------------------------------------------------
// 4. Triangle-built car templates (local coordinates, forward = +z)
// Template triangle: { a,b,c, slot, part }
// part 0 = body, 1 = front-left wheel, 2 = front-right wheel,
// 3 = rear-left wheel, 4 = rear-right wheel
// colour slots: 0 body, 1 dark body, 2 glass, 3 tyre, 4 rim, 5 headlight,
//               6 taillight, 7 accent/stripe, 8 accent2, 9 accent3
// ---------------------------------------------------------------------------

const CAR_PALETTES = [
  // model 1: Comet sports coupe (hot pink)
  ['#ff3d8d', '#b12266', '#101a38', '#11101c', '#f1e9ff', '#fff3b0', '#ff3355', '#ffe45e', '#8a8aa8', '#ffffff'],
  // model 2: Bolt city taxi (teal and yellow)
  ['#19d3c5', '#0f8f8f', '#101b33', '#11101c', '#fff1c9', '#fff3b0', '#ff3355', '#ffd23f', '#0b6e72', '#ffffff'],
  // model 3: police cruiser (white and blue with red/blue light bar)
  ['#eef2ff', '#21356e', '#10152e', '#11101c', '#cbd5ff', '#ffffff', '#ff2e4d', '#2b6bff', '#ff3355', '#36a8ff'],
  // shared Pay 'n' Spray finish (lime green) used after a respray
  ['#7bff4f', '#2f9a36', '#101a38', '#11101c', '#f1e9ff', '#fff3b0', '#ff3355', '#1a1a2e', '#e9ffe1', '#ffffff']
];
const RESPRAY_PAL_OFFSET = (CAR_PALETTES.length - 1) * 10;

function addLocalWing(tris, push, quad, halfW, y0, y1, z0, z1) {
  // Small rear wing: top, back and bottom faces.
  quad([-halfW, y1, z0], [halfW, y1, z0], [halfW, y1, z1], [-halfW, y1, z1], 7, 0, [0, 1, 0]);
  quad([-halfW, y0, z0], [halfW, y0, z0], [halfW, y1, z0], [-halfW, y1, z0], 1, 0, [0, 0, -1]);
  quad([-halfW, y0, z1], [halfW, y0, z1], [halfW, y1, z1], [-halfW, y1, z1], 1, 0, [0, 0, 1]);
}

function buildCarTemplate(kind) {
  // kind: 1 sports coupe, 2 taxi/van, 3 police van
  const tris = [];
  const push = (a, b, c, slot, part, n) => {
    const [p, q, r] = orientTri(a, b, c, n);
    tris.push({ a: p, b: q, c: r, slot, part });
  };
  const quad = (p0, p1, p2, p3, slot, part, n) => {
    push(p0, p1, p2, slot, part, n); push(p0, p2, p3, slot, part, n);
  };
  const S = [0, 0, 1], N = [0, 0, -1], LX = [-1, 0, 0], RX = [1, 0, 0], UP = [0, 1, 0];

  // ----- Wheels: pentagonal prisms with a rotating accent spoke -----
  const wheelSpecs = [
    { x: -0.93, z: WHEEL_FRONT, part: 1, side: -1 },
    { x: 0.93, z: WHEEL_FRONT, part: 2, side: 1 },
    { x: -0.93, z: WHEEL_REAR, part: 3, side: -1 },
    { x: 0.93, z: WHEEL_REAR, part: 4, side: 1 }
  ];
  const wheelR = 0.38, wheelW = 0.25;
  const angs = [90, 18, -54, -126, -198].map(d => d * Math.PI / 180);
  for (const ws of wheelSpecs) {
    const xOut = ws.x + ws.side * wheelW / 2;
    const xIn = ws.x - ws.side * wheelW / 2;
    const ringOut = [], ringIn = [];
    for (const a of angs) {
      const yy = WHEEL_Y + wheelR * Math.sin(a);
      const zz = ws.z + wheelR * Math.cos(a);
      ringOut.push([xOut, yy, zz]);
      ringIn.push([xIn, yy, zz]);
    }
    for (let i = 0; i < angs.length; i++) {
      const j = (i + 1) % angs.length;
      const my = (ringOut[i][1] + ringOut[j][1]) / 2 - WHEEL_Y;
      const mz = (ringOut[i][2] + ringOut[j][2]) / 2 - ws.z;
      quad(ringIn[i], ringIn[j], ringOut[j], ringOut[i], 3, ws.part, [0, my, mz]);
    }
    // Outer rim face (fan from the first vertex).
    for (let i = 1; i < 4; i++) push(ringOut[0], ringOut[i], ringOut[i + 1], 4, ws.part, [ws.side, 0, 0]);
    // Accent spoke wedge, slightly outside the rim.
    const xSp = xOut + ws.side * 0.014;
    const cxSp = [xSp, WHEEL_Y, ws.z];
    const o0 = [xSp, ringOut[0][1], ringOut[0][2]];
    const o1 = [xSp, ringOut[1][1], ringOut[1][2]];
    push(cxSp, o0, o1, 7, ws.part, [ws.side, 0, 0]);
  }

  if (kind === 1) {
    // ----- Comet sports coupe -----
    // Low tapered chassis.
    const rz = -2.10, fz = 2.10;
    const rb = { l: [-0.94, 0.30, rz], r: [0.94, 0.30, rz] };
    const rt = { l: [-0.94, 0.68, rz], r: [0.94, 0.68, rz] };
    const fb = { l: [-0.86, 0.26, fz], r: [0.86, 0.26, fz] };
    const ft = { l: [-0.86, 0.68, fz], r: [0.86, 0.68, fz] };
    quad(rt.l, rt.r, ft.r, ft.l, 0, 0, UP);                       // hood/deck top
    quad(fb.l, fb.r, ft.r, ft.l, 1, 0, S);                         // nose
    quad(rb.l, rb.r, rt.r, rt.l, 1, 0, N);                         // tail
    quad(rb.l, rb.r, fb.r, fb.l, 1, 0, [0, -1, 0]);                 // underside (rarely seen)
    quad(rb.l, rt.l, ft.l, fb.l, 0, 0, LX);                         // left side
    quad(rb.r, rt.r, ft.r, fb.r, 0, 0, RX);                         // right side
    // Side accent stripes.
    for (const s of [-1, 1]) {
      quad([s * 0.952, 0.39, -1.92], [s * 0.945, 0.39, 1.9], [s * 0.93, 0.49, 1.9], [s * 0.952, 0.49, -1.92], 7, 0, [s, 0, 0]);
    }
    // Hood racing stripe.
    quad([-0.18, 0.692, -2.02], [0.18, 0.692, -2.02], [0.18, 0.692, 2.0], [-0.18, 0.692, 2.0], 7, 0, UP);
    // Cabin: glass sides, windshield, rear window and roof.
    const cb = { zr: -1.05, zf: 0.95, x: 0.82, y: 0.68 };
    const cr = { zr: -0.55, zf: 0.42, x: 0.62, y: 1.22 };
    const wb = { bl: [-cb.x, cb.y, cb.zr], br: [cb.x, cb.y, cb.zr], fl: [-cb.x, cb.y, cb.zf], fr: [cb.x, cb.y, cb.zf] };
    const wr = { bl: [-cr.x, cr.y, cr.zr], br: [cr.x, cr.y, cr.zr], fl: [-cr.x, cr.y, cr.zf], fr: [cr.x, cr.y, cr.zf] };
    quad(wb.fl, wb.fr, wr.fr, wr.fl, 2, 0, [0, 0.45, 1]);           // windshield
    quad(wb.bl, wb.br, wr.br, wr.bl, 2, 0, [0, 0.45, -1]);          // rear glass
    quad(wb.fl, wb.bl, wr.bl, wr.fl, 2, 0, LX);                     // left glass
    quad(wb.fr, wb.br, wr.br, wr.fr, 2, 0, RX);                     // right glass
    // B-pillars on the side glass.
    for (const s of [-1, 1]) {
      const xb = s * (cb.x + 0.015), xt = s * (cr.x + 0.015);
      quad([xb, cb.y + 0.02, -0.15], [xb, cb.y + 0.02, 0.05], [xt, cr.y - 0.02, 0.0], [xt, cr.y - 0.02, -0.18], 1, 0, [s, 0, 0]);
    }
    quad(wr.fl, wr.fr, wr.br, wr.bl, 0, 0, UP);                     // roof
    // Spoiler: wing and two supports.
    addLocalWing(tris, push, quad, 0.98, 0.92, 1.02, -2.20, -1.98);
    for (const sx of [-0.60, 0.60]) {
      quad([sx - 0.055, 0.68, -2.06], [sx + 0.055, 0.68, -2.06], [sx + 0.055, 0.95, -2.06], [sx - 0.055, 0.95, -2.06], 1, 0, N);
    }
    // Front splitter, headlights, rear bumper and taillights.
    quad([-0.90, 0.18, 2.115], [0.90, 0.18, 2.115], [0.90, 0.33, 2.115], [-0.90, 0.33, 2.115], 1, 0, S);
    quad([-0.78, 0.48, 2.12], [-0.40, 0.48, 2.12], [-0.40, 0.60, 2.12], [-0.78, 0.60, 2.12], 5, 0, S);
    quad([0.40, 0.48, 2.12], [0.78, 0.48, 2.12], [0.78, 0.60, 2.12], [0.40, 0.60, 2.12], 5, 0, S);
    quad([-0.90, 0.20, -2.115], [0.90, 0.20, -2.115], [0.90, 0.34, -2.115], [-0.90, 0.34, -2.115], 1, 0, N);
    quad([-0.82, 0.50, -2.12], [-0.36, 0.50, -2.12], [-0.36, 0.62, -2.12], [-0.82, 0.62, -2.12], 6, 0, N);
    quad([0.36, 0.50, -2.12], [0.82, 0.50, -2.12], [0.82, 0.62, -2.12], [0.36, 0.62, -2.12], 6, 0, N);
  } else {
    // ----- Bolt taxi / police van (taller, boxy) -----
    const rz = -2.06, fz = 2.06;
    const rb = { l: [-0.98, 0.34, rz], r: [0.98, 0.34, rz] };
    const rt = { l: [-0.98, 0.94, rz], r: [0.98, 0.94, rz] };
    const fb = { l: [-0.95, 0.34, fz], r: [0.95, 0.34, fz] };
    const ft = { l: [-0.94, 0.90, fz], r: [0.94, 0.90, fz] };
    quad(rt.l, rt.r, ft.r, ft.l, 0, 0, UP);
    quad(fb.l, fb.r, ft.r, ft.l, 1, 0, S);
    quad(rb.l, rb.r, rt.r, rt.l, 1, 0, N);
    quad(rb.l, rb.r, fb.r, fb.l, 1, 0, [0, -1, 0]);
    quad(rb.l, rt.l, ft.l, fb.l, 0, 0, LX);
    quad(rb.r, rt.r, ft.r, fb.r, 0, 0, RX);
    // Side checker/stripe band.
    for (const s of [-1, 1]) {
      const x = s * 0.992;
      quad([x, 0.60, -1.92], [x, 0.60, 1.92], [x, 0.76, 1.92], [x, 0.76, -1.92], 7, 0, [s, 0, 0]);
      quad([x + s * 0.006, 0.60, -0.55], [x + s * 0.006, 0.60, 0.35], [x + s * 0.006, 0.76, 0.35], [x + s * 0.006, 0.76, -0.55], 8, 0, [s, 0, 0]);
      quad([x + s * 0.006, 0.60, 0.95], [x + s * 0.006, 0.60, 1.5], [x + s * 0.006, 0.76, 1.5], [x + s * 0.006, 0.76, 0.95], 8, 0, [s, 0, 0]);
    }
    // Tall cabin.
    const cb = { zr: -1.84, zf: 1.26, x: 0.92, y: 0.93 };
    const cr = { zr: -1.72, zf: 0.86, x: 0.84, y: 1.68 };
    const wb = { bl: [-cb.x, cb.y, cb.zr], br: [cb.x, cb.y, cb.zr], fl: [-cb.x, cb.y, cb.zf], fr: [cb.x, cb.y, cb.zf] };
    const wr = { bl: [-cr.x, cr.y, cr.zr], br: [cr.x, cr.y, cr.zr], fl: [-cr.x, cr.y, cr.zf], fr: [cr.x, cr.y, cr.zf] };
    quad(wb.fl, wb.fr, wr.fr, wr.fl, 2, 0, [0, 0.35, 1]);
    quad(wb.bl, wb.br, wr.br, wr.bl, 2, 0, [0, 0.35, -1]);
    quad(wb.fl, wb.bl, wr.bl, wr.fl, 2, 0, LX);
    quad(wb.fr, wb.br, wr.br, wr.fr, 2, 0, RX);
    // Door pillars on both sides.
    for (const s of [-1, 1]) {
      const xb = s * (cb.x + 0.015), xt = s * (cr.x + 0.015);
      quad([xb, cb.y + 0.02, -0.52], [xb, cb.y + 0.02, -0.34], [xt, cr.y - 0.02, -0.40], [xt, cr.y - 0.02, -0.56], 1, 0, [s, 0, 0]);
      quad([xb, cb.y + 0.02, 0.28], [xb, cb.y + 0.02, 0.44], [xt, cr.y - 0.02, 0.34], [xt, cr.y - 0.02, 0.20], 1, 0, [s, 0, 0]);
    }
    quad(wr.fl, wr.fr, wr.br, wr.bl, 0, 0, UP);
    // Roof sign or police light bar.
    if (kind === 2) {
      const x0 = -0.34, x1 = 0.34, z0 = -0.55, z1 = -0.05, y0 = 1.68, y1 = 1.93;
      quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], 7, 0, UP);
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 7, 0, S);
      quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], 8, 0, N);
      quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], 8, 0, LX);
      quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], 8, 0, RX);
    } else {
      const x0 = -0.52, x1 = 0.52, z0 = -0.52, z1 = -0.08, y0 = 1.68, y1 = 1.86;
      // Light bar: red half and blue half, with a dark base.
      quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], 1, 0, N);
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 1, 0, S);
      quad([x0, y1, z0], [0, y1, z0], [0, y1, z1], [x0, y1, z1], 8, 0, UP);
      quad([0, y1, z0], [x1, y1, z0], [x1, y1, z1], [0, y1, z1], 9, 0, UP);
      quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], 8, 0, LX);
      quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], 9, 0, RX);
    }
    // Bumpers, headlights and taillights.
    quad([-0.96, 0.20, 2.075], [0.96, 0.20, 2.075], [0.96, 0.36, 2.075], [-0.96, 0.36, 2.075], 1, 0, S);
    quad([-0.80, 0.62, 2.075], [-0.42, 0.62, 2.075], [-0.42, 0.78, 2.075], [-0.80, 0.78, 2.075], 5, 0, S);
    quad([0.42, 0.62, 2.075], [0.80, 0.62, 2.075], [0.80, 0.78, 2.075], [0.42, 0.78, 2.075], 5, 0, S);
    quad([-0.96, 0.20, -2.075], [0.96, 0.20, -2.075], [0.96, 0.36, -2.075], [-0.96, 0.36, -2.075], 1, 0, N);
    quad([-0.82, 0.60, -2.075], [-0.40, 0.60, -2.075], [-0.40, 0.76, -2.075], [-0.82, 0.76, -2.075], 6, 0, N);
    quad([0.40, 0.60, -2.075], [0.82, 0.60, -2.075], [0.82, 0.76, -2.075], [0.40, 0.76, -2.075], 6, 0, N);
  }
  return tris;
}

const CAR_TEMPLATES = [null, buildCarTemplate(1), buildCarTemplate(2), buildCarTemplate(3)];

// ---------------------------------------------------------------------------
// 5. Beacon template: spinning gold octahedron and a rotating ground star
// { a,b,c, color, part }  part 0 = pad (no bob), part 1 = floating gem
// ---------------------------------------------------------------------------

function buildBeaconTemplate() {
  const tris = [];
  const push = (a, b, c, color, part, n) => {
    const [p, q, r] = orientTri(a, b, c, n);
    tris.push({ a: p, b: q, c: r, color, part });
  };
  // Floating octahedron around y = 2.0..3.2.
  const cy = 2.2, top = [0, 3.25, 0], bot = [0, 1.15, 0];
  const ring = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    ring.push([Math.cos(a) * 0.56, cy, Math.sin(a) * 0.56]);
  }
  for (let i = 0; i < 4; i++) {
    const p = ring[i], q = ring[(i + 1) % 4];
    const mid = [(p[0] + q[0]) / 2, 0, (p[2] + q[2]) / 2];
    push(p, q, top, i % 2 ? '#ffe45e' : '#fff4a8', 1, [mid[0], 0.9, mid[2]]);
    push(p, q, bot, i % 2 ? '#ffc93c' : '#ffe45e', 1, [mid[0], -0.9, mid[2]]);
  }
  // Ground star pad: four rotated diamonds, flat at y=0.08.
  const padY = 0.08;
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2;
    const c = Math.cos(a), s = Math.sin(a);
    const pt = (x, z) => [x * c + z * s, padY, -x * s + z * c];
    const tip = pt(0, 2.3), l = pt(-0.55, 0.55), r = pt(0.55, 0.55), mid = pt(0, -0.4);
    push(tip, l, mid, k % 2 ? '#ffd447' : '#ffe98a', 0, [0, 1, 0]);
    push(tip, r, mid, k % 2 ? '#ffe98a' : '#ffd447', 0, [0, 1, 0]);
  }
  return tris;
}

const BEACON_TEMPLATE = buildBeaconTemplate();

// ---------------------------------------------------------------------------
// 6. Initial dynamic entity data
// ---------------------------------------------------------------------------

const PEDESTRIANS = [
  { x: 6.2, z: -12, yaw: 0, phase: 0 },     // walks north along the east sidewalk
  { x: -6.2, z: 14, yaw: 180, phase: 90 },  // walks south along the west sidewalk
  { x: -15, z: 6.2, yaw: 90, phase: 180 },  // walks east along the north sidewalk
  { x: 18, z: -6.2, yaw: -90, phase: 240 }  // walks west along the south sidewalk
];
const PED_SPEED = 0.052;
// ---------------------------------------------------------------------------
// 7. Variables, lists and monitor layout
// ---------------------------------------------------------------------------

const NB = BUILDINGS.length;
const NPED = PEDESTRIANS.length;
const N_OBJ = NB + 3 + 1 + NPED + 1; // buildings, 3 cars, player, peds, beacon
const HUMAN_COUNT = HUMAN_TEMPLATE.length;
const BEACON_COUNT = BEACON_TEMPLATE.length;
const CAR_COUNT = CAR_TEMPLATES[1].length + CAR_TEMPLATES[2].length + CAR_TEMPLATES[3].length;
const CAR_START = [];
const CAR_END = [];
{
  let n = 1;
  for (let m = 1; m <= 3; m++) {
    CAR_START.push(n);
    n += CAR_TEMPLATES[m].length;
    CAR_END.push(n - 1);
  }
}

function r3(v) { return Math.round(v * 1000) / 1000 + 0; }

const VARIABLE_DEFAULTS = {
  // HUD and gameplay state
  money: 0,
  wanted: 0,
  health: 100,
  message: 'Reach the gold beacon',
  inCar: 0,
  px: 0, pz: -2.2, pyaw: 0, pPhase: 0,
  markerIdx: 1, markerX: 0, markerZ: 10,
  msgTimer: 0, frame: 0, ramCooldown: 0, evadeTimer: 0,

  // Camera and actor values
  actorX: 0, actorZ: -2.2, actorYaw: 0,
  camX: 0, camY: 5.2, camZ: -10.8,
  camSin: 0, camCos: 1,
  pitchSin: Math.sin(PITCH_DEG * Math.PI / 180), pitchCos: Math.cos(PITCH_DEG * Math.PI / 180),
  camBaseDist: 8.6, camBaseH: 5.2, camTry: 8.6, camStep: 0.9142857, camDone: 0, camHit: 0,
  candX: 0, candZ: 0, camSx: 0, camSz: 0, camSegT: 0, camBack: 0,

  // Control and physics helpers
  moveStep: 0, steerStep: 0, speedBefore: 0, newX: 0, newZ: 0, blocked: 0,
  i: 0, j: 0, nearest: 0, nearestD: 0, distA: 0, distB: 0, other: 0,
  vx: 0, vz: 0, vyaw: 0, vSpeed: 0, vSpin: 0,
  carMax: 0, carAccel: 0, carRev: 0, carSteer: 0,
  cxTmp: 0, czTmp: 0, cyTmp: 0, exitDone: 0,
  pdx: 0, pdz: 0, pdist: 0, targetYaw: 0, turnDiff: 0, polMax: 0,

  // Sorting helpers
  k: 0, s: 0, d: 0, best: 0, bestD: 0, tmp: 0,
  vdx: 0, vdz: 0, vFwd: 0, vRgt: 0,

  // Triangle filler and camera rasteriser helpers
  triColor: '#ffffff',
  fSa: 0, fSb: 0, fSc: 0, fPer: 0, fInX: 0, fInY: 0, fInD: 0,
  fVx: 0, fVy: 0, fTmp: 0, fLayer: 0, fCount: 0,
  eAx: 0, eAy: 0, eBx: 0, eBy: 0, eCx: 0, eCy: 0, eArea: 0,
  rAx: 0, rAy: 0, rAz: 0, rBx: 0, rBy: 0, rBz: 0, rCx: 0, rCy: 0, rCz: 0,
  clT: 0, clP1x: 0, clP1y: 0, clP2x: 0, clP2y: 0,
  clN: 0, clN2: 0, clI: 0, clK: 0, clPrevX: 0, clPrevY: 0, clCurX: 0, clCurY: 0, clPrevIn: 0, clCurIn: 0, clT2: 0,

  // World triangle loop
  wIdx: 0, wDx: 0, wDy: 0, wDz: 0, wXc: 0, wZ0: 0,
  wAx: 0, wAy: 0, wAz: 0, wBx: 0, wBy: 0, wBz: 0, wCx: 0, wCy: 0, wCz: 0,

  // Building loop
  bG: 0, bW: 0, bVis: 0,

  // Car renderer
  ccX: 0, ccZ: 0, ccSc: 1, ccSs: 0, ccCs: 1, ccSn: 0, ccPal: 0, cIdx: 0, cTo: 0,
  cPartV: 0, cRc: 1, cRs: 0, cPcy: 0, cPcz: 0, cSlotV: 0, cColI: 0,
  cLx: 0, cLy: 0, cLz: 0, cDy: 0, cDz: 0, cRy: 0, cRz: 0, cWx: 0, cWy: 0, cWz: 0,
  ctDx: 0, ctDy: 0, ctDz: 0, ctX: 0, ctZ0: 0,
  caAx: 0, caAy: 0, caAz: 0, caBx: 0, caBy: 0, caBz: 0, caCx: 0, caCy: 0, caCz: 0,
  caDx: 0, caDy: 0, caDz: 0,

  // Human renderer
  hhSc: 1, hhSs: 0, hhSwing: 0, hhCs: 1, hhSn: 0, hPalBase: 0, hIdx: 0,
  hPartV: 0, hRc: 1, hRs: 0, hPy: 0, hLx: 0, hLy: 0, hLz: 0,
  hDy: 0, hRy: 0, hRz: 0, hWx: 0, hWy: 0, hWz: 0,
  htDx: 0, htDy: 0, htDz: 0, htX: 0, htZ0: 0,
  haAx: 0, haAy: 0, haAz: 0, haBx: 0, haBy: 0, haBz: 0, haCx: 0, haCy: 0, haCz: 0,
  haDx: 0, haDy: 0, haDz: 0,

  // Beacon renderer
  mSc: 1, mSs: 0, mBob: 0, mIdx: 0, mPartV: 0, mLx: 0, mLy: 0, mLz: 0,
  mWx: 0, mWy: 0, mWz: 0, mtDx: 0, mtDy: 0, mtDz: 0, mtX: 0, mtZ0: 0,
  maAx: 0, maAy: 0, maAz: 0, maBx: 0, maBy: 0, maBz: 0, maCx: 0, maCy: 0, maCz: 0,

  // Minimap dots
  mapX: 0, mapY: 0
};

function meshLists(tris) {
  // Returns { x1: [...], ... } numeric coordinate lists and optional extra columns.
  const out = {
    x1: [], y1: [], z1: [], x2: [], y2: [], z2: [], x3: [], y3: [], z3: []
  };
  for (const t of tris) {
    out.x1.push(r3(t.a[0])); out.y1.push(r3(t.a[1])); out.z1.push(r3(t.a[2]));
    out.x2.push(r3(t.b[0])); out.y2.push(r3(t.b[1])); out.z2.push(r3(t.b[2]));
    out.x3.push(r3(t.c[0])); out.y3.push(r3(t.c[1])); out.z3.push(r3(t.c[2]));
  }
  return out;
}

function buildListValues() {
  const H = meshLists(HUMAN_TEMPLATE);
  const cars = [];
  for (let m = 1; m <= 3; m++) cars.push(...CAR_TEMPLATES[m]);
  const C = meshLists(cars);
  const B = meshLists(BEACON_TEMPLATE);
  const W = meshLists(WORLD_TRIS);
  const vals = {
    // collision and stops
    bx: BUILDINGS.map(b => r3(b.x)),
    bz: BUILDINGS.map(b => r3(b.z)),
    bw: BUILDINGS.map(b => r3(b.w)),
    bd: BUILDINGS.map(b => r3(b.d)),
    bCX: BUILDINGS.map(b => r3(b.x)),
    bCZ: BUILDINGS.map(b => r3(b.z)),
    mx: MARKERS.map(m => r3(m.x)),
    mz: MARKERS.map(m => r3(m.z)),

    // world triangles and wall groups
    wX1: W.x1, wY1: W.y1, wZ1: W.z1,
    wX2: W.x2, wY2: W.y2, wZ2: W.z2,
    wX3: W.x3, wY3: W.y3, wZ3: W.z3,
    wCol: WORLD_TRIS.map(t => t.color),
    gStart: GROUPS.map(g => g.start),
    gDet: GROUPS.map(g => g.det),
    gNear: GROUPS.map(g => g.near),
    gEnd: GROUPS.map(g => g.end),
    gNX: GROUPS.map(g => g.nx),
    gNZ: GROUPS.map(g => g.nz),
    gPX: GROUPS.map(g => r3(g.px)),
    gPZ: GROUPS.map(g => r3(g.pz)),

    // human template and palettes
    hX1: H.x1, hY1: H.y1, hZ1: H.z1,
    hX2: H.x2, hY2: H.y2, hZ2: H.z2,
    hX3: H.x3, hY3: H.y3, hZ3: H.z3,
    hSlot: HUMAN_TEMPLATE.map(t => t.slot),
    hPart: HUMAN_TEMPLATE.map(t => t.part),
    hPal: HUMAN_PALETTES.flat(),

    // car templates and palettes
    cX1: C.x1, cY1: C.y1, cZ1: C.z1,
    cX2: C.x2, cY2: C.y2, cZ2: C.z2,
    cX3: C.x3, cY3: C.y3, cZ3: C.z3,
    cSlot: cars.map(t => t.slot),
    cPart: cars.map(t => t.part),
    cPal: CAR_PALETTES.flat(),
    carStart: CAR_START,
    carEnd: CAR_END,

    // beacon template
    mX1: B.x1, mY1: B.y1, mZ1: B.z1,
    mX2: B.x2, mY2: B.y2, mZ2: B.z2,
    mX3: B.x3, mY3: B.y3, mZ3: B.z3,
    mCol: BEACON_TEMPLATE.map(t => t.color),
    mPart: BEACON_TEMPLATE.map(t => t.part),

    // dynamic state (reset on green flag)
    carX: [2.2, -2.2, 0],
    carZ: [-1.2, -1.2, -34],
    carYaw: [0, 0, 0],
    carSpeed: [0, 0, 0],
    carSpin: [0, 0, 0],
    carPaint: [0, 0, 0],
    pX: PEDESTRIANS.map(p => r3(p.x)),
    pZ: PEDESTRIANS.map(p => r3(p.z)),
    pYaw: PEDESTRIANS.map(p => r3(p.yaw)),
    pPhase: PEDESTRIANS.map(p => r3(p.phase)),
    objDist: new Array(N_OBJ).fill(0),
    sortIdx: Array.from({ length: N_OBJ }, (_, i) => i + 1),

    // screen-space 2D clipper polygon buffers
    clX: [0, 0, 0], clY: [0, 0, 0], clX2: [0, 0, 0], clY2: [0, 0, 0]
  };
  return vals;
}

const LIST_VALUES = buildListValues();
if (LIST_VALUES.wX1.length !== WORLD_TRIS.length) throw new Error('World coordinate list mismatch');
if (LIST_VALUES.cX1.length !== CAR_COUNT) throw new Error('Car coordinate list mismatch');

const VARS = {}; // name -> { id, name, initial }
for (const [name, initial] of Object.entries(VARIABLE_DEFAULTS)) {
  VARS[name] = { id: 'var_' + name, name, initial };
}
const LISTS = {}; // name -> { id, name, value }
for (const [name, value] of Object.entries(LIST_VALUES)) {
  LISTS[name] = { id: 'list_' + name, name, value };
}

function makeMonitor(name, x, y) {
  return {
    id: VARS[name].id,
    mode: 'default',
    opcode: 'data_variable',
    params: { VARIABLE: name },
    spriteName: null,
    value: VARS[name].initial,
    width: 0,
    height: 0,
    x,
    y,
    visible: true,
    sliderMin: 0,
    sliderMax: 100,
    isDiscrete: true
  };
}

const MONITORS = [
  makeMonitor('money', 8, 6),
  makeMonitor('health', 8, 32),
  makeMonitor('wanted', 412, 6),
  makeMonitor('message', 104, 330)
];

// ---------------------------------------------------------------------------
// 8. Tiny AST for Scratch blocks
// ---------------------------------------------------------------------------

const lit = value => ({ lit: value });
const V = name => ({ variable: name });
const expr = (opcode, inputs = {}, fields = {}) => ({ opcode, inputs, fields });
const stmt = (opcode, inputs = {}, fields = {}) => ({ opcode, inputs, fields });

const BOOLEAN_OPS = new Set([
  'operator_equals', 'operator_lt', 'operator_gt',
  'operator_and', 'operator_or', 'operator_not',
  'sensing_keypressed'
]);

const add = (a, b) => expr('operator_add', { NUM1: a, NUM2: b });
const sub = (a, b) => expr('operator_subtract', { NUM1: a, NUM2: b });
const mul = (a, b) => expr('operator_multiply', { NUM1: a, NUM2: b });
const div = (a, b) => expr('operator_divide', { NUM1: a, NUM2: b });
const mod = (a, b) => expr('operator_mod', { NUM1: a, NUM2: b });
const eq = (a, b) => expr('operator_equals', { OPERAND1: a, OPERAND2: b });
const lt = (a, b) => expr('operator_lt', { OPERAND1: a, OPERAND2: b });
const gt = (a, b) => expr('operator_gt', { OPERAND1: a, OPERAND2: b });
const and = (a, b) => expr('operator_and', { OPERAND1: a, OPERAND2: b });
const or = (a, b) => expr('operator_or', { OPERAND1: a, OPERAND2: b });
const not = a => expr('operator_not', { OPERAND: a });
const andAll = (...xs) => xs.slice(1).reduce((a, b) => and(a, b), xs[0]);
const orAll = (...xs) => xs.slice(1).reduce((a, b) => or(a, b), xs[0]);
const mathOp = (op, a) => expr('operator_mathop', { NUM: a }, { OPERATOR: [op, null] });
const sinOf = a => mathOp('sin', a);
const cosOf = a => mathOp('cos', a);
const sqrtOf = a => mathOp('sqrt', a);
const absOf = a => mathOp('abs', a);
const atanOf = a => mathOp('atan', a);
const lnOf = a => mathOp('ln', a);
const ceilOf = a => mathOp('ceiling', a);
const keyPressed = key => expr('sensing_keypressed', { KEY_OPTION: { keyOption: key } });
const itemOf = (listName, index) => expr('data_itemoflist', { INDEX: index }, { LIST: listField(listName) });
const argRep = name => expr('argument_reporter_string_number', {}, { VALUE: [name, null] });

const setV = (name, value) => stmt('data_setvariableto', { VALUE: value }, { VARIABLE: varField(name) });
const changeV = (name, value) => stmt('data_changevariableby', { VALUE: value }, { VARIABLE: varField(name) });
const setList = (listName, index, value) => stmt('data_replaceitemoflist', { INDEX: index, ITEM: value }, { LIST: listField(listName) });
const addToList = (listName, value) => stmt('data_addtolist', { ITEM: value }, { LIST: listField(listName) });
const deleteAllList = listName => stmt('data_deletealloflist', {}, { LIST: listField(listName) });
const ifThen = (condition, body) => stmt('control_if', { CONDITION: condition, SUBSTACK: body });
const ifElse = (condition, body, elseBody) => stmt('control_if_else', { CONDITION: condition, SUBSTACK: body, SUBSTACK2: elseBody });
const repeat = (times, body) => stmt('control_repeat', { TIMES: times, SUBSTACK: body });
const forever = body => stmt('control_forever', { SUBSTACK: body });
const gotoXY = (x, y) => stmt('motion_gotoxy', { X: x, Y: y });
const setPenColor = color => stmt('pen_setPenColorToColor', { COLOR: color });
const setPenSize = size => stmt('pen_setPenSizeTo', { SIZE: size });
const penUpS = () => stmt('pen_penUp');
const penDownS = () => stmt('pen_penDown');
const penClearS = () => stmt('pen_clear');

function varField(name) {
  if (!VARS[name]) throw new Error(`Unknown variable: ${name}`);
  return [VARS[name].name, VARS[name].id];
}
function listField(name) {
  if (!LISTS[name]) throw new Error(`Unknown list: ${name}`);
  return [LISTS[name].name, LISTS[name].id];
}

// ---------------------------------------------------------------------------
// 9. Scratch 3 block compiler with strict parent/next links
// ---------------------------------------------------------------------------

const NUMERIC_SLOTS = new Set([
  'motion_gotoxy.X', 'motion_gotoxy.Y',
  'operator_add.NUM1', 'operator_add.NUM2',
  'operator_subtract.NUM1', 'operator_subtract.NUM2',
  'operator_multiply.NUM1', 'operator_multiply.NUM2',
  'operator_divide.NUM1', 'operator_divide.NUM2',
  'operator_mod.NUM1', 'operator_mod.NUM2',
  'operator_mathop.NUM', 'operator_round.NUM',
  'pen_setPenSizeTo.SIZE',
  'data_changevariableby.VALUE',
  'data_itemoflist.INDEX',
  'data_replaceitemoflist.INDEX',
  'data_addtolist.ITEM'
]);

function slotShadow(opcode, inputName) {
  const key = `${opcode}.${inputName}`;
  if (key === 'control_repeat.TIMES') return { type: 6, value: '10' }; // whole number
  if (key === 'pen_setPenColorToColor.COLOR') return { type: 9, value: '#000000' }; // colour picker
  if (NUMERIC_SLOTS.has(key)) return { type: 4, value: '0' }; // number
  return { type: 10, value: '' }; // text / fallback
}

class Compiler {
  constructor() {
    this.blocks = {};
    this.counter = 0;
    this.procs = [];
  }

  newId(prefix = 'b') {
    this.counter += 1;
    return `${prefix}${String(this.counter).padStart(4, '0')}`;
  }

  baseBlock(id, opcode, parent, { shadow = false, topLevel = false, x = 0, y = 0, mutation = null } = {}) {
    const block = {
      opcode,
      next: null,
      parent,
      inputs: {},
      fields: {},
      shadow,
      topLevel
    };
    if (topLevel) {
      block.x = x;
      block.y = y;
    }
    if (mutation) block.mutation = mutation;
    this.blocks[id] = block;
    return block;
  }

  addHat(opcode, { x, y, fields = {} }) {
    const id = this.newId('hat');
    const block = this.baseBlock(id, opcode, null, { topLevel: true, x, y });
    for (const [name, value] of Object.entries(fields)) block.fields[name] = value;
    return id;
  }

  compileStack(stack, parentId) {
    let first = null;
    let previous = null;
    for (const node of stack) {
      if (!node) continue;
      const id = this.newId();
      const block = this.baseBlock(id, node.opcode, previous || parentId);
      if (previous) this.blocks[previous].next = id;
      else first = id;
      this.fillBlock(id, block, node);
      previous = id;
    }
    return first;
  }

  fillBlock(id, block, node) {
    if (node.mutation) block.mutation = node.mutation;
    for (const [name, value] of Object.entries(node.fields || {})) {
      block.fields[name] = value;
    }
    for (const [name, value] of Object.entries(node.inputs || {})) {
      const spec = this.compileInput(id, node.opcode, name, value);
      if (spec) block.inputs[name] = spec;
    }
  }

  compileInput(parentId, parentOpcode, inputName, value) {
    if (Array.isArray(value)) {
      const first = this.compileStack(value, parentId);
      return first ? [2, first] : null;
    }

    const shadow = slotShadow(parentOpcode, inputName);

    if (value && value.keyOption) {
      const keyId = this.newId('key');
      const keyBlock = this.baseBlock(keyId, 'sensing_keyoptions', parentId, { shadow: true });
      keyBlock.fields.KEY_OPTION = [value.keyOption, null];
      return [1, keyId];
    }

    if (value && value.variable) {
      const v = VARS[value.variable];
      if (!v) throw new Error(`Unknown variable: ${value.variable}`);
      return [3, [12, v.name, v.id], [shadow.type, shadow.value]];
    }

    if (value && value.lit !== undefined) {
      return [1, [shadow.type, String(value.lit)]];
    }

    if (value && value.opcode) {
      const id = this.compileExpression(value, parentId);
      if (BOOLEAN_OPS.has(value.opcode)) return [2, id];
      return [3, id, [shadow.type, shadow.value]];
    }

    throw new Error(`Cannot compile input ${parentOpcode}.${inputName}`);
  }

  compileExpression(node, parentId) {
    const id = this.newId();
    const block = this.baseBlock(id, node.opcode, parentId);
    this.fillBlock(id, block, node);
    return id;
  }

  defineProcedure({ proccode, args, x, y }) {
    const defId = this.newId('def');
    const protoId = this.newId('proto');
    const def = this.baseBlock(defId, 'procedures_definition', null, { topLevel: true, x, y });
    def.inputs.custom_block = [1, protoId];

    const proto = this.baseBlock(protoId, 'procedures_prototype', defId, { shadow: true });
    for (const arg of args) {
      const reporterId = this.newId('argshadow');
      const reporter = this.baseBlock(reporterId, 'argument_reporter_string_number', protoId, { shadow: true });
      reporter.fields.VALUE = [arg.name, null];
      proto.inputs[arg.id] = [1, reporterId];
    }
    proto.mutation = {
      tagName: 'mutation',
      children: [],
      proccode,
      argumentids: JSON.stringify(args.map(a => a.id)),
      argumentnames: JSON.stringify(args.map(a => a.name)),
      argumentdefaults: JSON.stringify(args.map(() => '')),
      warp: 'true'
    };
    const proc = {
      defId, protoId, proccode, args,
      byName: Object.fromEntries(args.map(a => [a.name, a]))
    };
    this.procs.push(proc);
    return proc;
  }
}

function callProc(proc, values) {
  const inputs = {};
  for (const arg of proc.args) {
    if (!(arg.name in values)) throw new Error(`Missing argument ${arg.name} for ${proc.proccode}`);
    inputs[arg.id] = values[arg.name];
  }
  return {
    opcode: 'procedures_call',
    inputs,
    fields: {},
    mutation: {
      tagName: 'mutation',
      children: [],
      proccode: proc.proccode,
      argumentids: JSON.stringify(proc.args.map(a => a.id)),
      warp: 'true'
    }
  };
}
// ---------------------------------------------------------------------------
// 10. Renderer procedures (all warp / run without screen refresh)
// ---------------------------------------------------------------------------

const PLAYER_R = 0.62;
const CAR_R = 1.24;
// Screen-space clipping box (Scratch stage is x -240..240, y -180..180).
const CLIP_L = -258, CLIP_R = 258, CLIP_B = -198, CLIP_T = 198;
const ENTER_R2 = 16;          // 4.0^2, car entry radius
const MARKER_R2 = 6.76;       // 2.6^2, delivery radius
const HORIZON_GROUND_TOP = 104;

const fillTriArgs = [
  { id: 'ft_x1', name: 'x1' }, { id: 'ft_y1', name: 'y1' },
  { id: 'ft_x2', name: 'x2' }, { id: 'ft_y2', name: 'y2' },
  { id: 'ft_x3', name: 'x3' }, { id: 'ft_y3', name: 'y3' },
  { id: 'ft_colour', name: 'colour' }
];
const rasterArgs = [
  { id: 'ra_ax', name: 'ax' }, { id: 'ra_ay', name: 'ay' }, { id: 'ra_az', name: 'az' },
  { id: 'ra_bx', name: 'bx' }, { id: 'ra_by', name: 'by' }, { id: 'ra_bz', name: 'bz' },
  { id: 'ra_cx', name: 'cx' }, { id: 'ra_cy', name: 'cy' }, { id: 'ra_cz', name: 'cz' },
  { id: 'ra_colour', name: 'colour' }
];
const clipTriArgs = [
  { id: 'cf_ax', name: 'ax' }, { id: 'cf_ay', name: 'ay' },
  { id: 'cf_bx', name: 'bx' }, { id: 'cf_by', name: 'by' },
  { id: 'cf_cx', name: 'cx' }, { id: 'cf_cy', name: 'cy' },
  { id: 'cf_colour', name: 'colour' }
];
const worldArgs = [{ id: 'dw_from', name: 'fromI' }, { id: 'dw_to', name: 'toI' }];
const buildingArgs = [{ id: 'db_index', name: 'bIndex' }];
const carArgs = [{ id: 'dc_model', name: 'model' }];
const humanArgs = [
  { id: 'dh_px', name: 'hpx' }, { id: 'dh_pz', name: 'hpz' },
  { id: 'dh_yaw', name: 'hyaw' }, { id: 'dh_phase', name: 'hphase' },
  { id: 'dh_pal', name: 'hpal' }
];

function sqExpr(a) { return mul(a, a); }

function fillTriBody() {
  const X1 = argRep('x1'), Y1 = argRep('y1');
  const X2 = argRep('x2'), Y2 = argRep('y2');
  const X3 = argRep('x3'), Y3 = argRep('y3');
  const side = (xa, ya, xb, yb) => sqrtOf(add(sqExpr(sub(xa, xb)), sqExpr(sub(ya, yb))));
  const layerPos = (X, Y) => [
    gotoXY(add(X, mul(V('fLayer'), sub(V('fInX'), X))), add(Y, mul(V('fLayer'), sub(V('fInY'), Y))))
  ];
  const inDExpr = sqrtOf(div(
    mul(mul(sub(add(V('fSc'), V('fSb')), V('fSa')), sub(add(V('fSa'), V('fSc')), V('fSb'))),
        sub(V('fPer'), mul(lit(2), V('fSc')))),
    V('fPer')
  ));
  return [
    setV('fSa', side(X2, Y2, X3, Y3)),
    setV('fSb', side(X3, Y3, X1, Y1)),
    setV('fSc', side(X1, Y1, X2, Y2)),
    setV('fPer', add(V('fSa'), add(V('fSb'), V('fSc')))),
    ifThen(gt(V('fPer'), lit(0.001)), [
      setV('fInX', div(add(add(mul(V('fSa'), X1), mul(V('fSb'), X2)), mul(V('fSc'), X3)), V('fPer'))),
      setV('fInY', div(add(add(mul(V('fSa'), Y1), mul(V('fSb'), Y2)), mul(V('fSc'), Y3)), V('fPer'))),
      setV('fInD', inDExpr),
      ifThen(gt(V('fInD'), lit(0.05)), [
        // Pick the vertex opposite the shortest side to get the best scaling ratio.
        ifElse(and(lt(V('fSa'), V('fSb')), lt(V('fSa'), V('fSc'))), [
          setV('fVx', X1), setV('fVy', Y1)
        ], [
          ifElse(lt(V('fSb'), V('fSc')), [
            setV('fVx', X2), setV('fVy', Y2)
          ], [
            setV('fVx', X3), setV('fVy', Y3)
          ])
        ]),
        setV('fTmp', sqrtOf(add(sqExpr(sub(V('fVx'), V('fInX'))), sqExpr(sub(V('fVy'), V('fInY')))))),
        ifThen(lt(V('fTmp'), lit(0.001)), [setV('fTmp', lit(0.001))]),
        setV('fTmp', sub(lit(0.5), div(V('fInD'), mul(lit(4), V('fTmp'))))),
        ifThen(lt(V('fTmp'), lit(0.18)), [setV('fTmp', lit(0.18))]),
        ifThen(gt(V('fTmp'), lit(0.75)), [setV('fTmp', lit(0.75))]),
        setV('fCount', ceilOf(div(lnOf(div(lit(3.0), V('fInD'))), lnOf(V('fTmp'))))),
        setPenColor(argRep('colour')),
        setPenSize(V('fInD')),
        penUpS(),
        gotoXY(V('fInX'), V('fInY')),
        penDownS(),
        setV('fLayer', V('fTmp')),
        ifThen(gt(V('fCount'), lit(0)), [
          repeat(V('fCount'), [
            setPenSize(mul(V('fLayer'), V('fInD'))),
            ...layerPos(X1, Y1),
            ...layerPos(X2, Y2),
            ...layerPos(X3, Y3),
            ...layerPos(X1, Y1),
            setV('fLayer', mul(V('fLayer'), V('fTmp')))
          ])
        ]),
        setPenSize(lit(3.0)),
        gotoXY(X1, Y1),
        gotoXY(X2, Y2),
        gotoXY(X3, Y3),
        gotoXY(X1, Y1),
        penUpS()
      ])
    ])
  ];
}

function clipPoint(P, Q, targetX, targetY) {
  // Intersection of edge P-Q with the near plane z = NEAR.
  return [
    setV('clT', div(sub(V('r' + P + 'z'), lit(NEAR)), sub(V('r' + P + 'z'), V('r' + Q + 'z')))),
    setV(targetX, add(V('r' + P + 'x'), mul(sub(V('r' + Q + 'x'), V('r' + P + 'x')), V('clT')))),
    setV(targetY, add(V('r' + P + 'y'), mul(sub(V('r' + Q + 'y'), V('r' + P + 'y')), V('clT'))))
  ];
}
function rasterTriBody() {
  const front = name => gt(V('r' + name + 'z'), lit(NEAR));
  const behind = name => not(gt(V('r' + name + 'z'), lit(NEAR)));
  // Project and fill inline (the near plane is z = 1, so clipped points skip the divide).
  const emit = (a, b, c) => {
    const projX = p => p.flat ? mul(p.x, lit(FOCAL)) : div(mul(p.x, lit(FOCAL)), p.z);
    const projY = p => p.flat ? mul(p.y, lit(FOCAL)) : div(mul(p.y, lit(FOCAL)), p.z);
    // Keep every pen stroke on or near the stage: clip large projected triangles
    // to a screen-space box before filling. This also caps pen sizes.
    const inBox = (val, bound, keepGreater) => keepGreater
      ? not(lt(val, lit(bound)))
      : not(gt(val, lit(bound)));
    const allInside = andAll(
      inBox(V('eAx'), CLIP_L, true), inBox(V('eAx'), CLIP_R, false),
      inBox(V('eAy'), CLIP_B, true), inBox(V('eAy'), CLIP_T, false),
      inBox(V('eBx'), CLIP_L, true), inBox(V('eBx'), CLIP_R, false),
      inBox(V('eBy'), CLIP_B, true), inBox(V('eBy'), CLIP_T, false),
      inBox(V('eCx'), CLIP_L, true), inBox(V('eCx'), CLIP_R, false),
      inBox(V('eCy'), CLIP_B, true), inBox(V('eCy'), CLIP_T, false)
    );
    const allOutside = orAll(
      andAll(lt(V('eAx'), lit(CLIP_L)), lt(V('eBx'), lit(CLIP_L)), lt(V('eCx'), lit(CLIP_L))),
      andAll(gt(V('eAx'), lit(CLIP_R)), gt(V('eBx'), lit(CLIP_R)), gt(V('eCx'), lit(CLIP_R))),
      andAll(lt(V('eAy'), lit(CLIP_B)), lt(V('eBy'), lit(CLIP_B)), lt(V('eCy'), lit(CLIP_B))),
      andAll(gt(V('eAy'), lit(CLIP_T)), gt(V('eBy'), lit(CLIP_T)), gt(V('eCy'), lit(CLIP_T)))
    );
    return [
      setV('eAx', projX(a)), setV('eAy', projY(a)),
      setV('eBx', projX(b)), setV('eBy', projY(b)),
      setV('eCx', projX(c)), setV('eCy', projY(c)),
      setV('eArea', sub(
        mul(sub(V('eBx'), V('eAx')), sub(V('eCy'), V('eAy'))),
        mul(sub(V('eBy'), V('eAy')), sub(V('eCx'), V('eAx')))
      )),
      ifThen(gt(V('eArea'), lit(0.35)), [
        ifElse(allInside, [
          callProc(FILL_TRI, {
            x1: V('eAx'), y1: V('eAy'), x2: V('eBx'), y2: V('eBy'),
            x3: V('eCx'), y3: V('eCy'), colour: V('triColor')
          })
        ], [
          ifThen(not(allOutside), [
            callProc(CLIP_FILL, {
              ax: V('eAx'), ay: V('eAy'), bx: V('eBx'), by: V('eBy'),
              cx: V('eCx'), cy: V('eCy'), colour: V('triColor')
            })
          ])
        ])
      ])
    ];
  };
  const G = name => ({ x: V('r' + name + 'x'), y: V('r' + name + 'y'), z: V('r' + name + 'z'), flat: false });
  const P1 = () => ({ x: V('clP1x'), y: V('clP1y'), flat: true });
  const P2 = () => ({ x: V('clP2x'), y: V('clP2y'), flat: true });
  const copyArgs = [];
  for (const key of ['Ax', 'Ay', 'Az', 'Bx', 'By', 'Bz', 'Cx', 'Cy', 'Cz']) {
    copyArgs.push(setV('r' + key, argRep(key.toLowerCase())));
  }

  const caseBody = {
    // A behind, B and C in front
    c1: [
      ...clipPoint('A', 'B', 'clP1x', 'clP1y'),
      ...clipPoint('C', 'A', 'clP2x', 'clP2y'),
      ...emit(P1(), G('B'), G('C')),
      ...emit(P1(), G('C'), P2())
    ],
    // B behind, C and A in front
    c2: [
      ...clipPoint('A', 'B', 'clP1x', 'clP1y'),
      ...clipPoint('B', 'C', 'clP2x', 'clP2y'),
      ...emit(G('A'), P1(), P2()),
      ...emit(G('A'), P2(), G('C'))
    ],
    // C behind, A and B in front
    c3: [
      ...clipPoint('B', 'C', 'clP1x', 'clP1y'),
      ...clipPoint('C', 'A', 'clP2x', 'clP2y'),
      ...emit(G('A'), G('B'), P1()),
      ...emit(G('A'), P1(), P2())
    ],
    // A and B behind, C in front
    c4: [
      ...clipPoint('B', 'C', 'clP1x', 'clP1y'),
      ...clipPoint('C', 'A', 'clP2x', 'clP2y'),
      ...emit(P1(), G('C'), P2())
    ],
    // B and C behind, A in front
    c5: [
      ...clipPoint('A', 'B', 'clP1x', 'clP1y'),
      ...clipPoint('C', 'A', 'clP2x', 'clP2y'),
      ...emit(G('A'), P1(), P2())
    ],
    // C and A behind, B in front
    c6: [
      ...clipPoint('B', 'C', 'clP1x', 'clP1y'),
      ...clipPoint('A', 'B', 'clP2x', 'clP2y'),
      ...emit(P2(), G('B'), P1())
    ]
  };

  const clipTree = ifElse(behind('A'), [
    ifElse(behind('B'), [
      ifThen(front('C'), caseBody.c4)
    ], [
      ifElse(behind('C'), caseBody.c6, caseBody.c1)
    ])
  ], [
    ifElse(behind('B'), [
      ifElse(behind('C'), caseBody.c5, caseBody.c2)
    ], [
      ifThen(behind('C'), caseBody.c3)
    ])
  ]);

  return [
    setV('triColor', argRep('colour')),
    ...copyArgs,
    ifElse(andAll(front('A'), front('B'), front('C')), [
      ...emit(G('A'), G('B'), G('C'))
    ], [
      ifThen(orAll(front('A'), front('B'), front('C')), [clipTree])
    ])
  ];
}

function clipTriBody() {
  // Sutherland-Hodgman clipper against the screen box, then a triangle fan fill.
  const curX = i => itemOf('clX', V(i));
  const curY = i => itemOf('clY', V(i));
  const outX = i => itemOf('clX2', V(i));
  const outY = i => itemOf('clY2', V(i));
  const passes = [];
  const addPass = (axis, bound, keepGreater) => {
    const inside = (xExpr, yExpr) => {
      const value = axis === 'x' ? xExpr : yExpr;
      return keepGreater ? not(lt(value, lit(bound))) : not(gt(value, lit(bound)));
    };
    const intersection = axis === 'x' ? [
      setV('clT2', div(sub(lit(bound), V('clPrevX')), sub(V('clCurX'), V('clPrevX')))),
      addToList('clX2', lit(bound)),
      addToList('clY2', add(V('clPrevY'), mul(sub(V('clCurY'), V('clPrevY')), V('clT2'))))
    ] : [
      setV('clT2', div(sub(lit(bound), V('clPrevY')), sub(V('clCurY'), V('clPrevY')))),
      addToList('clX2', add(V('clPrevX'), mul(sub(V('clCurX'), V('clPrevX')), V('clT2')))),
      addToList('clY2', lit(bound))
    ];
    passes.push(
      deleteAllList('clX2'), deleteAllList('clY2'),
      setV('clN2', lit(0)),
      setV('clI', lit(1)),
      setV('clPrevX', curX('clN')),
      setV('clPrevY', curY('clN')),
      setV('clPrevIn', lit(0)),
      ifThen(inside(V('clPrevX'), V('clPrevY')), [setV('clPrevIn', lit(1))]),
      repeat(V('clN'), [
        setV('clCurX', curX('clI')),
        setV('clCurY', curY('clI')),
        setV('clCurIn', lit(0)),
        ifThen(inside(V('clCurX'), V('clCurY')), [setV('clCurIn', lit(1))]),
        ifThen(not(eq(V('clCurIn'), V('clPrevIn'))), [
          ...intersection,
          changeV('clN2', lit(1))
        ]),
        ifThen(eq(V('clCurIn'), lit(1)), [
          addToList('clX2', V('clCurX')),
          addToList('clY2', V('clCurY')),
          changeV('clN2', lit(1))
        ]),
        setV('clPrevX', V('clCurX')),
        setV('clPrevY', V('clCurY')),
        setV('clPrevIn', V('clCurIn')),
        changeV('clI', lit(1))
      ]),
      deleteAllList('clX'), deleteAllList('clY'),
      setV('clK', lit(1)),
      repeat(V('clN2'), [
        addToList('clX', outX('clK')),
        addToList('clY', outY('clK')),
        changeV('clK', lit(1))
      ]),
      setV('clN', V('clN2'))
    );
  };
  addPass('x', CLIP_L, true);
  addPass('x', CLIP_R, false);
  addPass('y', CLIP_B, true);
  addPass('y', CLIP_T, false);
  const fanTri = (x1, y1, x2, y2, x3, y3) => callProc(FILL_TRI, {
    x1, y1, x2, y2, x3, y3, colour: argRep('colour')
  });
  return [
    deleteAllList('clX'), deleteAllList('clY'),
    addToList('clX', argRep('ax')), addToList('clY', argRep('ay')),
    addToList('clX', argRep('bx')), addToList('clY', argRep('by')),
    addToList('clX', argRep('cx')), addToList('clY', argRep('cy')),
    setV('clN', lit(3)),
    ...passes,
    ifThen(gt(V('clN'), lit(2)), [
      setV('clK', lit(2)),
      repeat(sub(V('clN'), lit(2)), [
        fanTri(
          itemOf('clX', lit(1)), itemOf('clY', lit(1)),
          itemOf('clX', V('clK')), itemOf('clY', V('clK')),
          itemOf('clX', add(V('clK'), lit(1))), itemOf('clY', add(V('clK'), lit(1)))
        ),
        changeV('clK', lit(1))
      ])
    ])
  ];
}

function camProjectStmts(wx, wy, wz, outPrefix, tmpPrefix, xTempName) {
  // outPrefix e.g. 'wA' -> wAx, wAy, wAz. tempPrefix e.g. 'w' -> wDx,wDy,wDz,wXc,wZ0.
  // For car/human/beacon xTempName is e.g. 'ctX'; world uses 'wXc'.
  const tX = xTempName || (tmpPrefix + 'X');
  const tZ0 = tmpPrefix + 'Z0';
  return [
    setV(tmpPrefix + 'Dx', sub(wx, V('camX'))),
    setV(tmpPrefix + 'Dy', sub(wy, V('camY'))),
    setV(tmpPrefix + 'Dz', sub(wz, V('camZ'))),
    setV(tX, sub(mul(V(tmpPrefix + 'Dx'), V('camCos')), mul(V(tmpPrefix + 'Dz'), V('camSin')))),
    setV(tZ0, add(mul(V(tmpPrefix + 'Dx'), V('camSin')), mul(V(tmpPrefix + 'Dz'), V('camCos')))),
    setV(outPrefix + 'x', V(tX)),
    setV(outPrefix + 'y', add(mul(V(tmpPrefix + 'Dy'), V('pitchCos')), mul(V(tZ0), V('pitchSin')))),
    setV(outPrefix + 'z', sub(mul(V(tZ0), V('pitchCos')), mul(V(tmpPrefix + 'Dy'), V('pitchSin'))))
  ];
}

function drawWorldBody() {
  const loop = [];
  for (const [n, prefix, out] of [[1, 'wA', 'wA'], [2, 'wB', 'wB'], [3, 'wC', 'wC']]) {
    loop.push(...camProjectStmts(
      itemOf('wX' + n, V('wIdx')), itemOf('wY' + n, V('wIdx')), itemOf('wZ' + n, V('wIdx')),
      out, 'w', 'wXc'
    ));
  }
  loop.push(
    callProc(RASTER_TRI, {
      ax: V('wAx'), ay: V('wAy'), az: V('wAz'),
      bx: V('wBx'), by: V('wBy'), bz: V('wBz'),
      cx: V('wCx'), cy: V('wCy'), cz: V('wCz'),
      colour: itemOf('wCol', V('wIdx'))
    }),
    changeV('wIdx', lit(1))
  );
  return [
    setV('wIdx', argRep('fromI')),
    repeat(add(sub(argRep('toI'), argRep('fromI')), lit(1)), loop)
  ];
}

function drawBuildingBody() {
    const bIndex = argRep('bIndex');
  return [
    setV('bG', add(mul(sub(bIndex, lit(1)), lit(5)), lit(1))),
    setV('bW', lit(1)),
    repeat(lit(5), [
      ifElse(eq(V('bW'), lit(5)), [
        // Roof and rooftop props: always draw the full group.
        callProc(DRAW_WORLD, { fromI: itemOf('gStart', V('bG')), toI: itemOf('gEnd', V('bG')) })
      ], [
        setV('bVis', add(
          mul(itemOf('gNX', V('bG')), sub(V('camX'), itemOf('gPX', V('bG')))),
          mul(itemOf('gNZ', V('bG')), sub(V('camZ'), itemOf('gPZ', V('bG'))))
        )),
        ifThen(gt(V('bVis'), lit(0.02)), [
          ifElse(lt(itemOf('objDist', bIndex), lit(NEAR_LOD2)), [
            // Near: shell, mid details and near extras.
            callProc(DRAW_WORLD, { fromI: itemOf('gStart', V('bG')), toI: itemOf('gEnd', V('bG')) })
          ], [
            ifElse(lt(itemOf('objDist', bIndex), lit(LOD2)), [
              // Mid: shell and mid details.
              callProc(DRAW_WORLD, { fromI: itemOf('gStart', V('bG')), toI: sub(itemOf('gNear', V('bG')), lit(1)) })
            ], [
              // Far: shell only.
              callProc(DRAW_WORLD, { fromI: itemOf('gStart', V('bG')), toI: sub(itemOf('gDet', V('bG')), lit(1)) })
            ])
          ])
        ])
      ]),
      changeV('bG', lit(1)),
      changeV('bW', lit(1))
    ])
  ];
}

function carVertexStmts(n, out) {
  // Reads car template vertex n for cIdx, rotates wheel triangles around their
  // axle, then transforms local -> world -> camera space into caA/caB/caC.
  const body = [
    setV('cLx', itemOf('cX' + n, V('cIdx'))),
    setV('cLy', itemOf('cY' + n, V('cIdx'))),
    setV('cLz', itemOf('cZ' + n, V('cIdx'))),
    setV('cDy', sub(V('cLy'), V('cPcy'))),
    setV('cDz', sub(V('cLz'), V('cPcz'))),
    setV('cRy', add(V('cPcy'), sub(mul(V('cDy'), V('cRc')), mul(V('cDz'), V('cRs'))))),
    setV('cRz', add(V('cPcz'), add(mul(V('cDy'), V('cRs')), mul(V('cDz'), V('cRc'))))),
    setV('cWx', add(V('ccX'), add(mul(V('cLx'), V('ccSc')), mul(V('cRz'), V('ccSs'))))),
    setV('cWz', add(V('ccZ'), add(sub(lit(0), mul(V('cLx'), V('ccSs'))), mul(V('cRz'), V('ccSc'))))),
    setV('cWy', V('cRy')),
    ...camProjectStmts(V('cWx'), V('cWy'), V('cWz'), out, 'ct', 'ctX')
  ];
  return body;
}

function drawCarBody() {
  const model = argRep('model');
  // Soft contact shadow on the road, drawn before the body.
  const shadowCorner = (lx, lz, out) => camProjectStmts(
    add(V('ccX'), add(mul(lit(lx), V('ccSc')), mul(lit(lz), V('ccSs')))),
    lit(0.05),
    add(V('ccZ'), add(sub(lit(0), mul(lit(lx), V('ccSs'))), mul(lit(lz), V('ccSc')))),
    out, 'ct', 'ctX'
  );
  const shadowTri = (p, q, r) => callProc(RASTER_TRI, {
    ax: V(p + 'x'), ay: V(p + 'y'), az: V(p + 'z'),
    bx: V(q + 'x'), by: V(q + 'y'), bz: V(q + 'z'),
    cx: V(r + 'x'), cy: V(r + 'y'), cz: V(r + 'z'),
    colour: lit('#17142e')
  });
  const loop = [
    setV('cPartV', itemOf('cPart', V('cIdx'))),
    ifElse(eq(V('cPartV'), lit(0)), [
      setV('cRc', lit(1)), setV('cRs', lit(0)), setV('cPcy', lit(0)), setV('cPcz', lit(0))
    ], [
      setV('cRc', V('ccCs')), setV('cRs', V('ccSn')), setV('cPcy', lit(WHEEL_Y)),
      ifElse(lt(V('cPartV'), lit(3)), [
        setV('cPcz', lit(WHEEL_FRONT))
      ], [
        setV('cPcz', lit(WHEEL_REAR))
      ])
    ]),
    ...carVertexStmts(1, 'caA'),
    ...carVertexStmts(2, 'caB'),
    ...carVertexStmts(3, 'caC'),
    setV('cSlotV', itemOf('cSlot', V('cIdx'))),
    setV('cColI', add(V('ccPal'), V('cSlotV'))),
    callProc(RASTER_TRI, {
      ax: V('caAx'), ay: V('caAy'), az: V('caAz'),
      bx: V('caBx'), by: V('caBy'), bz: V('caBz'),
      cx: V('caCx'), cy: V('caCy'), cz: V('caCz'),
      colour: itemOf('cPal', add(V('cColI'), lit(1)))
    }),
    changeV('cIdx', lit(1))
  ];
  return [
    setV('ccX', itemOf('carX', model)),
    setV('ccZ', itemOf('carZ', model)),
    setV('ccSc', cosOf(itemOf('carYaw', model))),
    setV('ccSs', sinOf(itemOf('carYaw', model))),
    setV('ccCs', cosOf(itemOf('carSpin', model))),
    setV('ccSn', sinOf(itemOf('carSpin', model))),
    ifElse(eq(itemOf('carPaint', model), lit(1)), [
      setV('ccPal', lit(RESPRAY_PAL_OFFSET))
    ], [
      setV('ccPal', mul(sub(model, lit(1)), lit(10)))
    ]),
    ...shadowCorner(-1.25, -2.25, 'caA'),
    ...shadowCorner(1.25, -2.25, 'caB'),
    ...shadowCorner(1.25, 2.25, 'caC'),
    ...shadowCorner(-1.25, 2.25, 'caD'),
    shadowTri('caA', 'caB', 'caC'),
    shadowTri('caA', 'caC', 'caD'),
    setV('cIdx', itemOf('carStart', model)),
    setV('cTo', itemOf('carEnd', model)),
    repeat(add(sub(V('cTo'), V('cIdx')), lit(1)), loop)
  ];
}

function humanVertexStmts(n, out) {
  return [
    setV('hLx', itemOf('hX' + n, V('hIdx'))),
    setV('hLy', itemOf('hY' + n, V('hIdx'))),
    setV('hLz', itemOf('hZ' + n, V('hIdx'))),
    setV('hDy', sub(V('hLy'), V('hPy'))),
    setV('hRy', add(V('hPy'), sub(mul(V('hDy'), V('hRc')), mul(V('hLz'), V('hRs'))))),
    setV('hRz', add(mul(V('hDy'), V('hRs')), mul(V('hLz'), V('hRc')))),
    setV('hWx', add(argRep('hpx'), add(mul(V('hLx'), V('hhSc')), mul(V('hRz'), V('hhSs'))))),
    setV('hWz', add(argRep('hpz'), add(sub(lit(0), mul(V('hLx'), V('hhSs'))), mul(V('hRz'), V('hhSc'))))),
    setV('hWy', V('hRy')),
    ...camProjectStmts(V('hWx'), V('hWy'), V('hWz'), out, 'ht', 'htX')
  ];
}

function drawHumanBody() {
  // Contact shadow on the ground below the feet.
  const shadowCorner = (lx, lz, out) => camProjectStmts(
    add(argRep('hpx'), add(mul(lit(lx), V('hhSc')), mul(lit(lz), V('hhSs')))),
    lit(0.05),
    add(argRep('hpz'), add(sub(lit(0), mul(lit(lx), V('hhSs'))), mul(lit(lz), V('hhSc')))),
    out, 'ht', 'htX'
  );
  const shadowTri = (p, q, r) => callProc(RASTER_TRI, {
    ax: V(p + 'x'), ay: V(p + 'y'), az: V(p + 'z'),
    bx: V(q + 'x'), by: V(q + 'y'), bz: V(q + 'z'),
    cx: V(r + 'x'), cy: V(r + 'y'), cz: V(r + 'z'),
    colour: lit('#17142e')
  });
  const loop = [
    setV('hPartV', itemOf('hPart', V('hIdx'))),
    ifElse(eq(V('hPartV'), lit(0)), [
      setV('hRc', lit(1)), setV('hRs', lit(0)), setV('hPy', lit(0))
    ], [
      setV('hRc', V('hhCs')),
      ifElse(eq(V('hPartV'), lit(1)), [
        setV('hRs', V('hhSn')), setV('hPy', lit(0.82))
      ], [
        ifElse(eq(V('hPartV'), lit(2)), [
          setV('hRs', sub(lit(0), V('hhSn'))), setV('hPy', lit(0.82))
        ], [
          ifElse(eq(V('hPartV'), lit(3)), [
            setV('hRs', sub(lit(0), V('hhSn'))), setV('hPy', lit(1.33))
          ], [
            setV('hRs', V('hhSn')), setV('hPy', lit(1.33))
          ])
        ])
      ])
    ]),
    ...humanVertexStmts(1, 'haA'),
    ...humanVertexStmts(2, 'haB'),
    ...humanVertexStmts(3, 'haC'),
    callProc(RASTER_TRI, {
      ax: V('haAx'), ay: V('haAy'), az: V('haAz'),
      bx: V('haBx'), by: V('haBy'), bz: V('haBz'),
      cx: V('haCx'), cy: V('haCy'), cz: V('haCz'),
      colour: itemOf('hPal', add(add(V('hPalBase'), itemOf('hSlot', V('hIdx'))), lit(1)))
    }),
    changeV('hIdx', lit(1))
  ];
  return [
    setV('hhSc', cosOf(argRep('hyaw'))),
    setV('hhSs', sinOf(argRep('hyaw'))),
    setV('hhSwing', mul(sinOf(argRep('hphase')), lit(27))),
    setV('hhCs', cosOf(V('hhSwing'))),
    setV('hhSn', sinOf(V('hhSwing'))),
    setV('hPalBase', mul(sub(argRep('hpal'), lit(1)), lit(7))),
    ...shadowCorner(0.66, 0, 'haA'),
    ...shadowCorner(0, 0.5, 'haB'),
    ...shadowCorner(-0.66, 0, 'haC'),
    ...shadowCorner(0, -0.5, 'haD'),
    shadowTri('haA', 'haB', 'haC'),
    shadowTri('haA', 'haC', 'haD'),
    setV('hIdx', lit(1)),
    repeat(lit(HUMAN_COUNT), loop)
  ];
}

function beaconVertexStmts(n, out) {
  return [
    setV('mLx', itemOf('mX' + n, V('mIdx'))),
    setV('mLz', itemOf('mZ' + n, V('mIdx'))),
    ifElse(eq(V('mPartV'), lit(1)), [
      setV('mLy', add(itemOf('mY' + n, V('mIdx')), V('mBob')))
    ], [
      setV('mLy', itemOf('mY' + n, V('mIdx')))
    ]),
    setV('mWx', add(V('markerX'), add(mul(V('mLx'), V('mSc')), mul(V('mLz'), V('mSs'))))),
    setV('mWz', add(V('markerZ'), add(sub(lit(0), mul(V('mLx'), V('mSs'))), mul(V('mLz'), V('mSc'))))),
    setV('mWy', V('mLy')),
    ...camProjectStmts(V('mWx'), V('mWy'), V('mWz'), out, 'mt', 'mtX')
  ];
}

function drawBeaconBody() {
  const loop = [
    setV('mPartV', itemOf('mPart', V('mIdx'))),
    ...beaconVertexStmts(1, 'maA'),
    ...beaconVertexStmts(2, 'maB'),
    ...beaconVertexStmts(3, 'maC'),
    callProc(RASTER_TRI, {
      ax: V('maAx'), ay: V('maAy'), az: V('maAz'),
      bx: V('maBx'), by: V('maBy'), bz: V('maBz'),
      cx: V('maCx'), cy: V('maCy'), cz: V('maCz'),
      colour: itemOf('mCol', V('mIdx'))
    }),
    changeV('mIdx', lit(1))
  ];
  return [
    setV('mSc', cosOf(mul(V('frame'), lit(4.5)))),
    setV('mSs', sinOf(mul(V('frame'), lit(4.5)))),
    setV('mBob', mul(sinOf(mul(V('frame'), lit(5.5))), lit(0.18))),
    setV('mIdx', lit(1)),
    repeat(lit(BEACON_COUNT), loop)
  ];
}

// ----- Object visibility, sorting, drawing and minimap for one frame -----

function frustumSetStmts(slotExpr, xExpr, zExpr, minFwd, maxSide) {
  // Sets objDist[slot] to squared distance when the object is roughly in view.
  return [
    setV('vdx', sub(xExpr, V('camX'))),
    setV('vdz', sub(zExpr, V('camZ'))),
    setV('vFwd', add(mul(V('vdx'), V('camSin')), mul(V('vdz'), V('camCos')))),
    setV('vRgt', sub(mul(V('vdx'), V('camCos')), mul(V('vdz'), V('camSin')))),
    ifElse(
      and(gt(V('vFwd'), lit(minFwd)), lt(absOf(V('vRgt')), add(mul(V('vFwd'), lit(1.7)), lit(maxSide)))),
      [setList('objDist', slotExpr, add(sqExpr(V('vdx')), sqExpr(V('vdz'))))],
      [setList('objDist', slotExpr, lit(-1))]
    )
  ];
}

function minimapDot(xExpr, zExpr, colorHex, size) {
  return [
    setV('mapX', add(lit(190), mul(xExpr, lit(1.08)))),
    setV('mapY', add(lit(-124), mul(zExpr, lit(1.08)))),
    setPenColor(lit(colorHex)),
    setPenSize(lit(size)),
    gotoXY(V('mapX'), V('mapY')),
    penDownS(),
    penUpS()
  ];
}

function minimapRect(x0, x1, y0, y1, color) {
  // Screen-space filled rectangle, split into two triangles for fill tri.
  return [
    callProc(FILL_TRI, { x1: lit(x0), y1: lit(y0), x2: lit(x1), y2: lit(y0), x3: lit(x1), y3: lit(y1), colour: lit(color) }),
    callProc(FILL_TRI, { x1: lit(x0), y1: lit(y0), x2: lit(x1), y2: lit(y1), x3: lit(x0), y3: lit(y1), colour: lit(color) })
  ];
}

function minimapCarDot(xExpr, zExpr, modelLit, colorHex, size) {
  return [
    setV('mapX', add(lit(190), mul(xExpr, lit(1.08)))),
    setV('mapY', add(lit(-124), mul(zExpr, lit(1.08)))),
    ifElse(eq(itemOf('carPaint', modelLit), lit(1)), [
      setPenColor(itemOf('cPal', lit(RESPRAY_PAL_OFFSET + 1)))
    ], [
      setPenColor(lit(colorHex))
    ]),
    setPenSize(lit(size)),
    gotoXY(V('mapX'), V('mapY')),
    penDownS(),
    penUpS()
  ];
}

function minimapSegment(x1, y1, x2, y2, color, size) {
  // One thick pen line: far cheaper than filling two triangles.
  return [
    setPenColor(lit(color)), setPenSize(lit(size)),
    penUpS(), gotoXY(lit(x1), lit(y1)), penDownS(), gotoXY(lit(x2), lit(y2)), penUpS()
  ];
}

function minimapStaticPenStmts() {
  const A = [];
  // Panel background (two filled triangles) - only needed when the fallback base covers the backdrop.
  A.push(...minimapRect(146, 234, -168, -80, '#090b1f'));
  const mapX = x => 190 + x * 1.08;
  const mapY = z => -124 + z * 1.08;
  const innerHalfX = 35.5 * 1.08; // stops just inside the border with round caps
  const innerHalfY = 35.5 * 1.08;
  // Roads: two thick pen strokes with round caps.
  A.push(
    ...minimapSegment(190, -124 - innerHalfY, 190, -124 + innerHalfY, '#393760', 10),
    ...minimapSegment(190 - innerHalfX, -124, 190 + innerHalfX, -124, '#393760', 10),
    ...minimapSegment(190, -124 - innerHalfY, 190, -124 + innerHalfY, '#b79a3a', 1.6),
    ...minimapSegment(190 - innerHalfX, -124, 190 + innerHalfX, -124, '#b79a3a', 1.6)
  );
  // Building blocks: one round pen dot each instead of two filled triangles.
  for (const b of BUILDINGS) {
    const col = mixHex(shade(b.body, 1.45), b.accent, 0.35);
    const size = ((b.w + b.d) / 2 * 1.08 - 0.15).toFixed(2);
    A.push(
      setPenColor(lit(col)), setPenSize(lit(size)),
      penUpS(), gotoXY(lit(r3(mapX(b.x))), lit(r3(mapY(b.z)))), penDownS(), penUpS()
    );
  }
  // Border
  A.push(
    setPenColor(lit('#67e8ff')), setPenSize(lit(2)), penUpS(),
    gotoXY(lit(146), lit(-80)), penDownS(),
    gotoXY(lit(234), lit(-80)), gotoXY(lit(234), lit(-168)), gotoXY(lit(146), lit(-168)), gotoXY(lit(146), lit(-80)),
    penUpS()
  );
  // Garage respray pad icon.
  A.push(...minimapDot(lit(28.5), lit(-3.9), '#58f0b0', 4));
  return A;
}

function renderMinimapStmts() {
  const S = [];
  // Static minimap layer: drawn with pen every frame so it stays on top of the
  // world. (Pen strokes always sit above the Stage backdrop.)
  S.push(...minimapStaticPenStmts());
  // Pedestrian dots
  S.push(
    setV('i', lit(1)),
    repeat(lit(NPED), [
      ...minimapDot(itemOf('pX', V('i')), itemOf('pZ', V('i')), '#ff9ac1', 3),
      changeV('i', lit(1))
    ])
  );
  // Beacon, cars, police and player dots
  S.push(...minimapDot(V('markerX'), V('markerZ'), '#ffe45e', 6));
  S.push(...minimapCarDot(itemOf('carX', lit(1)), itemOf('carZ', lit(1)), lit(1), CAR_PALETTES[0][0], 5));
  S.push(...minimapCarDot(itemOf('carX', lit(2)), itemOf('carZ', lit(2)), lit(2), CAR_PALETTES[1][0], 5));
  S.push(ifThen(gt(V('wanted'), lit(0)), minimapDot(itemOf('carX', lit(3)), itemOf('carZ', lit(3)), '#ffffff', 5)));
  S.push(ifThen(eq(V('inCar'), lit(0)), minimapDot(V('px'), V('pz'), '#33d6ff', 5)));
  // Wanted pips above the minimap (5 small dots, gold for active heat).
  for (let p = 1; p <= 5; p++) {
    S.push(
      ifElse(not(lt(V('wanted'), lit(p))), [
        setPenColor(lit('#ffe45e'))
      ], [
        setPenColor(lit('#35325a'))
      ]),
      setPenSize(lit(7)),
      penUpS(), gotoXY(lit(r3(190 + (p - 3) * 9.5)), lit(-69.5)), penDownS(), penUpS()
    );
  }
  S.push(penUpS());
  return S;
}

function renderFrameBody() {
  const S = [];
  S.push(penUpS(), penClearS());
  // Normal frames get the plaza colour from the baked lower backdrop, so no
  // screen-sized base fill is needed. The steep overhead fallback sees ground on
  // the whole screen, so it paints a plaza base in two bands (pen size stays small).
  S.push(ifThen(gt(V('pitchSin'), lit(0.8)), [
    callProc(FILL_TRI, {
      x1: lit(CLIP_L), y1: lit(CLIP_B), x2: lit(CLIP_R), y2: lit(CLIP_B),
      x3: lit(CLIP_R), y3: lit(60), colour: lit(COLORS.plaza)
    }),
    callProc(FILL_TRI, {
      x1: lit(CLIP_L), y1: lit(CLIP_B), x2: lit(CLIP_R), y2: lit(60),
      x3: lit(CLIP_L), y3: lit(60), colour: lit(COLORS.plaza)
    }),
    callProc(FILL_TRI, {
      x1: lit(CLIP_L), y1: lit(60), x2: lit(CLIP_R), y2: lit(60),
      x3: lit(CLIP_R), y3: lit(CLIP_T), colour: lit(COLORS.plaza)
    }),
    callProc(FILL_TRI, {
      x1: lit(CLIP_L), y1: lit(60), x2: lit(CLIP_R), y2: lit(CLIP_T),
      x3: lit(CLIP_L), y3: lit(CLIP_T), colour: lit(COLORS.plaza)
    })
  ]));
  // Ground details: roads, curbs, crossings, arrows and the respray pad.
  S.push(callProc(DRAW_WORLD, { fromI: lit(1), toI: lit(WORLD_BUILD.groundEnd) }));

  // --- Visibility and distance for every renderable slot ---
  // Buildings (slots 1..NB)
  S.push(
    setV('i', lit(1)),
    repeat(lit(NB), [
      setV('vdx', sub(itemOf('bCX', V('i')), V('camX'))),
      setV('vdz', sub(itemOf('bCZ', V('i')), V('camZ'))),
      setV('vFwd', add(mul(V('vdx'), V('camSin')), mul(V('vdz'), V('camCos')))),
      setV('vRgt', sub(mul(V('vdx'), V('camCos')), mul(V('vdz'), V('camSin')))),
      ifElse(
        and(gt(V('vFwd'), lit(-9)), lt(absOf(V('vRgt')), add(mul(V('vFwd'), lit(1.6)), lit(18)))),
        [setList('objDist', V('i'), add(sqExpr(V('vdx')), sqExpr(V('vdz'))))],
        [setList('objDist', V('i'), lit(-1))]
      ),
      changeV('i', lit(1))
    ])
  );
  // Cars (slots NB+1..NB+3): police is inactive unless wanted > 0.
  S.push(
    setV('i', lit(1)),
    repeat(lit(3), [
      ifElse(or(lt(V('i'), lit(3)), gt(V('wanted'), lit(0))), [
        ...frustumSetStmts(add(lit(NB), V('i')), itemOf('carX', V('i')), itemOf('carZ', V('i')), -3, 8)
      ], [
        setList('objDist', add(lit(NB), V('i')), lit(-1))
      ]),
      changeV('i', lit(1))
    ])
  );
  // Player on foot (slot NB+4)
  S.push(
    ifElse(eq(V('inCar'), lit(0)), [
      ...frustumSetStmts(lit(NB + 4), V('px'), V('pz'), -3, 8)
    ], [
      setList('objDist', lit(NB + 4), lit(-1))
    ])
  );
  // Pedestrians (slots NB+5..NB+8)
  S.push(
    setV('i', lit(1)),
    repeat(lit(NPED), [
      ...frustumSetStmts(add(lit(NB + 4), V('i')), itemOf('pX', V('i')), itemOf('pZ', V('i')), -3, 8),
      changeV('i', lit(1))
    ])
  );
  // Beacon (slot N_OBJ)
  S.push(...frustumSetStmts(lit(N_OBJ), V('markerX'), V('markerZ'), -4, 9));

  // --- Selection sort: farthest object first ---
  S.push(
    setV('i', lit(1)),
    repeat(lit(N_OBJ), [setList('sortIdx', V('i'), V('i')), changeV('i', lit(1))]),
    setV('i', lit(1)),
    repeat(lit(N_OBJ), [
      setV('best', V('i')),
      setV('bestD', lit(-2)),
      setV('j', V('i')),
      repeat(sub(add(lit(N_OBJ), lit(1)), V('i')), [
        setV('s', itemOf('sortIdx', V('j'))),
        setV('d', itemOf('objDist', V('s'))),
        ifThen(gt(V('d'), V('bestD')), [
          setV('bestD', V('d')),
          setV('best', V('j'))
        ]),
        changeV('j', lit(1))
      ]),
      setV('tmp', itemOf('sortIdx', V('i'))),
      setList('sortIdx', V('i'), itemOf('sortIdx', V('best'))),
      setList('sortIdx', V('best'), V('tmp')),
      changeV('i', lit(1))
    ])
  );

  // --- Painter's order draw loop ---
  S.push(
    setV('k', lit(1)),
    repeat(lit(N_OBJ), [
      setV('s', itemOf('sortIdx', V('k'))),
      ifThen(gt(itemOf('objDist', V('s')), lit(-0.5)), [
        ifElse(lt(V('s'), lit(NB + 1)), [
          callProc(DRAW_BUILDING, { bIndex: V('s') })
        ], [
          ifElse(lt(V('s'), lit(NB + 4)), [
            callProc(DRAW_CAR, { model: sub(V('s'), lit(NB)) })
          ], [
            ifElse(eq(V('s'), lit(NB + 4)), [
              ifThen(eq(V('inCar'), lit(0)), [
                callProc(DRAW_HUMAN, {
                  hpx: V('px'), hpz: V('pz'), hyaw: V('pyaw'), hphase: V('pPhase'), hpal: lit(1)
                })
              ])
            ], [
              ifElse(lt(V('s'), lit(NB + 4 + NPED + 1)), [
                setV('i', sub(V('s'), lit(NB + 4))),
                callProc(DRAW_HUMAN, {
                  hpx: itemOf('pX', V('i')), hpz: itemOf('pZ', V('i')),
                  hyaw: itemOf('pYaw', V('i')), hphase: itemOf('pPhase', V('i')),
                  hpal: add(V('i'), lit(1))
                })
              ], [
                callProc(DRAW_BEACON, {})
              ])
            ])
          ])
        ])
      ]),
      changeV('k', lit(1))
    ])
  );

  // --- Minimap overlay ---
  S.push(...renderMinimapStmts());
  S.push(penUpS());
  return S;
}

// Procedure objects are filled in by defineRenderer().
let FILL_TRI = null, CLIP_FILL = null, RASTER_TRI = null, DRAW_WORLD = null;
let DRAW_BUILDING = null, DRAW_CAR = null, DRAW_HUMAN = null, DRAW_BEACON = null, RENDER_FRAME = null;
let TICK_PROC = null, EXIT_PROC = null;

function defineRenderer(c) {
  FILL_TRI = c.defineProcedure({ proccode: 'fill tri %s %s %s %s %s %s %s', args: fillTriArgs, x: 40, y: 760 });
  CLIP_FILL = c.defineProcedure({ proccode: 'clip tri %s %s %s %s %s %s %s', args: clipTriArgs, x: 40, y: 1120 });
  RASTER_TRI = c.defineProcedure({ proccode: 'raster tri %s %s %s %s %s %s %s %s %s %s', args: rasterArgs, x: 40, y: 1480 });
  DRAW_WORLD = c.defineProcedure({ proccode: 'draw world %s %s', args: worldArgs, x: 40, y: 1900 });
  DRAW_BUILDING = c.defineProcedure({ proccode: 'draw building %s', args: buildingArgs, x: 40, y: 2080 });
  DRAW_CAR = c.defineProcedure({ proccode: 'draw car %s', args: carArgs, x: 40, y: 2240 });
  DRAW_HUMAN = c.defineProcedure({ proccode: 'draw human %s %s %s %s %s', args: humanArgs, x: 40, y: 2440 });
  DRAW_BEACON = c.defineProcedure({ proccode: 'draw beacon', args: [], x: 40, y: 2680 });
  RENDER_FRAME = c.defineProcedure({ proccode: 'render frame', args: [], x: 40, y: 2860 });
  // Whole-frame warp wrappers: every frame and every enter/exit request runs atomically in one tick.
  TICK_PROC = c.defineProcedure({ proccode: 'tick', args: [], x: 40, y: 3080 });
  EXIT_PROC = c.defineProcedure({ proccode: 'enter exit', args: [], x: 40, y: 3260 });

  const bodies = [
    [FILL_TRI, fillTriBody()],
    [CLIP_FILL, clipTriBody()],
    [RASTER_TRI, rasterTriBody()],
    [DRAW_WORLD, drawWorldBody()],
    [DRAW_BUILDING, drawBuildingBody()],
    [DRAW_CAR, drawCarBody()],
    [DRAW_HUMAN, drawHumanBody()],
    [DRAW_BEACON, drawBeaconBody()],
    [RENDER_FRAME, renderFrameBody()],
    [TICK_PROC, buildLoopStatements()],
    [EXIT_PROC, buildEnterExitScript()]
  ];
  for (const [proc, body] of bodies) {
    const first = c.compileStack(body, proc.defId);
    if (!first) throw new Error(`Procedure ${proc.proccode} is empty`);
    c.blocks[proc.defId].next = first;
  }
}
// ---------------------------------------------------------------------------
// 11. Gameplay code (Scratch AST)
// ---------------------------------------------------------------------------

function sq(e) { return mul(e, e); }

function distCalc(x1, z1, x2, z2, outVar) {
  return [
    setV('vdx', sub(x1, x2)),
    setV('vdz', sub(z1, z2)),
    setV(outVar, add(sq(V('vdx')), sq(V('vdz'))))
  ];
}

function collisionCheck(radius) {
  return [
    setV('blocked', lit(0)),
    ifThen(or(gt(absOf(V('newX')), lit(WORLD_LIMIT)), gt(absOf(V('newZ')), lit(WORLD_LIMIT))), [
      setV('blocked', lit(1))
    ]),
    setV('i', lit(1)),
    repeat(lit(NB), [
      ifThen(
        and(
          lt(absOf(sub(V('newX'), itemOf('bx', V('i')))), add(div(itemOf('bw', V('i')), lit(2)), lit(radius))),
          lt(absOf(sub(V('newZ'), itemOf('bz', V('i')))), add(div(itemOf('bd', V('i')), lit(2)), lit(radius)))
        ),
        [setV('blocked', lit(1))]
      ),
      changeV('i', lit(1))
    ])
  ];
}

function walkBranch() {
  return [
    setV('moveStep', lit(0)),
    ifThen(or(keyPressed('w'), keyPressed('up arrow')), [setV('moveStep', lit(0.21))]),
    ifThen(or(keyPressed('s'), keyPressed('down arrow')), [setV('moveStep', lit(-0.14))]),
    ifThen(andAll(keyPressed('space'), gt(V('moveStep'), lit(0))), [setV('moveStep', lit(0.32))]),
    ifElse(not(eq(V('moveStep'), lit(0))), [
      setV('newX', add(V('px'), mul(sinOf(V('pyaw')), V('moveStep')))),
      setV('newZ', add(V('pz'), mul(cosOf(V('pyaw')), V('moveStep')))),
      ...collisionCheck(PLAYER_R),
      // Parked cars and the active police car also block walking.
      setV('i', lit(1)),
      repeat(lit(2), [
        setV('vdx', sub(V('newX'), itemOf('carX', V('i')))),
        setV('vdz', sub(V('newZ'), itemOf('carZ', V('i')))),
        ifThen(lt(add(sqExpr(V('vdx')), sqExpr(V('vdz'))), lit(2.56)), [setV('blocked', lit(1))]),
        changeV('i', lit(1))
      ]),
      ifThen(and(eq(V('blocked'), lit(0)), gt(V('wanted'), lit(0))), [
        setV('vdx', sub(V('newX'), itemOf('carX', lit(3)))),
        setV('vdz', sub(V('newZ'), itemOf('carZ', lit(3)))),
        ifThen(lt(add(sqExpr(V('vdx')), sqExpr(V('vdz'))), lit(2.56)), [setV('blocked', lit(1))])
      ]),
      ifThen(eq(V('blocked'), lit(0)), [
        setV('px', V('newX')),
        setV('pz', V('newZ'))
      ]),
      ifElse(keyPressed('space'), [
        setV('pPhase', mod(add(V('pPhase'), lit(34)), lit(360)))
      ], [
        setV('pPhase', mod(add(V('pPhase'), lit(24)), lit(360)))
      ])
    ], [
      setV('pPhase', lit(0))
    ]),
    ifThen(or(keyPressed('a'), keyPressed('left arrow')), [changeV('pyaw', lit(-6))]),
    ifThen(or(keyPressed('d'), keyPressed('right arrow')), [changeV('pyaw', lit(6))])
  ];
}

function driveBranch() {
  return [
    // Car 1 = Comet (fast), car 2 = Bolt (heavier).
    setV('carMax', lit(0.72)), setV('carAccel', lit(0.04)), setV('carRev', lit(-0.30)), setV('carSteer', lit(4.2)),
    ifThen(eq(V('inCar'), lit(2)), [
      setV('carMax', lit(0.56)), setV('carAccel', lit(0.032)), setV('carRev', lit(-0.26)), setV('carSteer', lit(3.4))
    ]),
    setV('vx', itemOf('carX', V('inCar'))),
    setV('vz', itemOf('carZ', V('inCar'))),
    setV('vyaw', itemOf('carYaw', V('inCar'))),
    setV('vSpeed', itemOf('carSpeed', V('inCar'))),
    setV('vSpin', itemOf('carSpin', V('inCar'))),

    ifThen(or(keyPressed('w'), keyPressed('up arrow')), [changeV('vSpeed', V('carAccel'))]),
    ifThen(or(keyPressed('s'), keyPressed('down arrow')), [changeV('vSpeed', lit(-0.055))]),
    ifThen(andAll(not(or(keyPressed('w'), keyPressed('up arrow'))), not(or(keyPressed('s'), keyPressed('down arrow'))), not(keyPressed('space'))), [
      setV('vSpeed', mul(V('vSpeed'), lit(0.92)))
    ]),
    // Space is the handbrake: strong slowdown and a much sharper turn.
    ifThen(and(keyPressed('space'), gt(absOf(V('vSpeed')), lit(0.001))), [
      setV('vSpeed', mul(V('vSpeed'), lit(0.85)))
    ]),
    ifThen(gt(V('vSpeed'), V('carMax')), [setV('vSpeed', V('carMax'))]),
    ifThen(lt(V('vSpeed'), V('carRev')), [setV('vSpeed', V('carRev'))]),
    ifThen(lt(absOf(V('vSpeed')), lit(0.008)), [setV('vSpeed', lit(0))]),

    setV('steerStep', mul(div(absOf(V('vSpeed')), V('carMax')), V('carSteer'))),
    ifThen(keyPressed('space'), [setV('steerStep', mul(V('steerStep'), lit(1.7)))]),
    ifThen(or(keyPressed('a'), keyPressed('left arrow')), [changeV('vyaw', sub(lit(0), V('steerStep')))]),
    ifThen(or(keyPressed('d'), keyPressed('right arrow')), [changeV('vyaw', V('steerStep'))]),

    setV('speedBefore', V('vSpeed')),
    setV('newX', add(V('vx'), mul(sinOf(V('vyaw')), V('vSpeed')))),
    setV('newZ', add(V('vz'), mul(cosOf(V('vyaw')), V('vSpeed')))),
    ...collisionCheck(CAR_R),
    // Collision with the other drivable car.
    ifThen(eq(V('blocked'), lit(0)), [
      setV('other', sub(lit(3), V('inCar'))),
      setV('vdx', sub(V('newX'), itemOf('carX', V('other')))),
      setV('vdz', sub(V('newZ'), itemOf('carZ', V('other')))),
      ifThen(lt(add(sq(V('vdx')), sq(V('vdz'))), lit(5.76)), [setV('blocked', lit(1))])
    ]),
    // Collision with the police car when it is active.
    ifThen(and(eq(V('blocked'), lit(0)), gt(V('wanted'), lit(0))), [
      setV('vdx', sub(V('newX'), itemOf('carX', lit(3)))),
      setV('vdz', sub(V('newZ'), itemOf('carZ', lit(3)))),
      ifThen(lt(add(sq(V('vdx')), sq(V('vdz'))), lit(5.29)), [setV('blocked', lit(1))])
    ]),
    ifElse(eq(V('blocked'), lit(0)), [
      setV('vx', V('newX')),
      setV('vz', V('newZ'))
    ], [
      setV('vSpeed', mul(sub(lit(0), V('vSpeed')), lit(0.22))),
      ifThen(gt(absOf(V('speedBefore')), lit(0.30)), [
        changeV('health', lit(-5)),
        ifElse(gt(V('health'), lit(0)), [
          setV('message', lit('Crash! -5 HP')),
          setV('msgTimer', lit(25))
        ], [
          setV('health', lit(100)),
          ifElse(gt(V('money'), lit(49)), [changeV('money', lit(-50))], [setV('money', lit(0))]),
          setV('message', lit('Wrecked! -$50')),
          setV('msgTimer', lit(70))
        ])
      ])
    ]),
    setList('carX', V('inCar'), V('vx')),
    setList('carZ', V('inCar'), V('vz')),
    setList('carYaw', V('inCar'), V('vyaw')),
    setList('carSpeed', V('inCar'), V('vSpeed')),
    setV('vSpin', mod(add(V('vSpin'), mul(V('vSpeed'), lit(150))), lit(360))),
    setList('carSpin', V('inCar'), V('vSpin'))
  ];
}

const CAMERA_FOLLOW = [
  // Restore the normal 22 degree pitch every frame; the tight-spot fallback tilts it down.
  setV('pitchSin', lit(0.3746065934)),
  setV('pitchCos', lit(0.9271838546)),
  setV('camBaseDist', lit(8.6)),
  setV('camBaseH', lit(5.2)),
  setV('camStep', lit(0.9142857)),
  setV('camBack', lit(0.55)),
  // Car cameras stay at least 3.6 units behind the car center so the view is never inside the body.
  ifThen(eq(V('inCar'), lit(1)), [
    setV('camBaseDist', lit(10.4)), setV('camBaseH', lit(5.9)), setV('camStep', lit(0.9714286)), setV('camBack', lit(1.0))
  ]),
  ifThen(eq(V('inCar'), lit(2)), [
    setV('camBaseDist', lit(10.8)), setV('camBaseH', lit(6.3)), setV('camStep', lit(1.0285714)), setV('camBack', lit(1.0))
  ]),
  setV('camTry', V('camBaseDist')),
  setV('camDone', lit(0)),
  repeat(lit(8), [
    ifThen(eq(V('camDone'), lit(0)), [
      setV('candX', sub(V('actorX'), mul(sinOf(V('actorYaw')), V('camTry')))),
      setV('candZ', sub(V('actorZ'), mul(cosOf(V('actorYaw')), V('camTry')))),
      setV('camHit', lit(0)),
      ifThen(or(gt(absOf(V('candX')), lit(WORLD_LIMIT + 4)), gt(absOf(V('candZ')), lit(WORLD_LIMIT + 4))), [
        setV('camHit', lit(1))
      ]),
      // Sample four points along the camera line and test every building box.
      ...([0.34, 0.56, 0.78, 1.0].map(t => [
        setV('camSx', add(V('actorX'), mul(sub(V('candX'), V('actorX')), lit(t)))),
        setV('camSz', add(V('actorZ'), mul(sub(V('candZ'), V('actorZ')), lit(t)))),
        setV('i', lit(1)),
        repeat(lit(NB), [
          ifThen(and(
            lt(absOf(sub(V('camSx'), itemOf('bx', V('i')))), add(div(itemOf('bw', V('i')), lit(2)), lit(0.78))),
            lt(absOf(sub(V('camSz'), itemOf('bz', V('i')))), add(div(itemOf('bd', V('i')), lit(2)), lit(0.78)))
          ), [setV('camHit', lit(1))]),
          changeV('i', lit(1))
        ])
      ]).flat()),
      // On foot, parked and chasing cars block the camera when the camera line passes their body circle.
      ifThen(eq(V('inCar'), lit(0)), [
        setV('i', lit(1)),
        repeat(lit(3), [
          ifThen(or(lt(V('i'), lit(3)), gt(V('wanted'), lit(0))), [
            setV('vdx', sub(itemOf('carX', V('i')), V('actorX'))),
            setV('vdz', sub(itemOf('carZ', V('i')), V('actorZ'))),
            setV('vFwd', sub(V('candX'), V('actorX'))),
            setV('vRgt', sub(V('candZ'), V('actorZ'))),
            setV('camSegT', div(
              add(mul(V('vdx'), V('vFwd')), mul(V('vdz'), V('vRgt'))),
              add(sqExpr(V('vFwd')), sqExpr(V('vRgt')))
            )),
            ifThen(lt(V('camSegT'), lit(0)), [setV('camSegT', lit(0))]),
            ifThen(gt(V('camSegT'), lit(1)), [setV('camSegT', lit(1))]),
            setV('camSx', add(V('actorX'), mul(V('vFwd'), V('camSegT')))),
            setV('camSz', add(V('actorZ'), mul(V('vRgt'), V('camSegT')))),
            setV('vdx', sub(V('camSx'), itemOf('carX', V('i')))),
            setV('vdz', sub(V('camSz'), itemOf('carZ', V('i')))),
            ifThen(lt(add(sqExpr(V('vdx')), sqExpr(V('vdz'))), lit(2.4025)), [setV('camHit', lit(1))])
          ]),
          changeV('i', lit(1))
        ])
      ]),
      ifElse(eq(V('camHit'), lit(0)), [
        setV('camDone', lit(1))
      ], [
        changeV('camTry', sub(lit(0), V('camStep')))
      ])
    ])
  ]),
  ifElse(eq(V('camDone'), lit(1)), [
    setV('camX', sub(V('actorX'), mul(sinOf(V('actorYaw')), V('camTry')))),
    setV('camZ', sub(V('actorZ'), mul(cosOf(V('actorYaw')), V('camTry')))),
    setV('camY', mul(V('camBaseH'), add(lit(0.78), mul(lit(0.22), div(V('camTry'), V('camBaseDist'))))))
  ], [
    // Tight spot: raised overhead view just behind the actor, tilted 58 degrees down.
    // The short 0.4 offset and 58 degree pitch keep wall bases behind the camera out
    // of the bottom of the view, so a wall-hugging view stays clean.
    setV('camX', sub(V('actorX'), mul(sinOf(V('actorYaw')), lit(0.4)))),
    setV('camZ', sub(V('actorZ'), mul(cosOf(V('actorYaw')), lit(0.4)))),
    setV('camY', add(V('camBaseH'), lit(1.2))),
    setV('pitchSin', lit(0.85)),
    setV('pitchCos', lit(0.5267826876))
  ]),
  setV('camSin', sinOf(V('actorYaw'))),
  setV('camCos', cosOf(V('actorYaw')))
];

const PED_UPDATE = [
  setV('i', lit(1)),
  repeat(lit(NPED), [
    setV('newX', add(itemOf('pX', V('i')), mul(sinOf(itemOf('pYaw', V('i'))), lit(PED_SPEED)))),
    setV('newZ', add(itemOf('pZ', V('i')), mul(cosOf(itemOf('pYaw', V('i'))), lit(PED_SPEED)))),
    ifElse(or(gt(absOf(V('newX')), lit(34)), gt(absOf(V('newZ')), lit(34))), [
      setList('pYaw', V('i'), mod(add(itemOf('pYaw', V('i')), lit(180)), lit(360)))
    ], [
      setList('pX', V('i'), V('newX')),
      setList('pZ', V('i'), V('newZ'))
    ]),
    setList('pPhase', V('i'), mod(add(itemOf('pPhase', V('i')), lit(17)), lit(360))),
    changeV('i', lit(1))
  ])
];

const POLICE_UPDATE = [
  ifThen(gt(V('wanted'), lit(0)), [
    setV('pdx', sub(V('actorX'), itemOf('carX', lit(3)))),
    setV('pdz', sub(V('actorZ'), itemOf('carZ', lit(3)))),
    setV('pdist', sqrtOf(add(sq(V('pdx')), sq(V('pdz'))))),
    ifElse(gt(absOf(V('pdz')), lit(0.001)), [
      ifElse(gt(V('pdz'), lit(0)), [
        setV('targetYaw', atanOf(div(V('pdx'), V('pdz'))))
      ], [
        setV('targetYaw', add(atanOf(div(V('pdx'), V('pdz'))), lit(180)))
      ])
    ], [
      ifElse(gt(V('pdx'), lit(0)), [setV('targetYaw', lit(90))], [setV('targetYaw', lit(-90))])
    ]),
    setV('turnDiff', sub(mod(add(sub(V('targetYaw'), itemOf('carYaw', lit(3))), lit(540)), lit(360)), lit(180))),
    ifThen(gt(V('turnDiff'), lit(5)), [setV('turnDiff', lit(5))]),
    ifThen(lt(V('turnDiff'), lit(-5)), [setV('turnDiff', lit(-5))]),
    setList('carYaw', lit(3), mod(add(itemOf('carYaw', lit(3)), V('turnDiff')), lit(360))),
    setV('polMax', add(lit(0.16), mul(V('wanted'), lit(0.02)))),
    setV('vSpeed', itemOf('carSpeed', lit(3))),
    ifElse(gt(V('pdist'), lit(2.3)), [
      setV('vSpeed', add(V('vSpeed'), lit(0.018))),
      ifThen(gt(V('vSpeed'), V('polMax')), [setV('vSpeed', V('polMax'))])
    ], [
      setV('vSpeed', mul(V('vSpeed'), lit(0.82)))
    ]),
    setV('newX', add(itemOf('carX', lit(3)), mul(sinOf(itemOf('carYaw', lit(3))), V('vSpeed')))),
    setV('newZ', add(itemOf('carZ', lit(3)), mul(cosOf(itemOf('carYaw', lit(3))), V('vSpeed')))),
    ...collisionCheck(1.18),
    ifElse(eq(V('blocked'), lit(0)), [
      setList('carX', lit(3), V('newX')),
      setList('carZ', lit(3), V('newZ'))
    ], [
      // Slide along X if possible.
      setV('newX', add(itemOf('carX', lit(3)), mul(sinOf(itemOf('carYaw', lit(3))), V('vSpeed')))),
      setV('newZ', itemOf('carZ', lit(3))),
      ...collisionCheck(1.18),
      ifElse(eq(V('blocked'), lit(0)), [
        setList('carX', lit(3), V('newX')),
        ifElse(gt(sinOf(itemOf('carYaw', lit(3))), lit(0)), [
          setList('carYaw', lit(3), lit(90))
        ], [
          setList('carYaw', lit(3), lit(270))
        ])
      ], [
        // Slide along Z if possible.
        setV('newX', itemOf('carX', lit(3))),
        setV('newZ', add(itemOf('carZ', lit(3)), mul(cosOf(itemOf('carYaw', lit(3))), V('vSpeed')))),
        ...collisionCheck(1.18),
        ifElse(eq(V('blocked'), lit(0)), [
          setList('carZ', lit(3), V('newZ')),
          ifElse(gt(cosOf(itemOf('carYaw', lit(3))), lit(0)), [
            setList('carYaw', lit(3), lit(0))
          ], [
            setList('carYaw', lit(3), lit(180))
          ])
        ], [
          setV('vSpeed', mul(sub(lit(0), V('vSpeed')), lit(0.3)))
        ])
      ])
    ]),
    setList('carSpeed', lit(3), V('vSpeed')),
    setList('carSpin', lit(3), mod(add(itemOf('carSpin', lit(3)), mul(V('vSpeed'), lit(150))), lit(360))),

    ifThen(gt(V('ramCooldown'), lit(0)), [changeV('ramCooldown', lit(-1))]),
    setV('pdx', sub(V('actorX'), itemOf('carX', lit(3)))),
    setV('pdz', sub(V('actorZ'), itemOf('carZ', lit(3)))),
    setV('pdist', sqrtOf(add(sq(V('pdx')), sq(V('pdz'))))),
    ifThen(and(lt(V('pdist'), lit(2.45)), eq(V('ramCooldown'), lit(0))), [
      changeV('health', lit(-10)),
      setV('ramCooldown', lit(50)),
      setList('carSpeed', lit(3), lit(-0.09)),
      ifElse(gt(V('health'), lit(0)), [
        setV('message', lit('Police hit! -10 HP')),
        setV('msgTimer', lit(40))
      ], [
        setV('health', lit(100)),
        ifElse(gt(V('money'), lit(49)), [changeV('money', lit(-50))], [setV('money', lit(0))]),
        setV('wanted', lit(0)),
        ifThen(gt(V('inCar'), lit(0)), [setList('carSpeed', V('inCar'), lit(0))]),
        setV('message', lit('Busted! -$50. Heat cleared.')),
        setV('msgTimer', lit(85)),
        setList('carSpeed', lit(3), lit(0))
      ])
    ])
  ])
];

const EVADE_CHECK = [
  ifElse(gt(V('wanted'), lit(0)), [
    setV('pdx', sub(V('actorX'), itemOf('carX', lit(3)))),
    setV('pdz', sub(V('actorZ'), itemOf('carZ', lit(3)))),
    setV('pdist', sqrtOf(add(sq(V('pdx')), sq(V('pdz'))))),
    ifElse(gt(V('pdist'), lit(32)), [
      changeV('evadeTimer', lit(1))
    ], [
      setV('evadeTimer', lit(0))
    ]),
    ifThen(gt(V('evadeTimer'), lit(209)), [
      changeV('wanted', lit(-1)),
      setV('evadeTimer', lit(0)),
      ifElse(eq(V('wanted'), lit(0)), [
        setList('carSpeed', lit(3), lit(0)),
        setV('message', lit('Heat cleared!')),
        setV('msgTimer', lit(75))
      ], [
        setV('message', lit('Heat reduced!')),
        setV('msgTimer', lit(55))
      ])
    ])
  ], [
    setV('evadeTimer', lit(0))
  ])
];

// Pay 'n' Spray: stop a car on the garage pad with heat and at least $50.
const GARAGE_CHECK = [
  ifThen(gt(V('inCar'), lit(0)), [
    ...distCalc(V('actorX'), V('actorZ'), lit(28.5), lit(-3.9), 'distA'),
    ifThen(lt(V('distA'), lit(7.3)), [
      ifThen(and(gt(V('wanted'), lit(0)), gt(V('money'), lit(49))), [
        ifThen(lt(absOf(itemOf('carSpeed', V('inCar'))), lit(0.18)), [
          changeV('money', lit(-50)),
          setV('wanted', lit(0)),
          setV('health', lit(100)),
          setV('evadeTimer', lit(0)),
          setV('ramCooldown', lit(0)),
          setList('carSpeed', V('inCar'), lit(0)),
          setList('carSpeed', lit(3), lit(0)),
          setList('carPaint', V('inCar'), lit(1)),
          setV('message', lit('Resprayed! -$50  Heat cleared')),
          setV('msgTimer', lit(110))
        ])
      ])
    ])
  ])
];

const DELIVERY_CHECK = [
  ifThen(lt(add(sq(sub(V('actorX'), V('markerX'))), sq(sub(V('actorZ'), V('markerZ')))), lit(MARKER_R2)), [
    changeV('money', lit(100)),
    ifElse(lt(V('wanted'), lit(5)), [
      changeV('wanted', lit(1)),
      ifElse(eq(V('wanted'), lit(1)), [
        // First delivery (or first after a bust): spawn the police at the south end.
        setList('carX', lit(3), lit(0)),
        setList('carZ', lit(3), lit(-34)),
        setList('carYaw', lit(3), lit(0)),
        setList('carSpeed', lit(3), lit(0)),
        setList('carSpin', lit(3), lit(0)),
        setV('ramCooldown', lit(0)),
        setV('evadeTimer', lit(0)),
        setV('message', lit('Delivered! +$100  Police!')),
        setV('msgTimer', lit(90))
      ], [
        setV('message', lit('Delivered! +$100')),
        setV('msgTimer', lit(65))
      ])
    ], [
      setV('message', lit('Delivered! +$100')),
      setV('msgTimer', lit(65))
    ]),
    setV('markerIdx', add(mod(V('markerIdx'), lit(MARKERS.length)), lit(1))),
    setV('markerX', itemOf('mx', V('markerIdx'))),
    setV('markerZ', itemOf('mz', V('markerIdx')))
  ])
];

const MESSAGE_HINTS = [
  ifElse(gt(V('msgTimer'), lit(0)), [
    changeV('msgTimer', lit(-1))
  ], [
    ifElse(eq(V('inCar'), lit(0)), [
      ...distCalc(V('px'), V('pz'), itemOf('carX', lit(1)), itemOf('carZ', lit(1)), 'distA'),
      ...distCalc(V('px'), V('pz'), itemOf('carX', lit(2)), itemOf('carZ', lit(2)), 'distB'),
      setV('nearestD', V('distA')),
      ifThen(lt(V('distB'), V('distA')), [setV('nearestD', V('distB'))]),
      ifElse(lt(V('nearestD'), lit(ENTER_R2)), [
        setV('message', lit('Press E to take a car'))
      ], [
        setV('message', lit('Reach the gold beacon'))
      ])
    ], [
      ...distCalc(V('actorX'), V('actorZ'), lit(28.5), lit(-3.9), 'distA'),
      ifElse(lt(V('distA'), lit(72.25)), [
        ifElse(gt(V('wanted'), lit(0)), [
          ifElse(gt(V('money'), lit(49)), [
            setV('message', lit('Stop on the pad to respray ($50)'))
          ], [
            setV('message', lit('Respray pad needs $50'))
          ])
        ], [
          setV('message', lit('Pay n Spray: come back with heat'))
        ])
      ], [
        setV('message', lit('W/S drive  A/D steer  SPACE drift  E exit'))
      ])
    ])
  ])
];

function buildInitStatements() {
  const S = [
    stmt('looks_hide'),
    penUpS(),
    penClearS(),
    setV('money', lit(0)),
    setV('wanted', lit(0)),
    setV('health', lit(100)),
    setV('message', lit('Reach the gold beacon')),
    setV('msgTimer', lit(0)),
    setV('inCar', lit(0)),
    setV('px', lit(0.45)), setV('pz', lit(-1.75)), setV('pyaw', lit(0)), setV('pPhase', lit(0)),
    setV('frame', lit(0)),
    setV('ramCooldown', lit(0)),
    setV('evadeTimer', lit(0)),
    setV('markerIdx', lit(1)),
    setV('markerX', itemOf('mx', lit(1))),
    setV('markerZ', itemOf('mz', lit(1))),
    setV('pitchSin', sinOf(lit(PITCH_DEG))),
    setV('pitchCos', cosOf(lit(PITCH_DEG))),
    setV('camSin', lit(0)), setV('camCos', lit(1)), setV('exitDone', lit(0)),
    setV('camY', lit(5.2)), setV('camX', lit(0)), setV('camZ', lit(-10.8))
  ];
  // Cars: 1 = Comet (hot pink), 2 = Bolt (teal taxi), 3 = police.
  const initCars = [
    [2.2, -1.2, 0, 0, 0],
    [-2.2, -1.2, 0, 0, 0],
    [0, -34, 0, 0, 0]
  ];
  for (let c = 1; c <= 3; c++) {
    const [x, z, yaw, spd, spin] = initCars[c - 1];
    S.push(
      setList('carX', lit(c), lit(x)), setList('carZ', lit(c), lit(z)),
      setList('carYaw', lit(c), lit(yaw)), setList('carSpeed', lit(c), lit(spd)),
      setList('carSpin', lit(c), lit(spin)), setList('carPaint', lit(c), lit(0))
    );
  }
  for (let p = 1; p <= NPED; p++) {
    const ped = PEDESTRIANS[p - 1];
    S.push(
      setList('pX', lit(p), lit(r3(ped.x))), setList('pZ', lit(p), lit(r3(ped.z))),
      setList('pYaw', lit(p), lit(r3(ped.yaw))), setList('pPhase', lit(p), lit(r3(ped.phase)))
    );
  }
  return S;
}

function buildLoopStatements() {
  return [
    changeV('frame', lit(1)),
    ifElse(eq(V('inCar'), lit(0)), walkBranch(), driveBranch()),
    // Who is the camera and delivery target following?
    ifElse(eq(V('inCar'), lit(0)), [
      setV('actorX', V('px')), setV('actorZ', V('pz')), setV('actorYaw', V('pyaw'))
    ], [
      setV('actorX', itemOf('carX', V('inCar'))),
      setV('actorZ', itemOf('carZ', V('inCar'))),
      setV('actorYaw', itemOf('carYaw', V('inCar')))
    ]),
    ...CAMERA_FOLLOW,
    ...PED_UPDATE,
    ...POLICE_UPDATE,
    ...EVADE_CHECK,
    ...DELIVERY_CHECK,
    ...GARAGE_CHECK,
    ...MESSAGE_HINTS,
    callProc(RENDER_FRAME, {})
  ];
}

function buildMainScript() {
  return [...buildInitStatements(), forever([callProc(TICK_PROC, {})])];
}

function exitAttempt(xExpr, zExpr) {
  return [
    ifThen(eq(V('exitDone'), lit(0)), [
      setV('newX', xExpr),
      setV('newZ', zExpr),
      ...collisionCheck(PLAYER_R),
      ifThen(eq(V('blocked'), lit(0)), [
        setV('px', V('newX')), setV('pz', V('newZ')),
        setList('carSpeed', V('inCar'), lit(0)),
        setV('pyaw', V('cyTmp')),
        setV('pPhase', lit(0)),
        setV('inCar', lit(0)),
        setV('msgTimer', lit(0)),
        setV('exitDone', lit(1))
      ])
    ])
  ];
}

function buildEnterExitScript() {
  return [
    ifElse(eq(V('inCar'), lit(0)), [
      // Pick the nearest of the two drivable cars.
      ...distCalc(V('px'), V('pz'), itemOf('carX', lit(1)), itemOf('carZ', lit(1)), 'distA'),
      ...distCalc(V('px'), V('pz'), itemOf('carX', lit(2)), itemOf('carZ', lit(2)), 'distB'),
      ifElse(lt(V('distA'), V('distB')), [
        setV('nearest', lit(1)), setV('nearestD', V('distA'))
      ], [
        setV('nearest', lit(2)), setV('nearestD', V('distB'))
      ]),
      ifThen(lt(V('nearestD'), lit(ENTER_R2)), [
        setV('inCar', V('nearest')),
        setList('carSpeed', V('nearest'), lit(0)),
        setV('pPhase', lit(0)),
        setV('msgTimer', lit(0))
      ])
    ], [
      // Step out: try right, left, behind, then front. Stay in the car if every side is blocked.
      setV('cxTmp', itemOf('carX', V('inCar'))),
      setV('czTmp', itemOf('carZ', V('inCar'))),
      setV('cyTmp', itemOf('carYaw', V('inCar'))),
      setV('exitDone', lit(0)),
      ...exitAttempt(add(V('cxTmp'), mul(cosOf(V('cyTmp')), lit(2.45))), sub(V('czTmp'), mul(sinOf(V('cyTmp')), lit(2.45)))),
      ...exitAttempt(sub(V('cxTmp'), mul(cosOf(V('cyTmp')), lit(2.45))), add(V('czTmp'), mul(sinOf(V('cyTmp')), lit(2.45)))),
      ...exitAttempt(sub(V('cxTmp'), mul(sinOf(V('cyTmp')), lit(3.3))), sub(V('czTmp'), mul(cosOf(V('cyTmp')), lit(3.3)))),
      ...exitAttempt(add(V('cxTmp'), mul(sinOf(V('cyTmp')), lit(3.3))), add(V('czTmp'), mul(cosOf(V('cyTmp')), lit(3.3))))
    ])
  ];
}

function buildSpriteBlocks() {
  const c = new Compiler();
  defineRenderer(c);

  const flagHat = c.addHat('event_whenflagclicked', { x: 40, y: 40 });
  const mainFirst = c.compileStack(buildMainScript(), flagHat);
  if (!mainFirst) throw new Error('Main script is empty');
  c.blocks[flagHat].next = mainFirst;

  const keyHat = c.addHat('event_whenkeypressed', { x: 40, y: 700, fields: { KEY_OPTION: ['e', null] } });
  const keyFirst = c.compileStack([callProc(EXIT_PROC, {})], keyHat);
  if (!keyFirst) throw new Error('Enter/exit script is empty');
  c.blocks[keyHat].next = keyFirst;

  return c.blocks;
}
// ---------------------------------------------------------------------------
// 12. Assets, project.json and zip writer
// ---------------------------------------------------------------------------

const md5 = buffer => createHash('md5').update(buffer).digest('hex');

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makeTransparentPng() {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);      // width
  ihdr.writeUInt32BE(1, 4);      // height
  ihdr[8] = 8;                   // bit depth
  ihdr[9] = 6;                   // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.from([0, 0, 0, 0, 0]); // one scanline: filter 0 + RGBA(0,0,0,0)
  const idat = deflateRawSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function makeBackdropSvg() {
  // Horizon sits at Scratch y = +104 (SVG y = 76). The area below it is baked in
  // plaza colour, so normal frames need no screen-sized base fill.
  const HORIZON_Y = 76;
  const stars = [];
  let seed = 1234567;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 118; i++) {
    const x = (rnd() * 480).toFixed(1);
    const y = (rnd() * 72).toFixed(1);
    const r = (0.35 + rnd() * 1.25).toFixed(2);
    const o = (0.30 + rnd() * 0.70).toFixed(2);
    stars.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" opacity="${o}"/>`);
  }
  const sunStripes = [56, 63, 70, 77, 84, 91].map((y, i) =>
    `<rect x="171" y="${y}" width="88" height="${1.8 + i * 1.35}" fill="#2b1758" opacity="0.55"/>`).join('');
  // Soft neon clouds near the horizon.
  const clouds = [
    [58, 50, 46, 5, '#ff9ec4', 0.16], [142, 44, 58, 4.5, '#c78bff', 0.13],
    [288, 52, 52, 5, '#ffb38a', 0.15], [382, 43, 62, 4, '#a88bff', 0.12],
    [340, 60, 44, 3.4, '#ff8fb8', 0.18], [94, 61, 54, 3.2, '#ffd0a8', 0.14]
  ].map(c => `<ellipse cx="${c[0]}" cy="${c[1]}" rx="${c[2]}" ry="${c[3]}" fill="${c[4]}" opacity="${c[5]}"/>`).join('');
  // Distant searchlight beams behind the skyline.
  const beams = [
    [54, 26, 5, 6, '#ffe4ff', 0.10], [188, 178, 6, 2, '#bff4ff', 0.08],
    [312, 340, 6, 4, '#ffd8ee', 0.09], [438, 468, 5, 2, '#cdb8ff', 0.08]
  ].map(b => `<polygon points="${b[0]},${HORIZON_Y} ${b[1] - b[2]},${b[3]} ${b[1] + b[2]},${b[3]}" fill="${b[4]}" opacity="${b[5]}"/>`).join('');
  const layers = {
    far: { polys: [], wins: [] }, mid: { polys: [], wins: [] }, front: { polys: [], wins: [] }
  };
  const addTower = (layer, x0, x1, top, color, antenna, winStyle) => {
    layer.polys.push(`<polygon points="${x0},${HORIZON_Y} ${x0},${top} ${x1},${top} ${x1},${HORIZON_Y}" fill="${color}"/>`);
    if (antenna) {
      const mx = ((x0 + x1) / 2).toFixed(1);
      const ah = (3 + ((x1 - x0) % 5)).toFixed(1);
      layer.polys.push(`<polygon points="${(+mx - 0.5).toFixed(1)},${top} ${(+mx - 0.5).toFixed(1)},${(top - ah).toFixed(1)} ${(+mx + 0.5).toFixed(1)},${(top - ah).toFixed(1)} ${(+mx + 0.5).toFixed(1)},${top}" fill="${color}"/>`);
    }
    if (winStyle) {
      const cols = Math.max(1, Math.floor((x1 - x0 - 4) / 5));
      const rows = Math.max(1, Math.floor((HORIZON_Y - top - 5) / 4.5));
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const turn = rnd();
          if (turn < winStyle.lit) {
            const wx = (x0 + 2.5 + c * 5).toFixed(1);
            const wy = (top + 3 + r * 4.5).toFixed(1);
            const col = turn < winStyle.lit * 0.55 ? winStyle.a : (turn < winStyle.lit * 0.8 ? winStyle.b : winStyle.c);
            layer.wins.push(`<rect x="${wx}" y="${wy}" width="2.2" height="2.6" fill="${col}" opacity="${(0.55 + rnd() * 0.35).toFixed(2)}"/>`);
          }
        }
      }
    }
  };
  // Far layer: dense, hazy violet towers.
  for (let x = 0; x < 480;) {
    const w = 11 + Math.floor(rnd() * 16);
    const top = HORIZON_Y - (10 + rnd() * 24);
    addTower(layers.far, x, Math.min(480, x + w), r2(top), rnd() < 0.5 ? '#2a1f5e' : '#2f2368', rnd() < 0.22, { lit: 0.16, a: '#ffd98a', b: '#b58cff', c: '#8fe6ff' });
    x += w - 1 + Math.floor(rnd() * 3);
  }
  // Mid layer: darker towers with lit windows.
  for (let x = -4; x < 480;) {
    const w = 15 + Math.floor(rnd() * 18);
    const top = HORIZON_Y - (14 + rnd() * 23);
    addTower(layers.mid, x, x + w, r2(top), ['#1b1547', '#20184f', '#17123e'][Math.floor(rnd() * 3)], rnd() < 0.3, { lit: 0.26, a: '#ffd166', b: '#ff8fc7', c: '#6fe7ff' });
    x += w - 1 + Math.floor(rnd() * 4);
  }
  // Front layer: near-black rooftops with many warm and cool lights.
  for (let x = -8; x < 480;) {
    const w = 19 + Math.floor(rnd() * 22);
    const top = HORIZON_Y - (9 + rnd() * 18);
    addTower(layers.front, x, x + w, r2(top), ['#100d2b', '#120e30', '#0d0b26'][Math.floor(rnd() * 3)], rnd() < 0.35, { lit: 0.34, a: '#ffd166', b: '#6fe7ff', c: '#ff8fc7' });
    x += w - 1 + Math.floor(rnd() * 6);
  }
  // Two rooftop billboards on the front skyline.
  const billboards =
    `<polygon points="64,62 92,62 92,52 64,52" fill="#1a1238"/><polygon points="67,60 89,60 89,54 67,54" fill="#ff5d8f" opacity="0.85"/>` +
    `<polygon points="366,64 398,64 398,53 366,53" fill="#141033"/><polygon points="369,62 395,62 395,55 369,55" fill="#54f0ff" opacity="0.8"/>`;
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">' +
    '<defs>' +
    '<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#040615"/><stop offset="0.30" stop-color="#15103f"/>' +
    '<stop offset="0.55" stop-color="#47206c"/><stop offset="0.76" stop-color="#b33a6e"/>' +
    '<stop offset="1" stop-color="#ff8a5c"/></linearGradient>' +
    '<radialGradient id="sun" cx="50%" cy="40%" r="62%"><stop offset="0" stop-color="#fff3a0"/>' +
    '<stop offset="0.55" stop-color="#ffb347"/><stop offset="1" stop-color="#ff4f9a"/></radialGradient>' +
    '<radialGradient id="halo"><stop offset="0" stop-color="#ff7ab8" stop-opacity="0.42"/><stop offset="1" stop-color="#ff7ab8" stop-opacity="0"/></radialGradient>' +
    '<linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a6b" stop-opacity="0"/>' +
    '<stop offset="1" stop-color="#ff9a6b" stop-opacity="0.45"/></linearGradient>' +
    '<clipPath id="sunclip"><circle cx="215" cy="58" r="44"/></clipPath>' +
    '<linearGradient id="vignette" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000000" stop-opacity="0"/>' +
    '<stop offset="1" stop-color="#000000" stop-opacity="0.35"/></linearGradient>' +
    '</defs>' +
    '<rect width="480" height="360" fill="#070818"/>' +
    '<rect x="0" y="0" width="480" height="96" fill="url(#sky)"/>' +
    stars.join('') +
    clouds +
    '<circle cx="215" cy="58" r="74" fill="url(#halo)"/>' +
    '<circle cx="215" cy="58" r="44" fill="url(#sun)"/>' +
    '<g clip-path="url(#sunclip)">' + sunStripes + '</g>' +
    beams +
    layers.far.polys.join('') + layers.far.wins.join('') +
    layers.mid.polys.join('') + layers.mid.wins.join('') +
    layers.front.polys.join('') + layers.front.wins.join('') + billboards +
    `<rect x="0" y="66" width="480" height="10" fill="url(#haze)"/>` +
    '<rect y="0" width="480" height="96" fill="url(#vignette)"/>' +
    `<rect x="0" y="${HORIZON_Y}" width="480" height="284" fill="#2e2a52" opacity="1"/>` +
    '</svg>',
    'utf8'
  );
}

function r2(v) { return Math.round(v * 10) / 10; }

function buildProject() {
  const blocks = buildSpriteBlocks();

  const backdropSvg = makeBackdropSvg();
  const penPng = makeTransparentPng();
  const backdrop = { name: 'Neon Sky', data: backdropSvg, ext: 'svg', md5: md5(backdropSvg), center: [240, 180] };
  const penCostume = { name: 'pen', data: penPng, ext: 'png', md5: md5(penPng), center: [0, 0] };

  const stageVariables = {};
  for (const v of Object.values(VARS)) stageVariables[v.id] = [v.name, v.initial];
  const stageLists = {};
  for (const l of Object.values(LISTS)) stageLists[l.id] = [l.name, l.value];

  const stage = {
    isStage: true,
    name: 'Stage',
    variables: stageVariables,
    lists: stageLists,
    broadcasts: {},
    blocks: {},
    comments: {},
    currentCostume: 0,
    costumes: [{
      assetId: backdrop.md5,
      name: backdrop.name,
      md5ext: `${backdrop.md5}.${backdrop.ext}`,
      dataFormat: backdrop.ext,
      rotationCenterX: backdrop.center[0],
      rotationCenterY: backdrop.center[1]
    }],
    sounds: [],
    volume: 100,
    layerOrder: 0,
    tempo: 60,
    videoTransparency: 50,
    videoState: 'on',
    textToSpeechLanguage: null
  };

  const sprite = {
    isStage: false,
    name: 'Pen',
    variables: {},
    lists: {},
    broadcasts: {},
    blocks,
    comments: {},
    currentCostume: 0,
    costumes: [{
      assetId: penCostume.md5,
      name: penCostume.name,
      bitmapResolution: 1,
      md5ext: `${penCostume.md5}.${penCostume.ext}`,
      dataFormat: penCostume.ext,
      rotationCenterX: penCostume.center[0],
      rotationCenterY: penCostume.center[1]
    }],
    sounds: [],
    volume: 100,
    layerOrder: 1,
    visible: false,
    x: 0,
    y: 0,
    size: 100,
    direction: 90,
    draggable: false,
    rotationStyle: 'all around'
  };

  const project = {
    targets: [stage, sprite],
    monitors: MONITORS,
    extensions: ['pen'],
    meta: { semver: '3.0.0', vm: '5.0.300', agent: 'make-sb3.mjs' }
  };

  const assets = [
    { name: `${backdrop.md5}.${backdrop.ext}`, data: backdrop.data },
    { name: `${penCostume.md5}.${penCostume.ext}`, data: penCostume.data }
  ];

  return { project, assets };
}
function crc32(buffer) {
  if (!crc32.table) {
    crc32.table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      crc32.table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = crc32.table[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipWrite(entries) {
  // Fixed DOS timestamp: 2026-01-01 00:00:00. Keeps the build deterministic.
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const compressed = deflateRawSync(raw);
    const useDeflate = compressed.length < raw.length;
    const body = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);           // version needed
    local.writeUInt16LE(0x0800, 6);       // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);         // version made by
    central.writeUInt16LE(20, 6);         // version needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);         // extra
    central.writeUInt16LE(0, 32);         // comment
    central.writeUInt16LE(0, 34);         // disk start
    central.writeUInt16LE(0, 36);         // internal attrs
    central.writeUInt32LE(0, 38);         // external attrs
    central.writeUInt32LE(offset, 42);    // local header offset
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }

  const centralSize = centralParts.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function zipRead(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Zip EOCD not found');
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (centralOffset + centralSize > eocd) throw new Error('Zip central directory is out of range');

  const files = new Map();
  let pos = centralOffset;
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) throw new Error('Bad central directory header');
    const method = buffer.readUInt16LE(pos + 10);
    const crc = buffer.readUInt32LE(pos + 16);
    const compSize = buffer.readUInt32LE(pos + 20);
    const rawSize = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');

    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Bad local header for ${name}`);
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const body = buffer.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = Buffer.from(body);
    else if (method === 8) data = inflateRawSync(body);
    else throw new Error(`Unsupported zip method ${method} for ${name}`);
    if (data.length !== rawSize) throw new Error(`Size mismatch for ${name}`);
    if ((crc32(data) >>> 0) !== crc) throw new Error(`CRC mismatch for ${name}`);
    if (files.has(name)) throw new Error(`Duplicate zip entry ${name}`);
    files.set(name, data);

    pos += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}
// ---------------------------------------------------------------------------
// 13. Format and content validator
// ---------------------------------------------------------------------------

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const ALLOWED_OPCODES = new Set([
  'event_whenflagclicked', 'event_whenkeypressed',
  'procedures_definition', 'procedures_prototype', 'procedures_call',
  'argument_reporter_string_number', 'argument_reporter_boolean',
  'control_if', 'control_if_else', 'control_repeat', 'control_forever',
  'data_setvariableto', 'data_changevariableby', 'data_itemoflist', 'data_replaceitemoflist',
  'data_addtolist', 'data_deletealloflist',
  'operator_add', 'operator_subtract', 'operator_multiply', 'operator_divide', 'operator_mod',
  'operator_equals', 'operator_lt', 'operator_gt', 'operator_and', 'operator_or', 'operator_not',
  'operator_mathop', 'operator_round',
  'sensing_keypressed', 'sensing_keyoptions',
  'motion_gotoxy',
  'pen_penUp', 'pen_penDown', 'pen_clear', 'pen_setPenColorToColor', 'pen_setPenSizeTo',
  'looks_hide'
]);

const ALLOWED_MATHOPS = new Set(['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'ln', 'log', 'e ^', '10 ^', 'abs', 'floor', 'ceiling', 'sqrt']);

function validateSb3(buffer) {
  const files = zipRead(buffer);
  const problems = [];
  const fail = msg => problems.push(msg);
  const assert = (cond, msg) => { if (!cond) fail(msg); };

  assert(files.has('project.json'), 'missing project.json');
  if (!files.has('project.json')) throw new Error('Invalid sb3: ' + problems.join('; '));

  let project;
  try { project = JSON.parse(files.get('project.json').toString('utf8')); }
  catch (e) { throw new Error('project.json is not valid JSON: ' + e.message); }

  // --- Top-level structure ------------------------------------------------
  assert(project.targets && project.targets.length === 2, 'expected exactly 2 targets');
  const stage = project.targets.find(t => t.isStage);
  const pen = project.targets.find(t => !t.isStage);
  assert(!!stage, 'stage target missing');
  assert(!!pen, 'sprite target missing');
  assert(stage && stage.name === 'Stage', 'stage must be named Stage');
  assert(pen && pen.name === 'Pen', 'sprite must be named Pen');
  assert(Array.isArray(project.extensions) && project.extensions.includes('pen'), 'pen extension not enabled');
  assert(pen && pen.visible === false, 'Pen sprite must be hidden (visible:false)');

  // --- Costumes / assets --------------------------------------------------
  for (const target of project.targets) {
    assert(Array.isArray(target.costumes) && target.costumes.length >= 1, `${target.name} has no costume`);
    for (const c of target.costumes || []) {
      assert(!!c.md5ext && files.has(c.md5ext), `missing asset ${c.md5ext}`);
      if (c.md5ext && files.has(c.md5ext)) {
        assert(md5(files.get(c.md5ext)) === c.assetId, `md5 mismatch for ${c.md5ext}`);
      }
    }
  }
  assert(files.has('project.json') && files.size === 1 + new Set(project.targets.flatMap(t => (t.costumes || []).map(c => c.md5ext))).size, 'unexpected extra files in archive');

  // --- Variables and lists ------------------------------------------------
  assert(Object.keys(pen.variables || {}).length === 0, 'Pen sprite must not own variables');
  assert(Object.keys(pen.lists || {}).length === 0, 'Pen sprite must not own lists');
  const stageVars = stage.variables || {};
  const stageLists = stage.lists || {};
  const varNames = new Map();
  for (const [id, [name]] of Object.entries(stageVars)) varNames.set(name, id);
  const listNames = new Map();
  for (const [id, [name]] of Object.entries(stageLists)) listNames.set(name, id);
  assert(varNames.size === Object.keys(stageVars).length, 'duplicate variable names on stage');
  assert(listNames.size === Object.keys(stageLists).length, 'duplicate list names on stage');
  for (const hud of ['money', 'wanted', 'health', 'message']) {
    assert(varNames.has(hud), `missing HUD variable ${hud}`);
  }
  for (const name of Object.keys(LIST_VALUES)) {
    assert(listNames.has(name), `missing stage list ${name}`);
    if (listNames.has(name)) {
      const value = stageLists[listNames.get(name)][1];
      assert(Array.isArray(value), `list ${name} has no value array`);
    }
  }
  for (const name of Object.keys(VARIABLE_DEFAULTS)) {
    assert(varNames.has(name), `missing variable ${name}`);
  }

  // --- Monitors ------------------------------------------------------------
  assert(Array.isArray(project.monitors) && project.monitors.length === 4, 'expected 4 monitors');
  const monitorVars = new Set();
  for (const m of project.monitors || []) {
    assert(m.opcode === 'data_variable' && m.spriteName === null, 'monitor must be a stage variable monitor');
    assert(m.visible === true, `monitor ${m.id} is not visible`);
    assert(stageVars[m.id] && stageVars[m.id][0] === m.params.VARIABLE, `monitor references bad variable ${m.id}`);
    monitorVars.add(m.params.VARIABLE);
    assert(Number.isFinite(m.x) && Number.isFinite(m.y), 'monitor has bad position');
  }
  for (const hud of ['money', 'wanted', 'health', 'message']) assert(monitorVars.has(hud), `no monitor for ${hud}`);

  // --- Blocks --------------------------------------------------------------
  const blocks = pen.blocks || {};
  const blockIds = new Set(Object.keys(blocks));
  let blockCount = 0;
  let varRefs = 0;
  let listRefs = 0;
  let procCalls = 0;
  let procDefs = 0;
  let procProtos = 0;
  const mathopsUsed = new Set();

  const checkBlockIdRef = (id, where) => {
    assert(blockIds.has(id), `${where} references missing block ${id}`);
  };

  for (const [id, b] of Object.entries(blocks)) {
    blockCount++;
    assert(b && typeof b === 'object', `block ${id} is not an object`);
    assert(ALLOWED_OPCODES.has(b.opcode), `unexpected opcode ${b.opcode} in block ${id}`);
    assert(b.parent === null || blockIds.has(b.parent), `block ${id} has missing parent ${b.parent}`);
    assert(b.next === null || blockIds.has(b.next), `block ${id} has missing next ${b.next}`);
    if (b.topLevel) {
      assert(b.parent === null, `topLevel block ${id} has a parent`);
      assert(Number.isFinite(b.x) && Number.isFinite(b.y), `topLevel block ${id} lacks x/y`);
    } else {
      assert(b.parent !== null, `non-topLevel block ${id} lacks parent`);
    }
    if (b.next) {
      const nb = blocks[b.next];
      assert(nb && nb.parent === id, `next link of ${id} has wrong parent`);
    }
    if (b.parent) {
      const pb = blocks[b.parent];
      assert(pb, `parent of ${id} missing`);
    }

    for (const [inName, input] of Object.entries(b.inputs || {})) {
      assert(Array.isArray(input) && input.length >= 2, `bad input ${b.opcode}.${inName} in ${id}`);
      const shadowType = input[0];
      const val = input[1];
      if (typeof val === 'string') {
        checkBlockIdRef(val, `${b.opcode}.${inName} of ${id}`);
        if (![1, 2, 3].includes(shadowType)) fail(`input ${b.opcode}.${inName} of ${id} has odd shadow type ${shadowType}`);
      } else if (Array.isArray(val)) {
        if (val[0] === 12) {
          varRefs++;
          assert(stageVars[val[2]] && stageVars[val[2]][0] === val[1], `bad variable reporter ${JSON.stringify(val)} in ${id}`);
        } else if (val[0] === 13) {
          listRefs++;
          assert(stageLists[val[2]] && stageLists[val[2]][0] === val[1], `bad list reporter ${JSON.stringify(val)} in ${id}`);
        } else {
          assert([4, 5, 6, 7, 8, 9, 10, 11].includes(val[0]), `unexpected shadow ${JSON.stringify(val)} in ${id}`);
          if (val[0] === 9) assert(HEX_RE.test(val[1]), `bad colour ${val[1]} in ${id}`);
          if ([4, 5, 6, 7, 8].includes(val[0])) assert(Number.isFinite(Number(val[1])), `non-numeric shadow ${val[1]} in ${id}`);
        }
      } else {
        fail(`input ${b.opcode}.${inName} of ${id} has bad value`);
      }
      if (input.length >= 3) {
        const sh = input[2];
        if (typeof sh === 'string') checkBlockIdRef(sh, `${b.opcode}.${inName} shadow of ${id}`);
        else if (Array.isArray(sh) && sh[0] === 12) {
          assert(stageVars[sh[2]] && stageVars[sh[2]][0] === sh[1], `bad shadow variable reporter in ${id}`);
        } else if (Array.isArray(sh) && sh[0] === 13) {
          assert(stageLists[sh[2]] && stageLists[sh[2]][0] === sh[1], `bad shadow list reporter in ${id}`);
        }
      }
    }

    for (const [fName, field] of Object.entries(b.fields || {})) {
      assert(Array.isArray(field) && field.length >= 2, `bad field ${b.opcode}.${fName} in ${id}`);
      if (b.opcode === 'data_setvariableto' || b.opcode === 'data_changevariableby') {
        assert(fName === 'VARIABLE' && stageVars[field[1]] && stageVars[field[1]][0] === field[0], `bad variable field in ${id}`);
      }
      if (b.opcode === 'data_itemoflist' || b.opcode === 'data_replaceitemoflist' || b.opcode === 'data_addtolist' || b.opcode === 'data_deletealloflist') {
        assert(fName === 'LIST' && stageLists[field[1]] && stageLists[field[1]][0] === field[0], `bad list field in ${id}`);
        listRefs++;
      }
      if (b.opcode === 'operator_mathop') {
        assert(ALLOWED_MATHOPS.has(field[0]), `bad mathop ${field[0]} in ${id}`);
        mathopsUsed.add(field[0]);
      }
      if (b.opcode === 'event_whenkeypressed') {
        assert(fName === 'KEY_OPTION' && field[0].length >= 1, `bad key field in ${id}`);
      }
      if (b.opcode === 'argument_reporter_string_number' || b.opcode === 'argument_reporter_boolean') {
        assert(fName === 'VALUE' && field[0].length > 0, `bad argument reporter in ${id}`);
      }
    }

    // Input-specific structural checks.
    if (b.opcode === 'sensing_keypressed') {
      const opt = b.inputs && b.inputs.KEY_OPTION;
      const kb = Array.isArray(opt) && typeof opt[1] === 'string' ? blocks[opt[1]] : null;
      assert(kb && kb.opcode === 'sensing_keyoptions' && kb.fields && kb.fields.KEY_OPTION && kb.fields.KEY_OPTION[0].length >= 1, `bad key option in ${id}`);
    }
    if (b.opcode === 'pen_setPenColorToColor') {
      const col = b.inputs && b.inputs.COLOR;
      let ok = false;
      if (Array.isArray(col)) {
        if (typeof col[1] === 'string' && blocks[col[1]] && ['argument_reporter_string_number', 'colour_picker'].includes(blocks[col[1]].opcode)) ok = true;
        if (Array.isArray(col[1]) && col[1][0] === 9 && HEX_RE.test(col[1][1])) ok = true;
        if (Array.isArray(col[2]) && col[2][0] === 9 && HEX_RE.test(col[2][1])) ok = true;
      }
      assert(ok, `pen colour is not a valid hex colour or colour reporter in ${id}`);
    }
    if (b.opcode === 'control_if' || b.opcode === 'control_if_else' || b.opcode === 'control_repeat' || b.opcode === 'control_forever') {
      for (const key of ['SUBSTACK', 'SUBSTACK2']) {
        if (key === 'SUBSTACK2' && b.opcode !== 'control_if_else') continue;
        const sub = b.inputs && b.inputs[key];
        assert(Array.isArray(sub) && sub[0] === 2 && typeof sub[1] === 'string' && blockIds.has(sub[1]), `${b.opcode} ${id} is missing ${key}`);
      }
    }
  }

  // --- Reachability (no orphan blocks) ------------------------------------
  const visited = new Set();
  const walkChain = startId => {
    let cur = startId;
    const guard = new Set();
    while (cur) {
      if (guard.has(cur)) { fail(`cycle in block chain at ${cur}`); break; }
      guard.add(cur);
      if (visited.has(cur)) break;
      visited.add(cur);
      const b = blocks[cur];
      if (!b) break;
      for (const input of Object.values(b.inputs || {})) {
        if (typeof input[1] === 'string') walkChain(input[1]);
        if (typeof input[2] === 'string') walkChain(input[2]);
      }
      cur = b.next;
    }
  };
  for (const [id, b] of Object.entries(blocks)) {
    if (b.topLevel) walkChain(id);
  }
  for (const id of blockIds) assert(visited.has(id), `orphan/unreachable block ${id} (${blocks[id].opcode})`);

  // --- Procedures ---------------------------------------------------------
  const protos = new Map();
  for (const [id, b] of Object.entries(blocks)) {
    if (b.opcode !== 'procedures_prototype') continue;
    procProtos++;
    const m = b.mutation || {};
    const argNames = JSON.parse(m.argumentnames || '[]');
    const argIds = JSON.parse(m.argumentids || '[]');
    const argDefaults = JSON.parse(m.argumentdefaults || '[]');
    assert(m.proccode && m.proccode.length > 0, `prototype ${id} has no proccode`);
    assert(m.warp === 'true' || m.warp === true, `procedure ${m.proccode} is not run-without-screen-refresh`);
    assert(argNames.length === argIds.length && argDefaults.length === argIds.length, `procedure ${m.proccode} argument arrays differ`);
    assert(!protos.has(m.proccode), `duplicate procedure ${m.proccode}`);
    protos.set(m.proccode, { id, argIds, argNames, warp: m.warp, called: 0 });
  }
  assert(procProtos === 11, `expected 11 custom blocks, found ${procProtos}`);

  for (const [id, b] of Object.entries(blocks)) {
    if (b.opcode === 'procedures_definition') {
      procDefs++;
      const cb = b.inputs && b.inputs.custom_block;
      const protoId = Array.isArray(cb) ? cb[1] : cb;
      assert(typeof protoId === 'string' && blocks[protoId] && blocks[protoId].opcode === 'procedures_prototype', `procedure definition ${id} has no prototype`);
      if (typeof protoId === 'string' && blocks[protoId]) {
        const m = blocks[protoId].mutation || {};
        assert(m.proccode, `prototype ${protoId} has no proccode`);
      }
    }
    if (b.opcode === 'procedures_call') {
      procCalls++;
      const m = b.mutation || {};
      const proto = protos.get(m.proccode);
      assert(!!proto, `call ${id} targets unknown procedure ${m.proccode}`);
      if (proto) {
        proto.called++;
        assert(m.warp === 'true' || m.warp === true, `call ${id} to ${m.proccode} is not warp`);
        assert(m.argumentids === JSON.stringify(proto.argIds), `call ${id} argumentids mismatch for ${m.proccode}`);
        assert(JSON.parse(m.argumentids || '[]').every(a => b.inputs && a in b.inputs), `call ${id} missing argument input for ${m.proccode}`);
      }
    }
  }
  assert(procProtos === procDefs, `prototype/definition count mismatch (${procProtos}/${procDefs})`);
  for (const [code, p] of protos) assert(p.called > 0, `procedure "${code}" is never called`);
  const expectedProcCodes = [
    'fill tri %s %s %s %s %s %s %s',
    'clip tri %s %s %s %s %s %s %s',
    'raster tri %s %s %s %s %s %s %s %s %s %s',
    'draw world %s %s',
    'draw building %s',
    'draw car %s',
    'draw human %s %s %s %s %s',
    'draw beacon',
    'render frame',
    'tick',
    'enter exit'
  ];
  for (const code of expectedProcCodes) assert(protos.has(code), `missing procedure "${code}"`);

  // --- Key opcodes needed for rendering / gameplay ------------------------
  const opcodesUsed = new Set(Object.values(blocks).map(b => b.opcode));
  for (const need of [
    'event_whenflagclicked', 'event_whenkeypressed', 'procedures_definition', 'procedures_call',
    'pen_penUp', 'pen_penDown', 'pen_clear', 'pen_setPenColorToColor', 'pen_setPenSizeTo',
    'motion_gotoxy', 'sensing_keypressed', 'data_replaceitemoflist', 'data_addtolist', 'data_deletealloflist',
    'control_forever', 'control_repeat', 'looks_hide'
  ]) {
    assert(opcodesUsed.has(need), `project does not use required block ${need}`);
  }
  for (const mop of ['sin', 'cos', 'atan', 'sqrt', 'abs', 'ln', 'ceiling']) {
    assert(mathopsUsed.has(mop), `project does not use mathop ${mop}`);
  }
  assert(varRefs > 500, `too few variable reporters (${varRefs}) - suspicious`);
  assert(listRefs > 10, `too few list fields (${listRefs})`);

  // --- Content checks on lists and geometry -------------------------------
  const list = name => stageLists[listNames.get(name)][1];
  const numList = name => {
    const arr = list(name);
    assert(Array.isArray(arr), `list ${name} missing`);
    for (const v of arr || []) assert(Number.isFinite(Number(v)), `list ${name} has non-numeric value ${v}`);
    return (arr || []).map(Number);
  };
  const colourList = name => {
    const arr = list(name);
    assert(Array.isArray(arr), `list ${name} missing`);
    for (const v of arr || []) assert(HEX_RE.test(v), `list ${name} has bad colour ${v}`);
    return arr || [];
  };

  // World
  const wN = numList('wX1').length;
  assert(wN === WORLD_TRIS.length, `wX1 length ${wN} != WORLD_TRIS ${WORLD_TRIS.length}`);
  for (const n of ['wX1', 'wY1', 'wZ1', 'wX2', 'wY2', 'wZ2', 'wX3', 'wY3', 'wZ3']) {
    assert(numList(n).length === wN, `${n} length mismatch`);
  }
  const wCols = colourList('wCol');
  assert(wCols.length === wN, 'wCol length mismatch');
  assert(wN > 1200, `world should have many detailed triangles, found ${wN}`);
  const gStart = numList('gStart'), gDet = numList('gDet'), gNear = numList('gNear'), gEnd = numList('gEnd');
  const gNX = numList('gNX'), gNZ = numList('gNZ'), gPX = numList('gPX'), gPZ = numList('gPZ');
  assert(gStart.length === GROUPS.length, 'gStart length mismatch');
  assert(gStart.length === NB * 5, `expected ${NB * 5} wall groups, found ${gStart.length}`);
  for (const n of ['gDet', 'gNear', 'gEnd']) assert(numList(n).length === GROUPS.length, `${n} length mismatch`);
  const groundTris = WORLD_BUILD.groundEnd;
  assert(groundTris === 106, `expected 106 ground triangles, found ${groundTris}`);
  assert(wN > groundTris + 500, 'world has too little geometry beyond the ground');
  for (let g = 0; g < gStart.length; g++) {
    assert(Number.isInteger(gStart[g]) && Number.isInteger(gDet[g]) && Number.isInteger(gNear[g]) && Number.isInteger(gEnd[g]), `group ${g + 1} indices are not integers`);
    assert(1 <= gStart[g] && gStart[g] <= gDet[g] && gDet[g] <= gNear[g] && gNear[g] <= gEnd[g] + 1 && gEnd[g] <= wN, `group ${g + 1} index range invalid (${gStart[g]},${gDet[g]},${gNear[g]},${gEnd[g]})`);
    assert(Number.isFinite(gPX[g]) && Number.isFinite(gPZ[g]), `group ${g + 1} has bad reference point`);
    if (g === 0) assert(gStart[g] === groundTris + 1, `first wall group must start at triangle ${groundTris + 1}`);
    else assert(gStart[g] === gEnd[g - 1] + 1, `group ${g + 1} does not follow group ${g}`);
    if (g % 5 === 4) {
      assert(gDet[g] === gStart[g] && gNear[g] === gStart[g], `roof group for building ${Math.floor(g / 5) + 1} must not be LOD-trimmed`);
      assert(gEnd[g] > gStart[g], `roof group for building ${Math.floor(g / 5) + 1} is empty`);
    } else {
      assert(Math.abs(gNX[g]) + Math.abs(gNZ[g]) > 0.1, `wall group ${g + 1} has zero normal`);
      assert(gDet[g] > gStart[g], `wall group ${g + 1} has no mid details`);
      assert(gDet[g] < gNear[g], `wall group ${g + 1} has no mid detail triangles`);
      assert(gNear[g] <= gEnd[g] + 1, `wall group ${g + 1} near detail range outside group`);
      assert(gEnd[g] - gNear[g] + 1 >= 2, `wall group ${g + 1} has no near extras`);
    }
  }
  assert(gEnd[gStart.length - 1] === wN, 'wall groups do not cover the full world mesh');
  // Buildings: count, dimensions and triangle richness.
  assert(BUILDINGS.length === 10, `expected 10 buildings, found ${BUILDINGS.length}`);
  assert(BUILDINGS.length === NB, 'building count mismatch');
  const bW = numList('bw'), bD = numList('bd');
  for (let b = 0; b < BUILDINGS.length; b++) {
    assert(bW[b] >= 5 && bD[b] >= 5, `building ${b + 1} is too small`);
    let totalTris = 0, detTris = 0, wallTris = 0;
    for (let k = 0; k < 5; k++) {
      const g = b * 5 + k;
      totalTris += gEnd[g] - gStart[g] + 1;
      if (k < 4) {
        wallTris += gEnd[g] - gStart[g] + 1;
        detTris += gEnd[g] - gDet[g] + 1;
      }
    }
    assert(totalTris >= 50, `building ${b + 1} has only ${totalTris} triangles`);
    assert(wallTris >= 24, `building ${b + 1} walls have only ${wallTris} triangles`);
    assert(detTris >= 24, `building ${b + 1} has only ${detTris} detail triangles`);
  }
  // Markers
  const mx = numList('mx'), mz = numList('mz');
  assert(mx.length === MARKERS.length && mz.length === MARKERS.length, 'marker lists length mismatch');
  assert(mx.length === 8, `expected 8 delivery stops, found ${mx.length}`);
  // Human template
  const humanLen = numList('hX1').length;
  for (const n of ['hX1', 'hY1', 'hZ1', 'hX2', 'hY2', 'hZ2', 'hX3', 'hY3', 'hZ3', 'hSlot', 'hPart']) {
    assert(numList(n).length === humanLen, `${n} length mismatch`);
  }
  assert(humanLen === HUMAN_TEMPLATE.length && humanLen >= 50, `human mesh has ${humanLen} triangles`);
  const hPal = colourList('hPal');
  assert(hPal.length === HUMAN_PALETTES.length * 7, 'human palette length mismatch');
  assert(HUMAN_PALETTES.length >= 4, 'need several human palettes');
  const hParts = new Set(numList('hPart'));
  for (const part of [1, 2, 3, 4]) assert(hParts.has(part), `human mesh has no animated limb part ${part}`);
  // Car templates
  const carLen = numList('cX1').length;
  for (const n of ['cX1', 'cY1', 'cZ1', 'cX2', 'cY2', 'cZ2', 'cX3', 'cY3', 'cZ3', 'cSlot', 'cPart']) {
    assert(numList(n).length === carLen, `${n} length mismatch`);
  }
  assert(carLen === CAR_COUNT, `car mesh count ${carLen} != ${CAR_COUNT}`);
  assert(carLen >= 240, `car meshes are too simple (${carLen} triangles total)`);
  const cStart = numList('carStart'), cEnd = numList('carEnd');
  assert(cStart.length === 3 && cEnd.length === 3, 'car range lists length mismatch');
  for (let m = 0; m < 3; m++) {
    const count = cEnd[m] - cStart[m] + 1;
    assert(count === CAR_TEMPLATES[m + 1].length, `car ${m + 1} range mismatch`);
    assert(count >= 90, `car ${m + 1} has only ${count} triangles`);
  }
  const cSlots = numList('cSlot');
  const cSlotSet = new Set(cSlots);
  for (const s of [1, 2, 3, 4, 5, 6, 7, 8, 9]) assert(cSlotSet.has(s), `car mesh has no colour slot ${s}`);
  const cParts = new Set(numList('cPart'));
  assert(cParts.has(0), 'car body part missing');
  for (const part of [1, 2, 3, 4]) assert(cParts.has(part), `car mesh has no wheel part ${part}`);
  const cPal = colourList('cPal');
  assert(cPal.length === CAR_PALETTES.length * 10, 'car palette length mismatch');
  assert(CAR_PALETTES.length >= 3, 'need several car palettes');
  // Beacon
  const mBeaconLen = numList('mX1').length;
  for (const n of ['mX1', 'mY1', 'mZ1', 'mX2', 'mY2', 'mZ2', 'mX3', 'mY3', 'mZ3', 'mPart']) {
    assert(numList(n).length === mBeaconLen, `${n} length mismatch`);
  }
  assert(mBeaconLen === BEACON_TEMPLATE.length && mBeaconLen >= 8, `beacon mesh has ${mBeaconLen} triangles`);
  const mCol = colourList('mCol');
  assert(mCol.length === mBeaconLen, 'mCol length mismatch');
  // Dynamic state initial values
  assert(numList('carX').length === 3 && numList('carZ').length === 3, 'car state lists length mismatch');
  assert(numList('carYaw').length === 3 && numList('carSpeed').length === 3 && numList('carSpin').length === 3, 'car state lists length mismatch');
  assert(numList('pX').length === NPED && numList('pZ').length === NPED, 'ped position lists length mismatch');
  assert(numList('pYaw').length === NPED && numList('pPhase').length === NPED, 'ped angle lists length mismatch');
  assert(numList('objDist').length === N_OBJ && numList('sortIdx').length === N_OBJ, 'object sort list length mismatch');
  for (const n of ['clX', 'clY', 'clX2', 'clY2']) assert(numList(n).length >= 3, `clip buffer list ${n} is missing`);
  assert(N_OBJ === NB + 4 + NPED + 1, 'object count mismatch');
  assert(NPED >= 4, 'not enough pedestrians');

  // --- Numeric sanity on mesh coordinates ---------------------------------
  for (const n of ['wX1', 'wY1', 'wZ1', 'wX2', 'wY2', 'wZ2', 'wX3', 'wY3', 'wZ3']) {
    for (const v of numList(n)) assert(Number.isFinite(v) && Math.abs(v) < 1000, `coordinate out of range in ${n}`);
  }
  // Every mesh triangle must have a non-zero area.
  const triArea = (xa, ya, za, xb, yb, zb, xc, yc, zc) => {
    const ux = xb - xa, uy = yb - ya, uz = zb - za;
    const vx = xc - xa, vy = yc - ya, vz = zc - za;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    return 0.5 * Math.hypot(cx, cy, cz);
  };
  const checkMesh = (prefix, count, label) => {
    const X1 = numList(prefix + 'X1'), Y1 = numList(prefix + 'Y1'), Z1 = numList(prefix + 'Z1');
    const X2 = numList(prefix + 'X2'), Y2 = numList(prefix + 'Y2'), Z2 = numList(prefix + 'Z2');
    const X3 = numList(prefix + 'X3'), Y3 = numList(prefix + 'Y3'), Z3 = numList(prefix + 'Z3');
    let bad = 0;
    for (let i = 0; i < count; i++) {
      const a = triArea(X1[i], Y1[i], Z1[i], X2[i], Y2[i], Z2[i], X3[i], Y3[i], Z3[i]);
      if (!(a > 1e-6)) bad++;
    }
    assert(bad === 0, `${label} has ${bad} degenerate triangles`);
  };
  checkMesh('w', wN, 'world');
  checkMesh('h', humanLen, 'human template');
  checkMesh('c', carLen, 'car templates');
  checkMesh('m', mBeaconLen, 'beacon template');

  // Backdrop sanity: horizon must be below the sunset glow, aspect 480x360.
  const backdrop = (stage.costumes || [])[0];
  assert(backdrop && backdrop.dataFormat === 'svg', 'stage backdrop must be an SVG');
  const svg = backdrop ? files.get(backdrop.md5ext).toString('utf8') : '';
  assert(svg.includes('<svg') && svg.includes('width="480"') && svg.includes('height="360"'), 'backdrop SVG dimensions wrong');
  assert(svg.includes('linearGradient') && svg.includes('<circle'), 'backdrop SVG is not the neon sunset sky');

  // Expected visible basic topology.
  assert(Object.keys(stageVars).length === Object.keys(VARIABLE_DEFAULTS).length, 'stage variable count mismatch');
  assert(Object.keys(stageLists).length === Object.keys(LIST_VALUES).length, 'stage list count mismatch');

  if (problems.length) {
    throw new Error(`sb3 validation failed with ${problems.length} problem(s):\n - ` + problems.slice(0, 40).join('\n - '));
  }
  return {
    targets: project.targets.length,
    blocks: blockCount,
    variables: Object.keys(stageVars).length,
    lists: Object.keys(stageLists).length,
    procedures: procProtos,
    procedureCalls: procCalls,
    worldTriangles: wN,
    groundTriangles: WORLD_BUILD.groundEnd,
    buildings: NB,
    buildingGroups: gStart.length,
    humanTriangles: humanLen,
    humanPalettes: HUMAN_PALETTES.length,
    carTriangles: [CAR_TEMPLATES[1].length, CAR_TEMPLATES[2].length, CAR_TEMPLATES[3].length],
    carPalettes: CAR_PALETTES.length,
    beaconTriangles: mBeaconLen,
    pedestrians: NPED,
    stops: MARKERS.length
  };
}

// ---------------------------------------------------------------------------
// 14. Main
// ---------------------------------------------------------------------------

function main() {
  const { project, assets } = buildProject();
  const projectJson = Buffer.from(JSON.stringify(project));
  const sb3 = zipWrite([
    { name: 'project.json', data: projectJson },
    ...assets
  ]);
  const summary = validateSb3(sb3);
  writeFileSync(OUTPUT, sb3);
  const sizeKb = (sb3.length / 1024).toFixed(1);
  console.log(`Wrote ${OUTPUT}`);
  console.log(`  archive bytes   : ${sb3.length} (${sizeKb} KB)`);
  console.log(`  project.json    : ${projectJson.length} bytes`);
  console.log(`  blocks          : ${summary.blocks} (${summary.procedures} warp procedures, ${summary.procedureCalls} calls)`);
  console.log(`  variables/lists : ${summary.variables} / ${summary.lists}`);
  console.log(`  buildings       : ${summary.buildings} (${summary.buildingGroups} cullable wall/roof groups)`);
  console.log(`  world triangles : ${summary.worldTriangles} (${summary.groundTriangles} ground, ${summary.worldTriangles - summary.groundTriangles} props/buildings)`);
  console.log(`  human mesh      : ${summary.humanTriangles} triangles, ${summary.humanPalettes} palettes (player + 4 pedestrians)`);
  console.log(`  car meshes      : ${summary.carTriangles.join(' / ')} triangles, ${summary.carPalettes} paint palettes`);
  console.log(`  beacon mesh     : ${summary.beaconTriangles} triangles`);
  console.log(`  pedestrians     : ${summary.pedestrians}, delivery stops: ${summary.stops}`);
}

main();
