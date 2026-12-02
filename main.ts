// Rubik's Cube solver for make.fun — rubiks-cube-solver-01-run-20261129
// Pure TypeScript (plain JS syntax, no dependencies), Kociemba two-phase.
// Node 22 runs: node /bot/main.ts   (no install step, no network)
// Deterministic: fixed move order, node-count budgets (not wall-clock) decide
// the search; wall-clock is only an emergency abort that should never fire
// in a normal 10-cube run.
import * as fs from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------- utilities
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const POW2 = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];
function binom(n, k) {
  if (k < 0 || k > n || n < 0) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
function permEncode(a, n) {
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function permDecode(idx, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n - 1; i++) {
    const f = FACT[n - 1 - i];
    const q = Math.floor(idx / f);
    idx %= f;
    out[i] = avail[q];
    avail.splice(q, 1);
  }
  out[n - 1] = avail[0];
  return out;
}

// ---------------------------------------------------------------- facelets
// Face order U,R,F,D,L,B. Facelet i: position + outward normal.
const FACE_CHARS = ["U", "R", "F", "D", "L", "B"];
const faceletPos = []; // [x,y,z, nx,ny,nz]
(function buildFacelets() {
  function push(x, y, z, nx, ny, nz) { faceletPos.push([x, y, z, nx, ny, nz]); }
  for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) push(x, 1, z, 0, 1, 0); // U
  for (let y = 1; y >= -1; y--) for (let z = 1; z >= -1; z--) push(1, y, z, 1, 0, 0); // R
  for (let y = 1; y >= -1; y--) for (let x = -1; x <= 1; x++) push(x, y, 1, 0, 0, 1); // F
  for (let z = 1; z >= -1; z--) for (let x = -1; x <= 1; x++) push(x, -1, z, 0, -1, 0); // D
  for (let y = 1; y >= -1; y--) for (let z = -1; z <= 1; z++) push(-1, y, z, -1, 0, 0); // L
  for (let y = 1; y >= -1; y--) for (let x = 1; x >= -1; x--) push(x, y, -1, 0, 0, -1); // B
})();
const faceletIndexByPosNormal = new Map();
for (let i = 0; i < 54; i++) {
  const f = faceletPos[i];
  faceletIndexByPosNormal.set(f.join(","), i);
}
function faceletIndexFor(pos, axis) {
  // pos [x,y,z], axis 'X'|'Y'|'Z': the facelet on that face of the cubie
  let n;
  if (axis === "X") n = [Math.sign(pos[0]), 0, 0];
  else if (axis === "Y") n = [0, Math.sign(pos[1]), 0];
  else n = [0, 0, Math.sign(pos[2])];
  return faceletIndexByPosNormal.get([pos[0], pos[1], pos[2], n[0], n[1], n[2]].join(","));
}
function solvedFacelets() {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) {
    const f = faceletPos[i];
    out[i] = f[3] === 1 ? "R" : f[3] === -1 ? "L" : f[4] === 1 ? "U" : f[4] === -1 ? "D" : f[5] === 1 ? "F" : "B";
  }
  return out;
}
// Quarter-turn rotations, clockwise as seen from outside the named face.
const ROT = {
  U: (p) => [-p[2], p[1], p[0]],
  D: (p) => [p[2], p[1], -p[0]],
  R: (p) => [p[0], p[2], -p[1]],
  L: (p) => [p[0], -p[2], p[1]],
  F: (p) => [p[1], -p[0], p[2]],
  B: (p) => [-p[1], p[0], p[2]],
};
const LAYER = { U: (p) => p[1] === 1, D: (p) => p[1] === -1, R: (p) => p[0] === 1, L: (p) => p[0] === -1, F: (p) => p[2] === 1, B: (p) => p[2] === -1 };
function baseFaceletPerm(face) {
  const rot = ROT[face];
  const inLayer = LAYER[face];
  const perm = new Array(54); // perm[dest] = src
  for (let src = 0; src < 54; src++) {
    const f = faceletPos[src];
    const pos = [f[0], f[1], f[2]];
    const nor = [f[3], f[4], f[5]];
    let dest = src;
    if (inLayer(pos)) {
      const np = rot(pos), nn = rot(nor);
      dest = faceletIndexByPosNormal.get([np[0], np[1], np[2], nn[0], nn[1], nn[2]].join(","));
    }
    perm[dest] = src;
  }
  return perm;
}
function composePerm(a, b) { // apply a, then b: result[dest] = a[b[dest]]
  const r = new Array(54);
  for (let i = 0; i < 54; i++) r[i] = a[b[i]];
  return r;
}
function applyPerm(facelets, perm) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = facelets[perm[i]];
  return out;
}
// 18 moves: face order U,R,F,D,L,B, power 0=90deg, 1=180, 2=270
const MOVE_NAMES = [];
const MOVE_FACE = []; // 0..5
const MOVE_PERM = [];
for (let f = 0; f < 6; f++) {
  const base = baseFaceletPerm(FACE_CHARS[f]);
  const p2 = composePerm(base, base);
  const p3 = composePerm(p2, base);
  const perms = [base, p2, p3];
  const suffix = ["", "2", "'"];
  for (let pw = 0; pw < 3; pw++) {
    MOVE_NAMES.push(FACE_CHARS[f] + suffix[pw]);
    MOVE_FACE.push(f);
    MOVE_PERM.push(perms[pw]);
  }
}
const MOVE_INDEX = new Map(MOVE_NAMES.map((n, i) => [n, i]));
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U,U2,U',D,D2,D',R2,L2,F2,B2

