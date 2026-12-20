"use strict";
const CY = -2.10;
const STATIONS = [
  [-14.20, [1.933, 1.908, 1.687, 1.356, 1.035, 0.866, 0.767, 0.689, 0.598]],
  [-10.00, [1.881, 1.889, 1.884, 1.732, 1.609, 1.492, 1.405, 1.373, 1.379]],
  [ -5.50, [1.941, 1.941, 1.893, 1.872, 1.855, 1.813, 1.814, 1.742, 1.823]],
  [  0.00, [1.942, 1.942, 1.903, 1.897, 1.888, 1.860, 1.850, 1.840, 1.840]],
  [  6.00, [1.941, 1.937, 1.923, 1.897, 1.888, 1.860, 1.850, 1.834, 1.840]],
  [ 12.00, [1.910, 1.910, 1.910, 1.897, 1.888, 1.851, 1.838, 1.828, 1.828]],
  [ 16.50, [1.893, 1.892, 1.886, 1.886, 1.880, 1.827, 1.821, 1.823, 1.823]],
  [ 18.50, [1.718, 1.716, 1.699, 1.689, 1.700, 1.712, 1.756, 1.776, 1.777]],
  [ 19.50, [1.612, 1.608, 1.574, 1.595, 1.630, 1.650, 1.691, 1.718, 1.721]],
  [ 20.30, [1.497, 1.490, 1.453, 1.486, 1.505, 1.560, 1.617, 1.654, 1.657]],
  [ 20.85, [1.392, 1.219, 1.263, 1.358, 1.403, 1.449, 1.518, 1.574, 1.591]],
  [ 21.35, [1.218, 1.214, 1.214, 1.232, 1.284, 1.312, 1.423, 1.481, 1.487]],
  [ 21.80, [1.056, 1.049, 1.017, 1.018, 1.142, 1.247, 1.340, 1.419, 1.424]],
  [ 22.25, [0.687, 0.688, 0.690, 0.750, 0.886, 1.182, 1.248, 1.281, 1.348]],
  [ 22.90, [0.344, 0.379, 0.483, 0.535, 0.658, 0.877, 1.068, 1.152, 1.195]],
  [ 23.50, [0.180, 0.180, 0.180, 0.302, 0.504, 0.570, 0.780, 0.983, 0.958]],
];
function f16(x) {
  const f = new Float32Array([x]), u = new Uint32Array(f.buffer)[0];
  const sgn = (u >>> 16) & 0x8000, e = ((u >>> 23) & 0xff) - 127 + 15, m = u & 0x7fffff;
  if (e <= 0) return sgn;
  if (e >= 31) return sgn | 0x7c00;
  return sgn | (e << 10) | ((m + 0x1000) >>> 13);
}
const i8 = (x) => Math.max(-127, Math.min(127, Math.round(x * 127)));
function injectEnvOccluder(gl, bin) {
  if (!gl.extensionsUsed) gl.extensionsUsed = [];
  if (!gl.extensionsUsed.includes("ASOBO_material_environment_occluder")) {
    gl.extensionsUsed.push("ASOBO_material_environment_occluder");
  }
  const matIdx = gl.materials.length;
  gl.materials.push({
    name: "TU154_ENV_OCCLUDER_MAT",
    extensions: { ASOBO_material_environment_occluder: {} },
  });
  const NSEC = 16;
  const P = [], N = [], I = [];
  const addVert = (x, y, z, nx, ny, nz) => {
    const l = Math.hypot(nx, ny, nz) || 1;
    P.push(x, y, z);
    N.push(nx / l, ny / l, nz / l);
    return (P.length / 3) - 1;
  };
  const addTriOutward = (a, b, c, outDir) => {
    const ax = P[3 * a], ay = P[3 * a + 1], az = P[3 * a + 2];
    const e1x = P[3 * b] - ax, e1y = P[3 * b + 1] - ay, e1z = P[3 * b + 2] - az;
    const e2x = P[3 * c] - ax, e2y = P[3 * c + 1] - ay, e2z = P[3 * c + 2] - az;
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;
    // MSFS 2024 optimized VTX v2 uses CW front faces: dot(cross(p1-p0, p2-p0), outward) <= 0
    if (fnx * outDir[0] + fny * outDir[1] + fnz * outDir[2] <= 0) I.push(a, b, c);
    else I.push(a, c, b);
  };
  // Build 16-sector rings along Z
  const ringIdx = [];
  for (let s = 0; s < STATIONS.length; s++) {
    const [z, rbins] = STATIONS[s];
    const prevZ = STATIONS[Math.max(0, s - 1)][0], nextZ = STATIONS[Math.min(STATIONS.length - 1, s + 1)][0];
    const prevR = STATIONS[Math.max(0, s - 1)][1], nextR = STATIONS[Math.min(STATIONS.length - 1, s + 1)][1];
    const ring = [];
    for (let k = 0; k < NSEC; k++) {
      const bi = k <= 8 ? k : (16 - k);
      const sgnX = k <= 8 ? 1 : -1;
      const ang = (bi * 22.5) * Math.PI / 180;
      const r = rbins[bi];
      const sinA = Math.sin(ang), cosA = Math.cos(ang);
      const x = sgnX * r * sinA;
      const y = CY + r * cosA;
      // Outward normal incl. axial taper slope -dr/dz
      const drdz = (nextR[bi] - prevR[bi]) / Math.max(0.05, nextZ - prevZ);
      const nx = sgnX * sinA;
      const ny = cosA;
      const nz = -drdz;
      ring.push(addVert(x, y, z, nx, ny, nz));
    }
    ringIdx.push(ring);
  }
  // Loft side quads
  for (let s = 0; s < STATIONS.length - 1; s++) {
    const rA = ringIdx[s], rB = ringIdx[s + 1];
    for (let k = 0; k < NSEC; k++) {
      const k2 = (k + 1) % NSEC;
      const a = rA[k], b = rB[k], c = rA[k2], d = rB[k2];
      const outDir = [N[3 * a] + N[3 * d], N[3 * a + 1] + N[3 * d + 1], N[3 * a + 2] + N[3 * d + 2]];
      addTriOutward(a, b, c, outDir);
      addTriOutward(c, b, d, outDir);
    }
  }
  {
    const z0 = STATIONS[0][0];
    const r0 = ringIdx[0];
    let cy0 = 0;
    for (const vi of r0) cy0 += P[3 * vi + 1];
    cy0 /= r0.length;
    const cAft = addVert(0, cy0, z0, 0, 0, -1);
    for (let k = 0; k < NSEC; k++) {
      addTriOutward(cAft, r0[k], r0[(k + 1) % NSEC], [0, 0, -1]);
    }
  }
  // Forward nose endcap (Z = STATIONS[last][0], outward normal = [0, 0, +1])
  {
    const z1 = STATIONS[STATIONS.length - 1][0];
    const r1 = ringIdx[ringIdx.length - 1];
    let cy1 = 0;
    for (const vi of r1) cy1 += P[3 * vi + 1];
    cy1 /= r1.length;
    const cFwd = addVert(0, cy1, z1, 0, 0, 1);
    for (let k = 0; k < NSEC; k++) {
      addTriOutward(cFwd, r1[k], r1[(k + 1) % NSEC], [0, 0, 1]);
    }
  }
  const nV = P.length / 3;
  const vb = Buffer.alloc(nV * 36);
  const idx = Buffer.alloc(I.length * 2);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  const uv0 = f16(0.5);
  for (let v = 0; v < nV; v++) {
    const o = v * 36;
    const n = [N[3 * v], N[3 * v + 1], N[3 * v + 2]];
    for (let c = 0; c < 3; c++) {
      const val = P[3 * v + c];
      vb.writeFloatLE(val, o + 4 * c);
      if (val < mn[c]) mn[c] = val;
      if (val > mx[c]) mx[c] = val;
    }
    const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let t = [ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]];
    const tl = Math.hypot(t[0], t[1], t[2]) || 1;
    t = t.map((x) => x / tl);
    t.forEach((x, k) => vb.writeInt8(i8(x), o + 12 + k)); vb.writeInt8(127, o + 15);
    n.forEach((x, k) => vb.writeInt8(i8(x), o + 16 + k)); vb.writeInt8(127, o + 19);
    vb.writeUInt16LE(uv0, o + 20); vb.writeUInt16LE(uv0, o + 22);
    vb.writeUInt16LE(uv0, o + 24); vb.writeUInt16LE(uv0, o + 26);
    for (let k = 0; k < 4; k++) vb.writeUInt16LE(0x3c00, o + 28 + 2 * k);
  }
  I.forEach((vi, k) => idx.writeUInt16LE(vi, k * 2));
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(bin);
  const view = (b, target, extra) => {
    gl.bufferViews.push(Object.assign({ buffer: 0, byteOffset: out.length, byteLength: b.length, target }, extra || {}));
    out = pad(Buffer.concat([out, b]));
    return gl.bufferViews.length - 1;
  };
  const acc = (bv, ct, count, type, extra) => {
    gl.accessors.push(Object.assign({ bufferView: bv, componentType: ct, count, type }, extra || {}));
    return gl.accessors.length - 1;
  };
  const vbv = view(vb, 34962, { byteStride: 36, name: "BufferViewVertexND" });
  const attrs = {
    POSITION: acc(vbv, 5126, nV, "VEC3", { min: mn, max: mx }),
    TANGENT: acc(vbv, 5120, nV, "VEC4", { byteOffset: 12 }),
    NORMAL: acc(vbv, 5120, nV, "VEC4", { byteOffset: 16 }),
    TEXCOORD_0: acc(vbv, 5122, nV, "VEC2", { byteOffset: 20 }),
    TEXCOORD_1: acc(vbv, 5122, nV, "VEC2", { byteOffset: 24 }),
    COLOR_0: acc(vbv, 5123, nV, "VEC4", { byteOffset: 28 }),
  };
  const aIdx = acc(view(idx, 34963, { name: "BufferViewIndexU16" }), 5123, I.length, "SCALAR");
  gl.meshes.push({
    name: "TU154_ENV_OCCLUDER",
    primitives: [{
      attributes: attrs,
      indices: aIdx,
      material: matIdx,
      mode: 4,
      extras: {
        ASOBO_primitive: {
          PrimitiveCount: I.length / 3,
          UV2Length: 0,
          UVLength: 0,
          VertexCount: nV,
          VertexType: "VTX",
          VertexVersion: 2,
        },
      },
    }],
  });
  gl.nodes.push({
    name: "TU154_ENV_OCCLUDER",
    mesh: gl.meshes.length - 1,
    extensions: { ASOBO_unique_id: { id: "TU154_ENV_OCCLUDER" } },
  });
  gl.scenes[gl.scene || 0].nodes.push(gl.nodes.length - 1);
  gl.buffers[0].byteLength = out.length;
  return { bin: out, stats: { stations: STATIONS.length, verts: nV, tris: I.length / 3 } };
}
module.exports = { injectEnvOccluder };
