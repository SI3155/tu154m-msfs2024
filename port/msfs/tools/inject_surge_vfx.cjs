// Tu-154M D-30KU-154 compressor surge tailpipe backfire (flame + dark soot plume) VFX injection (GPL-3).
"use strict";
const GUID_SURGE_FLAME = "{B5001C90-E74A-53D3-AB94-A8F798B380DE}";
// Exhaust nozzle exit plane centers in TU154_LOD0 world space (+X left wing, +Y up, -Z aft)
const NOZZLES = [
  { idx: 1, name: "TU154_FX_SURGE_1", lvar: "TU_EFB_SURGE_1", pos: [2.955, -1.566, -13.15] },
  { idx: 2, name: "TU154_FX_SURGE_2", lvar: "TU_EFB_SURGE_2", pos: [0.000, -1.090, -16.58] },
  { idx: 3, name: "TU154_FX_SURGE_3", lvar: "TU_EFB_SURGE_3", pos: [-2.955, -1.566, -13.15] },
];
const PARENT_NODE = "EXS_EN";
function addSurgeVfxNodes(gl) {
  const pi = gl.nodes.findIndex((nd) => nd.name === PARENT_NODE);
  if (pi < 0) throw new Error(`inject_surge_vfx: missing parent node ${PARENT_NODE}`);
  const pt = gl.nodes[pi].translation || [0, 0, 0];
  const made = [];
  for (const nz of NOZZLES) {
    const ni =
      gl.nodes.push({
        name: nz.name,
        translation: [nz.pos[0] - pt[0], nz.pos[1] - pt[1], nz.pos[2] - pt[2]],
        extensions: { ASOBO_unique_id: { id: nz.name } },
      }) - 1;
    (gl.nodes[pi].children = gl.nodes[pi].children || []).push(ni);
    made.push(nz);
  }
  return made;
}
function buildSurgeVfxXml(made) {
  return [
    '\t\t<Component ID="TU154_FX_SURGE">',
    ...made.map(
      ({ name, lvar }) =>
        `\t\t\t<Component ID="${name}" Node="${name}"><UseTemplate Name="ASOBO_GT_FX"><FX_GUID>${GUID_SURGE_FLAME}</FX_GUID>` +
        `<FX_CODE>(L:1:${lvar}, number) 0.5 &gt;</FX_CODE></UseTemplate></Component>`
    ),
    "\t\t</Component>",
  ].join("\n");
}
module.exports = { addSurgeVfxNodes, buildSurgeVfxXml, NOZZLES, GUID_SURGE_FLAME };
