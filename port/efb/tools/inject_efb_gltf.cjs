// Injects staged dual-tablet 3D EFB meshes, materials, window animations, behavior XML, and VCockpit03/04 panel.cfg entries into the Tu-154M MSFS 2024 build (GPL-3).
"use strict";
const fs = require("fs");
const path = require("path");
const EFB_STAGE = path.resolve(__dirname, "..", "stage");
function injectEfbIntoInteriorGltf(gl, ckBin) {
  const metaPath = path.join(EFB_STAGE, "efb_meshes.json");
  const binPath = path.join(EFB_STAGE, "efb_meshes.bin");
  if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
    throw new Error("Missing staged 3D EFB assets: run py -I port/efb/tools/stage_efb_3d.py first");
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const efbBin = fs.readFileSync(binPath);
  // Pad existing ckBin to 4-byte boundary before appending EFB binary buffers
  const padLen = (4 - (ckBin.length % 4)) % 4;
  const baseOff = ckBin.length + padLen;
  const newBin = Buffer.concat([ckBin, Buffer.alloc(padLen), efbBin]);
  gl.buffers[0].byteLength = newBin.length;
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
  const texAlbd = addTex("TU154_EFB_ALBD");
  const texNorm = addTex("TU154_EFB_NORM");
  const texComp = addTex("TU154_EFB_COMP");
  const hitMatIdx = gl.materials.findIndex(m => m.name === "TU154_CK_HIT");
  if (hitMatIdx < 0) throw new Error("TU154_INTERIOR.gltf: missing TU154_CK_HIT material");
  const shellMatIdx = gl.materials.length;
  gl.materials.push({
    name: "TU154_EFB_SHELL",
    pbrMetallicRoughness: {
      baseColorFactor: [1.0, 1.0, 1.0, 1.0],
      metallicFactor: 1.0,
      roughnessFactor: 1.0,
      baseColorTexture: { index: texAlbd },
      metallicRoughnessTexture: { index: texComp },
    },
    normalTexture: { index: texNorm, scale: 1.0 },
    occlusionTexture: { index: texComp, strength: 1.0 },
  });
  // MSFS 2024 Version 2 behavior requires base emissiveFactor = 1000 (scaled by day/night law in XML); factor 1 renders pitch black in daylight.
  const makeScreenMat = (name) => {
    const idx = gl.materials.length;
    gl.materials.push({
      name,
      emissiveFactor: [1000, 1000, 1000],
      pbrMetallicRoughness: { roughnessFactor: 0.0 },
      extensions: { ASOBO_material_emissive: {} },
    });
    return idx;
  };
  const scrLMatIdx = makeScreenMat("$TU154_EFB_L");
  const scrRMatIdx = makeScreenMat("$TU154_EFB_R");
  const matLookup = {
    TU154_EFB_SHELL: shellMatIdx,
    TU154_EFB_L: scrLMatIdx,
    TU154_EFB_R: scrRMatIdx,
    TU154_CK_HIT: hitMatIdx,
  };
  const sceneNodes = gl.scenes[gl.scene || 0].nodes;
  const winParentIdx = {};
  for (const [side, animName] of [["L", "CK_anim_cockpit_window_left"], ["R", "CK_anim_cockpit_window_right"]]) {
    const nm = `TU154_EFB_WIN_${side}`;
    const nIdx = gl.nodes.length;
    gl.nodes.push({
      name: nm,
      translation: [0.0, 0.0, 0.0],
      rotation: [0.0, 0.0, 0.0, 1.0],
      children: [],
      extensions: { ASOBO_unique_id: { id: nm } },
    });
    sceneNodes.push(nIdx);
    winParentIdx[nm] = nIdx;
    // Bind directly to existing cockpit window animation's samplers 0 (rotation) & 1 (translation)
    const anim = (gl.animations || []).find(a => a.name === animName);
    if (!anim) throw new Error(`TU154_INTERIOR.gltf: missing window animation ${animName}`);
    const chRot = anim.channels.find(c => c.target && c.target.path === "rotation");
    const chTr = anim.channels.find(c => c.target && c.target.path === "translation");
    if (!chRot || !chTr) throw new Error(`${animName}: missing rotation/translation sampler`);
    anim.channels.push({ sampler: chRot.sampler, target: { node: nIdx, path: "rotation" } });
    anim.channels.push({ sampler: chTr.sampler, target: { node: nIdx, path: "translation" } });
  }
  const addedNodes = [];
  for (const [name, m] of Object.entries(meta.meshes)) {
    const vBvIdx = gl.bufferViews.length;
    gl.bufferViews.push({
      buffer: 0,
      byteOffset: baseOff + m.vByteOffset,
      byteLength: m.vByteLength,
      byteStride: 36,
      target: 34962,
      name: `${name}_VTX`,
    });
    const iBvIdx = gl.bufferViews.length;
    gl.bufferViews.push({
      buffer: 0,
      byteOffset: baseOff + m.iByteOffset,
      byteLength: m.iByteLength,
      target: 34963,
      name: `${name}_IDX`,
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
      name,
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
        material: matLookup[m.material],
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
      name,
      mesh: meshIdx,
      extensions: { ASOBO_unique_id: { id: name } },
    });
    if (m.parent && winParentIdx[m.parent] !== undefined) {
      gl.nodes[winParentIdx[m.parent]].children.push(nodeIdx);
    } else {
      sceneNodes.push(nodeIdx);
    }
    addedNodes.push(name);
  }
  const winBoxFixes = {
    CKD_PN_19347: { translation: [0.955, -1.375, 21.155], scale: [0.35, 0.28, 0.30] },
    CKD_PN_19355: { translation: [-0.955, -1.375, 21.155], scale: [0.35, 0.28, 0.30] },
  };
  for (const n of gl.nodes) {
    const fix = winBoxFixes[n.name];
    if (fix) {
      n.translation = fix.translation;
      n.scale = fix.scale;
    }
  }
  gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_material_emissive", "ASOBO_material_invisible", "ASOBO_unique_id", "MSFT_texture_dds"])].sort();
  return {
    bin: newBin,
    stats: {
      meshes: addedNodes.length,
      addedBytes: newBin.length - ckBin.length,
      fit: meta.fit,
    },
  };
}
function mouseClickXml(id, node, tooltip, rpnAction) {
  return [
    `\t\t\t<Component ID="${id}" Node="${node}">`,
    `\t\t\t\t<MouseRect>`,
    `\t\t\t\t\t<IMCursorsInstances><IMDefault><Cursor>Hand</Cursor></IMDefault><IMDrag><Cursor>Hand</Cursor></IMDrag></IMCursorsInstances>`,
    `\t\t\t\t\t<IMMouseFlagsInstances><IMDefault>LeftSingle+LeftRelease+Lock+Unlock+Leave</IMDefault><IMDrag>Lock</IMDrag></IMMouseFlagsInstances>`,
    `\t\t\t\t\t<IMTooltipsInstances><IMDefault><TooltipID>${tooltip}</TooltipID></IMDefault><IMDrag><TooltipEntries Disabled="False"><TTTitle RPN="True">'${tooltip}'</TTTitle></TooltipEntries></IMDrag></IMTooltipsInstances>`,
    `\t\t\t\t\t<Lock>False</Lock>`,
    `\t\t\t\t\t<LockFlagsTemporary>LeftSingle</LockFlagsTemporary>`,
    `\t\t\t\t\t<CallbackCode>`,
    `\t\t\t\t\t\t<IMCodeInstances><IMDefault>(M:Event) 'LeftRelease' scmi 0 == (M:Event) 'Unlock' scmi 0 == or (M:Event) 'Leave' scmi 0 == or if{ 0 (&gt;O:EFB_DN) quit } (M:Event) 'LeftSingle' scmi 0 == (M:Event) 'Lock' scmi 0 == or if{ (O:EFB_DN) ! if{ 1 (&gt;O:EFB_DN) ${rpnAction} } quit }</IMDefault><IMDrag>(M:Event) 'Lock' scmi 0 == if{ ${rpnAction} quit }</IMDrag></IMCodeInstances>`,
    `\t\t\t\t\t\t<DragMode>Default</DragMode>`,
    `\t\t\t\t\t\t<DragUseAnimLag>True</DragUseAnimLag>`,
    `\t\t\t\t\t\t<DragAxis>Any</DragAxis>`,
    `\t\t\t\t\t\t<DragScalar>0.025</DragScalar>`,
    `\t\t\t\t\t\t<DragFlagsLockable>LeftDrag+RightDrag+MiddleDrag</DragFlagsLockable>`,
    `\t\t\t\t\t</CallbackCode>`,
    `\t\t\t\t</MouseRect>`,
    `\t\t\t</Component>`,
  ].join("\n");
}
function injectEfbIntoInteriorXml(xml) {
  const parts = [`\t\t<Component ID="TU154_EFB_BEHAVIORS">`];
  for (const [side, label] of [["L", "Captain"], ["R", "First Officer"]]) {
    const mountedCode = `(L:1:TU_efb_stowed_${side}, number) 0.5 &lt;`;
    const stowedCode = `(L:1:TU_efb_stowed_${side}, number) 0.5 &gt;=`;
    const cableCode = `(L:1:TU_efb_stowed_${side}, number) 0.5 &lt; (L:1:TU_efb_cable_${side}, number) 0.5 &gt; and`;
    // Day/night VCockpit emissive law (matches TU154_PANEL in build.cjs)
    const emisCode = "(A:GLASSCOCKPIT AUTOMATIC BRIGHTNESS, percent over 100) s0 0.8 r - 0.6 / 0 max 1 min 4 * 5 r - l0 * " +
      "(L:1:TU154_EMIS_GAIN_SCR, number) d 0 == if{ p 1 } *";
    // Visibility of mounted tablet shell, power button, stow button
    for (const node of [`TU154_EFB_BODY_${side}`, `TU154_EFB_PWR_${side}`, `TU154_EFB_STOWBTN_${side}`]) {
      parts.push(
        `\t\t\t<Component ID="EFBV_${node}" Node="${node}">`,
        `\t\t\t\t<Visibility><Parameter><Code>${mountedCode}</Code></Parameter></Visibility>`,
        `\t\t\t</Component>`
      );
    }
    // VCockpit screen: visibility + day/night emissive brightness law
    parts.push(
      `\t\t\t<Component ID="EFBV_TU154_EFB_SCR_${side}" Node="TU154_EFB_SCR_${side}">`,
      `\t\t\t\t<Visibility><Parameter><Code>${mountedCode}</Code></Parameter></Visibility>`,
      `\t\t\t\t<Material><EmissiveFactor><Parameter><Code>${emisCode}</Code></Parameter></EmissiveFactor></Material>`,
      `\t\t\t</Component>`
    );
    // Visibility of power cable (mounted + cable enabled)
    parts.push(
      `\t\t\t<Component ID="EFBV_TU154_EFB_CABLE_${side}" Node="TU154_EFB_CABLE_${side}">`,
      `\t\t\t\t<Visibility><Parameter><Code>${cableCode}</Code></Parameter></Visibility>`,
      `\t\t\t</Component>`
    );
    // Visibility of stowed-in-bag tablet
    parts.push(
      `\t\t\t<Component ID="EFBV_TU154_EFB_STOW_${side}" Node="TU154_EFB_STOW_${side}">`,
      `\t\t\t\t<Visibility><Parameter><Code>${stowedCode}</Code></Parameter></Visibility>`,
      `\t\t\t</Component>`
    );
    // Clickspots: Power button, Bezel Stow button, and Stowed Bag Mount
    parts.push(
      mouseClickXml(
        `EFBI_PWR_${side}`,
        `TU154_EFB_PWR_${side}`,
        `EFB ${label} Power`,
        `(L:1:TU_efb_pwr_seq_${side}, number) 1 + (&gt;L:1:TU_efb_pwr_seq_${side}, number)`
      ),
      mouseClickXml(
        `EFBI_STOW_${side}`,
        `TU154_EFB_STOWBTN_${side}`,
        `Stow ${label} EFB`,
        `1 (&gt;L:1:TU_efb_stowed_${side}, number)`
      ),
      mouseClickXml(
        `EFBI_MOUNT_${side}`,
        `TU154_EFB_STOW_${side}`,
        `Mount ${label} EFB`,
        `0 (&gt;L:1:TU_efb_stowed_${side}, number)`
      )
    );
  }
  parts.push(`\t\t</Component>`);
  const end = xml.lastIndexOf("</Behaviors>");
  if (end < 0) throw new Error("TU154_INTERIOR.xml: missing </Behaviors>");
  return xml.slice(0, end) + parts.join("\n") + "\n\t" + xml.slice(end);
}
function writeEfbPanelCfg(panelDir) {
  fs.appendFileSync(
    path.join(panelDir, "panel.cfg"),
    [
      "",
      "[VCockpit03]",
      "size_mm = 1152,768",
      "pixel_size = 1152,768",
      "texture = $TU154_EFB_L",
      "background_color = 0,0,0",
      "htmlgauge00 = TU154/EFB/TU154_EFB.html?Index=1, 0, 0, 1152, 768",
      "",
      "[VCockpit04]",
      "size_mm = 1152,768",
      "pixel_size = 1152,768",
      "texture = $TU154_EFB_R",
      "background_color = 0,0,0",
      "htmlgauge00 = TU154/EFB/TU154_EFB.html?Index=2, 0, 0, 1152, 768",
      "",
    ].join("\n")
  );
}
function getEfbRawTextureSpec() {
  const metaPath = path.join(EFB_STAGE, "efb_meshes.json");
  if (!fs.existsSync(metaPath)) return [];
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  return Object.entries(meta.textures || {}).map(([name, [role]]) => ({
    name,
    role,
    rawPath: path.join(EFB_STAGE, `${name}.raw`),
  }));
}
module.exports = {
  injectEfbIntoInteriorGltf,
  injectEfbIntoInteriorXml,
  writeEfbPanelCfg,
  getEfbRawTextureSpec,
};
