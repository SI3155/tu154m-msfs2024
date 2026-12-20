// Injects dedicated exterior bare-metal PBR OMR COMP maps into TU154_LOD0.gltf at build time so liveries overriding TU154_*_NML_COMP preserve bare-metal shading.
"use strict";
const fs = require("fs");
const path = require("path");
const PBR_STAGE = path.resolve(__dirname, "..", "stage", "exterior_pbr");
const MATERIAL_SPECS = [
  { name: "TU_FUSELAGE", stem: "TU154_EXT_PBR_FUSELAGE_COMP" },
  { name: "TU_WINGS",    stem: "TU154_EXT_PBR_WINGS_COMP" },
  { name: "TU_ENGINES",  stem: "TU154_EXT_PBR_ENGINES_COMP" },
  { name: "TU_GEARS",    stem: "TU154_EXT_PBR_GEARS_COMP" },
];
function getExteriorPbrRawTextureSpec() {
  const specs = [];
  const mfPath = path.join(PBR_STAGE, "manifest.json");
  if (fs.existsSync(mfPath)) {
    const mf = JSON.parse(fs.readFileSync(mfPath, "utf8"));
    for (const t of (mf.textures || [])) {
      specs.push({ name: t.name, role: t.role, rawPath: path.join(PBR_STAGE, t.raw) });
    }
  }
  return specs;
}
function injectExteriorPbr(gl) {
  const mfPath = path.join(PBR_STAGE, "manifest.json");
  if (!fs.existsSync(mfPath)) {
    return { applied: 0, skipped: true };
  }
  gl.images = gl.images || [];
  gl.textures = gl.textures || [];
  const texCache = new Map();
  const addTex = (stem) => {
    if (texCache.has(stem)) return texCache.get(stem);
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
    texCache.set(stem, texIdx);
    return texIdx;
  };
  let applied = 0;
  for (const spec of MATERIAL_SPECS) {
    const m = gl.materials.find(x => x.name === spec.name);
    if (!m) continue;
    const texComp = addTex(spec.stem);
    m.pbrMetallicRoughness = Object.assign({}, m.pbrMetallicRoughness, {
      metallicFactor: 1.0,
      roughnessFactor: 1.0,
      metallicRoughnessTexture: { index: texComp },
    });
    m.occlusionTexture = { index: texComp, strength: 1.0 };
    applied++;
  }
  return { applied, texturesAdded: texCache.size };
}
module.exports = {
  injectExteriorPbr,
  getExteriorPbrRawTextureSpec,
};
