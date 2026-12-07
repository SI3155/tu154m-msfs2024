// Injects staged 3D Hobart GPU cart mesh, KTX2 textures, visibility and work emissive behaviors into TU154_LOD0.gltf/.bin and TU154.xml (GPL-3).
"use strict";
const fs = require("fs");
const path = require("path");
const GPU_STAGE = path.resolve(__dirname, "..", "stage", "gpu");
function getGpuRawTextureSpec() {
  return [
    { name: "TU154_GPU_HOBART_ALBD", role: "albedo", rawPath: path.join(GPU_STAGE, "TU154_GPU_HOBART_ALBD.raw") },
    { name: "TU154_GPU_HOBART_EMIS", role: "emissive", rawPath: path.join(GPU_STAGE, "TU154_GPU_HOBART_EMIS.raw") },
  ];
}
function injectGpuIntoExteriorGltf(gl, extBin) {
  const metaPath = path.join(GPU_STAGE, "gpu_mesh.json");
  const binPath = path.join(GPU_STAGE, "gpu_mesh.bin");
  if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
    throw new Error("Missing staged 3D GPU assets: run py -I port/msfs/tools/stage_gpu_3d.py first");
  }
  const m = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const gpuBin = fs.readFileSync(binPath);
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(extBin);
  const baseOff = out.length;
  out = pad(Buffer.concat([out, gpuBin]));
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
  const texAlbd = addTex("TU154_GPU_HOBART_ALBD");
  const texEmis = addTex("TU154_GPU_HOBART_EMIS");
  const matIdx = gl.materials.length;
  gl.materials.push({
    name: "TU154_GPU_HOBART_MAT",
    pbrMetallicRoughness: {
      baseColorFactor: [1.0, 1.0, 1.0, 1.0],
      metallicFactor: 0.15,
      roughnessFactor: 0.65,
      baseColorTexture: { index: texAlbd },
    },
    emissiveTexture: { index: texEmis },
    emissiveFactor: [1.0, 1.0, 1.0],
    extensions: { ASOBO_material_emissive: {} },
  });
  const vBvIdx = gl.bufferViews.length;
  gl.bufferViews.push({
    buffer: 0,
    byteOffset: baseOff + m.vByteOffset,
    byteLength: m.vByteLength,
    byteStride: 36,
    target: 34962,
    name: "EX_GPU_HOBART_VTX",
  });
  const iBvIdx = gl.bufferViews.length;
  gl.bufferViews.push({
    buffer: 0,
    byteOffset: baseOff + m.iByteOffset,
    byteLength: m.iByteLength,
    target: 34963,
    name: "EX_GPU_HOBART_IDX",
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
    name: "EX_GPU_HOBART",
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
    name: "EX_GPU_HOBART",
    mesh: meshIdx,
    extensions: { ASOBO_unique_id: { id: "EX_GPU_HOBART" } },
  });
  gl.scenes[gl.scene || 0].nodes.push(nodeIdx);
  gl.buffers[0].byteLength = out.length;
  gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_material_emissive", "ASOBO_unique_id", "MSFT_texture_dds"])].sort();
  return {
    bin: out,
    stats: { verts: m.vertexCount, tris: m.primitiveCount, addedBytes: out.length - extBin.length },
  };
}
function injectGpuIntoExteriorXml(xml) {
  const block = [
    '\t\t<Component ID="TU154_GPU_CART">',
    '\t\t\t<Component ID="EX_VIS_GPU_HOBART" Node="EX_GPU_HOBART">',
    "\t\t\t\t<Visibility><Parameter><Code>(L:1:TU_anim_gpu_present, number) 0.5 &gt;= (L:1:TU_anim_gpu_work, number) 0.001 &gt; or if{ 1 } els{ 0 }</Code></Parameter></Visibility>",
    "\t\t\t</Component>",
    '\t\t\t<Component ID="EX_EMIS_GPU_HOBART" Node="EX_GPU_HOBART">',
    "\t\t\t\t<Material><EmissiveFactor><Parameter><Code>(L:1:TU_anim_gpu_work, number) 0 max 1 min</Code></Parameter><OverrideBaseEmissive>True</OverrideBaseEmissive></EmissiveFactor></Material>",
    "\t\t\t</Component>",
    "\t\t</Component>",
  ].join("\n");
  const idx = xml.lastIndexOf("</Behaviors>");
  if (idx < 0) throw new Error("TU154.xml: missing </Behaviors>");
  return xml.slice(0, idx) + block + "\n\t" + xml.slice(idx);
}
module.exports = {
  getGpuRawTextureSpec,
  injectGpuIntoExteriorGltf,
  injectGpuIntoExteriorXml,
};
