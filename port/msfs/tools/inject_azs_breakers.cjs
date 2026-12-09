// Circuit breakers on the AZS panels behind both pilots: makes Felis' static lever models movable and clickable.
"use strict";
const fs = require("fs");
const path = require("path");
const LIST = path.join(__dirname, "azs_breakers.json");
const CHUNK_RE = /^CKS_C1(R?)(?:_M\d+)?$/;
const KINDS = {
  small: { tris: 56, uv: [0.097, 0.70, 0.112, 0.752], tol: 0.004, hit: { out: 0.021, back: 0.0005, halfY: 0.019, halfZ: 0.008 } },
  big: { tris: 24, uv: [0.906, 0.751, 0.920, 0.781], tol: 0.006, hit: { out: 0.016, back: 0.0005, halfY: 0.019, halfZ: 0.009 } },
};
const REGION = { xMin: 0.93, xMax: 1.13, yMin: -2.40, yMax: -1.47, zMin: 20.22, zMax: 20.67 };
const STRIDE = 36;
const TRAVEL_S = 0.25;  // switch travel, as the other cockpit toggles
let injected = null;
function halfToFloat(h) {
  const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  if (e === 0) return s * f * Math.pow(2, -24);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * (1 + f / 1024) * Math.pow(2, e - 15);
}
// Principal axis of a point set (power iteration on the covariance matrix).
function mainAxis(pts, c) {
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] += d[i] * d[j];
  }
  let v = [1, 0.7, 0.3];
  for (let k = 0; k < 60; k++) {
    const w = [0, 1, 2].map(i => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2]);
    const l = Math.hypot(w[0], w[1], w[2]) || 1;
    v = [w[0] / l, w[1] / l, w[2] / l];
  }
  return v;
}
function readChunk(gl, bin, ni) {
  const n = gl.nodes[ni];
  const prims = gl.meshes[n.mesh].primitives;
  if (prims.length !== 1) throw new Error(`injectAzsBreakers: ${n.name} has ${prims.length} primitives`);
  const prim = prims[0];
  const pa = gl.accessors[prim.attributes.POSITION];
  const vbv = gl.bufferViews[pa.bufferView];
  if ((vbv.byteStride || 0) !== STRIDE) throw new Error(`injectAzsBreakers: ${n.name} vertex stride ${vbv.byteStride}`);
  const ex = (prim.extras && prim.extras.ASOBO_primitive) || {};
  if (ex.BaseVertexIndex || ex.StartIndex) throw new Error(`injectAzsBreakers: ${n.name} uses a shared vertex stretch`);
  const ia = gl.accessors[prim.indices];
  if (ia.componentType !== 5123) throw new Error(`injectAzsBreakers: ${n.name} index type ${ia.componentType}`);
  const ibv = gl.bufferViews[ia.bufferView];
  const vOff = (vbv.byteOffset || 0) + (pa.byteOffset || 0);
  const iOff = (ibv.byteOffset || 0) + (ia.byteOffset || 0);
  const idx = new Uint16Array(ia.count);
  for (let i = 0; i < ia.count; i++) idx[i] = bin.readUInt16LE(iOff + i * 2);
  if (ex.PrimitiveCount !== undefined && ex.PrimitiveCount * 3 !== ia.count) {
    throw new Error(`injectAzsBreakers: ${n.name} PrimitiveCount ${ex.PrimitiveCount} vs ${ia.count} indices`);
  }
  return { ni, name: n.name, prim, vOff, vCount: pa.count, idx };
}
// Lever-shaped connected parts of the static chunks of one label language that stand on an AZS panel.
function findLevers(bin, chs, kind) {
  const UV_BOX = kind.uv;
  const pos = (ch, v) => { const o = ch.vOff + v * STRIDE; return [bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)]; };
  const cand = (ch, v) => {
    const o = ch.vOff + v * STRIDE;
    const x = Math.abs(bin.readFloatLE(o)), y = bin.readFloatLE(o + 4), z = bin.readFloatLE(o + 8);
    if (x < REGION.xMin || x > REGION.xMax || y < REGION.yMin || y > REGION.yMax || z < REGION.zMin || z > REGION.zMax) return false;
    const u = halfToFloat(bin.readUInt16LE(o + 20)), w = halfToFloat(bin.readUInt16LE(o + 22));
    return u >= UV_BOX[0] && u <= UV_BOX[2] && w >= UV_BOX[1] && w <= UV_BOX[3];
  };
  // union-find over welded positions (vertices are split at UV seams and hard edges)
  const key = new Map(), parent = [];
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const idOf = (p) => {
    const k = `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`;
    let id = key.get(k);
    if (id === undefined) { id = parent.length; parent.push(id); key.set(k, id); }
    return id;
  };
  const tris = [];
  for (const ch of chs) {
    const ok = new Map();
    const isCand = (v) => { let r = ok.get(v); if (r === undefined) { r = cand(ch, v); ok.set(v, r); } return r; };
    for (let t = 0; t < ch.idx.length; t += 3) {
      const a = ch.idx[t], b = ch.idx[t + 1], c = ch.idx[t + 2];
      if (!isCand(a) || !isCand(b) || !isCand(c)) continue;
      const ia = idOf(pos(ch, a)), ib = idOf(pos(ch, b)), ic = idOf(pos(ch, c));
      parent[find(ia)] = find(ib);
      parent[find(ib)] = find(ic);
      tris.push([ch, t / 3, ia]);
    }
  }
  const groups = new Map();
  for (const [ch, t, id] of tris) {
    const r = find(id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push([ch, t]);
  }
  const levers = [];
  for (const tl of groups.values()) {
    if (tl.length !== kind.tris) continue;
    const byChunk = new Map();
    for (const [ch, t] of tl) {
      if (!byChunk.has(ch)) byChunk.set(ch, []);
      byChunk.get(ch).push(t);
    }
    const pieces = [...byChunk].map(([chunk, ts]) => ({
      chunk, tris: ts,
      verts: [...new Set(ts.flatMap(t => [chunk.idx[t * 3], chunk.idx[t * 3 + 1], chunk.idx[t * 3 + 2]]))].sort((a, b) => a - b),
    }));
    const pts = pieces.flatMap(pc => pc.verts.map(v => pos(pc.chunk, v)));
    const c = [0, 1, 2].map(k => pts.reduce((s, p) => s + p[k], 0) / pts.length);
    const ax = mainAxis(pts, c);
    let a0 = Infinity, a1 = -Infinity;
    for (const p of pts) {
      const a = (p[0] - c[0]) * ax[0] + (p[1] - c[1]) * ax[1] + (p[2] - c[2]) * ax[2];
      a0 = Math.min(a0, a); a1 = Math.max(a1, a);
    }
    const e0 = c.map((v, k) => v + ax[k] * a0), e1 = c.map((v, k) => v + ax[k] * a1);
    const [base, tip] = Math.abs(e0[0]) > Math.abs(e1[0]) ? [e0, e1] : [e1, e0];
    const len = Math.hypot(tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]);
    const dir = [0, 1, 2].map(k => (tip[k] - base[k]) / len);
    levers.push({ pieces, base, tip, dir, len });
  }
  return levers;
}
// Invisible click box (TU154_CK_HIT, as build.cjs appendHitboxNodes): 24 vertices, clockwise seen from outside.
function hitboxBuffers(mn, mx) {
  const [x0, y0, z0] = mn, [x1, y1, z1] = mx;
  const faces = [
    { n: [1, 0, 0], q: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]] },
    { n: [-1, 0, 0], q: [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]] },
    { n: [0, 1, 0], q: [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]] },
    { n: [0, -1, 0], q: [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]] },
    { n: [0, 0, 1], q: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
    { n: [0, 0, -1], q: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]] },
  ];
  const vb = Buffer.alloc(24 * STRIDE), ib = Buffer.alloc(36 * 2);
  faces.forEach((f, fi) => {
    f.q.forEach((pt, k) => {
      const o = (fi * 4 + k) * STRIDE;
      pt.forEach((v, a) => vb.writeFloatLE(v, o + a * 4));
      const ref = Math.abs(f.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const t = [ref[1] * f.n[2] - ref[2] * f.n[1], ref[2] * f.n[0] - ref[0] * f.n[2], ref[0] * f.n[1] - ref[1] * f.n[0]];
      t.forEach((v, a) => vb.writeInt8(Math.round(v * 127), o + 12 + a)); vb.writeInt8(127, o + 15);
      f.n.forEach((v, a) => vb.writeInt8(v * 127, o + 16 + a)); vb.writeInt8(127, o + 19);
      for (let a = 0; a < 4; a++) vb.writeUInt16LE(0x3c00, o + 28 + 2 * a);
    });
    const b = fi * 4;
    for (const [ti, tri] of [[b, b + 1, b + 2], [b, b + 2, b + 3]].entries()) {
      const [p0, p1, p2] = tri.map(v => f.q[v - b]);
      const e1 = p1.map((v, a) => v - p0[a]), e2 = p2.map((v, a) => v - p0[a]);
      const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const cw = fn[0] * f.n[0] + fn[1] * f.n[1] + fn[2] * f.n[2] <= 0;
      (cw ? tri : [tri[0], tri[2], tri[1]]).forEach((v, a) => ib.writeUInt16LE(v, (fi * 2 + ti) * 6 + a * 2));
    }
  });
  return { vb, ib };
}
function injectAzsBreakers(gl, bin) {
  if (!fs.existsSync(LIST)) throw new Error("Missing azs_breakers.json: run py -I port/msfs/tools/gen_azs_breakers.py");
  const list = JSON.parse(fs.readFileSync(LIST, "utf8"));
  const breakers = list.breakers;
  const parentOf = new Map();
  gl.nodes.forEach((n, i) => (n.children || []).forEach(c => parentOf.set(c, i)));
  const chunks = { "": [], R: [] };
  gl.nodes.forEach((n, i) => {
    const m = n.name && n.mesh !== undefined && CHUNK_RE.exec(n.name);
    if (!m) return;
    for (let k = i; k !== undefined; k = parentOf.get(k)) {
      const a = gl.nodes[k];
      if ((a.translation || []).some(v => v !== 0) || (a.rotation && a.rotation[3] !== 1) || a.scale) {
        throw new Error(`injectAzsBreakers: ${n.name} is not at the model origin`);
      }
    }
    chunks[m[1]].push(readChunk(gl, bin, i));
  });
  if (!chunks[""].length || !chunks.R.length) throw new Error("injectAzsBreakers: CKS_C1 / CKS_C1R chunks not found");
  // Lever -> breaker: where the lever's axis crosses the panel face against the painted centre.
  const matchSet = (label, chs) => {
    const out = new Map();
    let stray = 0, worst = 0;
    for (const [kindName, kind] of Object.entries(KINDS)) {
      for (const lv of findLevers(bin, chs, kind)) {
        const side = lv.base[0] > 0 ? "L" : "R";
        const px = list.panel_x[side];
        const s = (px - lv.base[0]) / lv.dir[0];
        if (!(s > -0.003 && s < lv.len)) { stray++; continue; }
        const face = [px, lv.base[1] + lv.dir[1] * s, lv.base[2] + lv.dir[2] * s];
        let best = null, bd = Infinity;
        for (const b of breakers) {
          if (b.side !== side || b.kind !== kindName) continue;
          const d = Math.hypot(b.pos[1] - face[1], b.pos[2] - face[2]);
          if (d < bd) { bd = d; best = b; }
        }
        if (bd > kind.tol) { stray++; continue; }
        if (out.has(best.id)) throw new Error(`injectAzsBreakers: two ${label} levers on breaker ${best.id}`);
        worst = Math.max(worst, bd);
        if (kindName === "big") {
          const t = (best.pos[1] - lv.base[1]) / lv.dir[1];
          lv.pivot = [lv.base[0] + lv.dir[0] * t, best.pos[1], lv.base[2] + lv.dir[2] * t];
          lv.hitAt = [px, best.pos[1], lv.pivot[2]];
        } else {
          lv.pivot = face;
          lv.hitAt = face;
        }
        out.set(best.id, lv);
      }
    }
    if (out.size !== breakers.length) {
      throw new Error(`injectAzsBreakers: ${label} levers matched ${out.size} of ${breakers.length} breakers`);
    }
    return { out, stray, worst };
  };
  const eng = matchSet("ENG", chunks[""]);
  const rus = matchSet("RUS", chunks.R);
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(bin);
  const append = (b) => { const off = out.length; out = pad(Buffer.concat([out, b])); return off; };
  const cut = new Map();
  for (const set of [eng.out, rus.out]) {
    for (const lv of set.values()) {
      for (const pc of lv.pieces) {
        if (!cut.has(pc.chunk)) cut.set(pc.chunk, new Set());
        const s = cut.get(pc.chunk);
        for (const t of pc.tris) s.add(t);
      }
    }
  }
  let cutTris = 0;
  for (const [ch, drop] of cut) {
    const keep = [];
    for (let t = 0; t < ch.idx.length / 3; t++) {
      if (!drop.has(t)) keep.push(ch.idx[t * 3], ch.idx[t * 3 + 1], ch.idx[t * 3 + 2]);
    }
    const b = Buffer.alloc(keep.length * 2);
    keep.forEach((v, i) => b.writeUInt16LE(v, i * 2));
    const bv = gl.bufferViews.push({ buffer: 0, byteOffset: append(b), byteLength: b.length, target: 34963, name: `${ch.name}_AZS_IDX` }) - 1;
    ch.prim.indices = gl.accessors.push({ bufferView: bv, byteOffset: 0, componentType: 5123, count: keep.length, type: "SCALAR" }) - 1;
    ch.prim.extras.ASOBO_primitive.PrimitiveCount = keep.length / 3;
    cutTris += drop.size;
  }
  const ref = gl.nodes.find(n => n.name === "CK_C1_switchers_ovhd_tks_on_1_b0290");
  const refEx = ref && ref.mesh !== undefined && gl.meshes[ref.mesh].primitives[0].extras;
  const uvLength = (refEx && refEx.ASOBO_primitive && refEx.ASOBO_primitive.UVLength) || 0.045;
  const sceneNodes = gl.scenes[gl.scene || 0].nodes;
  const vParts = [], iParts = [], made = [];
  let vBytes = 0, iBytes = 0;
  for (const b of breakers) {
    const lv = eng.out.get(b.id);
    const nV = lv.pieces.reduce((n, pc) => n + pc.verts.length, 0);
    const nT = lv.pieces.reduce((n, pc) => n + pc.tris.length, 0);
    const vb = Buffer.alloc(nV * STRIDE), ib = Buffer.alloc(nT * 6);
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    let vi = 0, ti = 0;
    for (const pc of lv.pieces) {
      const remap = new Map();
      for (const v of pc.verts) {
        remap.set(v, vi);
        bin.copy(vb, vi * STRIDE, pc.chunk.vOff + v * STRIDE, pc.chunk.vOff + (v + 1) * STRIDE);
        for (let k = 0; k < 3; k++) {
          const p = Math.fround(vb.readFloatLE(vi * STRIDE + k * 4) - lv.pivot[k]);
          vb.writeFloatLE(p, vi * STRIDE + k * 4);
          mn[k] = Math.min(mn[k], p); mx[k] = Math.max(mx[k], p);
        }
        vi++;
      }
      for (const t of pc.tris) {
        for (let k = 0; k < 3; k++) ib.writeUInt16LE(remap.get(pc.chunk.idx[t * 3 + k]), ti * 6 + k * 2);
        ti++;
      }
    }
    // off = the modelled pose mirrored about the horizontal through the pivot: a turn about the fore-aft (z) axis
    let turn = -2 * Math.atan2(lv.dir[1], lv.dir[0]);
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn <= -Math.PI) turn += 2 * Math.PI;
    made.push({ b, lv, vOff: vBytes, iOff: iBytes, vCount: nV, iCount: nT * 3, mn, mx, turn });
    vParts.push(vb); iParts.push(ib);
    vBytes += vb.length; iBytes += ib.length;
  }
  const vbv = gl.bufferViews.push({ buffer: 0, byteOffset: append(Buffer.concat(vParts)), byteLength: vBytes, byteStride: STRIDE, target: 34962, name: "TU154_AZS_VTX" }) - 1;
  const ibv = gl.bufferViews.push({ buffer: 0, byteOffset: append(Buffer.concat(iParts)), byteLength: iBytes, target: 34963, name: "TU154_AZS_IDX" }) - 1;
  const addF32 = (arr, type, minMax) => {
    const fb = Buffer.alloc(arr.length * 4);
    arr.forEach((v, i) => fb.writeFloatLE(v, i * 4));
    const bv = gl.bufferViews.push({ buffer: 0, byteOffset: append(fb), byteLength: fb.length }) - 1;
    const acc = { bufferView: bv, componentType: 5126, count: arr.length / (type === "SCALAR" ? 1 : 4), type };
    if (minMax) { acc.min = minMax[0]; acc.max = minMax[1]; }
    return gl.accessors.push(acc) - 1;
  };
  gl.animations = gl.animations || [];
  const tAcc = addF32([0, 1], "SCALAR", [[0], [1]]);
  const quatAcc = new Map();
  const names = new Set(gl.nodes.map(n => n.name));
  // Click boxes: one shape per wall (the lever points into the cabin), one node per breaker at its pivot.
  const hitMat = gl.materials.findIndex(m => m.name === "TU154_CK_HIT");
  if (hitMat < 0) throw new Error("injectAzsBreakers: TU154_CK_HIT material not found");
  const hitPrim = {};
  for (const [side, kindName] of [["L", "small"], ["R", "small"], ["L", "big"], ["R", "big"]]) {
    const HIT = KINDS[kindName].hit;
    const into = list.panel_x[side] > 0 ? -1 : 1;
    const xs = [into * HIT.out, -into * HIT.back].sort((a, b) => a - b);
    const mn = [xs[0], -HIT.halfY, -HIT.halfZ], mx = [xs[1], HIT.halfY, HIT.halfZ];
    const { vb, ib } = hitboxBuffers(mn, mx);
    const hv = gl.bufferViews.push({ buffer: 0, byteOffset: append(vb), byteLength: vb.length, byteStride: STRIDE, target: 34962, name: `TU154_AZSH_VTX_${side}_${kindName}` }) - 1;
    const hi = gl.bufferViews.push({ buffer: 0, byteOffset: append(ib), byteLength: ib.length, target: 34963, name: `TU154_AZSH_IDX_${side}_${kindName}` }) - 1;
    const acc = (o) => gl.accessors.push(o) - 1;
    hitPrim[side + kindName] = {
      attributes: {
        POSITION: acc({ bufferView: hv, componentType: 5126, count: 24, type: "VEC3", min: mn.map(Math.fround), max: mx.map(Math.fround) }),
        TANGENT: acc({ bufferView: hv, byteOffset: 12, componentType: 5120, count: 24, type: "VEC4" }),
        NORMAL: acc({ bufferView: hv, byteOffset: 16, componentType: 5120, count: 24, type: "VEC4" }),
        TEXCOORD_0: acc({ bufferView: hv, byteOffset: 20, componentType: 5122, count: 24, type: "VEC2" }),
        TEXCOORD_1: acc({ bufferView: hv, byteOffset: 24, componentType: 5122, count: 24, type: "VEC2" }),
        COLOR_0: acc({ bufferView: hv, byteOffset: 28, componentType: 5123, count: 24, type: "VEC4" }),
      },
      indices: acc({ bufferView: hi, componentType: 5123, count: 36, type: "SCALAR", min: [0], max: [23] }),
      material: hitMat, mode: 4,
      extras: { ASOBO_primitive: { PrimitiveCount: 12, UV2Length: 0, UVLength: 0, VertexCount: 24, VertexType: "VTX", VertexVersion: 2 } },
    };
  }
  const tilt = { L: [], R: [] };
  for (const m of made) {
    const src = m.lv.pieces[0].chunk.prim;
    const name = `TU154_AZS_${m.b.id}`;
    if (names.has(name)) throw new Error(`injectAzsBreakers: node ${name} already exists`);
    const attrs = {};
    for (const [sem, ai] of Object.entries(src.attributes)) {
      const a = JSON.parse(JSON.stringify(gl.accessors[ai]));
      const rel = (a.byteOffset || 0) - (gl.accessors[src.attributes.POSITION].byteOffset || 0);
      a.bufferView = vbv; a.byteOffset = m.vOff + rel; a.count = m.vCount;
      delete a.min; delete a.max;
      if (sem === "POSITION") { a.min = m.mn; a.max = m.mx; }
      attrs[sem] = gl.accessors.push(a) - 1;
    }
    const iAcc = gl.accessors.push({ bufferView: ibv, byteOffset: m.iOff, componentType: 5123, count: m.iCount, type: "SCALAR" }) - 1;
    const mesh = gl.meshes.push({
      name,
      primitives: [{
        attributes: attrs, indices: iAcc, material: src.material, mode: 4,
        extras: { ASOBO_primitive: { PrimitiveCount: m.iCount / 3, UV2Length: uvLength, UVLength: uvLength, VertexCount: m.vCount, VertexType: "VTX", VertexVersion: 2 } },
      }],
    }) - 1;
    const node = gl.nodes.push({ name, mesh, translation: m.lv.pivot.map(v => +v.toFixed(6)), extensions: { ASOBO_unique_id: { id: name } } }) - 1;
    sceneNodes.push(node);
    const hitName = `TU154_AZSH_${m.b.id}`;
    if (names.has(hitName)) throw new Error(`injectAzsBreakers: node ${hitName} already exists`);
    const hitMesh = gl.meshes.push({ name: hitName, primitives: [JSON.parse(JSON.stringify(hitPrim[m.b.side + m.b.kind]))] }) - 1;
    sceneNodes.push(gl.nodes.push({ name: hitName, mesh: hitMesh, translation: m.lv.hitAt.map(v => +v.toFixed(6)), extensions: { ASOBO_unique_id: { id: hitName } } }) - 1);
    const qk = m.turn.toFixed(4);
    if (!quatAcc.has(qk)) quatAcc.set(qk, addF32([0, 0, 0, 1, 0, 0, Math.sin(m.turn / 2), Math.cos(m.turn / 2)], "VEC4"));
    gl.animations.push({
      name,
      channels: [{ sampler: 0, target: { node, path: "rotation" } }],
      samplers: [{ input: tAcc, interpolation: "LINEAR", output: quatAcc.get(qk) }],
    });
    tilt[m.b.side].push(Math.abs(m.turn) * 90 / Math.PI);
  }
  gl.buffers[0].byteLength = out.length;
  gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_unique_id"])].sort();
  injected = made.map(m => m.b);
  const avg = (a) => +(a.reduce((s, v) => s + v, 0) / a.length).toFixed(1);
  return {
    bin: out,
    stats: {
      breakers: made.length, big: made.filter(m => m.b.kind === "big").length, cutTris, chunksCut: cut.size, strayLevers: eng.stray,
      worstMatchMm: +(Math.max(eng.worst, rus.worst) * 1000).toFixed(2),
      tiltDeg: { L: avg(tilt.L), R: avg(tilt.R) }, addedBytes: out.length - bin.length,
    },
  };
}
function breakerMouseRect(b) {
  const name = `TU154_AZS_${b.id}`;
  const v = `L:1:TU_azs_off_${b.id}, number`;
  const panel = b.side === "L" ? "left" : "right";
  const tip = b.kind !== "big" ? `Circuit breaker, ${panel} panel, row ${b.row} no. ${b.col}`
    : b.group === "azr" ? `AZR-60 circuit breaker, ${panel} panel, no. ${b.col}`
      : `Lighting panel circuit breaker, ${panel} panel, no. ${b.col}`;
  const flip = `(${v}) 0.5 &gt; if{ 0 } els{ 1 } (&gt;${v}) (L:1:TU_azs_clicks, number) 1 + (&gt;L:1:TU_azs_clicks, number)`;
  const codeDef =
    `(M:Event) 'LeftRelease' scmi 0 == (M:Event) 'Unlock' scmi 0 == or (M:Event) 'Leave' scmi 0 == or if{ 0 (&gt;O:CK_DN) quit } ` +
    `(M:Event) 'LeftSingle' scmi 0 == (M:Event) 'Lock' scmi 0 == or if{ (O:CK_DN) ! if{ 1 (&gt;O:CK_DN) ${flip} } quit }`;
  const codeDrag = `(M:Event) 'Lock' scmi 0 == if{ ${flip} quit }`;
  return [
    `\t\t\t<Component ID="AZSI_${b.id}" Node="TU154_AZSH_${b.id}">`,
    `\t\t\t\t<MouseRect>`,
    `\t\t\t\t\t<IMCursorsInstances><IMDefault><Cursor>UpDownArrows</Cursor></IMDefault><IMDrag><Cursor>Hand</Cursor></IMDrag></IMCursorsInstances>`,
    `\t\t\t\t\t<IMMouseFlagsInstances><IMDefault>LeftSingle+LeftRelease+Lock+Unlock+Leave</IMDefault><IMDrag>Lock</IMDrag></IMMouseFlagsInstances>`,
    `\t\t\t\t\t<IMTooltipsInstances><IMDefault><TooltipID>${tip}</TooltipID></IMDefault><IMDrag><TooltipEntries Disabled="False"><TTTitle RPN="True">'${tip}'</TTTitle></TooltipEntries></IMDrag></IMTooltipsInstances>`,
    `\t\t\t\t\t<Lock>False</Lock>`,
    `\t\t\t\t\t<LockFlagsTemporary>LeftSingle</LockFlagsTemporary>`,
    `\t\t\t\t\t<HighlightNodeId>${name}</HighlightNodeId>`,
    `\t\t\t\t\t<CallbackCode>`,
    `\t\t\t\t\t\t<IMCodeInstances><IMDefault>${codeDef}</IMDefault><IMDrag>${codeDrag}</IMDrag></IMCodeInstances>`,
    `\t\t\t\t\t\t<DragMode>Default</DragMode>`,
    `\t\t\t\t\t\t<DragUseAnimLag>True</DragUseAnimLag>`,
    `\t\t\t\t\t\t<DragAxis>Any</DragAxis>`,
    `\t\t\t\t\t\t<DragScalar>0.025</DragScalar>`,
    `\t\t\t\t\t\t<DragFlagsLockable>LeftDrag+RightDrag+MiddleDrag</DragFlagsLockable>`,
    `\t\t\t\t\t</CallbackCode>`,
    `\t\t\t\t</MouseRect>`,
    `\t\t\t</Component>`,
  ].join("\n");
}
function injectAzsBreakersIntoInteriorXml(xml) {
  if (!injected) throw new Error("injectAzsBreakersIntoInteriorXml: run injectAzsBreakers first");
  const lag = +(100 / TRAVEL_S).toFixed(1);
  const parts = [`\t\t<Component ID="TU154_AZS_BREAKERS">`];
  for (const b of injected) {
    parts.push(
      `\t\t\t<Animation Name="TU154_AZS_${b.id}" Guid="" Length="100" Type="Sim" TypeParam="AutoPlay">`,
      `\t\t\t\t<Parameter><Code>(L:1:TU_azs_off_${b.id}, number) 100 * 0 max 100 min</Code><Lag>${lag}</Lag><Wrap>False</Wrap><Delta>False</Delta><BlendWeight>1.0</BlendWeight></Parameter>`,
      `\t\t\t</Animation>`
    );
  }
  for (const b of injected) parts.push(breakerMouseRect(b));
  parts.push(`\t\t</Component>`);
  const end = xml.lastIndexOf("</Behaviors>");
  if (end < 0) throw new Error("TU154_INTERIOR.xml: missing </Behaviors>");
  return xml.slice(0, end) + parts.join("\n") + "\n\t" + xml.slice(end);
}
module.exports = { injectAzsBreakers, injectAzsBreakersIntoInteriorXml };
