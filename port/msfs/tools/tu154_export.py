# Tu-154M MSFS 2024 glTF exporter (runs inside Blender via MCP socket 127.0.0.1:9876).
import bpy, bmesh, csv, json, os, re, time
import numpy as np
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SRC_OBJ = os.path.join(ROOT, "felis_ce", "objects")
EXT_OUT = os.path.join(ROOT, "port", "model", "out")
CK_OUT = os.path.join(ROOT, "port", "cockpit", "out")
STAGE = os.path.join(ROOT, "port", "msfs", "stage")
CHUNK_TRIS = 20000
ANIM_FPS = 24.0
CAMERA_WALL_NODES = {"CKD_PN_14361", "CKD_PN_14368"}
PANEL_SCREEN_NODE = "CKD_PN_14363"
VERT = np.dtype([
    ("p", "<f4", 3),
    ("t", "i1", 4),
    ("n", "i1", 4),
    ("uv0", "<u2", 2),
    ("uv1", "<u2", 2),
    ("c", "<u2", 4),
])
def to_g(P):
    P = np.asarray(P, np.float32)
    if P.ndim == 1:
        return np.array([P[0], P[2], -P[1]], dtype=np.float32)
    return np.c_[P[:, 0], P[:, 2], -P[:, 1]]
def dir_g(D):
    D = np.asarray(D, np.float32)
    return np.c_[D[:, 0], D[:, 2], -D[:, 1]]
def q_g(qb):
    w, x, y, z = qb
    return [float(x), float(z), float(-y), float(w)]
def half(a):
    return np.asarray(a, np.float32).astype(np.float16).view(np.uint16)
def tri_copy(me):
    if not any(len(p.vertices) > 4 for p in me.polygons):
        return me, False
    tmp = me.copy()
    bm = bmesh.new()
    bm.from_mesh(tmp)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(tmp)
    bm.free()
    return tmp, True
