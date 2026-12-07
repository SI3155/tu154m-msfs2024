// Injects full-cockpit realistic PBR (DirectX normal + OMR comp) and restrained aviation enamel / vinyl micro-detail maps into TU154_INTERIOR.gltf at build time (GPL-3).
"use strict";
const fs = require("fs");
const path = require("path");
const PBR_STAGE = path.resolve(__dirname, "..", "stage", "cockpit_pbr");
const HI_STAGE = path.resolve(__dirname, "..", "stage", "cockpit_hi");
const MATERIAL_SPECS = [
  // Primary instruments & gauges: clean anti-glare faces (no painted grain detail map)
  {
    names: ["TU_CK_COCKPIT_1", "TU_CK_COCKPIT_1_RUS"],
    stem: "TU154_CK_PBR_COCKPIT_1",
    normalScale: 0.38,
    detail: null,
  },
  // Painted metal instrument & control panels: subtle ultra-fine aviation enamel micro-grain
  {
    names: ["TU_CK_COCKPIT_FRONT_PANEL", "TU_CK_COCKPIT_FRONT_PANEL_RUS"],
    stem: "TU154_CK_PBR_FRONT_PANEL",
    normalScale: 0.52,
    detail: { kind: "enamel", uvScale: 10.0, normalScale: 0.12 },
  },
  {
    names: ["TU_CK_COCKPIT_CENTER_PANEL", "TU_CK_COCKPIT_CENTER_PANEL_RUS"],
    stem: "TU154_CK_PBR_CENTER_PANEL",
    normalScale: 0.52,
    detail: { kind: "enamel", uvScale: 10.0, normalScale: 0.12 },
  },
  {
    names: ["TU_CK_COCKPIT_ENG_PANEL", "TU_CK_COCKPIT_ENG_PANEL_RUS"],
    stem: "TU154_CK_PBR_ENG_PANEL",
    normalScale: 0.52,
    detail: { kind: "enamel", uvScale: 14.0, normalScale: 0.11 },
  },
  {
    names: ["TU_CK_COCKPIT_SIDE_PANEL", "TU_CK_COCKPIT_SIDE_PANEL_RUS"],
    stem: "TU154_CK_PBR_SIDE_PANEL",
    normalScale: 0.48,
    detail: { kind: "enamel", uvScale: 10.0, normalScale: 0.11 },
  },
  {
    names: ["TU_CK_AZS_PANEL"],
    stem: "TU154_CK_PBR_AZS_PANEL",
    normalScale: 0.48,
    detail: { kind: "enamel", uvScale: 10.0, normalScale: 0.11 },
  },
  // Cockpit ceiling & bulkhead liner: de-embossed albedo + fine realistic soft leatherette detail map
  {
    names: ["TU_CK_COCKPIT_2"],
    stem: "TU154_CK_PBR_COCKPIT_2",
    normalScale: 0.35,
    detail: { kind: "vinyl", uvScale: 32.0, normalScale: 0.12 },
  },
  // Mechanical details, lamps, frames, seats, floor: clean PBR without grain overlay
  {
    names: ["TU_CK_COCKPIT_DETAILS"],
    stem: "TU154_CK_PBR_DETAILS",
    normalScale: 0.48,
    detail: null,
  },
  {
    names: ["TU_CK_COCKPIT_LAMPS", "TU_CK_COCKPIT_LAMPS_RUS"],
    stem: "TU154_CK_PBR_LAMPS",
    normalScale: 0.36,
    detail: null,
  },
  {
    names: ["TU_CK_COCKPIT_WINDOWS", "TU_CK_COCKPIT_WINDOWS_RUS"],
    stem: "TU154_CK_PBR_WINDOWS",
    normalScale: 0.36,
    detail: null,
  },
  {
    names: ["TU_CK_COCKPIT_CHAIRS"],
    stem: "TU154_CK_PBR_CHAIRS",
    normalScale: 0.42,
    detail: null,
  },
  {
    names: ["TU_CK_FLOOR"],
    stem: "TU154_CK_PBR_FLOOR",
    normalScale: 0.65,
    detail: null,
  },
];
// Secondary small dial sheets & secondary cabin trim: scalar roughness tuning (zero extra texture bytes)
const SCALAR_TWEAKS = [
  { names: ["TU_CK_VM15_SCALE", "TU_CK_SARD_SCALES", "TU_CK_TKS_SCALE", "TU_CK_TKS_SCALE_RUS", "TU_CK_SRD_PANEL", "TU_CK_SRD_PANEL_RUS"], rough: 0.64, metal: 0.02 },
  { names: ["TU_CK_SALON2"], rough: 0.72, metal: 0.02 },
];
function getCockpitPbrRawTextureSpec() {
  const specs = [];
  const mfPath = path.join(PBR_STAGE, "manifest.json");
  if (fs.existsSync(mfPath)) {
    const mf = JSON.parse(fs.readFileSync(mfPath, "utf8"));
    for (const t of [...(mf.textures || []), ...(mf.overrides || [])]) {
      specs.push({ name: t.name, role: t.role, rawPath: path.join(PBR_STAGE, t.raw) });
    }
  }
  const hiPath = path.join(HI_STAGE, "manifest.json");
  if (fs.existsSync(hiPath)) {
    const hi = JSON.parse(fs.readFileSync(hiPath, "utf8"));
    for (const t of (hi.overrides || [])) {
      specs.push({ name: t.name, role: t.role, rawPath: path.join(HI_STAGE, t.raw) });
    }
  }
  return specs;
}
function injectCockpitPbr(gl) {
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
  const detailTex = {
    enamel: {
      norm: addTex("TU154_CK_DETAIL_ENAMEL_NORM"),
      comp: addTex("TU154_CK_DETAIL_ENAMEL_COMP"),
    },
    vinyl: {
      norm: addTex("TU154_CK_DETAIL_VINYL_NORM"),
      comp: addTex("TU154_CK_DETAIL_VINYL_COMP"),
    },
  };
  let applied = 0;
  let detailApplied = 0;
  let scalarTweaked = 0;
  for (const spec of MATERIAL_SPECS) {
    const texNorm = addTex(`${spec.stem}_NORM`);
    const texComp = addTex(`${spec.stem}_COMP`);
    for (const matName of spec.names) {
      const m = gl.materials.find(x => x.name === matName);
      if (!m) continue;
      m.pbrMetallicRoughness = Object.assign({}, m.pbrMetallicRoughness, {
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
        metallicRoughnessTexture: { index: texComp },
      });
      m.normalTexture = { index: texNorm, scale: spec.normalScale };
      m.occlusionTexture = { index: texComp, strength: 1.0 };
      applied++;
      if (spec.detail) {
        const dt = detailTex[spec.detail.kind];
        m.extensions = Object.assign({}, m.extensions, {
          ASOBO_material_detail_map: {
            UVScale: spec.detail.uvScale,
            detailNormalTexture: { index: dt.norm, scale: spec.detail.normalScale },
            detailMetalRoughAOTexture: { index: dt.comp },
          },
        });
        detailApplied++;
      }
    }
  }
  for (const st of SCALAR_TWEAKS) {
    for (const matName of st.names) {
      const m = gl.materials.find(x => x.name === matName);
      if (!m) continue;
      m.pbrMetallicRoughness = Object.assign({}, m.pbrMetallicRoughness, {
        roughnessFactor: st.rough,
        metallicFactor: st.metal,
      });
      scalarTweaked++;
    }
  }
  if (detailApplied > 0) {
    gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_material_detail_map"])].sort();
  }
  return { applied, detailApplied, scalarTweaked, texturesAdded: texCache.size };
}
module.exports = {
  injectCockpitPbr,
  getCockpitPbrRawTextureSpec,
};