// ---------------------------------------------------------------- cubie model
const CORNER_POS = [[1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1], [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1]];
const EDGE_POS = [[1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1], [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1], [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1]];
const cornerFacelets = CORNER_POS.map((p) => ["X", "Y", "Z"].map((ax) => faceletIndexFor(p, ax)));
const edgeFacelets = EDGE_POS.map((p) => {
  const axes = [];
  if (p[0] !== 0) axes.push("X");
  if (p[1] !== 0) axes.push("Y");
  if (p[2] !== 0) axes.push("Z");
  return axes.map((ax) => faceletIndexFor(p, ax));
});
// Per-corner face order, clockwise as seen from outside the corner.
// The three faces cycle in this order under a 120-degree turn about the
// corner diagonal; the order flips with the diagonal, so it must be computed
// per position (a global Y->Z->X order is wrong for half the corners).
function computeCornerFaceOrder(pos) {
  function cross(u, v) { return [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]]; }
  function dot(u, v) { return u[0]*v[0]+u[1]*v[1]+u[2]*v[2]; }
  function norm(u) { const l = Math.hypot(u[0], u[1], u[2]); return [u[0]/l, u[1]/l, u[2]/l]; }
  const d = pos;
  let a = [1, 0, 0];
  let e1 = cross(d, a);
  if (Math.hypot(e1[0], e1[1], e1[2]) < 0.1) { a = [0, 1, 0]; e1 = cross(d, a); }
  e1 = norm(e1);
  const e2 = norm(cross(d, e1));
  const dhat = norm(d);
  const normals = [
    { axis: "X", n: [Math.sign(pos[0]), 0, 0] },
    { axis: "Y", n: [0, Math.sign(pos[1]), 0] },
    { axis: "Z", n: [0, 0, Math.sign(pos[2])] },
  ];
  const scored = normals.map((o) => {
    const nd = dot(o.n, dhat);
    const pr = [o.n[0]-nd*dhat[0], o.n[1]-nd*dhat[1], o.n[2]-nd*dhat[2]];
    return { axis: o.axis, ang: Math.atan2(dot(pr, e2), dot(pr, e1)) };
  });
  scored.sort((x, y) => y.ang - x.ang);
  const order = scored.map((o) => o.axis);
  const yi = order.indexOf("Y");
  return order.slice(yi).concat(order.slice(0, yi));
}
const CORNER_FACE_ORDER = CORNER_POS.map(computeCornerFaceOrder);
// corner piece colours by axis: Y (U/D), Z (F/B), X (R/L)
const CORNER_Y = ["U", "U", "U", "U", "D", "D", "D", "D"];
const CORNER_Z = ["F", "F", "B", "B", "F", "F", "B", "B"];
const CORNER_X = ["R", "L", "L", "R", "R", "L", "L", "R"];
const cornerPieceByKey = new Map();
for (let i = 0; i < 8; i++) {
  const key = [CORNER_Y[i], CORNER_Z[i], CORNER_X[i]].sort().join("");
  cornerPieceByKey.set(key, i);
}
// edge piece: two (axis, colour) pairs
const EDGE_AXES = [
  [["Y", "U"], ["X", "R"]], [["Y", "U"], ["Z", "F"]], [["Y", "U"], ["X", "L"]], [["Y", "U"], ["Z", "B"]],
  [["Y", "D"], ["X", "R"]], [["Y", "D"], ["Z", "F"]], [["Y", "D"], ["X", "L"]], [["Y", "D"], ["Z", "B"]],
  [["Z", "F"], ["X", "R"]], [["Z", "F"], ["X", "L"]], [["Z", "B"], ["X", "L"]], [["Z", "B"], ["X", "R"]],
];
const edgePieceByKey = new Map();
for (let i = 0; i < 12; i++) {
  const key = EDGE_AXES[i].map((e) => e[1]).sort().join("");
  edgePieceByKey.set(key, i);
}
function axisOfNormal(f) { return f[3] !== 0 ? "X" : f[4] !== 0 ? "Y" : "Z"; }
function faceletsToCubie(fl) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const idxs = cornerFacelets[i];
    const cols = idxs.map((ix) => fl[ix]);
    const piece = cornerPieceByKey.get([...cols].sort().join(""));
    cp[i] = piece;
    const primary = CORNER_Y[piece]; // 'U' or 'D'
    let ori = 0;
    for (let j = 0; j < 3; j++) {
      if (cols[j] === primary) {
        const ax = axisOfNormal(faceletPos[idxs[j]]);
        ori = CORNER_FACE_ORDER[i].indexOf(ax);
      }
    }
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const idxs = edgeFacelets[i];
    const cols = idxs.map((ix) => fl[ix]);
    const piece = edgePieceByKey.get([...cols].sort().join(""));
    ep[i] = piece;
    // First-face flip: the reference face of a position is its U/D face for
    // UD positions (i<8) and its F/B face for slice positions (i>=8); the
    // marked colour of a piece is its U/D colour if it has one, else its
    // F/B colour. eo=0 iff the marked colour is on the reference face.
    // (A piece-primary definition is NOT a valid coordinate: it cannot
    // distinguish the two orientations of a slice edge in a UD slot, and
    // its move table is not well-defined. First-face is well-defined.)
    const primary = EDGE_AXES[piece][0][1]; // U/D colour, else F/B colour
    const refAxis = i < 8 ? "Y" : "Z";
    let ori = 1;
    for (let j = 0; j < 2; j++) {
      if (axisOfNormal(faceletPos[idxs[j]]) === refAxis) {
        ori = cols[j] === primary ? 0 : 1;
      }
    }
    eo[i] = ori;
  }
  return { cp, co, ep, eo };
}
function cubieToFacelets(cp, co, ep, eo) {
  const fl = new Array(54);
  // Centres never move.
  fl[4] = "U"; fl[13] = "R"; fl[22] = "F"; fl[31] = "D"; fl[40] = "L"; fl[49] = "B";
  for (let i = 0; i < 8; i++) {
    const piece = cp[i], pos = CORNER_POS[i];
    const cols = { Y: CORNER_Y[piece], Z: CORNER_Z[piece], X: CORNER_X[piece] };
    // Piece colours in the order they appear around the piece in its solved
    // position; place that cycle onto this position's face cycle, rotated by co.
    const orderedColours = CORNER_FACE_ORDER[piece].map((ax) => cols[ax]);
    const posOrder = CORNER_FACE_ORDER[i];
    for (let k = 0; k < 3; k++) {
      fl[faceletIndexFor(pos, posOrder[(k + co[i]) % 3])] = orderedColours[k];
    }
  }
  for (let i = 0; i < 12; i++) {
    const piece = ep[i], pos = EDGE_POS[i];
    const prim = EDGE_AXES[piece][0], other = EDGE_AXES[piece][1];
    const axes = [];
    if (pos[0] !== 0) axes.push("X");
    if (pos[1] !== 0) axes.push("Y");
    if (pos[2] !== 0) axes.push("Z");
    // Reference face of this position (U/D for UD, F/B for slice); marked
    // colour on it iff eo==0, on the other face iff eo==1.
    const refAxis = i < 8 ? "Y" : "Z";
    const otherAxis = axes.find((ax) => ax !== refAxis);
    if (eo[i] === 0) {
      fl[faceletIndexFor(pos, refAxis)] = prim[1];
      fl[faceletIndexFor(pos, otherAxis)] = other[1];
    } else {
      fl[faceletIndexFor(pos, refAxis)] = other[1];
      fl[faceletIndexFor(pos, otherAxis)] = prim[1];
    }
  }
  return fl;
}
// Move cubie tables: cpM[m][dest]=src piece position, coM[m][dest]=twist added
const cpM = [], coM = [], epM = [], eoM = [];
(function buildMoveCubies() {
  const solved = solvedFacelets();
  for (let m = 0; m < 18; m++) {
    const moved = applyPerm(solved, MOVE_PERM[m]);
    const c = faceletsToCubie(moved);
    cpM.push(c.cp); coM.push(c.co); epM.push(c.ep); eoM.push(c.eo);
  }
})();
function applyMoveToCubie(c, m) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let d = 0; d < 8; d++) { const s = cpM[m][d]; cp[d] = c.cp[s]; co[d] = (c.co[s] + coM[m][d]) % 3; }
  for (let d = 0; d < 12; d++) { const s = epM[m][d]; ep[d] = c.ep[s]; eo[d] = c.eo[s] ^ eoM[m][d]; }
  return { cp, co, ep, eo };
}
function cubieFromMoves(moves) {
  let c = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  for (const m of moves) c = applyMoveToCubie(c, m);
  return c;
}

