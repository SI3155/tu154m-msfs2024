// Tu-154M custom VFX generator: upper-wing volumetric condensation and compressor-surge tailpipe flame (GPL-3).
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const HERE = __dirname;
const SRC = path.join(HERE, "src");
const VFX_DIR = path.join(SRC, "PackageSources", "VisualEffectLibs", "tu154m-port", "wingvapour");
const MAT_DIR = path.join(SRC, "PackageSources", "MaterialLibs", "tu154m-port-vfx-materiallib");
// Stable GUIDs from names (preserve public effect/material variant nibble; use '9' for internal wire IDs).
const KEEP_A = new Set(["effect", "material", "surge_effect", "surge_flame_mat", "surge_smoke_mat"]);
const guid = (name) => {
  const h = crypto.createHash("sha1").update("tu154m-port-vfx/" + name).digest("hex").toUpperCase();
  const v = KEEP_A.has(name) ? "A" : "9";
  return `{${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${v}${h.slice(17, 20)}-${h.slice(20, 32)}}`;
};
const ZERO = "{00000000-0000-0000-0000-000000000000}";
const f = (v) => Number(v).toFixed(6);
const inp = (ref, v = 0) => `${ref ? guid(ref) : ZERO}, ${f(v)}`;
const EFFECT_GUID = guid("effect");
// Built-in MSFS 2024 VFX material library GUIDs (fs24-asobo-vfx-material-lib)
const ASOBO_MAT_WINGVAPOUR = "{8EFABDA8-B4BB-4F06-B619-B36CCF4BC671}";
const ASOBO_MAT_WATERMIST = "{ABF127FE-7F13-45AF-A31B-9A6FFD02C00F}";
const MATERIAL_GUID = ASOBO_MAT_WINGVAPOUR;
const SURGE_EFFECT_GUID = guid("surge_effect");
const SURGE_FLAME_MAT_GUID = guid("surge_flame_mat");
const SURGE_SMOKE_MAT_GUID = guid("surge_smoke_mat");
const nodes = [];
const node = (tag, id, body) =>
  nodes.push(`        <VisualEffect.${tag} InstanceId="${guid(id)}">\n${body.map((l) => "            " + l).join("\n")}\n        </VisualEffect.${tag}>`);
const out = (id) => `<OutputValue>${guid(id + ".out")}</OutputValue>`;
const ref = (id) => id + ".out";
const add = (id, a, b) => node("AddOperation", id, [out(id), `<xVariant>${a}</xVariant>`, `<yVariant>${b}</yVariant>`]);
const sub = (id, a, b) => node("SubtractOperation", id, [out(id), `<xVariant>${a}</xVariant>`, `<yVariant>${b}</yVariant>`]);
const mul = (id, a, b) => node("MultiplyOperation", id, [out(id), `<xVariant>${a}</xVariant>`, `<yVariant>${b}</yVariant>`]);
const lerp = (id, a, b, t) => node("Lerp", id, [out(id), `<xVariant>${a}</xVariant>`, `<yVariant>${b}</yVariant>`, `<FXTime>${t}</FXTime>`]);
const curve = (id, t, pts, loop = false) =>
  node(
    "GetBezierCurve",
    id,
    loop ? [out(id), `<FXTime>${t}</FXTime>`, `<Curve>${pts}</Curve>`, "<CurveLoop>True</CurveLoop>"] : [out(id), `<FXTime>${t}</FXTime>`, `<Curve>${pts}</Curve>`]
  );
const rndFor = (pidRef) => (id, lo, hi, seed) =>
  node("RandomValue", id, [
    out(id),
    `<MinRandValue>${inp(null, lo)}</MinRandValue>`,
    `<MaxRandValue>${inp(null, hi)}</MaxRandValue>`,
    `<RandSeed>${inp(null, seed)}</RandSeed>`,
    `<RandIndex>${inp(pidRef)}</RandIndex>`,
  ]);
