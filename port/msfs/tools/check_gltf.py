# Offline glTF & cockpit contract verification for Tu-154M MSFS 2024 export.
import csv, json, math, os, re, sys
import numpy as np
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
STAGE = os.path.join(ROOT, "port", "msfs", "stage")
EXT_OUT = os.path.join(ROOT, "port", "model", "out")
CK_OUT = os.path.join(ROOT, "port", "cockpit", "out")
VERT = np.dtype([
    ("p", "<f4", 3),
    ("t", "i1", 4),
    ("n", "i1", 4),
    ("uv0", "<u2", 2),
    ("uv1", "<u2", 2),
    ("c", "<u2", 4),
])
FPS = 24.0
def to_g(p):
    return np.array([p[0], p[2], -p[1]], dtype=np.float64)
def q_g(qb):
    w, x, y, z = qb
    return np.array([x, z, -y, w], dtype=np.float64)
def check_packed_gltf(name, textures_json):
    gpath = os.path.join(STAGE, f"{name}.gltf")
    bpath = os.path.join(STAGE, f"{name}.bin")
    gl = json.load(open(gpath, encoding="utf-8"))
    blob = open(bpath, "rb").read()
    errs = []
    if len(blob) != gl["buffers"][0]["byteLength"]:
        errs.append(f"{name}: bin size mismatch {len(blob)} != {gl['buffers'][0]['byteLength']}")
    bv0, bv1 = gl["bufferViews"][0], gl["bufferViews"][1]
    if bv0.get("byteStride") != 36 or bv0.get("target") != 34962:
        errs.append(f"{name}: bad vertex bufferView {bv0}")
    if bv1.get("target") != 34963:
        errs.append(f"{name}: bad index bufferView {bv1}")
    ext_asset = gl["asset"].get("extensions", {})
    if ext_asset.get("ASOBO_normal_map_convention", {}).get("tangent_space_convention") != "DirectX":
        errs.append(f"{name}: missing DirectX normal map convention")
    opt = ext_asset.get("ASOBO_asset_optimized", {})
    if opt.get("MajorVersion") != 4 or opt.get("MinorVersion") != 7:
        errs.append(f"{name}: bad ASOBO_asset_optimized version {opt}")
    # Node names and ASOBO_unique_id must be unique: the sim binds behaviours / animations / mouse rects by name and silently uses one of two equal names
    seen_n, seen_u, dup_n, dup_u = set(), set(), [], []
    for nd in gl["nodes"]:
        nm = nd.get("name")
        if nm is not None:
            (dup_n.append(nm) if nm in seen_n else seen_n.add(nm))
        uid = nd.get("extensions", {}).get("ASOBO_unique_id", {}).get("id")
        if uid is not None:
            (dup_u.append(uid) if uid in seen_u else seen_u.add(uid))
    if dup_n:
        errs.append(f"{name}: {len(dup_n)} duplicate node names: {sorted(set(dup_n))[:5]}")
    if dup_u:
        errs.append(f"{name}: {len(dup_u)} duplicate ASOBO_unique_id: {sorted(set(dup_u))[:5]}")
    # Check every primitive's vertices, normals, indices
    accs = gl["accessors"]
    n_verts = 0
    n_tris = 0
    bad_norm = 0
    bad_pos = 0
    bad_idx = 0
    for mi, m in enumerate(gl["meshes"]):
        for prim in m["primitives"]:
            ex = prim.get("extras", {}).get("ASOBO_primitive", {})
            if ex.get("VertexType") != "VTX" or ex.get("VertexVersion") != 2:
                errs.append(f"{name}: mesh {mi} bad ASOBO_primitive {ex}")
            pa = accs[prim["attributes"]["POSITION"]]
            ia = accs[prim["indices"]]
            vc = pa["count"]
            ic = ia["count"]
            n_verts += vc
            n_tris += ic // 3
            vbuf = np.frombuffer(blob, dtype=VERT, count=vc, offset=bv0["byteOffset"] + pa["byteOffset"])
            ibuf = np.frombuffer(blob, dtype="<u2", count=ic, offset=bv1["byteOffset"] + ia["byteOffset"])
            if not np.all(np.isfinite(vbuf["p"])):
                bad_pos += int((~np.all(np.isfinite(vbuf["p"]), axis=1)).sum())
            nlen = np.linalg.norm(vbuf["n"][:, :3].astype(np.float32) / 127.0, axis=1)
            bad_norm += int((nlen < 0.5).sum())
            if len(ibuf) and int(ibuf.max()) >= vc:
                bad_idx += 1
    if bad_pos:
        errs.append(f"{name}: {bad_pos} non-finite vertex positions")
    if bad_idx:
        errs.append(f"{name}: {bad_idx} primitives with out-of-range indices")
    # Check images & raw staging
    for img in gl.get("images", []):
        uri = img["uri"]
        if not uri.endswith(".PNG.KTX2"):
            errs.append(f"{name}: image uri not .PNG.KTX2: {uri}")
        stem = uri[:-9]
        if stem not in textures_json:
            errs.append(f"{name}: texture {stem} missing from textures.json")
        rpath = os.path.join(STAGE, stem + ".raw")
        if not os.path.exists(rpath):
            errs.append(f"{name}: missing raw texture {rpath}")
    return {
        "name": name,
        "nodes": len(gl["nodes"]),
        "meshes": len(gl["meshes"]),
        "materials": len(gl["materials"]),
        "textures": len(gl.get("images", [])),
        "vertices": n_verts,
        "triangles": n_tris,
        "bad_normals": bad_norm,
        "bbox_min": [round(x, 2) for x in opt["BoundingBoxMin"]],
        "bbox_max": [round(x, 2) for x in opt["BoundingBoxMax"]],
        "errors": errs,
        "gl": gl,
        "blob": blob,
    }