// ---------------------------------------------------------------- coordinates
function twistEncode(co) { let s = 0; for (let i = 0; i < 7; i++) s += co[i] * POW3[i]; return s; }
function twistDecode(idx, co) {
  let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = idx % 3; idx = Math.floor(idx / 3); sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function flipEncode(eo) { let s = 0; for (let i = 0; i < 11; i++) s += eo[i] * POW2[i]; return s; }
function flipDecode(idx, eo) {
  let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = idx % 2; idx = Math.floor(idx / 2); sum += eo[i]; }
  eo[11] = sum % 2;
  return eo;
}
function sliceEncode(ep) {
  // Combinatorial rank of the 4 slice-edge positions; solved positions
  // 8,9,10,11 must encode to 0, so use 494 - rank (rank of 8,9,10,11 is 494).
  const p = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  return 494 - (binom(p[0], 1) + binom(p[1], 2) + binom(p[2], 3) + binom(p[3], 4));
}
function sliceDecode(idx, ep) {
  idx = 494 - idx;
  for (let i = 0; i < 12; i++) ep[i] = -1;
  let rem = idx, prev = 12;
  const p = [0, 0, 0, 0];
  for (let k = 4; k >= 1; k--) {
    let v = prev - 1;
    while (binom(v, k) > rem) v--;
    p[k - 1] = v; rem -= binom(v, k); prev = v;
  }
  let s = 0, u = 0;
  for (let i = 0; i < 12; i++) {
    if (i === p[s]) { ep[i] = 8 + s; s++; }
    else { ep[i] = u; u++; }
  }
  return ep;
}
function cubeCoords(c) {
  const cpIdx = permEncode(c.cp, 8);
  const epUD = new Array(8), epSlice = new Array(4);
  for (let i = 0; i < 8; i++) epUD[i] = c.ep[i];
  for (let i = 0; i < 4; i++) epSlice[i] = c.ep[8 + i] - 8;
  return {
    twist: twistEncode(c.co), flip: flipEncode(c.eo), slice: sliceEncode(c.ep),
    cp: cpIdx, epUD: permEncode(epUD, 8), epSlice: permEncode(epSlice, 4),
  };
}

