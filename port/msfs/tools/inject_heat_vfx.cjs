"use strict";
// World-space nozzle exit centers in TU154_LOD0.gltf (+X left wing, +Y up, +Z forward, -Z aft).
const ENGINE_EMITTERS = [
  {
    idx: 1,
    name: "TU154_FX_HEAT_ENG_1",
    parent: "EXS_EN",
    pos: [2.955, -1.566, -13.20],
    diameter: 1.05,
  },
  {
    idx: 2,
    name: "TU154_FX_HEAT_ENG_2",
    parent: "EXS_EN",
    pos: [0.0, -1.23, -17.80],
    diameter: 1.05,
  },
  {
    idx: 3,
    name: "TU154_FX_HEAT_ENG_3",
    parent: "EXS_EN",
    pos: [-2.955, -1.566, -13.20],
    diameter: 1.05,
  },
];
const APU_EMITTER = {
  name: "TU154_FX_HEAT_APU",
  parent: "EXS_FU",
  pos: [-1.16, -1.01, -12.22],
  dir: [-0.62, 0.28, -0.73],
  diameter: 0.32,
  lvar: "TU_eng_apu_n1",
};
function norm3(v) {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-9) throw new Error("inject_heat_vfx: zero-length direction vector");
  return [v[0] / len, v[1] / len, v[2] / len];
}
function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
// Compute unit glTF quaternion [x, y, z, w] whose local -Z axis points along dir (with upright local +Y).
function quatFromNegZ(dir) {
  const d = norm3(dir);
  const z = [-d[0], -d[1], -d[2]];
  const x = norm3(cross3([0, 1, 0], z));
  const y = cross3(z, x);
  // Column-major basis matrix R = [x, y, z]
  const m00 = x[0], m01 = y[0], m02 = z[0];
  const m10 = x[1], m11 = y[1], m12 = z[1];
  const m20 = x[2], m21 = y[2], m22 = z[2];
  const tr = m00 + m11 + m22;
  let qx, qy, qz, qw;
  if (tr > 0) {
    const S = Math.sqrt(tr + 1) * 2;
    qw = 0.25 * S;
    qx = (m21 - m12) / S;
    qy = (m02 - m20) / S;
    qz = (m10 - m01) / S;
  } else if (m00 > m11 && m00 > m22) {
    const S = Math.sqrt(1 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / S;
    qx = 0.25 * S;
    qy = (m01 + m10) / S;
    qz = (m02 + m20) / S;
  } else if (m11 > m22) {
    const S = Math.sqrt(1 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / S;
    qx = (m01 + m10) / S;
    qy = 0.25 * S;
    qz = (m12 + m21) / S;
  } else {
    const S = Math.sqrt(1 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / S;
    qx = (m02 + m20) / S;
    qy = (m12 + m21) / S;
    qz = 0.25 * S;
  }
  const ql = Math.hypot(qx, qy, qz, qw);
  const q = [qx / ql, qy / ql, qz / ql, qw / ql];
  // Self-verify: rotating local (0, 0, -1) by q must match unit target direction d.
  const vx = 0, vy = 0, vz = -1;
  const tx = 2 * (q[1] * vz - q[2] * vy);
  const ty = 2 * (q[2] * vx - q[0] * vz);
  const tz = 2 * (q[0] * vy - q[1] * vx);
  const rx = vx + q[3] * tx + (q[1] * tz - q[2] * ty);
  const ry = vy + q[3] * ty + (q[2] * tx - q[0] * tz);
  const rz = vz + q[3] * tz + (q[0] * ty - q[1] * tx);
  if (Math.hypot(rx - d[0], ry - d[1], rz - d[2]) > 1e-6) {
    throw new Error(`inject_heat_vfx: quaternion verification failed for ${JSON.stringify(dir)}`);
  }
  return q.map((v) => Number(v.toFixed(6)));
}
function attachHelper(gl, parentName, spec) {
  const pi = gl.nodes.findIndex((nd) => nd.name === parentName);
  if (pi < 0) throw new Error(`inject_heat_vfx: missing parent node ${parentName}`);
  const pNode = gl.nodes[pi];
  if (pNode.rotation || pNode.scale) {
    throw new Error(`inject_heat_vfx: unexpected non-identity transform on parent ${parentName}`);
  }
  const pt = pNode.translation || [0, 0, 0];
  const node = {
    name: spec.name,
    translation: [
      Number((spec.pos[0] - pt[0]).toFixed(4)),
      Number((spec.pos[1] - pt[1]).toFixed(4)),
      Number((spec.pos[2] - pt[2]).toFixed(4)),
    ],
    extensions: { ASOBO_unique_id: { id: spec.name } },
  };
  if (spec.rotation) node.rotation = spec.rotation;
  const ni = gl.nodes.push(node) - 1;
  (pNode.children = pNode.children || []).push(ni);
}
function addHeatVfxNodes(gl) {
  const engines = [];
  for (const em of ENGINE_EMITTERS) {
    attachHelper(gl, em.parent, em);
    engines.push(em);
  }
  const apu = Object.assign({}, APU_EMITTER, { rotation: quatFromNegZ(APU_EMITTER.dir) });
  attachHelper(gl, apu.parent, apu);
  return { engines, apu };
}
function buildHeatVfxXml(made) {
  const lines = ['\t\t<Component ID="TU154_FX_HEAT">'];
  for (const eng of made.engines) {
    lines.push(
      `\t\t\t<Component ID="${eng.name}">`,
      '\t\t\t\t<UseTemplate Name="ASOBO_ET_FX_HEAT_ENGINE">',
      `\t\t\t\t\t<FX_NODE>${eng.name}</FX_NODE>`,
      `\t\t\t\t\t<FX_CODE>(A:GENERAL ENG COMBUSTION:${eng.idx}, Bool) 0 &gt; (A:AIRSPEED INDICATED, knots) 180 &lt; and</FX_CODE>`,
      `\t\t\t\t\t<FX_GRAPH_PARAM_0>engineDiameter, ${eng.diameter}</FX_GRAPH_PARAM_0>`,
      `\t\t\t\t\t<FX_GRAPH_PARAM_1>engineIndex, ${eng.idx}</FX_GRAPH_PARAM_1>`,
      "\t\t\t\t</UseTemplate>",
      "\t\t\t</Component>"
    );
  }
  if (made.apu) {
    lines.push(
      `\t\t\t<Component ID="${made.apu.name}">`,
      '\t\t\t\t<UseTemplate Name="ASOBO_ET_FX_HEAT_EXHAUST">',
      `\t\t\t\t\t<FX_NODE>${made.apu.name}</FX_NODE>`,
      `\t\t\t\t\t<FX_CODE>(L:1:${made.apu.lvar}, number) 20 &gt; (A:AIRSPEED INDICATED, knots) 180 &lt; and</FX_CODE>`,
      `\t\t\t\t\t<FX_GRAPH_PARAM_0>exhaustDiameter, ${made.apu.diameter}</FX_GRAPH_PARAM_0>`,
      "\t\t\t\t\t<FX_GRAPH_PARAM_1>aircraftType, 0</FX_GRAPH_PARAM_1>",
      "\t\t\t\t\t<FX_GRAPH_PARAM_2>isAPU, 1</FX_GRAPH_PARAM_2>",
      "\t\t\t\t</UseTemplate>",
      "\t\t\t</Component>"
    );
  }
  lines.push("\t\t</Component>");
  return lines.join("\n");
}
module.exports = { addHeatVfxNodes, buildHeatVfxXml, ENGINE_EMITTERS, APU_EMITTER, quatFromNegZ };