def check_cockpit_contract(gl, blob):
    errs = []
    tab = json.load(open(os.path.join(CK_OUT, "cockpit_anim_table.json"), encoding="utf-8"))
    cnodes = {n["node"]: n for n in tab["nodes"]}
    gnodes = gl["nodes"]
    gby_name = {nd["name"]: (i, nd) for i, nd in enumerate(gnodes)}
    parent_of = {}
    for i, nd in enumerate(gnodes):
        for c in nd.get("children", []):
            parent_of[gnodes[c]["name"]] = nd["name"]
    max_t_err = 0.0
    for name, nd in cnodes.items():
        if name not in gby_name:
            errs.append(f"missing contract node: {name}")
            continue
        _i, gnd = gby_name[name]
        gp = parent_of.get(name)
        if gp != nd["parent"]:
            errs.append(f"parent mismatch on {name}: glTF={gp} expected={nd['parent']}")
        exp_t = to_g(nd["origin"]) - (to_g(cnodes[nd["parent"]]["origin"]) if nd["parent"] else np.zeros(3))
        got_t = np.array(gnd.get("translation", [0.0, 0.0, 0.0]), dtype=np.float64)
        err = float(np.linalg.norm(got_t - exp_t))
        if err > max_t_err:
            max_t_err = err
    if max_t_err > 1e-4:
        errs.append(f"max rest translation error {max_t_err:.6f} m > 1e-4")
    exp_tracks = {t["track"] for t in tab["tracks"]}
    got_anims = {a["name"]: a for a in gl.get("animations", [])}
    missing_tr = exp_tracks - set(got_anims)
    extra_tr = set(got_anims) - exp_tracks
    if missing_tr:
        errs.append(f"missing {len(missing_tr)} tracks: {sorted(missing_tr)[:5]}")
    if extra_tr:
        errs.append(f"extra {len(extra_tr)} tracks: {sorted(extra_tr)[:5]}")
    accs = gl["accessors"]
    bvs = gl["bufferViews"]
    def read_acc(ai):
        a = accs[ai]
        bv = bvs[a["bufferView"]]
        cols = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        arr = np.frombuffer(blob, dtype="<f4", count=a["count"] * cols, offset=bv["byteOffset"] + a.get("byteOffset", 0))
        return arr.reshape(a["count"], cols) if cols > 1 else arr
    max_time_err = 0.0
    max_q_err = 0.0
    max_d_err = 0.0
    for nd in tab["nodes"]:
        po = np.array(cnodes[nd["parent"]]["origin"], np.float64) if nd["parent"] else None
        org = np.array(nd["origin"], np.float64)
        for st in nd.get("stages", []):
            an = got_anims.get(st["track"])
            if not an:
                continue
            ni = gby_name[nd["node"]][0]
            ch_by_path = {ch["target"]["path"]: ch for ch in an["channels"] if ch["target"]["node"] == ni}
            if "rotation" not in ch_by_path or "translation" not in ch_by_path:
                errs.append(f"track {st['track']} missing channel on {nd['node']}")
                continue
            rs = an["samplers"][ch_by_path["rotation"]["sampler"]]
            ts = an["samplers"][ch_by_path["translation"]["sampler"]]
            times = read_acc(rs["input"])
            rots = read_acc(rs["output"])
            trans = read_acc(ts["output"])
            exp_times = np.array([k["frame"] / FPS for k in st["keys"]], dtype=np.float64)
            exp_rots = np.array([q_g(k["quat_wxyz"]) for k in st["keys"]], dtype=np.float64)
            exp_trans = np.array([to_g(org + np.array(k["disp"], np.float64)) - (to_g(po) if po is not None else np.zeros(3)) for k in st["keys"]], dtype=np.float64)
            if len(times) != len(exp_times):
                errs.append(f"key count mismatch on {st['track']}/{nd['node']}")
                continue
            max_time_err = max(max_time_err, float(np.max(np.abs(times - exp_times))))
            max_q_err = max(max_q_err, float(np.max(np.linalg.norm(rots - exp_rots, axis=1))))
            max_d_err = max(max_d_err, float(np.max(np.linalg.norm(trans - exp_trans, axis=1))))
    if max_time_err > 1e-4 or max_q_err > 1e-4 or max_d_err > 1e-4:
        errs.append(f"anim key error: time={max_time_err:.6f} q={max_q_err:.6f} d={max_d_err:.6f}")
    xml = open(os.path.join(CK_OUT, "tu154_interior.xml"), encoding="utf-8").read()
    xml_nodes = set(re.findall(r'\bNode="([^"]+)"', xml))
    missing_xml_nodes = xml_nodes - set(gby_name)
    if missing_xml_nodes:
        errs.append(f"{len(missing_xml_nodes)} XML nodes missing from glTF: {sorted(missing_xml_nodes)[:5]}")
    mr_nodes = set(re.findall(r'<Component ID="CKI_[^"]+" Node="([^"]+)">', xml))
    mr_no_mesh = [n for n in mr_nodes if "mesh" not in gby_name[n][1]]
    if mr_no_mesh:
        errs.append(f"{len(mr_no_mesh)} MouseRect nodes have NO mesh: {mr_no_mesh[:5]}")
    mats = gl["materials"]
    mat_names = {m["name"] for m in mats}
    if "TU154_PANEL" not in mat_names:
        errs.append("TU154_PANEL material missing")
    if "TU154_CK_HIT" not in mat_names:
        errs.append("TU154_CK_HIT material missing")
    if "TU_CK_PANEL" in mat_names:
        errs.append("legacy TU_CK_PANEL material still present")
    panel_nodes = []
    hit_nodes = []
    for nd in gnodes:
        if "mesh" not in nd:
            continue
        mi = gl["meshes"][nd["mesh"]]["primitives"][0]["material"]
        mn = mats[mi]["name"]
        if mn == "TU154_PANEL":
            panel_nodes.append(nd["name"])
        elif mn == "TU154_CK_HIT":
            hit_nodes.append(nd["name"])
    if panel_nodes != ["CKD_PN_14363"]:
        errs.append(f"TU154_PANEL expected only on CKD_PN_14363, got {panel_nodes}")
    if "mesh" in gby_name["CKD_PN_14361"][1] or "mesh" in gby_name["CKD_PN_14368"][1]:
        errs.append("camera wall nodes CKD_PN_14361/14368 still carry a mesh")
    return {
        "contract_nodes": len(cnodes),
        "tracks": len(got_anims),
        "xml_nodes": len(xml_nodes),
        "mouse_rect_nodes": len(mr_nodes),
        "panel_nodes": panel_nodes,
        "hit_mesh_nodes": len(hit_nodes),
        "max_rest_err_m": round(max_t_err, 6),
        "max_time_err_s": round(max_time_err, 6),
        "max_q_err": round(max_q_err, 6),
        "max_disp_err_m": round(max_d_err, 6),
        "errors": errs,
    }
