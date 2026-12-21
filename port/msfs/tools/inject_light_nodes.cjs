// Tu-154M exterior lights on animated parts (GPL-3).
"use strict";
// light name -> animation the lamp moves with (lights_exterior.csv moves_with)
const MOVING = {
  TU154_NAV_L_RED: "EX_anim_wing_flx_left",
  TU154_NAV_R_GREEN: "EX_anim_wing_flx_right",
  TU154_WING_WHITE_L: "EX_anim_wing_flx_left",
  TU154_WING_WHITE_R: "EX_anim_wing_flx_right",
  TU154_TAXI_NOSE_R: "EX_anim_lg_front_pos",
  TU154_TAXI_NOSE_L: "EX_anim_lg_front_pos",
  TU154_TAXI_NOSE_R_VIS: "EX_anim_lg_front_pos",
  TU154_TAXI_NOSE_L_VIS: "EX_anim_lg_front_pos",
};
const FT = 0.3048;
const MAX_LENS_GAP = 0.10;  // m: a lamp farther than this from its light point at the best pose is an error
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
const qrot = (q, v) => {
  const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), qinv(q));
  return [p[0], p[1], p[2]];
};
const qnorm = (q) => {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return q.map((v) => v / n);
};
function readFloats(gl, bin, acc) {
  const a = gl.accessors[acc];
  const bv = gl.bufferViews[a.bufferView];
  const n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
  const stride = bv.byteStride || 4 * n;
  const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const out = [];
  for (let i = 0; i < a.count; i++) {
    const v = [];
    for (let k = 0; k < n; k++) v.push(bin.readFloatLE(off + i * stride + 4 * k));
    out.push(v);
  }
  return out;
}
// {node index: {rotation|translation: [times, values]}} for one animation
function animTracks(gl, bin, anim) {
  const tr = new Map();
  for (const ch of anim.channels) {
    const s = anim.samplers[ch.sampler];
    if ((s.interpolation || "LINEAR") !== "LINEAR") throw new Error(`inject_light_nodes: ${anim.name} is not LINEAR`);
    const t = readFloats(gl, bin, s.input).map((v) => v[0]);
    const v = readFloats(gl, bin, s.output);
    if (!tr.has(ch.target.node)) tr.set(ch.target.node, {});
    tr.get(ch.target.node)[ch.target.path] = [t, v];
  }
  return tr;
}
function sample([t, v], time, isRot) {
  if (time <= t[0]) return v[0];
  if (time >= t[t.length - 1]) return v[v.length - 1];
  let k = 1;
  while (t[k] < time) k++;
  const f = (time - t[k - 1]) / (t[k] - t[k - 1]);
  let b = v[k];
  if (isRot && v[k - 1][0] * b[0] + v[k - 1][1] * b[1] + v[k - 1][2] * b[2] + v[k - 1][3] * b[3] < 0) b = b.map((x) => -x);
  const r = v[k - 1].map((a, i) => a + (b[i] - a) * f);
  return isRot ? qnorm(r) : r;
}
// world rotation and translation of node i with the animation tracks evaluated at time
function worldPose(gl, par, tracks, i, time) {
  const n = gl.nodes[i];
  if (n.scale || n.matrix) throw new Error(`inject_light_nodes: ${n.name} has a scale/matrix`);
  const trk = tracks.get(i) || {};
  const r = trk.rotation ? sample(trk.rotation, time, true) : n.rotation || [0, 0, 0, 1];
  const t = trk.translation ? sample(trk.translation, time, false) : n.translation || [0, 0, 0];
  if (!par.has(i)) return { r, t };
  const p = worldPose(gl, par, tracks, par.get(i), time);
  const pt = qrot(p.r, t);
  return { r: qmul(p.r, r), t: [p.t[0] + pt[0], p.t[1] + pt[1], p.t[2] + pt[2]] };
}
function lampCentroid(gl, bin, node) {
  let s = [0, 0, 0];
  let c = 0;
  for (const prim of gl.meshes[node.mesh].primitives) {
    for (const p of readFloats(gl, bin, prim.attributes.POSITION)) {
      s = [s[0] + p[0], s[1] + p[1], s[2] + p[2]];
      c++;
    }
  }
  return s.map((v) => v / c);
}
// lightCfgText: lights_systems_cfg.txt.
function addLightNodes(gl, bin, lightCfgText) {
  const par = new Map();
  gl.nodes.forEach((nd, j) => (nd.children || []).forEach((c) => par.set(c, j)));
  const lightPos = {};
  for (const m of lightCfgText.matchAll(/Name:(\S+)\s.*?#LocalPosition:([-\d.]+),([-\d.]+),([-\d.]+)/g)) {
    const [fwd, right, up] = [m[2], m[3], m[4]].map(Number);
    lightPos[m[1]] = [-right * FT, up * FT, fwd * FT];
  }
  const animated = (i, tracks) => {
    for (let j = i; ; j = par.get(j)) {
      if (tracks.has(j)) return true;
      if (!par.has(j)) return false;
    }
  };
  const made = {};
  for (const [light, animName] of Object.entries(MOVING)) {
    const P = lightPos[light];
    if (!P) throw new Error(`inject_light_nodes: ${light} missing in lights_systems_cfg.txt`);
    const anim = (gl.animations || []).find((a) => a.name === animName);
    if (!anim) throw new Error(`inject_light_nodes: animation ${animName} missing`);
    const tracks = animTracks(gl, bin, anim);
    const times = [...new Set([].concat(...[...tracks.values()].flatMap((t) => Object.values(t).map((x) => x[0]))))];
    const t0 = Math.min(...times);
    const t1 = Math.max(...times);
    let best = null;
    gl.nodes.forEach((nd, i) => {
      if (!/^EXL_/.test(nd.name || "") || nd.mesh === undefined || !animated(i, tracks)) return;
      const c = lampCentroid(gl, bin, nd);
      for (let s = 0; s <= 400; s++) {
        const time = t0 + ((t1 - t0) * s) / 400;
        const w = worldPose(gl, par, tracks, i, time);
        const q = qrot(w.r, c);
        const d = Math.hypot(w.t[0] + q[0] - P[0], w.t[1] + q[1] - P[1], w.t[2] + q[2] - P[2]);
        if (!best || d < best.d) best = { d, i, time };
      }
    });
    if (!best || best.d > MAX_LENS_GAP)
      throw new Error(`inject_light_nodes: no lamp within ${MAX_LENS_GAP} m of ${light} (best ${best && best.d.toFixed(3)} m)`);
    const pi = par.get(best.i);  // the lamp's parent: the animated part
    const pw = worldPose(gl, par, tracks, pi, best.time);
    const rel = qrot(qinv(pw.r), [P[0] - pw.t[0], P[1] - pw.t[1], P[2] - pw.t[2]]);
    const name = light.replace(/^TU154_/, "TU154_LT_");
    const ni =
      gl.nodes.push({
        name,
        translation: rel,
        rotation: qinv(pw.r),  // world-aligned at that pose, so LocalRotation keeps its meaning
        extensions: { ASOBO_unique_id: { id: name } },
      }) - 1;
    (gl.nodes[pi].children = gl.nodes[pi].children || []).push(ni);
    made[light] = { node: name, parent: gl.nodes[pi].name, lamp: gl.nodes[best.i].name, gap: best.d };
  }
  return made;
}
// lightdef lines of the moving lights: position 0,0,0 on their node
function bindLightdefs(text, made) {
  return text.replace(/^(\s*lightdef\.\d+\s*=\s*Name:(\S+)\s.*)$/gm, (line, _all, name) => {
    if (!made[name]) return line;
    return line.replace(/#LocalPosition:[-\d.]+,[-\d.]+,[-\d.]+/, "#LocalPosition:0.00,0.00,0.00") + ` #Node:${made[name].node}`;
  });
}
module.exports = { addLightNodes, bindLightdefs, MOVING };
