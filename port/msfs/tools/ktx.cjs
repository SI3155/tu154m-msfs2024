"use strict";
const BC1 = 133, BC3 = 137, BC5 = 142, BC7 = 145;
const BYTES_PER_BLOCK = { [BC1]: 8, [BC3]: 16, [BC5]: 16, [BC7]: 16 };
const DFD = {
  [BC1]: "2c00000000000000020028008001010003030000080000000000000000003f010000000000000000ffffffff",
  [BC3]: "3c00000000000000020038008201010003030000100000000000000000003f0f0000000000000000ffffffff40003f000000000000000000ffffffff",
  [BC5]: "3c00000000000000020038008401010003030000100000000000000000003f400000000000000080ffffff7f40003f410000000000000080ffffff7f",
  [BC7]: "2c00000000000000020028008601010003030000100000000000000000007f000000000000000000ffffffff",
};
const IDENTIFIER = "ab4b5458203230bb0d0a1a0a";
const COLOUR = {
  vk: BC1,
  flags: ["BILINEAR", "COMPRESSION", "MIPMAP", "REDUCE_LESS", "PLATFORM_FORMAT"],
  sidecar: ["FL_BITMAP_COMPRESSION", "FL_BITMAP_MIPMAP"],
};
const KINDS = {
  albedo: COLOUR,
  emissive: COLOUR,
  albedo_alpha: {
    vk: BC3,
    flags: ["BILINEAR", "COMPRESSION", "MIPMAP", "REDUCE_LESS", "PLATFORM_FORMAT"],
    sidecar: ["FL_BITMAP_COMPRESSION", "FL_BITMAP_MIPMAP"],
    transp: true,
  },
  normal: {
    vk: BC5,
    flags: ["BILINEAR", "COMPRESSION", "MIPMAP", "PLATFORM_FORMAT", "TANGENT_DXT5N", "NO_GAMMA_CORRECTION"],
    sidecar: ["FL_BITMAP_COMPRESSION", "FL_BITMAP_MIPMAP", "FL_BITMAP_TANGENT_DXT5N", "FL_BITMAP_NO_GAMMA_CORRECTION"],
  },
  comp: {
    vk: BC1,
    flags: ["BILINEAR", "COMPRESSION", "MIPMAP", "PLATFORM_FORMAT", "NO_GAMMA_CORRECTION", "METAL_ROUGH_AO_DATA"],
    sidecar: ["FL_BITMAP_COMPRESSION", "FL_BITMAP_MIPMAP", "FL_BITMAP_NO_GAMMA_CORRECTION", "FL_BITMAP_METAL_ROUGH_AO_DATA"],
  },
  colourFine: {
    vk: BC7,
    flags: ["BILINEAR", "COMPRESSION", "MIPMAP", "REDUCE_LESS", "PLATFORM_FORMAT", "NOREDUCE", "QUALITY_HIGH"],
    sidecar: ["FL_BITMAP_COMPRESSION", "FL_BITMAP_MIPMAP", "FL_BITMAP_QUALITY_HIGH"],
  },
};
function mipChain(image) {
  const levels = [image];
  for (let top = image; top.w > 1 || top.h > 1;) {
    const w = Math.max(1, top.w >> 1);
    const h = Math.max(1, top.h >> 1);
    const c = top.channels;
    const data = new Float32Array(w * h * c);
    const xs = top.w > 1 ? 2 : 1;
    const ys = top.h > 1 ? 2 : 1;
    const inv = 1 / (xs * ys);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (c === 4) {
          let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
          let rawR = 0, rawG = 0, rawB = 0;
          for (let j = 0; j < ys; j++) {
            for (let i = 0; i < xs; i++) {
              const p = ((y * ys + j) * top.w + x * xs + i) * 4;
              const r = top.data[p], g = top.data[p + 1], b = top.data[p + 2], a = top.data[p + 3];
              rawR += r; rawG += g; rawB += b;
              sumR += r * a; sumG += g * a; sumB += b * a; sumA += a;
            }
          }
          const dst = (y * w + x) * 4;
          if (sumA > 0) {
            data[dst] = sumR / sumA;
            data[dst + 1] = sumG / sumA;
            data[dst + 2] = sumB / sumA;
          } else {
            data[dst] = rawR * inv;
            data[dst + 1] = rawG * inv;
            data[dst + 2] = rawB * inv;
          }
          data[dst + 3] = sumA * inv;
        } else {
          for (let k = 0; k < c; k++) {
            let sum = 0;
            for (let j = 0; j < ys; j++) {
              for (let i = 0; i < xs; i++) {
                sum += top.data[((y * ys + j) * top.w + x * xs + i) * c + k];
              }
            }
            data[(y * w + x) * c + k] = sum * inv;
          }
        }
      }
    }
    top = { w, h, channels: c, data };
    levels.push(top);
  }
  return levels;
}
const to565 = (r, g, b) => ((Math.round(r * 31 / 255) << 11) | (Math.round(g * 63 / 255) << 5) | Math.round(b * 31 / 255)) >>> 0;
const from565 = v => [((v >> 11) & 31) * 255 / 31, ((v >> 5) & 63) * 255 / 63, (v & 31) * 255 / 31];
function colourLine(px) {
  let m0 = 0, m1 = 0, m2 = 0;
  for (let i = 0; i < 48; i += 3) { m0 += px[i]; m1 += px[i + 1]; m2 += px[i + 2]; }
  m0 /= 16; m1 /= 16; m2 /= 16;
  let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
  for (let i = 0; i < 48; i += 3) {
    const r = px[i] - m0, g = px[i + 1] - m1, b = px[i + 2] - m2;
    c00 += r * r; c01 += r * g; c02 += r * b; c11 += g * g; c12 += g * b; c22 += b * b;
  }
  let a0 = 1, a1 = 1, a2 = 1;
  for (let n = 0; n < 6; n++) {
    const n0 = c00 * a0 + c01 * a1 + c02 * a2;
    const n1 = c01 * a0 + c11 * a1 + c12 * a2;
    const n2 = c02 * a0 + c12 * a1 + c22 * a2;
    const len = Math.hypot(n0, n1, n2);
    if (len < 1e-6) break;
    a0 = n0 / len; a1 = n1 / len; a2 = n2 / len;
  }
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < 48; i += 3) {
    const t = (px[i] - m0) * a0 + (px[i + 1] - m1) * a1 + (px[i + 2] - m2) * a2;
    if (t < low) low = t;
    if (t > high) high = t;
  }
  return { m0, m1, m2, a0, a1, a2, low, high };
}
function bc1Block(px, out, at) {
  const { m0, m1, m2, a0, a1, a2, low, high } = colourLine(px);
  const cl = v => (v < 0 ? 0 : v > 255 ? 255 : v);
  let c0 = to565(cl(m0 + a0 * high), cl(m1 + a1 * high), cl(m2 + a2 * high));
  let c1 = to565(cl(m0 + a0 * low), cl(m1 + a1 * low), cl(m2 + a2 * low));
  if (c0 < c1) { const tmp = c0; c0 = c1; c1 = tmp; }
  out.writeUInt16LE(c0, at);
  out.writeUInt16LE(c1, at + 2);
  if (c0 === c1) { out.writeUInt32LE(0, at + 4); return; }
  const a = from565(c0), b = from565(c1);
  const p2 = [(2 * a[0] + b[0]) / 3, (2 * a[1] + b[1]) / 3, (2 * a[2] + b[2]) / 3];
  const p3 = [(a[0] + 2 * b[0]) / 3, (a[1] + 2 * b[1]) / 3, (a[2] + 2 * b[2]) / 3];
  const pal = [a, b, p2, p3];
  let bits = 0;
  for (let i = 0; i < 16; i++) {
    const r = px[i * 3], g = px[i * 3 + 1], bl = px[i * 3 + 2];
    let best = 0, bestD = Infinity;
    for (let p = 0; p < 4; p++) {
      const dr = r - pal[p][0], dg = g - pal[p][1], db = bl - pal[p][2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) { bestD = d; best = p; }
    }
    bits = (bits | (best << (2 * i))) >>> 0;
  }
  out.writeUInt32LE(bits, at + 4);
}
const BC7_WEIGHTS = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
const BC7_NEAREST = Array.from({ length: 65 }, (_, t) =>
  BC7_WEIGHTS.reduce((best, w, i) => (Math.abs(w - t) < Math.abs(BC7_WEIGHTS[best] - t) ? i : best), 0)
);
function putBits(out, at, bit, value, count) {
  for (let i = 0; i < count; i++) {
    if ((value >> i) & 1) out[at + ((bit + i) >> 3)] |= 1 << ((bit + i) & 7);
  }
  return bit + count;
}
function bc7Block(px, out, at) {
  let sum = 0;
  for (let i = 0; i < 48; i++) sum += px[i];
  out[at] = 0x40;
  if (sum === 0) { putBits(out, at, putBits(out, at, 7 + 42, 127, 7), 127, 7); return; }
  const { m0, m1, m2, a0, a1, a2, low, high } = colourLine(px);
  const m = [m0, m1, m2], a = [a0, a1, a2];
  const seven = v => (v < 0 ? 0 : v > 127 ? 127 : v);
  const e0 = [0, 0, 0], e1 = [0, 0, 0], index = new Uint8Array(16);
  for (let k = 0; k < 3; k++) {
    const from = (m[k] + a[k] * low - 1) / 2;
    const to = (m[k] + a[k] * high - 1) / 2;
    e0[k] = seven(from < to ? Math.floor(from) : Math.ceil(from));
    e1[k] = seven(from < to ? Math.ceil(to) : Math.floor(to));
  }
  const dx = (e1[0] - e0[0]) * 2, dy = (e1[1] - e0[1]) * 2, dz = (e1[2] - e0[2]) * 2;
  const dd = dx * dx + dy * dy + dz * dz;
  for (let i = 0; i < 16; i++) {
    const t = dd ? ((px[i * 3] - e0[0] * 2 - 1) * dx + (px[i * 3 + 1] - e0[1] * 2 - 1) * dy + (px[i * 3 + 2] - e0[2] * 2 - 1) * dz) * 64 / dd : 0;
    index[i] = BC7_NEAREST[Math.max(0, Math.min(64, Math.round(t)))];
  }
  const swap = index[0] >= 8;
  let bit = 7;
  for (let k = 0; k < 3; k++) {
    bit = putBits(out, at, bit, swap ? e1[k] : e0[k], 7);
    bit = putBits(out, at, bit, swap ? e0[k] : e1[k], 7);
  }
  bit = putBits(out, at, putBits(out, at, bit, 127, 7), 127, 7);
  bit = putBits(out, at, bit, 3, 2);
  for (let i = 0; i < 16; i++) bit = putBits(out, at, bit, swap ? 15 - index[i] : index[i], i ? 4 : 3);
}
function bc4UnsignedBlock(values, out, at) {
  let mx = -Infinity, mn = Infinity;
  for (let i = 0; i < 16; i++) { if (values[i] > mx) mx = values[i]; if (values[i] < mn) mn = values[i]; }
  const a0 = Math.max(0, Math.min(255, Math.round(mx)));
  const a1 = Math.max(0, Math.min(255, Math.round(mn)));
  out[at] = a0; out[at + 1] = a1;
  let low = 0, high = 0;
  if (a0 !== a1) {
    const pal = [a0, a1, (6 * a0 + a1) / 7, (5 * a0 + 2 * a1) / 7, (4 * a0 + 3 * a1) / 7, (3 * a0 + 4 * a1) / 7, (2 * a0 + 5 * a1) / 7, (a0 + 6 * a1) / 7];
    for (let i = 0; i < 16; i++) {
      const v = values[i];
      let best = 0, bestD = Infinity;
      for (let n = 0; n < 8; n++) { const d = Math.abs(v - pal[n]); if (d < bestD) { bestD = d; best = n; } }
      if (i < 8) low += best * (1 << (3 * i));
      else high += best * (1 << (3 * (i - 8)));
    }
  }
  out.writeUIntLE(low, at + 2, 3);
  out.writeUIntLE(high, at + 5, 3);
}
function bc4SignedBlock(values, out, at) {
  let mx = -Infinity, mn = Infinity;
  for (let i = 0; i < 16; i++) { if (values[i] > mx) mx = values[i]; if (values[i] < mn) mn = values[i]; }
  const r0 = Math.max(-127, Math.min(127, Math.round(mx)));
  const r1 = Math.max(-127, Math.min(127, Math.round(mn)));
  out.writeInt8(r0, at);
  out.writeInt8(r1, at + 1);
  let low = 0, high = 0;
  if (r0 !== r1) {
    const pal = [r0, r1, (6 * r0 + r1) / 7, (5 * r0 + 2 * r1) / 7, (4 * r0 + 3 * r1) / 7, (3 * r0 + 4 * r1) / 7, (2 * r0 + 5 * r1) / 7, (r0 + 6 * r1) / 7];
    for (let i = 0; i < 16; i++) {
      const v = values[i];
      let best = 0, bestD = Infinity;
      for (let n = 0; n < 8; n++) { const d = Math.abs(v - pal[n]); if (d < bestD) { bestD = d; best = n; } }
      if (i < 8) low += best * (1 << (3 * i));
      else high += best * (1 << (3 * (i - 8)));
    }
  }
  out.writeUIntLE(low, at + 2, 3);
  out.writeUIntLE(high, at + 5, 3);
}
function compress(level, vk) {
  const bw = Math.max(1, Math.ceil(level.w / 4));
  const bh = Math.max(1, Math.ceil(level.h / 4));
  const out = Buffer.alloc(bw * bh * BYTES_PER_BLOCK[vk]);
  const c = level.channels;
  const w = level.w, h = level.h, d = level.data;
  const px = new Float32Array(48);
  const ch0 = new Float32Array(16), ch1 = new Float32Array(16);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const at = (by * bw + bx) * BYTES_PER_BLOCK[vk];
      if (vk === BC3) {
        let sumR = 0, sumG = 0, sumB = 0, sumA = 0, hasZero = false;
        for (let j = 0; j < 4; j++) {
          const yy = Math.min(by * 4 + j, h - 1);
          for (let i = 0; i < 4; i++) {
            const xx = Math.min(bx * 4 + i, w - 1);
            const idx = (yy * w + xx) * c;
            const p = j * 4 + i;
            const r = d[idx], g = d[idx + 1], b = d[idx + 2];
            const a = c > 3 ? d[idx + 3] : 255;
            px[p * 3] = r; px[p * 3 + 1] = g; px[p * 3 + 2] = b;
            ch0[p] = a;
            if (a > 0) { sumR += r * a; sumG += g * a; sumB += b * a; sumA += a; }
            else hasZero = true;
          }
        }
        if (hasZero && sumA > 0) {
          const mr = sumR / sumA, mg = sumG / sumA, mb = sumB / sumA;
          for (let p = 0; p < 16; p++) {
            if (ch0[p] <= 0) { px[p * 3] = mr; px[p * 3 + 1] = mg; px[p * 3 + 2] = mb; }
          }
        }
        bc4UnsignedBlock(ch0, out, at);
        bc1Block(px, out, at + 8);
      } else if (vk !== BC5) {
        for (let j = 0; j < 4; j++) {
          const yy = Math.min(by * 4 + j, h - 1);
          for (let i = 0; i < 4; i++) {
            const xx = Math.min(bx * 4 + i, w - 1);
            const idx = (yy * w + xx) * c;
            const p = (j * 4 + i) * 3;
            px[p] = d[idx]; px[p + 1] = d[idx + 1]; px[p + 2] = d[idx + 2];
          }
        }
        if (vk === BC1) bc1Block(px, out, at);
        else bc7Block(px, out, at);
      } else {
        for (let j = 0; j < 4; j++) {
          const yy = Math.min(by * 4 + j, h - 1);
          for (let i = 0; i < 4; i++) {
            const xx = Math.min(bx * 4 + i, w - 1);
            const idx = (yy * w + xx) * c;
            const p = j * 4 + i;
            ch0[p] = d[idx]; ch1[p] = d[idx + 1];
          }
        }
        bc4SignedBlock(ch0, out, at);
        bc4SignedBlock(ch1, out, at + 8);
      }
    }
  }
  return out;
}
function keepUnit(levels) {
  for (const level of levels) {
    for (let i = 0; i < level.data.length; i += 2) {
      const x = level.data[i], y = level.data[i + 1];
      const z = Math.sqrt(Math.max(0, 127 * 127 - x * x - y * y));
      const len = Math.hypot(x, y, z) || 1;
      level.data[i] = x * 127 / len;
      level.data[i + 1] = y * 127 / len;
    }
  }
  return levels;
}
function keyValues(flags, transp = false) {
  const entries = [
    ["ASOBO_flags", Buffer.from(flags.map(f => `${f}\0`).join(""), "latin1")],
    ["ASOBO_opacities", Buffer.alloc(0)],
    ["ASOBO_transp", Buffer.from([transp ? 1 : 0])],
    ["ASOBOtexversion", Buffer.from([1, 0, 0, 0])],
    ["KTXwriter", Buffer.from("ASOBO_FlightSim\0", "latin1")],
  ];
  return Buffer.concat(entries.map(([key, value]) => {
    const body = Buffer.concat([Buffer.from(`${key}\0`, "latin1"), value]);
    const head = Buffer.alloc(4);
    head.writeUInt32LE(body.length);
    return Buffer.concat([head, body, Buffer.alloc((4 - body.length % 4) % 4)]);
  }));
}
function ktx2(image, kind) {
  const spec = KINDS[kind];
  if (!spec) throw new Error(`Unknown KTX2 kind: ${kind}`);
  const { vk, flags, transp } = spec;
  const chain = mipChain(image);
  const levels = (vk === BC5 ? keepUnit(chain) : chain).map(level => compress(level, vk));
  const dfd = Buffer.from(DFD[vk], "hex");
  const kvd = keyValues(flags, transp);
  const headerSize = 80 + levels.length * 24;
  const dfdAt = headerSize;
  const kvdAt = dfdAt + dfd.length;
  const block = BYTES_PER_BLOCK[vk];
  const align = n => Math.ceil(n / block) * block;
  const head = Buffer.alloc(headerSize);
  Buffer.from(IDENTIFIER, "hex").copy(head, 0);
  [vk, 1, image.w, image.h, 0, 0, 1, levels.length, 0, dfdAt, dfd.length, kvdAt, kvd.length]
    .forEach((v, i) => head.writeUInt32LE(v, 12 + i * 4));
  const parts = [head, dfd, kvd];
  let off = kvdAt + kvd.length;
  for (let i = levels.length - 1; i >= 0; i--) {
    const at = align(off);
    if (at > off) parts.push(Buffer.alloc(at - off));
    head.writeBigUInt64LE(BigInt(at), 80 + i * 24);
    head.writeBigUInt64LE(BigInt(levels[i].length), 88 + i * 24);
    head.writeBigUInt64LE(BigInt(levels[i].length), 96 + i * 24);
    parts.push(levels[i]);
    off = at + levels[i].length;
  }
  return Buffer.concat(parts);
}
const sidecar = kind => JSON.stringify(Object.assign(
  { Version: 2, SourceFileDate: 134178358158127282, Flags: KINDS[kind].sidecar },
  KINDS[kind].transp ? { HasTransp: true } : {}
));
module.exports = { ktx2, sidecar, mipChain, KINDS, BC1, BC3, BC5, BC7, BYTES_PER_BLOCK };
