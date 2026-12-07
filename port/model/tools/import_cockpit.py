import os
_REL_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
import bpy, csv, json, math, os, sys, time, importlib
import numpy as np
CKT = os.path.join(_REL_ROOT, "port", "cockpit", "tools")
CKO = os.path.join(_REL_ROOT, "port", "cockpit", "out") + os.sep
if CKT not in sys.path: sys.path.insert(0, CKT)
import ck_obj8 as P, gen_cockpit as G, check_vis as CV
for m_ in (P, G, CV): importlib.reload(m_)
MAT = {}; exec(open(os.path.join(_REL_ROOT, "port", "model", "tools", "materials_exterior.py")).read(), MAT)
H = bpy.app.driver_namespace
PARKED = json.load(open(os.path.join(_REL_ROOT, "port", "model", "state", "parked_state.json")))
def _header(path):
    out = {}
    for line in open(path, errors="ignore"):
        t = line.split()
        if not t: continue
        if t[0] in ("VT", "IDX10", "IDX", "TRIS"): break
        if t[0] in ("TEXTURE", "TEXTURE_LIT", "TEXTURE_NORMAL"): out[t[0]] = " ".join(t[1:])
    return out
def build():
    tab = json.load(open(CKO + "cockpit_anim_table.json", encoding="utf-8"))
    nodes = {n["node"]: n for n in tab["nodes"]}
    dmap = {}
    for r in csv.DictReader(open(CKO + "cockpit_draw_map.csv", encoding="utf-8")): dmap[(r["file"], int(r["tris_line"]))] = r["node"]
    old = bpy.data.collections.get("TU_CK")
    if old:
        for o in list(old.objects):
            me = o.data; bpy.data.objects.remove(o)
            if me is not None and me.users == 0: bpy.data.meshes.remove(me)
        bpy.data.collections.remove(old)
    coll = bpy.data.collections.new("TU_CK"); bpy.context.scene.collection.children.link(coll)
    obs = {}; ntri = 0; degen = 0
    for stem, path, ab in G.FILES:
        o = P.parse(path); info = P.walk(o["blocks"]); hdr = _header(path)
        lang = "RUS" if stem.endswith("_RUS") else ("ENG" if stem in [s for s, _ in G.PAIRED] else "")
        frame = {}
        for b in o["blocks"]:
            for idx, (kind, it) in enumerate(b.items):
                if kind == "draw": frame[it["id"]] = info[b.id]["pre"][idx][0]
        per = {}
        for d in o["draws"]: per.setdefault(dmap[(stem, d["line"])], []).append(d)
        for name, draws in per.items():
            nd = nodes[name]; org = np.array(nd["origin"], float)
            V, N_, UV, Fc = [], [], [], []; off = 0
            for d in draws:
                ids = o["IDX"][d["off"]:d["off"] + d["cnt"]].reshape(-1, 3)
                keep = (ids[:, 0] != ids[:, 1]) & (ids[:, 1] != ids[:, 2]) & (ids[:, 0] != ids[:, 2])  # degenerate: draw nothing
                degen += int((~keep).sum()); ids = ids[keep]
                if not len(ids): continue
                u = np.unique(ids); loc = np.searchsorted(u, ids)
                F = frame[d["id"]]; p = o["VT"][u, :3]; n = o["VT"][u, 3:6]
                V.append(P.to_tu((F @ np.c_[p, np.ones(len(p))].T).T[:, :3]))
                nn = (P.C @ F[:3, :3] @ n.T).T  # frame rotation, then Felis -> Tu axes
                N_.append(nn / np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-12)); UV.append(o["VT"][u, 6:8])
                Fc.append(loc[:, [0, 2, 1]] + off); off += len(u)
            if not Fc: continue
            V = np.vstack(V) - org; N_ = np.vstack(N_); UV = np.vstack(UV); Fc = np.vstack(Fc)
            me = bpy.data.meshes.new(name); me.vertices.add(len(V)); me.vertices.foreach_set("co", V.astype(np.float32).ravel())
            me.loops.add(Fc.size); me.loops.foreach_set("vertex_index", Fc.astype(np.int32).ravel())
            me.polygons.add(len(Fc)); me.polygons.foreach_set("loop_start", (np.arange(len(Fc)) * 3).astype(np.int32))
            me.uv_layers.new(name="UV0").data.foreach_set("uv", UV[Fc.ravel()].astype(np.float32).ravel())
            me.update(); me.validate(verbose=False)
            me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
            vn = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("normal", vn); vn = vn.reshape(-1, 3)
            Nv = N_[:len(me.vertices)].copy(); bad = np.linalg.norm(Nv, axis=1) < 0.5; Nv[bad] = vn[bad]
            me.normals_split_custom_set_from_vertices(Nv.tolist())
            ob = bpy.data.objects.new(name, me); coll.objects.link(ob)
            ob["fe_src"] = stem; ob["fe_tex"] = hdr.get("TEXTURE", ""); ob["fe_lit"] = hdr.get("TEXTURE_LIT", "")
            MAT["assign"](ob, cockpit=True)
            obs[name] = ob; ntri += len(Fc)
    for name, nd in nodes.items():  # nodes without geometry: empties
        if name in obs: continue
        ob = bpy.data.objects.new(name, None); ob.empty_display_size = 0.01; coll.objects.link(ob); obs[name] = ob
    for name, nd in nodes.items():
        ob = obs[name]; org = np.array(nd["origin"], float)
        ob["ck_node"] = name; ob["ck_role"] = nd["role"]; ob["ck_file"] = nd["file"]
        ob["tu_lang"] = "RUS" if nd["file"].endswith("_RUS") else ("ENG" if nd["file"] in [s for s, _ in G.PAIRED] else "")
        ob.rotation_mode = "QUATERNION"
        if nd["parent"]:
            ob.parent = obs[nd["parent"]]; ob.location = (org - np.array(nodes[nd["parent"]]["origin"], float)).tolist()
        else:
            ob.location = org.tolist()
    H["tu_ck_table"] = tab
    return dict(objects=len(obs), meshes=len(obs) - sum(1 for o in obs.values() if o.type == "EMPTY"), tris=ntri, degenerate_dropped=degen)