// ---------------------------------------------------------------- move tables
let twistMove, flipMove, sliceMove, cpMove, epUDMove, epSliceMove;
let twistDist, flipDist, sliceDist, cpDist, epUDDist, epSliceDist;
let sliceTwistDist, sliceFlipDist, cpSliceDist, epUDSliceDist;
function h1(tw, fl, sl) { return Math.max(sliceTwistDist[sl * 2187 + tw], sliceFlipDist[sl * 2048 + fl]); }
function h2(cp, eu, es) { return Math.max(cpSliceDist[cp * 24 + es], epUDSliceDist[eu * 24 + es]); }
function buildTables() {
  // twist
  twistMove = new Uint16Array(2187 * 18);
  {
    const co = new Array(8), nc = new Array(8);
    for (let t = 0; t < 2187; t++) {
      twistDecode(t, co);
      for (let m = 0; m < 18; m++) {
        for (let d = 0; d < 8; d++) nc[d] = (co[cpM[m][d]] + coM[m][d]) % 3;
        twistMove[t * 18 + m] = twistEncode(nc);
      }
    }
  }
  // flip
  flipMove = new Uint16Array(2048 * 18);
  {
    const eo = new Array(12), ne = new Array(12);
    for (let f = 0; f < 2048; f++) {
      flipDecode(f, eo);
      for (let m = 0; m < 18; m++) {
        for (let d = 0; d < 12; d++) ne[d] = eo[epM[m][d]] ^ eoM[m][d];
        flipMove[f * 18 + m] = flipEncode(ne);
      }
    }
  }
  // slice
  sliceMove = new Uint16Array(495 * 18);
  {
    const ep = new Array(12), ne = new Array(12);
    for (let s = 0; s < 495; s++) {
      sliceDecode(s, ep);
      for (let m = 0; m < 18; m++) {
        for (let d = 0; d < 12; d++) ne[d] = ep[epM[m][d]];
        sliceMove[s * 18 + m] = sliceEncode(ne);
      }
    }
  }
  // phase-2 tables
  cpMove = new Uint16Array(40320 * 10);
  epUDMove = new Uint16Array(40320 * 10);
  epSliceMove = new Uint16Array(24 * 10);
  {
    const cp = new Array(8), nc = new Array(8);
    for (let i = 0; i < 40320; i++) {
      permDecode(i, 8, cp);
      for (let pi = 0; pi < 10; pi++) {
        const m = P2_MOVES[pi];
        for (let d = 0; d < 8; d++) nc[d] = cp[cpM[m][d]];
        cpMove[i * 10 + pi] = permEncode(nc, 8);
      }
    }
  }
  {
    const ep = new Array(8), ne = new Array(8);
    for (let i = 0; i < 40320; i++) {
      permDecode(i, 8, ep);
      for (let pi = 0; pi < 10; pi++) {
        const m = P2_MOVES[pi];
        for (let d = 0; d < 8; d++) ne[d] = ep[epM[m][d]];
        epUDMove[i * 10 + pi] = permEncode(ne, 8);
      }
    }
  }
  {
    const ep = new Array(4), ne = new Array(4);
    for (let i = 0; i < 24; i++) {
      permDecode(i, 4, ep);
      for (let pi = 0; pi < 10; pi++) {
        const m = P2_MOVES[pi];
        for (let d = 0; d < 4; d++) ne[d] = ep[epM[m][d + 8] - 8];
        epSliceMove[i * 10 + pi] = permEncode(ne, 4);
      }
    }
  }
  // pruning distances (BFS)
  function bfs(table, nMoves, size) {
    const dist = new Int16Array(size).fill(-1);
    const q = new Uint32Array(size);
    let head = 0, tail = 0;
    dist[0] = 0; q[tail++] = 0;
    while (head < tail) {
      const cur = q[head++], d = dist[cur];
      const base = cur * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const nxt = table[base + m];
        if (dist[nxt] === -1) { dist[nxt] = d + 1; q[tail++] = nxt; }
      }
    }
    return dist;
  }
  twistDist = bfs(twistMove, 18, 2187);
  flipDist = bfs(flipMove, 18, 2048);
  sliceDist = bfs(sliceMove, 18, 495);
  cpDist = bfs(cpMove, 10, 40320);
  epUDDist = bfs(epUDMove, 10, 40320);
  epSliceDist = bfs(epSliceMove, 10, 24);
  // Combined pruning tables: each is the exact distance in two coordinates
  // at once, so it dominates the max of the single-coordinate distances.
  // slice+twist (495*2187), slice+flip (495*2048), cp+slice (40320*24),
  // epUD+slice (40320*24). BFS over ~1M states each, <1 s total.
  function bfs2(size, nMoves, nextFn) {
    const dist = new Int8Array(size).fill(-1);
    const q = new Uint32Array(size);
    let head = 0, tail = 0;
    dist[0] = 0; q[tail++] = 0;
    while (head < tail) {
      const cur = q[head++], d = dist[cur];
      for (let m = 0; m < nMoves; m++) {
        const nxt = nextFn(cur, m);
        if (dist[nxt] === -1) { dist[nxt] = d + 1; q[tail++] = nxt; }
      }
    }
    return dist;
  }
  sliceTwistDist = bfs2(495 * 2187, 18, (cur, m) => {
    const sl = Math.floor(cur / 2187), tw = cur % 2187;
    return sliceMove[sl * 18 + m] * 2187 + twistMove[tw * 18 + m];
  });
  sliceFlipDist = bfs2(495 * 2048, 18, (cur, m) => {
    const sl = Math.floor(cur / 2048), fl = cur % 2048;
    return sliceMove[sl * 18 + m] * 2048 + flipMove[fl * 18 + m];
  });
  cpSliceDist = bfs2(40320 * 24, 10, (cur, pi) => {
    const cp = Math.floor(cur / 24), es = cur % 24;
    return cpMove[cp * 10 + pi] * 24 + epSliceMove[es * 10 + pi];
  });
  epUDSliceDist = bfs2(40320 * 24, 10, (cur, pi) => {
    const eu = Math.floor(cur / 24), es = cur % 24;
    return epUDMove[eu * 10 + pi] * 24 + epSliceMove[es * 10 + pi];
  });
}

