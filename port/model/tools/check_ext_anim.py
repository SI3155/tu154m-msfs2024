# Offline verification of Tu-154M exterior animations (ext_anim_table.json + tu154_exterior.xml) vs X-Plane OBJ8 walk() across random & extreme dataref states.
import csv, json, os, random, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, "port", "cockpit", "tools"))
import ck_obj8 as P, check_vis as CV, gen_exterior as GE
SRC_OBJ = os.path.join(ROOT, "felis_ce", "objects")
OUT = os.path.join(ROOT, "port", "model", "out")
def eval_key(keys, frame, wrap):
    if wrap:
        frame = frame % 360.0
    if frame <= keys[0]["frame"]:
        k = keys[0]
        return np.array(k["quat_wxyz"], float), np.array(k["disp"], float)
    if frame >= keys[-1]["frame"]:
        k = keys[-1]
        return np.array(k["quat_wxyz"], float), np.array(k["disp"], float)
    for a, b in zip(keys, keys[1:]):
        if a["frame"] <= frame <= b["frame"]:
            f = (frame - a["frame"]) / (b["frame"] - a["frame"]) if b["frame"] > a["frame"] else 0.0
            return P.slerp(np.array(a["quat_wxyz"], float), np.array(b["quat_wxyz"], float), f), (
                np.array(a["disp"], float) + (np.array(b["disp"], float) - np.array(a["disp"], float)) * f
            )
    k = keys[-1]
    return np.array(k["quat_wxyz"], float), np.array(k["disp"], float)
def world_mat(node_name, nodes, tracks, lv_map, cache):
    if node_name in cache:
        return cache[node_name]
    nd = nodes[node_name]
    org = np.array(nd["origin"], float)
    p_org = np.array(nodes[nd["parent"]]["origin"], float) if nd["parent"] else np.zeros(3)
    base = org - p_org
    q, d = np.array([1.0, 0.0, 0.0, 0.0]), np.zeros(3)
    if nd["stages"]:
        st = nd["stages"][0]
        tr = tracks[st["track"]]
        fr = CV.rpn(tr["code"], lv_map)
        q, d = eval_key(st["keys"], fr, tr["mode"] == "wrap")
    M = np.eye(4)
    M[:3, :3] = P.qrot(q)
    M[:3, 3] = base + d
    if nd["parent"]:
        M = world_mat(nd["parent"], nodes, tracks, lv_map, cache) @ M
    cache[node_name] = M
    return M
