// Tu-154M upper-wing condensation emitters and thermodynamic trigger logic (GPL-3).
"use strict";
const GUID_WINGVAPOUR = "{16F4FCDC-7413-5DFC-AA19-8E1C3388E858}";
const FIXED_PARENT = "EXS_WI";
const STATIONS = [{ x: 0, y: 0, z: 0 }];
function addWingVapourNodes(gl) {
  const par = new Map();
  gl.nodes.forEach((nd, j) => (nd.children || []).forEach((c) => par.set(c, j)));
  const worldT = (i) => {
    const n = gl.nodes[i];
    if ((n.rotation && n.rotation.some((v, k) => Math.abs(v - (k === 3 ? 1 : 0)) > 1e-6)) || n.scale)
      throw new Error(`inject_wingvapour: ${n.name} has a rest rotation/scale`);
    const t = n.translation || [0, 0, 0];
    const p = par.has(i) ? worldT(par.get(i)) : [0, 0, 0];
    return [t[0] + p[0], t[1] + p[1], t[2] + p[2]];
  };
  const pi = gl.nodes.findIndex((nd) => nd.name === FIXED_PARENT);
  if (pi < 0) throw new Error(`inject_wingvapour: missing node ${FIXED_PARENT}`);
  const pw = worldT(pi);
  const made = [];
  for (const side of ["L", "R"]) {
    const name = `TU154_FX_WINGVAP_${side}`;
    const ni =
      gl.nodes.push({
        name,
        translation: [-pw[0], -pw[1], -pw[2]],
        extensions: { ASOBO_unique_id: { id: name } },
      }) - 1;
    (gl.nodes[pi].children = gl.nodes[pi].children || []).push(ni);
    made.push({ name, side });
  }
  return made;
}
function buildWingVapourXml(made) {
  const est = [
    '\t\t<Component ID="TU154_FX_WINGVAP_ESTIMATE">',
    '\t\t\t<Update Once="True">',
    "\t\t\t\t(A:AMBIENT TEMPERATURE, celsius) (&gt;L:TU154_FX_WING_T, celsius) 60 (&gt;L:TU154_FX_RH, percent) 0.85 (&gt;L:TU154_FX_WINGVAP_DENS, number)",
    "\t\t\t</Update>",
    '\t\t\t<Update Frequency="1">',
    "\t\t\t\t(A:AMBIENT TEMPERATURE, celsius) 0.2 (A:AIRSPEED MACH, mach) 2 pow * (A:AIRSPEED TRUE, knots) 0.02 * - + (&gt;L:TU154_FX_WING_T_EXP, celsius)",
    "\t\t\t\t(L:TU154_FX_WING_T, celsius) 0.01 (L:TU154_FX_WING_T_EXP, celsius) (L:TU154_FX_WING_T, celsius) - * + 0.03 (A:AMBIENT PRECIP RATE, millimeter of water) * (L:TU154_FX_WING_T, celsius) (A:AMBIENT TEMPERATURE, celsius) - 0 max * - (&gt;L:TU154_FX_WING_T, celsius)",
    "\t\t\t\t(L:TU154_FX_RH, percent) 0.3 (A:AMBIENT PRECIP RATE, millimeter of water) * 1 (L:TU154_FX_RH, percent) 100 / - * + (L:TU154_FX_RH, percent) 60 - 0.01 * - (&gt;L:TU154_FX_RH, percent)",
    "\t\t\t\t(A:AMBIENT IN CLOUD, bool) if{ 100 (&gt;L:TU154_FX_RH, percent) }",
    "\t\t\t\t(A:AMBIENT TEMPERATURE, celsius) 100 (L:TU154_FX_RH, percent) - 5 / - (&gt;L:TU154_FX_DEWPT, celsius)",
    "\t\t\t\t(L:TU154_FX_DEWPT, celsius) (L:TU154_FX_WING_T, celsius) - 0.32 * 0.25 + 0.25 max 1.00 min (L:TU154_FX_WINGVAP_PREVIEW, number) 0 &gt; if{ 0.85 max } (&gt;L:TU154_FX_WINGVAP_DENS, number)",
    "\t\t\t</Update>",
    "\t\t</Component>",
  ].join("\n");
  const code =
    "(A:AMBIENT TEMPERATURE, celsius) 0 &gt; (L:TU154_FX_WING_T, celsius) (L:TU154_FX_DEWPT, celsius) &lt; and " +
    "(A:RADIO HEIGHT, feet) 1500 &lt; and (A:AIRSPEED INDICATED, knots) 100 &gt; and (A:INCIDENCE ALPHA, degrees) 5 &gt; and " +
    "(L:TU154_FX_WINGVAP_PREVIEW, number) 0 &gt; or";
  const flowCode =
    "(L:TU154_FX_WINGVAP_PREVIEW, number) 0 &gt; if{ (A:AIRSPEED TRUE, meters per second) 58 max } els{ (A:AIRSPEED TRUE, meters per second) 32 max }";
  const fx = [
    '\t\t<Component ID="TU154_FX_WINGVAP">',
    ...made.map(({ name, side }) => {
      const flxVar = side === "L" ? "TU_anim_wing_flx_left" : "TU_anim_wing_flx_right";
      return (
        `\t\t\t<Component ID="${name}" Node="${name}"><UseTemplate Name="ASOBO_GT_FX"><FX_GUID>${GUID_WINGVAPOUR}</FX_GUID>` +
        `<FX_CODE>${code}</FX_CODE><FX_GRAPH_PARAM_0>Side, ${side === "L" ? 1 : -1}</FX_GRAPH_PARAM_0>` +
        `<FX_GRAPH_PARAM_1>Dens, (L:TU154_FX_WINGVAP_DENS, number)</FX_GRAPH_PARAM_1>` +
        `<FX_GRAPH_PARAM_2>Flow, ${flowCode}</FX_GRAPH_PARAM_2>` +
        `<FX_GRAPH_PARAM_3>Flex, (L:1:${flxVar}, number) 0.14 *</FX_GRAPH_PARAM_3></UseTemplate></Component>`
      );
    }),
    "\t\t</Component>",
  ].join("\n");
  return est + "\n" + fx;
}
module.exports = { addWingVapourNodes, buildWingVapourXml, STATIONS, GUID_WINGVAPOUR };
