import collections
import json
import pathlib
import re
import sys
import numpy as np
from scipy.spatial import cKDTree
ROOT = pathlib.Path(__file__).resolve().parents[3]
PKG = ROOT / "port" / "msfs" / "package" / "SimObjects" / "Airplanes" / "Tu154M" / "common" / "model"
STAGE = ROOT / "port" / "msfs" / "stage"
LIST = pathlib.Path(__file__).with_name("azs_breakers.json")
UV_BOXES = ((0.097, 0.70, 0.112, 0.752), (0.906, 0.751, 0.920, 0.781))  # small lever, big lever
TRIS = {"small": 56, "big": 24}
REGION = ((0.93, 1.13), (-2.40, -1.47), (20.22, 20.67))
VERT = np.dtype([("p", "<f4", 3), ("t", "i1", 4), ("n", "i1", 4), ("uv", "<f2", 2), ("uv1", "<f2", 2), ("c", "<u2", 4)])
def load(gpath):
    gl = json.loads(pathlib.Path(gpath).read_text(encoding="utf-8"))
    blob = pathlib.Path(str(gpath)[:-5] + ".bin").read_bytes()
    return gl, blob
def prim_data(gl, blob, prim):
    pa = gl["accessors"][prim["attributes"]["POSITION"]]
    bv = gl["bufferViews"][pa["bufferView"]]
    off = bv.get("byteOffset", 0) + pa.get("byteOffset", 0)
    v = np.frombuffer(blob, VERT, pa["count"], off)
    ia = gl["accessors"][prim["indices"]]
    ibv = gl["bufferViews"][ia["bufferView"]]
    idx = np.frombuffer(blob, "<u2", ia["count"], ibv.get("byteOffset", 0) + ia.get("byteOffset", 0))
    return v, idx.reshape(-1, 3)
def lever_tris(v, tri):
    # Triangles of a chunk that are lever-textured and stand on an AZS panel.
    p, uv = v["p"], v["uv"].astype(np.float32)
    ok = (np.abs(p[:, 0]) > REGION[0][0]) & (np.abs(p[:, 0]) < REGION[0][1])
    ok &= (p[:, 1] > REGION[1][0]) & (p[:, 1] < REGION[1][1]) & (p[:, 2] > REGION[2][0]) & (p[:, 2] < REGION[2][1])
    ok &= np.any([(uv[:, 0] >= b[0]) & (uv[:, 0] <= b[2]) & (uv[:, 1] >= b[1]) & (uv[:, 1] <= b[3]) for b in UV_BOXES], axis=0)
    return tri[ok[tri].all(axis=1)]
def centroids(points):
    return points.mean(axis=1) if len(points) else np.zeros((0, 3))
def same_soup(a, b, tol=2e-5):
    # Two triangle soups are the same set of triangles (by centroid, to 0.02 mm).
    if len(a) != len(b):
        return False, abs(len(a) - len(b))
    if not len(a):
        return True, 0
    d, i = cKDTree(a).query(b)
    return bool((d < tol).all() and len(np.unique(i)) == len(a)), int((d >= tol).sum())