def main():
    tab = json.load(open(os.path.join(OUT, "ext_anim_table.json"), encoding="utf-8"))
    nodes = {n["node"]: n for n in tab["nodes"]}
    tracks = {t["track"]: t for t in tab["tracks"]}
    dmap = {}
    for r in csv.DictReader(open(os.path.join(OUT, "ext_draw_map.csv"), encoding="utf-8")):
        dmap[(r["file"], int(r["tris_line"]))] = r["node"]
    # Build random + boundary test states across all 45 anim datarefs + 2 hide datarefs
    rng = random.Random(154)
    states = [{}]  # rest pose
    # Boundary min / max / mid + 12 random states
    for mode in ("min", "max", "mid"):
        st = {}
        for tr in tab["tracks"]:
            if tr["wrap"]:
                st[tr["dataref"]] = 0.0 if mode == "min" else (720.0 if mode == "max" else 137.5)
            else:
                st[tr["dataref"]] = tr["vmin"] if mode == "min" else (tr["vmax"] if mode == "max" else 0.5 * (tr["vmin"] + tr["vmax"]))
        for nd in tab["nodes"]:
            if nd["visibility"]:
                for r in nd["visibility"]["rules"]:
                    st[r["dref"]] = 0.0 if mode == "min" else (100.0 if mode == "max" else 25.0)
        states.append(st)
    for _ in range(12):
        st = {}
        for tr in tab["tracks"]:
            if tr["wrap"]:
                st[tr["dataref"]] = rng.uniform(-720.0, 1440.0)
            else:
                st[tr["dataref"]] = rng.uniform(tr["vmin"], tr["vmax"])
        for nd in tab["nodes"]:
            if nd["visibility"]:
                for r in nd["visibility"]["rules"]:
                    st[r["dref"]] = rng.uniform(0.0, 100.0)
        states.append(st)
    # Pre-parse OBJ files and compute rest-pose local vertices per draw
    parsed = {}
    for stem in tab["files"]:
        o = P.parse(os.path.join(SRC_OBJ, stem + ".obj"))
        rest_info = P.walk(o["blocks"], {}, extrapolate=False)
        draw_rest = {}
        for b in o["blocks"]:
            for idx_i, (kind, it) in enumerate(b.items):
                if kind == "draw" and it["enabled"]:
                    F_rest = rest_info[b.id]["pre"][idx_i][0]
                    ids = o["IDX"][it["off"] : it["off"] + it["cnt"]]
                    u = np.unique(ids)
                    p_obj = o["VT"][u, :3]
                    p_tu_rest = P.to_tu((F_rest @ np.c_[p_obj, np.ones(len(p_obj))].T).T[:, :3])
                    draw_rest[it["line"]] = (b.id, idx_i, p_obj, p_tu_rest)
        parsed[stem] = (o, draw_rest)
    worst_mm = 0.0
    worst_info = None
    vis_mismatches = 0
    draws_checked = 0
    for si, st in enumerate(states):
        lv_map = {}
        for tr in tab["tracks"]:
            lv_map[tr["lvar"]] = float(st.get(tr["dataref"], 0.0))
        for nd in tab["nodes"]:
            if nd["visibility"]:
                for r in nd["visibility"]["rules"]:
                    dr = r["dref"]
                    lv_map[GE.lvar_of(dr)] = float(st.get(dr, 0.0))
        # Effective visibility per node
        own_vis = {nm: (bool(CV.rpn(nd["visibility"]["code"], lv_map)) if nd["visibility"] else True) for nm, nd in nodes.items()}
        eff_vis = {}
        for nm in nodes:
            cur = nm
            v = True
            while cur:
                if not own_vis[cur]:
                    v = False
                    break
                cur = nodes[cur]["parent"]
            eff_vis[nm] = v
        wcache = {}
        for stem, (o, draw_rest) in parsed.items():
            xp_info = P.walk(o["blocks"], st, extrapolate=True)
            for line, (bid, idx_i, p_obj, p_tu_rest) in draw_rest.items():
                nm = dmap[(stem, line)]
                F_xp, V_xp = xp_info[bid]["pre"][idx_i]
                if bool(V_xp) != eff_vis[nm]:
                    vis_mismatches += 1
                if not V_xp:
                    continue
                p_xp = P.to_tu((F_xp @ np.c_[p_obj, np.ones(len(p_obj))].T).T[:, :3])
                org = np.array(nodes[nm]["origin"], float)
                M = world_mat(nm, nodes, tracks, lv_map, wcache)
                p_msfs = ((M @ np.c_[p_tu_rest - org, np.ones(len(p_tu_rest))].T).T[:, :3])
                err_mm = float(np.linalg.norm(p_xp - p_msfs, axis=1).max() * 1000.0)
                if err_mm > worst_mm:
                    worst_mm = err_mm
                    worst_info = (stem, nm, line, si, round(err_mm, 4))
                draws_checked += 1
    print(json.dumps({
        "states": len(states),
        "draws_checked": draws_checked,
        "max_vertex_err_mm": round(worst_mm, 4),
        "worst": worst_info,
        "vis_mismatches": vis_mismatches,
    }, indent=2))
    if vis_mismatches > 0 or worst_mm > 1.0:
        print("FAIL EXT-ANIM-CHECK", file=sys.stderr)
        sys.exit(1)
    print(f"PASS EXT-ANIM-CHECK: {len(states)} states, {draws_checked} draws, max err {worst_mm:.4f} mm, 0 vis mismatches")
if __name__ == "__main__":
    main()