// ---------------------------------------------------------------- search
// Shared search state (single-threaded, deterministic).
let nodes = 0;
let nodeLimit = 10000000;
let globalDeadline = 0; // ms, emergency abort only
function timeUp() { return globalDeadline > 0 && Date.now() > globalDeadline; }
function moveAllowed(m, prevFace) {
  if (prevFace < 0) return true;
  const f = MOVE_FACE[m];
  if (f === prevFace) return false;
  // opposite face: only allow the higher-numbered face of the pair, so
  // U-D, R-L, F-B pairs appear in one canonical order (they commute).
  if (f % 3 === prevFace % 3 && f < prevFace) return false;
  return true;
}
// Phase 2 IDA*: minimal-depth solution, or null.
let foundDepth = -1;
function phase2Search(cp, epUD, epSlice, maxDepth) {
  const h0 = h2(cp, epUD, epSlice);
  const path = new Array(24);
  function dfs(depth, maxD, cp_, epUD_, epSlice_, prevFace) {
    if ((++nodes & 1023) === 0 && (nodes > nodeLimit || timeUp())) return false;
    const h = h2(cp_, epUD_, epSlice_);
    if (h === 0) { foundDepth = depth; return true; }
    if (depth + h > maxD) return false;
    if (depth === maxD) return false;
    for (let pi = 0; pi < 10; pi++) {
      const m = P2_MOVES[pi];
      if (!moveAllowed(m, prevFace)) continue;
      path[depth] = m;
      if (dfs(depth + 1, maxD,
        cpMove[cp_ * 10 + pi], epUDMove[epUD_ * 10 + pi], epSliceMove[epSlice_ * 10 + pi],
        MOVE_FACE[m])) return true;
      if (nodes > nodeLimit || timeUp()) return false;
    }
    return false;
  }
  for (let maxD = h0; maxD <= maxDepth; maxD++) {
    nodes = 0; foundDepth = -1;
    if (dfs(0, maxD, cp, epUD, epSlice, -1)) return path.slice(0, foundDepth);
    if (nodes > nodeLimit || timeUp()) return null;
  }
  return null;
}
// Phase 1: first solution (shortest depth) via IDA*.
function phase1First(twist, flip, slice, maxDepthCap) {
  const h0 = h1(twist, flip, slice);
  const path = new Array(24);
  let found = -1;
  function dfs(depth, maxD, tw, fl, sl, prevFace) {
    if ((++nodes & 1023) === 0 && (nodes > nodeLimit || timeUp())) return false;
    const h = h1(tw, fl, sl);
    if (h === 0) { found = depth; return true; }
    if (depth + h > maxD) return false;
    if (depth === maxD) return false;
    for (let m = 0; m < 18; m++) {
      if (!moveAllowed(m, prevFace)) continue;
      path[depth] = m;
      if (dfs(depth + 1, maxD, twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], MOVE_FACE[m])) return true;
      if (nodes > nodeLimit || timeUp()) return false;
    }
    return false;
  }
  for (let maxD = h0; maxD <= maxDepthCap; maxD++) {
    nodes = 0; found = -1;
    if (dfs(0, maxD, twist, flip, slice, -1)) return path.slice(0, found);
    if (nodes > nodeLimit || timeUp()) return null;
  }
  return null;
}
// Phase 1: enumerate up to `limit` solutions of exactly `targetDepth`.
function phase1Enumerate(twist, flip, slice, targetDepth, limit) {
  const out = [];
  const path = new Array(24);
  function dfs(depth, tw, fl, sl, prevFace) {
    if (out.length >= limit) return;
    if ((++nodes & 1023) === 0 && (nodes > nodeLimit || timeUp())) return;
    const h = h1(tw, fl, sl);
    if (h === 0) {
      if (depth === targetDepth) out.push(path.slice(0, depth));
      return;
    }
    if (depth + h > targetDepth) return;
    if (depth === targetDepth) return;
    for (let m = 0; m < 18; m++) {
      if (out.length >= limit) return;
      if (!moveAllowed(m, prevFace)) continue;
      path[depth] = m;
      dfs(depth + 1, twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], MOVE_FACE[m]);
      if (nodes > nodeLimit || timeUp()) return;
    }
  }
  nodes = 0;
  dfs(0, twist, flip, slice, -1);
  return out;
}