def mesh_arrays(obj, uvname="UV0", use_world=True):
    # Extract per-corner arrays (position, normal, tangent, bitangent_sign, uv) and loop triangles.
    me, temp = tri_copy(obj.data)
    try:
        me.calc_loop_triangles()
        nl = len(me.loops)
        co = np.zeros(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        vi = np.zeros(nl, np.int32)
        me.loops.foreach_get("vertex_index", vi)
        cn = np.zeros(nl * 3, np.float32)
        me.corner_normals.foreach_get("vector", cn)
        N = cn.reshape(-1, 3)
        if use_world:
            M = np.array(obj.matrix_world, dtype=np.float64)
            R = M[:3, :3]
            P = ((np.c_[co, np.ones(len(co))] @ M.T)[:, :3])[vi].astype(np.float32)
            N = (N @ np.linalg.inv(R).T).astype(np.float32)
        else:
            P = co[vi].astype(np.float32)
            R = None
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        if uvname and uvname in me.uv_layers:
            uv = np.zeros(nl * 2, np.float32)
            me.uv_layers[uvname].data.foreach_get("uv", uv)
            UV = uv.reshape(-1, 2)
            me.calc_tangents(uvmap=uvname)
            t = np.zeros(nl * 3, np.float32)
            me.loops.foreach_get("tangent", t)
            T = t.reshape(-1, 3)
            if use_world:
                T = (T @ R.T).astype(np.float32)
            s = np.zeros(nl, np.float32)
            me.loops.foreach_get("bitangent_sign", s)
            me.free_tangents()
        else:
            UV = np.zeros((nl, 2), np.float32)
            T = np.tile([1.0, 0.0, 0.0], (nl, 1)).astype(np.float32)
            s = np.ones(nl, np.float32)
        T = T - N * (T * N).sum(1, keepdims=True)
        T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-9)
        tri_loops = np.zeros(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get("loops", tri_loops)
        tri_mat = np.zeros(len(me.loop_triangles), np.int32)
        me.loop_triangles.foreach_get("material_index", tri_mat)
        return P, N, T, s, UV, tri_loops.reshape(-1, 3), tri_mat
    finally:
        if temp:
            bpy.data.meshes.remove(me)
def pack(P, N, T, s, UV):
    v = np.zeros(len(P), VERT)
    v["p"] = to_g(P)
    # Bitangent = cross(N, T) * w must run down the image (glTF +v), matching DirectX normal maps (green flipped).
    v["t"][:, :3] = np.clip(np.round(dir_g(T) * 127.0), -127, 127).astype(np.int8)
    v["t"][:, 3] = np.where(s < 0, 127, -127).astype(np.int8)
    v["n"][:, :3] = np.clip(np.round(dir_g(N) * 127.0), -127, 127).astype(np.int8)
    v["n"][:, 3] = 127
    g_uv = np.c_[UV[:, 0], 1.0 - UV[:, 1]]
    v["uv0"] = half(g_uv)
    v["uv1"] = half(g_uv)
    v["c"] = 0x3C00
    return v
def resolve_tex_path(p):
    return p if os.path.isabs(p) else os.path.join(SRC_OBJ, p)
def tex_name_for(stem_file, role):
    stem = os.path.splitext(os.path.basename(stem_file))[0]
    up = re.sub(r"[^A-Za-z0-9_]", "_", stem).upper()
    if role == "albedo":
        return f"TU154_{up}_ALBD"
    if role == "albedo_alpha":
        return f"TU154_{up}_ALBA"
    if role == "normal":
        return f"TU154_{up}_NORM"
    if role == "comp":
        return f"TU154_{up}_COMP"
    if role == "emissive":
        return f"TU154_{up}_EMIS"
    return f"TU154_{up}_{role.upper()}"
def parse_tu_spec(mat):
    raw = mat.get("tu_spec")
    if not raw:
        raise ValueError(f"Material {mat.name} missing tu_spec custom property")
    sp = json.loads(raw)
    alpha = sp.get("alpha", "OPAQUE")
    need_alpha = alpha in ("MASK", "BLEND")
    tex_out = {}
    for role, pair in sp.get("tex", {}).items():
        kind, fname = pair[0], pair[1]
        full = resolve_tex_path(fname)
        if role in ("albedo", "albedo_alpha"):
            if need_alpha or kind == "file_rgba":
                r_key, k_use = "albedo_alpha", "file_rgba"
            else:
                r_key, k_use = "albedo", "file"
            tex_out[r_key] = (tex_name_for(fname, r_key), (k_use, full))
        elif role == "normal":
            tex_out["normal"] = (tex_name_for(fname, "normal"), ("nml_normal", full))
        elif role == "comp":
            tex_out["comp"] = (tex_name_for(fname, "comp"), ("nml_gloss", full))
        elif role == "emissive":
            tex_out["emissive"] = (tex_name_for(fname, "emissive"), ("file", full))
    out = {
        "name": sp["name"],
        "tex": tex_out,
        "metal": float(sp.get("metal", 0.0)),
        "rough": float(sp.get("rough", 0.5)),
        "alpha": alpha,
        "cutoff": float(sp.get("cutoff", 0.5)),
    }
    if sp.get("glass"):
        out["glass"] = sp["glass"]
    if sp.get("emissive_driver"):
        out["emissive_driver"] = sp["emissive_driver"]
    if sp.get("emissive_per_node"):
        out["emissive_per_node"] = True
    return out
def build_gltf_materials(materials, tindex):
    def tref(t):
        return {"index": tindex[t]}
    gmats = []
    exts_used = set()
    for sp in materials:
        g = {
            "name": sp["name"],
            "pbrMetallicRoughness": {
                "baseColorFactor": sp.get("color", [1.0, 1.0, 1.0, 1.0]),
                "metallicFactor": sp.get("metal", 0.0),
                "roughnessFactor": sp.get("rough", 0.5),
            },
        }
        for role, (tn, _src) in sp.get("tex", {}).items():
            if role in ("albedo", "albedo_alpha"):
                g["pbrMetallicRoughness"]["baseColorTexture"] = tref(tn)
            elif role == "normal":
                g["normalTexture"] = tref(tn)
            elif role == "comp":
                g["pbrMetallicRoughness"]["metallicRoughnessTexture"] = tref(tn)
                g["occlusionTexture"] = tref(tn)
            elif role == "emissive":
                g["emissiveTexture"] = tref(tn)
                g["emissiveFactor"] = [0.0, 0.0, 0.0]
        alpha = sp.get("alpha", "OPAQUE")
        if alpha == "MASK":
            g["alphaMode"] = "MASK"
            g["alphaCutoff"] = sp.get("cutoff", 0.5)
        elif alpha == "BLEND":
            g["alphaMode"] = "BLEND"
        if sp.get("glass"):
            g.setdefault("extensions", {})["ASOBO_material_glass_v2"] = dict(sp["glass"])
            exts_used.add("ASOBO_material_glass_v2")
        if sp.get("invisible"):
            g.setdefault("extensions", {})["ASOBO_material_invisible"] = {"enabled": True}
            exts_used.add("ASOBO_material_invisible")
        if sp.get("collision"):
            # MSFS 2024 picks an invisible mesh for a MouseRect only with the Collision tag
            g.setdefault("extensions", {})["ASOBO_tags"] = {"tags": ["Collision"]}
            exts_used.add("ASOBO_tags")
        gmats.append(g)
    return gmats, exts_used
def add_primitive(vu, ix, mat_idx, accessors, voff, ioff):
    pos = vu["p"]
    uvf = vu["uv0"].view(np.float16).astype(np.float32)
    uvl = float(np.hypot(*(uvf.max(0) - uvf.min(0))) / 2.0)
    a0 = len(accessors)
    for (off_, ct, typ) in (
        (0, 5126, "VEC3"),
        (12, 5120, "VEC4"),
        (16, 5120, "VEC4"),
        (20, 5122, "VEC2"),
        (24, 5122, "VEC2"),
        (28, 5123, "VEC4"),
    ):
        acc = {"bufferView": 0, "byteOffset": voff + off_, "componentType": ct, "count": len(vu), "type": typ}
        if off_ == 0:
            acc["min"] = [float(x) for x in pos.min(0)]
            acc["max"] = [float(x) for x in pos.max(0)]
        accessors.append(acc)
    accessors.append({"bufferView": 1, "byteOffset": ioff, "componentType": 5123, "count": int(ix.size), "type": "SCALAR"})
    prim = {
        "attributes": {
            "POSITION": a0,
            "TANGENT": a0 + 1,
            "NORMAL": a0 + 2,
            "TEXCOORD_0": a0 + 3,
            "TEXCOORD_1": a0 + 4,
            "COLOR_0": a0 + 5,
        },
        "indices": a0 + 6,
        "material": mat_idx,
        "mode": 4,
        "extras": {
            "ASOBO_primitive": {
                "PrimitiveCount": int(len(ix)),
                "UV2Length": uvl,
                "UVLength": uvl,
                "VertexCount": int(len(vu)),
                "VertexType": "VTX",
                "VertexVersion": 2,
            }
        },
    }
    return prim
def export_exterior(textures_accum):
    t0 = time.time()
    tab = json.load(open(os.path.join(EXT_OUT, "ext_anim_table.json"), encoding="utf-8"))
    enodes = {n["node"]: n for n in tab["nodes"]}
    names = list(enodes)
    idx = {n: i for i, n in enumerate(names)}
    nodes = []
    rest_g = {}
    for n in names:
        nd = enodes[n]
        o_g = to_g(nd["origin"])
        po_g = to_g(enodes[nd["parent"]]["origin"]) if nd["parent"] else np.zeros(3, np.float32)
        t_loc = (o_g - po_g).tolist()
        rest_g[n] = o_g
        nodes.append({
            "name": n,
            "translation": [round(float(x), 6) for x in t_loc],
            "extensions": {"ASOBO_unique_id": {"id": n}},
        })
    for n in names:
        p = enodes[n]["parent"]
        if p:
            nodes[idx[p]].setdefault("children", []).append(idx[n])
    roots = [idx[n] for n in names if not enodes[n]["parent"]]
    # Collect animation keyframes per track
    anims = {}
    for n in names:
        nd = enodes[n]
        po = np.array(enodes[nd["parent"]]["origin"], np.float64) if nd["parent"] else None
        org = np.array(nd["origin"], np.float64)
        for st in nd.get("stages", []):
            ks = []
            for k in st["keys"]:
                p_tu = org + np.array(k["disp"], np.float64)
                t_loc = to_g(p_tu) - (to_g(po) if po is not None else np.zeros(3, np.float32))
                ks.append((float(k["frame"]) / ANIM_FPS, q_g(k["quat_wxyz"]), [float(x) for x in t_loc]))
            anims.setdefault(st["track"], {})[n] = ks
    coll = bpy.data.collections["TU_EXT"]
    objs = {o["ext_node"]: o for o in coll.all_objects if o.type == "MESH" and "ext_node" in o}
    materials, mat_index = [], {}
    meshes, accessors = [], []
    vbytes, ibytes = [], []
    voff = ioff = 0
    lo = np.full(3, 1e9, dtype=np.float64)
    hi = np.full(3, -1e9, dtype=np.float64)
    n_tris = 0
    extra = []
    emissive_nodes = {}
    def get_mat(sp):
        nm = sp["name"]
        if nm not in mat_index:
            mat_index[nm] = len(materials)
            materials.append(sp)
            for role, (tn, src) in sp.get("tex", {}).items():
                textures_accum[tn] = (role, src)
        return mat_index[nm]
    for n in names:
        o = objs.get(n)
        if o is None or not o.data.polygons:
            continue
        # Local coordinates in TU_EXT are already rest-pose Tu coordinates relative to node origin
        P, N, T, s, UV, TL, TM = mesh_arrays(o, "UV0", use_world=False)
        og = rest_g[n].astype(np.float64)
        first = True
        child_names = []
        mat_pairs = [(k, parse_tu_spec(m)) for k, m in enumerate(o.data.materials) if m is not None]
        for k, sp in mat_pairs:
            tris = TL[TM == k]
            if not len(tris):
                continue
            midx = get_mat(sp)
            corners_all = tris.ravel()
            cv = pack(P[corners_all], N[corners_all], T[corners_all], s[corners_all], UV[corners_all])
            whole = len(np.unique(cv.view(np.dtype((np.void, VERT.itemsize))))) <= 65535
            step = len(tris) if whole else CHUNK_TRIS
            for c0 in range(0, len(tris), max(step, 1)):
                chunk = cv[c0 * 3 : (c0 + step) * 3]
                uniq, inv = np.unique(chunk.view(np.dtype((np.void, VERT.itemsize))), return_inverse=True)
                vu = uniq.view(VERT)
                ix = inv.reshape(-1, 3)[:, [0, 2, 1]].astype(np.uint16)
                if len(vu) > 65535:
                    raise ValueError(f"TU_EXT {n}: {len(vu)} vertices in one primitive")
                pos = vu["p"]
                lo = np.minimum(lo, (pos + og).min(0))
                hi = np.maximum(hi, (pos + og).max(0))
                prim = add_primitive(vu, ix, midx, accessors, voff, ioff)
                if first:
                    meshes.append({"name": n, "primitives": [prim]})
                    nodes[idx[n]]["mesh"] = len(meshes) - 1
                    first = False
                else:
                    cn = f"{n}_M{len(extra)}"
                    extra.append((n, cn))
                    child_names.append(cn)
                    meshes.append({"name": cn, "primitives": [prim]})
                    nodes.append({
                        "name": cn,
                        "mesh": len(meshes) - 1,
                        "extensions": {"ASOBO_unique_id": {"id": cn}},
                    })
                    nodes[idx[n]].setdefault("children", []).append(len(nodes) - 1)
                vb = vu.tobytes()
                ib = ix.tobytes()
                ib += b"\0" * ((4 - len(ib) % 4) % 4)
                vbytes.append(vb)
                ibytes.append(ib)
                voff += len(vb)
                ioff += len(ib)
                n_tris += len(ix)
        if enodes[n].get("emissive"):
            emissive_nodes[n] = {"driver": enodes[n]["emissive"]["dataref"], "children": child_names}
    # Animations
    aviews, abytes = [], []
    aoff = 0
    def add_acc(arr, typ, minmax=False):
        nonlocal aoff
        b = np.ascontiguousarray(arr, np.float32).tobytes()
        aviews.append({"buffer": 0, "byteLength": len(b), "byteOffset": aoff})
        acc = {"bufferView": 1 + len(aviews), "componentType": 5126, "count": len(arr), "type": typ}
        if minmax:
            acc["min"] = [float(np.min(arr))]
            acc["max"] = [float(np.max(arr))]
        accessors.append(acc)
        abytes.append(b)
        aoff += len(b)
        return len(accessors) - 1
    animations = []
    for tr, per in anims.items():
        an = {"name": tr, "channels": [], "samplers": []}
        for node_name, ks in per.items():
            ti = add_acc([k[0] for k in ks], "SCALAR", True)
            for path_name, col, typ in (("rotation", 1, "VEC4"), ("translation", 2, "VEC3")):
                an["samplers"].append({"input": ti, "interpolation": "LINEAR", "output": add_acc([k[col] for k in ks], typ)})
                an["channels"].append({"sampler": len(an["samplers"]) - 1, "target": {"node": idx[node_name], "path": path_name}})
        animations.append(an)
    ext_tnames = sorted({tn for sp in materials for _r, (tn, _s) in sp.get("tex", {}).items()})
    tindex = {t: i for i, t in enumerate(ext_tnames)}
    gmats, mat_exts = build_gltf_materials(materials, tindex)
    vb = b"".join(vbytes)
    ib = b"".join(ibytes)
    ab = b"".join(abytes)
    for v in aviews:
        v["byteOffset"] += len(vb) + len(ib)
    exts_used = sorted({"ASOBO_normal_map_convention", "ASOBO_unique_id", "ASOBO_asset_optimized", "MSFT_texture_dds"} | mat_exts)
    gl = {
        "asset": {
            "generator": "tu154 port/msfs/tools/tu154_export.py",
            "version": "2.0",
            "extensions": {
                "ASOBO_asset_optimized": {
                    "BoundingBoxMax": [float(x) for x in hi],
                    "BoundingBoxMin": [float(x) for x in lo],
                    "MajorVersion": 4,
                    "MinorVersion": 7,
                    "UseCheckerboardMaterialForMissingTextures": True,
                    "UseOnlyFilenameForImageURI": True,
                },
                "ASOBO_normal_map_convention": {"tangent_space_convention": "DirectX"},
            },
        },
        "extensionsUsed": exts_used,
        "extensionsRequired": ["MSFT_texture_dds"],
        "scene": 0,
        "scenes": [{"nodes": roots}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": gmats,
        "images": [{"uri": f"{t}.PNG.KTX2", "name": f"{t}.png", "extras": "ASOBO_image_converted_meta"} for t in ext_tnames],
        "textures": [{"extensions": {"MSFT_texture_dds": {"source": i}}, "sampler": 0} for i in range(len(ext_tnames))],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "animations": animations,
        "accessors": accessors,
        "bufferViews": [
            {"buffer": 0, "byteLength": len(vb), "byteOffset": 0, "byteStride": 36, "target": 34962, "name": "BufferViewVertexND"},
            {"buffer": 0, "byteLength": len(ib), "byteOffset": len(vb), "target": 34963, "name": "BufferViewIndexU16"},
        ] + aviews,
        "buffers": [{"byteLength": len(vb) + len(ib) + len(ab), "uri": "TU154_LOD0.bin"}],
    }
    os.makedirs(STAGE, exist_ok=True)
    open(os.path.join(STAGE, "TU154_LOD0.gltf"), "w", encoding="utf-8").write(json.dumps(gl))
    open(os.path.join(STAGE, "TU154_LOD0.bin"), "wb").write(vb + ib + ab)
    meta = {
        "contract_nodes": len(names),
        "nodes": len(nodes),
        "meshes": len(meshes),
        "materials": len(gmats),
        "textures": len(ext_tnames),
        "animations": len(animations),
        "triangles": n_tris,
        "bin_bytes": len(vb) + len(ib) + len(ab),
        "bbox_min": [round(float(x), 3) for x in lo],
        "bbox_max": [round(float(x), 3) for x in hi],
        "split_chunks": extra,
        "emissive_nodes": emissive_nodes,
        "elapsed_s": round(time.time() - t0, 2),
    }
    open(os.path.join(STAGE, "TU154_ext_meta.json"), "w", encoding="utf-8").write(json.dumps(meta, indent=2))
    return meta
def export_cockpit(textures_accum):
    t0 = time.time()
    tab = json.load(open(os.path.join(CK_OUT, "cockpit_anim_table.json"), encoding="utf-8"))
    rect_rows = list(csv.DictReader(open(os.path.join(CK_OUT, "cockpit_rect_nodes.csv"), encoding="utf-8")))
    hit_all = set()
    hit_kept = set()
    for r in rect_rows:
        for nm in re.findall(r"CKD_PN_\d+", r.get("felis_hit_meshes", "")):
            hit_all.add(nm)
        if r.get("on") == "hit mesh":
            hit_kept.add(r["rect_node"])
    hit_unused = hit_all - hit_kept
    cnodes = {n["node"]: n for n in tab["nodes"]}
    names = list(cnodes)
    idx = {n: i for i, n in enumerate(names)}
    nodes = []
    rest_g = {}
    for n in names:
        nd = cnodes[n]
        o_g = to_g(nd["origin"])
        po_g = to_g(cnodes[nd["parent"]]["origin"]) if nd["parent"] else np.zeros(3, np.float32)
        t_loc = (o_g - po_g).tolist()
        rest_g[n] = o_g
        nodes.append({
            "name": n,
            "translation": [round(float(x), 6) for x in t_loc],
            "extensions": {"ASOBO_unique_id": {"id": n}},
        })
    for n in names:
        p = cnodes[n]["parent"]
        if p:
            nodes[idx[p]].setdefault("children", []).append(idx[n])
    roots = [idx[n] for n in names if not cnodes[n]["parent"]]
    # Collect animation keyframes per track
    anims = {}
    for n in names:
        nd = cnodes[n]
        po = np.array(cnodes[nd["parent"]]["origin"], np.float64) if nd["parent"] else None
        org = np.array(nd["origin"], np.float64)
        for st in nd.get("stages", []):
            ks = []
            for k in st["keys"]:
                p_tu = org + np.array(k["disp"], np.float64)
                t_loc = to_g(p_tu) - (to_g(po) if po is not None else np.zeros(3, np.float32))
                ks.append((float(k["frame"]) / ANIM_FPS, q_g(k["quat_wxyz"]), [float(x) for x in t_loc]))
            anims.setdefault(st["track"], {})[n] = ks
    coll = bpy.data.collections["TU_CK"]
    objs = {o["ck_node"]: o for o in coll.all_objects if o.type == "MESH" and "ck_node" in o}
    materials, mat_index = [], {}
    meshes, accessors = [], []
    vbytes, ibytes = [], []
    voff = ioff = 0
    lo = np.full(3, 1e9, dtype=np.float64)
    hi = np.full(3, -1e9, dtype=np.float64)
    n_tris = 0
    extra = []
    dropped_hits = 0
    dropped_walls = 0
    kept_hits = 0
    def get_mat(sp):
        nm = sp["name"]
        if nm not in mat_index:
            mat_index[nm] = len(materials)
            materials.append(sp)
            for role, (tn, src) in sp.get("tex", {}).items():
                textures_accum[tn] = (role, src)
        return mat_index[nm]
    PANEL_SPEC = {"name": "TU154_PANEL", "tex": {}, "color": [0.0, 0.0, 0.0, 1.0], "metal": 0.0, "rough": 0.08, "alpha": "OPAQUE"}
    HIT_SPEC = {"name": "TU154_CK_HIT", "tex": {}, "color": [1.0, 1.0, 1.0, 1.0], "metal": 0.0, "rough": 0.5, "alpha": "OPAQUE", "invisible": True,
                "collision": True}
    HIT_FWD_M = 0.0015
    HIT_EYE_TU = np.array([0.0, -20.6, -1.2])  # mid-cockpit at pilot head height (Tu coords; yoke tops at y -21.31, z -1.66)
    hit_moved = 0
    for n in names:
        o = objs.get(n)
        if o is None or not o.data.polygons:
            continue
        if n in CAMERA_WALL_NODES:
            dropped_walls += 1
            continue
        if n in hit_unused:
            dropped_hits += 1
            continue
        # Local coordinates in TU_CK are already rest-pose Tu coordinates relative to node origin!
        P, N, T, s, UV, TL, TM = mesh_arrays(o, "UV0", use_world=False)
        og = rest_g[n].astype(np.float64)
        first = True
        if n == PANEL_SCREEN_NODE:
            mat_pairs = [(0, PANEL_SPEC)]
            use_all_tris = True
        elif n in hit_kept:
            mat_pairs = [(0, HIT_SPEC)]
            use_all_tris = True
            kept_hits += 1
            # face normal of the quad, turned toward the cockpit; every corner moves HIT_FWD_M along it
            t0_ = TL[0]
            fn = np.cross(P[t0_[1]] - P[t0_[0]], P[t0_[2]] - P[t0_[0]]).astype(np.float64)
            if np.linalg.norm(fn) > 1e-12:
                fn /= np.linalg.norm(fn)
                cen = P[TL.ravel()].mean(0) + np.asarray(cnodes[n]["origin"], np.float64)
                if np.dot(fn, HIT_EYE_TU - cen) < 0:
                    fn = -fn
                P = (P + fn * HIT_FWD_M).astype(P.dtype)
                hit_moved += 1
            TL = np.vstack([TL, TL[:, ::-1]])  # both faces
        else:
            mat_pairs = [(k, parse_tu_spec(m)) for k, m in enumerate(o.data.materials) if m is not None]
            use_all_tris = False
        for k, sp in mat_pairs:
            tris = TL if use_all_tris else TL[TM == k]
            if not len(tris):
                continue
            midx = get_mat(sp)
            corners_all = tris.ravel()
            cv = pack(P[corners_all], N[corners_all], T[corners_all], s[corners_all], UV[corners_all])
            whole = len(np.unique(cv.view(np.dtype((np.void, VERT.itemsize))))) <= 65535
            step = len(tris) if whole else CHUNK_TRIS
            for c0 in range(0, len(tris), max(step, 1)):
                chunk = cv[c0 * 3 : (c0 + step) * 3]
                uniq, inv = np.unique(chunk.view(np.dtype((np.void, VERT.itemsize))), return_inverse=True)
                vu = uniq.view(VERT)
                ix = inv.reshape(-1, 3)[:, [0, 2, 1]].astype(np.uint16)
                if len(vu) > 65535:
                    raise ValueError(f"TU_CK {n}: {len(vu)} vertices in one primitive")
                pos = vu["p"]
                lo = np.minimum(lo, (pos + og).min(0))
                hi = np.maximum(hi, (pos + og).max(0))
                prim = add_primitive(vu, ix, midx, accessors, voff, ioff)
                if first:
                    meshes.append({"name": n, "primitives": [prim]})
                    nodes[idx[n]]["mesh"] = len(meshes) - 1
                    first = False
                else:
                    cn = f"{n}_M{len(extra)}"
                    extra.append((n, cn))
                    meshes.append({"name": cn, "primitives": [prim]})
                    nodes.append({
                        "name": cn,
                        "mesh": len(meshes) - 1,
                        "extensions": {"ASOBO_unique_id": {"id": cn}},
                    })
                    nodes[idx[n]].setdefault("children", []).append(len(nodes) - 1)
                vb = vu.tobytes()
                ib = ix.tobytes()
                ib += b"\0" * ((4 - len(ib) % 4) % 4)
                vbytes.append(vb)
                ibytes.append(ib)
                voff += len(vb)
                ioff += len(ib)
                n_tris += len(ix)
    # Animations
    aviews, abytes = [], []
    aoff = 0
    def add_acc(arr, typ, minmax=False):
        nonlocal aoff
        b = np.ascontiguousarray(arr, np.float32).tobytes()
        aviews.append({"buffer": 0, "byteLength": len(b), "byteOffset": aoff})
        acc = {"bufferView": 1 + len(aviews), "componentType": 5126, "count": len(arr), "type": typ}
        if minmax:
            acc["min"] = [float(np.min(arr))]
            acc["max"] = [float(np.max(arr))]
        accessors.append(acc)
        abytes.append(b)
        aoff += len(b)
        return len(accessors) - 1
    animations = []
    for tr, per in anims.items():
        an = {"name": tr, "channels": [], "samplers": []}
        for node_name, ks in per.items():
            ti = add_acc([k[0] for k in ks], "SCALAR", True)
            for path_name, col, typ in (("rotation", 1, "VEC4"), ("translation", 2, "VEC3")):
                an["samplers"].append({"input": ti, "interpolation": "LINEAR", "output": add_acc([k[col] for k in ks], typ)})
                an["channels"].append({"sampler": len(an["samplers"]) - 1, "target": {"node": idx[node_name], "path": path_name}})
        animations.append(an)
    ck_tnames = sorted({tn for sp in materials for _r, (tn, _s) in sp.get("tex", {}).items()})
    tindex = {t: i for i, t in enumerate(ck_tnames)}
    gmats, mat_exts = build_gltf_materials(materials, tindex)
    vb = b"".join(vbytes)
    ib = b"".join(ibytes)
    ab = b"".join(abytes)
    for v in aviews:
        v["byteOffset"] += len(vb) + len(ib)
    exts_used = sorted({"ASOBO_normal_map_convention", "ASOBO_unique_id", "ASOBO_asset_optimized", "MSFT_texture_dds"} | mat_exts)
    gl = {
        "asset": {
            "generator": "tu154 port/msfs/tools/tu154_export.py",
            "version": "2.0",
            "extensions": {
                "ASOBO_asset_optimized": {
                    "BoundingBoxMax": [float(x) for x in hi],
                    "BoundingBoxMin": [float(x) for x in lo],
                    "MajorVersion": 4,
                    "MinorVersion": 7,
                    "UseCheckerboardMaterialForMissingTextures": True,
                    "UseOnlyFilenameForImageURI": True,
                },
                "ASOBO_normal_map_convention": {"tangent_space_convention": "DirectX"},
            },
        },
        "extensionsUsed": exts_used,
        "extensionsRequired": ["MSFT_texture_dds"],
        "scene": 0,
        "scenes": [{"nodes": roots}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": gmats,
        "images": [{"uri": f"{t}.PNG.KTX2", "name": f"{t}.png", "extras": "ASOBO_image_converted_meta"} for t in ck_tnames],
        "textures": [{"extensions": {"MSFT_texture_dds": {"source": i}}, "sampler": 0} for i in range(len(ck_tnames))],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "accessors": accessors,
        "animations": animations,
        "bufferViews": [
            {"buffer": 0, "byteLength": len(vb), "byteOffset": 0, "byteStride": 36, "target": 34962, "name": "BufferViewVertexND"},
            {"buffer": 0, "byteLength": len(ib), "byteOffset": len(vb), "target": 34963, "name": "BufferViewIndexU16"},
        ] + aviews,
        "buffers": [{"byteLength": len(vb) + len(ib) + len(ab), "uri": "TU154_INTERIOR.bin"}],
    }
    os.makedirs(STAGE, exist_ok=True)
    open(os.path.join(STAGE, "TU154_INTERIOR.gltf"), "w", encoding="utf-8").write(json.dumps(gl))
    open(os.path.join(STAGE, "TU154_INTERIOR.bin"), "wb").write(vb + ib + ab)
    meta = {
        "contract_nodes": len(names),
        "total_nodes": len(nodes),
        "meshes": len(meshes),
        "materials": len(gmats),
        "textures": len(ck_tnames),
        "triangles": n_tris,
        "animations": len(animations),
        "bin_bytes": len(vb) + len(ib) + len(ab),
        "bbox_min": [round(float(x), 3) for x in lo],
        "bbox_max": [round(float(x), 3) for x in hi],
        "kept_hit_meshes": kept_hits,
        "hit_meshes_moved_fwd": hit_moved,
        "dropped_hit_meshes": dropped_hits,
        "dropped_camera_walls": dropped_walls,
        "split_chunks": extra,
        "elapsed_s": round(time.time() - t0, 2),
    }
    open(os.path.join(STAGE, "TU154_ck_meta.json"), "w", encoding="utf-8").write(json.dumps(meta, indent=2))
    return meta
def stage_textures(spec):
    # Write top-down raw pixel files for the offline KTX2 encoder: 'w h ch\n' + bytes.
    t0 = time.time()
    os.makedirs(STAGE, exist_ok=True)
    tj_path = os.path.join(STAGE, "textures.json")
    open(tj_path, "w", encoding="utf-8").write(json.dumps(spec, indent=1, sort_keys=True))
    written = 0
    kept = 0
    for name, (role, (kind, path)) in sorted(spec.items()):
        out = os.path.join(STAGE, name + ".raw")
        # Reuse only if the source is the same file as last time (path, size, mtime recorded next to the .raw): a source restored from a backup with an older timestamp is newer content but not a newer mtime.
        st = os.stat(path)
        src_id = json.dumps([os.path.abspath(path), st.st_size, st.st_mtime_ns, kind])
        side = out + ".src"
        if os.path.exists(out) and os.path.exists(side) and open(side, encoding="utf-8").read() == src_id:
            kept += 1
            continue
        write_raw(path, kind, out)
        open(side, "w", encoding="utf-8").write(src_id)
        written += 1
    return {"total": len(spec), "written": written, "kept": kept, "elapsed_s": round(time.time() - t0, 2)}
def write_raw(path, kind, out):
    # One source PNG -> top-down raw file ('w h ch\n' + bytes) for the KTX2 encoder.
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    px = px.reshape(h, w, 4)[::-1]  # Blender bottom-up -> top-down
    if kind == "file":
        data = np.clip(np.round(px[:, :, :3] * 255.0), 0, 255).astype(np.uint8)
        ch = 3
    elif kind == "file_rgba":
        data = np.clip(np.round(px * 255.0), 0, 255).astype(np.uint8)
        ch = 4
    elif kind == "nml_normal":
        x = px[:, :, 0] * 2.0 - 1.0
        y = -(px[:, :, 1] * 2.0 - 1.0)  # OpenGL -> DirectX: flip green
        data = np.clip(np.round(np.dstack([x, y]) * 127.0), -127, 127).astype(np.int8)
        ch = 2
    elif kind == "nml_gloss":
        # Tu-154M has no NORMAL_METALNESS: R=AO(1.0), G=roughness(1-A), B=metal(0.0)
        data = np.clip(
            np.round(np.dstack([np.ones((h, w), np.float32), 1.0 - px[:, :, 3], np.zeros((h, w), np.float32)]) * 255.0),
            0,
            255,
        ).astype(np.uint8)
        ch = 3
    else:
        raise ValueError(f"Unknown texture kind: {kind} for {path}")
    with open(out, "wb") as f:
        f.write(f"{w} {h} {ch}\n".encode("ascii"))
        f.write(data.tobytes())
def run_all():
    textures = {}
    ext = export_exterior(textures)
    ck = export_cockpit(textures)
    tex = stage_textures(textures)
    rep = {"exterior": ext, "cockpit": ck, "textures": tex}
    print(json.dumps(rep, indent=2))
    return rep
