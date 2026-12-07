"use strict";
const fs = require("fs");
const path = require("path");
const MCP_STAGE = path.resolve(__dirname, "..", "stage", "mcp");
function quatAxisAngle(axis, rad) {
  const l = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const s = Math.sin(rad * 0.5) / l;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(rad * 0.5)];
}
function injectMcpIntoInteriorGltf(gl, ckBin) {
  const metaPath = path.join(MCP_STAGE, "mcp_meshes.json");
  const binPath = path.join(MCP_STAGE, "mcp_meshes.bin");
  if (!fs.existsSync(metaPath) || !fs.existsSync(binPath)) {
    throw new Error("Missing staged 3D MCP assets: run py -I port/msfs/tools/stage_mcp_3d.py first");
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const mcpBin = fs.readFileSync(binPath);
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(ckBin);
  const baseOff = out.length;
  out = pad(Buffer.concat([out, mcpBin]));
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
  const texAlbd = addTex("TU154_MCP_ALBD");
  const texNorm = addTex("TU154_MCP_NORM");
  const texComp = addTex("TU154_MCP_COMP");
  const texEmis = addTex("TU154_MCP_EMIS");
  const bodyMatIdx = gl.materials.length;
  gl.materials.push({
    name: "TU154_MCP_BODY_MAT",
    pbrMetallicRoughness: {
      baseColorFactor: [1.0, 1.0, 1.0, 1.0],
      metallicFactor: 1.0,
      roughnessFactor: 1.0,
      baseColorTexture: { index: texAlbd },
      metallicRoughnessTexture: { index: texComp },
    },
    normalTexture: { index: texNorm, scale: 1.0 },
    occlusionTexture: { index: texComp, strength: 1.0 },
    emissiveTexture: { index: texEmis },
    emissiveFactor: [1000, 1000, 1000],
    extensions: { ASOBO_material_emissive: {} },
  });
  const ledMatIdx = gl.materials.length;
  gl.materials.push({
    name: "TU154_MCP_LED_MAT",
    pbrMetallicRoughness: {
      baseColorFactor: [1.0, 1.0, 1.0, 1.0],
      metallicFactor: 1.0,
      roughnessFactor: 1.0,
      baseColorTexture: { index: texAlbd },
      metallicRoughnessTexture: { index: texComp },
    },
    emissiveTexture: { index: texEmis },
    emissiveFactor: [1000, 1000, 1000],
    extensions: { ASOBO_material_emissive: {} },
  });
  const scrMatIdx = gl.materials.length;
  gl.materials.push({
    name: "$TU154_MCP_SCR",
    emissiveFactor: [1000, 1000, 1000],
    pbrMetallicRoughness: { roughnessFactor: 0.04 },
    extensions: { ASOBO_material_emissive: {} },
  });
  const matLookup = {
    TU154_MCP_BODY_MAT: bodyMatIdx,
    TU154_MCP_LED_MAT: ledMatIdx,
    "$TU154_MCP_SCR": scrMatIdx,
  };
  const sceneNodes = gl.scenes[gl.scene || 0].nodes;
  const nodeIdxByName = {};
  const deferredChildren = [];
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
    const nodeObj = {
      name,
      mesh: meshIdx,
      extensions: { ASOBO_unique_id: { id: name } },
    };
    const piv = m.pivot || [0, 0, 0];
    if (!m.parent && (piv[0] !== 0 || piv[1] !== 0 || piv[2] !== 0)) {
      nodeObj.translation = piv.slice();
    }
    const nIdx = gl.nodes.length;
    gl.nodes.push(nodeObj);
    nodeIdxByName[name] = nIdx;
    if (m.parent) {
      deferredChildren.push([m.parent, nIdx]);
    } else {
      sceneNodes.push(nIdx);
    }
  }
  for (const [parentName, childIdx] of deferredChildren) {
    const pIdx = nodeIdxByName[parentName];
    if (pIdx === undefined) throw new Error(`injectMcpIntoInteriorGltf: missing parent ${parentName}`);
    const pNode = gl.nodes[pIdx];
    (pNode.children = pNode.children || []).push(childIdx);
  }
  const addF32 = (arr, type, minMax) => {
    const b = Buffer.alloc(arr.length * 4);
    for (let i = 0; i < arr.length; i++) b.writeFloatLE(arr[i], i * 4);
    const bv = gl.bufferViews.push({ buffer: 0, byteOffset: out.length, byteLength: b.length }) - 1;
    out = pad(Buffer.concat([out, b]));
    const comps = type === "SCALAR" ? 1 : (type === "VEC3" ? 3 : 4);
    const acc = { bufferView: bv, componentType: 5126, count: arr.length / comps, type };
    if (minMax) { acc.min = minMax[0]; acc.max = minMax[1]; }
    return gl.accessors.push(acc) - 1;
  };
  gl.animations = gl.animations || [];
  const tRotAcc = addF32([0.0, 0.25, 0.5, 0.75, 1.0], "SCALAR", [[0.0], [1.0]]);
  const tBtnAcc = addF32([0.0, 1.0], "SCALAR", [[0.0], [1.0]]);
  const angRad = (meta.placement.tiltDeg * Math.PI) / 180.0;
  // Inward press direction (toward +Z_local = [0, -sin(tilt), +cos(tilt)])
  const pressVec = [0, -Math.sin(angRad) * 0.0012, Math.cos(angRad) * 0.0012];
  for (const [name, m] of Object.entries(meta.meshes)) {
    const ni = nodeIdxByName[name];
    if (m.animKind === "knob" || m.animKind === "wheel") {
      const qs = [0, 0.5 * Math.PI, Math.PI, 1.5 * Math.PI, 2.0 * Math.PI].flatMap(r => quatAxisAngle(m.axis, r));
      const qAcc = addF32(qs, "VEC4");
      gl.animations.push({
        name: `TU154_ANIM_${name}`,
        channels: [{ sampler: 0, target: { node: ni, path: "rotation" } }],
        samplers: [{ input: tRotAcc, interpolation: "LINEAR", output: qAcc }],
      });
    } else if (m.animKind === "btn") {
      const p0 = m.pivot || [0, 0, 0];
      const p1 = [p0[0] + pressVec[0], p0[1] + pressVec[1], p0[2] + pressVec[2]];
      const trAcc = addF32([...p0, ...p1], "VEC3", [
        [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.min(p0[2], p1[2])],
        [Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1]), Math.max(p0[2], p1[2])],
      ]);
      gl.animations.push({
        name: `TU154_ANIM_${name}`,
        channels: [{ sampler: 0, target: { node: ni, path: "translation" } }],
        samplers: [{ input: tBtnAcc, interpolation: "LINEAR", output: trAcc }],
      });
    }
  }
  gl.buffers[0].byteLength = out.length;
  gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_material_emissive", "ASOBO_unique_id", "MSFT_texture_dds"])].sort();
  return {
    bin: out,
    stats: {
      meshes: Object.keys(meta.meshes).length,
      addedBytes: out.length - ckBin.length,
    },
  };
}
// MCP rotary encoder interaction tuning
const WHEEL_ACCEL_WINDOW = 0.2;
const WHEEL_ACCEL_MAX = 4;
const HOLD_DELAY = 0.35;
const HOLD_REPEAT = 0.12;
const HOLD_RAMP_RATE = 1.4;
const DRAG_STEP_MOUSE = 0.012;
const DRAG_STEP_GAMEPAD = 0.0003;
function wheelStepCode(ctrlId, dir, allowAccel) {
  const stepVar = `L:1:TU_mcp_step_${ctrlId}, number`;
  const angVar = `L:TU_MCP_ANG_${ctrlId}`;
  if (!allowAccel) {
    const stepOp = dir > 0 ? "1 +" : "1 -";
    const angOp = dir > 0 ? "15 +" : "345 +";
    return (
      `(${stepVar}) ${stepOp} (&gt;${stepVar}) ` +
      `(${angVar}) ${angOp} 360 % (&gt;${angVar})`
    );
  }
  const stepOp = dir > 0 ? "l7 +" : "l7 -";
  const angOp = dir > 0 ? "15 l7 * +" : "15 l7 * - 360 +";
  return (
    `(E:ABSOLUTE TIME, seconds) s5 (O:CK_WT) - ${WHEEL_ACCEL_WINDOW} &lt; (O:CK_WD) ${dir} == and if{ (O:CK_WN) 1 + ${WHEEL_ACCEL_MAX} min } els{ 1 } ` +
    `s7 (&gt;O:CK_WN) l5 (&gt;O:CK_WT) ${dir} (&gt;O:CK_WD) ` +
    `(${stepVar}) ${stepOp} (&gt;${stepVar}) (${angVar}) ${angOp} 360 % (&gt;${angVar})`
  );
}
function btnMouseRect(id, node, tooltip, ctrlId, extraWheel) {
  const prs = `L:TU_MCP_PRS_${ctrlId}`;
  const btnVar = `L:1:TU_mcp_btn_${ctrlId}, number`;
  const flagsDef = extraWheel
    ? "LeftSingle+LeftRelease+Lock+Unlock+Leave+WheelUp+WheelDown"
    : "LeftSingle+LeftRelease+Lock+Unlock+Leave";
  const flagsDrag = extraWheel ? "Lock+WheelUp+WheelDown" : "Lock";
  const wheelCode = extraWheel
    ? ` (M:Event) 'WheelUp' scmi 0 == if{ ${wheelStepCode(extraWheel, 1, true)} quit } ` +
      `(M:Event) 'WheelDown' scmi 0 == if{ ${wheelStepCode(extraWheel, -1, true)} quit }`
    : "";
  const codeDef =
    `(M:Event) 'LeftRelease' scmi 0 == (M:Event) 'Unlock' scmi 0 == or (M:Event) 'Leave' scmi 0 == or if{ 0 (&gt;${prs}) 0 (&gt;O:MCP_DN) quit } ` +
    `(M:Event) 'LeftSingle' scmi 0 == (M:Event) 'Lock' scmi 0 == or if{ (O:MCP_DN) ! if{ 1 (&gt;O:MCP_DN) 1 (&gt;${prs}) (${btnVar}) 1 + (&gt;${btnVar}) } quit }` +
    wheelCode;
  const codeDrag = `(M:Event) 'Lock' scmi 0 == if{ (${btnVar}) 1 + (&gt;${btnVar}) quit }` + wheelCode;
  return [
    `\t\t\t<Component ID="${id}" Node="${node}">`,
    `\t\t\t\t<MouseRect>`,
    `\t\t\t\t\t<IMCursorsInstances><IMDefault><Cursor>Hand</Cursor></IMDefault><IMDrag><Cursor>Hand</Cursor></IMDrag></IMCursorsInstances>`,
    `\t\t\t\t\t<IMMouseFlagsInstances><IMDefault>${flagsDef}</IMDefault><IMDrag>${flagsDrag}</IMDrag></IMMouseFlagsInstances>`,
    `\t\t\t\t\t<IMTooltipsInstances><IMDefault><TooltipID>${tooltip}</TooltipID></IMDefault><IMDrag><TooltipEntries Disabled="False"><TTTitle RPN="True">'${tooltip}'</TTTitle></TooltipEntries></IMDrag></IMTooltipsInstances>`,
    `\t\t\t\t\t<Lock>False</Lock>`,
    `\t\t\t\t\t<LockFlagsTemporary>LeftSingle</LockFlagsTemporary>`,
    `\t\t\t\t\t<CallbackCode>`,
    `\t\t\t\t\t\t<IMCodeInstances><IMDefault>${codeDef}</IMDefault><IMDrag>${codeDrag}</IMDrag></IMCodeInstances>`,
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
function rotaryMouseRect(id, node, tooltip, ctrlId, pushBtnId, isVertical) {
  const stepVar = `L:1:TU_mcp_step_${ctrlId}, number`;
  const angVar = `L:TU_MCP_ANG_${ctrlId}`;
  const allowAccel = ctrlId !== "vs";
  const rel = isVertical ? "(M:RelativeY)" : "(M:RelativeX)";
  const rightFlags = pushBtnId ? "+RightSingle+RightRelease" : "";
  const flagsDef = "LeftSingle+LeftRelease+Lock+Unlock+Leave+WheelUp+WheelDown" + rightFlags;
  const flagsDrag = "Lock+Unlock+LeftDrag+WheelUp+WheelDown" + rightFlags;
  const cursorsDef = isVertical
    ? "<CursorUp>UpArrow</CursorUp><CursorDown>DownArrow</CursorDown><Cursor>Dynamic</Cursor>"
    : "<CursorLeft>TurnLeft</CursorLeft><CursorRight>TurnRight</CursorRight><Cursor>Dynamic</Cursor>";
  const rightRelDef = pushBtnId ? `(M:Event) 'RightRelease' scmi 0 == if{ 0 (&gt;O:CK_RB) quit } ` : "";
  const rightSglCode = pushBtnId
    ? ` (M:Event) 'RightSingle' scmi 0 == if{ (O:CK_RB) 0 == if{ 1 (&gt;O:CK_RB) (L:1:TU_mcp_btn_${pushBtnId}, number) 1 + (&gt;L:1:TU_mcp_btn_${pushBtnId}, number) } quit }`
    : "";
  const codeDef =
    rightRelDef +
    `(M:Event) 'LeftRelease' scmi 0 == (M:Event) 'Unlock' scmi 0 == or (M:Event) 'Leave' scmi 0 == or if{ (O:CK_DN) if{ 0 (&gt;O:CK_DN) 0 (&gt;O:CK_HOLD) } quit } ` +
    `(M:Event) 'WheelUp' scmi 0 == if{ ${wheelStepCode(ctrlId, 1, allowAccel)} quit } ` +
    `(M:Event) 'WheelDown' scmi 0 == if{ ${wheelStepCode(ctrlId, -1, allowAccel)} quit } ` +
    `(M:Event) 'LeftSingle' scmi 0 == (M:Event) 'Lock' scmi 0 == or if{ (O:CK_DN) ! if{ 1 (&gt;O:CK_DN) ${rel} 0 &gt; if{ 1 } els{ -1 } (&gt;O:CK_HOLD) (${stepVar}) (O:CK_HOLD) + (&gt;${stepVar}) (${angVar}) 15 (O:CK_HOLD) * + 360 + 360 % (&gt;${angVar}) (E:SIMULATION TIME, seconds) d (&gt;O:CK_T0) ${HOLD_DELAY} + (&gt;O:CK_T) } quit }` +
    rightSglCode;
  const dragInc = `(${stepVar}) 1 + (&gt;${stepVar}) (${angVar}) 15 + 360 % (&gt;${angVar})`;
  const dragDec = `(${stepVar}) 1 - (&gt;${stepVar}) (${angVar}) 345 + 360 % (&gt;${angVar})`;
  const codeDrag =
    rightRelDef +
    `(M:Event) 'Unlock' scmi 0 == if{ 0 (&gt;O:CK_DN) 0 (&gt;O:CK_HOLD) quit } ` +
    `(M:Event) 'Lock' scmi 0 == if{ ${rel} (&gt;O:CK_M0) quit } ` +
    `(M:Event) 'WheelUp' scmi 0 == if{ ${wheelStepCode(ctrlId, 1, allowAccel)} quit } ` +
    `(M:Event) 'WheelDown' scmi 0 == if{ ${wheelStepCode(ctrlId, -1, allowAccel)} quit } ` +
    `(M:Event) 'LeftDrag' scmi 0 == if{ ${rel} (O:CK_M0) - s0 abs (M:InputType) 1 == if{ ${DRAG_STEP_GAMEPAD} } els{ ${DRAG_STEP_MOUSE} } s1 &gt; if{ l0 0 &gt; if{ ${dragInc} (O:CK_M0) l1 + (&gt;O:CK_M0) } els{ ${dragDec} (O:CK_M0) l1 - (&gt;O:CK_M0) } } quit }` +
    rightSglCode;
  const holdRate = allowAccel ? `l0 (O:CK_T0) - ${HOLD_RAMP_RATE} * flr 1 max ${WHEEL_ACCEL_MAX} min` : "1";
  const updateCode =
    `(O:CK_HOLD) 0 == if{ quit } (E:SIMULATION TIME, seconds) s0 (O:CK_T) &lt; if{ quit } ` +
    `(O:CK_T) ${HOLD_REPEAT} + (&gt;O:CK_T) ${holdRate} s1 p ` +
    `(${stepVar}) l1 (O:CK_HOLD) * + (&gt;${stepVar}) ` +
    `(${angVar}) 15 l1 * (O:CK_HOLD) * + 360 + 360 % (&gt;${angVar})`;
  return [
    `\t\t\t<Component ID="${id}" Node="${node}">`,
    `\t\t\t\t<MouseRect>`,
    `\t\t\t\t\t<IMCursorsInstances><IMDefault>${cursorsDef}</IMDefault><IMDrag><Cursor>Grab</Cursor></IMDrag></IMCursorsInstances>`,
    `\t\t\t\t\t<IMMouseFlagsInstances><IMDefault>${flagsDef}</IMDefault><IMDrag>${flagsDrag}</IMDrag></IMMouseFlagsInstances>`,
    `\t\t\t\t\t<IMTooltipsInstances><IMDefault><TooltipID>${tooltip}</TooltipID></IMDefault><IMDrag><TooltipEntries Disabled="False"><TTTitle RPN="True">'${tooltip}'</TTTitle></TooltipEntries></IMDrag></IMTooltipsInstances>`,
    `\t\t\t\t\t<Lock>True</Lock>`,
    `\t\t\t\t\t<LockFlagsTemporary>LeftSingle</LockFlagsTemporary>`,
    `\t\t\t\t\t<CallbackCode>`,
    `\t\t\t\t\t\t<IMCodeInstances><IMDefault>${codeDef}</IMDefault><IMDrag>${codeDrag}</IMDrag></IMCodeInstances>`,
    `\t\t\t\t\t\t<DragMode>Default</DragMode>`,
    `\t\t\t\t\t\t<DragUseAnimLag>False</DragUseAnimLag>`,
    `\t\t\t\t\t\t<DragAxis>${isVertical ? "Y" : "X"}</DragAxis>`,
    `\t\t\t\t\t\t<DragScalar>0.0001</DragScalar>`,
    `\t\t\t\t\t\t<DragFlagsLockable>LeftDrag+RightDrag+MiddleDrag</DragFlagsLockable>`,
    `\t\t\t\t\t</CallbackCode>`,
    `\t\t\t\t</MouseRect>`,
    `\t\t\t\t<Update Frequency="30" InteractionModel="All">${updateCode}</Update>`,
    `\t\t\t</Component>`,
  ].join("\n");
}
function injectMcpIntoInteriorXml(xml) {
  const metaPath = path.join(MCP_STAGE, "mcp_meshes.json");
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  const mcpOn = "(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_mcp_as140_enabled, number) 0.5 &gt;= } els{ 1 }";
  const bodyEmis =
    "(L:1:TU_mcp_pwr, number) 0.5 &gt; if{ " +
    "(L:1:TU_lights_mid_left_panel_int, number) (L:1:TU_lights_front_panel_flood, number) max 0 max 1 min " +
    "0.035 * (L:1:TU154_EMIS_GAIN_PNL, number) d 0 == if{ p 1 } * } els{ 0 }";
  const scrEmis =
    "(A:GLASSCOCKPIT AUTOMATIC BRIGHTNESS, percent over 100) s0 0.8 r - 0.6 / 0 max 1 min 4 * 5 r - l0 * " +
    "(L:1:TU154_EMIS_GAIN_SCR, number) d 0 == if{ p 1 } *";
  const parts = [`\t\t<Component ID="TU154_MCP_BEHAVIORS">`];
  for (const [name, m] of Object.entries(meta.meshes)) {
    if (m.animKind === "knob" || m.animKind === "wheel") {
      parts.push(
        `\t\t\t<Animation Name="TU154_ANIM_${name}" Guid="" Length="360" Type="Sim" TypeParam="AutoPlay">`,
        `\t\t\t\t<Parameter><Code>(L:TU_MCP_ANG_${m.ctrlId}) s0 l0 360 / flr 360 * -</Code><Lag>0</Lag><Wrap>True</Wrap><Delta>False</Delta><BlendWeight>1.0</BlendWeight></Parameter>`,
        `\t\t\t</Animation>`
      );
    } else if (m.animKind === "btn") {
      parts.push(
        `\t\t\t<Animation Name="TU154_ANIM_${name}" Guid="" Length="100" Type="Sim" TypeParam="AutoPlay">`,
        `\t\t\t\t<Parameter><Code>(L:TU_MCP_PRS_${m.ctrlId}) 100 *</Code><Lag>800</Lag><Wrap>False</Wrap><Delta>False</Delta><BlendWeight>1.0</BlendWeight></Parameter>`,
        `\t\t\t</Animation>`
      );
    }
  }
  for (const [name, m] of Object.entries(meta.meshes)) {
    let emis = null;
    if (m.material === "$TU154_MCP_SCR") {
      emis = scrEmis;
    } else if (m.material === "TU154_MCP_LED_MAT") {
      emis =
        `(L:1:TU_mcp_led_${m.ctrlId}, number) 0.5 &gt; if{ ` +
        `(A:AMBIENT LIGHT SENSOR, Lux) 50 - 2950 / 0 max 1 min 3.8 * 0.25 + } els{ 0 }`;
    } else if (m.material === "TU154_MCP_BODY_MAT") {
      emis = bodyEmis;
    }
    parts.push(`\t\t\t<Component ID="MCPV_${name}" Node="${name}">`);
    parts.push(`\t\t\t\t<Visibility><Parameter><Code>${mcpOn}</Code></Parameter></Visibility>`);
    if (emis) {
      parts.push(`\t\t\t\t<Material><EmissiveFactor><Parameter><Code>${emis}</Code></Parameter></EmissiveFactor></Material>`);
    }
    parts.push(`\t\t\t</Component>`);
  }
  parts.push(
    rotaryMouseRect("MCPI_KNOB_SPD", "TU154_MCP_KNOB_SPD", "MCP Speed Select (Scroll / Right-Click C/O)", "spd", "co", false),
    rotaryMouseRect("MCPI_KNOB_HDG", "TU154_MCP_KNOB_HDG", "MCP Heading Select (Scroll / Right-Click SYNC)", "hdg", "sync", false),
    rotaryMouseRect("MCPI_KNOB_ALT", "TU154_MCP_KNOB_ALT", "MCP Altitude Select", "alt", null, false),
    rotaryMouseRect("MCPI_WHEEL_VS", "TU154_MCP_WHEEL_VS", "MCP Vertical Speed Wheel", "vs", null, true),
    btnMouseRect("MCPI_BTN_CO", "TU154_MCP_BTN_CO", "MCP IAS / MACH Changeover", "co", "spd"),
    btnMouseRect("MCPI_BTN_SYNC", "TU154_MCP_BTN_SYNC", "MCP Heading Sync", "sync", "hdg"),
    btnMouseRect("MCPI_BTN_AT", "TU154_MCP_BTN_AT", "MCP AutoThrottle Engage / Disengage", "at", null),
    btnMouseRect("MCPI_BTN_SPD", "TU154_MCP_BTN_SPD", "MCP Pitch Speed Hold (IAS / MACH)", "spd", null),
    btnMouseRect("MCPI_BTN_HDG", "TU154_MCP_BTN_HDG", "MCP Heading Hold (ZK)", "hdg", null),
    btnMouseRect("MCPI_BTN_NAV", "TU154_MCP_BTN_NAV", "MCP Lateral Nav (NVU / GPS / VOR)", "nav", null),
    btnMouseRect("MCPI_BTN_APR", "TU154_MCP_BTN_APR", "MCP Approach (LOC + Auto G/S)", "apr", null),
    btnMouseRect("MCPI_BTN_ALT", "TU154_MCP_BTN_ALT", "MCP Altitude Hold", "alt", null),
    btnMouseRect("MCPI_BTN_VS", "TU154_MCP_BTN_VS", "MCP Vertical Speed Hold", "vs", null),
    btnMouseRect("MCPI_BTN_AP", "TU154_MCP_BTN_AP", "MCP Autopilot Engage / Disengage (STAB)", "ap", null),
    btnMouseRect("MCPI_BTN_RST", "TU154_MCP_BTN_RST", "MCP Reset Program / Armed Modes", "rst", null)
  );
  parts.push(`\t\t</Component>`);
  const end = xml.lastIndexOf("</Behaviors>");
  if (end < 0) throw new Error("TU154_INTERIOR.xml: missing </Behaviors>");
  return xml.slice(0, end) + parts.join("\n") + "\n\t" + xml.slice(end);
}
function writeMcpPanelCfg(panelDir) {
  fs.appendFileSync(
    path.join(panelDir, "panel.cfg"),
    [
      "",
      "[VCockpit05]",
      "size_mm = 1024,64",
      "pixel_size = 1024,64",
      "texture = $TU154_MCP_SCR",
      "background_color = 0,0,0",
      "htmlgauge00 = TU154/MCP/TU154_MCP.html, 0, 0, 1024, 64",
      "",
    ].join("\n")
  );
}
function getMcpRawTextureSpec() {
  const metaPath = path.join(MCP_STAGE, "mcp_meshes.json");
  if (!fs.existsSync(metaPath)) return [];
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  return Object.entries(meta.textures || {}).map(([name, [role]]) => ({
    name,
    role,
    rawPath: path.join(MCP_STAGE, `${name}.raw`),
  }));
}
module.exports = {
  injectMcpIntoInteriorGltf,
  injectMcpIntoInteriorXml,
  writeMcpPanelCfg,
  getMcpRawTextureSpec,
};