def _key(keys, frame, wrap):
    if wrap: frame = frame % 360.0
    if frame <= keys[0]["frame"]: k = keys[0]; return np.array(k["quat_wxyz"]), np.array(k["disp"])
    if frame >= keys[-1]["frame"]: k = keys[-1]; return np.array(k["quat_wxyz"]), np.array(k["disp"])
    for a, b in zip(keys, keys[1:]):
        if a["frame"] <= frame <= b["frame"]:
            f = (frame - a["frame"]) / (b["frame"] - a["frame"]) if b["frame"] > a["frame"] else 0.0
            return P.slerp(np.array(a["quat_wxyz"]), np.array(b["quat_wxyz"]), f), np.array(a["disp"]) + (np.array(b["disp"]) - np.array(a["disp"])) * f
def pose(state=None, lang="RUS"):
    # every node as MSFS would draw it for the Felis dataref values in state (default: parked, cold and dark) and the label language (hide_eng_objects / hide_rus_objects as Felis' ground panel sets them)
    tab = H["tu_ck_table"]; nodes = {n["node"]: n for n in tab["nodes"]}; tracks = {t["track"]: t for t in tab["tracks"]}
    st = dict(PARKED if state is None else state)
    st["sim/custom/lang/hide_eng_objects"] = float(lang == "RUS"); st["sim/custom/lang/hide_rus_objects"] = float(lang == "ENG")
    lv = {G.lvar_of(k): float(v) for k, v in st.items() if isinstance(v, (int, float))}
    for k, v in st.items():
        if isinstance(v, list):
            for i, x in enumerate(v): lv[G.lvar_of(f"{k}[{i}]")] = float(x)
    coll = bpy.data.collections["TU_CK"]; own = {}
    for name, nd in nodes.items(): own[name] = bool(CV.rpn(nd["visibility"]["code"], lv)) if nd["visibility"] else True
    def eff(name):  # MSFS hides a node's children with it
        while name:
            if not own[name]: return False
            name = nodes[name]["parent"]
        return True
    hidden = 0
    for ob in coll.objects:
        nd = nodes.get(ob.get("ck_node", ""))
        if not nd: continue
        org = np.array(nd["origin"], float); base = org - (np.array(nodes[nd["parent"]]["origin"], float) if nd["parent"] else 0.0)
        q, d = np.array([1.0, 0, 0, 0]), np.zeros(3)
        if nd["stages"]:
            s = nd["stages"][0]; t = tracks[s["track"]]
            q, d = _key(s["keys"], CV.rpn(t["code"], lv), t["mode"] == "wrap")
        ob.rotation_quaternion = q.tolist(); ob.location = (base + d).tolist()
        vis = eff(nd["node"])
        ob.hide_viewport = False; ob.hide_render = not vis; ob.hide_set(not vis); hidden += not vis
    return hidden
H["tu_ck_pose"] = pose
t0 = time.time(); rep = build(); h = pose()
print("TU_CK", rep, "hidden at parked", h, round(time.time() - t0, 1), "s")
