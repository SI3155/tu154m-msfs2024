// Tu-154M MSFS 2024 Modular SimObject package builder (GPL-3).
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Worker } = require("worker_threads");
const ROOT = path.resolve(__dirname, "..", "..");
const STAGE = path.join(ROOT, "port", "msfs", "stage");
const CACHE = path.join(ROOT, "port", "msfs", ".texcache");
const PKG = path.join(ROOT, "port", "msfs", "package");
const CK_OUT = path.join(ROOT, "port", "cockpit", "out");
const EXT_OUT = path.join(ROOT, "port", "model", "out");
const CFG_SRC = path.join(ROOT, "port", "msfs", "cfg");
const EFB_HTML_SRC = path.join(ROOT, "port", "efb", "html_ui");
const SOUND_STAGE = path.join(STAGE, "sound");
const SOUND_PCK_STAGE = path.join(STAGE, "sound_pck");
const LIGHTS_DIR = path.join(ROOT, "port", "model", "lights");
const SYS_OUT = path.join(ROOT, "port", "systems", "out", "tu154-systems");
const SYS_RT = path.join(ROOT, "port", "systems", "runtime");
const {
  injectEfbIntoInteriorGltf,
  injectEfbIntoInteriorXml,
  writeEfbPanelCfg,
  getEfbRawTextureSpec,
} = require(path.join(ROOT, "port", "efb", "tools", "inject_efb_gltf.cjs"));
const {
  addTyreSmokeNodes,
  buildTyreSmokeXml,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_tyresmoke.cjs"));
const { addWingVapourNodes, buildWingVapourXml } = require(path.join(ROOT, "port", "msfs", "tools", "inject_wingvapour.cjs"));
const { addSurgeVfxNodes, buildSurgeVfxXml, GUID_SURGE_FLAME } = require(path.join(ROOT, "port", "msfs", "tools", "inject_surge_vfx.cjs"));
const { addHeatVfxNodes, buildHeatVfxXml } = require(path.join(ROOT, "port", "msfs", "tools", "inject_heat_vfx.cjs"));
const { addLightNodes, bindLightdefs } = require(path.join(ROOT, "port", "msfs", "tools", "inject_light_nodes.cjs"));
// lights on animated parts (nav / wing-tip white on the flexing wing, taxi on the nose strut): set in main, read by writeConfigs
let LIGHT_NODES = {};
const {
  injectCockpitPbr,
  getCockpitPbrRawTextureSpec,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_cockpit_pbr.cjs"));
const {
  injectExteriorPbr,
  getExteriorPbrRawTextureSpec,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_exterior_pbr.cjs"));
const {
  injectEnvOccluder,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_env_occluder.cjs"));
const {
  injectCockpitMesh,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_cockpit_mesh.cjs"));
const {
  injectAzsBreakers,
  injectAzsBreakersIntoInteriorXml,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_azs_breakers.cjs"));
const {
  injectMcpIntoInteriorGltf,
  injectMcpIntoInteriorXml,
  writeMcpPanelCfg,
  getMcpRawTextureSpec,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_mcp_gltf.cjs"));
const {
  injectGpuIntoExteriorGltf,
  injectGpuIntoExteriorXml,
  getGpuRawTextureSpec,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_gpu_gltf.cjs"));
const {
  injectAuxIntoExteriorGltf,
  injectAuxIntoExteriorXml,
  getAuxRawTextureSpec,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_aux_gltf.cjs"));
const {
  injectGroundIntoExteriorGltf,
  injectGroundIntoExteriorXml,
  getGroundRawTextureSpec,
} = require(path.join(ROOT, "port", "msfs", "tools", "inject_ground_gltf.cjs"));
const SIMOBJ = path.join(PKG, "SimObjects", "Airplanes", "Tu154M");
const COMMON = path.join(SIMOBJ, "common");
const PRESET = path.join(SIMOBJ, "presets", "felis", "tu154m");
function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}
function copyTree(src, dst) {
  ensureDir(dst);
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const sp = path.join(src, ent.name);
    const dp = path.join(dst, ent.name);
    if (ent.isDirectory()) copyTree(sp, dp);
    else fs.copyFileSync(sp, dp);
  }
}
function lvarOf(dr) {
  const m = dr.match(/^(.+)\[(\d+)\]$/);
  const base = m ? `${m[1]}_${m[2]}` : dr;
  if (base.startsWith("sim/custom/")) {
    return "L:1:TU_" + base.slice("sim/custom/".length).replace(/[^A-Za-z0-9_]/g, "_");
  }
  if (base.startsWith("sim/")) {
    return "L:1:XP_" + base.slice("sim/".length).replace(/[^A-Za-z0-9_]/g, "_");
  }
  return "L:1:TU_" + base.replace(/[^A-Za-z0-9_]/g, "_");
}
async function encodeTextures(texOutDir, rawDir = STAGE, extraSpecs = []) {
  ensureDir(CACHE);
  ensureDir(texOutDir);
  const spec = JSON.parse(fs.readFileSync(path.join(rawDir, "textures.json"), "utf8"));
  const itemMap = new Map();
  for (const [name, [role]] of Object.entries(spec).sort(([a], [b]) => a.localeCompare(b))) {
    itemMap.set(name, {
      name,
      role,
      rawPath: path.join(rawDir, `${name}.raw`),
      cacheDir: CACHE,
      outDir: texOutDir,
    });
  }
  for (const ex of extraSpecs) {
    itemMap.set(ex.name, {
      name: ex.name,
      role: ex.role,
      rawPath: ex.rawPath,
      cacheDir: CACHE,
      outDir: texOutDir,
    });
  }
  const items = [...itemMap.values()];
  const maxWorkers = Math.max(1, Number(process.env.KTX_WORKERS) || os.cpus().length);
  const nWorkers = Math.max(1, Math.min(maxWorkers, items.length));
  const buckets = Array.from({ length: nWorkers }, () => []);
  items.forEach((it, i) => buckets[i % nWorkers].push(it));
  const workerFile = path.join(__dirname, "tools", "ktx_worker.cjs");
  const jobs = buckets.filter(b => b.length > 0).map(batch => new Promise((resolve, reject) => {
    const w = new Worker(workerFile, { workerData: { items: batch } });
    w.on("message", resolve);
    w.on("error", reject);
    w.on("exit", code => {
      if (code !== 0) reject(new Error(`ktx_worker exited with code ${code}`));
    });
  }));
  const all = (await Promise.all(jobs)).flat();
  const cached = all.filter(r => r.cached).length;
  const totalBytes = all.reduce((s, r) => s + r.bytes, 0);
  return { count: all.length, cached, encoded: all.length - cached, totalBytes };
}
// Lit materials.
const EMIS_RE = /<Component ID="[^"]+" Node="([^"]+)">\s*<Material>\s*<EmissiveFactor>/g;
function litMaterials(gl, scale = 1.0) {
  const lit = new Set();
  gl.materials.forEach((m, i) => {
    if (!m.emissiveTexture || m.name === "TU154_PANEL") return;
    m.emissiveFactor = [scale, scale, scale];
    m.extensions = Object.assign({}, m.extensions, { ASOBO_material_emissive: {} });
    lit.add(i);
  });
  if (lit.size) gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_material_emissive"])].sort();
  return lit;
}
function zeroEmissive(gl, lit, xml, id) {
  const has = new Set([...xml.matchAll(EMIS_RE)].map(m => m[1]));
  const zero = [];
  for (const n of gl.nodes) {
    if (n.mesh === undefined || has.has(n.name)) continue;
    if (!gl.meshes[n.mesh].primitives.some(p => lit.has(p.material))) continue;
    zero.push(`\t\t\t<Component ID="${id}_${n.name}" Node="${n.name}"><Material><EmissiveFactor><Parameter><Code>0</Code></Parameter></EmissiveFactor></Material></Component>`);
  }
  if (zero.length) {
    const idx = xml.lastIndexOf("</Behaviors>");
    xml = xml.slice(0, idx) + `\t\t<Component ID="${id}">\n` + zero.join("\n") + `\n\t\t</Component>\n\t` + xml.slice(idx);
  }
  return { xml, zeroed: zero.length, lit: lit.size };
}
function splitUnlitInteriorMaterials(gl, lit, xml) {
  const has = new Set([...xml.matchAll(EMIS_RE)].map(m => m[1]));
  for (const m of xml.matchAll(/<Component ID="[^"]+" Node="([^"]+)">([\s\S]*?)<\/Component>/g)) {
    if (m[2].includes("<EmissiveFactor>")) has.add(m[1]);
  }
  const litMeshes = new Set();
  const nodeRefCount = new Map();
  for (const n of gl.nodes) {
    if (n.mesh === undefined) continue;
    nodeRefCount.set(n.mesh, (nodeRefCount.get(n.mesh) || 0) + 1);
    if (has.has(n.name)) litMeshes.add(n.mesh);
  }
  const unlitMat = new Map();
  const getUnlitMat = (mi) => {
    if (unlitMat.has(mi)) return unlitMat.get(mi);
    const m = JSON.parse(JSON.stringify(gl.materials[mi]));
    m.name = `${m.name || "mat_" + mi}_UNLIT`;
    delete m.emissiveTexture;
    delete m.emissiveFactor;
    if (m.extensions) {
      delete m.extensions.ASOBO_material_emissive;
      if (Object.keys(m.extensions).length === 0) delete m.extensions;
    }
    const idx = gl.materials.push(m) - 1;
    unlitMat.set(mi, idx);
    return idx;
  };
  let unlitNodes = 0, clonedMeshes = 0;
  const convertedMeshes = new Map();
  for (const n of gl.nodes) {
    if (n.mesh === undefined || has.has(n.name)) continue;
    const origMesh = gl.meshes[n.mesh];
    if (!origMesh.primitives.some(p => lit.has(p.material))) continue;
    unlitNodes++;
    if (convertedMeshes.has(n.mesh)) {
      n.mesh = convertedMeshes.get(n.mesh);
      continue;
    }
    if (!litMeshes.has(n.mesh) && nodeRefCount.get(n.mesh) === 1) {
      for (const p of origMesh.primitives) {
        if (lit.has(p.material)) p.material = getUnlitMat(p.material);
      }
      convertedMeshes.set(n.mesh, n.mesh);
    } else {
      const cloned = JSON.parse(JSON.stringify(origMesh));
      cloned.name = `${origMesh.name || "mesh_" + n.mesh}_UNLIT`;
      for (const p of cloned.primitives) {
        if (lit.has(p.material)) p.material = getUnlitMat(p.material);
      }
      const newIdx = gl.meshes.push(cloned) - 1;
      convertedMeshes.set(n.mesh, newIdx);
      n.mesh = newIdx;
      clonedMeshes++;
    }
  }
  return { unlitNodes, unlitMats: unlitMat.size, clonedMeshes, lit: lit.size };
}
function foldStaticLangVisibility(gl, xml) {
  const LANG_ENG = "(L:1:TU_lang_hide_eng_objects, number) abs 0.0001 &gt;= if{ 0 } els{ 1 }";
  const LANG_RUS = "(L:1:TU_lang_hide_rus_objects, number) abs 0.0001 &gt;= if{ 0 } els{ 1 }";
  const sc = gl.scenes[gl.scene || 0];
  const sceneSet = new Set(sc.nodes);
  const animNodes = new Set();
  for (const a of (gl.animations || [])) {
    for (const c of a.channels) animNodes.add(c.target.node);
  }
  const nodeByName = new Map();
  gl.nodes.forEach((n, i) => { if (n.name) nodeByName.set(n.name, i); });
  const engChildren = [], rusChildren = [];
  const foldedSet = new Set();
  const re = /[ \t]*<Component ID="[^"]+" Node="([^"]+)">\s*<Visibility>\s*<Parameter>\s*<Code>([^<]+)<\/Code>\s*<\/Parameter>\s*<\/Visibility>\s*<\/Component>\r?\n?/g;
  let outXml = xml.replace(re, (full, ndName, code) => {
    const isEng = (code === LANG_ENG);
    const isRus = (code === LANG_RUS);
    if (!isEng && !isRus) return full;
    const idx = nodeByName.get(ndName);
    if (idx === undefined || !sceneSet.has(idx) || animNodes.has(idx) || foldedSet.has(idx)) return full;
    const nd = gl.nodes[idx];
    if (nd.children && nd.children.length > 0) return full;
    foldedSet.add(idx);
    if (isEng) engChildren.push(idx);
    else rusChildren.push(idx);
    return "";
  });
  if (engChildren.length === 0 && rusChildren.length === 0) {
    return { xml: outXml, foldedEng: 0, foldedRus: 0 };
  }
  sc.nodes = sc.nodes.filter(i => !foldedSet.has(i));
  const visLines = ['\t\t<Component ID="TU154_LANG_STATIC_VIS">'];
  if (engChildren.length > 0) {
    const gIdx = gl.nodes.push({
      name: "TU154_LANG_ENG_STATIC",
      children: engChildren,
      extensions: { ASOBO_unique_id: { id: "TU154_LANG_ENG_STATIC" } },
    }) - 1;
    sc.nodes.push(gIdx);
    visLines.push(`\t\t\t<Component ID="TU154_VIS_LANG_ENG_STATIC" Node="TU154_LANG_ENG_STATIC"><Visibility><Parameter><Code>${LANG_ENG}</Code></Parameter></Visibility></Component>`);
  }
  if (rusChildren.length > 0) {
    const gIdx = gl.nodes.push({
      name: "TU154_LANG_RUS_STATIC",
      children: rusChildren,
      extensions: { ASOBO_unique_id: { id: "TU154_LANG_RUS_STATIC" } },
    }) - 1;
    sc.nodes.push(gIdx);
    visLines.push(`\t\t\t<Component ID="TU154_VIS_LANG_RUS_STATIC" Node="TU154_LANG_RUS_STATIC"><Visibility><Parameter><Code>${LANG_RUS}</Code></Parameter></Visibility></Component>`);
  }
  visLines.push("\t\t</Component>");
  const idx = outXml.lastIndexOf("</Behaviors>");
  outXml = outXml.slice(0, idx) + visLines.join("\n") + "\n\t" + outXml.slice(idx);
  return { xml: outXml, foldedEng: engChildren.length, foldedRus: rusChildren.length };
}
function injectDoorbellIntoInteriorXml(xml) {
  const RING = " (L:1:TU_CK_DIRTY, number) 1 + (&gt;L:1:TU_CK_DIRTY, number)";
  const WRITE_RE = /\(&gt;L:1:(?!TU_CK_DIRTY\b)[A-Za-z0-9_]+(?:\s*,\s*number)?\)/g;
  let cbRings = 0, ieRings = 0;
  let out = xml.replace(/<CallbackCode>[\s\S]*?<\/CallbackCode>/g, (blk) => {
    return blk.replace(WRITE_RE, (m) => { cbRings++; return m + RING; });
  });
  out = out.replace(/<InputEvent\b[\s\S]*?<\/InputEvent>/g, (blk) => {
    return blk.replace(WRITE_RE, (m) => { ieRings++; return m + RING; });
  });
  return { xml: out, cbRings, ieRings };
}
function optimizeInteriorRpn(xml) {
  let langCompressed = 0, idStripped = 0;
  let out = xml.replace(
    /\(L:1:(TU_lang_hide_(?:eng|rus)_objects), number\) abs 0\.0001 &gt;= if\{ 0 \} els\{ 1 \}/g,
    (_, v) => { langCompressed++; return `(L:1:${v}, number) !`; }
  );
  out = out.replace(/(<Parameter>\s*<Code>)([^<]+)(<\/Code>)/g, (_, pre, code, post) => {
    const next = code
      .replace(/ 0 -(?= |$)/g, () => { idStripped++; return ""; })
      .replace(/ 1 \/(?= |$)/g, () => { idStripped++; return ""; });
    return `${pre}${next}${post}`;
  });
  return { xml: out, langCompressed, idStripped };
}
function buildExteriorXml(extMeta, smokeMade, vapourMade, surgeMade, heatMade) {
  let xml = fs.readFileSync(path.join(EXT_OUT, "tu154_exterior.xml"), "utf8");
  xml = xml.replace(/<!--[\s\S]*?-->/, "<!-- Tupolev Tu-154M exterior model behavior -->");
  const IS_HANGAR = "(A:SIM ON GROUND, bool) 0.5 &lt; (A:AIRSPEED TRUE, knots) 5 &lt; and";
  const rtcFallbacks = [
    [
      "(L:1:TU_anim_lg_front_pos, number) 0 - 1 / 100 * 0 max 100 min",
      `(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_anim_lg_front_pos, number) } els{ ${IS_HANGAR} if{ 1 } els{ (A:GEAR CENTER POSITION, percent over 100) } } 0 - 1 / 100 * 0 max 100 min`,
    ],
    [
      "(L:1:TU_anim_lg_front_defl, number) 0 - 3 / 100 * 0 max 100 min",
      `(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_anim_lg_front_defl, number) 0 - 3 / 100 * } els{ ${IS_HANGAR} if{ 50 } els{ (A:CONTACT POINT COMPRESSION:0, Percent) } } 0 max 100 min`,
    ],
    [
      "(L:1:TU_anim_lg_main_pos_left, number) -5 - 6 / 100 * 0 max 100 min",
      `(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_anim_lg_main_pos_left, number) } els{ ${IS_HANGAR} if{ -2.5 } els{ (A:GEAR LEFT POSITION, percent over 100) 0.999 &gt;= if{ -1 (A:CONTACT POINT COMPRESSION:1, Percent) 0.04 * - } els{ (A:GEAR LEFT POSITION, percent over 100) } } } -5 - 6 / 100 * 0 max 100 min`,
    ],
    [
      "(L:1:TU_anim_lg_main_pos_right, number) -5 - 6 / 100 * 0 max 100 min",
      `(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_anim_lg_main_pos_right, number) } els{ ${IS_HANGAR} if{ -2.5 } els{ (A:GEAR RIGHT POSITION, percent over 100) 0.999 &gt;= if{ -1 (A:CONTACT POINT COMPRESSION:2, Percent) 0.04 * - } els{ (A:GEAR RIGHT POSITION, percent over 100) } } } -5 - 6 / 100 * 0 max 100 min`,
    ],
    [
      "(L:1:TU_anim_lg_main_rot_left, number) -11 - 11 / 100 * 0 max 100 min",
      `(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_anim_lg_main_rot_left, number) } els{ ${IS_HANGAR} if{ 0 } els{ (A:GEAR LEFT POSITION, percent over 100) 0.9 &lt; (A:CONTACT POINT COMPRESSION:1, Percent) 0.1 &lt; or if{ -11 } els{ 0 } } } -11 - 11 / 100 * 0 max 100 min`,
    ],
    [
      "(L:1:TU_anim_lg_main_rot_right, number) -11 - 11 / 100 * 0 max 100 min",
      `(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_anim_lg_main_rot_right, number) } els{ ${IS_HANGAR} if{ 0 } els{ (A:GEAR RIGHT POSITION, percent over 100) 0.9 &lt; (A:CONTACT POINT COMPRESSION:2, Percent) 0.1 &lt; or if{ -11 } els{ 0 } } } -11 - 11 / 100 * 0 max 100 min`,
    ],
    [
      "(L:1:TU_anim_wing_flx_left, number) -1 - 2.3 / 100 * 0 max 100 min",
      `(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_anim_wing_flx_left, number) } els{ ${IS_HANGAR} (A:SIM ON GROUND, bool) 0.5 &gt; or if{ -0.25 } els{ 0.5 } } -1 - 2.3 / 100 * 0 max 100 min`,
    ],
    [
      "(L:1:TU_anim_wing_flx_right, number) -1 - 2.3 / 100 * 0 max 100 min",
      `(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_anim_wing_flx_right, number) } els{ ${IS_HANGAR} (A:SIM ON GROUND, bool) 0.5 &gt; or if{ -0.25 } els{ 0.5 } } -1 - 2.3 / 100 * 0 max 100 min`,
    ],
  ];
  for (const [src, dst] of rtcFallbacks) {
    const wrappedSrc = `<Code>${src}</Code>`;
    if (!xml.includes(wrappedSrc)) throw new Error(`buildExteriorXml: expected ${wrappedSrc}`);
    xml = xml.replace(wrappedSrc, `<Code>${dst}</Code>`);
  }
  // Scale exterior lamp emissives by time-of-day exposure (25% at night, 100% in daylight) so 3D lamp lenses stay visible in daylight without over-blooming at night.
  let extLampScaled = 0;
  xml = xml.replace(
    /(<Component ID="EXE_C_EXL_LA_[^"]+" Node="[^"]+">\s*<Material>\s*<EmissiveFactor>\s*<Parameter>\s*<Code>)([^<]+)(<\/Code>)/g,
    (_, pre, code, post) => {
      extLampScaled++;
      return `${pre}${code} (A:GLASSCOCKPIT AUTOMATIC BRIGHTNESS, percent over 100) 0 max 1 min 0.75 * 0.25 + *${post}`;
    }
  );
  if (extLampScaled < 10) throw new Error(`buildExteriorXml: expected >=10 exterior lamp emissives, scaled ${extLampScaled}`);
  // Mirror emissive components for any chunked nodes if present
  const splitMap = new Map();
  for (const [parent, child] of (extMeta.split_chunks || [])) {
    if (!splitMap.has(parent)) splitMap.set(parent, []);
    splitMap.get(parent).push(child);
  }
  if (splitMap.size > 0) {
    const extras = [];
    for (const [parent, children] of splitMap.entries()) {
      const re = new RegExp(`<Component ID="(EXE_C_[^"]+)" Node="${parent}">[\\s\\S]*?</Component>`, "g");
      let m;
      while ((m = re.exec(xml)) !== null) {
        for (const ch of children) {
          extras.push(m[0].replace(`ID="${m[1]}"`, `ID="${m[1]}_${ch}"`).replace(`Node="${parent}"`, `Node="${ch}"`));
        }
      }
    }
    if (extras.length > 0) {
      const idx = xml.lastIndexOf("</Behaviors>");
      xml = xml.slice(0, idx) + `\t\t<Component ID="TU154_EXT_SPLIT_EMISSIVE">\n` + extras.join("\n") + `\n\t\t</Component>\n\t` + xml.slice(idx);
    }
  }
  if (smokeMade && smokeMade.length > 0) {
    const fx = buildTyreSmokeXml(smokeMade);
    xml = xml.replace('<Behaviors Version="2">', `<Behaviors Version="2">\n${fx.includes}`);
    const idx = xml.lastIndexOf("</Behaviors>");
    xml = xml.slice(0, idx) + fx.components + "\n\t" + xml.slice(idx);
  }
  // Wing upper-surface condensation; needs the FX includes added with the tyre smoke above.
  if (vapourMade && vapourMade.length > 0) {
    if (!(smokeMade && smokeMade.length > 0)) throw new Error("buildExteriorXml: wing vapour needs the FX includes");
    const idx = xml.lastIndexOf("</Behaviors>");
    xml = xml.slice(0, idx) + buildWingVapourXml(vapourMade) + "\n\t" + xml.slice(idx);
  }
  if (surgeMade && surgeMade.length > 0) {
    if (!(smokeMade && smokeMade.length > 0)) throw new Error("buildExteriorXml: surge VFX needs the FX includes");
    const idx = xml.lastIndexOf("</Behaviors>");
    xml = xml.slice(0, idx) + buildSurgeVfxXml(surgeMade) + "\n\t" + xml.slice(idx);
  }
  if (heatMade && heatMade.engines && heatMade.engines.length > 0) {
    if (!(smokeMade && smokeMade.length > 0)) throw new Error("buildExteriorXml: heat VFX needs the FX includes");
    const idx = xml.lastIndexOf("</Behaviors>");
    xml = xml.slice(0, idx) + buildHeatVfxXml(heatMade) + "\n\t" + xml.slice(idx);
  }
  // Fan animation (3D blades + spinner only, no blur discs, 60 Hz native N1*225 deg/s + windmilling, all 3 engines)
  const fanVisOverrides = [
    ["EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_0_b001", "1"],
    ["EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_0_b003", "0"],
    ["EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_0_b004", "0"],
    ["EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_0_b005", "0"],
    ["EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_2_b006", "1"],
    ["EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_2_b008", "0"],
    ["EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_2_b009", "0"],
    ["EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_2_b010", "0"],
  ];
  for (const [node, val] of fanVisOverrides) {
    const re = new RegExp(`(<Component ID="EXV_C_${node}" Node="${node}">[\\s\\S]*?<Code>)[^<]+(</Code>)`);
    if (!re.test(xml)) throw new Error(`buildExteriorXml: missing visibility node ${node}`);
    xml = xml.replace(re, `$1${val}$2`);
  }
  // Drive Engines 1, 2, 3 fan animations directly at 60 Hz from smoothed A:TURB ENG N1 + ambient windmilling; freeze the 6 permanently-hidden blur-disc animations (b003..b005, b008..b010) to 0.
  const fanAnimCodes = [
    ["EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_0", "(L:TU_FAN_ANG_1)"],
    ["EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_2", "(L:TU_FAN_ANG_3)"],
    ["EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_0_r3", "0"],
    ["EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_0_r10", "0"],
    ["EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_0_r20", "0"],
    ["EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_2_r3", "0"],
    ["EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_2_r10", "0"],
    ["EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_2_r20", "0"],
  ];
  for (const [animName, code] of fanAnimCodes) {
    const re = new RegExp(`(<Animation Name="${animName}"[\\s\\S]*?<Code>)[^<]+(</Code>)`);
    if (!re.test(xml)) throw new Error(`buildExteriorXml: missing animation ${animName}`);
    xml = xml.replace(re, `$1${code}$2`);
  }
  const fanDriverLines = [
    '\t\t<Component ID="TU154_FAN_DRIVER">',
    '\t\t\t<Update Frequency="60" InteractionModel="All">',
  ];
  for (let n = 1; n <= 3; n++) {
    fanDriverLines.push(
      `\t\t\t\t(A:TURB ENG N1:${n}, percent) (L:TU_FAN_N1_${n}) - (E:SIMULATION DELTA TIME, seconds) 2 * 1 min * (L:TU_FAN_N1_${n}) + (&gt;L:TU_FAN_N1_${n}) ` +
      `(A:AMBIENT WIND DIRECTION, degrees) (A:PLANE HEADING DEGREES TRUE, degrees) - 540 + 360 % 180 - sp1 ` +
      `(A:AIRSPEED TRUE, knots) 0 max (A:AMBIENT WIND VELOCITY, knots) 0 max l1 0.0174533 * cos * + 100 / -1 max 1 min 390 * ` +
      `(A:TURB ENG N1:${n}, percent) 1 &lt; * -50 max 50 min (L:TU_FAN_WM_${n}) - (E:SIMULATION DELTA TIME, seconds) 2 * 1 min * (L:TU_FAN_WM_${n}) + (&gt;L:TU_FAN_WM_${n}) ` +
      `(L:TU_FAN_N1_${n}) 225 * (L:TU_FAN_WM_${n}) + (E:SIMULATION DELTA TIME, seconds) * (L:TU_FAN_ANG_${n}) + s0 l0 360 / flr 360 * - (&gt;L:TU_FAN_ANG_${n})`
    );
  }
  fanDriverLines.push("\t\t\t</Update>", "\t\t</Component>");
  const eng2Anim = [
    '\t\t\t<Animation Name="EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_1" Guid="" Length="360" Type="Sim" TypeParam="AutoPlay">',
    "\t\t\t\t<Parameter>",
    "\t\t\t\t\t<Code>(L:TU_FAN_ANG_2)</Code>",
    "\t\t\t\t\t<Lag>0</Lag>",
    "\t\t\t\t\t<Wrap>True</Wrap>",
    "\t\t\t\t\t<Delta>False</Delta>",
    "\t\t\t\t\t<BlendWeight>1.0</BlendWeight>",
    "\t\t\t\t</Parameter>",
    "\t\t\t</Animation>",
  ].join("\n");
  xml = xml.replace(
    '<Component ID="TU154_EXT_ANIMATIONS">',
    `${fanDriverLines.join("\n")}\n\t\t<Component ID="TU154_EXT_ANIMATIONS">\n${eng2Anim}`
  );
  return xml;
}
const LOD_FRIEND = "TU154_LODFRIEND_250M";
function writeLodFriend(dir) {
  const H = 125;
  const P = [[-H, 0, -H], [H, 0, -H], [H, 0, H], [-H, 0, H]];
  const bin = Buffer.alloc(4 * 36 + 12);
  P.forEach((p, i) => {
    const o = i * 36;
    p.forEach((v, k) => bin.writeFloatLE(v, o + 4 * k));
    bin.writeInt8(127, o + 12); bin.writeInt8(-127, o + 15);  // tangent +x, w -1
    bin.writeInt8(127, o + 17); bin.writeInt8(127, o + 19);  // normal +y, w +1
    for (let k = 0; k < 4; k++) bin.writeUInt16LE(0x3c00, o + 28 + 2 * k);  // colour 1.0 as half float (VTX v2)
  });
  [0, 2, 1, 0, 3, 2].forEach((v, i) => bin.writeUInt16LE(v, 144 + 2 * i));
  const gltf = {
    asset: {
      generator: "Tupolev Tu-154M MSFS 2024", version: "2.0",
      extensions: {
        ASOBO_asset_optimized: { BoundingBoxMax: [H, 0, H], BoundingBoxMin: [-H, 0, -H], MajorVersion: 4, MinorVersion: 7,
          UseCheckerboardMaterialForMissingTextures: true, UseOnlyFilenameForImageURI: true },
        ASOBO_normal_map_convention: { tangent_space_convention: "DirectX" },
      },
    },
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3", min: [-H, 0, -H], max: [H, 0, H] },
      { bufferView: 0, componentType: 5120, count: 4, type: "VEC4", byteOffset: 12 },
      { bufferView: 0, componentType: 5120, count: 4, type: "VEC4", byteOffset: 16 },
      { bufferView: 0, componentType: 5122, count: 4, type: "VEC2", byteOffset: 20 },
      { bufferView: 0, componentType: 5122, count: 4, type: "VEC2", byteOffset: 24 },
      { bufferView: 0, componentType: 5123, count: 4, type: "VEC4", byteOffset: 28 },
      { bufferView: 1, componentType: 5123, count: 6, type: "SCALAR" },
    ],
    bufferViews: [
      { buffer: 0, byteLength: 144, byteStride: 36, target: 34962, name: "BufferViewVertexND" },
      { buffer: 0, byteLength: 12, byteOffset: 144, target: 34963, name: "BufferViewIndexU16" },
    ],
    materials: [{ name: "TU_LODFRIEND", pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 0.7] }, extensions: { ASOBO_material_invisible: {} } }],
    meshes: [{ name: LOD_FRIEND, primitives: [{
      attributes: { POSITION: 0, TANGENT: 1, NORMAL: 2, TEXCOORD_0: 3, TEXCOORD_1: 4, COLOR_0: 5 }, indices: 6, material: 0, mode: 4,
      extras: { ASOBO_primitive: { PrimitiveCount: 2, UV2Length: 0, UVLength: 0, VertexCount: 4, VertexType: "VTX", VertexVersion: 2 } },
    }] }],
    nodes: [{ mesh: 0, name: LOD_FRIEND, extensions: { ASOBO_unique_id: { id: LOD_FRIEND } } }],
    scene: 0,
    scenes: [{ nodes: [0] }],
    extensionsUsed: ["ASOBO_normal_map_convention", "ASOBO_unique_id", "ASOBO_material_invisible", "ASOBO_asset_optimized"],
    buffers: [{ byteLength: bin.length, uri: `${LOD_FRIEND}.bin` }],
  };
  fs.writeFileSync(path.join(dir, `${LOD_FRIEND}.gltf`), JSON.stringify(gltf));
  fs.writeFileSync(path.join(dir, `${LOD_FRIEND}.bin`), bin);
}
function buildInteriorXml(ckMeta, nvuRep, hitboxRedirects = [], klnSlot = null) {
  let xml = fs.readFileSync(path.join(CK_OUT, "tu154_interior.xml"), "utf8");
  // Clean comment header of internal notes
  xml = xml.replace(/<!--[\s\S]*?-->/, "<!-- Tupolev Tu-154M interior cockpit model behavior -->");
  // Remove leaked KLN90 toggle MouseRect on TCAS/ATC-2000 control unit screen mesh CKD_PN_19889
  xml = xml.replace(/\s*<Component ID="CKI_CKD_PN_19889" Node="CKD_PN_19889">[\s\S]*?<\/Component>/g, "");
  // Restore positive +0.1 deg fine step on inner Map Angle dial (b0683; outer ring b0684 & knob b0685 stay +1 deg)
  {
    let mapFinePatched = 0;
    xml = xml.replace(
      /<Component ID="CKI_CK_C1R?_gauges_console_map_angle_b0683" Node="CK_C1R?_gauges_console_map_angle_b0683">[\s\S]*?<\/Component>/g,
      (blk) => {
        if (!blk.includes("-0.1 +") || !blk.includes("-0.1 -")) {
          throw new Error("buildInteriorXml: unexpected Map Angle b0683 step code");
        }
        mapFinePatched++;
        return blk
          .replace(/-0\.1 \+/g, "0.1 +")
          .replace(/-0\.1 -/g, "0.1 -")
          .replace(/<TooltipID>console map angle<\/TooltipID>/g, "<TooltipID>console map angle (0.1 deg)</TooltipID>")
          .replace(/'console map angle'/g, "'console map angle (0.1 deg)'");
      }
    );
    if (mapFinePatched !== 2) {
      throw new Error(`buildInteriorXml: patched ${mapFinePatched}/2 Map Angle fine dial components`);
    }
  }
  if (hitboxRedirects.length > 0) {
    const visLines = ['\t\t<Component ID="TU154_TRIM_HIT_VIS">'];
    for (const [srcNode, hitNode, langVar] of hitboxRedirects) {
      const from = `<Component ID="CKI_${srcNode}" Node="${srcNode}">`;
      const to = `<Component ID="CKI_${srcNode}" Node="${hitNode}">`;
      if (!xml.includes(from)) throw new Error(`buildInteriorXml: missing MouseRect ${from}`);
      xml = xml.replace(from, to);
      // Without HighlightNodeId the sim highlights the component's Node, which is now the invisible box: point it back.
      const cStart = xml.indexOf(to), cEnd = xml.indexOf("</Component>", cStart);
      const body = xml.slice(cStart, cEnd);
      if (!body.includes("<HighlightNodeId>")) {
        const fixed = body.replace(/([ \t]*)<CallbackCode>/g, `$1<HighlightNodeId>${srcNode}</HighlightNodeId>\n$1<CallbackCode>`);
        if (fixed === body) throw new Error(`buildInteriorXml: no CallbackCode to anchor HighlightNodeId in CKI_${srcNode}`);
        xml = xml.slice(0, cStart) + fixed + xml.slice(cEnd);
      }
      if (langVar) {
        visLines.push(`\t\t\t<Component ID="CKV_${hitNode}" Node="${hitNode}"><Visibility><Parameter><Code>(L:1:${langVar}, number) !</Code></Parameter></Visibility></Component>`);
      }
    }
    visLines.push("\t\t</Component>");
    if (visLines.length > 2) {
      const hEnd = xml.lastIndexOf("</Behaviors>");
      xml = xml.slice(0, hEnd) + visLines.join("\n") + "\n\t" + xml.slice(hEnd);
    }
  }
  xml = screenEmissive(xml);
  // Runtime console retrofit switch: Classic NVU B-52 block <-> WT UNS-1 FMS (L:1:TU_nav_uns_enabled), and GNS 430 <-> KLN-90B attachment switch (L:1:TU_anim_show_gns).
  const unsOn = "(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_nav_uns_enabled, number) 0.5 &gt;= } els{ 1 }";
  const gnsOn = "(L:1:TU_RT_state, number) 2 == if{ (L:1:TU_anim_show_gns, number) 0.5 &gt;= } els{ 1 }";
  if (nvuRep) {
    let patchedDrop = 0;
    for (const nd of nvuRep.dropNodes) {
      const esc = nd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(<Component ID="CKV_${esc}" Node="${esc}">[\\s\\S]*?<Visibility><Parameter><Code>)([^<]+)(</Code></Parameter></Visibility>)`);
      xml = xml.replace(re, (_, pre, code, post) => {
        patchedDrop++;
        return `${pre}${unsOn} if{ 0 } els{ ${code} }${post}`;
      });
    }
    if (patchedDrop !== nvuRep.dropNodes.length) {
      throw new Error(`buildInteriorXml: patched ${patchedDrop}/${nvuRep.dropNodes.length} NVU visibility nodes`);
    }
    const navLines = [
      '\t\t<Component ID="TU154_NAV_RETROFIT">',
      '\t\t\t<Animation Name="TU154_ANIM_ATTACH_UNS1" Guid="" Length="100" Type="Sim" TypeParam="AutoPlay">',
      `\t\t\t\t<Parameter><Code>${unsOn} if{ 100 } els{ 0 }</Code><Lag>0</Lag><Wrap>False</Wrap><Delta>False</Delta><BlendWeight>1.0</BlendWeight></Parameter>`,
      "\t\t\t</Animation>",
      '\t\t\t<Animation Name="TU154_ANIM_ATTACH_GNS430" Guid="" Length="100" Type="Sim" TypeParam="AutoPlay">',
      `\t\t\t\t<Parameter><Code>${gnsOn} if{ 100 } els{ 0 }</Code><Lag>0</Lag><Wrap>False</Wrap><Delta>False</Delta><BlendWeight>1.0</BlendWeight></Parameter>`,
      "\t\t\t</Animation>",
      `\t\t\t<Component ID="TU154_VIS_ATTACH_UNS1" Node="ATTACH_UNS1"><Visibility><Parameter><Code>${unsOn}</Code></Parameter></Visibility></Component>`,
      `\t\t\t<Component ID="TU154_VIS_UNS_FRAME" Node="TU154_UNS_FRAME"><Visibility><Parameter><Code>${unsOn}</Code></Parameter></Visibility></Component>`,
      `\t\t\t<Component ID="TU154_VIS_ATTACH_GNS430" Node="ATTACH_GNS430"><Visibility><Parameter><Code>${gnsOn}</Code></Parameter></Visibility></Component>`,
    ];
    // the KLN's slot (addAttachToggleAnims): in place only while the KLN is shown instead of the GNS 430 (gnsOn false)
    if (klnSlot) navLines.push(
      '\t\t\t<Animation Name="TU154_ANIM_KLN_SLOT" Guid="" Length="100" Type="Sim" TypeParam="AutoPlay">',
      `\t\t\t\t<Parameter><Code>${gnsOn} if{ 0 } els{ 100 }</Code><Lag>0</Lag><Wrap>False</Wrap><Delta>False</Delta><BlendWeight>1.0</BlendWeight></Parameter>`,
      "\t\t\t</Animation>");
    for (const s of nvuRep.staticNodes) {
      const langVar = s.isRus ? "TU_lang_hide_rus_objects" : "TU_lang_hide_eng_objects";
      navLines.push(
        `\t\t\t<Component ID="TU154_VIS_${s.name}" Node="${s.name}"><Visibility><Parameter><Code>${unsOn} if{ 0 } els{ (L:1:${langVar}, number) abs 0.0001 &gt;= if{ 0 } els{ 1 } }</Code></Parameter></Visibility></Component>`
      );
      if (s.isBacklight) {
        navLines.push(
          `\t\t\t<Component ID="CKE_${s.name}" Node="${s.name}"><Material><EmissiveFactor><Parameter><Code>(L:1:TU_lights_mid_left_panel_int, number) 0 - 1 / 0 max 1 min</Code></Parameter><OverrideBaseEmissive>True</OverrideBaseEmissive></EmissiveFactor></Material></Component>`
        );
      }
    }
    navLines.push("\t\t</Component>");
    const bEnd = xml.lastIndexOf("</Behaviors>");
    xml = xml.slice(0, bEnd) + navLines.join("\n") + "\n\t" + xml.slice(bEnd);
  }
  // Mirror emissive components for any chunked nodes (e.g. CKS_C1 -> CKS_C1_M0..)
  const splitMap = new Map();
  for (const [parent, child] of (ckMeta.split_chunks || [])) {
    if (!splitMap.has(parent)) splitMap.set(parent, []);
    splitMap.get(parent).push(child);
  }
  let mirrored = 0;
  if (splitMap.size > 0) {
    const extras = [];
    for (const [parent, children] of splitMap.entries()) {
      const re = new RegExp(`<Component ID="(CKE_[^"]+)" Node="${parent}">[\\s\\S]*?</Component>`, "g");
      let m;
      while ((m = re.exec(xml)) !== null) {
        for (const ch of children) {
          extras.push(m[0].replace(`ID="${m[1]}"`, `ID="${m[1]}_${ch}"`).replace(`Node="${parent}"`, `Node="${ch}"`));
          mirrored++;
        }
      }
    }
    if (extras.length > 0) {
      const idx = xml.lastIndexOf("</Behaviors>");
      xml = xml.slice(0, idx) + `\t\t<Component ID="TU154_CK_SPLIT_EMISSIVE">\n` + extras.join("\n") + `\n\t\t</Component>\n\t` + xml.slice(idx);
    }
  }
  // Scale interior emissive codes over base 1000 using 15 Hz cached gain LVars L:TU_EMIS_K_PNL / L:TU_EMIS_K_CAB / L:TU_EMIS_K_LAMP
  {
    const PNL_RE = /^(?:TU_lights_(?:.*_(?:panel_int|panel_flood|panel_lit)|ark[12]_(?:left|right|all)_lit)|XP_cockpit2_switches_panel_brightness_ratio_0)$/;
    const CAB_RE = /^TU_lights_cabin_2d_light$/;
    const cnt = { PNL: 0, CAB: 0, LAMP: 0 };
    xml = xml.replace(
      /(<Component ID="CKE_[^"]*" Node="[^"]+">\s*<Material><EmissiveFactor><Parameter><Code>)([^<]*?\(L:1:(TU_lights_[A-Za-z0-9_]+|XP_cockpit2_switches_panel_brightness_ratio_0), number\)[^<]*?0 max 1 min)(<\/Code>)/g,
      (_, a, code, lvar, b) => {
        const g = CAB_RE.test(lvar) ? "CAB" : (PNL_RE.test(lvar) ? "PNL" : "LAMP");
        cnt[g]++;
        return `${a}${code} (L:TU_EMIS_K_${g}) *${b}`;
      }
    );
    if (cnt.PNL + cnt.CAB + cnt.LAMP < 1400 || cnt.CAB < 20) {
      throw new Error(`interior emissive gains: only ${JSON.stringify(cnt)} matched`);
    }
    const cacheComp = [
      '\t\t<Component ID="TU154_EMIS_CACHE">',
      '\t\t\t<Update Frequency="15" InteractionModel="All">',
      '\t\t\t\t(L:1:TU154_EMIS_GAIN_LAMP, number) d 0 == if{ p (A:AMBIENT LIGHT SENSOR, Number) 50 - 2950 / 0 max 1 min 7.8 * 0.20 + } (&gt;L:TU_EMIS_K_LAMP)',
      '\t\t\t\t(L:1:TU154_EMIS_GAIN_PNL, number) d 0 == if{ p 0.035 } (&gt;L:TU_EMIS_K_PNL)',
      '\t\t\t\t(L:1:TU154_EMIS_GAIN_CAB, number) d 0 == if{ p 0.0025 } (&gt;L:TU_EMIS_K_CAB)',
      '\t\t\t</Update>',
      '\t\t</Component>',
    ].join("\n");
    const cEnd = xml.lastIndexOf("</Behaviors>");
    xml = xml.slice(0, cEnd) + cacheComp + "\n\t" + xml.slice(cEnd);
    console.log(`interior emissive gains: LAMP=${cnt.LAMP}, PNL=${cnt.PNL}, CAB=${cnt.CAB}`);
  }
  // Inject bindable cockpit command InputEvent block + ground-cover presets
  const inp = fs.readFileSync(path.join(CK_OUT, "tu154_cockpit_inputs.xml"), "utf8");
  const ev = inp.match(/<InputEvent\b[\s\S]*?<\/InputEvent>/);
  if (!ev) throw new Error("tu154_cockpit_inputs.xml: missing <InputEvent>");
  const groundPresets = [
    '\t\t\t<Preset ID="TU154_GROUND_COVERS_ALL">',
    "\t\t\t\t<Tooltip><TTDescription RPN=\"True\">'Ground Covers &amp; Chocks All'</TTDescription></Tooltip>",
    "\t\t\t\t<Value><Units>number</Units><Code>(L:1:TU_anim_engine_caps, number) (L:1:TU_anim_sensors_caps, number) + (L:1:TU_anim_gear_blocks, number) + 0 &gt;</Code></Value>",
    "\t\t\t\t<Inc><Code>(L:1:TU_anim_engine_caps, number) 0.5 &gt; if{ 0 } els{ 1 } sp0 l0 (&gt;L:1:TU_anim_engine_caps, number) l0 (&gt;L:1:TU_anim_sensors_caps, number) l0 (&gt;L:1:TU_anim_gear_blocks, number)</Code></Inc>",
    "\t\t\t\t<Dec><Code>0 (&gt;L:1:TU_anim_engine_caps, number) 0 (&gt;L:1:TU_anim_sensors_caps, number) 0 (&gt;L:1:TU_anim_gear_blocks, number)</Code></Dec>",
    "\t\t\t\t<Set><Code>p0 0.5 &gt; sp0 l0 (&gt;L:1:TU_anim_engine_caps, number) l0 (&gt;L:1:TU_anim_sensors_caps, number) l0 (&gt;L:1:TU_anim_gear_blocks, number)</Code><Parameters><Param Type=\"Float\" RPN=\"True\">p0</Param></Parameters></Set>",
    "\t\t\t</Preset>",
    '\t\t\t<Preset ID="TU154_ENGINE_CAPS">',
    "\t\t\t\t<Tooltip><TTDescription RPN=\"True\">'Engine Intake/Exhaust Covers'</TTDescription></Tooltip>",
    "\t\t\t\t<Value><Units>number</Units><Code>(L:1:TU_anim_engine_caps, number)</Code></Value>",
    "\t\t\t\t<Inc><Code>(L:1:TU_anim_engine_caps, number) ! (&gt;L:1:TU_anim_engine_caps, number)</Code></Inc>",
    "\t\t\t\t<Dec><Code>0 (&gt;L:1:TU_anim_engine_caps, number)</Code></Dec>",
    "\t\t\t\t<Set><Code>p0 0.5 &gt; (&gt;L:1:TU_anim_engine_caps, number)</Code><Parameters><Param Type=\"Float\" RPN=\"True\">p0</Param></Parameters></Set>",
    "\t\t\t</Preset>",
    '\t\t\t<Preset ID="TU154_SENSORS_CAPS">',
    "\t\t\t\t<Tooltip><TTDescription RPN=\"True\">'Pitot &amp; Sensor Covers'</TTDescription></Tooltip>",
    "\t\t\t\t<Value><Units>number</Units><Code>(L:1:TU_anim_sensors_caps, number)</Code></Value>",
    "\t\t\t\t<Inc><Code>(L:1:TU_anim_sensors_caps, number) ! (&gt;L:1:TU_anim_sensors_caps, number)</Code></Inc>",
    "\t\t\t\t<Dec><Code>0 (&gt;L:1:TU_anim_sensors_caps, number)</Code></Dec>",
    "\t\t\t\t<Set><Code>p0 0.5 &gt; (&gt;L:1:TU_anim_sensors_caps, number)</Code><Parameters><Param Type=\"Float\" RPN=\"True\">p0</Param></Parameters></Set>",
    "\t\t\t</Preset>",
    '\t\t\t<Preset ID="TU154_GEAR_BLOCKS">',
    "\t\t\t\t<Tooltip><TTDescription RPN=\"True\">'Landing Gear Wheel Chocks'</TTDescription></Tooltip>",
    "\t\t\t\t<Value><Units>number</Units><Code>(L:1:TU_anim_gear_blocks, number)</Code></Value>",
    "\t\t\t\t<Inc><Code>(L:1:TU_anim_gear_blocks, number) ! (&gt;L:1:TU_anim_gear_blocks, number)</Code></Inc>",
    "\t\t\t\t<Dec><Code>0 (&gt;L:1:TU_anim_gear_blocks, number)</Code></Dec>",
    "\t\t\t\t<Set><Code>p0 0.5 &gt; (&gt;L:1:TU_anim_gear_blocks, number)</Code><Parameters><Param Type=\"Float\" RPN=\"True\">p0</Param></Parameters></Set>",
    "\t\t\t</Preset>",
  ].join("\n");
  const evWithGround = ev[0].replace("</Presets>", groundPresets + "\n\t\t</Presets>");
  const end = xml.lastIndexOf("</Behaviors>");
  if (end < 0) throw new Error("tu154_interior.xml: missing </Behaviors>");
  xml = xml.slice(0, end) + "\t\t" + evWithGround.replace(/\n/g, "\n\t") + "\n\t" + xml.slice(end);
  return { xml, mirrored };
}
// Window glass.
function splitEng2Fan(gl, bin0) {
  const srcNames = [
    "EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_0_b001",
    "EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_0_b002",
  ];
  const srcNodes = srcNames.map(nm => {
    const idx = gl.nodes.findIndex(n => n.name === nm);
    if (idx < 0 || gl.nodes[idx].mesh === undefined) throw new Error(`splitEng2Fan: missing source node ${nm}`);
    return gl.nodes[idx];
  });
  // Exact shaft geometry (glTF frame: +X left, +Y up, +Z forward)
  const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const basis3 = (ax) => {
    const z = norm3(ax);
    const x = norm3(cross3([0, 1, 0], z));
    const y = cross3(z, x);
    return [x, y, z];  // columns
  };
  const A1 = norm3([0.0697, 0.0175, 0.9974]);
  const A2 = norm3([0.0, 0.06555, 0.99785]);
  const AXIS = [-A2[0], -A2[1], -A2[2]];  // aft-pointing spin axis (same rotation sense as Engines #1 and #3)
  const B1 = basis3(A1), B2 = basis3(A2);
  const R12 = [0, 1, 2].map(r => [0, 1, 2].map(c => B2[0][r] * B1[0][c] + B2[1][r] * B1[1][c] + B2[2][r] * B1[2][c]));
  const mulR = (v) => [
    R12[0][0] * v[0] + R12[0][1] * v[1] + R12[0][2] * v[2],
    R12[1][0] * v[0] + R12[1][1] * v[1] + R12[1][2] * v[2],
    R12[2][0] * v[0] + R12[2][1] * v[1] + R12[2][2] * v[2],
  ];
  // Reference centers on each engine's shaft at the fan blade plane (0.1304 m aft of front IGV ring center)
  const S1_FAN = [3.33309, -1.47631, -7.40560];
  const PIVOT = [0.0, -0.97605, -12.41668];
  const refPrim = gl.meshes[srcNodes[0].mesh].primitives[0];
  const refPa = gl.accessors[refPrim.attributes.POSITION];
  const refPbv = gl.bufferViews[refPa.bufferView];
  const vStride = refPbv.byteStride || 36;
  const tanRel = (gl.accessors[refPrim.attributes.TANGENT].byteOffset || 0) - (refPa.byteOffset || 0);
  const nrmRel = (gl.accessors[refPrim.attributes.NORMAL].byteOffset || 0) - (refPa.byteOffset || 0);
  const clampI8 = (x) => Math.max(-127, Math.min(127, Math.round(x)));
  const rotI8 = (buf, off) => {
    const v = [buf.readInt8(off), buf.readInt8(off + 1), buf.readInt8(off + 2)];
    const r = mulR(v);
    buf.writeInt8(clampI8(r[0]), off);
    buf.writeInt8(clampI8(r[1]), off + 1);
    buf.writeInt8(clampI8(r[2]), off + 2);
  };
  let totalVerts = 0;
  let totalIdx = 0;
  for (const nd of srcNodes) {
    const pr = gl.meshes[nd.mesh].primitives[0];
    totalVerts += gl.accessors[pr.attributes.POSITION].count;
    totalIdx += gl.accessors[pr.indices].count;
  }
  const vBuf = Buffer.alloc(totalVerts * vStride);
  const idxBuf = Buffer.alloc(totalIdx * 2);
  let vCursor = 0, iCursor = 0;
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  let iMn = 65535, iMx = 0;
  for (const nd of srcNodes) {
    const tr = nd.translation || [0, 0, 0];
    const pr = gl.meshes[nd.mesh].primitives[0];
    const pa = gl.accessors[pr.attributes.POSITION], pbv = gl.bufferViews[pa.bufferView];
    const ia = gl.accessors[pr.indices], ibv = gl.bufferViews[ia.bufferView];
    if (pa.componentType !== 5126 || ia.componentType !== 5123 || (pbv.byteStride || 36) !== vStride) {
      throw new Error(`splitEng2Fan: unexpected primitive layout on ${nd.name}`);
    }
    const pBase = (pbv.byteOffset || 0) + (pa.byteOffset || 0);
    const iBase = (ibv.byteOffset || 0) + (ia.byteOffset || 0);
    for (let i = 0; i < pa.count; i++) {
      const dstOff = (vCursor + i) * vStride;
      bin0.copy(vBuf, dstOff, pBase + i * vStride, pBase + i * vStride + vStride);
      const wx = bin0.readFloatLE(pBase + i * vStride) + tr[0] - S1_FAN[0];
      const wy = bin0.readFloatLE(pBase + i * vStride + 4) + tr[1] - S1_FAN[1];
      const wz = bin0.readFloatLE(pBase + i * vStride + 8) + tr[2] - S1_FAN[2];
      const lp = mulR([wx, wy, wz]);
      for (let c = 0; c < 3; c++) {
        vBuf.writeFloatLE(lp[c], dstOff + c * 4);
        if (lp[c] < mn[c]) mn[c] = lp[c];
        if (lp[c] > mx[c]) mx[c] = lp[c];
      }
      rotI8(vBuf, dstOff + tanRel);
      rotI8(vBuf, dstOff + nrmRel);
    }
    for (let k = 0; k < ia.count; k++) {
      const nv = vCursor + bin0.readUInt16LE(iBase + k * 2);
      idxBuf.writeUInt16LE(nv, (iCursor + k) * 2);
      if (nv < iMn) iMn = nv;
      if (nv > iMx) iMx = nv;
    }
    vCursor += pa.count;
    iCursor += ia.count;
  }
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(Buffer.from(bin0));
  const appendView = (buf, target, byteStride) => {
    const bv = { buffer: 0, byteOffset: out.length, byteLength: buf.length };
    if (target) bv.target = target;
    if (byteStride) bv.byteStride = byteStride;
    gl.bufferViews.push(bv);
    out = pad(Buffer.concat([out, buf]));
    return gl.bufferViews.length - 1;
  };
  const appendAcc = (bv, ct, count, type, extra) => {
    gl.accessors.push(Object.assign({ bufferView: bv, componentType: ct, count, type }, extra || {}));
    return gl.accessors.length - 1;
  };
  const vBv = appendView(vBuf, 34962, vStride);
  gl.bufferViews[vBv].name = "BufferViewVertexND";
  const newAttrs = {};
  for (const attr of Object.keys(refPrim.attributes)) {
    const sa = gl.accessors[refPrim.attributes[attr]];
    const relOff = (sa.byteOffset || 0) - (refPa.byteOffset || 0);
    const extra = attr === "POSITION" ? { min: mn, max: mx } : {};
    if (relOff > 0) extra.byteOffset = relOff;
    newAttrs[attr] = appendAcc(vBv, sa.componentType, totalVerts, sa.type, extra);
  }
  const idxBv = appendView(idxBuf, 34963);
  gl.bufferViews[idxBv].name = "BufferViewIndexU16";
  const idxAcc = appendAcc(idxBv, 5123, totalIdx, "SCALAR", { min: [iMn], max: [iMx] });
  const nodeName = "EX_EN_XP_flightmodel2_engines_engine_rotation_angle_deg_1";
  const newPrim = {
    attributes: newAttrs,
    indices: idxAcc,
    material: refPrim.material,
    mode: 4,
    extras: {
      ASOBO_primitive: Object.assign({}, (refPrim.extras && refPrim.extras.ASOBO_primitive) || { UV2Length: 0, UVLength: 0, VertexType: "VTX", VertexVersion: 2 }, {
        PrimitiveCount: totalIdx / 3,
        VertexCount: totalVerts,
      }),
    },
  };
  const newMeshIdx = gl.meshes.push({ name: nodeName, primitives: [newPrim] }) - 1;
  const newNodeIdx = gl.nodes.push({
    name: nodeName,
    mesh: newMeshIdx,
    translation: PIVOT.slice(),
    rotation: [0, 0, 0, 1],
    extensions: { ASOBO_unique_id: { id: nodeName } },
  }) - 1;
  gl.scenes[gl.scene || 0].nodes.push(newNodeIdx);
  // 7-keyframe 360-deg quaternion rotation animation (0..15 s @ 24 fps = Length 360) around Engine #2 shaft axis
  const times = [0, 2.5, 5.0, 7.5, 10.0, 12.5, 15.0];
  const tBuf = Buffer.alloc(times.length * 4);
  const qBuf = Buffer.alloc(times.length * 16);
  for (let i = 0; i < times.length; i++) {
    tBuf.writeFloatLE(times[i], i * 4);
    const half = (i * Math.PI) / 6;  // 0, 30, 60, 90, 120, 150, 180 deg -> full 360 deg
    const s = Math.sin(half), c = Math.cos(half);
    qBuf.writeFloatLE(AXIS[0] * s, i * 16);
    qBuf.writeFloatLE(AXIS[1] * s, i * 16 + 4);
    qBuf.writeFloatLE(AXIS[2] * s, i * 16 + 8);
    qBuf.writeFloatLE(c, i * 16 + 12);
  }
  const tAcc = appendAcc(appendView(tBuf), 5126, times.length, "SCALAR", { min: [0], max: [15] });
  const qAcc = appendAcc(appendView(qBuf), 5126, times.length, "VEC4");
  gl.animations = gl.animations || [];
  gl.animations.push({
    name: "EXW_XP_flightmodel2_engines_engine_rotation_angle_deg_1",
    channels: [{ sampler: 0, target: { node: newNodeIdx, path: "rotation" } }],
    samplers: [{ input: tAcc, interpolation: "LINEAR", output: qAcc }],
  });
  gl.buffers[0].byteLength = out.length;
  return { bin: out, tris: totalIdx / 3, verts: totalVerts };
}
function patchControlSurfaceAnims(gl, bin) {
  const eat = JSON.parse(fs.readFileSync(path.join(EXT_OUT, "ext_anim_table.json"), "utf8"));
  const tracks = new Set([
    "EX_anim_elev_anim_L",
    "EX_anim_elev_anim_R",
    "EX_anim_rudder_anim",
    "EX_XP_flightmodel_controls_wing3l_ail1def",
    "EX_XP_flightmodel_controls_wing3r_ail1def",
  ]);
  const trackKeys = new Map();
  for (const nd of eat.nodes || []) {
    for (const st of nd.stages || []) {
      if (tracks.has(st.track) && st.keys && st.keys.length) {
        trackKeys.set(st.track, st.keys);
      }
    }
  }
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(bin);
  const appendView = (buf) => {
    const bv = { buffer: 0, byteOffset: out.length, byteLength: buf.length };
    gl.bufferViews.push(bv);
    out = pad(Buffer.concat([out, buf]));
    return gl.bufferViews.length - 1;
  };
  const appendAcc = (bv, ct, count, type, extra) => {
    gl.accessors.push(Object.assign({ bufferView: bv, componentType: ct, count, type }, extra || {}));
    return gl.accessors.length - 1;
  };
  let patched = 0;
  for (const anim of gl.animations || []) {
    const keys = trackKeys.get(anim.name);
    if (!keys) continue;
    const tBuf = Buffer.alloc(keys.length * 4);
    const qBuf = Buffer.alloc(keys.length * 16);
    let tMin = 1e9, tMax = -1e9;
    for (let i = 0; i < keys.length; i++) {
      const t = keys[i].frame / 24.0;
      tBuf.writeFloatLE(t, i * 4);
      if (t < tMin) tMin = t;
      if (t > tMax) tMax = t;
      const [w, bx, by, bz] = keys[i].quat_wxyz;
      qBuf.writeFloatLE(bx, i * 16);
      qBuf.writeFloatLE(bz, i * 16 + 4);
      qBuf.writeFloatLE(-by, i * 16 + 8);
      qBuf.writeFloatLE(w, i * 16 + 12);
    }
    const tAcc = appendAcc(appendView(tBuf), 5126, keys.length, "SCALAR", { min: [tMin], max: [tMax] });
    const qAcc = appendAcc(appendView(qBuf), 5126, keys.length, "VEC4");
    for (const ch of anim.channels || []) {
      const samp = anim.samplers[ch.sampler];
      if (ch.target.path === "rotation") {
        samp.input = tAcc;
        samp.output = qAcc;
      } else if (ch.target.path === "translation") {
        const oldAcc = gl.accessors[samp.output];
        const oldBv = gl.bufferViews[oldAcc.bufferView];
        const off = (oldBv.byteOffset || 0) + (oldAcc.byteOffset || 0);
        const v0 = [bin.readFloatLE(off), bin.readFloatLE(off + 4), bin.readFloatLE(off + 8)];
        const trBuf = Buffer.alloc(keys.length * 12);
        for (let i = 0; i < keys.length; i++) {
          trBuf.writeFloatLE(v0[0], i * 12);
          trBuf.writeFloatLE(v0[1], i * 12 + 4);
          trBuf.writeFloatLE(v0[2], i * 12 + 8);
        }
        samp.input = tAcc;
        samp.output = appendAcc(appendView(trBuf), 5126, keys.length, "VEC3");
      }
    }
    patched++;
  }
  if (patched !== 5) {
    throw new Error(`patchControlSurfaceAnims: patched ${patched}/5 control-surface animations`);
  }
  gl.buffers[0].byteLength = out.length;
  return { bin: out, patched };
}
const WING_REG_DECAL_NODES = [
  "EX_WI_anim_wing_flx_right_b044",
  "EX_WI_anim_wing_flx_left_b046",
];
function patchWingRegistrationDecals(gl) {
  const wingMatIdx = gl.materials.findIndex(x => x.name === "TU_WINGS");
  if (wingMatIdx < 0) throw new Error("patchWingRegistrationDecals: TU_WINGS material missing");
  const baseTex = gl.materials[wingMatIdx]?.pbrMetallicRoughness?.baseColorTexture;
  if (!baseTex || baseTex.index === undefined) {
    throw new Error("patchWingRegistrationDecals: TU_WINGS missing baseColorTexture");
  }
  const decalMat = {
    name: "TU_WINGS_DECAL",
    pbrMetallicRoughness: {
      baseColorFactor: [1.0, 1.0, 1.0, 1.0],
      metallicFactor: 0.0,
      roughnessFactor: 0.45,
      baseColorTexture: { index: baseTex.index },
    },
    alphaMode: "BLEND",
    extensions: {
      ASOBO_material_draw_order: { drawOrderOffset: 8 },
      ASOBO_material_geometry_decal: {
        mode: "default",
        blendSharpnessFactor: 1.0,
        baseColorBlendFactor: 1.0,
        metallicBlendFactor: 0.0,
        roughnessBlendFactor: 0.0,
        normalBlendFactor: 0.0,
        emissiveBlendFactor: 0.0,
        occlusionBlendFactor: 0.0,
        normalOverrideFactor: 0.0,
        decalChan0: false,
        decalChan1: false,
        decalChan2: true,
      },
      ASOBO_material_shadow_options: { noCastShadow: true },
    },
  };
  const decalMatIdx = gl.materials.push(decalMat) - 1;
  let patchedPrims = 0;
  for (const name of WING_REG_DECAL_NODES) {
    const nd = gl.nodes.find(n => n.name === name);
    if (!nd || nd.mesh === undefined) {
      throw new Error(`patchWingRegistrationDecals: missing mesh node ${name}`);
    }
    const mesh = gl.meshes[nd.mesh];
    for (const p of mesh.primitives) {
      if (p.material !== wingMatIdx) {
        throw new Error(`patchWingRegistrationDecals: unexpected material ${p.material} on ${name}`);
      }
      p.material = decalMatIdx;
      patchedPrims++;
    }
  }
  gl.extensionsUsed = Array.from(new Set([
    ...(gl.extensionsUsed || []),
    "ASOBO_material_draw_order",
    "ASOBO_material_geometry_decal",
    "ASOBO_material_shadow_options",
  ])).sort();
  return { nodes: WING_REG_DECAL_NODES.length, primitives: patchedPrims, materialIndex: decalMatIdx };
}
function patchExteriorGltf(srcGltf, srcBin, dstGltf) {
  const gl = JSON.parse(fs.readFileSync(srcGltf, "utf8"));
  const bin0 = fs.readFileSync(srcBin);
  const m = gl.materials.find(x => x.name === "TU_GLASS");
  if (!m) throw new Error("TU_GLASS material missing in " + srcGltf);
  m.pbrMetallicRoughness = { baseColorFactor: [0.8, 0.8, 0.8, 0.02], metallicFactor: 0, roughnessFactor: 0.07 };
  delete m.normalTexture;
  delete m.occlusionTexture;
  m.alphaMode = "BLEND";
  m.extensions = Object.assign({}, m.extensions, {
    ASOBO_material_glass_v2: { glassWidth: 0.003 },
    ASOBO_material_shadow_options: { noCastShadow: true },
  });
  gl.extensionsUsed = Array.from(new Set([...(gl.extensionsUsed || []), "ASOBO_material_glass_v2", "ASOBO_material_shadow_options"]));
  const wingDecals = patchWingRegistrationDecals(gl);
  const eng2 = splitEng2Fan(gl, bin0);
  const surf = patchControlSurfaceAnims(gl, eng2.bin);
  const smokeMade = addTyreSmokeNodes(gl, surf.bin);
  const vapourMade = addWingVapourNodes(gl);
  const surgeMade = addSurgeVfxNodes(gl);
  const heatMade = addHeatVfxNodes(gl);
  const lit = litMaterials(gl);
  for (const m of gl.materials) {
    if (!m.name || !m.name.startsWith("TU_LAMPS_") || !m.emissiveTexture) continue;
    const s = m.name.startsWith("TU_LAMPS_LANDING_LIGHTS_SWITCH") ? 500 : 150;
    m.emissiveFactor = [s, s, s];
  }
  fs.writeFileSync(dstGltf, JSON.stringify(gl));
  return { gl, bin: surf.bin, eng2, lit, smokeMade, vapourMade, surgeMade, heatMade, wingDecals };
}
const SCREEN_EMISSIVE = 1000;
let SCREEN_NODES = [];
function screenEmissive(xml) {
  const code = "(A:GLASSCOCKPIT AUTOMATIC BRIGHTNESS, percent over 100) s0 0.8 r - 0.6 / 0 max 1 min 4 * 5 r - l0 * " +
    "(L:1:TU154_EMIS_GAIN_SCR, number) d 0 == if{ p 1 } *";
  const comps = SCREEN_NODES.map(n => `\t\t\t<Component ID="TU154_CKES_${n}" Node="${n}"><Material><EmissiveFactor><Parameter><Code>${code}</Code></Parameter></EmissiveFactor></Material></Component>`);
  const idx = xml.lastIndexOf("</Behaviors>");
  if (idx < 0) throw new Error("tu154_interior.xml: no </Behaviors>");
  return xml.slice(0, idx) + `\t\t<Component ID="TU154_CK_SCREENS">\n` + comps.join("\n") + `\n\t\t</Component>\n\t` + xml.slice(idx);
}
function patchInteriorGltf(srcGltf) {
  const gl = JSON.parse(fs.readFileSync(srcGltf, "utf8"));
  const m = gl.materials.find(x => x.name === "TU154_PANEL");
  if (!m) throw new Error("TU154_INTERIOR.gltf: missing TU154_PANEL material for VCockpit");
  for (const k of Object.keys(m)) if (k !== "name") delete m[k];
  // Screens: base 1000, scaled by time of day in the interior XML (screenEmissive).
  const mi = gl.materials.indexOf(m);
  // Felis panel faces the Dec 6 export made click boxes: CKD_PN_19889 TCAS control unit screen, CKD_PN_19723 KLN 90B screen.
  for (const name of ["CKD_PN_19889", "CKD_PN_19723"]) {
    const nd = gl.nodes.find(n => n.name === name);
    if (nd && nd.mesh !== undefined) for (const p of gl.meshes[nd.mesh].primitives) p.material = mi;
  }
  const gnsFace = gl.nodes.find(n => n.name === "CKD_PN_19996");
  if (gnsFace) delete gnsFace.mesh;
  SCREEN_NODES = gl.nodes.filter(n => n.mesh !== undefined && gl.meshes[n.mesh].primitives.some(p => p.material === mi)).map(n => n.name);
  if (!SCREEN_NODES.length) throw new Error("TU154_INTERIOR.gltf: no node uses TU154_PANEL");
  Object.assign(m, {
    emissiveFactor: [SCREEN_EMISSIVE, SCREEN_EMISSIVE, SCREEN_EMISSIVE],
    pbrMetallicRoughness: { roughnessFactor: 0.0 },
    extensions: { ASOBO_material_emissive: {} },
  });
  gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_material_emissive"])].sort();
  // Instrument glass (CKS_GL, 3400 tris over every dial).
  const ckg = gl.materials.find(x => x.name === "TU_CK_COCKPIT_GLASS");
  if (!ckg) throw new Error("TU154_INTERIOR.gltf: missing TU_CK_COCKPIT_GLASS material");
  ckg.pbrMetallicRoughness = { baseColorFactor: [0.016, 0.018, 0.02, 29 / 255], metallicFactor: 0, roughnessFactor: 28 / 255 };
  delete ckg.normalTexture;
  delete ckg.occlusionTexture;
  ckg.alphaMode = "BLEND";
  ckg.extensions = Object.assign({}, ckg.extensions, { ASOBO_material_shadow_options: { noCastShadow: true } });
  gl.extensionsUsed = [...new Set([...(gl.extensionsUsed || []), "ASOBO_material_shadow_options"])].sort();
  gl.nodes.push({ name: "ATTACH_GNS430", translation: [-0.2189, -1.8267, 21.6732], extensions: { ASOBO_unique_id: { id: "ATTACH_GNS430" } } });
  gl.scenes[gl.scene || 0].nodes.push(gl.nodes.length - 1);
  gl.nodes.push({ name: "ATTACH_UNS1", translation: [0.005, -2.0517, 21.18], extensions: { ASOBO_unique_id: { id: "ATTACH_UNS1" } } });
  gl.scenes[gl.scene || 0].nodes.push(gl.nodes.length - 1);
  return gl;
}
// The UNS-1 replaces Felis' NVU indicator block (B-52 counters) on the pedestal, as on the real aircraft.
const NVU_DROP_MESH = /^(CK_C1R?_nvu_(current|next)_|CK_C1R?_nvu_[sz][12]_.*cap_|CKL_CPR?_lights_nvu_[12]_active)/;
const NVU_CUT_NODES = /^(CKS_C1R?|CKS_CPR?|CKL_CPR?_lights_mid_left_panel_int_001)$/;
const UNS_AFT_STRIP = { x0: -0.0760, x1: 0.0860, z0: 21.070, z1: 21.1004, yMin: -2.0620 };
const NVU_BOX = { x0: -0.067, x1: 0.077, z0: 21.10, z1: 21.26, yMin: -2.0590, yMax: -2.0 };
// The sim's UNS-1 case (workingtitle_fms_universal LOD0 FPCDU_PANEL at ATTACH_UNS1, measured in Blender): x -0.0667..
const UNS_CASE = { x0: -0.0667, x1: 0.0767, z0: 21.1004, z1: 21.2603, r: 0.003 };
const UNS_FRAME = { gap: 0.0006, wall: 0.0055, chamfer: 0.0012, yB: -2.0600, yT: -2.0516 };
const UNS_FRAME_BOX = { x0: UNS_CASE.x0 - UNS_FRAME.wall, x1: UNS_CASE.x1 + UNS_FRAME.wall,
  z0: UNS_CASE.z0 - UNS_FRAME.wall, z1: UNS_CASE.z1 + UNS_FRAME.wall, yLow: -2.0590, yHigh: -2.0296, yFloor: -2.30,
  c1Margin: 0.010 };
function splitNvuBlock(gl, bin) {
  const rep = { dropNodes: [], staticNodes: [], cutTris: 0, reachTris: 0, aftStripTris: 0 };
  const parent = new Map();
  gl.nodes.forEach((n, i) => (n.children || []).forEach(c => parent.set(c, i)));
  const worldT = (i) => {
    const t = [0, 0, 0];
    for (let k = i; k !== undefined; k = parent.get(k)) {
      const n = gl.nodes[k];
      if (n.rotation || n.scale || n.matrix) throw new Error("splitNvuBlock: unexpected rotation/scale on " + n.name);
      const tr = n.translation || [0, 0, 0];
      t[0] += tr[0]; t[1] += tr[1]; t[2] += tr[2];
    }
    return t;
  };
  const cutRoots = new Set();
  gl.nodes.forEach((n, i) => {
    if (NVU_DROP_MESH.test(n.name || "") && n.mesh !== undefined) rep.dropNodes.push(n.name);
    if (NVU_CUT_NODES.test(n.name || "")) cutRoots.add(i);
  });
  const cut = new Set();
  const addTree = (i) => { cut.add(i); (gl.nodes[i].children || []).forEach(addTree); };
  cutRoots.forEach(addTree);
  if (cut.size < 4) throw new Error("splitNvuBlock: static meshes not found");
  const B = NVU_BOX;
  const mg = new Map();
  const c1 = new Set();
  gl.nodes.forEach((n, i) => { if (/^CKS_C1R?$/.test(n.name || "")) c1.add(i); });
  const addC1 = (i) => { mg.set(i, UNS_FRAME_BOX.c1Margin); (gl.nodes[i].children || []).forEach(addC1); };
  c1.forEach(addC1);
  const lit = new Set();
  gl.nodes.forEach((n, i) => { if (/^CKL_CPR?_lights_mid_left_panel_int_001$/.test(n.name || "")) lit.add(i); });
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  const extraBufs = [];
  let tailOff = bin.length + ((4 - (bin.length % 4)) % 4);
  if (tailOff > bin.length) extraBufs.push(Buffer.alloc(tailOff - bin.length));
  for (const i of cut) {
    const n = gl.nodes[i];
    if (n.mesh === undefined) continue;
    const t = worldT(i);
    const newPrims = [];
    for (const p of gl.meshes[n.mesh].primitives) {
      const pa = gl.accessors[p.attributes.POSITION], ia = gl.accessors[p.indices];
      const pv = gl.bufferViews[pa.bufferView], iv = gl.bufferViews[ia.bufferView];
      if (pa.componentType !== 5126 || ia.componentType !== 5123 || (p.mode !== undefined && p.mode !== 4)) {
        throw new Error("splitNvuBlock: unexpected primitive layout on " + n.name);
      }
      const stride = pv.byteStride || 12;
      const pBase = (pv.byteOffset || 0) + (pa.byteOffset || 0);
      const iBase = (iv.byteOffset || 0) + (ia.byteOffset || 0);
      const pos = (v, c) => bin.readFloatLE(pBase + v * stride + c * 4) + t[c];
      const cutIdx = [];
      for (let k = 0; k + 2 < ia.count; k += 3) {
        const o = iBase + k * 2;
        const a = bin.readUInt16LE(o), b = bin.readUInt16LE(o + 2), c = bin.readUInt16LE(o + 4);
        if (a === b && b === c) continue;
        const cx = (pos(a, 0) + pos(b, 0) + pos(c, 0)) / 3;
        const cy = (pos(a, 1) + pos(b, 1) + pos(c, 1)) / 3;
        const cz = (pos(a, 2) + pos(b, 2) + pos(c, 2)) / 3;
        const F = UNS_FRAME_BOX, m = mg.get(i) || 0;
        const xs = [pos(a, 0), pos(b, 0), pos(c, 0)], ys = [pos(a, 1), pos(b, 1), pos(c, 1)], zs = [pos(a, 2), pos(b, 2), pos(c, 2)];
        const reach = Math.max(...xs) > F.x0 - m && Math.min(...xs) < F.x1 + m && Math.max(...zs) > F.z0 - m && Math.min(...zs) < F.z1 + m &&
          Math.max(...ys) > F.yLow && Math.max(...ys) <= F.yHigh && Math.min(...ys) > F.yFloor;
        const inBox = cx > B.x0 && cx < B.x1 && cz > B.z0 && cz < B.z1 && cy > B.yMin && cy < B.yMax;
        const A = UNS_AFT_STRIP;
        const aft = lit.has(i) && cx > A.x0 && cx < A.x1 && cz > A.z0 && cz < A.z1 && cy > A.yMin;
        if (aft) rep.aftStripTris++;
        if (inBox || reach || aft) {
          cutIdx.push(a, b, c);
          bin.writeUInt16LE(a, o + 2); bin.writeUInt16LE(a, o + 4);
          rep.cutTris++;
          if (!inBox) rep.reachTris++;
        }
      }
      if (cutIdx.length > 0) {
        const idxBuf = Buffer.alloc(cutIdx.length * 2);
        let mn = 65535, mx = 0;
        for (let q = 0; q < cutIdx.length; q++) {
          idxBuf.writeUInt16LE(cutIdx[q], q * 2);
          if (cutIdx[q] < mn) mn = cutIdx[q];
          if (cutIdx[q] > mx) mx = cutIdx[q];
        }
        const bvIdx = gl.bufferViews.push({ buffer: 0, byteOffset: tailOff, byteLength: idxBuf.length, target: 34963 }) - 1;
        const padded = pad(idxBuf);
        extraBufs.push(padded);
        tailOff += padded.length;
        const accIdx = gl.accessors.push({ bufferView: bvIdx, componentType: 5123, count: cutIdx.length, type: "SCALAR", min: [mn], max: [mx] }) - 1;
        const np = { attributes: Object.assign({}, p.attributes), indices: accIdx, material: p.material, mode: p.mode !== undefined ? p.mode : 4 };
        if (p.extras && p.extras.ASOBO_primitive) {
          np.extras = { ASOBO_primitive: Object.assign({}, p.extras.ASOBO_primitive, { PrimitiveCount: cutIdx.length / 3 }) };
        }
        newPrims.push(np);
      }
    }
    if (newPrims.length > 0) {
      const name = `TU154_NVU_BLK_${n.name}`;
      const mIdx = gl.meshes.push({ name, primitives: newPrims }) - 1;
      const nodeObj = { name, mesh: mIdx, extensions: { ASOBO_unique_id: { id: name } } };
      if (n.translation) nodeObj.translation = n.translation.slice();
      const nIdx = gl.nodes.push(nodeObj) - 1;
      if (parent.has(i)) {
        const pNode = gl.nodes[parent.get(i)];
        (pNode.children = pNode.children || []).push(nIdx);
      } else {
        gl.scenes[gl.scene || 0].nodes.push(nIdx);
      }
      rep.staticNodes.push({
        name,
        srcName: n.name,
        isRus: /(?:C1R|CPR)(?:_|$)/.test(n.name),
        isBacklight: /^CKL_CPR?_lights_mid_left_panel_int_001$/.test(n.name),
      });
    }
  }
  const out = extraBufs.length > 0 ? Buffer.concat([bin, ...extraBufs]) : bin;
  gl.buffers[0].byteLength = out.length;
  rep.bin = out;
  return rep;
}
// 2-keyframe hide/show animations on ATTACH_UNS1 & ATTACH_GNS430 so SIM_ATTACHMENT units retract cleanly below the console floor at 0.001 scale when switched off in EFB Settings.
const KLN_SLOT_CHILD = "CKD_PN_19723";
function addAttachToggleAnims(gl, bin) {
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(bin);
  const addF32 = (arr, type, minMax) => {
    const b = Buffer.alloc(arr.length * 4);
    for (let i = 0; i < arr.length; i++) b.writeFloatLE(arr[i], i * 4);
    const bv = gl.bufferViews.push({ buffer: 0, byteOffset: out.length, byteLength: b.length }) - 1;
    out = pad(Buffer.concat([out, b]));
    const count = type === "SCALAR" ? arr.length : arr.length / 3;
    const acc = { bufferView: bv, componentType: 5126, count, type };
    if (minMax) { acc.min = minMax[0]; acc.max = minMax[1]; }
    return gl.accessors.push(acc) - 1;
  };
  gl.animations = gl.animations || [];
  const tAcc = addF32([0.0, 1.0], "SCALAR", [[0.0], [1.0]]);
  const sAcc = addF32([0.001, 0.001, 0.001, 1.0, 1.0, 1.0], "VEC3", [[0.001, 0.001, 0.001], [1.0, 1.0, 1.0]]);
  const klnChild = gl.nodes.findIndex((x) => x.name === KLN_SLOT_CHILD);
  const klnSlot = gl.nodes.findIndex((x) => (x.children || []).includes(klnChild));
  if (klnChild < 0 || klnSlot < 0) throw new Error("addAttachToggleAnims: KLN slot node not found");
  const ks = gl.nodes[klnSlot];
  if (ks.rotation || ks.scale || ks.matrix || ks.mesh !== undefined || gl.nodes.some((x) => (x.children || []).includes(klnSlot)))
    throw new Error("addAttachToggleAnims: KLN slot node " + ks.name + " is not a plain root group");
  if (gl.animations.some((a) => a.channels.some((c) => c.target.node === klnSlot)))
    throw new Error("addAttachToggleAnims: KLN slot node " + ks.name + " is already animated");
  for (const [nodeName, animName] of [
    ["ATTACH_UNS1", "TU154_ANIM_ATTACH_UNS1"],
    ["ATTACH_GNS430", "TU154_ANIM_ATTACH_GNS430"],
    [ks.name, "TU154_ANIM_KLN_SLOT"],
  ]) {
    const ni = gl.nodes.findIndex((x) => x.name === nodeName);
    if (ni < 0) throw new Error("addAttachToggleAnims: missing " + nodeName);
    const tr = gl.nodes[ni].translation || [0, 0, 0];
    const hid = [tr[0], tr[1] - 0.35, tr[2]];
    const trAcc = addF32([...hid, ...tr], "VEC3", [
      [Math.min(hid[0], tr[0]), Math.min(hid[1], tr[1]), Math.min(hid[2], tr[2])],
      [Math.max(hid[0], tr[0]), Math.max(hid[1], tr[1]), Math.max(hid[2], tr[2])],
    ]);
    gl.animations.push({
      name: animName,
      channels: [
        { sampler: 0, target: { node: ni, path: "translation" } },
        { sampler: 1, target: { node: ni, path: "scale" } },
      ],
      samplers: [
        { input: tAcc, interpolation: "LINEAR", output: trAcc },
        { input: tAcc, interpolation: "LINEAR", output: sAcc },
      ],
    });
  }
  gl.buffers[0].byteLength = out.length;
  return { bin: out, klnSlot: ks.name };
}
// Mounting frame round the UNS-1.
function addUnsFrame(gl, bin) {
  const C = UNS_CASE, F = UNS_FRAME;
  const mat = gl.materials.findIndex(m => m.name === "TU_CK_COCKPIT_CENTER_PANEL");
  if (mat < 0) throw new Error("addUnsFrame: TU_CK_COCKPIT_CENTER_PANEL not found");
  const SEG = 6;
  // rounded rectangle offset by d from the case outline: points [x, z] and their outward normals, counter-clockwise
  const ring = (d) => {
    const r = C.r + d, pts = [];
    const corners = [[C.x1 - C.r, C.z1 - C.r, 0], [C.x0 + C.r, C.z1 - C.r, 90], [C.x0 + C.r, C.z0 + C.r, 180], [C.x1 - C.r, C.z0 + C.r, 270]];
    for (const [cx, cz, a0] of corners) {
      for (let s = 0; s <= SEG; s++) {
        const a = (a0 + 90 * s / SEG) * Math.PI / 180, nx = Math.cos(a), nz = Math.sin(a);
        pts.push({ x: cx + r * nx, z: cz + r * nz, nx, nz });
      }
    }
    return pts;
  };
  const inner = ring(F.gap), top = ring(F.wall - F.chamfer), outer = ring(F.wall);
  const P = [], N = [], I = [];
  const UV = [0.5037, 0.6093];
  // one strip between two rings (same point count): each vertex its own normal from nrm(point)
  const strip = (ra, ya, rb, yb, nrm) => {
    const base = P.length / 3, n = ra.length;
    for (let k = 0; k < n; k++) {
      for (const [r, y] of [[ra, ya], [rb, yb]]) {
        P.push(r[k].x, y, r[k].z);
        const v = nrm(r[k]); const l = Math.hypot(v[0], v[1], v[2]); N.push(v[0] / l, v[1] / l, v[2] / l);
      }
    }
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const a = base + 2 * k, b = base + 2 * k + 1, c = base + 2 * k2, d = base + 2 * k2 + 1;
      for (const t of [[a, b, c], [c, b, d]]) {
        // wind each triangle for MSFS 2024 VTX-v2 CW front faces: dot(cross(p1-p0, p2-p0), n) <= 0
        const p = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
        const [p0, p1, p2] = t.map(p);
        const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const nn = [N[3 * t[0]], N[3 * t[0] + 1], N[3 * t[0] + 2]];
        I.push(...(fn[0] * nn[0] + fn[1] * nn[1] + fn[2] * nn[2] <= 0 ? t : [t[0], t[2], t[1]]));
      }
    }
  };
  const yC = F.yT - F.chamfer;
  strip(inner, F.yT - 0.004, inner, F.yT, (q) => [-q.nx, 0, -q.nz]);  // inner wall, facing the case
  strip(inner, F.yT, top, F.yT, () => [0, 1, 0]);  // top
  strip(top, F.yT, outer, yC, (q) => [q.nx, 1, q.nz]);  // chamfer, 45 degrees
  strip(outer, yC, outer, F.yB, (q) => [q.nx, 0, q.nz]);  // outer wall
  const nV = P.length / 3;
  const f16 = (x) => {  // float -> IEEE half (round to nearest, enough for UVs in 0..1)
    const f = new Float32Array([x]), u = new Uint32Array(f.buffer)[0];
    const sgn = (u >>> 16) & 0x8000, e = ((u >>> 23) & 0xff) - 127 + 15, m = u & 0x7fffff;
    if (e <= 0) return sgn; if (e >= 31) return sgn | 0x7c00;
    return sgn | (e << 10) | ((m + 0x1000) >>> 13);
  };
  const i8 = (x) => Math.max(-127, Math.min(127, Math.round(x * 127)));
  const vb = Buffer.alloc(nV * 36), idx = Buffer.alloc(I.length * 2);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < nV; v++) {
    const o = v * 36, n = [N[3 * v], N[3 * v + 1], N[3 * v + 2]];
    for (let c = 0; c < 3; c++) {
      vb.writeFloatLE(P[3 * v + c], o + 4 * c);
      mn[c] = Math.min(mn[c], P[3 * v + c]); mx[c] = Math.max(mx[c], P[3 * v + c]);
    }
    // any unit tangent perpendicular to the normal (the paint has no normal map)
    const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let t = [ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]];
    const tl = Math.hypot(t[0], t[1], t[2]) || 1; t = t.map((x) => x / tl);
    t.forEach((x, k) => vb.writeInt8(i8(x), o + 12 + k)); vb.writeInt8(127, o + 15);
    n.forEach((x, k) => vb.writeInt8(i8(x), o + 16 + k)); vb.writeInt8(127, o + 19);
    vb.writeUInt16LE(f16(UV[0]), o + 20); vb.writeUInt16LE(f16(UV[1]), o + 22);
    vb.writeUInt16LE(f16(UV[0]), o + 24); vb.writeUInt16LE(f16(UV[1]), o + 26);
    for (let k = 0; k < 4; k++) vb.writeUInt16LE(0x3c00, o + 28 + 2 * k);
  }
  I.forEach((i, k) => idx.writeUInt16LE(i, k * 2));
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(bin);
  const view = (b, target, extra) => {
    gl.bufferViews.push(Object.assign({ buffer: 0, byteOffset: out.length, byteLength: b.length, target }, extra || {}));
    out = pad(Buffer.concat([out, b]));
    return gl.bufferViews.length - 1;
  };
  const acc = (bv, ct, count, type, extra) => { gl.accessors.push(Object.assign({ bufferView: bv, componentType: ct, count, type }, extra || {})); return gl.accessors.length - 1; };
  const vbv = view(vb, 34962, { byteStride: 36, name: "BufferViewVertexND" });
  const attrs = {
    POSITION: acc(vbv, 5126, nV, "VEC3", { min: mn, max: mx }),
    TANGENT: acc(vbv, 5120, nV, "VEC4", { byteOffset: 12 }),
    NORMAL: acc(vbv, 5120, nV, "VEC4", { byteOffset: 16 }),
    TEXCOORD_0: acc(vbv, 5122, nV, "VEC2", { byteOffset: 20 }),
    TEXCOORD_1: acc(vbv, 5122, nV, "VEC2", { byteOffset: 24 }),
    COLOR_0: acc(vbv, 5123, nV, "VEC4", { byteOffset: 28 }),
  };
  const aIdx = acc(view(idx, 34963, { name: "BufferViewIndexU16" }), 5123, I.length, "SCALAR");
  gl.meshes.push({ name: "TU154_UNS_FRAME", primitives: [{ attributes: attrs, indices: aIdx, material: mat, mode: 4,
    extras: { ASOBO_primitive: { PrimitiveCount: I.length / 3, UV2Length: 0, UVLength: 0, VertexCount: nV, VertexType: "VTX", VertexVersion: 2 } } }] });
  gl.nodes.push({ name: "TU154_UNS_FRAME", mesh: gl.meshes.length - 1, extensions: { ASOBO_unique_id: { id: "TU154_UNS_FRAME" } } });
  gl.scenes[gl.scene || 0].nodes.push(gl.nodes.length - 1);
  gl.buffers[0].byteLength = out.length;
  return { bin: out, verts: nV, tris: I.length / 3 };
}
// Read all local-space vertex positions across every primitive of a glTF node's mesh.
function readNodePositions(gl, bin, node) {
  if (!node || node.mesh === undefined) return [];
  const pts = [];
  for (const prim of gl.meshes[node.mesh].primitives) {
    const pa = gl.accessors[prim.attributes.POSITION];
    const pbv = gl.bufferViews[pa.bufferView];
    const stride = pbv.byteStride || 12;
    const pOff = (pbv.byteOffset || 0) + (pa.byteOffset || 0);
    for (let i = 0; i < pa.count; i++) {
      pts.push([
        bin.readFloatLE(pOff + i * stride),
        bin.readFloatLE(pOff + i * stride + 4),
        bin.readFloatLE(pOff + i * stride + 8),
      ]);
    }
  }
  return pts;
}
// Append an invisible TU154_CK_HIT box mesh primitive covering [mn-pad, mx+pad] and attach child nodes to each parent.
function appendHitboxNodes(gl, bin, matIdx, mn, mx, pad, targets, xform = null) {
  const [x0, y0, z0] = mn.map(v => v - pad);
  const [x1, y1, z1] = mx.map(v => v + pad);
  const faces = [
    { n: [1, 0, 0], q: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]] },
    { n: [-1, 0, 0], q: [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]] },
    { n: [0, 1, 0], q: [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]] },
    { n: [0, -1, 0], q: [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]] },
    { n: [0, 0, 1], q: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
    { n: [0, 0, -1], q: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]] },
  ];
  const P = [], N = [], I = [];
  for (const f of faces) {
    const base = P.length / 3;
    for (const pt of f.q) {
      P.push(pt[0], pt[1], pt[2]);
      N.push(f.n[0], f.n[1], f.n[2]);
    }
    for (const t of [[base, base + 1, base + 2], [base, base + 2, base + 3]]) {
      const p0 = [P[3 * t[0]], P[3 * t[0] + 1], P[3 * t[0] + 2]];
      const p1 = [P[3 * t[1]], P[3 * t[1] + 1], P[3 * t[1] + 2]];
      const p2 = [P[3 * t[2]], P[3 * t[2] + 1], P[3 * t[2] + 2]];
      const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
      const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const dot = fn[0] * f.n[0] + fn[1] * f.n[1] + fn[2] * f.n[2];
      I.push(...(dot <= 0 ? t : [t[0], t[2], t[1]]));
    }
  }
  const nV = P.length / 3;
  const i8 = (x) => Math.max(-127, Math.min(127, Math.round(x * 127)));
  const vb = Buffer.alloc(nV * 36), idx = Buffer.alloc(I.length * 2);
  for (let v = 0; v < nV; v++) {
    const o = v * 36, n = [N[3 * v], N[3 * v + 1], N[3 * v + 2]];
    vb.writeFloatLE(P[3 * v], o);
    vb.writeFloatLE(P[3 * v + 1], o + 4);
    vb.writeFloatLE(P[3 * v + 2], o + 8);
    const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let t = [ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]];
    const tl = Math.hypot(t[0], t[1], t[2]) || 1; t = t.map(x => x / tl);
    t.forEach((x, k) => vb.writeInt8(i8(x), o + 12 + k)); vb.writeInt8(127, o + 15);
    n.forEach((x, k) => vb.writeInt8(i8(x), o + 16 + k)); vb.writeInt8(127, o + 19);
    for (let k = 0; k < 4; k++) vb.writeUInt16LE(0, o + 20 + 2 * k);
    for (let k = 0; k < 4; k++) vb.writeUInt16LE(0x3c00, o + 28 + 2 * k);
  }
  I.forEach((v, k) => idx.writeUInt16LE(v, k * 2));
  const pad4 = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad4(bin);
  const view = (b, target, extra) => {
    gl.bufferViews.push(Object.assign({ buffer: 0, byteOffset: out.length, byteLength: b.length, target }, extra || {}));
    out = pad4(Buffer.concat([out, b]));
    return gl.bufferViews.length - 1;
  };
  const acc = (bv, ct, count, type, extra) => {
    gl.accessors.push(Object.assign({ bufferView: bv, componentType: ct, count, type }, extra || {}));
    return gl.accessors.length - 1;
  };
  const vbv = view(vb, 34962, { byteStride: 36, name: "BufferViewVertexND" });
  const attrs = {
    POSITION: acc(vbv, 5126, nV, "VEC3", { min: [x0, y0, z0], max: [x1, y1, z1] }),
    TANGENT: acc(vbv, 5120, nV, "VEC4", { byteOffset: 12 }),
    NORMAL: acc(vbv, 5120, nV, "VEC4", { byteOffset: 16 }),
    TEXCOORD_0: acc(vbv, 5122, nV, "VEC2", { byteOffset: 20 }),
    TEXCOORD_1: acc(vbv, 5122, nV, "VEC2", { byteOffset: 24 }),
    COLOR_0: acc(vbv, 5123, nV, "VEC4", { byteOffset: 28 }),
  };
  const aIdx = acc(view(idx, 34963, { name: "BufferViewIndexU16" }), 5123, I.length, "SCALAR", { min: [0], max: [nV - 1] });
  const prim = {
    attributes: attrs,
    indices: aIdx,
    material: matIdx,
    mode: 4,
    extras: { ASOBO_primitive: { PrimitiveCount: I.length / 3, UV2Length: 0, UVLength: 0, VertexCount: nV, VertexType: "VTX", VertexVersion: 2 } },
  };
  for (const [parentName, hitName] of targets) {
    const pNode = gl.nodes.find(n => n.name === parentName);
    if (!pNode) throw new Error(`appendHitboxNodes: missing parent ${parentName}`);
    const meshIdx = gl.meshes.push({ name: hitName, primitives: [JSON.parse(JSON.stringify(prim))] }) - 1;
    const nodeObj = { name: hitName, mesh: meshIdx, extensions: { ASOBO_unique_id: { id: hitName } } };
    if (xform && xform.translation) nodeObj.translation = xform.translation;
    if (xform && xform.rotation) nodeObj.rotation = xform.rotation;
    const nodeIdx = gl.nodes.push(nodeObj) - 1;
    pNode.children = pNode.children || [];
    pNode.children.push(nodeIdx);
  }
  gl.buffers[0].byteLength = out.length;
  return { bin: out, localMin: [x0, y0, z0].map(v => +v.toFixed(5)), localMax: [x1, y1, z1].map(v => +v.toFixed(5)) };
}
// Isolate oversized MouseRects to tight child hitboxes (inherits parent animations, keeps HighlightNodeId on the visible mesh)
function addTrimmedHitboxes(gl, bin) {
  const mat = gl.materials.findIndex(m => m.name === "TU154_CK_HIT");
  if (mat < 0) throw new Error("addTrimmedHitboxes: TU154_CK_HIT material not found");
  const nodeByName = new Map(gl.nodes.map(n => [n.name, n]));
  let curBin = bin;
  const redirects = [];
  const handled = new Set();
  const summary = { explicit: {}, pinchSpikes: 0 };
  const enRuPair = (base, hitBase) => [
    [`CK_C1_${base}`, `CKH_${hitBase}_EN`, "TU_lang_hide_eng_objects"],
    [`CK_C1R_${base}`, `CKH_${hitBase}_RU`, "TU_lang_hide_rus_objects"],
  ];
  const explicitSpecs = [
    { label: "spoiler", targets: enRuPair("controlls_spoilers_lever_b0037", "spoilers_lever_handle"), pred: v => v[1] >= 0.15, minVerts: 50, pad: 0.003 },
    { label: "emerg_gear", targets: enRuPair("controll_emerg_gear_ext_b0051", "emerg_gear_handle"), pred: v => v[1] >= -1.97, minVerts: 50, pad: 0.003 },
    { label: "throttle_1", targets: enRuPair("controlls_throttle_1_b0038", "throttle_1_handle"), pred: v => v[1] >= 0.05, minVerts: 150, pad: 0.002 },
    { label: "throttle_3", targets: enRuPair("controlls_throttle_3_b0041", "throttle_3_handle"), pred: v => v[1] >= 0.05, minVerts: 150, pad: 0.002 },
    { label: "throttle_1_eng", targets: enRuPair("controlls_throttle_1_ENG_b0046", "throttle_1_eng_handle"), pred: v => v[1] >= 0.05, minVerts: 45, pad: 0.002 },
    { label: "throttle_3_eng", targets: enRuPair("controlls_throttle_3_ENG_b0048", "throttle_3_eng_handle"), pred: v => v[1] >= 0.05, minVerts: 45, pad: 0.002 },
    { label: "parking_brake", targets: enRuPair("controll_parking_brake_b0050", "parking_brake_handle"), pred: v => v[2] <= 21.70, minVerts: 45, pad: 0.003 },
    { label: "armrest_L", targets: [["CKD_PN_14473", "CKH_armrest_L", null]], pred: v => v[2] <= -0.05, minVerts: 50, pad: 0.002 },
    { label: "armrest_R", targets: [["CKD_PN_14464", "CKH_armrest_R", null]], pred: v => v[2] <= -0.05, minVerts: 50, pad: 0.002 },
  ];
  for (const sp of explicitSpecs) {
    const pts = readNodePositions(gl, curBin, nodeByName.get(sp.targets[0][0]));
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    let kept = 0;
    for (const v of pts) {
      if (!sp.pred(v)) continue;
      kept++;
      for (let a = 0; a < 3; a++) { if (v[a] < mn[a]) mn[a] = v[a]; if (v[a] > mx[a]) mx[a] = v[a]; }
    }
    if (kept < sp.minVerts) throw new Error(`addTrimmedHitboxes(${sp.label}): expected >=${sp.minVerts} verts, got ${kept}`);
    const res = appendHitboxNodes(gl, curBin, mat, mn, mx, sp.pad, sp.targets);
    curBin = res.bin;
    summary.explicit[sp.label] = { verts: kept, localMin: res.localMin, localMax: res.localMax };
    for (const t of sp.targets) { redirects.push(t); handled.add(t[0]); }
  }
  // Oriented tight OBBs for thin diagonal 4-vertex window bars (CKD_PN_19347/19355) whose unrotated AABB balloons ~100x into a 20-liter cube protruding over the side panel lighting controls.
  const mat3ToQuat = (u, v, w) => {
    const m00 = u[0], m01 = v[0], m02 = w[0];
    const m10 = u[1], m11 = v[1], m12 = w[1];
    const m20 = u[2], m21 = v[2], m22 = w[2];
    const tr = m00 + m11 + m22;
    let x, y, z, s, qw;
    if (tr > 0) {
      s = Math.sqrt(tr + 1.0) * 2; qw = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s;
    } else if (m00 > m11 && m00 > m22) {
      s = Math.sqrt(1.0 + m00 - m11 - m22) * 2; qw = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
    } else if (m11 > m22) {
      s = Math.sqrt(1.0 + m11 - m00 - m22) * 2; qw = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
    } else {
      s = Math.sqrt(1.0 + m22 - m00 - m11) * 2; qw = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
    }
    const l = Math.hypot(x, y, z, qw) || 1;
    return [x / l, y / l, z / l, qw / l];
  };
  const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (const [srcNode, hitNode, label] of [["CKD_PN_19347", "CKH_window_L", "window_L"], ["CKD_PN_19355", "CKH_window_R", "window_R"]]) {
    const pts = readNodePositions(gl, curBin, nodeByName.get(srcNode));
    if (pts.length !== 4) throw new Error(`addTrimmedHitboxes(${label}): expected 4 verts, got ${pts.length}`);
    const c = [0, 1, 2].map(a => (pts[0][a] + pts[1][a] + pts[2][a] + pts[3][a]) * 0.25);
    const others = [1, 2, 3].map(k => ({
      v: [pts[k][0] - pts[0][0], pts[k][1] - pts[0][1], pts[k][2] - pts[0][2]],
      d: Math.hypot(pts[k][0] - pts[0][0], pts[k][1] - pts[0][1], pts[k][2] - pts[0][2]),
    })).sort((a, b) => a.d - b.d);
    // The bar is a trapezoid, so a diagonal can be shorter than the long edge: try both long candidates as the bar axis and keep the tighter box.
    let best = null;
    for (const cand of [others[1], others[2]]) {
      const u = norm3(cand.v);
      const w = norm3(cross3(u, others[0].v));
      const v = cross3(w, u);
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (const p of pts) {
        const r = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
        const q = [dot3(r, u), dot3(r, v), dot3(r, w)];
        for (let a = 0; a < 3; a++) { if (q[a] < mn[a]) mn[a] = q[a]; if (q[a] > mx[a]) mx[a] = q[a]; }
      }
      const area = (mx[0] - mn[0]) * (mx[1] - mn[1]);
      if (!best || area < best.area) best = { u, v, w, mn, mx, area };
    }
    const { u, v, w, mn, mx } = best;
    mn[2] = Math.min(mn[2], -0.006); mx[2] = Math.max(mx[2], 0.006);
    const res = appendHitboxNodes(gl, curBin, mat, mn, mx, 0.003, [[srcNode, hitNode]], { translation: c, rotation: mat3ToQuat(u, v, w) });
    curBin = res.bin;
    summary.explicit[label] = { verts: 4, localMin: res.localMin, localMax: res.localMax };
    redirects.push([srcNode, hitNode, null]);
    handled.add(srcNode);
  }
  {
    const targets = enRuPair("switchers_eng_starter_cap_b0673", "starter_cap");
    const pts = readNodePositions(gl, curBin, nodeByName.get(targets[0][0]));
    if (pts.length < 300) throw new Error(`addTrimmedHitboxes(starter_cap): expected >=300 verts, got ${pts.length}`);
    const proj = (p, a) => [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
    let ang = 0, bestArea = Infinity;
    for (let deg = 0; deg < 180; deg += 0.25) {
      const a = deg * Math.PI / 180;
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const p of pts) { const q = proj(p, a); u0 = Math.min(u0, q[0]); u1 = Math.max(u1, q[0]); v0 = Math.min(v0, q[2]); v1 = Math.max(v1, q[2]); }
      if ((u1 - u0) * (v1 - v0) < bestArea) { bestArea = (u1 - u0) * (v1 - v0); ang = a; }
    }
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    let kept = 0;
    for (const p of pts) {
      const q = proj(p, ang);
      if (q[0] < -0.007) continue;  // inner side: hinge clips, latch block, bolt
      kept++;
      for (let a = 0; a < 3; a++) { if (q[a] < mn[a]) mn[a] = q[a]; if (q[a] > mx[a]) mx[a] = q[a]; }
    }
    if (kept < 200 || mx[0] - mn[0] > 0.020 || mx[1] - mn[1] < 0.075 || mx[2] - mn[2] < 0.110) {
      throw new Error(`addTrimmedHitboxes(starter_cap): plate filter off (kept ${kept}, size ${mn.map((x, a) => ((mx[a] - x) * 1000).toFixed(0)).join("x")} mm)`);
    }
    const c = Math.cos(ang), s = Math.sin(ang);
    const res = appendHitboxNodes(gl, curBin, mat, mn, mx, 0.002, targets, { rotation: mat3ToQuat([c, 0, s], [0, 1, 0], [-s, 0, c]) });
    curBin = res.bin;
    summary.explicit.starter_cap = { verts: kept, angleDeg: +(ang * 180 / Math.PI).toFixed(2), localMin: res.localMin, localMax: res.localMax };
    for (const t of targets) { redirects.push(t); handled.add(t[0]); }
  }
  const rawXml = fs.readFileSync(path.join(CK_OUT, "tu154_interior.xml"), "utf8");
  const ckiNodes = [];
  for (const m of rawXml.matchAll(/<Component ID="CKI_([^"]+)" Node="([^"]+)">/g)) {
    if (m[1] === m[2] && !handled.has(m[2])) ckiNodes.push(m[2]);
  }
  const ckiSet = new Set(ckiNodes);
  const detectCapBounds = (pts) => {
    const n = pts.length;
    if (n < 25 || n > 2000) return null;
    const vis = new Uint8Array(n);
    const comps = [];
    const eps2 = 0.015 * 0.015;
    for (let i = 0; i < n; i++) {
      if (vis[i]) continue;
      vis[i] = 1;
      const st = [i];
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      let cnt = 0;
      while (st.length) {
        const u = st.pop();
        const p = pts[u];
        cnt++;
        for (let a = 0; a < 3; a++) { if (p[a] < mn[a]) mn[a] = p[a]; if (p[a] > mx[a]) mx[a] = p[a]; }
        for (let j = 0; j < n; j++) {
          if (vis[j]) continue;
          const q = pts[j];
          const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
          if (dx * dx + dy * dy + dz * dz <= eps2) { vis[j] = 1; st.push(j); }
        }
      }
      const maxDim = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
      comps.push({ cnt, mn, mx, maxDim });
    }
    if (comps.length < 2) return null;
    comps.sort((a, b) => b.cnt - a.cnt);
    const c0 = comps[0];
    if (c0.cnt < 25) return null;
    for (let k = 1; k < comps.length; k++) {
      const c = comps[k];
      let d2 = 0;
      for (let a = 0; a < 3; a++) {
        const g = Math.max(0, Math.max(c0.mn[a] - c.mx[a], c.mn[a] - c0.mx[a]));
        d2 += g * g;
      }
      if (!(c.cnt >= 4 && c.cnt <= 16 && c.maxDim < 0.001 && Math.sqrt(d2) > 0.020)) return null;
    }
    return { mn: c0.mn, mx: c0.mx };
  };
  for (const nid of ckiNodes) {
    if (handled.has(nid)) continue;
    const pts = readNodePositions(gl, curBin, nodeByName.get(nid));
    const cap = detectCapBounds(pts);
    if (!cap) continue;
    let targets;
    if (nid.startsWith("CK_C1_") && ckiSet.has("CK_C1R_" + nid.slice(6))) {
      const base = nid.slice(6);
      targets = enRuPair(base, `ps_${base}`);
    } else if (nid.startsWith("CK_C1R_") && ckiSet.has("CK_C1_" + nid.slice(7))) {
      const base = nid.slice(7);
      targets = enRuPair(base, `ps_${base}`);
    } else {
      const langVar = nid.startsWith("CK_C1_") ? "TU_lang_hide_eng_objects"
        : nid.startsWith("CK_C1R_") ? "TU_lang_hide_rus_objects" : null;
      targets = [[nid, `CKH_ps_${nid}`, langVar]];
    }
    const res = appendHitboxNodes(gl, curBin, mat, cap.mn, cap.mx, 0.0015, targets);
    curBin = res.bin;
    for (const t of targets) { redirects.push(t); handled.add(t[0]); summary.pinchSpikes++; }
  }
  return { bin: curBin, redirects, summary };
}
function assertSharedVertexStretch(gl, label) {
  const bad = [];
  gl.meshes.forEach((m, mi) => {
    if (m.primitives.length < 2) return;
    const keys = new Set(m.primitives.map(p => { const a = gl.accessors[p.attributes.POSITION]; return a.bufferView + ":" + (a.byteOffset || 0) + ":" + a.count; }));
    if (keys.size > 1) bad.push((m.name || mi) + " (" + keys.size + " stretches)");
  });
  if (bad.length) throw new Error(label + ": meshes with primitives on different vertex stretches: " + bad.join(", "));
}
const KI13_BOWL = { c: [0, -1.1801, 21.5598], r: 0.03, winMaxAbsY: 0.0115, winMaxAzRad: Math.PI / 3, bezelUv16: [9345, 14789] };
function splitCompassBowl(gl, bin) {
  const node = gl.nodes.find(n => n.name === "CKS_GL");
  if (!node || node.mesh === undefined) throw new Error("splitCompassBowl: CKS_GL not found");
  const mesh = gl.meshes[node.mesh];
  if (mesh.primitives.length !== 1) throw new Error("splitCompassBowl: CKS_GL has " + mesh.primitives.length + " primitives");
  const prim = mesh.primitives[0];
  const pa = gl.accessors[prim.attributes.POSITION], pbv = gl.bufferViews[pa.bufferView];
  const ia = gl.accessors[prim.indices], ibv = gl.bufferViews[ia.bufferView];
  if (ia.componentType !== 5123) throw new Error("splitCompassBowl: CKS_GL indices not uint16");
  const ex = (prim.extras && prim.extras.ASOBO_primitive) || {};
  if (ex.BaseVertexIndex || ex.StartIndex) throw new Error("splitCompassBowl: CKS_GL primitive is packed");
  const ps = pbv.byteStride || 12, p0 = (pbv.byteOffset || 0) + (pa.byteOffset || 0), i0 = (ibv.byteOffset || 0) + (ia.byteOffset || 0);
  if (ps !== 36) throw new Error("splitCompassBowl: expected 36-byte VTX stride, got " + ps);
  const attrLayout = [["POSITION", 0], ["TANGENT", 12], ["NORMAL", 16], ["TEXCOORD_0", 20], ["TEXCOORD_1", 24], ["COLOR_0", 28]];
  for (const [k, rel] of attrLayout) {
    const a = gl.accessors[prim.attributes[k]];
    if (!a || a.bufferView !== pa.bufferView || (a.byteOffset || 0) - (pa.byteOffset || 0) !== rel) {
      throw new Error(`splitCompassBowl: unexpected VTX attribute layout for ${k}`);
    }
  }
  const P = (v) => [0, 1, 2].map(c => bin.readFloatLE(p0 + v * ps + c * 4));
  const keep = [], win = [], cas = [];
  let bowlTris = 0, innerWin = 0;
  for (let k = 0; k < ia.count; k += 3) {
    const t = [0, 1, 2].map(q => bin.readUInt16LE(i0 + (k + q) * 2));
    const p = t.map(P);
    const c = [0, 1, 2].map(ax => (p[0][ax] + p[1][ax] + p[2][ax]) / 3);
    const B = KI13_BOWL;
    const d = [c[0] - B.c[0], c[1] - B.c[1], c[2] - B.c[2]];
    if (Math.hypot(d[0], d[1], d[2]) >= B.r) { keep.push(...t); continue; }
    bowlTris++;
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const gn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const gdot = gn[0] * d[0] + gn[1] * d[1] + gn[2] * d[2];
    const isWindow = Math.abs(d[1]) < B.winMaxAbsY && Math.abs(Math.atan2(d[0], -d[2])) < B.winMaxAzRad;
    if (gdot < 0) (isWindow ? win : cas).push(...t);
    else { if (isWindow) innerWin++; else cas.push(...t); }
  }
  if (bowlTris < 900 || bowlTris > 1100) throw new Error("splitCompassBowl: " + bowlTris + " bowl triangles (expected ~992)");
  if (win.length / 3 !== 64 || cas.length / 3 !== 928 || innerWin !== 0) {
    throw new Error(`splitCompassBowl: unexpected split win=${win.length / 3} cas=${cas.length / 3} innerWin=${innerWin} (expected 64/928/0)`);
  }
  const src = gl.materials.find(m => m.name === "TU_CK_COCKPIT_GLASS");
  const mCase = gl.materials.findIndex(m => m.name === "TU_CK_COCKPIT_1");
  if (mCase < 0) throw new Error("splitCompassBowl: TU_CK_COCKPIT_1 not found");
  const winMat = JSON.parse(JSON.stringify(src));
  winMat.name = "TU_CK_COMPASS_WINDOW";
  winMat.pbrMetallicRoughness = { baseColorFactor: [0.06, 0.08, 0.07, 0.12], metallicFactor: 0, roughnessFactor: 0.06 };
  winMat.alphaMode = "BLEND";
  gl.materials.push(winMat);
  const mWin = gl.materials.length - 1;
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let out = pad(bin);
  const idxAcc = (arr) => {
    const b = Buffer.alloc(arr.length * 2);
    arr.forEach((v, k) => b.writeUInt16LE(v, k * 2));
    gl.bufferViews.push({ buffer: 0, byteOffset: out.length, byteLength: b.length, target: 34963 });
    out = pad(Buffer.concat([out, b]));
    gl.accessors.push({ bufferView: gl.bufferViews.length - 1, componentType: 5123, count: arr.length, type: "SCALAR" });
    return gl.accessors.length - 1;
  };
  // Clone housing vertices into a dedicated 36-byte VTX buffer with bezel matte-black UVs (leaving CKS_GL's shared VB intact).
  const vMap = new Map(), casRemap = [], casChunks = [];
  const pMin = [Infinity, Infinity, Infinity], pMax = [-Infinity, -Infinity, -Infinity];
  for (const oldV of cas) {
    let nv = vMap.get(oldV);
    if (nv === undefined) {
      nv = vMap.size;
      vMap.set(oldV, nv);
      const chunk = Buffer.from(bin.subarray(p0 + oldV * ps, p0 + (oldV + 1) * ps));
      for (let ax = 0; ax < 3; ax++) {
        const val = chunk.readFloatLE(ax * 4);
        if (val < pMin[ax]) pMin[ax] = val;
        if (val > pMax[ax]) pMax[ax] = val;
      }
      chunk.writeInt16LE(KI13_BOWL.bezelUv16[0], 20);
      chunk.writeInt16LE(KI13_BOWL.bezelUv16[1], 22);
      chunk.writeInt16LE(KI13_BOWL.bezelUv16[0], 24);
      chunk.writeInt16LE(KI13_BOWL.bezelUv16[1], 26);
      casChunks.push(chunk);
    }
    casRemap.push(nv);
  }
  const casVb = Buffer.concat(casChunks);
  const casVbBv = gl.bufferViews.length;
  gl.bufferViews.push({ buffer: 0, byteOffset: out.length, byteLength: casVb.length, byteStride: ps, target: 34962 });
  out = pad(Buffer.concat([out, casVb]));
  const casAttrs = {};
  for (const [k, rel] of attrLayout) {
    const origA = gl.accessors[prim.attributes[k]];
    const na = { bufferView: casVbBv, byteOffset: rel, componentType: origA.componentType, count: vMap.size, type: origA.type };
    if (origA.normalized) na.normalized = true;
    if (k === "POSITION") { na.min = pMin; na.max = pMax; }
    gl.accessors.push(na);
    casAttrs[k] = gl.accessors.length - 1;
  }
  const pWin = JSON.parse(JSON.stringify(prim));
  pWin.indices = idxAcc(win);
  pWin.material = mWin;
  if (pWin.extras && pWin.extras.ASOBO_primitive) pWin.extras.ASOBO_primitive.PrimitiveCount = win.length / 3;
  const pCase = JSON.parse(JSON.stringify(prim));
  pCase.attributes = casAttrs;
  pCase.indices = idxAcc(casRemap);
  pCase.material = mCase;
  if (pCase.extras && pCase.extras.ASOBO_primitive) {
    pCase.extras.ASOBO_primitive.PrimitiveCount = casRemap.length / 3;
    pCase.extras.ASOBO_primitive.VertexCount = vMap.size;
  }
  prim.indices = idxAcc(keep);
  if (prim.extras && prim.extras.ASOBO_primitive) prim.extras.ASOBO_primitive.PrimitiveCount = keep.length / 3;
  mesh.primitives.push(pWin);
  const caseName = "CKS_GL_KI13_CASE";
  if (gl.nodes.some(n => n.name === caseName)) throw new Error("splitCompassBowl: " + caseName + " already exists");
  const caseMesh = gl.meshes.push({ name: caseName, primitives: [pCase] }) - 1;
  const caseNode = gl.nodes.push({
    name: caseName, mesh: caseMesh,
    translation: node.translation, rotation: node.rotation, scale: node.scale,
    extensions: { ASOBO_unique_id: { id: caseName } },
  }) - 1;
  for (const k of ["translation", "rotation", "scale"]) if (gl.nodes[caseNode][k] === undefined) delete gl.nodes[caseNode][k];
  const ckIdx = gl.nodes.indexOf(node);
  const ckParent = gl.nodes.find(n => (n.children || []).includes(ckIdx));
  if (ckParent) ckParent.children.push(caseNode);
  else gl.scenes[gl.scene || 0].nodes.push(caseNode);
  gl.buffers[0].byteLength = out.length;
  return { bin: out, windowTris: win.length / 3, caseTris: casRemap.length / 3, glassTris: keep.length / 3 };
}
function fixCompassClearances(gl, bin) {
  const RING_RE = /^CK_C1R?_gauges_compas_pkp_helper_course_[LR]_b01(?:72|87)$/;
  const CARD_RE = /^CK_C1R?_XP_cockpit2_gauges_indicators_compass_heading_.*_b0168$/;
  const RING_DZ = -0.0005;
  const CARD_SCALE = 0.955;
  const targetMeshes = new Map();
  let ringNodes = 0, cardNodes = 0;
  for (const n of gl.nodes) {
    if (!n || n.mesh === undefined || !n.name) continue;
    if (RING_RE.test(n.name)) { targetMeshes.set(n.mesh, "ring"); ringNodes++; }
    else if (CARD_RE.test(n.name)) { targetMeshes.set(n.mesh, "card"); cardNodes++; }
  }
  if (ringNodes !== 4 || cardNodes !== 2) {
    throw new Error(`fixCompassClearances: expected 4 PNP ring nodes and 2 KI-13 card nodes, got ${ringNodes} / ${cardNodes}`);
  }
  const targetAcc = new Map();
  for (const [mi, kind] of targetMeshes.entries()) {
    for (const prim of gl.meshes[mi].primitives) {
      const paIdx = prim.attributes && prim.attributes.POSITION;
      if (paIdx === undefined) throw new Error(`fixCompassClearances: mesh ${mi} missing POSITION`);
      const prev = targetAcc.get(paIdx);
      if (prev && prev !== kind) throw new Error(`fixCompassClearances: accessor ${paIdx} shared across kinds`);
      targetAcc.set(paIdx, kind);
    }
  }
  for (let mi = 0; mi < gl.meshes.length; mi++) {
    if (targetMeshes.has(mi)) continue;
    for (const prim of gl.meshes[mi].primitives || []) {
      const paIdx = prim.attributes && prim.attributes.POSITION;
      if (targetAcc.has(paIdx)) {
        throw new Error(`fixCompassClearances: POSITION accessor ${paIdx} shared with non-target mesh ${mi}`);
      }
    }
  }
  for (const [paIdx, kind] of targetAcc.entries()) {
    const pa = gl.accessors[paIdx];
    if (pa.componentType !== 5126 || pa.type !== "VEC3") {
      throw new Error(`fixCompassClearances: accessor ${paIdx} is not FLOAT VEC3`);
    }
    const pbv = gl.bufferViews[pa.bufferView];
    const ps = pbv.byteStride || 12;
    const p0 = (pbv.byteOffset || 0) + (pa.byteOffset || 0);
    const minV = [Infinity, Infinity, Infinity], maxV = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < pa.count; v++) {
      const off = p0 + v * ps;
      let x = bin.readFloatLE(off);
      let y = bin.readFloatLE(off + 4);
      let z = bin.readFloatLE(off + 8);
      if (kind === "ring") {
        z += RING_DZ;
      } else {
        x *= CARD_SCALE;
        z *= CARD_SCALE;
      }
      bin.writeFloatLE(x, off);
      bin.writeFloatLE(y, off + 4);
      bin.writeFloatLE(z, off + 8);
      const fx = bin.readFloatLE(off), fy = bin.readFloatLE(off + 4), fz = bin.readFloatLE(off + 8);
      if (fx < minV[0]) minV[0] = fx;
      if (fy < minV[1]) minV[1] = fy;
      if (fz < minV[2]) minV[2] = fz;
      if (fx > maxV[0]) maxV[0] = fx;
      if (fy > maxV[1]) maxV[1] = fy;
      if (fz > maxV[2]) maxV[2] = fz;
    }
    pa.min = minV;
    pa.max = maxV;
  }
  return { ringNodes, cardNodes, accessors: targetAcc.size };
}
function renumberVCockpits(cfgPath) {
  let k = 0;
  const txt = fs.readFileSync(cfgPath, "utf8").replace(/^\[VCockpit\d+\]/gm, () => `[VCockpit${String(++k).padStart(2, "0")}]`);
  fs.writeFileSync(cfgPath, txt);
}
function writeUnsPanel(panelDir) {
  const inst = (name) => [
    "\t<Instrument>",
    `\t\t<Name>${name}</Name>`,
    "\t\t<Electric>",
    '\t\t\t<Simvar name="CIRCUIT ON:11" unit="Boolean"/>',
    "\t\t</Electric>",
    '\t\t<FmsConfig index="1">',
    "\t\t\t<Airframe>",
    "\t\t\t\t<Name>TU-154M</Name>",
    '\t\t\t\t<DefaultBasicOperatingWeight unit="pound">120957</DefaultBasicOperatingWeight>',
    "\t\t\t</Airframe>",
			'\t\t\t<FlightPlanner id=""/>',
			// WTUns1 UnsNavPageStore subscribes to lnavdata_waypoint_distance_${lnavIndex} and lnav_xtk_${lnavIndex}, whereas LNavUtils.getEventBusTopicSuffix(0) publishes without "_0".
			'\t\t\t<LNav index="1"/>',
    "\t\t\t<Sensors>",
    '\t\t\t\t<FuelFlowSensors fuel-system="new" fuel-flow-count="3">',
    '\t\t\t\t\t<FuelFlowSensor index="1" label="ENG1" fuel-line-index="22"/>',
    '\t\t\t\t\t<FuelFlowSensor index="2" label="ENG2" fuel-line-index="24"/>',
    '\t\t\t\t\t<FuelFlowSensor index="3" label="ENG3" fuel-line-index="26"/>',
    "\t\t\t\t</FuelFlowSensors>",
    "\t\t\t\t<NavigationSensors>",
    '\t\t\t\t\t<WaasSensors count="1"/>',
    '\t\t\t\t\t<IrsSensors count="0"/>',
    '\t\t\t\t\t<AttitudeSource source="AHRS"/>',
    "\t\t\t\t</NavigationSensors>",
    "\t\t\t</Sensors>",
    "\t\t</FmsConfig>",
    "\t</Instrument>",
  ];
  const gnsInst = (name) => [
    "\t<Instrument>",
    `\t\t<Name>${name}</Name>`,
    "\t\t<ComIndex>3</ComIndex>",
    "\t\t<NavIndex>3</NavIndex>",
    "\t\t<FlightPlannerId>tu154_gns</FlightPlannerId>",
    "\t\t<IsFMSPrimary>True</IsFMSPrimary>",
    "\t\t<LNavIndex>2</LNavIndex>",
    "\t\t<VNavIndex>2</VNavIndex>",
    "\t\t<DisableAutopilot>True</DisableAutopilot>",
    "\t\t<DisableAPNavArm>True</DisableAPNavArm>",
    "\t</Instrument>",
  ];
  fs.writeFileSync(path.join(panelDir, "panel.xml"), [
    '<?xml version="1.0" encoding="utf-8"?>',
    "<PlaneHTMLConfig>",
    ...inst("WTUns1"),
    ...inst("WTUns1_1"),
    ...gnsInst("AS430"),
    ...gnsInst("AS430_1"),
    "</PlaneHTMLConfig>",
    "",
  ].join("\n"));
}
function writeConfigs() {
  const cfgDir = path.join(COMMON, "config");
  const navDir = path.join(COMMON, "navigation_graph");
  const presetCfgDir = path.join(PRESET, "config");
  ensureDir(cfgDir);
  ensureDir(navDir);
  ensureDir(presetCfgDir);
  // common/model/model.cfg
  fs.writeFileSync(path.join(COMMON, "model", "model.cfg"), [
    "[model.options]",
    "withExterior_showInterior=true",
    "withExterior_showInterior_hideFirstLod=false",
    "withInterior_forceFirstLod=true",
    "withInterior_showExterior=true",
    "",
    "[models]",
    "normal=TU154.xml",
    "interior=TU154_INTERIOR.xml",
    "",
  ].join("\n"));
  // common/config/aircraft.cfg
  fs.writeFileSync(path.join(cfgDir, "aircraft.cfg"), [
    "[VERSION]",
    "major = 1",
    "minor = 0",
    "",
    "[GENERAL]",
    'atc_type = "TUPOLEV"',
    'atc_model = "T154"',
    'Category = "airplane"',
    'performance = "Tupolev Tu-154M, 3 x Soloviev D-30KU-154 (23,148 lbf). MTOW 220,462 lb, MLW 176,370 lb, MZFW 163,142 lb. Cruise M0.82-0.86, ceiling 39,700 ft."',
    "wip_indicator = 0",
    'icao_type_designator = "T154"',
    'icao_manufacturer = "TUPOLEV"',
    'icao_model = "Tu-154M"',
    'icao_engine_type = "Jet"',
    "icao_engine_count = 3",
    'icao_WTC = "M"',
    "",
    "[LOADING]",
    "ImageName = LOADING_FREEFLIGHT",
    "",
    "[SERVICES]",
    "FUELTRUCK = 1",
    "BAGGAGE_LOADER = 1",
    "CATERING_TRUCK = 1",
    "BOARDING_RAMP = 1",
    "GROUND_POWER_UNIT = 1",
    "PUSHBACK = 1",
    "SMALL_PUSHBACK = 0",
    "MARSHALLER = 1",
    "JETWAY = 1",
    "",
    "[FLTSIM.0]",
    'title = "Tupolev Tu-154M Common"',
    'model = ""',
    'texture = ""',
    'panel = ""',
    'sound = ""',
    'description = "Tupolev Tu-154M (Felis Community Edition GPL-3 port for MSFS 2024)."',
    "wip_indicator = 0",
    'ui_manufacturer = "Tupolev"',
    'ui_type = "Tu-154M"',
    'ui_variation = "Default"',
    'ui_typerole = "Commercial Airliner"',
    'ui_createdby = "Felis Tu-154M Community Port"',
    'ui_thumbnailfile = ""',
    "ui_certified_ceiling = 39700",
    "ui_max_range = 2100",
    "ui_autonomy = 5",
    "ui_fuel_burn_rate = 11500",
    'ui_powerplant_specifics = "3 x Soloviev D-30KU-154, 23,148 lbf"',
    'atc_id = "RA-85600"',
    "atc_id_enable = 1",
    'atc_airline = ""',
    'icao_airline = ""',
    'atc_flight_number = ""',
    "atc_heavy = 0",
    'atc_parking_types = "GATE,RAMP"',
    'atc_parking_codes = ""',
    'atc_id_color = ""',
    'atc_id_font = ""',
    "isAirTraffic = 0",
    "isUserSelectable = 1",
    "canBeUsedByAITraffic = 0",
    "",
  ].join("\n"));
  // presets/felis/tu154m/config/aircraft.cfg (MSFS 2024 modular selectable variant)
  fs.writeFileSync(path.join(presetCfgDir, "aircraft.cfg"), [
    "[GENERAL]",
    'icao_type_designator = "T154"',
    "",
    "[FLTSIM.0]",
    'title = "Tupolev Tu-154M"',
    'ui_type = "Tu-154M"',
    'ui_variation = "Classic Trijet"',
    "isUserSelectable = 1",
    "ui_max_range = 2100",
    "ui_autonomy = 5",
    "ui_fuel_burn_rate = 11500",
    "operating_status = in_service",
    'ui_powerplant_specifics = "3 x Soloviev D-30KU-154, 23,148 lbf"',
    'ui_instrumentation = "NVU / UNS-1 / MCP-154"',
    "",
  ].join("\n"));
  // presets/felis/tu154m/config/attached_objects.cfg: the sim's GNS430 in Felis' GNS slot (KLN90 not ported) and the sim's UNS-1 on the pedestal (node ATTACH_UNS1).
  fs.writeFileSync(path.join(presetCfgDir, "attached_objects.cfg"), [
    "[SIM_ATTACHMENT.0]",
    "attachment_root = simattachments\\instruments\\asobo_mpa_gns430",
    "attachment_file = model/gns430.xml",
    "attach_to_model = interior",
    "attach_to_model_minsize = 0",
    "attach_to_node = ATTACH_GNS430",
    "attach_offset = 0,0,0",
    "attach_pbh = 0,0,0",
    "attach_scale = 1.0",
    'behavior_parameter.0 = "COM_INDEX,3"',
    'behavior_parameter.1 = "NAV_INDEX,3"',
    'behavior_parameter.2 = "CIRCUIT_ID,1"',
    'behavior_parameter.3 = "AVIONICS_CIRCUIT_ID,31"',
    'vcockpit_parameter.0 = "VCockpit01_htmlgauge00_params,?NavIndex=3&ComIndex=3"',
    "always_execute_associate_js = 1",
    "always_execute_model_behavior = 1",
    "alias = GNS430",
    "",
    "[SIM_ATTACHMENT.1]",
    "attachment_root = simattachments\\instruments\\workingtitle_fms_universal",
    "attachment_file = model/workingtitle_fms_universal.xml",
    "attach_to_model = interior",
    "attach_to_model_minsize = 0",
    "attach_to_node = ATTACH_UNS1",
    "attach_offset = 0,0,0",
    "attach_pbh = 0,0,0",
    "attach_scale = 1.0",
    'behavior_parameter.0 = "CIRCUIT_ID,11"',
    'behavior_parameter.1 = "INSTRUMENT_ID,1"',
    "always_execute_associate_js = 1",
    "always_execute_model_behavior = 1",
    "alias = UNS1",
    "",
  ].join("\n"));
  // Livery framework.
  const THUMBS = path.join(ROOT, "port", "msfs", "thumbnails", "white");
  const copyThumbs = dir => {
    ensureDir(dir);
    for (const f of ["thumbnail.png", "thumbnail_button.png", "thumbnail_side.png"]) fs.copyFileSync(path.join(THUMBS, f), path.join(dir, f));
  };
  copyThumbs(path.join(PRESET, "thumbnail"));
  const LIV = path.join(SIMOBJ, "liveries", "felis", "white");
  ensureDir(path.join(LIV, "texture.exterior"));
  fs.writeFileSync(path.join(LIV, "livery.cfg"), [
    "[VERSION]",
    "major = 1",
    "minor = 1",
    "",
    "[General]",
    'name = "Factory White"',
    "",
    "[FLTSIM.0]",
    'atc_id = "RA-85600"',
    "atc_id_enable = 1",
    'atc_airline = ""',
    'icao_airline = ""',
    'atc_parking_codes = ""',
    "isUserSelectable = 1",
    "",
  ].join("\n"));
  fs.writeFileSync(path.join(LIV, "texture.exterior", "texture.cfg"), "[fltsim]\nfallback.1=..\\..\\..\\..\\common\\texture\n");
  copyThumbs(path.join(LIV, "thumbnail"));
  // common/config/cameras.cfg (eye point from acf _pe_xyz: long +68.31, lat -1.61, vert -4.30 ft)
  fs.writeFileSync(path.join(cfgDir, "cameras.cfg"), [
    "[VERSION]",
    "major = 1",
    "minor = 0",
    "",
    "[VIEWS]",
    "eyepoint = 68.31, -1.61, -4.30",
    "external_camera_distance = 190",
    "",
    "[CAMERADEFINITION.0]",
    'Title = "Pilot"',
    'Guid = "{7a154c00-4b1d-4e2a-9c54-154154154001}"',
    'Description = ""',
    'Origin = "Virtual Cockpit"',
    "MomentumEffect = 1",
    'SnapPbhAdjust = "Swivel"',
    "SnapPbhReturn = 0",
    'PanPbhAdjust = "Swivel"',
    "PanPbhReturn = 0",
    'Track = "None"',
    'ShowAxis = "YES"',
    "AllowZoom = 1",
    "InitialZoom = 0.55",
    "SmoothZoomTime = 2",
    "ZoomPanScalar = 1",
    "ShowWeather = 1",
    "XyzAdjust = 1",
    "ShowLensFlare = 0",
    'Category = "Cockpit"',
    'SubCategory = "Pilot"',
    'SubCategoryItem = "DefaultPilot"',
    "PitchPanRate = 20",
    "HeadingPanRate = 60",
    "InitialXyz = 0.000, 0.000, 0.000",
    "InitialPbh = -10.0, 0.0, 0.0",
    'NodesToHide = ""',
    'ClipMode = "Normal"',
    "BoundingBoxRadius = 0.1",
    "",
    "[CAMERADEFINITION.1]",
    'Title = "Copilot"',
    'Guid = "{7a154c00-4b1d-4e2a-9c54-154154154002}"',
    'Description = ""',
    'Origin = "Virtual Cockpit"',
    "MomentumEffect = 1",
    'SnapPbhAdjust = "Swivel"',
    "SnapPbhReturn = 0",
    'PanPbhAdjust = "Swivel"',
    "PanPbhReturn = 0",
    'Track = "None"',
    'ShowAxis = "YES"',
    "AllowZoom = 1",
    "InitialZoom = 0.55",
    "SmoothZoomTime = 2",
    "ZoomPanScalar = 1",
    "ShowWeather = 1",
    "XyzAdjust = 1",
    "ShowLensFlare = 0",
    'Category = "Cockpit"',
    'SubCategory = "Pilot"',
    'SubCategoryItem = "CoPilot"',
    "PitchPanRate = 20",
    "HeadingPanRate = 60",
    "InitialXyz = 0.980, 0.000, 0.000",
    "InitialPbh = -10.0, 0.0, 0.0",
    'NodesToHide = ""',
    'ClipMode = "Normal"',
    "BoundingBoxRadius = 0.1",
    "",
  ].join("\n"));
  const wasmSnippet = fs.readFileSync(path.join(SYS_RT, "systems_cfg_wasm_system.txt"), "utf8").trim();
  let lightIdx = 0;
  const lightsRaw = (bindLightdefs(fs.readFileSync(path.join(LIGHTS_DIR, "lights_systems_cfg.txt"), "utf8"), LIGHT_NODES) + "\n" +
    fs.readFileSync(path.join(LIGHTS_DIR, "lights_cockpit_cfg.txt"), "utf8"))
    .split(/\r?\n/)
    .filter(l => !l.trim().startsWith(";"))
    .map(l => l.replace(/^(\s*lightdef\.)\d+(\s*=)/, (_, p, s) => `${p}${lightIdx++}${s}`))
    .join("\n")
    .trim();
  fs.writeFileSync(path.join(cfgDir, "systems.cfg"), [
    "[VERSION]",
    "major = 1",
    "minor = 0",
    "",
    wasmSnippet,
    "",
    lightsRaw,
    "",
    "[BRAKES]",
    "parking_brake = 1",
    "auto_brakes = 0",
    "toe_brakes_scale = 0.50",
    "differential_braking_scale = 0.50",
    "hydraulic_system_scalar = 1",
    "",
    "[ELECTRICAL]",
    "bus.1 = Name:MAIN_DC_BUS",
    "battery.1 = Connections:bus.1 #Capacity:100000000 #Voltage:curve.1 #Name:Main_Battery",
    "alternator.1 = Connections:bus.1 #iEng:0 #RatedVoltage:28 #Load:curve.2 #Name:Alt1",
    "alternator.2 = Connections:bus.1 #iEng:1 #RatedVoltage:28 #Load:curve.2 #Name:Alt2",
    "alternator.3 = Connections:bus.1 #iEng:2 #RatedVoltage:28 #Load:curve.2 #Name:Alt3",
    "curve.1 = 0:24, 0.1:25, 0.5:26, 0.9:27, 1:28",
    "curve.2 = 0.2:0, 0.35:150, 0.8:250",
    "; sim GNS430: CIRCUIT_ID 1, switched by the unit's own logic from AVIONICS_CIRCUIT_ID 31 and its power knob;",
    "; UNS-1: panel.xml CIRCUIT ON:11, its own circuit so the tablet's NVU / UNS-1 setting can switch it off alone.",
    "; The bridge keeps circuit 2 in step with Felis' GPS power, 11 with UNS-1 enabled, and 31 with show_gns",
    "circuit.1 = Type:CIRCUIT_GPS:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:GPS",
    "circuit.2 = Type:CIRCUIT_AVIONICS:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:avionics",
    "; sim receivers behind Felis' Kurs-MP, ARK-15, VHF and SO-72 (Felis gates its own power): always on, types and",
    "; numbering as the sim's own template-modular-airplane-turboprop systems.cfg",
    "circuit.3 = Type:CIRCUIT_NAV:1 #Connections:bus.1 #Power:4, 5, 20.0 #Name:NAV1",
    "circuit.4 = Type:CIRCUIT_NAV:2 #Connections:bus.1 #Power:4, 5, 20.0 #Name:NAV2",
    "circuit.5 = Type:CIRCUIT_COM:1 #Connections:bus.1 #Power:4, 5, 20.0 #Name:COM1",
    "circuit.6 = Type:CIRCUIT_COM:2 #Connections:bus.1 #Power:4, 5, 20.0 #Name:COM2",
    "circuit.7 = Type:CIRCUIT_ADF_DME #Connections:bus.1 #Power:28, 35, 20.0 #Name:ADF_DME",
    "circuit.8 = Type:CIRCUIT_XPNDR:1 #Connections:bus.1 #Power:20, 25, 20.0 #Name:XPNDR",
    "circuit.9 = Type:CIRCUIT_MARKER_BEACON #Connections:bus.1 #Power:5, 10, 20.0 #Name:MARKER",
    "circuit.10 = Type:CIRCUIT_AUDIO #Connections:bus.1 #Power:10, 15, 20.0 #Name:AUDIO",
    "; generic circuit (SDK legacy-electrical-system: CIRCUIT_XML, no direct effect on the sim's state)",
    "circuit.11 = Type:CIRCUIT_XML:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:UNS1",
    "circuit.12 = Type:CIRCUIT_STARTER:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:Starter1",
    "circuit.13 = Type:CIRCUIT_STARTER:2 #Connections:bus.1 #Power:5, 10, 20.0 #Name:Starter2",
    "circuit.14 = Type:CIRCUIT_STARTER:3 #Connections:bus.1 #Power:5, 10, 20.0 #Name:Starter3",
    "circuit.15 = Type:CIRCUIT_FUEL_PUMP:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:FuelPump1",
    "circuit.16 = Type:CIRCUIT_FUEL_PUMP:2 #Connections:bus.1 #Power:5, 10, 20.0 #Name:FuelPump2",
    "circuit.17 = Type:CIRCUIT_FUEL_PUMP:3 #Connections:bus.1 #Power:5, 10, 20.0 #Name:FuelPump3",
    "circuit.18 = Type:CIRCUIT_FUEL_PUMP:4 #Connections:bus.1 #Power:5, 10, 20.0 #Name:FuelPump4",
    "circuit.19 = Type:CIRCUIT_FUEL_PUMP:5 #Connections:bus.1 #Power:5, 10, 20.0 #Name:FuelPump5",
    "circuit.20 = Type:CIRCUIT_FUEL_PUMP:6 #Connections:bus.1 #Power:5, 10, 20.0 #Name:FuelPump6",
    "circuit.21 = Type:CIRCUIT_FUEL_PUMP:7 #Connections:bus.1 #Power:5, 10, 20.0 #Name:FuelPump7",
    "; SDK electric-system-setup-information: CIRCUIT_AUTOPILOT is checked for autopilot availability; without it",
    "; AUTOPILOT_ON is refused without this circuit powered. The bridge keeps it switched on",
    "circuit.22 = Type:CIRCUIT_AUTOPILOT #Connections:bus.1 #Power:5, 10, 20.0 #Name:Autopilot",
    "; Exterior & cabin light circuits (switched on at boot;Felis owns lamp brightness via pots 60..75 & 83)",
    "circuit.23 = Type:CIRCUIT_LIGHT_NAV:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:LightNav",
    "circuit.24 = Type:CIRCUIT_LIGHT_BEACON:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:LightBeacon",
    "circuit.25 = Type:CIRCUIT_LIGHT_LANDING:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:LightLanding",
    "circuit.26 = Type:CIRCUIT_LIGHT_TAXI:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:LightTaxi",
    "circuit.27 = Type:CIRCUIT_LIGHT_RECOGNITION:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:LightRecognition",
    "circuit.28 = Type:CIRCUIT_LIGHT_WING:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:LightWing",
    "circuit.29 = Type:CIRCUIT_LIGHT_LOGO:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:LightLogo",
    "circuit.30 = Type:CIRCUIT_LIGHT_CABIN:1 #Connections:bus.1 #Power:5, 10, 20.0 #Name:LightCabin",
    "circuit.31 = Type:CIRCUIT_XML:2 #Connections:bus.1 #Power:5, 10, 20.0 #Name:GNS430",
    "",
    "[HYDRAULIC_SYSTEM]",
    "normal_pressure = 3000",
    "electric_pumps = 1",
    "engine_map = 1, 1, 1, 0",
    "",
    "[AUTOPILOT]",
    // Felis' ABSU-154 decides everything (modes, pitch / bank targets, auto-throttle).
    "autopilot_available = 1",
    "flight_director_available = 1",
    "autothrottle_available = 0",
    "use_no_default_pitch = 1",
    "use_no_default_bank = 1",
    "default_pitch_mode = 1",
    "default_bank_mode = 3",
    "pitch_use_elevator_only = 1",
    "auto_disengage_with_pilot_input = 0",
    "max_pitch = 20",  // bridge AN.MAX_PITCH (AP_PITCH_REF_SET scale); Felis' targets stay within +17
    "max_pitch_acceleration = 1",
    "max_pitch_velocity_lo_alt = 2",
    "max_pitch_velocity_hi_alt = 1.5",
    "max_pitch_velocity_lo_alt_breakpoint = 20000",
    "max_pitch_velocity_hi_alt_breakpoint = 28000",
    "max_bank = 30",  // Felis limits its bank target to 25 (20 / 10 by mode); this is only a stop
    "max_bank_acceleration = 4",
    "max_bank_velocity = 8",  // Felis' own target rate limit (absu_controls.lua roll_need_smth, 8 deg/s)
    "auto_max_bank = 0",
    "pitch_pid_reset_mode = 2",
    "roll_pid_reset_mode = 2",
    "heading_pid_reset_mode = 2",
    "",
    "[RADIOS]",
    "Audio.1 = 1",
    "Com.1 = 1, 1",
    "Com.2 = 1, 1",
    "Nav.1 = 1, 1, 1",
    "Nav.2 = 1, 1, 1",
    "; Com.3 / Nav.3: the sim GNS430 (Felis' VHF and Kurs-MP keep 1 and 2)",
    "Com.3 = 1, 1",
    "Nav.3 = 1, 1, 1",
    "Adf.1 = 1, 1",
    "Adf.2 = 1, 1",
    "Transponder.1 = 1",
    "Marker.1 = 1",
    "",
  ].join("\n"));
  fs.copyFileSync(path.join(CFG_SRC, "flight_model.cfg"), path.join(cfgDir, "flight_model.cfg"));
  fs.copyFileSync(path.join(CFG_SRC, "engines.cfg"), path.join(cfgDir, "engines.cfg"));
  // GSX developer profile: GSX looks in the preset's config folder of a modular aircraft (presets/<..>/config/gsx.cfg)
  fs.copyFileSync(path.join(CFG_SRC, "gsx.cfg"), path.join(presetCfgDir, "gsx.cfg"));
  // common/flt/apron.flt (Cold & Dark apron spawn with EngineMasterSwitch=True for all 3 D-30KU-154 engines)
  const fltDir = path.join(COMMON, "flt");
  fs.mkdirSync(fltDir, { recursive: true });
  const apronLines = [
    "[SimVars.0]",
    "PVelBodyAxis=0",
    "BVelBodyAxis=0",
    "HVelBodyAxis=0",
    "XVelBodyAxis=0",
    "YVelBodyAxis=0",
    "ZVelBodyAxis=0",
    "SimOnGround=True",
    "",
  ];
  for (let n = 1; n <= 3; n++) {
    apronLines.push(
      `[Engine Parameters.${n}.0]`,
      "ThrottleLeverPct=0",
      "PropellerLeverPct=1",
      "MixtureLeverPct=0",
      "Pct Engine RPM=0",
      "MaxReachedEngineRPM=0",
      "Pct N1=0",
      "Pct N2=0",
      "LeftMagneto=False",
      "RightMagneto=False",
      "GeneratorSwitch=True",
      "CowlFlapPct=0",
      "FuelPumpSwitch=False",
      "CarbHeat/DeiceSwitch=False",
      "EngineMasterSwitch=True",
      "GlowPlugTemperaturePct=1",
      "IgnitionSwitch=0",
      "Afterburner=0",
      "FuelValveOpen=True",
      "",
    );
  }
  apronLines.push(
    "[Systems.0]",
    "BatterySwitch=False",
    "FlightDirector=False",
    "PanelLights=False",
    "",
    "[Controls.0]",
    "SpoilersHandle=000.00",
    "FlapsHandle=000.00",
    "LeftFlap=000.00",
    "RightFlap=000.00",
    "GearsHandle=000.01",
    "Gear1=100.00",
    "Gear2=100.00",
    "Gear3=100.00",
    "LeftBrake=100.00",
    "RightBrake=100.00",
    "ParkingBrake=100.00",
    "",
    "[COVERS]",
    "chock=0",
    "engine=0",
    "pitot=0",
    "static_port=0",
    "",
    "[FuelSystem.0]",
    "Pump.1=False",
    "Pump.2=False",
    "Pump.3=False",
    "Pump.4=False",
    "Pump.5=False",
    "Pump.6=False",
    "Pump.7=False",
    "Pump.8=True",
    "Pump.9=True",
    "Pump.10=True",
    "Pump.11=True",
    "Valve.1=False",
    "Valve.2=False",
    "Valve.3=False",
    "",
  );
  fs.writeFileSync(path.join(fltDir, "apron.flt"), apronLines.join("\n"));
  // common/config/cockpit.cfg
  fs.writeFileSync(path.join(cfgDir, "cockpit.cfg"), [
    "[VERSION]",
    "major = 1",
    "minor = 0",
    "",
    "[GENERAL]",
    "cockpit_type = 1",
    "",
  ].join("\n"));
  // common/config/gameplay.cfg
  fs.writeFileSync(path.join(cfgDir, "gameplay.cfg"), [
    "[VERSION]",
    "major = 1",
    "minor = 0",
    "",
    "[KEYBOARD_RESPONSE]",
    "elevator = 150, 250",
    "aileron = 150, 250",
    "rudder = 150, 250",
    "",
    "[WEAR_AND_TEAR_SYSTEM]",
    "Version = latest",
    "inhibitAll = 1",
    "",
  ].join("\n"));
  // common/config/ai.cfg
  fs.writeFileSync(path.join(cfgDir, "ai.cfg"), [
    "[VERSION]",
    "major = 1",
    "minor = 0",
    "",
    "[STICKANDRUDDER]",
    "rudderGroundPID = 0.02, 0.001, 0.05, 1.0, 100.0",
    "throttleGroundPID = 1.0, 0.1, 10.0, 10.0, 20.0",
    "brakeDifferentialPID = 0.0, 0.0, 0.0, 0.0, 0.0",
    "throttleDifferentialPID = 0.0, 0.0, 0.0, 0.0, 0.0",
    "throttleGlideSlopePID = 1.0, 0.1, 1.0, 20.0, 50.0",
    "pitchPID = 1.0, 0.1, 1.0, 1.0, 100.0",
    "rollPID = 1.0, 0.1, 1.0, 8.0, 100.0",
    "headingPID = 1.0, 0.01, 2.0, 0.2, 1.0",
    "verticalSpeedPID = 0.5, 0.05, 0.3, 300.0, 1000.0",
    "nav_ex1PID = 3.5, 0.1, 10.0, 0.035, 50.0",
    "nav_yawPID = 0.015, 0.005, 0.001, 1.0, 360.0",
    "glideSlopePID = 4.12, 0.05, 4.5, 2.0, 60.0",
    "flightLevelPID = 100.0, 1.0, 10.0, 100.0, 1000.0",
    "",
  ].join("\n"));
  // common/navigation_graph/navigation_graph_pilot.cfg
  fs.writeFileSync(path.join(navDir, "navigation_graph_pilot.cfg"), [
    "[VERSION]",
    "major = 1",
    "minor = 0",
    "",
    "[Node.0]",
    "name = PILOT_TU154",
    "tag = PILOT_SEAT",
    "pos = -1.610, -6.590, 68.600",
    "pbh = 0, 0, 0",
    "interactiveObject = SEAT_DEFAULT_Pilot",
    "massSection = Captain",
    "",
    "[Node.1]",
    "name = COPILOT_TU154",
    "tag = COPILOT_SEAT",
    "pos = 1.610, -6.590, 68.600",
    "pbh = 0, 0, 0",
    "interactiveObject = SEAT_DEFAULT_Copilot",
    "massSection = FirstOfficer",
    "",
    "[Node.2]",
    "name = SPAWN_EXTERIOR_TU154",
    "tag = SPAWN_EXTERIOR",
    "pos = -13.000, -19.470, 52.000",
    "pbh = 0, 0, 90",
    "projectOnGround = 1",
    "",
    "[Node.3]",
    "name = SPAWN_EXTERIOR_RTC_TU154",
    "tag = SPAWN_EXTERIOR_RTC",
    "pos = 0.000, -19.470, 85.300",
    "pbh = 0, 0, 180",
    "projectOnGround = 1",
    "",
    "[MassSection.0]",
    "name = Captain",
    "stationLoadName = Captain",
    "maxMass = 300",
    "fillProportion = 1",
    "",
    "[MassSection.1]",
    "name = FirstOfficer",
    "stationLoadName = First Officer",
    "maxMass = 300",
    "fillProportion = 1",
    "",
    "[MainGraph.0]",
    "coordinate_system = relative",
    "nodes = PILOT_TU154, COPILOT_TU154, SPAWN_EXTERIOR_TU154, SPAWN_EXTERIOR_RTC_TU154",
    "massSections = Captain, FirstOfficer",
    "",
  ].join("\n"));
}
function writeLayoutAndManifest() {
  const entries = [];
  let totalBytes = 0;
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else {
        const rel = path.relative(PKG, full).replace(/\\/g, "/");
        if (rel === "layout.json" || rel === "manifest.json") continue;
        const st = fs.statSync(full);
        const filetime = BigInt(Math.floor(st.mtimeMs)) * 10000n + 116444736000000000n;
        entries.push({ path: rel, size: st.size, date: Number(filetime) });
        totalBytes += st.size;
      }
    }
  }
  walk(PKG);
  entries.sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(path.join(PKG, "layout.json"), JSON.stringify({ content: entries }, null, 2) + "\n");
  const manifest = {
    dependencies: [],
    content_type: "AIRCRAFT",
    title: "Tupolev Tu-154M",
    manufacturer: "Tupolev",
    creator: "Felis Tu-154M Community Port",
    minimum_compatibility_version: "9.21.0.251",
    export_type: "Community",
    builder: "Microsoft Flight Simulator 2024",
    package_order_hint: "CUSTOM_SIMOBJECTS",
    package_version: "1.0.5",
    minimum_game_version: "1.9.21",
    release_notes: { neutral: { LastUpdate: "", OlderHistory: "" } },
    total_package_size: String(totalBytes).padStart(20, "0"),
  };
  fs.writeFileSync(path.join(PKG, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return { files: entries.length, totalBytes };
}
async function main() {
  const t0 = Date.now();
  if (!fs.existsSync(path.join(STAGE, "TU154_LOD0.gltf"))) {
    throw new Error("Missing staged TU154_LOD0.gltf: run Blender exporter first");
  }
  if (!fs.existsSync(path.join(SYS_OUT, "SimObjects", "Airplanes", "Tu154M", "wasm", "tu154_systems.wasm"))) {
    throw new Error("Missing staged tu154_systems.wasm: run port/systems/vm/build_msfs.mjs first");
  }
  fs.rmSync(PKG, { recursive: true, force: true });
  ensureDir(path.join(COMMON, "model"));
  ensureDir(path.join(COMMON, "texture"));
  ensureDir(path.join(COMMON, "panel"));
  ensureDir(path.join(COMMON, "effects"));
  ensureDir(path.join(COMMON, "sound"));
  ensureDir(path.join(COMMON, "wasm"));
  ensureDir(path.join(COMMON, "tu154rt"));
  const extMeta = JSON.parse(fs.readFileSync(path.join(STAGE, "TU154_ext_meta.json"), "utf8"));
  const ckMeta = JSON.parse(fs.readFileSync(path.join(STAGE, "TU154_ck_meta.json"), "utf8"));
  const ext = patchExteriorGltf(
    path.join(STAGE, "TU154_LOD0.gltf"),
    path.join(STAGE, "TU154_LOD0.bin"),
    path.join(COMMON, "model", "TU154_LOD0.gltf")
  );
  const gpu3d = injectGpuIntoExteriorGltf(ext.gl, ext.bin);
  const aux3d = injectAuxIntoExteriorGltf(ext.gl, gpu3d.bin);
  const gnd3d = injectGroundIntoExteriorGltf(ext.gl, aux3d.bin);
  const extPbr = injectExteriorPbr(ext.gl);
  LIGHT_NODES = addLightNodes(ext.gl, gnd3d.bin, fs.readFileSync(path.join(LIGHTS_DIR, "lights_systems_cfg.txt"), "utf8"));
  assertSharedVertexStretch(ext.gl, "TU154_LOD0");
  fs.writeFileSync(path.join(COMMON, "model", "TU154_LOD0.gltf"), JSON.stringify(ext.gl));
  fs.writeFileSync(path.join(COMMON, "model", "TU154_LOD0.bin"), gnd3d.bin);
  const ckGl = patchInteriorGltf(path.join(STAGE, "TU154_INTERIOR.gltf"));
  const ckLit = litMaterials(ckGl, 1000);
  const ckBin0 = fs.readFileSync(path.join(STAGE, "TU154_INTERIOR.bin"));
  const ki13 = splitCompassBowl(ckGl, ckBin0);
  const unsFrame = addUnsFrame(ckGl, ki13.bin);
  const trimmedHits = addTrimmedHitboxes(ckGl, unsFrame.bin);
  const attAnims = addAttachToggleAnims(ckGl, trimmedHits.bin);
  const efb3d = injectEfbIntoInteriorGltf(ckGl, attAnims.bin);
  const mcp3d = injectMcpIntoInteriorGltf(ckGl, efb3d.bin);
  const ckMesh = injectCockpitMesh(ckGl, mcp3d.bin);
  const nvuRep = splitNvuBlock(ckGl, ckMesh.bin);
  const compassClr = fixCompassClearances(ckGl, nvuRep.bin);
  const azs = injectAzsBreakers(ckGl, nvuRep.bin);
  const ckPbr = injectCockpitPbr(ckGl);
  const extEmis = zeroEmissive(ext.gl, ext.lit, injectGroundIntoExteriorXml(injectAuxIntoExteriorXml(injectGpuIntoExteriorXml(buildExteriorXml(extMeta, ext.smokeMade, ext.vapourMade, ext.surgeMade, ext.heatMade)))), "TU154_EXT_UNLIT");
  fs.writeFileSync(path.join(COMMON, "model", "TU154.xml"), extEmis.xml);
  const ckXml = buildInteriorXml(ckMeta, nvuRep, trimmedHits.redirects, attAnims.klnSlot);
  const intXmlBuilt = injectMcpIntoInteriorXml(injectEfbIntoInteriorXml(ckXml.xml));
  const ckSplit = splitUnlitInteriorMaterials(ckGl, ckLit, intXmlBuilt);
  const langFold = foldStaticLangVisibility(ckGl, intXmlBuilt);
  const doorbellRep = injectDoorbellIntoInteriorXml(langFold.xml);
  const rpnOpt = optimizeInteriorRpn(doorbellRep.xml);
  const intXml0 = injectAzsBreakersIntoInteriorXml(rpnOpt.xml), mirrored = ckXml.mirrored;
  const envOcc = injectEnvOccluder(ckGl, azs.bin);
  assertSharedVertexStretch(ckGl, "TU154_INTERIOR");
  fs.writeFileSync(path.join(COMMON, "model", "TU154_INTERIOR.gltf"), JSON.stringify(ckGl));
  fs.writeFileSync(path.join(COMMON, "model", "TU154_INTERIOR.bin"), envOcc.bin);
  console.log(`lit materials: exterior ${extEmis.lit} (factor 1), interior ${ckSplit.lit} (factor 1000 + ASOBO_material_emissive); ` +
    `unlit split nodes: ${ckSplit.unlitNodes} (${ckSplit.unlitMats} mats, ${ckSplit.clonedMeshes} cloned meshes); ` +
    `lang vis folded: ENG=${langFold.foldedEng}, RUS=${langFold.foldedRus}; doorbell rings: CB=${doorbellRep.cbRings}, IE=${doorbellRep.ieRings}; ` +
    `rpn opt: lang=${rpnOpt.langCompressed}, idOps=${rpnOpt.idStripped}`);
  // Interior seen from outside (cockpit and cabin through the windows): one heavy LOD fails the sim's vertex-count curve for its screen size and is culled from the exterior camera.
  const LOD0_RE = /<LOD minSize="0" ModelFile="TU154_INTERIOR\.gltf"\/>/;
  if (!LOD0_RE.test(intXml0)) throw new Error("TU154_INTERIOR.xml: LOD0 line not found");
  const intXml = intXml0.replace(LOD0_RE,
    `<LOD minSize="0.5" ModelFile="TU154_INTERIOR.gltf"/>\n\t\t<LOD minSize="0" ModelFile="${LOD_FRIEND}.gltf"/>`);
  writeLodFriend(path.join(COMMON, "model"));
  fs.writeFileSync(path.join(COMMON, "model", "TU154_INTERIOR.xml"), intXml);
  const fxSrc = path.join(LIGHTS_DIR, "effects");
  const fxFiles = fs.readdirSync(fxSrc).filter(f => f.toLowerCase().endsWith(".fx"));
  for (const f of fxFiles) fs.copyFileSync(path.join(fxSrc, f), path.join(COMMON, "effects", f));
  const sysAc = path.join(SYS_OUT, "SimObjects", "Airplanes", "Tu154M");
  copyTree(path.join(SYS_OUT, "html_ui"), path.join(PKG, "html_ui"));
  copyTree(EFB_HTML_SRC, path.join(PKG, "html_ui"));
  copyTree(path.join(sysAc, "wasm"), path.join(COMMON, "wasm"));
  copyTree(path.join(sysAc, "panel"), path.join(COMMON, "panel"));
  copyTree(path.join(sysAc, "tu154rt"), path.join(COMMON, "tu154rt"));
  writeUnsPanel(path.join(COMMON, "panel"));
  writeEfbPanelCfg(path.join(COMMON, "panel"));
  writeMcpPanelCfg(path.join(COMMON, "panel"));
  renumberVCockpits(path.join(COMMON, "panel", "panel.cfg"));
  writeConfigs();
  if (!fs.existsSync(path.join(CFG_SRC, "sound.xml")) || !fs.existsSync(SOUND_PCK_STAGE)) {
    throw new Error("Missing compiled Wwise sound assets: run build_sound.py / build_wwise_sound.py first");
  }
  fs.copyFileSync(path.join(CFG_SRC, "sound.xml"), path.join(COMMON, "sound", "sound.xml"));
  const soundPcks = fs.readdirSync(SOUND_PCK_STAGE).filter(f => f.toUpperCase().endsWith(".PC.PCK"));
  if (soundPcks.length === 0) {
    throw new Error("No .PC.PCK files found in port/msfs/stage/sound_pck");
  }
  for (const pf of soundPcks) {
    fs.copyFileSync(path.join(SOUND_PCK_STAGE, pf), path.join(COMMON, "sound", pf));
  }
  const texRep = await encodeTextures(
    path.join(COMMON, "texture"),
    STAGE,
    [...getEfbRawTextureSpec(), ...getMcpRawTextureSpec(), ...getGpuRawTextureSpec(), ...getAuxRawTextureSpec(), ...getGroundRawTextureSpec(), ...getCockpitPbrRawTextureSpec(), ...getExteriorPbrRawTextureSpec()]
  );
  const VFX_OUT = path.join(ROOT, "port", "msfs", "vfx", "compiled");
  for (const sub of ["VisualEffectLibs", "MaterialLibs"]) {
    if (!fs.existsSync(path.join(VFX_OUT, sub))) throw new Error(`Missing compiled effects ${sub}: run port/msfs/vfx/compile_vfx.ps1`);
    copyTree(path.join(VFX_OUT, sub), path.join(PKG, sub));
  }
  {
    const { GUID_WINGVAPOUR } = require(path.join(ROOT, "port", "msfs", "tools", "inject_wingvapour.cjs"));
    const dir = path.join(VFX_OUT, "VisualEffectLibs", "tu154m-port", "wingvapour");
    const spbBufs = fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".spb")).map((n) => fs.readFileSync(path.join(dir, n)));
    for (const guid of [GUID_WINGVAPOUR, GUID_SURGE_FLAME]) {
      const h = guid.replace(/[{}-]/g, "");
      const le = Buffer.from(h.slice(6, 8) + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2) + h.slice(10, 12) + h.slice(8, 10) + h.slice(14, 16) + h.slice(12, 14) + h.slice(16), "hex");
      if (!spbBufs.some((b) => b.includes(le))) throw new Error(`Compiled effects do not contain ${guid}: rerun port/msfs/vfx/compile_vfx.ps1`);
    }
  }
  // 6. layout.json + manifest.json
  const layRep = writeLayoutAndManifest();
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(JSON.stringify({
    elapsed_s: Number(elapsed),
    textures: texRep,
    fx_files: fxFiles.length,
    sound_pcks: soundPcks.length,
    efb_3d: efb3d.stats,
    mcp_3d: mcp3d.stats,
    cockpit_mesh: ckMesh.stats,
    azs_breakers: azs.stats,
    cockpit_pbr: ckPbr,
    exterior_pbr: extPbr,
    env_occluder: envOcc.stats,
    nvu_block_swappable: {
      animatedNodes: nvuRep.dropNodes.length,
      staticNodes: nvuRep.staticNodes.length,
      cutTris: nvuRep.cutTris,
      reachTris: nvuRep.reachTris,
      aftStripTris: nvuRep.aftStripTris,
    },
    uns_frame: { verts: unsFrame.verts, tris: unsFrame.tris },
    trimmed_hitboxes: {
      total: trimmedHits.redirects.length,
      explicit: Object.keys(trimmedHits.summary.explicit).length,
      pinch_spikes: trimmedHits.summary.pinchSpikes,
    },
    ki13_bowl: { window_tris: ki13.windowTris, case_tris: ki13.caseTris, glass_tris: ki13.glassTris },
    compass_clearances: compassClr,
    ext_emissive_nodes: Object.keys(extMeta.emissive_nodes || {}).length,
    wing_reg_decals: ext.wingDecals,
    ck_split_emissive_mirrored: mirrored,
    layout_files: layRep.files,
    package_mb: Number((layRep.totalBytes / 1e6).toFixed(1)),
  }, null, 2));
}
main().catch(err => {
  console.error(err);
  process.exit(1);
});