// ---------------------------------------------------------------- solving
function invertMove(m) {
  const f = Math.floor(m / 3), pw = m % 3;
  return f * 3 + (pw === 0 ? 2 : pw === 2 ? 0 : 1);
}
function invertSolution(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) out.push(invertMove(moves[i]));
  return out;
}
function inverseCubie(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}
function isSolvedCubie(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
function solveBasic(cubie) {
  if (isSolvedCubie(cubie)) return { sol: [], p1len: 0 };
  const co = cubeCoords(cubie);
  const p1 = phase1First(co.twist, co.flip, co.slice, 13);
  if (!p1) return null;
  let c1 = cubie;
  for (const m of p1) c1 = applyMoveToCubie(c1, m);
  const co1 = cubeCoords(c1);
  const p2 = phase2Search(co1.cp, co1.epUD, co1.epSlice, 20);
  if (!p2) return null;
  return { sol: p1.concat(p2), p1len: p1.length };
}
function solveCube(cubie, softDeadline) {
  let best = solveBasic(cubie);
  if (!best) {
    // One retry with a deeper phase-1 cap.
    const co = cubeCoords(cubie);
    const p1 = phase1First(co.twist, co.flip, co.slice, 14);
    if (p1) {
      let c1 = cubie;
      for (const m of p1) c1 = applyMoveToCubie(c1, m);
      const co1 = cubeCoords(c1);
      const p2 = phase2Search(co1.cp, co1.epUD, co1.epSlice, 20);
      if (p2) best = { sol: p1.concat(p2), p1len: p1.length };
    }
  }
  if (!best) return null;
  // Improve: try other phase-1 solutions at the same depth and 1-3 moves longer;
  // phase-1 length; a longer phase 1 can give a much shorter phase 2.
  for (let extra = 0; extra <= 3; extra++) {
    if (Date.now() > softDeadline || timeUp()) break;
    const d1 = best.p1len + extra;
    if (d1 >= best.sol.length) break;
    const cand = phase1Enumerate(cubeCoords(cubie).twist, cubeCoords(cubie).flip, cubeCoords(cubie).slice, d1, 80);
    for (const p1 of cand) {
      if (Date.now() > softDeadline || timeUp()) break;
      let c1 = cubie;
      for (const m of p1) c1 = applyMoveToCubie(c1, m);
      const co1 = cubeCoords(c1);
      const p2 = phase2Search(co1.cp, co1.epUD, co1.epSlice, best.sol.length - 1 - d1);
      if (p2 && p1.length + p2.length < best.sol.length) {
        best = { sol: p1.concat(p2), p1len: p1.length };
      }
    }
  }
  // Inverse cube: the search tree is different, sometimes shorter.
  if (Date.now() < softDeadline && !timeUp()) {
    const inv = solveBasic(inverseCubie(cubie));
    if (inv) {
      const sol = invertSolution(inv.sol);
      if (sol.length < best.sol.length) best = { sol, p1len: -1 };
    }
  }
  return best.sol;
}

// ---------------------------------------------------------------- input parsing
const CENTRE_IDX = [4, 13, 22, 31, 40, 49]; // U,R,F,D,L,B centres
function parseCubeString(s) {
  const t = s.trim();
  if (t.length !== 54) return null;
  if (!/^[A-Za-z]{54}$/.test(t)) return null;
  const centres = CENTRE_IDX.map((i) => t[i]);
  if (new Set(centres).size !== 6) return null;
  const map = {};
  const faces = ["U", "R", "F", "D", "L", "B"];
  for (let i = 0; i < 6; i++) map[centres[i]] = faces[i];
  let out = "";
  for (const ch of t) {
    if (!(ch in map)) return null;
    out += map[ch];
  }
  const counts = {};
  for (const ch of out) counts[ch] = (counts[ch] || 0) + 1;
  for (const f of faces) if (counts[f] !== 9) return null;
  return out;
}
function parseScramble(s) {
  const toks = s.trim().split(/[\s,]+/).filter(Boolean);
  if (toks.length === 0) return null;
  if (!toks.every((t) => /^[URFDLB](2|')?$/.test(t))) return null;
  const moves = toks.map((t) => MOVE_INDEX.get(t));
  const c = cubieFromMoves(moves);
  return cubieToFacelets(c.cp, c.co, c.ep, c.eo).join("");
}
function extractCubesFromText(text) {
  const found = [];
  const seen = new Set();
  function add(fl) {
    if (fl && !seen.has(fl)) { seen.add(fl); found.push(fl); }
  }
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const obj = JSON.parse(trimmed);
      const walk = (v) => {
        if (typeof v === "string") {
          add(parseCubeString(v));
          if (v.includes(" ") || v.includes("'")) add(parseScramble(v));
        } else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") Object.values(v).forEach(walk);
      };
      walk(obj);
      if (found.length) return found;
    } catch (e) { /* fall through to text parsing */ }
  }
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const m54 = t.match(/[A-Za-z]{54}/g);
    if (m54) { for (const tok of m54) add(parseCubeString(tok)); continue; }
    add(parseScramble(t));
  }
  return found;
}
function walkFiles(dir, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out);
    else if (e.isFile() && /\.(txt|json)$/i.test(e.name)) out.push(p);
  }
}