def check_raw_textures(tj):
    errs = []
    total_bytes = 0
    for name, (_role, (_kind, _src)) in tj.items():
        p = os.path.join(STAGE, name + ".raw")
        if not os.path.exists(p):
            errs.append(f"missing raw: {name}")
            continue
        with open(p, "rb") as f:
            hdr = f.readline().decode("ascii").strip().split()
            w, h, ch = int(hdr[0]), int(hdr[1]), int(hdr[2])
            data_len = os.path.getsize(p) - f.tell()
        if data_len != w * h * ch:
            errs.append(f"raw size mismatch {name}: {data_len} != {w}*{h}*{ch}")
        total_bytes += data_len
    return {"count": len(tj), "raw_mb": round(total_bytes / 1e6, 1), "errors": errs}
def check_exterior_contract(gl, blob):
    tab = json.load(open(os.path.join(EXT_OUT, "ext_anim_table.json"), encoding="utf-8"))
    xml = open(os.path.join(EXT_OUT, "tu154_exterior.xml"), encoding="utf-8").read()
    enodes = {n["node"]: n for n in tab["nodes"]}
    gnodes = gl["nodes"]
    gby_name = {nd["name"]: (i, nd) for i, nd in enumerate(gnodes)}
    errs = []
    parent_of = {}
    for nd in gnodes:
        for c in nd.get("children", []):
            parent_of[gnodes[c]["name"]] = nd["name"]
    max_t_err = 0.0
    for name, nd in enodes.items():
        if name not in gby_name:
            errs.append(f"ext missing contract node: {name}")
            continue
        _i, gnd = gby_name[name]
        gp = parent_of.get(name)
        if gp != nd["parent"]:
            errs.append(f"ext parent mismatch on {name}: glTF={gp} expected={nd['parent']}")
        exp_t = to_g(nd["origin"]) - (to_g(enodes[nd["parent"]]["origin"]) if nd["parent"] else np.zeros(3))
        got_t = np.array(gnd.get("translation", [0.0, 0.0, 0.0]), dtype=np.float64)
        err = float(np.linalg.norm(got_t - exp_t))
        if err > max_t_err:
            max_t_err = err
    if max_t_err > 1e-4:
        errs.append(f"ext max rest translation error {max_t_err:.6f} m > 1e-4")
    exp_tracks = {t["track"] for t in tab["tracks"]}
    got_anims = {a["name"]: a for a in gl.get("animations", [])}
    missing_tr = exp_tracks - set(got_anims)
    extra_tr = set(got_anims) - exp_tracks
    if missing_tr:
        errs.append(f"ext missing {len(missing_tr)} tracks: {sorted(missing_tr)[:5]}")
    if extra_tr:
        errs.append(f"ext extra {len(extra_tr)} tracks: {sorted(extra_tr)[:5]}")
    accs = gl["accessors"]
    bvs = gl["bufferViews"]
    def read_acc(ai):
        a = accs[ai]
        bv = bvs[a["bufferView"]]
        cols = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        arr = np.frombuffer(blob, dtype="<f4", count=a["count"] * cols, offset=bv["byteOffset"] + a.get("byteOffset", 0))
        return arr.reshape(a["count"], cols) if cols > 1 else arr
    BUILD_PATCHED_SURF = {
        "EX_anim_elev_anim_L",
        "EX_anim_elev_anim_R",
        "EX_anim_rudder_anim",
        "EX_XP_flightmodel_controls_wing3l_ail1def",
        "EX_XP_flightmodel_controls_wing3r_ail1def",
    }
    pkg_gl = None
    pkg_blob = None
    pkg_anims = {}
    pkg_gby_name = {}
    pkg_gltf_path = os.path.join(ROOT, "port", "msfs", "package", "SimObjects", "Airplanes", "Tu154M", "common", "model", "TU154_LOD0.gltf")
    pkg_bin_path = os.path.join(ROOT, "port", "msfs", "package", "SimObjects", "Airplanes", "Tu154M", "common", "model", "TU154_LOD0.bin")
    if os.path.exists(pkg_gltf_path) and os.path.exists(pkg_bin_path):
        pkg_gl = json.load(open(pkg_gltf_path, encoding="utf-8"))
        pkg_blob = open(pkg_bin_path, "rb").read()
        pkg_anims = {a["name"]: a for a in pkg_gl.get("animations", [])}
        pkg_gby_name = {nd["name"]: (i, nd) for i, nd in enumerate(pkg_gl["nodes"]) if "name" in nd}
    def read_pkg_acc(ai):
        a = pkg_gl["accessors"][ai]
        bv = pkg_gl["bufferViews"][a["bufferView"]]
        cols = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        arr = np.frombuffer(pkg_blob, dtype="<f4", count=a["count"] * cols, offset=bv["byteOffset"] + a.get("byteOffset", 0))
        return arr.reshape(a["count"], cols) if cols > 1 else arr
    max_time_err = 0.0
    max_q_err = 0.0
    max_d_err = 0.0
    for nd in tab["nodes"]:
        po = np.array(enodes[nd["parent"]]["origin"], np.float64) if nd["parent"] else None
        org = np.array(nd["origin"], np.float64)
        for st in nd.get("stages", []):
            use_pkg = st["track"] in BUILD_PATCHED_SURF and pkg_gl is not None
            an = (pkg_anims if use_pkg else got_anims).get(st["track"])
            if not an:
                continue
            ni = (pkg_gby_name if use_pkg else gby_name)[nd["node"]][0]
            ch_by_path = {ch["target"]["path"]: ch for ch in an["channels"] if ch["target"]["node"] == ni}
            if "rotation" not in ch_by_path or "translation" not in ch_by_path:
                errs.append(f"ext track {st['track']} missing channel on {nd['node']}")
                continue
            rs = an["samplers"][ch_by_path["rotation"]["sampler"]]
            ts = an["samplers"][ch_by_path["translation"]["sampler"]]
            reader = read_pkg_acc if use_pkg else read_acc
            times = reader(rs["input"])
            rots = reader(rs["output"])
            trans = reader(ts["output"])
            ks = st["keys"]
            if len(times) != len(ks):
                errs.append(f"ext key count mismatch on {st['track']}/{nd['node']}: {len(times)} vs {len(ks)}")
                continue
            for ki, k in enumerate(ks):
                max_time_err = max(max_time_err, abs(float(times[ki]) - float(k["frame"]) / FPS))
                eq = q_g(k["quat_wxyz"])
                rq = rots[ki].astype(np.float64)
                max_q_err = max(max_q_err, min(float(np.linalg.norm(rq - eq)), float(np.linalg.norm(rq + eq))))
                et = to_g(org + np.array(k["disp"], np.float64)) - (to_g(po) if po is not None else np.zeros(3))
                max_d_err = max(max_d_err, float(np.linalg.norm(trans[ki].astype(np.float64) - et)))
    if max_time_err > 1e-4 or max_q_err > 1e-4 or max_d_err > 1e-4:
        errs.append(f"ext anim key err: time={max_time_err:.6f} q={max_q_err:.6f} d={max_d_err:.6f}")
    xml_nodes = set(re.findall(r'Node="([^"]+)"', xml))
    missing_xml_nodes = xml_nodes - set(gby_name)
    if missing_xml_nodes:
        errs.append(f"ext {len(missing_xml_nodes)} XML nodes missing from glTF: {sorted(missing_xml_nodes)[:5]}")
    return {
        "contract_nodes": len(enodes),
        "tracks": len(got_anims),
        "xml_nodes": len(xml_nodes),
        "max_rest_err_m": round(max_t_err, 6),
        "max_time_err_s": round(max_time_err, 6),
        "max_q_err": round(max_q_err, 6),
        "max_disp_err_m": round(max_d_err, 6),
        "errors": errs,
    }