node("VisualEffect", "effect", [
  "<Name>TU154_WingVapour</Name>",
  "<EmitterList>",
  `    <ObjectReference InstanceId="${guid("emitter")}" id="Emitter"/>`,
  `    <ObjectReference InstanceId="${guid("wv2_emit")}" id="Emitter"/>`,
  "</EmitterList>",
]);
// Shared graph parameters from TU154.xml ASOBO_GT_FX
node("GraphParameter", "side", [out("side"), "<GraphParamName>Side</GraphParamName>", `<GraphParamDefaultValue>${inp(null, 1)}</GraphParamDefaultValue>`]);
node("GraphParameter", "dens", [out("dens"), "<GraphParamName>Dens</GraphParamName>", `<GraphParamDefaultValue>${inp(null, 1)}</GraphParamDefaultValue>`]);
node("GraphParameter", "flow", [out("flow"), "<GraphParamName>Flow</GraphParamName>", `<GraphParamDefaultValue>${inp(null, 58)}</GraphParamDefaultValue>`]);
node("GraphParameter", "flex", [out("flex"), "<GraphParamName>Flex</GraphParamName>", `<GraphParamDefaultValue>${inp(null, 0)}</GraphParamDefaultValue>`]);
// Shared temporal wave breathing via emitter Age + dual incommensurate looping Bezier curves (3.7 s and 1.7 s)
node("GetInstanceAttribute", "instAge", [out("instAge"), "<InstanceAttributeType>Age</InstanceAttributeType>"]);
mul("tWave1", inp(ref("instAge")), inp(null, 0.270270));
mul("tWave2", inp(ref("instAge")), inp(null, 0.588235));
curve("wave1", inp(ref("tWave1")), "0.000,0.850,NAN,NAN,0.280,1.050,NAN,NAN,0.620,0.740,NAN,NAN,1.000,0.850,NAN,NAN", true);
curve("wave2", inp(ref("tWave2")), "0.000,0.920,NAN,NAN,0.350,0.780,NAN,NAN,0.720,1.050,NAN,NAN,1.000,0.920,NAN,NAN", true);
mul("wavePulse", inp(ref("wave1")), inp(ref("wave2")));
// Emitter 1: 16-frame animated volumetric vapour cloud veil across swept wing
node("Emitter", "emitter", [
  "<Capacity>460.000</Capacity>",
  "<MaxDistanceEmission>2500.000</MaxDistanceEmission>",
  `<ParticleRate>${inp(null, 700)}</ParticleRate>`,
  "<ParticleRateType>Time</ParticleRateType>",
  "<EmitInLocalSpace>True</EmitInLocalSpace>",
  "<ParticleInit>",
  `    <ObjectReference InstanceId="${guid("init")}" id="BlockParticleInit"/>`,
  "</ParticleInit>",
]);
node("BlockParticleInit", "init", [
  "<ParticleUpdate>",
  `    <ObjectReference InstanceId="${guid("update")}" id="BlockParticleUpdate"/>`,
  "</ParticleUpdate>",
  `<ParticleLifetime><FloatIn>${inp(ref("life1"))}</FloatIn></ParticleLifetime>`,
  `<ParticleSize><FloatIn>${inp(ref("initSize1"))}</FloatIn></ParticleSize>`,
  `<ParticlePosition><Float3In>${inp(ref("pos"))}, 0.000000, 0.000000</Float3In></ParticlePosition>`,
  `<ParticleRotation><Float3In>${inp(ref("rotInit1"))}, 0.000000, 0.000000</Float3In></ParticleRotation>`,
  `<ParticleVelocity><Float3In>${inp(ref("vel1"))}, 0.000000, 0.000000</Float3In></ParticleVelocity>`,
]);
node("BlockParticleUpdate", "update", [
  "<ParticleOutput>",
  `    <ObjectReference InstanceId="${guid("output")}" id="Output"/>`,
  "</ParticleOutput>",
  `<ParticleSize><FloatIn>${inp(ref("uSize1"))}</FloatIn></ParticleSize>`,
  `<ParticleRotation><Float3In>${inp(ref("rotUpd1"))}, 0.000000, 0.000000</Float3In></ParticleRotation>`,
  `<ParticleTextureIndex><FloatIn>${inp(ref("atlas1"))}</FloatIn></ParticleTextureIndex>`,
]);
node("Output", "output", [
  "<PrimitiveType>Quad</PrimitiveType>",
  "<QuadBillboardType>Spherical</QuadBillboardType>",
  "<UVMode>Atlas</UVMode>",
  `<AtlasSize>${ZERO}, 4.000000, 4.000000</AtlasSize>`,
  `<Material>${ASOBO_MAT_WINGVAPOUR}</Material>`,
  "<ParticleColor>",
  `    <ColorIn>${guid(ref("color"))}, 0, 0, 0, 0</ColorIn>`,
  "</ParticleColor>",
]);
node("GetParticleAttribute", "pid", [out("pid"), "<ParticleLocationType>Source</ParticleLocationType>", "<ParticleAttributeType>id</ParticleAttributeType>"]);
const rnd1 = rndFor(ref("pid"));
rnd1("u1", 0.0, 1.0, 101);
rnd1("v1", 0.0, 1.0, 107);
rnd1("jY1", -0.020, 0.035, 113);
// Continuous 3D Tu-154M upper-wing surface coordinates (x = 4.8..14.3 m bounded by outer wing fence, 37 deg sweep)
lerp("xSpan1", inp(null, 4.80), inp(null, 14.30), inp(ref("u1")));
mul("x1", inp(ref("xSpan1")), inp(ref("side")));
curve("baseY1", inp(ref("u1")), "0.000,-2.380,NAN,NAN,0.240,-2.630,NAN,NAN,0.520,-2.760,NAN,NAN,0.800,-2.830,NAN,NAN,1.000,-2.900,NAN,NAN");
curve("flexW1", inp(ref("u1")), "0.000,0.000,NAN,NAN,0.250,0.000,NAN,NAN,1.000,0.920,NAN,NAN");
mul("flexY1", inp(ref("flexW1")), inp(ref("flex")));
add("ySurf1", inp(ref("baseY1")), inp(ref("flexY1")));
add("y1", inp(ref("ySurf1")), inp(ref("jY1")));
lerp("zFront1", inp(null, 3.05), inp(null, -4.74), inp(ref("u1")));
lerp("cBand1", inp(null, 1.10), inp(null, 0.36), inp(ref("u1")));
mul("dz1", inp(ref("v1")), inp(ref("cBand1")));
sub("z1", inp(ref("zFront1")), inp(ref("dz1")));
node("Vector3", "pos", [out("pos"), `<x>${inp(ref("x1"))}</x>`, `<y>${inp(ref("y1"))}</y>`, `<z>${inp(ref("z1"))}</z>`]);
// Chord-tapered lifetime (max ~0.21 s so 64 fps AtlasPlayer plays ~13.5 of 16 volumetric frames without wrapping)
rnd1("rLifeBase1", 0.135, 0.195, 131);
lerp("lifeTaper1", inp(null, 1.05), inp(null, 0.52), inp(ref("u1")));
mul("life1", inp(ref("rLifeBase1")), inp(ref("lifeTaper1")));
node("AtlasPlayer", "atlas1", [out("atlas1"), `<FrameRate>${inp(null, 64)}</FrameRate>`]);
// Airspeed-driven streamwise velocity over the low-pressure upper suction dome (evaporates before trailing edge)
rnd1("rVX1", 0.030, 0.085, 139);
mul("vxMag1", inp(ref("rVX1")), inp(ref("flow")));
mul("vx1", inp(ref("vxMag1")), inp(ref("side")));
rnd1("rVY1", -0.003, 0.007, 149);
mul("vy1", inp(ref("rVY1")), inp(ref("flow")));
rnd1("rVZ1", -0.320, -0.215, 157);
mul("vz1", inp(ref("rVZ1")), inp(ref("flow")));
node("Vector3", "vel1", [out("vel1"), `<x>${inp(ref("vx1"))}</x>`, `<y>${inp(ref("vy1"))}</y>`, `<z>${inp(ref("vz1"))}</z>`]);
// 360-deg random initial roll + continuous dynamic spin on billboard screen-roll axis (Vector3.y)
node("GetParticleAttribute", "age", [out("age"), "<ParticleAttributeType>AgeOverLifetime</ParticleAttributeType>"]);
rnd1("rRot0_1", 0.0, 360.0, 163);
rnd1("rSpin1", -155.0, 155.0, 173);
node("Vector3", "rotInit1", [out("rotInit1"), `<x>${inp(null, 0)}</x>`, `<y>${inp(ref("rRot0_1"))}</y>`, `<z>${inp(null, 0)}</z>`]);
mul("spinDelta1", inp(ref("rSpin1")), inp(ref("age")));
add("rotY1", inp(ref("rRot0_1")), inp(ref("spinDelta1")));
node("Vector3", "rotUpd1", [out("rotUpd1"), `<x>${inp(null, 0)}</x>`, `<y>${inp(ref("rotY1"))}</y>`, `<z>${inp(null, 0)}</z>`]);
// Span-tapered expanding soft cloud radius (clears built-in material soft-particle depth fade over upper wing skin)
rnd1("rRad1", 1.24, 1.44, 181);
curve("spanSize1", inp(ref("u1")), "0.000,0.940,NAN,NAN,0.240,1.050,NAN,NAN,0.480,1.100,NAN,NAN,0.780,1.020,NAN,NAN,1.000,0.920,NAN,NAN");
mul("baseRad1", inp(ref("rRad1")), inp(ref("spanSize1")));
mul("initSize1", inp(ref("baseRad1")), inp(null, 1.00));
curve("grow1", inp(ref("age")), "0.000,1.000,NAN,NAN,0.350,1.160,NAN,NAN,1.000,1.340,NAN,NAN");
mul("uSize1", inp(ref("baseRad1")), inp(ref("grow1")));
// Spanwise bell-curve density + age fade + temporal breathing (translucent veil letting wing detail show through)
curve("spanBell1", inp(ref("u1")), "0.000,0.050,NAN,NAN,0.160,0.700,NAN,NAN,0.440,1.000,NAN,NAN,0.700,0.850,NAN,NAN,0.880,0.350,NAN,NAN,1.000,0.040,NAN,NAN");
curve("fade", inp(ref("age")), "0.000,0.000,NAN,NAN,0.150,1.000,NAN,NAN,0.480,0.700,NAN,NAN,0.780,0.230,NAN,NAN,1.000,0.000,NAN,NAN");
mul("aSpan1", inp(ref("fade")), inp(ref("spanBell1")));
mul("aWave1", inp(ref("aSpan1")), inp(ref("wavePulse")));
mul("aDens1", inp(ref("aWave1")), inp(ref("dens")));
mul("alpha", inp(ref("aDens1")), inp(null, 0.220));
node("Vector4", "color", [out("color"), `<x>${inp(null, 0.95)}</x>`, `<y>${inp(null, 0.97)}</y>`, `<z>${inp(null, 1.00)}</z>`, `<w>${inp(ref("alpha"))}</w>`]);
// Emitter 2: High-speed fine water-mist sheet & trailing gust wisps
node("Emitter", "wv2_emit", [
  "<Capacity>360.000</Capacity>",
  "<MaxDistanceEmission>2500.000</MaxDistanceEmission>",
  `<ParticleRate>${inp(null, 520)}</ParticleRate>`,
  "<ParticleRateType>Time</ParticleRateType>",
  "<EmitInLocalSpace>True</EmitInLocalSpace>",
  "<ParticleInit>",
  `    <ObjectReference InstanceId="${guid("wv2_init")}" id="BlockParticleInit"/>`,
  "</ParticleInit>",
]);
node("BlockParticleInit", "wv2_init", [
  "<ParticleUpdate>",
  `    <ObjectReference InstanceId="${guid("wv2_upd")}" id="BlockParticleUpdate"/>`,
  "</ParticleUpdate>",
  `<ParticleLifetime><FloatIn>${inp(ref("life2"))}</FloatIn></ParticleLifetime>`,
  `<ParticleSize><FloatIn>${inp(ref("initSize2"))}</FloatIn></ParticleSize>`,
  `<ParticlePosition><Float3In>${inp(ref("pos2"))}, 0.000000, 0.000000</Float3In></ParticlePosition>`,
  `<ParticleRotation><Float3In>${inp(ref("rotInit2"))}, 0.000000, 0.000000</Float3In></ParticleRotation>`,
  `<ParticleVelocity><Float3In>${inp(ref("vel2"))}, 0.000000, 0.000000</Float3In></ParticleVelocity>`,
]);
node("BlockParticleUpdate", "wv2_upd", [
  "<ParticleOutput>",
  `    <ObjectReference InstanceId="${guid("wv2_out")}" id="Output"/>`,
  "</ParticleOutput>",
  `<ParticleSize><FloatIn>${inp(ref("uSize2"))}</FloatIn></ParticleSize>`,
  `<ParticleRotation><Float3In>${inp(ref("rotUpd2"))}, 0.000000, 0.000000</Float3In></ParticleRotation>`,
]);
node("Output", "wv2_out", [
  "<PrimitiveType>Quad</PrimitiveType>",
  "<QuadBillboardType>Spherical</QuadBillboardType>",
  "<UVMode>Default</UVMode>",
  `<Material>${ASOBO_MAT_WATERMIST}</Material>`,
  "<ParticleColor>",
  `    <ColorIn>${guid(ref("color2"))}, 0, 0, 0, 0</ColorIn>`,
  "</ParticleColor>",
]);
node("GetParticleAttribute", "pid2", [out("pid2"), "<ParticleLocationType>Source</ParticleLocationType>", "<ParticleAttributeType>id</ParticleAttributeType>"]);
const rnd2 = rndFor(ref("pid2"));
rnd2("u2", 0.02, 0.98, 701);
rnd2("v2", 0.0, 1.0, 709);
rnd2("jY2", -0.015, 0.045, 719);
lerp("xSpan2", inp(null, 4.90), inp(null, 14.20), inp(ref("u2")));
mul("x2", inp(ref("xSpan2")), inp(ref("side")));
curve("baseY2", inp(ref("u2")), "0.000,-2.360,NAN,NAN,0.240,-2.610,NAN,NAN,0.520,-2.740,NAN,NAN,0.800,-2.810,NAN,NAN,1.000,-2.880,NAN,NAN");
curve("flexW2", inp(ref("u2")), "0.000,0.000,NAN,NAN,0.250,0.000,NAN,NAN,1.000,0.920,NAN,NAN");
mul("flexY2", inp(ref("flexW2")), inp(ref("flex")));
add("ySurf2", inp(ref("baseY2")), inp(ref("flexY2")));
add("y2", inp(ref("ySurf2")), inp(ref("jY2")));
lerp("zFront2", inp(null, 2.72), inp(null, -4.88), inp(ref("u2")));
lerp("cBand2", inp(null, 1.35), inp(null, 0.45), inp(ref("u2")));
mul("dz2", inp(ref("v2")), inp(ref("cBand2")));
sub("z2", inp(ref("zFront2")), inp(ref("dz2")));
node("Vector3", "pos2", [out("pos2"), `<x>${inp(ref("x2"))}</x>`, `<y>${inp(ref("y2"))}</y>`, `<z>${inp(ref("z2"))}</z>`]);
rnd2("rLifeBase2", 0.110, 0.165, 727);
lerp("lifeTaper2", inp(null, 1.04), inp(null, 0.52), inp(ref("u2")));
mul("life2", inp(ref("rLifeBase2")), inp(ref("lifeTaper2")));
rnd2("rVX2", 0.045, 0.110, 733);
mul("vxMag2", inp(ref("rVX2")), inp(ref("flow")));
mul("vx2", inp(ref("vxMag2")), inp(ref("side")));
rnd2("rVY2", -0.002, 0.008, 739);
mul("vy2", inp(ref("rVY2")), inp(ref("flow")));
rnd2("rVZ2", -0.420, -0.280, 743);
mul("vz2", inp(ref("rVZ2")), inp(ref("flow")));
node("Vector3", "vel2", [out("vel2"), `<x>${inp(ref("vx2"))}</x>`, `<y>${inp(ref("vy2"))}</y>`, `<z>${inp(ref("vz2"))}</z>`]);
node("GetParticleAttribute", "age2", [out("age2"), "<ParticleAttributeType>AgeOverLifetime</ParticleAttributeType>"]);
rnd2("rRot0_2", 0.0, 360.0, 751);
rnd2("rSpin2", -210.0, 210.0, 757);
node("Vector3", "rotInit2", [out("rotInit2"), `<x>${inp(null, 0)}</x>`, `<y>${inp(ref("rRot0_2"))}</y>`, `<z>${inp(null, 0)}</z>`]);
mul("spinDelta2", inp(ref("rSpin2")), inp(ref("age2")));
add("rotY2", inp(ref("rRot0_2")), inp(ref("spinDelta2")));
node("Vector3", "rotUpd2", [out("rotUpd2"), `<x>${inp(null, 0)}</x>`, `<y>${inp(ref("rotY2"))}</y>`, `<z>${inp(null, 0)}</z>`]);
rnd2("rRad2", 1.24, 1.46, 761);
curve("spanSize2", inp(ref("u2")), "0.000,0.940,NAN,NAN,0.240,1.050,NAN,NAN,0.500,1.100,NAN,NAN,0.780,1.000,NAN,NAN,1.000,0.920,NAN,NAN");
mul("baseRad2", inp(ref("rRad2")), inp(ref("spanSize2")));
mul("initSize2", inp(ref("baseRad2")), inp(null, 1.00));
curve("grow2", inp(ref("age2")), "0.000,1.000,NAN,NAN,0.380,1.180,NAN,NAN,1.000,1.380,NAN,NAN");
mul("uSize2", inp(ref("baseRad2")), inp(ref("grow2")));
curve("spanBell2", inp(ref("u2")), "0.000,0.040,NAN,NAN,0.180,0.660,NAN,NAN,0.440,1.000,NAN,NAN,0.700,0.850,NAN,NAN,0.880,0.340,NAN,NAN,1.000,0.030,NAN,NAN");
curve("fade2", inp(ref("age2")), "0.000,0.000,NAN,NAN,0.150,1.000,NAN,NAN,0.460,0.620,NAN,NAN,0.780,0.200,NAN,NAN,1.000,0.000,NAN,NAN");
mul("aSpan2", inp(ref("fade2")), inp(ref("spanBell2")));
mul("aWave2", inp(ref("aSpan2")), inp(ref("wave2")));
mul("aDens2", inp(ref("aWave2")), inp(ref("dens")));
mul("alpha2", inp(ref("aDens2")), inp(null, 0.145));
node("Vector4", "color2", [out("color2"), `<x>${inp(null, 0.95)}</x>`, `<y>${inp(null, 0.97)}</y>`, `<z>${inp(null, 1.00)}</z>`, `<w>${inp(ref("alpha2"))}</w>`]);
const effectXml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  "",
  '<SimBase.Document Type="AceXML" version="1,0">',
  "    <Descr>AceXML Document</Descr>",
  "    <WorldBase.Flight>",
  ...nodes,
  "    </WorldBase.Flight>",
  "</SimBase.Document>",
  "",
].join("\n");
function makePng(N, pixelFn) {
  let s = 12345;
  const rand = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const G = 9, grid = Array.from({ length: G * G }, rand);
  const vn = (u, v, sc) => {
    const x = u * sc, y = v * sc, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const g = (a, b) => grid[((a % G) + G) % G + (((b % G) + G) % G) * G];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (g(i, j) * (1 - sx) + g(i + 1, j) * sx) * (1 - sy) + (g(i, j + 1) * (1 - sx) + g(i + 1, j + 1) * sx) * sy;
  };
  const raw = Buffer.alloc((N * 4 + 1) * N);
  for (let y = 0; y < N; y++) {
    raw[y * (N * 4 + 1)] = 0;
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N, v = (y + 0.5) / N, r = Math.hypot(u - 0.5, v - 0.5) * 2;
      const n = 0.5 * vn(u, v, 4) + 0.3 * vn(u, v, 8) + 0.2 * vn(u, v, 16);
      const [R, Gb, B, A] = pixelFn(r, n);
      const o = y * (N * 4 + 1) + 1 + x * 4;
      raw[o] = Math.max(0, Math.min(255, Math.round(R)));
      raw[o + 1] = Math.max(0, Math.min(255, Math.round(Gb)));
      raw[o + 2] = Math.max(0, Math.min(255, Math.round(B)));
      raw[o + 3] = Math.max(0, Math.min(255, Math.round(A)));
    }
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(N, 0); ih.writeUInt32BE(N, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
// Fiery tailpipe flame puff: white-yellow incandescent core -> vivid orange -> crimson edge.
const surgeFlamePng = (N = 128) => makePng(N, (r, n) => {
  const rn = Math.min(1, Math.max(0, r * (0.85 + 0.30 * n)));
  if (rn >= 1) return [255, 80, 10, 0];
  const core = Math.pow(1 - rn, 1.8);
  const R = 255;
  const Gb = Math.min(255, 45 + 210 * Math.pow(1 - rn, 1.15));
  const B = Math.min(255, 10 + 195 * Math.pow(Math.max(0, 1 - rn * 1.45), 2.0));
  const A = Math.pow(1 - rn * rn, 2.1) * (0.82 + 0.25 * n);
  return [R, Gb, B, Math.min(1, A) * 255];
});
// Unburned-fuel dark soot puff for compressor surge exhaust plume.
const surgeSmokePng = (N = 128) => makePng(N, (r, n) => {
  const fall = r >= 1 ? 0 : Math.pow(1 - r * r, 2.2);
  const lum = 34 + 26 * n;
  return [lum + 4, lum + 2, lum, Math.min(1, fall * (0.70 + 0.42 * n)) * 255];
});
// Build TU154_SurgeFlame.xml: dual-emitter tailpipe backfire (incandescent orange flame tongue + dark soot billow)
const sNodes = [];
const sNode = (tag, id, body) => sNodes.push(`        <VisualEffect.${tag} InstanceId="${guid(id)}">\n${body.map((l) => "            " + l).join("\n")}\n        </VisualEffect.${tag}>`);
const sRnd = (id, pidId, lo, hi, seed) => sNode("RandomValue", id, [out(id), `<MinRandValue>${inp(null, lo)}</MinRandValue>`, `<MaxRandValue>${inp(null, hi)}</MaxRandValue>`, `<RandSeed>${inp(null, seed)}</RandSeed>`, `<RandIndex>${inp(ref(pidId))}</RandIndex>`]);
sNode("VisualEffect", "surge_effect", [
  "<Name>TU154_SurgeFlame</Name>",
  "<EmitterList>",
  `    <ObjectReference InstanceId="${guid("sf_emit")}" id="Emitter"/>`,
  `    <ObjectReference InstanceId="${guid("ss_emit")}" id="Emitter"/>`,
  "</EmitterList>",
]);
// Emitter 1: High-velocity fiery orange-yellow flame tongue
sNode("Emitter", "sf_emit", [
  "<Capacity>90.000</Capacity>",
  "<MaxDistanceEmission>2500.000</MaxDistanceEmission>",
  `<ParticleRate>${inp(null, 180)}</ParticleRate>`,
  "<ParticleRateType>Time</ParticleRateType>",
  "<EmitInLocalSpace>True</EmitInLocalSpace>",
  "<ParticleInit>",
  `    <ObjectReference InstanceId="${guid("sf_init")}" id="BlockParticleInit"/>`,
  "</ParticleInit>",
]);
sNode("BlockParticleInit", "sf_init", [
  "<ParticleUpdate>",
  `    <ObjectReference InstanceId="${guid("sf_upd")}" id="BlockParticleUpdate"/>`,
  "</ParticleUpdate>",
  `<ParticleLifetime><FloatIn>${inp(ref("sf_life"))}</FloatIn></ParticleLifetime>`,
  `<ParticleSize><FloatIn>${inp(ref("sf_size"))}</FloatIn></ParticleSize>`,
  `<ParticlePosition><Float3In>${inp(ref("sf_pos"))}, 0.000000, 0.000000</Float3In></ParticlePosition>`,
  `<ParticleVelocity><Float3In>${inp(ref("sf_vel"))}, 0.000000, 0.000000</Float3In></ParticleVelocity>`,
]);
sNode("BlockParticleUpdate", "sf_upd", ["<ParticleOutput>", `    <ObjectReference InstanceId="${guid("sf_out")}" id="Output"/>`, "</ParticleOutput>"]);
sNode("Output", "sf_out", [
  "<PrimitiveType>Quad</PrimitiveType>",
  "<QuadBillboardType>Spherical</QuadBillboardType>",
  "<UVMode>Default</UVMode>",
  `<Material>${SURGE_FLAME_MAT_GUID}</Material>`,
  "<ParticleColor>",
  `    <ColorIn>${guid(ref("sf_col"))}, 0, 0, 0, 0</ColorIn>`,
  "</ParticleColor>",
]);
sNode("GetParticleAttribute", "sf_pid", [out("sf_pid"), "<ParticleAttributeType>id</ParticleAttributeType>"]);
sRnd("sf_life", "sf_pid", 0.13, 0.25, 1103);
sRnd("sf_size", "sf_pid", 0.50, 0.95, 1201);
sRnd("sf_px", "sf_pid", -0.36, 0.36, 1301);
sRnd("sf_py", "sf_pid", -0.36, 0.36, 1409);
sRnd("sf_pz", "sf_pid", -0.22, 0.05, 1511);
sNode("Vector3", "sf_pos", [out("sf_pos"), `<x>${inp(ref("sf_px"))}</x>`, `<y>${inp(ref("sf_py"))}</y>`, `<z>${inp(ref("sf_pz"))}</z>`]);
sRnd("sf_vx", "sf_pid", -1.60, 1.60, 1601);
sRnd("sf_vy", "sf_pid", -1.40, 1.40, 1709);
sRnd("sf_vz", "sf_pid", -34.0, -20.0, 1801);
sNode("Vector3", "sf_vel", [out("sf_vel"), `<x>${inp(ref("sf_vx"))}</x>`, `<y>${inp(ref("sf_vy"))}</y>`, `<z>${inp(ref("sf_vz"))}</z>`]);
sNode("GetParticleAttribute", "sf_age", [out("sf_age"), "<ParticleAttributeType>AgeOverLifetime</ParticleAttributeType>"]);
sNode("GetBezierCurve", "sf_cr", [out("sf_cr"), `<FXTime>${inp(ref("sf_age"))}</FXTime>`, "<Curve>0.000,1.000,NAN,NAN,0.550,1.000,NAN,NAN,1.000,0.750,NAN,NAN</Curve>"]);
sNode("GetBezierCurve", "sf_cg", [out("sf_cg"), `<FXTime>${inp(ref("sf_age"))}</FXTime>`, "<Curve>0.000,0.950,NAN,NAN,0.450,0.450,NAN,NAN,1.000,0.120,NAN,NAN</Curve>"]);
sNode("GetBezierCurve", "sf_cb", [out("sf_cb"), `<FXTime>${inp(ref("sf_age"))}</FXTime>`, "<Curve>0.000,0.650,NAN,NAN,0.350,0.100,NAN,NAN,1.000,0.020,NAN,NAN</Curve>"]);
sNode("GetBezierCurve", "sf_ca", [out("sf_ca"), `<FXTime>${inp(ref("sf_age"))}</FXTime>`, "<Curve>0.000,0.000,NAN,NAN,0.120,0.920,NAN,NAN,0.650,0.550,NAN,NAN,1.000,0.000,NAN,NAN</Curve>"]);
sNode("Vector4", "sf_col", [out("sf_col"), `<x>${inp(ref("sf_cr"))}</x>`, `<y>${inp(ref("sf_cg"))}</y>`, `<z>${inp(ref("sf_cb"))}</z>`, `<w>${inp(ref("sf_ca"))}</w>`]);
// Emitter 2: Lingering dark charcoal unburned-fuel exhaust puff
sNode("Emitter", "ss_emit", [
  "<Capacity>80.000</Capacity>",
  "<MaxDistanceEmission>2500.000</MaxDistanceEmission>",
  `<ParticleRate>${inp(null, 95)}</ParticleRate>`,
  "<ParticleRateType>Time</ParticleRateType>",
  "<EmitInLocalSpace>True</EmitInLocalSpace>",
  "<ParticleInit>",
  `    <ObjectReference InstanceId="${guid("ss_init")}" id="BlockParticleInit"/>`,
  "</ParticleInit>",
]);
sNode("BlockParticleInit", "ss_init", [
  "<ParticleUpdate>",
  `    <ObjectReference InstanceId="${guid("ss_upd")}" id="BlockParticleUpdate"/>`,
  "</ParticleUpdate>",
  `<ParticleLifetime><FloatIn>${inp(ref("ss_life"))}</FloatIn></ParticleLifetime>`,
  `<ParticleSize><FloatIn>${inp(ref("ss_size"))}</FloatIn></ParticleSize>`,
  `<ParticlePosition><Float3In>${inp(ref("ss_pos"))}, 0.000000, 0.000000</Float3In></ParticlePosition>`,
  `<ParticleVelocity><Float3In>${inp(ref("ss_vel"))}, 0.000000, 0.000000</Float3In></ParticleVelocity>`,
]);
sNode("BlockParticleUpdate", "ss_upd", ["<ParticleOutput>", `    <ObjectReference InstanceId="${guid("ss_out")}" id="Output"/>`, "</ParticleOutput>"]);
sNode("Output", "ss_out", [
  "<PrimitiveType>Quad</PrimitiveType>",
  "<QuadBillboardType>Spherical</QuadBillboardType>",
  "<UVMode>Default</UVMode>",
  `<Material>${SURGE_SMOKE_MAT_GUID}</Material>`,
  "<ParticleColor>",
  `    <ColorIn>${guid(ref("ss_col"))}, 0, 0, 0, 0</ColorIn>`,
  "</ParticleColor>",
]);
sNode("GetParticleAttribute", "ss_pid", [out("ss_pid"), "<ParticleAttributeType>id</ParticleAttributeType>"]);
sRnd("ss_life", "ss_pid", 0.40, 0.75, 2111);
sRnd("ss_size", "ss_pid", 0.85, 1.65, 2203);
sRnd("ss_px", "ss_pid", -0.42, 0.42, 2309);
sRnd("ss_py", "ss_pid", -0.42, 0.42, 2411);
sRnd("ss_pz", "ss_pid", -0.35, 0.00, 2503);
sNode("Vector3", "ss_pos", [out("ss_pos"), `<x>${inp(ref("ss_px"))}</x>`, `<y>${inp(ref("ss_py"))}</y>`, `<z>${inp(ref("ss_pz"))}</z>`]);
sRnd("ss_vx", "ss_pid", -2.40, 2.40, 2609);
sRnd("ss_vy", "ss_pid", -1.60, 2.40, 2707);
sRnd("ss_vz", "ss_pid", -24.0, -14.0, 2801);
sNode("Vector3", "ss_vel", [out("ss_vel"), `<x>${inp(ref("ss_vx"))}</x>`, `<y>${inp(ref("ss_vy"))}</y>`, `<z>${inp(ref("ss_vz"))}</z>`]);
sNode("GetParticleAttribute", "ss_age", [out("ss_age"), "<ParticleAttributeType>AgeOverLifetime</ParticleAttributeType>"]);
sNode("GetBezierCurve", "ss_ca", [out("ss_ca"), `<FXTime>${inp(ref("ss_age"))}</FXTime>`, "<Curve>0.000,0.000,NAN,NAN,0.180,0.720,NAN,NAN,1.000,0.000,NAN,NAN</Curve>"]);
sNode("Vector4", "ss_col", [out("ss_col"), `<x>${inp(null, 0.28)}</x>`, `<y>${inp(null, 0.26)}</y>`, `<z>${inp(null, 0.25)}</z>`, `<w>${inp(ref("ss_ca"))}</w>`]);
const surgeEffectXml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  "",
  '<SimBase.Document Type="AceXML" version="1,0">',
  "    <Descr>AceXML Document</Descr>",
  "    <WorldBase.Flight>",
  ...sNodes,
  "    </WorldBase.Flight>",
  "</SimBase.Document>",
  "",
].join("\n");
const makeMatXml = (name, matGuid, texName, emR, emG, emB) => [
  `<Material Version="1.4.0" Name="${name}" Guid="${matGuid}" SurfaceType="UNDEFINED" Type="CODE_DIFFUSE" Metal="0.000000" Rough="0.000000" Opacity="1.000000" BlendMode="Transparent">`,
  "\t<TagList/>",
  "\t<FlagList/>",
  "\t<TextureList>",
  `\t\t<Texture FileName="Textures\\${texName}" Binding="MTL_BITMAP_DECAL0"/>`,
  "\t</TextureList>",
  "\t<Attributes>",
  '\t\t<Diffuse Red="1.000000" Green="1.000000" Blue="1.000000"/>',
  `\t\t<Emissive Red="${f(emR)}" Green="${f(emG)}" Blue="${f(emB)}"/>`,
  '\t\t<UVOffset U="0.000000" V="0.000000"/>',
  '\t\t<UVScale U="1.000000" V="1.000000"/>',
  "\t\t<UVRotate>0.000000</UVRotate>",
  "\t\t<ExtraParameters>",
  '\t\t\t<Parameter X="0.020000" Y="0.600000" Z="0.000000" W="1.000000"/>',
  '\t\t\t<Parameter X="0.000000" Y="0.000000" Z="0.000000" W="0.000000"/>',
  '\t\t\t<Parameter X="0.000000" Y="0.000000" Z="0.000000" W="0.000000"/>',
  "\t\t</ExtraParameters>",
  "\t</Attributes>",
  "</Material>",
  "",
].join("\n");
const project = `<?xml version="1.0" encoding="utf-8"?>
<Project Version="2" Name="TU154_VFX" FolderName="Packages" MetadataFolderName="PackagesMetadata">
	<OutputDirectory>.</OutputDirectory>
	<TemporaryOutputDirectory>_PackageInt</TemporaryOutputDirectory>
	<Packages>
		<Package>PackageDefinitions\\tu154m-port-vfx.xml</Package>
	</Packages>
</Project>
`;
const pkgDef = `<?xml version="1.0" encoding="utf-8"?>
<AssetPackage Version="0.1.0">
	<ItemSettings>
		<ContentType>MISC</ContentType>
		<Title>tu154m-port-vfx</Title>
		<Manufacturer>Tupolev</Manufacturer>
		<Creator>Felis Tu-154M Community Port</Creator>
	</ItemSettings>
	<Flags>
		<VisibleInStore>false</VisibleInStore>
		<CanBeReferenced>false</CanBeReferenced>
	</Flags>
	<PackageOrderHint>CUSTOM_VFX</PackageOrderHint>
	<AssetGroups>
		<AssetGroup Name="ContentInfo">
			<Type>ContentInfo</Type>
			<Flags>
				<FSXCompatibility>false</FSXCompatibility>
			</Flags>
			<AssetDir>PackageDefinitions\\tu154m-port-vfx\\ContentInfo</AssetDir>
			<OutputDir>ContentInfo\\tu154m-port-vfx\\</OutputDir>
		</AssetGroup>
		<AssetGroup Name="VisualEffectLib">
			<Type>VisualEffectLib</Type>
			<Flags>
				<FSXCompatibility>false</FSXCompatibility>
			</Flags>
			<AssetDir>PackageSources\\VisualEffectLibs\\tu154m-port\\wingvapour\\</AssetDir>
			<OutputDir>VisualEffectLibs\\tu154m-port\\wingvapour\\</OutputDir>
		</AssetGroup>
		<AssetGroup Name="tu154m-port-vfx-materiallib">
			<Type>MaterialLib</Type>
			<Flags>
				<FSXCompatibility>false</FSXCompatibility>
			</Flags>
			<AssetDir>PackageSources\\MaterialLibs\\tu154m-port-vfx-materiallib\\</AssetDir>
			<OutputDir>MaterialLibs\\tu154m-port-vfx-materiallib\\</OutputDir>
		</AssetGroup>
	</AssetGroups>
</AssetPackage>
`;
fs.mkdirSync(VFX_DIR, { recursive: true });
fs.mkdirSync(path.join(MAT_DIR, "Textures"), { recursive: true });
fs.mkdirSync(path.join(SRC, "PackageDefinitions"), { recursive: true });
fs.writeFileSync(path.join(SRC, "TU154_VFX.xml"), project);
fs.writeFileSync(path.join(SRC, "PackageDefinitions", "tu154m-port-vfx.xml"), pkgDef);
// Build-only thumbnail (the package tool expects ContentInfo like the SDK sample); not copied into the aircraft.
const THUMB = "C:\\MSFS 2024 SDK\\Samples\\DevmodeProjects\\Misc\\SimpleFX\\PackageDefinitions\\mycompany-simple-fx\\ContentInfo\\Thumbnail.jpg";
fs.mkdirSync(path.join(SRC, "PackageDefinitions", "tu154m-port-vfx", "ContentInfo"), { recursive: true });
if (fs.existsSync(THUMB)) fs.copyFileSync(THUMB, path.join(SRC, "PackageDefinitions", "tu154m-port-vfx", "ContentInfo", "Thumbnail.jpg"));
fs.writeFileSync(path.join(VFX_DIR, "TU154_WingVapour.xml"), effectXml);
fs.writeFileSync(path.join(VFX_DIR, "TU154_SurgeFlame.xml"), surgeEffectXml);
fs.writeFileSync(
  path.join(VFX_DIR, "VisualEffectLibrary.vfxlib"),
  '<VisualEffectLibrary Version="1.0.0">\n\t<VisualEffect File="TU154_WingVapour"/>\n\t<VisualEffect File="TU154_SurgeFlame"/>\n</VisualEffectLibrary>\n'
);
fs.writeFileSync(path.join(MAT_DIR, "Library.xml"), '<Library Version="1.1.0">\n</Library>\n');
for (const stale of [
  path.join(MAT_DIR, "TU154_WingVapour.material"),
  path.join(MAT_DIR, "Textures", "tu154_vapour.png"),
  path.join(MAT_DIR, "Textures", "tu154_vapour.png.FLAGS"),
  path.join(SRC, "_PackageInt"),
  path.join(SRC, "Packages"),
]) {
  if (fs.existsSync(stale)) fs.rmSync(stale, { recursive: true, force: true });
}
fs.writeFileSync(path.join(MAT_DIR, "TU154_SurgeFlame.material"), makeMatXml("TU154_SurgeFlame", SURGE_FLAME_MAT_GUID, "tu154_surge_flame.png", 4.0, 1.65, 0.25));
fs.writeFileSync(path.join(MAT_DIR, "TU154_SurgeSmoke.material"), makeMatXml("TU154_SurgeSmoke", SURGE_SMOKE_MAT_GUID, "tu154_surge_smoke.png", 0.0, 0.0, 0.0));
fs.writeFileSync(path.join(MAT_DIR, "Textures", "tu154_surge_flame.png"), surgeFlamePng());
fs.writeFileSync(path.join(MAT_DIR, "Textures", "tu154_surge_flame.png.FLAGS"), "_DEFAULT=+PRECOMPUTEDINVAVG+QUALITYHIGH");
fs.writeFileSync(path.join(MAT_DIR, "Textures", "tu154_surge_smoke.png"), surgeSmokePng());
fs.writeFileSync(path.join(MAT_DIR, "Textures", "tu154_surge_smoke.png.FLAGS"), "_DEFAULT=+PRECOMPUTEDINVAVG+QUALITYHIGH");
module.exports = { EFFECT_GUID, MATERIAL_GUID, SURGE_EFFECT_GUID, SURGE_FLAME_MAT_GUID, SURGE_SMOKE_MAT_GUID };
if (require.main === module) console.log(JSON.stringify({ effect: EFFECT_GUID, material: MATERIAL_GUID, surgeEffect: SURGE_EFFECT_GUID, nodes: nodes.length, surgeNodes: sNodes.length }));