// ---------------------------------------------------------------- main
function writeOut(file, content) {
  fs.writeFileSync(file, content, { mode: 0o644 });
  try { fs.chmodSync(file, 0o644); } catch (e) { /* umask already handled it */ }
}
function main() {
  const t0 = Date.now();
  buildTables();
  console.error(`tables built in ${Date.now() - t0} ms`);
  const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const cubes = []; // {facelets, label, base}
  const files = [];
  if (fs.existsSync(inputDir) && fs.statSync(inputDir).isDirectory()) walkFiles(inputDir, files);
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(f, "utf8"); } catch (e) { continue; }
    const list = extractCubesFromText(text);
    const base = path.basename(f).replace(/\.(txt|json)$/i, "");
    list.forEach((fl, i) => cubes.push({ facelets: fl, label: `${base}#${i + 1}`, base, idxInFile: i }));
  }
  // argv cubes / files, then stdin, as fallbacks / extras
  const argv = process.argv.slice(2);
  for (const a of argv) {
    if (fs.existsSync(a) && fs.statSync(a).isFile()) {
      const list = extractCubesFromText(fs.readFileSync(a, "utf8"));
      const base = path.basename(a).replace(/\.(txt|json)$/i, "");
      list.forEach((fl, i) => cubes.push({ facelets: fl, label: `${base}#${i + 1}`, base, idxInFile: i }));
    } else {
      const fl = parseCubeString(a) || parseScramble(a);
      if (fl) cubes.push({ facelets: fl, label: "argv", base: "cube", idxInFile: cubes.length });
    }
  }
  if (cubes.length === 0 && !process.stdin.isTTY) {
    try {
      const stdin = fs.readFileSync(0, "utf8");
      if (stdin && stdin.trim()) {
        extractCubesFromText(stdin).forEach((fl, i) => cubes.push({ facelets: fl, label: `stdin#${i + 1}`, base: "cube", idxInFile: i }));
      }
    } catch (e) { /* no stdin */ }
  }
  if (cubes.length === 0) {
    console.error("no cubes found in input");
    return;
  }
  const runStart = Date.now();
  globalDeadline = runStart + 55000; // emergency abort only; node budgets decide
  const totalEnd = runStart + 50000;
  fs.mkdirSync(outputDir, { recursive: true });
  const solutions = [];
  for (let i = 0; i < cubes.length; i++) {
    const cube = cubes[i];
    const remaining = cubes.length - i;
    const softDeadline = Date.now() + Math.max(1500, Math.floor((totalEnd - Date.now()) / remaining));
    const c0 = faceletsToCubie(cube.facelets.split(""));
    const t1 = Date.now();
    nodeLimit = 10000000;
    const sol = solveCube(c0, softDeadline);
    let solStr = "";
    if (sol) {
      // verify by applying the solution
      let c = c0;
      for (const m of sol) c = applyMoveToCubie(c, m);
      if (isSolvedCubie(c)) solStr = sol.map((m) => MOVE_NAMES[m]).join(" ");
      else console.error(`cube ${i + 1} (${cube.label}): solution FAILED verification`);
    } else {
      console.error(`cube ${i + 1} (${cube.label}): no solution found`);
    }
    console.error(`cube ${i + 1}/${cubes.length} (${cube.label}): ${sol ? sol.length : 0} moves in ${Date.now() - t1} ms`);
    solutions.push(solStr);
    // per-cube files: solution_<base>.txt and <base>.txt, plus numbered if needed
    const suffix = cubes.filter((x) => x.base === cube.base).length > 1 ? `_${cube.idxInFile + 1}` : "";
    const perName = `solution_${cube.base}${suffix}.txt`;
    writeOut(path.join(outputDir, perName), solStr + "\n");
    writeOut(path.join(outputDir, `${cube.base}${suffix}.txt`), solStr + "\n");
  }
  const joined = solutions.join("\n") + "\n";
  writeOut(path.join(outputDir, "solution.txt"), joined);
  writeOut(path.join(outputDir, "answers.txt"), joined);
  process.stdout.write(joined);
}
main();
