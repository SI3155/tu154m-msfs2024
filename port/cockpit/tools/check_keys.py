import collections, json, math, os, random, re, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ck_obj8 as P
import gen_cockpit as G
OUT = os.path.join(HERE, "..", "out")
def qslerp(q1, q2, f):
    return P.slerp(np.array(q1, float), np.array(q2, float), f)
def key_at(keys, frame, wrap):
    if wrap:
        frame = frame % 360.0
    fr = [k["frame"] for k in keys]
    if frame <= fr[0]:
        k = keys[0]
        return np.array(k["quat_wxyz"]), np.array(k["disp"])
    if frame >= fr[-1]:
        k = keys[-1]
        return np.array(k["quat_wxyz"]), np.array(k["disp"])
    for a, b in zip(keys, keys[1:]):
        if a["frame"] <= frame <= b["frame"]:
            f = (frame - a["frame"]) / (b["frame"] - a["frame"]) if b["frame"] > a["frame"] else 0.0
            q = qslerp(a["quat_wxyz"], b["quat_wxyz"], f)
            d = np.array(a["disp"]) + (np.array(b["disp"]) - np.array(a["disp"])) * f
            return q, d
def frame_of(t, v):
    if t["mode"] == "range":
        return min(100.0, max(0.0, (v - t["vmin"]) / (t["vmax"] - t["vmin"]) * 100.0))
    x = t["slope"] * v + t["offset"]
    return x - 360.0 * math.floor(x / 360.0)
def main(trials=3):
    T = json.load(open(os.path.join(OUT, "cockpit_anim_table.json"), encoding="utf-8"))
    tracks, nodes = {t["track"]: t for t in T["tracks"]}, {n["node"]: n for n in T["nodes"]}
    dmap = collections.defaultdict(dict)
    import csv
    for r in csv.DictReader(open(os.path.join(OUT, "cockpit_draw_map.csv"), encoding="utf-8")):
        if r["node"]:
            dmap[r["file"]][int(r["tris_line"])] = r["node"]
    rng = random.Random(7)
    worst_all = 0.0
    report = []
    for stem, path, ab in G.FILES:
        o = P.parse(path)
        imp = P.walk(o["blocks"])
        drefs = sorted({it["dref"] for b in o["blocks"] for k, it in b.items if k == "cmd" and it["k"] in ("RK", "TK")})
        if not drefs:
            continue
        worst, wnode = 0.0, None
        for trial in range(trials):
            state = {}
            for d in drefs:
                # a value inside the range track if the dataref has one, else anything (wrap tracks are exact for all values)
                rt = [t for t in tracks.values() if t["dataref"] == d and t["mode"] == "range"]
                if rt:
                    state[d] = rng.uniform(rt[0]["vmin"], rt[0]["vmax"])
                else:
                    state[d] = rng.uniform(-2.0, 12.0)
            xp = P.walk(o["blocks"], state, extrapolate=True)
            for b in o["blocks"]:
                for n_, (kind, it) in enumerate(b.items):
                    if kind != "draw" or it["line"] not in dmap[stem]:
                        continue
                    ids = np.unique(o["IDX"][it["off"]:it["off"] + it["cnt"]])
                    if len(ids) > 60:
                        ids = ids[np.linspace(0, len(ids) - 1, 60).astype(int)]
                    p = np.c_[o["VT"][ids, :3], np.ones(len(ids))]
                    Fx, Fi = xp[b.id]["pre"][n_][0], imp[b.id]["pre"][n_][0]
                    want = P.to_tu((Fx @ p.T).T[:, :3])
                    x = P.to_tu((Fi @ p.T).T[:, :3])
                    name = dmap[stem][it["line"]]
                    while name:
                        nd = nodes[name]
                        if nd["stages"]:
                            st = nd["stages"][0]
                            t = tracks[st["track"]]
                            q, dd = key_at(st["keys"], frame_of(t, state.get(st["dataref"], 0.0)), t["mode"] == "wrap")
                            o0 = np.array(nd["origin"])
                            x = (P.qrot(q) @ (x - o0).T).T + o0 + dd
                        name = nd["parent"]
                    e = float(np.linalg.norm(x - want, axis=1).max())
                    if e > worst:
                        worst, wnode = e, dmap[stem][it["line"]]
        worst_all = max(worst_all, worst)
        report.append(f"{stem:32s} datarefs {len(drefs):4d}  max vertex error {worst * 1000:7.2f} mm  ({wnode})")
    txt = "\n".join(report) + f"\nall files: max {worst_all * 1000:.2f} mm over {trials} random states per file\n"
    open(os.path.join(OUT, "keys_check.txt"), "w", encoding="utf-8").write(txt)
    print(txt)
if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 3)
