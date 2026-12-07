// Injects staged 3D ground servicing vehicles (EX_FUEL_TANKER, EX_CATERING, EX_LADDER_1, EX_LADDER_2) into TU154_LOD0.gltf/.bin and TU154.xml (GPL-3).
"use strict";
const fs = require("fs");
const path = require("path");
const GND_STAGE = path.resolve(__dirname, "..", "stage", "ground");
function getGroundRawTextureSpec() {
  return [
    { name: "TU154_GROUND_VEH_ALBD", role: "albedo", rawPath: path.join(GND_STAGE, "TU154_GROUND_VEH_ALBD.raw") },
    { name: "TU154_GROUND_VEH_EMIS", role: "emissive", rawPath: path.join(GND_STAGE, "TU154_GROUND_VEH_EMIS.raw") },
  ];
}
function injectGroundIntoExteriorGltf(gl, extBin) {
  const metaPath = path.join(GND_STAGE, "ground_meshes.json");
  const binPath = path.join(GND_STAGE, "ground_meshes.bin");
  if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
    throw new Error("Missing staged 3D ground assets: run py -I port/msfs/tools/stage_ground_3d.py first");
  }
  const meshes = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const gndBin = fs.readFileSync(binPath);
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(extBin);
  const baseOff = out.length;
  out = pad(Buffer.concat([out, gndBin]));
  gl.images = gl.images || [];
  gl.textures = gl.textures || [];
  const addTex = (stem) => {
    const imgIdx = gl.images.length;
    gl.images.push({
      uri: `${stem}.PNG.KTX2`,
      name: `${stem}.png`,
      extras: "ASOBO_image_converted_meta",
    });
    const texIdx = gl.textures.length;
    gl.textures.push({
      extensions: { MSFT_texture_dds: { source: imgIdx } },
      sampler: 0,
    });
    return texIdx;
  };
  const texAlbd = addTex("TU154_GROUND_VEH_ALBD");
  const texEmis = addTex("TU154_GROUND_VEH_EMIS");
  const matIdx = gl.materials.length;
  gl.materials.push({
    name: "TU154_GROUND_VEH_MAT",
    pbrMetallicRoughness: {
      baseColorFactor: [1.0, 1.0, 1.0, 1.0],
      metallicFactor: 0.15,
      roughnessFactor: 0.65,
      baseColorTexture: { index: texAlbd },
    },
    emissiveTexture: { index: texEmis },
    emissiveFactor: [1.0, 1.0, 1.0],
    doubleSided: true,
    extensions: { ASOBO_material_emissive: {} },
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
    const nodeIdx = gl.nodes.length;
    gl.nodes.push({
      name: m.name,
      mesh: meshIdx,
      extensions: { ASOBO_unique_id: { id: m.name } },
    });
    gl.scenes[gl.scene || 0].nodes.push(nodeIdx);
    totalVerts += m.vertexCount;
    totalTris += m.primitiveCount;
  }
  gl.buffers[0].byteLength = out.length;
  gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_material_emissive", "ASOBO_unique_id", "MSFT_texture_dds"])].sort();
  return {
    bin: out,
    stats: { verts: totalVerts, tris: totalTris, meshes: meshes.length, addedBytes: out.length - extBin.length },
  };
}
function injectGroundIntoExteriorXml(xml) {
  const vehs = [
    ["EX_FUEL_TANKER", "TU_anim_fuel_tanker_call"],
    ["EX_CATERING", "TU_anim_catering_call"],
    ["EX_LADDER_1", "TU_anim_ladder_1_call"],
    ["EX_LADDER_2", "TU_anim_ladder_2_call"],
  ];
  const lines = ['\t\t<Component ID="TU154_GROUND_VEHICLES">'];
  for (const [node, lvar] of vehs) {
    lines.push(`\t\t\t<Component ID="${node.replace("EX_", "EX_VIS_")}" Node="${node}">`);
    lines.push(`\t\t\t\t<Visibility><Parameter><Code>(L:1:${lvar}, number) 0.5 &gt;= if{ 1 } els{ 0 }</Code></Parameter></Visibility>`);
    lines.push("\t\t\t</Component>");
    lines.push(`\t\t\t<Component ID="${node.replace("EX_", "EX_EMIS_")}" Node="${node}">`);
    lines.push("\t\t\t\t<Material><EmissiveFactor><Parameter><Code>(E:TIME OF DAY, enum) 1 != if{ 1 } els{ 0 }</Code></Parameter><OverrideBaseEmissive>True</OverrideBaseEmissive></EmissiveFactor></Material>");
    lines.push("\t\t\t</Component>");
  }
  lines.push("\t\t</Component>");
  const idx = xml.lastIndexOf("</Behaviors>");
  if (idx < 0) throw new Error("TU154.xml: missing </Behaviors>");
  return xml.slice(0, idx) + lines.join("\n") + "\n\t" + xml.slice(idx);
}
module.exports = {
  getGroundRawTextureSpec,
  injectGroundIntoExteriorGltf,
  injectGroundIntoExteriorXml,
};
