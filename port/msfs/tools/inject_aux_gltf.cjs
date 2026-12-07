// Injects staged 3D protective covers & wheel chocks (EX_GEAR_BLOCKS, EX_ENGINE_CAPS, EX_SENSORS_CAPS) into TU154_LOD0.gltf/.bin and TU154.xml (GPL-3).
"use strict";
const fs = require("fs");
const path = require("path");
const AUX_STAGE = path.resolve(__dirname, "..", "stage", "aux");
function getAuxRawTextureSpec() {
  return [
    { name: "TU154_AUX_STUFF_ALBD", role: "albedo", rawPath: path.join(AUX_STAGE, "TU154_AUX_STUFF_ALBD.raw") },
  ];
}
function injectAuxIntoExteriorGltf(gl, extBin) {
  const metaPath = path.join(AUX_STAGE, "aux_meshes.json");
  const binPath = path.join(AUX_STAGE, "aux_meshes.bin");
  if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
    throw new Error("Missing staged 3D aux assets: run py -I port/msfs/tools/stage_aux_3d.py first");
  }
  const meshes = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const auxBin = fs.readFileSync(binPath);
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(extBin);
  const baseOff = out.length;
  out = pad(Buffer.concat([out, auxBin]));
  gl.images = gl.images || [];
  gl.textures = gl.textures || [];
  const imgIdx = gl.images.length;
  gl.images.push({
    uri: "TU154_AUX_STUFF_ALBD.PNG.KTX2",
    name: "TU154_AUX_STUFF_ALBD.png",
    extras: "ASOBO_image_converted_meta",
  });
  const texIdx = gl.textures.length;
  gl.textures.push({
    extensions: { MSFT_texture_dds: { source: imgIdx } },
    sampler: 0,
  });
  const matIdx = gl.materials.length;
  gl.materials.push({
    name: "TU154_AUX_STUFF_MAT",
    pbrMetallicRoughness: {
      baseColorFactor: [1.0, 1.0, 1.0, 1.0],
      metallicFactor: 0.08,
      roughnessFactor: 0.70,
      baseColorTexture: { index: texIdx },
    },
    doubleSided: true,
  });
  let totalVerts = 0;
  let totalTris = 0;
  for (const m of meshes) {
    const vBvIdx = gl.bufferViews.length;
    gl.bufferViews.push({
      buffer: 0,
      byteOffset: baseOff + m.vByteOffset,
      byteLength: m.vByteLength,
      byteStride: 36,
      target: 34962,
      name: `${m.name}_VTX`,
    });
    const iBvIdx = gl.bufferViews.length;
    gl.bufferViews.push({
      buffer: 0,
      byteOffset: baseOff + m.iByteOffset,
      byteLength: m.iByteLength,
      target: 34963,
      name: `${m.name}_IDX`,
    });
    const aBase = gl.accessors.length;
    gl.accessors.push(
      { bufferView: vBvIdx, byteOffset: 0, componentType: 5126, count: m.vertexCount, type: "VEC3", min: m.min, max: m.max },
      { bufferView: vBvIdx, byteOffset: 12, componentType: 5120, count: m.vertexCount, type: "VEC4" },
      { bufferView: vBvIdx, byteOffset: 16, componentType: 5120, count: m.vertexCount, type: "VEC4" },
      { bufferView: vBvIdx, byteOffset: 20, componentType: 5122, count: m.vertexCount, type: "VEC2" },
      { bufferView: vBvIdx, byteOffset: 24, componentType: 5122, count: m.vertexCount, type: "VEC2" },
      { bufferView: vBvIdx, byteOffset: 28, componentType: 5123, count: m.vertexCount, type: "VEC4" },
      { bufferView: iBvIdx, byteOffset: 0, componentType: 5123, count: m.indexCount, type: "SCALAR" }
    );
    const meshIdx = gl.meshes.length;
    gl.meshes.push({
      name: m.name,
      primitives: [{
        attributes: {
          POSITION: aBase + 0,
          TANGENT: aBase + 1,
          NORMAL: aBase + 2,
          TEXCOORD_0: aBase + 3,
          TEXCOORD_1: aBase + 4,
          COLOR_0: aBase + 5,
        },
        indices: aBase + 6,
        material: matIdx,
        mode: 4,
        extras: {
          ASOBO_primitive: {
            PrimitiveCount: m.primitiveCount,
            UV2Length: m.uvLength,
            UVLength: m.uvLength,
            VertexCount: m.vertexCount,
            VertexType: "VTX",
            VertexVersion: 2,
          },
        },
      }],
    });
    const nodeObj = {
      name: m.name,
      mesh: meshIdx,
      extensions: { ASOBO_unique_id: { id: m.name } },
    };
    if (Array.isArray(m.pivot) && m.pivot.length === 3) {
      nodeObj.translation = m.pivot.slice();
    }
    const nodeIdx = gl.nodes.length;
    gl.nodes.push(nodeObj);
    gl.scenes[gl.scene || 0].nodes.push(nodeIdx);
    totalVerts += m.vertexCount;
    totalTris += m.primitiveCount;
  }
  gl.buffers[0].byteLength = out.length;
  gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_unique_id", "MSFT_texture_dds"])].sort();
  return {
    bin: out,
    stats: { verts: totalVerts, tris: totalTris, meshes: meshes.length, addedBytes: out.length - extBin.length },
  };
}
function xmlEsc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function injectAuxIntoExteriorXml(xml) {
  const metaPath = path.join(AUX_STAGE, "aux_meshes.json");
  if (!fs.existsSync(metaPath)) {
    throw new Error("Missing staged 3D aux metadata: run py -I port/msfs/tools/stage_aux_3d.py first");
  }
  const meshes = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const lines = ['\t\t<Component ID="TU154_GROUND_COVERS">'];
  for (const m of meshes) {
    const lvar = m.lvar || "TU_anim_gear_blocks";
    const partId = m.partId || "Cover_Unknown";
    const tt = xmlEsc(m.tooltip || "Remove Cover");
    const defCode =
      `(M:Event) 'LeftRelease' scmi 0 == (M:Event) 'Unlock' scmi 0 == or (M:Event) 'Leave' scmi 0 == or if{ 0 (&gt;O:EX_DN) quit } ` +
      `(M:Event) 'LeftSingle' scmi 0 == (M:Event) 'Lock' scmi 0 == or if{ (O:EX_DN) ! if{ 1 (&gt;O:EX_DN) ` +
      `(L:1:${lvar}, number) 0.5 &gt;= if{ 0 (&gt;L:1:${lvar}, number) (L:1:TU_CK_DIRTY, number) 1 + (&gt;L:1:TU_CK_DIRTY, number) } } quit }`;
    const dragCode =
      `(M:Event) 'LeftSingle' scmi 0 == (M:Event) 'Lock' scmi 0 == or if{ ` +
      `(L:1:${lvar}, number) 0.5 &gt;= if{ 0 (&gt;L:1:${lvar}, number) (L:1:TU_CK_DIRTY, number) 1 + (&gt;L:1:TU_CK_DIRTY, number) } quit }`;
    lines.push(
      `\t\t\t<Component ID="EX_COVER_${m.name}" Node="${m.name}">`,
      `\t\t\t\t<Visibility><Parameter><Code>(L:1:${lvar}, number) 0.5 &gt;= if{ 1 } els{ 0 }</Code></Parameter></Visibility>`,
      `\t\t\t\t<PartId>${xmlEsc(partId)}</PartId>`,
      `\t\t\t\t<MouseRect>`,
      `\t\t\t\t\t<IMCursorsInstances><IMDefault><Cursor>Hand</Cursor></IMDefault><IMDrag><Cursor>Hand</Cursor></IMDrag></IMCursorsInstances>`,
      `\t\t\t\t\t<IMMouseFlagsInstances><IMDefault>LeftSingle+LeftRelease+Lock+Unlock+Leave</IMDefault><IMDrag>LeftSingle+Lock</IMDrag></IMMouseFlagsInstances>`,
      `\t\t\t\t\t<IMTooltipsInstances><IMDefault><TooltipID>${tt}</TooltipID></IMDefault><IMDrag><TooltipEntries Disabled="False"><TTTitle RPN="True">'${tt}'</TTTitle></TooltipEntries></IMDrag></IMTooltipsInstances>`,
      `\t\t\t\t\t<HighlightNodeId>${m.name}</HighlightNodeId>`,
      `\t\t\t\t\t<Lock>False</Lock>`,
      `\t\t\t\t\t<LockFlagsTemporary>LeftSingle</LockFlagsTemporary>`,
      `\t\t\t\t\t<CallbackCode>`,
      `\t\t\t\t\t\t<IMCodeInstances><IMDefault>${defCode}</IMDefault><IMDrag>${dragCode}</IMDrag></IMCodeInstances>`,
      `\t\t\t\t\t\t<DragMode>Default</DragMode>`,
      `\t\t\t\t\t\t<DragUseAnimLag>True</DragUseAnimLag>`,
      `\t\t\t\t\t\t<DragAxis>Any</DragAxis>`,
      `\t\t\t\t\t\t<DragScalar>0.025</DragScalar>`,
      `\t\t\t\t\t\t<DragFlagsLockable>LeftDrag+RightDrag+MiddleDrag</DragFlagsLockable>`,
      `\t\t\t\t\t</CallbackCode>`,
      `\t\t\t\t</MouseRect>`,
      `\t\t\t</Component>`
    );
  }
  lines.push("\t\t</Component>");
  const block = lines.join("\n");
  const idx = xml.lastIndexOf("</Behaviors>");
  if (idx < 0) throw new Error("TU154.xml: missing </Behaviors>");
  return xml.slice(0, idx) + block + "\n\t" + xml.slice(idx);
}
module.exports = {
  getAuxRawTextureSpec,
  injectAuxIntoExteriorGltf,
  injectAuxIntoExteriorXml,
};
