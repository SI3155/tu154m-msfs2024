# List the circuit breakers painted on Felis' AZS panels (behind both pilots).
import collections
import json
import pathlib
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
ROOT = pathlib.Path(__file__).resolve().parents[3]
TEX = ROOT / "felis_ce" / "objects" / "azs_panel.png"
OBJ = ROOT / "felis_ce" / "objects" / "azs_panels.obj"
OUT = pathlib.Path(__file__).with_name("azs_breakers.json")
EXPECT = {"L": 129, "R": 165}
EXPECT_BIG = {("L", "azr"): 4, ("R", "azr"): 4, ("R", "lgt"): 4}
def detect(im):
    dark = ndi.binary_opening(im.max(axis=2) < 60, iterations=1)
    lab, _ = ndi.label(dark)
    found = []
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        h = sl[0].stop - sl[0].start
        w = sl[1].stop - sl[1].start
        blob = lab[sl] == i
        area = int(blob.sum())
        if not (18 <= w <= 36 and 18 <= h <= 36 and abs(w - h) <= 6 and area > 0.55 * w * h):
            continue
        cy, cx = ndi.center_of_mass(blob)
        found.append((cx + sl[1].start, cy + sl[0].start))
    return found
def detect_big(im):
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    brown = (r > 75) & (r < 130) & (np.abs(r - g) < 12) & (b < r - 12)
    brown = ndi.binary_opening(ndi.binary_fill_holes(ndi.binary_closing(brown, iterations=2)), iterations=3)
    lab, _ = ndi.label(brown)
    found = []
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        h = sl[0].stop - sl[0].start
        w = sl[1].stop - sl[1].start
        if not (22 <= w <= 40 and 26 <= h <= 40 and (lab[sl] == i).sum() > 0.8 * w * h):
            continue
        found.append(((sl[1].start + sl[1].stop - 1) / 2, (sl[0].start + sl[0].stop - 1) / 2))
    return found
def panel_maps():
    verts, idx = [], []
    for ln in OBJ.read_text(encoding="latin-1").splitlines():
        p = ln.split()
        if not p:
            continue
        if p[0] == "VT":
            verts.append([float(x) for x in p[1:9]])
        elif p[0] in ("IDX", "IDX10"):
            idx += [int(x) for x in p[1:]]
    v = np.array(verts)
    tris = np.array(idx).reshape(-1, 3)
    maps = {}
    for side, sgn in (("R", 1), ("L", -1)):
        planes = collections.defaultdict(list)
        for t in tris:
            q = v[t]
            if (np.sign(q[:, 0]) != sgn).any() or np.ptp(q[:, 0]) > 1e-4:
                continue
            e1, e2 = q[1, 6:8] - q[0, 6:8], q[2, 6:8] - q[0, 6:8]
            planes[round(float(q[0, 0]), 4)].append((abs(e1[0] * e2[1] - e1[1] * e2[0]), t))
        x = max(planes, key=lambda k: sum(a for a, _ in planes[k]))
        big = v[np.unique(np.concatenate([t for _, t in planes[x]]))]
        a = np.c_[big[:, 6], big[:, 7], np.ones(len(big))]
        cy = np.linalg.lstsq(a, big[:, 1], rcond=None)[0]
        cz = np.linalg.lstsq(a, big[:, 2], rcond=None)[0]
        res = max(np.abs(a @ cy - big[:, 1]).max(), np.abs(a @ cz - big[:, 2]).max())
        if res > 2e-4:
            raise SystemExit(f"panel {side}: affine fit residual {res * 1000:.2f} mm")
        maps[side] = (x, cy, cz)
    return maps
def main():
    img = Image.open(TEX).convert("RGB")
    w, h = img.size
    found = detect(np.asarray(img).astype(np.float32))
    maps = panel_maps()
    by_side = {"L": [], "R": []}
    for x, y in found:
        by_side["L" if x < w / 2 else "R"].append((x, y))
    out = []
    for side in ("L", "R"):
        pts = sorted(by_side[side], key=lambda p: p[1])
        if len(pts) != EXPECT[side]:
            raise SystemExit(f"panel {side}: {len(pts)} breakers found, expected {EXPECT[side]}")
        rows, cur = [], [pts[0]]
        for p in pts[1:]:
            if p[1] - cur[-1][1] > 12:
                rows.append(cur)
                cur = []
            cur.append(p)
        rows.append(cur)
        px, cy, cz = maps[side]
        for r, row in enumerate(rows, 1):
            for c, (x, y) in enumerate(sorted(row), 1):
                u, v = x / w, 1 - y / h
                out.append({
                    "id": f"{side}_r{r:02d}_c{c:02d}", "side": side, "kind": "small", "row": r, "col": c,
                    "pos": [round(-px, 5), round(float(cy @ [u, v, 1]), 5), round(float(-(cz @ [u, v, 1])), 5)],
                    "px": [round(x, 1), round(y, 1)],
                })
    big = collections.defaultdict(list)
    for x, y in detect_big(np.asarray(img).astype(np.float32)):
        big[("L" if x < w / 2 else "R", "azr" if y < h / 2 else "lgt")].append((x, y))
    if {k: len(v) for k, v in big.items()} != EXPECT_BIG:
        raise SystemExit(f"big breakers found {({k: len(v) for k, v in big.items()})}, expected {EXPECT_BIG}")
    for (side, group), pts in sorted(big.items()):
        px, cy, cz = maps[side]
        for c, (x, y) in enumerate(sorted(pts), 1):
            u, v = x / w, 1 - y / h
            out.append({
                "id": f"{side}_{group}_c{c:02d}", "side": side, "kind": "big", "group": group, "col": c,
                "pos": [round(-px, 5), round(float(cy @ [u, v, 1]), 5), round(float(-(cz @ [u, v, 1])), 5)],
                "px": [round(x, 1), round(y, 1)],
            })
    OUT.write_text(json.dumps({
        "source": "felis_ce/objects/azs_panel.png + azs_panels.obj",
        "frame": "glTF metres = Felis (-x, y, -z); pos = the painted breaker's centre on the panel face",
        "panel_x": {s: round(-maps[s][0], 5) for s in maps},
        "breakers": out,
    }, indent=1), encoding="utf-8")
    rows_n = {s: max(b["row"] for b in out if b["side"] == s and b["kind"] == "small") for s in ("L", "R")}
    print(f"{len(out)} breakers: L {EXPECT['L']} in {rows_n['L']} rows, R {EXPECT['R']} in {rows_n['R']} rows, "
          f"{sum(EXPECT_BIG.values())} big -> {OUT.name}")
    if len(sys.argv) > 1:
        d = ImageDraw.Draw(img)
        for b in out:
            x, y = b["px"]
            d.ellipse((x - 17, y - 17, x + 17, y + 17), outline=(255, 0, 0), width=2)
            d.text((x - 16, y + 18), f"{b.get('row', b.get('group'))}-{b['col']}", fill=(255, 255, 0))
        img.save(sys.argv[1])
if __name__ == "__main__":
    main()