def main():
    tj = json.load(open(os.path.join(STAGE, "textures.json"), encoding="utf-8"))
    ext = check_packed_gltf("TU154_LOD0", tj)
    ck = check_packed_gltf("TU154_INTERIOR", tj)
    ext_contract = check_exterior_contract(ext["gl"], ext["blob"])
    contract = check_cockpit_contract(ck["gl"], ck["blob"])
    raw = check_raw_textures(tj)
    for r in (ext, ck):
        r.pop("gl", None)
        r.pop("blob", None)
    all_errs = ext["errors"] + ck["errors"] + ext_contract["errors"] + contract["errors"] + raw["errors"]
    print(json.dumps({"exterior": ext, "ext_contract": ext_contract, "cockpit": ck, "contract": contract, "raw_textures": raw}, indent=2))
    if all_errs:
        print(f"FAIL GLTF-CHECK: {len(all_errs)} error(s)", file=sys.stderr)
        sys.exit(1)
    print(f"PASS GLTF-CHECK: EXT {ext['triangles']} tris / {ext_contract['contract_nodes']} nodes / {ext_contract['tracks']} tracks, CK {ck['triangles']} tris / {contract['contract_nodes']} nodes / {contract['tracks']} tracks, {raw['count']} raw textures")
if __name__ == "__main__":
    main()
