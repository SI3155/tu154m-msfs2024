# Offline MSFS 2024 Modular SimObject package validator for Tu-154M.
import csv, json, os, re, sys
import xml.etree.ElementTree as ET
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
PKG = os.path.join(ROOT, "port", "msfs", "package")
if "--pkg" in sys.argv:
    _pi = sys.argv.index("--pkg")
    if _pi + 1 >= len(sys.argv):
        raise SystemExit("--pkg requires a directory path")
    PKG = os.path.abspath(sys.argv[_pi + 1])
COMMON = os.path.join(PKG, "SimObjects", "Airplanes", "Tu154M", "common")
PRESET = os.path.join(PKG, "SimObjects", "Airplanes", "Tu154M", "presets", "felis", "tu154m")
KTX2_MAGIC = bytes.fromhex("ab4b5458203230bb0d0a1a0a")
WASM_MAGIC = b"\x00asm"
FORBIDDEN = [
    re.compile(r"TODO"),
    re.compile(r"[A-Za-z]:\\Users\\", re.I),
]
def main():
    errs = []
    # 1. manifest.json & layout.json
    manifest = json.load(open(os.path.join(PKG, "manifest.json"), encoding="utf-8"))
    layout = json.load(open(os.path.join(PKG, "layout.json"), encoding="utf-8"))
    if manifest.get("content_type") != "AIRCRAFT":
        errs.append(f"manifest content_type != AIRCRAFT: {manifest.get('content_type')}")
    if manifest.get("export_type") != "Community":
        errs.append(f"manifest export_type != Community: {manifest.get('export_type')}")
    listed = {}
    sum_size = 0
    for item in layout.get("content", []):
        rel = item["path"]
        full = os.path.join(PKG, rel.replace("/", os.sep))
        if not os.path.isfile(full):
            errs.append(f"layout missing file: {rel}")
            continue
        sz = os.path.getsize(full)
        if sz != item["size"]:
            errs.append(f"layout size mismatch {rel}: {sz} != {item['size']}")
        listed[rel] = sz
        sum_size += sz
    if int(manifest.get("total_package_size", "0")) != sum_size:
        errs.append(f"manifest total_package_size {manifest.get('total_package_size')} != {sum_size}")
    # Verify no unlisted files in package
    unlisted = []
    for dp, _dn, fns in os.walk(PKG):
        for fn in fns:
            rel = os.path.relpath(os.path.join(dp, fn), PKG).replace("\\", "/")
            if rel in ("layout.json", "manifest.json"):
                continue
            if rel not in listed:
                unlisted.append(rel)
    if unlisted:
        errs.append(f"{len(unlisted)} unlisted files in package: {unlisted[:5]}")
    ext_xml_path = os.path.join(COMMON, "model", "TU154.xml")
    int_xml_path = os.path.join(COMMON, "model", "TU154_INTERIOR.xml")
    ext_root = ET.parse(ext_xml_path).getroot()
    int_root = ET.parse(int_xml_path).getroot()
    inp_events = int_root.findall(".//InputEvent")
    if len(inp_events) != 1 or inp_events[0].attrib.get("ID") != "TU154_COCKPIT_COMMANDS":
        errs.append(f"TU154_INTERIOR.xml missing TU154_COCKPIT_COMMANDS InputEvent (found {len(inp_events)})")
    ext_anims = {a.attrib.get("Name") for a in ext_root.findall(".//Animation") if a.attrib.get("Name")}
    ext_vis = ext_root.findall(".//Visibility")
    ext_emis = ext_root.findall(".//EmissiveFactor")
    ext_mrs = ext_root.findall(".//MouseRect")
    ext_gl = json.load(open(os.path.join(COMMON, "model", "TU154_LOD0.gltf"), encoding="utf-8"))
    ext_gl_anims = {a["name"] for a in ext_gl.get("animations", [])}
    if ext_anims != ext_gl_anims:
        errs.append(f"TU154.xml animations ({len(ext_anims)}) != TU154_LOD0.gltf animations ({len(ext_gl_anims)})")
    if len(ext_anims) == 0:
        errs.append("TU154.xml has 0 animations")
    # Verify every L:1: variable referenced in TU154.xml is exported by tu154_systems.wasm (Lua exports, R.zout, or C++ ZVars)
    exp_csv = os.path.join(ROOT, "port", "systems", "runtime", "exports.csv")
    msfs_cpp = os.path.join(ROOT, "port", "systems", "vm", "tu154_msfs.cpp")
    exported_lvars = {"L:1:" + m for m in re.findall(r'fsVarsRegisterZVar\("([^"]+)"\)', open(msfs_cpp, encoding="utf-8").read())}
    rt_dir = os.path.join(ROOT, "port", "systems", "runtime")
    for fn in os.listdir(rt_dir):
        if fn.endswith(".lua"):
            txt_l = open(os.path.join(rt_dir, fn), encoding="utf-8").read()
            for m in re.findall(r"R\.zout\(\s*['\"]([A-Za-z0-9_]+)['\"]|M\.zvar\(\s*['\"]([A-Za-z0-9_]+)['\"]|smoke\s*=\s*['\"]([A-Za-z0-9_]+)['\"]", txt_l):
                lv = m[0] or m[1] or m[2]
                if lv:
                    exported_lvars.add("L:1:" + lv)
    for i, line in enumerate(open(exp_csv, encoding="utf-8")):
        if i == 0:
            continue
        parts = line.strip().split(",")
        if parts and parts[0]:
            exported_lvars.add("L:1:" + parts[0])
    ext_xml_txt = open(ext_xml_path, encoding="utf-8").read()
    ext_lvars = set(re.findall(r"L:1:[A-Za-z0-9_]+", ext_xml_txt))
    missing_ext_lvars = ext_lvars - exported_lvars
    if missing_ext_lvars:
        errs.append(f"TU154.xml references {len(missing_ext_lvars)} L:1: vars missing from exports.csv: {sorted(missing_ext_lvars)[:5]}")
    # 3. glTFs + KTX2 textures + sidecars + TU154_PANEL VCockpit check
    tex_dir = os.path.join(COMMON, "texture")
    checked_tex = set()
    for gname in ("TU154_LOD0.gltf", "TU154_INTERIOR.gltf"):
        gl = json.load(open(os.path.join(COMMON, "model", gname), encoding="utf-8"))
        bpath = os.path.join(COMMON, "model", gl["buffers"][0]["uri"])
        if not os.path.isfile(bpath) or os.path.getsize(bpath) != gl["buffers"][0]["byteLength"]:
            errs.append(f"{gname}: missing or mismatched bin {bpath}")
        for img in gl.get("images", []):
            uri = img["uri"]
            if uri in checked_tex:
                continue
            checked_tex.add(uri)
            tp = os.path.join(tex_dir, uri)
            jp = tp + ".json"
            if not os.path.isfile(tp):
                errs.append(f"{gname}: missing KTX2 {uri}")
                continue
            with open(tp, "rb") as f:
                if f.read(12) != KTX2_MAGIC:
                    errs.append(f"bad KTX2 magic: {uri}")
            if not os.path.isfile(jp):
                errs.append(f"missing KTX2 sidecar: {uri}.json")
            else:
                sc = json.load(open(jp, encoding="utf-8"))
                if sc.get("Version") != 2 or not sc.get("Flags"):
                    errs.append(f"bad KTX2 sidecar: {uri}.json")
        if gname == "TU154_LOD0.gltf":
            wd_idx = [i for i, m in enumerate(gl["materials"]) if m.get("name") == "TU_WINGS_DECAL"]
            if len(wd_idx) != 1:
                errs.append(f"TU154_LOD0.gltf: expected 1 TU_WINGS_DECAL material, got {len(wd_idx)}")
            else:
                wd = gl["materials"][wd_idx[0]]
                if wd.get("alphaMode") != "BLEND":
                    errs.append(f"TU_WINGS_DECAL alphaMode != BLEND: {wd.get('alphaMode')}")
                if "ASOBO_material_geometry_decal" not in wd.get("extensions", {}):
                    errs.append("TU_WINGS_DECAL missing ASOBO_material_geometry_decal extension")
                if not wd.get("extensions", {}).get("ASOBO_material_shadow_options", {}).get("noCastShadow"):
                    errs.append("TU_WINGS_DECAL missing noCastShadow")
                by_name = {n.get("name"): n for n in gl["nodes"] if "name" in n}
                for dnode in ("EX_WI_anim_wing_flx_right_b044", "EX_WI_anim_wing_flx_left_b046"):
                    nd = by_name.get(dnode)
                    if not nd or "mesh" not in nd:
                        errs.append(f"TU154_LOD0.gltf missing wing decal node {dnode}")
                    elif any(p.get("material") != wd_idx[0] for p in gl["meshes"][nd["mesh"]]["primitives"]):
                        errs.append(f"TU154_LOD0.gltf {dnode} does not use TU_WINGS_DECAL")
            wings_sc_path = os.path.join(tex_dir, "TU154_WINGS_ALBD.PNG.KTX2.json")
            if os.path.isfile(wings_sc_path):
                wsc = json.load(open(wings_sc_path, encoding="utf-8"))
                if not wsc.get("HasTransp"):
                    errs.append("TU154_WINGS_ALBD.PNG.KTX2.json missing HasTransp=true")
        if gname == "TU154_INTERIOR.gltf":
            for vmat in ("TU154_PANEL", "$TU154_EFB_L", "$TU154_EFB_R"):
                pm = [m for m in gl["materials"] if m["name"] == vmat]
                if len(pm) != 1:
                    errs.append(f"TU154_INTERIOR.gltf: expected 1 {vmat} material, got {len(pm)}")
                else:
                    m0 = pm[0]
                    if "ASOBO_material_emissive" not in m0.get("extensions", {}):
                        errs.append(f"{vmat} missing ASOBO_material_emissive extension")
                    if m0.get("pbrMetallicRoughness", {}).get("roughnessFactor") != 0.0:
                        errs.append(f"{vmat} roughnessFactor != 0.0")
            if "ASOBO_material_emissive" not in gl.get("extensionsUsed", []):
                errs.append("TU154_INTERIOR.gltf extensionsUsed missing ASOBO_material_emissive")
            occ_mats = [i for i, m in enumerate(gl["materials"]) if m.get("name") == "TU154_ENV_OCCLUDER_MAT"]
            if len(occ_mats) != 1:
                errs.append(f"TU154_INTERIOR.gltf: expected 1 TU154_ENV_OCCLUDER_MAT material, got {len(occ_mats)}")
            else:
                om = gl["materials"][occ_mats[0]]
                if "ASOBO_material_environment_occluder" not in om.get("extensions", {}):
                    errs.append("TU154_ENV_OCCLUDER_MAT missing ASOBO_material_environment_occluder extension")
                occ_nodes = [n for n in gl["nodes"] if n.get("name") == "TU154_ENV_OCCLUDER" and "mesh" in n]
                if len(occ_nodes) != 1:
                    errs.append(f"TU154_INTERIOR.gltf: expected 1 TU154_ENV_OCCLUDER node, got {len(occ_nodes)}")
            if "ASOBO_material_environment_occluder" not in gl.get("extensionsUsed", []):
                errs.append("TU154_INTERIOR.gltf extensionsUsed missing ASOBO_material_environment_occluder")
    pcfg = open(os.path.join(COMMON, "panel", "panel.cfg"), encoding="utf-8").read()
    for vtex in ("TU154_PANEL", "$TU154_EFB_L", "$TU154_EFB_R"):
        if not re.search(rf"^\s*texture\s*=\s*{re.escape(vtex)}\s*$", pcfg, re.M):
            errs.append(f"panel.cfg missing texture = {vtex}")
    gauges = re.findall(r"^\s*htmlgauge00\s*=\s*([^,\s]+)", pcfg, re.M)
    if not gauges:
        errs.append("panel.cfg missing htmlgauge00")
    else:
        for g_raw in gauges:
            if g_raw.startswith("NavSystems/"):
                continue  # sim-provided WT UNS-1
            g_rel = g_raw.split("?", 1)[0]
            gpath = os.path.join(PKG, "html_ui", "Pages", "VCockpit", "Instruments", g_rel.replace("/", os.sep))
            if not os.path.isfile(gpath):
                errs.append(f"panel.cfg htmlgauge00 target missing: {gpath}")
    # 5. systems.cfg WASM_SYSTEM.0 & 32 LIGHTS -> .fx
    scfg = open(os.path.join(COMMON, "config", "systems.cfg"), encoding="utf-8").read()
    mm = re.search(r"^\s*ModulePath\s*=\s*(\S+)", scfg, re.M)
    pm_ = re.search(r'^\s*ParameterString\s*=\s*"tu154rt=([^"]+)"', scfg, re.M)
    if not mm or not pm_:
        errs.append("systems.cfg missing ModulePath or ParameterString")
    else:
        wpath = os.path.join(PKG, mm.group(1).replace("/", os.sep))
        rtpath = os.path.join(PKG, pm_.group(1).replace("/", os.sep))
        if not os.path.isfile(wpath) or open(wpath, "rb").read(4) != WASM_MAGIC:
            errs.append(f"invalid or missing WASM module: {wpath}")
        if not os.path.isfile(os.path.join(rtpath, "lua", "manifest.txt")):
            errs.append(f"missing tu154rt/lua/manifest.txt at {rtpath}")
    fx_refs = re.findall(r"#EffectFile:([A-Za-z0-9_]+)", scfg)
    n_ck = sum(1 for _ in csv.reader(open(os.path.join(ROOT, "port", "model", "lights", "lights_cockpit.csv"), encoding="utf-8"))) - 1
    if len(fx_refs) != 38 + n_ck:
        errs.append(f"expected {38 + n_ck} lightdef EffectFile entries (38 exterior + {n_ck} cockpit), got {len(fx_refs)}")
    fx_dir = os.path.join(COMMON, "effects")
    for fx in set(fx_refs):
        if not os.path.isfile(os.path.join(fx_dir, fx + ".fx")):
            errs.append(f"missing .fx file for lightdef: {fx}.fx")
    pacfg = open(os.path.join(PRESET, "config", "aircraft.cfg"), encoding="utf-8").read()
    if "[MODULAR_MERGE]" in pacfg:
        errs.append("preset aircraft.cfg must not contain [MODULAR_MERGE]")
    if 'icao_type_designator = "T154"' not in pacfg:
        errs.append("preset aircraft.cfg missing icao_type_designator = T154")
    fmcfg = open(os.path.join(COMMON, "config", "flight_model.cfg"), encoding="utf-8").read()
    if "[FUEL_SYSTEM]" not in fmcfg or "Tank.6 =" not in fmcfg:
        errs.append("package flight_model.cfg missing 6-tank [FUEL_SYSTEM]")
    if "[FLAPS.1]" not in fmcfg:
        errs.append("package flight_model.cfg missing [FLAPS.1] slats")
    engcfg = open(os.path.join(COMMON, "config", "engines.cfg"), encoding="utf-8").read()
    if "n1_and_mach_on_thrust_table" not in engcfg or "static_thrust = 23149" not in engcfg:
        errs.append("package engines.cfg missing D-30KU-154 thrust table or static thrust")
    snd_dir = os.path.join(COMMON, "sound")
    snd_xml = os.path.join(snd_dir, "sound.xml")
    snd_count = 0
    snd_events = set()
    if not os.path.isfile(snd_xml):
        errs.append("package missing common/sound/sound.xml")
    else:
        sroot = ET.parse(snd_xml).getroot()
        sels = sroot.findall(".//Sound")
        snd_count = len(sels)
        mp = sroot.find(".//WwisePackages/MainPackage")
        if mp is None or not mp.attrib.get("Name"):
            errs.append("package sound.xml missing MainPackage")
        else:
            mname = mp.attrib["Name"]
            pnames = [mname] + [x.attrib.get("Name", "") for x in sroot.findall(".//WwisePackages/AdditionalPackage") if x.attrib.get("Name")]
            pck_data = bytearray()
            for pn in pnames:
                pp = os.path.join(snd_dir, f"{pn}.PC.PCK")
                if not os.path.isfile(pp):
                    errs.append(f"package common/sound missing {pn}.PC.PCK")
                else:
                    pck_data.extend(open(pp, "rb").read())
            for el in sels:
                we = el.attrib.get("WwiseEvent", "")
                if we:
                    snd_events.add(we)
                    h = 2166136261
                    for b in f"Play_{mname}_{we}".lower().encode("ascii"):
                        h = ((h * 16777619) & 0xFFFFFFFF) ^ b
                    if pck_data and h.to_bytes(4, "little") not in pck_data:
                        errs.append(f"package sound PCKs missing Wwise event Play_{mname}_{we}")
    efb_ui = os.path.join(PKG, "html_ui", "Pages", "VCockpit", "Instruments", "TU154", "EFB")
    efb_req = (
        "TU154_EFB.html", "TU154_EFB.css", "TU154_EFB.js", "TU154_EFB_nav.js",
        "TU154_EFB_autofe.js", "TU154_EFB_sound.js",
        "fonts/Inter-Regular.ttf", "fonts/Inter-SemiBold.ttf",
    )
    for fn in efb_req:
        p = os.path.join(efb_ui, fn)
        if not os.path.isfile(p):
            errs.append(f"package missing 3D EFB file: {os.path.relpath(p, PKG)}")
    for fn in sorted(os.listdir(efb_ui)) if os.path.isdir(efb_ui) else []:
        if not fn.endswith(".js") or fn == "TU154_EFB_nav.js":
            continue
        for ln, line in enumerate(open(os.path.join(efb_ui, fn), encoding="utf-8"), 1):
            if line.lstrip().startswith("//"):
                continue
            for bad in ("\u2014", "\u2013", "\u2212", "\u00ab", "\u00bb", "\u2116"):
                if bad in line:
                    errs.append(f"3D EFB {fn}:{ln} contains unsupported glyph U+{ord(bad):04X}")
    if not int_root.findall(".//Component[@ID='TU154_EFB_BEHAVIORS']"):
        errs.append("TU154_INTERIOR.xml missing TU154_EFB_BEHAVIORS component")
    hygiene_hits = []
    for rel in listed:
        if rel.startswith("SimObjects/Airplanes/Tu154M/common/tu154rt/"):
            continue
        if rel.endswith("TU154_EFB_nav.js") or rel.lower().endswith(".ttf"):
            continue
        if not rel.lower().endswith((".cfg", ".xml", ".json", ".fx")) and not rel.startswith("html_ui/Pages/VCockpit/Instruments/TU154/EFB/"):
            continue
        txt = open(os.path.join(PKG, rel.replace("/", os.sep)), encoding="utf-8", errors="ignore").read()
        for pat in FORBIDDEN:
            if pat.search(txt):
                hygiene_hits.append(f"{rel}: matched {pat.pattern}")
    if hygiene_hits:
        errs.append(f"release hygiene hits: {hygiene_hits[:10]}")
    if "--release" in sys.argv:
        cfg_txt = open(os.path.join(COMMON, "tu154rt", "lua", "config.lua"), encoding="utf-8", errors="ignore").read()
        if re.search(r"^\s*devOverride\s*=\s*true", cfg_txt, re.M):
            errs.append("release: lua/config.lua has devOverride = true (internal build only)")
    rep = {
        "layout_files": len(listed),
        "total_mb": round(sum_size / 1e6, 1),
        "ktx2_textures_checked": len(checked_tex),
        "lightdefs": len(fx_refs),
        "fx_unique": len(set(fx_refs)),
        "ext_xml_animations": len(ext_anims),
        "ext_xml_visibility": len(ext_vis),
        "ext_xml_emissive_components": len(ext_emis),
        "ext_xml_mouserects": len(ext_mrs),
        "ext_xml_lvars": len(ext_lvars),
        "int_xml_presets": len(int_root.findall(".//InputEvent/Presets/Preset")),
        "sound_entries": snd_count,
        "sound_events": len(snd_events),
        "efb_3d_vcockpit": os.path.isdir(efb_ui),
        "errors": errs,
    }
    print(json.dumps(rep, indent=2))
    if errs:
        print(f"FAIL PACKAGE-CHECK: {len(errs)} error(s)", file=sys.stderr)
        sys.exit(1)
    print(f"PASS PACKAGE-CHECK: {len(listed)} files ({rep['total_mb']} MB), {len(checked_tex)} KTX2+sidecars, {len(fx_refs)} lights/{len(set(fx_refs))} fx, WASM+VCockpit+XML valid")
if __name__ == "__main__":
    main()