def main():
    model = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else PKG
    staged = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else STAGE / "TU154_INTERIOR.gltf"
    breakers = json.loads(LIST.read_text(encoding="utf-8"))["breakers"]
    gl, blob = load(model / "TU154_INTERIOR.gltf")
    xml = (model / "TU154_INTERIOR.xml").read_text(encoding="utf-8")
    errs = []
    # whole-file consistency
    if len(blob) != gl["buffers"][0]["byteLength"]:
        errs.append(f"bin is {len(blob)} bytes, glTF says {gl['buffers'][0]['byteLength']}")
    names = collections.Counter(n.get("name") for n in gl["nodes"])
    dups = [k for k, c in names.items() if c > 1]
    if dups:
        errs.append(f"{len(dups)} duplicate node names, e.g. {dups[:3]}")
    for a in gl["accessors"]:
        bv = gl["bufferViews"][a["bufferView"]]
        size = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}[a["componentType"]]
        comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
        stride = bv.get("byteStride", size * comps)
        end = a.get("byteOffset", 0) + (a["count"] - 1) * stride + size * comps
        if end > bv["byteLength"] or bv.get("byteOffset", 0) + bv["byteLength"] > len(blob):
            errs.append("an accessor runs past its buffer view")
            break
    bad = 0
    for m in gl["meshes"]:
        for pr in m["primitives"]:
            ex = pr.get("extras", {}).get("ASOBO_primitive")
            if not ex or ex.get("PrimitiveCount", -1) * 3 != gl["accessors"][pr["indices"]]["count"]:
                bad += 1
    if bad:
        errs.append(f"{bad} primitives whose PrimitiveCount does not match their index count")
    # lever nodes
    node_of = {n["name"]: i for i, n in enumerate(gl["nodes"]) if "name" in n}
    anim_of = {a["name"]: a for a in gl.get("animations", [])}
    pose_on, pose_off = [], []
    worst_pivot = 0.0
    boxes = []
    for b in breakers:
        name = f"TU154_AZS_{b['id']}"
        if name not in node_of:
            errs.append(f"{name}: node missing")
            continue
        n = gl["nodes"][node_of[name]]
        piv = np.array(n["translation"], np.float64)
        v, tri = prim_data(gl, blob, gl["meshes"][n["mesh"]]["primitives"][0])
        big = b["kind"] == "big"
        if len(tri) != TRIS[b["kind"]]:
            errs.append(f"{name}: {len(tri)} triangles")
        a = anim_of.get(name)
        if not a or len(a["channels"]) != 1 or a["channels"][0]["target"] != {"node": node_of[name], "path": "rotation"}:
            errs.append(f"{name}: animation missing or not a single rotation channel on its node")
            continue
        smp = a["samplers"][0]
        qa = gl["accessors"][smp["output"]]
        qbv = gl["bufferViews"][qa["bufferView"]]
        q = np.frombuffer(blob, "<f4", 8, qbv.get("byteOffset", 0) + qa.get("byteOffset", 0)).reshape(2, 4).astype(np.float64)
        if not np.allclose(q[0], [0, 0, 0, 1], atol=1e-6) or abs(q[1, 0]) > 1e-6 or abs(q[1, 1]) > 1e-6:
            errs.append(f"{name}: keys are not identity -> a turn about z")
        ang = 2 * np.arctan2(q[1, 2], q[1, 3])
        c, s = np.cos(ang), np.sin(ang)
        p = v["p"].astype(np.float64)
        off = np.c_[p[:, 0] * c - p[:, 1] * s, p[:, 0] * s + p[:, 1] * c, p[:, 2]]
        wall = np.sign(piv[0])
        tip_on = p[np.argmax(-wall * p[:, 0])]
        tip_off = off[np.argmax(-wall * off[:, 0])]
        if not (tip_on[1] > 0.008 and tip_off[1] < -0.008 and -wall * tip_off[0] > 0.01):
            errs.append(f"{name}: on tip {tip_on.round(4)} / off tip {tip_off.round(4)} not up / down and out of the wall")
        if abs(tip_on[1] + tip_off[1]) > 5e-4 or abs(tip_on[0] - tip_off[0]) > 5e-4:
            errs.append(f"{name}: off pose is not the mirror of on")
        d = float(np.hypot(*(piv[1:] - np.array(b["pos"][1:]))))
        worst_pivot = max(worst_pivot, d)
        behind = wall * (piv[0] - b["pos"][0])  # big levers turn about an axis behind the panel face
        if (d > 0.0012 or not 0.003 < behind < 0.007) if big else (d > 0.004 or abs(behind) > 1e-5):
            errs.append(f"{name}: pivot {piv.round(4)} is {d * 1000:.1f} mm from its painted breaker, {behind * 1000:.1f} mm behind the face")
        pose_on.append((p + piv)[tri])
        pose_off.append((off + piv)[tri])
        # click box: invisible, at the pivot, around every lever vertex in front of the panel in both poses
        hname = f"TU154_AZSH_{b['id']}"
        if hname not in node_of:
            errs.append(f"{hname}: click box node missing")
            continue
        h = gl["nodes"][node_of[hname]]
        hp = gl["meshes"][h["mesh"]]["primitives"][0]
        hv, htri = prim_data(gl, blob, hp)
        hmn, hmx = hv["p"].min(axis=0).astype(np.float64), hv["p"].max(axis=0).astype(np.float64)
        hat = np.array(h["translation"], np.float64)
        want = np.array([b["pos"][0], b["pos"][1], piv[2]]) if big else piv
        if gl["materials"][hp["material"]]["name"] != "TU154_CK_HIT" or len(htri) != 12 or np.abs(hat - want).max() > 2e-6:
            errs.append(f"{hname}: not a 12-triangle TU154_CK_HIT box on the panel face at the lever")
        e1 = hv["p"][htri[:, 1]] - hv["p"][htri[:, 0]]
        e2 = hv["p"][htri[:, 2]] - hv["p"][htri[:, 0]]
        outward = hv["p"][htri].mean(axis=1) - (hmn + hmx) / 2
        if (np.einsum("ij,ij->i", np.cross(e1, e2), outward) >= 0).any():
            errs.append(f"{hname}: a face is not clockwise seen from outside")
        for pose in (p, off):
            rel = pose + piv - hat
            front = rel[-wall * rel[:, 0] > 0]
            if ((front < hmn - 5e-4) | (front > hmx + 5e-4)).any():
                errs.append(f"{hname}: the lever sticks out of its click box")
                break
        boxes.append((b["side"], hat, hmn, hmx))
    # click boxes of neighbours must not overlap
    gap = np.inf
    for side in ("L", "R"):
        bs = [x for x in boxes if x[0] == side]
        for i, (_, pa, mna, mxa) in enumerate(bs):
            for _, pb, mnb, mxb in bs[i + 1:]:
                sep = np.maximum((pb + mnb) - (pa + mxa), (pa + mna) - (pb + mxb))[1:]
                gap = min(gap, float(sep.max()))
    if boxes and gap <= 0:
        errs.append(f"click boxes overlap by {-gap * 1000:.1f} mm")
    print(f"click boxes: {len(boxes)}, smallest gap between neighbours {gap * 1000:.1f} mm")
    # against the staged model: lever on = Felis' static pose; static chunks keep everything else
    sgl, sblob = load(staged)
    chunk_re = re.compile(r"^CKS_C1(R?)(?:_M\d+)?$")
    before = {"": [], "R": []}
    after = {"": [], "R": []}
    other_before = collections.Counter()
    other_after = collections.Counter()
    for g, bl, dst, oth in ((sgl, sblob, before, other_before), (gl, blob, after, other_after)):
        for n in g["nodes"]:
            m = chunk_re.match(n.get("name", "")) if "mesh" in n else None
            if not m:
                continue
            v, tri = prim_data(g, bl, g["meshes"][n["mesh"]]["primitives"][0])
            lt = lever_tris(v, tri)
            dst[m.group(1)].append(v["p"].astype(np.float64)[lt])
            oth[n["name"]] = len(tri) - len(lt)
    if other_before != other_after:
        errs.append("static chunks lost or gained triangles that are not AZS levers")
    if pose_on:
        made = centroids(np.concatenate(pose_on))
        for lang in ("", "R"):
            label = "RUS" if lang else "ENG"
            was = centroids(np.concatenate(before[lang]))
            left = centroids(np.concatenate(after[lang]))
            if len(left) != 56:
                errs.append(f"{label} static chunks still hold {len(left)} lever triangles (the 1 stray lever = 56)")
            ok, n = same_soup(was, np.concatenate([left, made]))
            if not ok:
                errs.append(f"{label}: staged lever triangles are not (those left) + (the new nodes in the on pose): {n} differ")
    # behaviour XML
    for b in breakers:
        name = f"TU154_AZS_{b['id']}"
        var = f"L:1:TU_azs_off_{b['id']}, number"
        if (xml.count(f'<Animation Name="{name}"') != 1 or xml.count(f'Node="TU154_AZSH_{b["id"]}"') != 1
                or xml.count(f'Node="{name}"') != 0 or xml.count(f"<HighlightNodeId>{name}</HighlightNodeId>") != 1):
            errs.append(f"{name}: XML needs one animation and one MouseRect on the click box that highlights the lever")
        if xml.count(f"(&gt;{var})") != 2 or f"({var}) 100 *" not in xml:
            errs.append(f"{name}: XML does not drive and toggle {var}")
    if xml.count("(&gt;L:1:TU_azs_clicks, number)") != len(breakers) * 2:
        errs.append(f"XML bumps the click counter {xml.count('(&gt;L:1:TU_azs_clicks, number)')} times, expected {len(breakers) * 2}")
    if xml.count("TU_azs_off_") != len(breakers) * 5:
        errs.append(f"XML mentions TU_azs_off_ {xml.count('TU_azs_off_')} times, expected {len(breakers) * 5}")
    if len(sys.argv) > 3 and pose_on:
        from PIL import Image, ImageDraw
        tex = Image.open(ROOT / "felis_ce" / "objects" / "azs_panel.png").convert("RGB")
        d = ImageDraw.Draw(tex)
        # painted centre <-> wall position gives the sheet scale per side
        for side in ("L", "R"):
            bs = [b for b in breakers if b["side"] == side]
            a = np.c_[[b["pos"][1] for b in bs], [b["pos"][2] for b in bs], np.ones(len(bs))]
            cx = np.linalg.lstsq(a, np.array([b["px"][0] for b in bs]), rcond=None)[0]
            cy = np.linalg.lstsq(a, np.array([b["px"][1] for b in bs]), rcond=None)[0]
            for b, on, off in zip(breakers, pose_on, pose_off):
                if b["side"] != side:
                    continue
                for tris, col in ((off, (255, 60, 60)), (on, (80, 255, 80))):
                    for t in tris:
                        pts = [(float(cx @ [q[1], q[2], 1]), float(cy @ [q[1], q[2], 1])) for q in t]
                        d.line(pts + [pts[0]], fill=col, width=1)
        tex.save(sys.argv[3])
    print(f"AZS breakers: {len(pose_on)} levers checked, worst pivot offset {worst_pivot * 1000:.2f} mm, "
          f"nodes {len(gl['nodes'])}, animations {len(gl.get('animations', []))}")
    if errs:
        print(f"FAIL ({len(errs)})")
        for e in errs[:20]:
            print("  " + e)
        raise SystemExit(1)
    print("AZS-BREAKERS PASS")
if __name__ == "__main__":
    main()
