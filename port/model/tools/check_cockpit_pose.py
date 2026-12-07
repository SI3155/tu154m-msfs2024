import os
_REL_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
import bpy, csv, json, sys
import numpy as np
H = bpy.app.driver_namespace
CKT = os.path.join(_REL_ROOT, "port", "cockpit", "tools")
CKO = os.path.join(_REL_ROOT, "port", "cockpit", "out") + os.sep
if CKT not in sys.path: sys.path.insert(0, CKT)
import ck_obj8 as P, gen_cockpit as G
PARKED = json.load(open(os.path.join(_REL_ROOT, "port", "model", "state", "parked_state.json")))
def tu_ck_check(state=None, lang="RUS", tol=0.001):
    st = dict(PARKED if state is None else state)
    st["sim/custom/lang/hide_eng_objects"] = float(lang == "RUS"); st["sim/custom/lang/hide_rus_objects"] = float(lang == "ENG")
    H["tu_ck_pose"](st, lang); bpy.context.view_layer.update()
    tab = H["tu_ck_table"]; nodes = {n["node"]: n for n in tab["nodes"]}
    tracks = {t["track"]: t for t in tab["tracks"]}
    dmap = {}
    for r in csv.DictReader(open(CKO + "cockpit_draw_map.csv", encoding="utf-8")): dmap[(r["file"], int(r["tris_line"]))] = r["node"]
    obs = {o["ck_node"]: o for o in bpy.data.collections["TU_CK"].objects if o.type == "MESH"}
    worst = []; vis_bad = []; n_obj = 0
    for stem, path, ab in G.FILES:
        o = P.parse(path); xp = P.walk(o["blocks"], st, extrapolate=True)
        ah = G.acf_object_hides().get(path.split("\\")[-1]); objhid = bool(ah) and abs(st.get(ah, 0.0)) >= 1e-4
        per = {}
        for b in o["blocks"]:
            for idx, (kind, it) in enumerate(b.items):
                if kind == "draw": per.setdefault(dmap[(stem, it["line"])], []).append((it, xp[b.id]["pre"][idx]))
        for name, ds in per.items():
            ds.sort(key=lambda x: x[0]["id"])  # build order = file order of the TRIS lines
            ob = obs.get(name)
            if ob is None: continue
            V = []; want_vis = []
            for d, (F, vis) in ds:
                ids = o["IDX"][d["off"]:d["off"] + d["cnt"]].reshape(-1, 3)
                ids = ids[(ids[:, 0] != ids[:, 1]) & (ids[:, 1] != ids[:, 2]) & (ids[:, 0] != ids[:, 2])]
                if not len(ids): continue
                u = np.unique(ids); p = o["VT"][u, :3]
                V.append(P.to_tu((F @ np.c_[p, np.ones(len(p))].T).T[:, :3])); want_vis.append(vis and not objhid)
            if not V: continue
            V = np.vstack(V); n_obj += 1
            co = np.zeros(len(ob.data.vertices) * 3); ob.data.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
            M = np.array(ob.matrix_world); got = (M[:3, :3] @ co.T).T + M[:3, 3]
            if len(got) != len(V): worst.append((9.9, name, "vertex count")); continue
            e = float(np.linalg.norm(got - V, axis=1).max())
            s = nodes[name]["stages"] or []
            worst.append((e, name, ""))
            if any(want_vis) != (not ob.hide_render) or len(set(want_vis)) > 1: vis_bad.append((name, want_vis[:3], not ob.hide_render))
    worst.sort(reverse=True)
    big = [w for w in worst if w[0] > tol]
    return dict(objects=n_obj, max_mm=round(worst[0][0] * 1000, 3), over_tol=len(big), worst=[(round(e * 1000, 2), n, why) for e, n, why in big[:12]],
                vis_mismatch=len(vis_bad), vis_first=vis_bad[:8])
H["tu_ck_check"] = tu_ck_check
