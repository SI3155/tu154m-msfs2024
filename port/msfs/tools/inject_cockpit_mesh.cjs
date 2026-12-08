// Injects staged Blender-upgraded foreground cockpit meshes (MSFS 2024 VTX-v2) into TU154_INTERIOR.gltf/.bin (GPL-3).
"use strict";
const fs = require("fs");
const path = require("path");
const MESH_STAGE = path.resolve(__dirname, "..", "stage", "cockpit_mesh");
const MESH_P2_STAGE = path.resolve(__dirname, "..", "stage", "cockpit_mesh_p2");
const _f32Buf = new ArrayBuffer(4);
const _f32View = new DataView(_f32Buf);
function f16ToF32(h) {
  const s = (h & 0x8000) << 16;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x03ff;
  let bits;
  if (e === 0) {
    if (m === 0) {
      bits = s;
    } else {
      let exp = 113;
      let mant = m;
      while ((mant & 0x0400) === 0) {
        mant <<= 1;
        exp--;
      }
      bits = s | (exp << 23) | ((mant & 0x03ff) << 13);
    }
  } else if (e === 31) {
    bits = s | 0x7f800000 | (m << 13);
  } else {
    bits = s | ((e + 112) << 23) | (m << 13);
  }
  _f32View.setUint32(0, bits, true);
  return _f32View.getFloat32(0, true);
}
function f32ToF16(val) {
  _f32View.setFloat32(0, val, true);
  const f = _f32View.getUint32(0, true);
  const sign = (f >>> 16) & 0x8000;
  const exp = (f >>> 23) & 0xff;
  let frac = f & 0x7fffff;
  if (exp === 0xff) {
    return sign | 0x7c00 | (frac ? 0x0200 | (frac >>> 13) : 0);
  }
  const newExp = exp - 112;
  if (newExp >= 31) return sign | 0x7c00;
  if (newExp <= 0) {
    if (newExp < -10) return sign;
    frac |= 0x800000;
    const shift = 14 - newExp;
    const half = 1 << (shift - 1);
    const lsb = (frac >>> shift) & 1;
    const rounded = (frac + half - 1 + lsb) >>> shift;
    return sign | rounded;
  }
  const lsb = (frac >>> 13) & 1;
  const mant = frac + 0x0fff + lsb;
  let outExp = newExp;
  let outMant = mant & 0x7fffff;
  if (mant & 0x800000) {
    outMant = 0;
    outExp += 1;
    if (outExp >= 31) return sign | 0x7c00;
  }
  return sign | (outExp << 10) | (outMant >>> 13);
}
function accLayout(gl, accIdx, defaultElemSize) {
  const acc = gl.accessors[accIdx];
  const bv = gl.bufferViews[acc.bufferView];
  return {
    acc,
    base: (bv.byteOffset || 0) + (acc.byteOffset || 0),
    stride: bv.byteStride || defaultElemSize,
  };
}
function quantI8(v) {
  return Math.max(-127, Math.min(127, Math.round(v * 127)));
}
function patchTksPanelAndSwitches(gl, bin0) {
  let bin = bin0;
  const P0 = [-0.2314, -1.0768, 21.0042];
  const PN = [0.0, -0.984806, -0.173661];
  const E1 = [1.0, 0.0, 0.0];
  const E2 = [0.0, -0.173661, 0.984806];
  const FLAT_NRM_I8 = [0, -125, -22, 127];
  const FLAT_TAN_I8 = [-127, 0, 0, -127];
  const evalUv = (wx, wz) => [
    0.67082405 - 1.19601078 * wx + 0.00213914 * wz,
    -24.62491505 - 0.00010278 * wx + 1.20517532 * wz,
  ];
  // Part A: Flatten TKS-P2 faceplate & linearize LATITUDE UVs on EN/RUS CKL_FP nodes
  let tksPanelVerts = 0;
  for (const nodeName of ["CKL_FP_lights_ovhd_panel_int_001", "CKL_FPR_lights_ovhd_panel_int_001"]) {
    const ni = gl.nodes.findIndex((n) => n.name === nodeName);
    if (ni < 0 || gl.nodes[ni].mesh === undefined) {
      throw new Error(`patchTksPanelAndSwitches: node ${nodeName} not found`);
    }
    const t = gl.nodes[ni].translation || [0, 0, 0];
    const prim = gl.meshes[gl.nodes[ni].mesh].primitives[0];
    const posL = accLayout(gl, prim.attributes.POSITION, 12);
    const tanL = accLayout(gl, prim.attributes.TANGENT, 4);
    const nrmL = accLayout(gl, prim.attributes.NORMAL, 4);
    const uv0L = accLayout(gl, prim.attributes.TEXCOORD_0, 4);
    const uv1L = prim.attributes.TEXCOORD_1 !== undefined ? accLayout(gl, prim.attributes.TEXCOORD_1, 4) : null;
    const idxL = accLayout(gl, prim.indices, prim.indices !== undefined && gl.accessors[prim.indices].componentType === 5125 ? 4 : 2);
    const idxSize = idxL.acc.componentType === 5125 ? 4 : 2;
    const vertOk = (vi) => {
      const po = posL.base + vi * posL.stride;
      const wx = bin.readFloatLE(po) + t[0];
      const wy = bin.readFloatLE(po + 4) + t[1];
      const wz = bin.readFloatLE(po + 8) + t[2];
      if (wx < -0.24 || wx > -0.10 || wz < 20.92 || wz > 21.04) return false;
      const h = (wx - P0[0]) * PN[0] + (wy - P0[1]) * PN[1] + (wz - P0[2]) * PN[2];
      if (Math.abs(h) >= 0.00035) return false;
      const no = nrmL.base + vi * nrmL.stride;
      const dotN = (bin.readInt8(no) * PN[0] + bin.readInt8(no + 1) * PN[1] + bin.readInt8(no + 2) * PN[2]) / 127.0;
      if (dotN <= 0.85) return false;
      const uo = uv0L.base + vi * uv0L.stride;
      const uOrig = f16ToF32(bin.readUInt16LE(uo));
      const vOrig = f16ToF32(bin.readUInt16LE(uo + 2));
      const [uPred, vPred] = evalUv(wx, wz);
      // Exclude the 6 latitude-index needle vertices whose |dUV| > 0.05
      return Math.abs(uOrig - uPred) < 0.005 && Math.abs(vOrig - vPred) < 0.005;
    };
    let selectedTris = 0;
    const selectedVerts = new Set();
    for (let i = 0; i < idxL.acc.count; i += 3) {
      const io = idxL.base + i * idxSize;
      const i0 = idxSize === 4 ? bin.readUInt32LE(io) : bin.readUInt16LE(io);
      const i1 = idxSize === 4 ? bin.readUInt32LE(io + idxSize) : bin.readUInt16LE(io + idxSize);
      const i2 = idxSize === 4 ? bin.readUInt32LE(io + 2 * idxSize) : bin.readUInt16LE(io + 2 * idxSize);
      if (vertOk(i0) && vertOk(i1) && vertOk(i2)) {
        selectedTris++;
        selectedVerts.add(i0);
        selectedVerts.add(i1);
        selectedVerts.add(i2);
      }
    }
    if (selectedTris !== 48 || selectedVerts.size !== 82) {
      throw new Error(`patchTksPanelAndSwitches(${nodeName}): expected 48 tris / 82 verts, got ${selectedTris} tris / ${selectedVerts.size} verts`);
    }
    for (const vi of selectedVerts) {
      const po = posL.base + vi * posL.stride;
      const wx = bin.readFloatLE(po) + t[0];
      const wy = bin.readFloatLE(po + 4) + t[1];
      const wz = bin.readFloatLE(po + 8) + t[2];
      const h = (wx - P0[0]) * PN[0] + (wy - P0[1]) * PN[1] + (wz - P0[2]) * PN[2];
      const wxNew = wx - h * PN[0];
      const wyNew = wy - h * PN[1];
      const wzNew = wz - h * PN[2];
      bin.writeFloatLE(wxNew - t[0], po);
      bin.writeFloatLE(wyNew - t[1], po + 4);
      bin.writeFloatLE(wzNew - t[2], po + 8);
      const to = tanL.base + vi * tanL.stride;
      const no = nrmL.base + vi * nrmL.stride;
      for (let k = 0; k < 4; k++) {
        bin.writeInt8(FLAT_TAN_I8[k], to + k);
        bin.writeInt8(FLAT_NRM_I8[k], no + k);
      }
      const [uLin, vLin] = evalUv(wxNew, wzNew);
      const u16 = f32ToF16(uLin);
      const v16 = f32ToF16(vLin);
      const uo0 = uv0L.base + vi * uv0L.stride;
      bin.writeUInt16LE(u16, uo0);
      bin.writeUInt16LE(v16, uo0 + 2);
      if (uv1L) {
        const uo1 = uv1L.base + vi * uv1L.stride;
        bin.writeUInt16LE(u16, uo1);
        bin.writeUInt16LE(v16, uo1 + 2);
      }
    }
    // Recompute POSITION accessor min/max
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let vi = 0; vi < posL.acc.count; vi++) {
      const po = posL.base + vi * posL.stride;
      for (let k = 0; k < 3; k++) {
        const v = bin.readFloatLE(po + k * 4);
        if (v < min[k]) min[k] = v;
        if (v > max[k]) max[k] = v;
      }
    }
    posL.acc.min = min;
    posL.acc.max = max;
    tksPanelVerts += selectedVerts.size;
  }
  // Part B: Center & upgrade all 6 TKS slide switches (24-segment beveled/domed thumb-pegs)
  const SW_SPECS = [
    ["CK_C1_switchers_ovhd_tks_mode_right_b0367",  0.00017, 0.00017],
    ["CK_C1R_switchers_ovhd_tks_mode_right_b0367", 0.00017, 0.00017],
    ["CK_C1_switchers_ovhd_tks_mode_left_b0368",  -0.00007, 0.00031],
    ["CK_C1R_switchers_ovhd_tks_mode_left_b0368", -0.00007, 0.00031],
    ["CK_C1_switchers_ovhd_tks_lat_mode_b0369",   -0.00007, 0.00038],
    ["CK_C1R_switchers_ovhd_tks_lat_mode_b0369",  -0.00007, 0.00038],
  ];
  const N_SEG = 24;
  const RINGS = [
    { h: -0.00550, r: 0.00190, nr: 0.998, nn: -0.056 },
    { h: 0.00360, r: 0.00235, nr: 0.998, nn: -0.056 },
    { h: 0.00410, r: 0.00210, nr: 0.707, nn: 0.707 },
    { h: 0.00435, r: 0.00155, nr: 0.309, nn: 0.951 },
  ];
  const VERT_COUNT = RINGS.length * N_SEG + 1;
  const INDEX_COUNT = ((RINGS.length - 1) * N_SEG * 2 + N_SEG) * 3;
  const PRIM_COUNT = INDEX_COUNT / 3;
  const UV_LEN = 0.018521832302212715;
  const chunks = [bin];
  let curLen = bin.length;
  let tksSwitches = 0;
  for (const [swName, dxMeters, dE2Meters] of SW_SPECS) {
    const ni = gl.nodes.findIndex((n) => n.name === swName);
    if (ni < 0 || gl.nodes[ni].mesh === undefined) {
      throw new Error(`patchTksPanelAndSwitches: switch ${swName} not found`);
    }
    const meshObj = gl.meshes[gl.nodes[ni].mesh];
    const oldPrim = meshObj.primitives[0];
    const oldPosL = accLayout(gl, oldPrim.attributes.POSITION, 12);
    const cOrig = [0, 0, 0];
    for (let vi = 0; vi < oldPosL.acc.count; vi++) {
      const po = oldPosL.base + vi * oldPosL.stride;
      cOrig[0] += bin.readFloatLE(po);
      cOrig[1] += bin.readFloatLE(po + 4);
      cOrig[2] += bin.readFloatLE(po + 8);
    }
    cOrig[0] /= oldPosL.acc.count;
    cOrig[1] /= oldPosL.acc.count;
    cOrig[2] /= oldPosL.acc.count;
    const hOrig = (cOrig[0] - P0[0]) * PN[0] + (cOrig[1] - P0[1]) * PN[1] + (cOrig[2] - P0[2]) * PN[2];
    const cPlane = [
      cOrig[0] - hOrig * PN[0] + dxMeters + dE2Meters * E2[0],
      cOrig[1] - hOrig * PN[1] + dE2Meters * E2[1],
      cOrig[2] - hOrig * PN[2] + dE2Meters * E2[2],
    ];
    const vByteLen = VERT_COUNT * 36;
    const iByteLen = INDEX_COUNT * 2;
    const vBuf = Buffer.alloc(vByteLen);
    const iBuf = Buffer.alloc(iByteLen);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const writeVert = (vi, pos, tan, nrm, u, v) => {
      const o = vi * 36;
      for (let k = 0; k < 3; k++) {
        vBuf.writeFloatLE(pos[k], o + k * 4);
        if (pos[k] < min[k]) min[k] = pos[k];
        if (pos[k] > max[k]) max[k] = pos[k];
      }
      vBuf.writeInt8(quantI8(tan[0]), o + 12);
      vBuf.writeInt8(quantI8(tan[1]), o + 13);
      vBuf.writeInt8(quantI8(tan[2]), o + 14);
      vBuf.writeInt8(127, o + 15);
      vBuf.writeInt8(quantI8(nrm[0]), o + 16);
      vBuf.writeInt8(quantI8(nrm[1]), o + 17);
      vBuf.writeInt8(quantI8(nrm[2]), o + 18);
      vBuf.writeInt8(127, o + 19);
      const u16 = f32ToF16(u);
      const v16 = f32ToF16(v);
      vBuf.writeUInt16LE(u16, o + 20);
      vBuf.writeUInt16LE(v16, o + 22);
      vBuf.writeUInt16LE(u16, o + 24);
      vBuf.writeUInt16LE(v16, o + 26);
      vBuf.writeUInt16LE(15360, o + 28);
      vBuf.writeUInt16LE(15360, o + 30);
      vBuf.writeUInt16LE(15360, o + 32);
      vBuf.writeUInt16LE(15360, o + 34);
    };
    for (let rIdx = 0; rIdx < RINGS.length; rIdx++) {
      const ring = RINGS[rIdx];
      for (let k = 0; k < N_SEG; k++) {
        const th = (2 * Math.PI * k) / N_SEG;
        const cTh = Math.cos(th);
        const sTh = Math.sin(th);
        const radial = [
          cTh * E1[0] + sTh * E2[0],
          cTh * E1[1] + sTh * E2[1],
          cTh * E1[2] + sTh * E2[2],
        ];
        const pos = [
          cPlane[0] + ring.r * radial[0] + ring.h * PN[0],
          cPlane[1] + ring.r * radial[1] + ring.h * PN[1],
          cPlane[2] + ring.r * radial[2] + ring.h * PN[2],
        ];
        const tan = [
          -sTh * E1[0] + cTh * E2[0],
          -sTh * E1[1] + cTh * E2[1],
          -sTh * E1[2] + cTh * E2[2],
        ];
        const nrm = [
          ring.nr * radial[0] + ring.nn * PN[0],
          ring.nr * radial[1] + ring.nn * PN[1],
          ring.nr * radial[2] + ring.nn * PN[2],
        ];
        const u = 0.177 + 0.007 * (ring.r / 0.00235) * cTh;
        const v = 0.763 + 0.007 * (ring.r / 0.00235) * sTh;
        writeVert(rIdx * N_SEG + k, pos, tan, nrm, u, v);
      }
    }
    const apexIdx = RINGS.length * N_SEG;
    const apexPos = [
      cPlane[0] + 0.00445 * PN[0],
      cPlane[1] + 0.00445 * PN[1],
      cPlane[2] + 0.00445 * PN[2],
    ];
    writeVert(apexIdx, apexPos, E1, PN, 0.177, 0.763);
    let io = 0;
    // MSFS 2024 VTX-v2 front faces use CW winding: dot(cross(p1-p0, p2-p0), avgN) < 0
    const pushTri = (a, b, c) => {
      iBuf.writeUInt16LE(a, io);
      iBuf.writeUInt16LE(c, io + 2);
      iBuf.writeUInt16LE(b, io + 4);
      io += 6;
    };
    for (let rIdx = 0; rIdx < RINGS.length - 1; rIdx++) {
      for (let k = 0; k < N_SEG; k++) {
        const kNext = (k + 1) % N_SEG;
        const a = rIdx * N_SEG + k;
        const b = rIdx * N_SEG + kNext;
        const c = (rIdx + 1) * N_SEG + kNext;
        const d = (rIdx + 1) * N_SEG + k;
        pushTri(a, b, c);
        pushTri(a, c, d);
      }
    }
    const topBase = (RINGS.length - 1) * N_SEG;
    for (let k = 0; k < N_SEG; k++) {
      const kNext = (k + 1) % N_SEG;
      pushTri(topBase + k, topBase + kNext, apexIdx);
    }
    const padV = (4 - (curLen % 4)) % 4;
    if (padV) chunks.push(Buffer.alloc(padV));
    const vOff = curLen + padV;
    chunks.push(vBuf);
    curLen = vOff + vByteLen;
    const padI = (4 - (curLen % 4)) % 4;
    if (padI) chunks.push(Buffer.alloc(padI));
    const iOff = curLen + padI;
    chunks.push(iBuf);
    curLen = iOff + iByteLen;
    const vBvIdx = gl.bufferViews.length;
    gl.bufferViews.push({
      buffer: 0,
      byteOffset: vOff,
      byteLength: vByteLen,
      byteStride: 36,
      target: 34962,
      name: "BufferViewVertexND",
    });
    const iBvIdx = gl.bufferViews.length;
    gl.bufferViews.push({
      buffer: 0,
      byteOffset: iOff,
      byteLength: iByteLen,
      target: 34963,
      name: "BufferViewIndexU16",
    });
    const aBase = gl.accessors.length;
    gl.accessors.push(
      { bufferView: vBvIdx, byteOffset: 0, componentType: 5126, count: VERT_COUNT, type: "VEC3", min, max },
      { bufferView: vBvIdx, byteOffset: 12, componentType: 5120, count: VERT_COUNT, type: "VEC4" },
      { bufferView: vBvIdx, byteOffset: 16, componentType: 5120, count: VERT_COUNT, type: "VEC4" },
      { bufferView: vBvIdx, byteOffset: 20, componentType: 5122, count: VERT_COUNT, type: "VEC2" },
      { bufferView: vBvIdx, byteOffset: 24, componentType: 5122, count: VERT_COUNT, type: "VEC2" },
      { bufferView: vBvIdx, byteOffset: 28, componentType: 5123, count: VERT_COUNT, type: "VEC4" },
      { bufferView: iBvIdx, byteOffset: 0, componentType: 5123, count: INDEX_COUNT, type: "SCALAR" }
    );
    const oldExtras = (oldPrim.extras && oldPrim.extras.ASOBO_primitive) || {};
    meshObj.primitives[0] = {
      attributes: {
        POSITION: aBase,
        TANGENT: aBase + 1,
        NORMAL: aBase + 2,
        TEXCOORD_0: aBase + 3,
        TEXCOORD_1: aBase + 4,
        COLOR_0: aBase + 5,
      },
      indices: aBase + 6,
      material: oldPrim.material,
      mode: 4,
      extras: {
        ASOBO_primitive: Object.assign({}, oldExtras, {
          PrimitiveCount: PRIM_COUNT,
          VertexCount: VERT_COUNT,
          UVLength: UV_LEN,
          UV2Length: UV_LEN,
          VertexType: "VTX",
          VertexVersion: 2,
        }),
      },
    };
    tksSwitches++;
  }
  bin = chunks.length > 1 ? Buffer.concat(chunks) : bin;
  gl.buffers[0].byteLength = bin.length;
  return { bin, tksPanelVerts, tksSwitches };
}
function injectMeshStage(gl, bin0, stageDir, jsonName, binName) {
  const metaPath = path.join(stageDir, jsonName);
  const binPath = path.join(stageDir, binName);
  if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
    return { bin: bin0, upgraded: 0, origTris: 0, newTris: 0, primsWritten: 0 };
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const meshBin = fs.readFileSync(binPath);
  const padLen = (4 - (bin0.length % 4)) % 4;
  const baseOff = bin0.length + padLen;
  const newBin = Buffer.concat([bin0, Buffer.alloc(padLen), meshBin]);
  gl.buffers[0].byteLength = newBin.length;
  // Deduplicate BufferView/Accessor allocations when RUS twins share exact binary offsets with EN nodes
  const bvCache = new Map();
  const accCache = new Map();
  const buildPrim = (p, oldPrim) => {
    const key = `${p.vByteOffset}:${p.vByteLength}:${p.iByteOffset}:${p.iByteLength}`;
    let aBase = accCache.get(key);
    if (aBase === undefined) {
      const vKey = `v:${p.vByteOffset}:${p.vByteLength}`;
      let vBvIdx = bvCache.get(vKey);
      if (vBvIdx === undefined) {
        vBvIdx = gl.bufferViews.length;
        gl.bufferViews.push({
          buffer: 0,
          byteOffset: baseOff + p.vByteOffset,
          byteLength: p.vByteLength,
          byteStride: 36,
          target: 34962,
          name: "BufferViewVertexND",
        });
        bvCache.set(vKey, vBvIdx);
      }
      const iKey = `i:${p.iByteOffset}:${p.iByteLength}`;
      let iBvIdx = bvCache.get(iKey);
      if (iBvIdx === undefined) {
        iBvIdx = gl.bufferViews.length;
        gl.bufferViews.push({
          buffer: 0,
          byteOffset: baseOff + p.iByteOffset,
          byteLength: p.iByteLength,
          target: 34963,
          name: "BufferViewIndexU16",
        });
        bvCache.set(iKey, iBvIdx);
      }
      aBase = gl.accessors.length;
      gl.accessors.push(
        { bufferView: vBvIdx, byteOffset: 0, componentType: 5126, count: p.vertexCount, type: "VEC3", min: p.min, max: p.max },
        { bufferView: vBvIdx, byteOffset: 12, componentType: 5120, count: p.vertexCount, type: "VEC4" },
        { bufferView: vBvIdx, byteOffset: 16, componentType: 5120, count: p.vertexCount, type: "VEC4" },
        { bufferView: vBvIdx, byteOffset: 20, componentType: 5122, count: p.vertexCount, type: "VEC2" },
        { bufferView: vBvIdx, byteOffset: 24, componentType: 5122, count: p.vertexCount, type: "VEC2" },
        { bufferView: vBvIdx, byteOffset: 28, componentType: 5123, count: p.vertexCount, type: "VEC4" },
        { bufferView: iBvIdx, byteOffset: 0, componentType: 5123, count: p.indexCount, type: "SCALAR" }
      );
      accCache.set(key, aBase);
    }
    const oldExtras = (oldPrim.extras && oldPrim.extras.ASOBO_primitive) || {};
    return {
      attributes: {
        POSITION: aBase,
        TANGENT: aBase + 1,
        NORMAL: aBase + 2,
        TEXCOORD_0: aBase + 3,
        TEXCOORD_1: aBase + 4,
        COLOR_0: aBase + 5,
      },
      indices: aBase + 6,
      material: oldPrim.material,
      mode: 4,
      extras: {
        ASOBO_primitive: Object.assign({}, oldExtras, {
          PrimitiveCount: p.primitiveCount,
          VertexCount: p.vertexCount,
          UVLength: p.uvLength,
          UV2Length: p.uvLength,
          VertexType: "VTX",
          VertexVersion: 2,
        }),
      },
    };
  };
  const entries = Object.entries(meta.meshes || {});
  let upgraded = 0;
  let origTris = 0;
  let newTris = 0;
  let primsWritten = 0;
  for (const [nodeName, m] of entries) {
    const ni = gl.nodes.findIndex((n) => n.name === nodeName);
    if (ni < 0 || gl.nodes[ni].mesh === undefined) {
      throw new Error(`injectCockpitMesh: node ${nodeName} not found in TU154_INTERIOR.gltf`);
    }
    const meshObj = gl.meshes[gl.nodes[ni].mesh];
    const oldPrim = meshObj.primitives[0];
    if (!oldPrim) throw new Error(`injectCockpitMesh: node ${nodeName} has no primitive[0]`);
    const primList = Array.isArray(m.primitives) ? m.primitives : [m];
    meshObj.primitives = primList.map((p) => buildPrim(p, oldPrim));
    upgraded++;
    origTris += m.origTris || 0;
    newTris += primList.reduce((s, p) => s + (p.primitiveCount || 0), 0);
    primsWritten += primList.length;
  }
  return { bin: newBin, upgraded, origTris, newTris, primsWritten };
}
function injectCockpitMesh(gl, ckBin) {
  const s1 = injectMeshStage(gl, Buffer.from(ckBin), MESH_STAGE, "cockpit_mesh.json", "cockpit_mesh.bin");
  const s2 = injectMeshStage(gl, s1.bin, MESH_P2_STAGE, "cockpit_mesh_p2.json", "cockpit_mesh_p2.bin");
  const tksPatched = patchTksPanelAndSwitches(gl, s2.bin);
  return {
    bin: tksPatched.bin,
    stats: {
      upgradedNodes: s1.upgraded + s2.upgraded,
      p1Nodes: s1.upgraded,
      p2Nodes: s2.upgraded,
      origTris: s1.origTris + s2.origTris,
      newTris: s1.newTris + s2.newTris,
      addedBytes: tksPatched.bin.length - ckBin.length,
      tksPanelVerts: tksPatched.tksPanelVerts,
      tksSwitches: tksPatched.tksSwitches,
    },
  };
}
module.exports = {
  injectCockpitMesh,
};
