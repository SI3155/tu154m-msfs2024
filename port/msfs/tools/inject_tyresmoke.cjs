// Tu-154M front-tyre touchdown smoke helper nodes & MSFS 2024 landing wheel VFX (GPL-3).
"use strict";
const GUID_TARMAC_DRY = "{2F82889A-E550-40FC-8847-1E1A2B538C74}";
const PAVED = ["CONCRETE", "ASPHALT", "BITUMINUS", "MACADAM", "TARMAC"];
const SIDES = [
  {
    key: "L",
    cpName: "LeftMainGear",
    smokeLvar: "TU_TYRE_SMOKE_L",
    parentName: "EX_GE_anim_lg_main_pos_left_b022",
    wheelNode: "EX_GE_XP_flightmodel2_gear_tire_rotation_angle_deg_1_b023",
  },
  {
    key: "R",
    cpName: "RightMainGear",
    smokeLvar: "TU_TYRE_SMOKE_R",
    parentName: "EX_GE_anim_lg_main_pos_right_b039",
    wheelNode: "EX_GE_XP_flightmodel2_gear_tire_rotation_angle_deg_2_b040",
  },
];
function addTyreSmokeNodes(gl, bin) {
  const acc = (i) => {
    const a = gl.accessors[i];
    const v = gl.bufferViews[a.bufferView];
    const n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    const o = (v.byteOffset || 0) + (a.byteOffset || 0);
    const st = v.byteStride || n * 4;
    return Array.from({ length: a.count }, (_, k) =>
      Array.from({ length: n }, (_, c) => bin.readFloatLE(o + k * st + c * 4))
    );
  };
  const par = new Map();
  gl.nodes.forEach((nd, j) => (nd.children || []).forEach((c) => par.set(c, j)));
  const mul = (A, B) => {
    const C = new Array(16).fill(0);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 4; c++)
        for (let k = 0; k < 4; k++) C[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k];
    return C;
  };
  const trs = (t, q, s) => {
    const [x, y, z, w] = q;
    const [sx, sy, sz] = s;
    return [
      (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
      t[0], t[1], t[2], 1,
    ];
  };
  const app = (M, v) => [0, 1, 2].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r]);
  const anim = {};
  for (const a of gl.animations || []) anim[a.name] = a;
  const pose = new Map();
  const setAnim = (name, frame) => {
    const a = anim[name];
    if (!a) throw new Error(`inject_tyresmoke: missing animation ${name}`);
    for (const ch of a.channels) {
      const sm = a.samplers[ch.sampler];
      const I = acc(sm.input).map((x) => x[0]);
      const O = acc(sm.output);
      const t = (frame / 100) * I[I.length - 1];
      let i = 0;
      while (i < I.length - 2 && I[i + 1] <= t + 1e-9) i++;
      const u = I.length > 1 ? Math.min(1, Math.max(0, (t - I[i]) / (I[i + 1] - I[i]))) : 0;
      let val = O[i].map((x, c) => x + u * ((O[i + 1] || O[i])[c] - x));
      if (val.length === 4) {
        const l = Math.hypot(...val);
        val = val.map((x) => x / l);
      }
      const p = pose.get(ch.target.node) || {};
      p[ch.target.path] = val;
      pose.set(ch.target.node, p);
    }
  };
  const world = (i) => {
    const n = gl.nodes[i];
    const p = pose.get(i) || {};
    const L = trs(
      p.translation || n.translation || [0, 0, 0],
      p.rotation || n.rotation || [0, 0, 0, 1],
      n.scale || [1, 1, 1]
    );
    return par.get(i) === undefined ? L : mul(world(par.get(i)), L);
  };
  const quatOf = (M) => {
    const s = Math.hypot(M[0], M[1], M[2]);
    const [m00, m10, m20, m01, m11, m21, m02, m12, m22] = [
      M[0] / s, M[1] / s, M[2] / s,
      M[4] / s, M[5] / s, M[6] / s,
      M[8] / s, M[9] / s, M[10] / s,
    ];
    const tr = m00 + m11 + m22;
    let x, y, z, w;
    if (tr > 0) {
      const S = Math.sqrt(tr + 1) * 2;
      w = S / 4; x = (m21 - m12) / S; y = (m02 - m20) / S; z = (m10 - m01) / S;
    } else if (m00 > m11 && m00 > m22) {
      const S = Math.sqrt(1 + m00 - m11 - m22) * 2;
      w = (m21 - m12) / S; x = S / 4; y = (m01 + m10) / S; z = (m02 + m20) / S;
    } else if (m11 > m22) {
      const S = Math.sqrt(1 + m11 - m00 - m22) * 2;
      w = (m02 - m20) / S; x = (m01 + m10) / S; y = S / 4; z = (m12 + m21) / S;
    } else {
      const S = Math.sqrt(1 + m22 - m00 - m11) * 2;
      w = (m10 - m01) / S; x = (m02 + m20) / S; y = (m12 + m21) / S; z = S / 4;
    }
    return [x, y, z, w];
  };
  const invRigid = (M) => {
    const s2 = M[0] * M[0] + M[1] * M[1] + M[2] * M[2];
    const R = [M[0], M[4], M[8], 0, M[1], M[5], M[9], 0, M[2], M[6], M[10], 0, 0, 0, 0, 1].map((x, i) =>
      i % 4 < 3 && i < 12 ? x / s2 : x
    );
    const t = [M[12], M[13], M[14]];
    const it = [0, 1, 2].map((r) => -(R[r] * t[0] + R[4 + r] * t[1] + R[8 + r] * t[2]));
    R[12] = it[0]; R[13] = it[1]; R[14] = it[2];
    return R;
  };
  const conj = (q) => [-q[0], -q[1], -q[2], q[3]];
  // Pose main gears unloaded (main_pos = -1 -> frame 66.6667, main_rot = 0 -> frame 100)
  setAnim("EX_anim_lg_main_pos_left", ((-1 + 5) / 6) * 100);
  setAnim("EX_anim_lg_main_pos_right", ((-1 + 5) / 6) * 100);
  setAnim("EX_anim_lg_main_rot_left", 100);
  setAnim("EX_anim_lg_main_rot_right", 100);
  const made = [];
  for (const side of SIDES) {
    const pi = gl.nodes.findIndex((nd) => nd.name === side.parentName);
    const wi = gl.nodes.findIndex((nd) => nd.name === side.wheelNode);
    if (pi < 0 || wi < 0) throw new Error(`inject_tyresmoke: missing nodes for ${side.key}`);
    const Wp = world(pi);
    const iWp = invRigid(Wp);
    const qWp = quatOf(Wp);
    // Collect world-space vertices of the dual front tyres and split left vs right tyre by x median
    const Ww = world(wi);
    const pts = [];
    for (const pr of gl.meshes[gl.nodes[wi].mesh].primitives) {
      const a = gl.accessors[pr.attributes.POSITION];
      if (a.componentType !== 5126) continue;
      const v = gl.bufferViews[a.bufferView];
      const o = (v.byteOffset || 0) + (a.byteOffset || 0);
      const st = v.byteStride || 12;
      for (let k = 0; k < a.count; k++) {
        pts.push(app(Ww, [0, 1, 2].map((c) => bin.readFloatLE(o + k * st + c * 4))));
      }
    }
    let minY = Infinity;
    for (const p of pts) if (p[1] < minY) minY = p[1];
    const lo = pts.filter((p) => p[1] <= minY + 0.02);
    const xMid = lo.reduce((s, p) => s + p[0], 0) / lo.length;
    const pairs = [lo.filter((p) => p[0] < xMid), lo.filter((p) => p[0] >= xMid)];
    pairs.forEach((grp, idx) => {
      const x = grp.reduce((s, p) => s + p[0], 0) / grp.length;
      const z = grp.reduce((s, p) => s + p[2], 0) / grp.length;
      let y = Infinity;
      for (const p of grp) if (p[1] < y) y = p[1];
      const loc = app(iWp, [x, y, z]);
      const name = `TU154_FX_TYRE_${side.key}_${idx + 1}`;
      const ni =
        gl.nodes.push({
          name,
          translation: loc,
          rotation: conj(qWp),
          extensions: { ASOBO_unique_id: { id: name } },
        }) - 1;
      (gl.nodes[pi].children = gl.nodes[pi].children || []).push(ni);
      made.push({ name, side: side.key, cpName: side.cpName, smokeLvar: side.smokeLvar, worldPos: [x, y, z] });
    });
  }
  return made;
}
function buildTyreSmokeXml(made) {
  const includes = [
    '\t\t<Include ModelBehaviorFile="Asobo\\Generic\\FX.xml"/>',
    '\t\t<Include ModelBehaviorFile="Asobo_EX1\\Base\\Helper\\ParametersFnHelpers.xml"/>',
    '\t\t<Include ModelBehaviorFile="Asobo_EX1\\Base\\Component\\VFX.xml"/>',
    '\t\t<Include ModelBehaviorFile="Asobo_EX1\\Common\\Exterior\\Templates\\VFX.xml"/>',
  ].join("\n");
  const landingWheels = [
    '\t\t<Component ID="TU154_FX_LANDING_WHEELS">',
    '\t\t\t<UseTemplate Name="ASOBO_ET_FX_LANDING_CP">',
    "\t\t\t\t<FX_CONTACT_POINT_ID_0>'NoseGear'_n</FX_CONTACT_POINT_ID_0>",
    "\t\t\t\t<FX_CONTACT_POINT_ID_1>'LeftMainGear'_n</FX_CONTACT_POINT_ID_1>",
    "\t\t\t\t<FX_CONTACT_POINT_ID_2>'RightMainGear'_n</FX_CONTACT_POINT_ID_2>",
    "\t\t\t\t<TEMPLATE_0>ASOBO_ET_FX_LANDING_GRASS_DRY_CP</TEMPLATE_0>",
    "\t\t\t\t<TEMPLATE_1>ASOBO_ET_FX_LANDING_GRASS_WET_CP</TEMPLATE_1>",
    "\t\t\t\t<TEMPLATE_2>ASOBO_ET_FX_LANDING_DUST_CP</TEMPLATE_2>",
    "\t\t\t\t<TEMPLATE_3>ASOBO_ET_FX_LANDING_SNOW_CP</TEMPLATE_3>",
    "\t\t\t\t<TEMPLATE_4>ASOBO_ET_FX_LANDING_TARMAC_DRY_CP</TEMPLATE_4>",
    "\t\t\t\t<TEMPLATE_5>ASOBO_ET_FX_LANDING_TARMAC_WET_CP</TEMPLATE_5>",
    "\t\t\t\t<TEMPLATE_6>ASOBO_ET_FX_LANDING_WATER_WHEEL_CP</TEMPLATE_6>",
    "\t\t\t</UseTemplate>",
    "\t\t</Component>",
  ].join("\n");
  const frontSmoke = [
    '\t\t<Component ID="TU154_FX_TYRE_SMOKE">',
    ...made.map(
      ({ name, cpName, smokeLvar }) =>
        `\t\t\t<Component ID="${name}" Node="${name}"><UseTemplate Name="ASOBO_GT_FX"><FX_GUID>${GUID_TARMAC_DRY}</FX_GUID><FX_CONTACT_POINT_ID>'${cpName}'_n</FX_CONTACT_POINT_ID>` +
        PAVED.map((s, i) => `<ENABLE_SURFACE_TYPE_${i}>${s}</ENABLE_SURFACE_TYPE_${i}>`).join("") +
        `<FX_MIN_EMISSION_TIME>0.4</FX_MIN_EMISSION_TIME><FX_CODE>(L:1:${smokeLvar}, number) 0 &gt; (A:SURFACE CONDITION, enum) 1 != and</FX_CODE></UseTemplate></Component>`
    ),
    "\t\t</Component>",
  ].join("\n");
  return { includes, components: landingWheels + "\n" + frontSmoke };
}
module.exports = { addTyreSmokeNodes, buildTyreSmokeXml, SIDES };
