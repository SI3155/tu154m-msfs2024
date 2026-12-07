import csv, hashlib, json, math, os, re, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
CK_TOOLS = os.path.join(ROOT, "port", "cockpit", "tools")
sys.path.insert(0, CK_TOOLS)
import ck_obj8 as P
SRC_OBJ = os.path.join(ROOT, "felis_ce", "objects")
OUT = os.path.join(ROOT, "port", "model", "out")
PARKED = json.load(open(os.path.join(ROOT, "port", "model", "state", "parked_state.json"), encoding="utf-8"))
FILES = [
    ("fuselage", "FU"),
    ("wings", "WI"),
    ("engines", "EN"),
    ("gears", "GE"),
    ("glass", "GL"),
    ("lamps", "LA"),
]
MAXLEN = 63
WRAP_STEP = 60
TOL = 0.0007
UNLIT = {"", "sim/custom/light/no_LIT"}
# Continuous 360-degree shafts that wrap cleanly
WRAP_DREF_RE = re.compile(r"(engine_rotation_angle_deg|tire_rotation_angle_deg)")
# Primary control surfaces using X-Plane 0..1 -> 0..1 deg linear extrapolation in fuselage.obj / wings.obj
SURFACE_EXTRAP_RANGES = {
    "sim/custom/anim/elev_anim_L": (-30.0, 30.0),
    "sim/custom/anim/elev_anim_R": (-30.0, 30.0),
    "sim/custom/anim/rudder_anim": (-30.0, 30.0),
    "sim/flightmodel/controls/wing3l_ail1def": (-25.0, 25.0),
    "sim/flightmodel/controls/wing3r_ail1def": (-25.0, 25.0),
}
def lname(name):
    m = re.match(r"^(.*)\[(\d+)\]$", name)
    base = re.sub(r"[^A-Za-z0-9_]", "_", m.group(1) if m else name)
    return base + "_" + m.group(2) if m else base
def lvar_of(dref):
    if dref.startswith("sim/custom/"):
        return "L:1:TU_" + lname(dref[len("sim/custom/"):])
    return "L:1:XP_" + lname(re.sub(r"^sim/", "", dref))
def short(dref):
    return lname(dref[len("sim/custom/"):] if dref.startswith("sim/custom/") else re.sub(r"^sim/", "XP/", dref))
def clip(name, maxlen=MAXLEN):
    if len(name) <= maxlen:
        return name
    h = hashlib.md5(name.encode("utf-8")).hexdigest()[:4]
    return name[: maxlen - 5] + "_" + h
def parked_val(dref):
    m = re.match(r"^(.*)\[(\d+)\]$", dref)
    if m:
        arr = PARKED.get(m.group(1))
        if isinstance(arr, list) and int(m.group(2)) < len(arr):
            return float(arr[int(m.group(2))])
        return None
    v = PARKED.get(dref)
    return float(v) if isinstance(v, (int, float)) else None
def vis_rpn(rules):
    # Build MSFS RPN matching X-Plane ANIM_hide/ANIM_show order (start=1, later matching rule wins).
    if not rules:
        return None
    expr = "1"
    for r in rules:
        lv = lvar_of(r["dref"])
        v1, v2 = r["v1"], r["v2"]
        val = "1" if r["k"] == "S" else "0"
        expr = f"({lv}, number) {v1:g} >= ({lv}, number) {v2:g} <= and if{{ {val} }} els{{ {expr} }}"
    return expr
def xml_esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
def block_vertices(o, info, bid):
    # Collect rest-pose Felis-frame vertices for draws inside block bid and its descendants.
    pts = []
    def rec(b_id):
        b = o["blocks"][b_id]
        for idx_i, (kind, it) in enumerate(b.items):
            if kind == "draw" and it["enabled"]:
                F = info[b_id]["pre"][idx_i][0]
                ids = o["IDX"][it["off"] : it["off"] + it["cnt"]]
                if len(ids):
                    u = np.unique(ids)
                    p = o["VT"][u, :3]
                    pts.append((F @ np.c_[p, np.ones(len(p))].T).T[:, :3])
            elif kind == "child":
                rec(it)
    rec(bid)
    if not pts:
        return np.zeros((0, 3), dtype=np.float64)
    all_p = np.vstack(pts)
    if len(all_p) > 400:
        step = max(1, len(all_p) // 400)
        all_p = all_p[::step]
    return all_p
def linear_hinge_slope(D, keys_vals):
    # Check if a hinge has a constant angular slope (deg/unit) for wrap tracks.
    ks = sorted(set(keys_vals))
    if len(ks) < 2:
        return None
    v0, v1 = ks[0], ks[-1]
    if abs(v1 - v0) < 1e-9:
        return None
    d0 = P.rigid_decompose(D(v0))
    d1 = P.rigid_decompose(D(v1))
    # Sample small step to get exact slope & axis
    dv = (v1 - v0) / 10.0
    dm = P.rigid_decompose(D(v0 + dv) @ np.linalg.inv(D(v0)))
    if not dm["rot"]:
        return None
    slope = dm["angle"] / dv
    axis = dm["axis"]
    return float(slope), axis
def build():
    os.makedirs(OUT, exist_ok=True)
    nodes_out = []
    draw_map_rows = []
    # Track registry: track_name -> dict
    track_defs = {}
    emissive_list = []
    # First pass: collect global dataref value ranges across all 6 exterior files
    dref_vals = {}
    parsed = {}
    for stem, ab in FILES:
        path = os.path.join(SRC_OBJ, stem + ".obj")
        o = P.parse(path)
        info = P.walk(o["blocks"])
        parsed[stem] = (o, info)
        for b in o["blocks"]:
            for st in P.stage_list(b):
                dr = st["dref"]
                s = dref_vals.setdefault(dr, set())
                s.add(0.0)
                pv = parked_val(dr)
                if pv is not None:
                    s.add(pv)
                if dr in SURFACE_EXTRAP_RANGES:
                    lo, hi = SURFACE_EXTRAP_RANGES[dr]
                    s.add(lo)
                    s.add(hi)
                for i in st["idx"]:
                    _, c = b.items[i]
                    if c["k"] in ("RK", "TK"):
                        for kv, _ in c["keys"]:
                            fkv = float(kv)
                            if "thrust_reverser_deploy_ratio" in dr and fkv > 1.0:
                                continue
                            s.add(fkv)
    # Build nodes per file
    for stem, ab in FILES:
        o, info = parsed[stem]
        blocks = o["blocks"]
        # Map block_id -> (node_name, has_stage, vis_rules, own_draws) Every block with a stage or hide/show becomes its own node; blocks with neither collapse to parent node.
        block_node = {}
        node_by_name = {}
        # Static root node for this file
        root_name = f"EXS_{ab}"
        root_nd = {
            "node": root_name,
            "role": "static",
            "file": stem,
            "block": 0,
            "line": 0,
            "parent": None,
            "draws": [],
            "tris": 0,
            "stages": [],
            "visibility": None,
            "emissive": None,
            "origin": [0.0, 0.0, 0.0],
            "origin_felis": [0.0, 0.0, 0.0],
        }
        nodes_out.append(root_nd)
        node_by_name[root_name] = root_nd
        block_node[0] = root_name
        # Walk blocks in pre-order (block IDs are already pre-order from parse())
        for b in blocks[1:]:
            parent_node_name = block_node[b.parent]
            stages = P.stage_list(b)
            hides = [it for k, it in b.items if k == "cmd" and it["k"] in ("H", "S") and it.get("dref")]
            if not stages and not hides:
                block_node[b.id] = parent_node_name
                continue
            if len(stages) > 1:
                raise RuntimeError(f"{stem} block {b.id} has {len(stages)} stages (unsupported)")
            pts_felis = block_vertices(o, info, b.id)
            if stages:
                st = stages[0]
                dr = st["dref"]
                D, F0 = P.stage_motion(b, info[b.id], st["idx"], dr)
                raw_vals = sorted(dref_vals[dr])
                cls = P.classify_stage(D, raw_vals)
                if cls["kind"] == "hinge":
                    p0_felis = cls["pivot"]
                    # Project frame origin onto hinge axis for a clean local pivot
                    ax = cls["axis"]
                    p0_felis = p0_felis + ax * float(np.dot(F0[:3, 3] - p0_felis, ax))
                else:
                    p0_felis = F0[:3, 3].copy()
                is_wrap = bool(WRAP_DREF_RE.search(dr)) and cls["kind"] == "hinge"
                if is_wrap:
                    slope_info = linear_hinge_slope(D, raw_vals)
                    slope = slope_info[0] if slope_info else 1.0
                    abs_s = abs(slope)
                    # Key wrap track by dataref AND angular ratio (e.g. engine fan blur rings spin at 1/3, 1/10, 1/20 speed)
                    s_tag = "" if abs(abs_s - 1.0) < 1e-4 else f"_r{round(1.0 / abs_s) if abs_s < 1.0 else round(abs_s)}"
                    tr_name = clip(f"EXW_{short(dr)}{s_tag}")
                    # Build keys every 60 deg from 0..360 around hinge
                    sign = 1.0 if slope >= 0 else -1.0
                    ks = []
                    prev_q = None
                    for deg in range(0, 361, WRAP_STEP):
                        v = sign * (deg / abs_s)
                        Dv = D(v)
                        q_f = P.quat(Dv[:3, :3])
                        qb = P.quat(P.C @ P.qrot(q_f) @ P.C.T)
                        if prev_q is not None and float(np.dot(prev_q, qb)) < 0:
                            qb = -qb
                        prev_q = qb
                        d_f = Dv[:3, :3] @ p0_felis + Dv[:3, 3] - p0_felis
                        db = P.C @ d_f
                        ks.append({
                            "v": round(float(v), 6),
                            "frame": float(deg),
                            "quat_wxyz": [round(float(x), 7) for x in qb],
                            "disp": [round(float(x), 5) for x in db],
                        })
                    maxerr = 0.0
                    lv = lvar_of(dr)
                    # If slope < 0, v going positive turns the opposite way; sign is already baked into key rotation
                    code = f"({lv}, number) {abs_s:g} * s0 l0 360 / flr 360 * -"
                    if tr_name not in track_defs:
                        track_defs[tr_name] = {
                            "track": tr_name,
                            "mode": "wrap",
                            "dataref": dr,
                            "lvar": lv,
                            "slope": abs_s,
                            "offset": 0.0,
                            "vmin": 0.0,
                            "vmax": 360.0,
                            "length": 360,
                            "wrap": True,
                            "nodes": [],
                            "code": code,
                        }
                    st_entry = {
                        "track": tr_name,
                        "dataref": dr,
                        "lvar": lv,
                        "kind": cls["kind"],
                        "mode": "wrap",
                        "keys": ks,
                        "interp_err_m": round(float(maxerr), 6),
                    }
                else:
                    vmin, vmax = min(raw_vals), max(raw_vals)
                    if abs(vmax - vmin) < 1e-9:
                        vmax = vmin + 1.0
                    tr_name = clip(f"EX_{short(dr)}")
                    # Collect stage's own key values plus global vmin/vmax/0
                    local_vals = set(raw_vals)
                    for i in st["idx"]:
                        _, c = b.items[i]
                        if c["k"] in ("RK", "TK"):
                            seen_x = set()
                            for kv, _ in c["keys"]:
                                fkv = float(kv)
                                if fkv in seen_x and fkv + 1e-4 <= vmax:
                                    local_vals.add(fkv + 1e-4)
                                seen_x.add(fkv)
                    ks, maxerr = P.stage_keys(D, p0_felis, pts_felis, sorted(local_vals), vmin, vmax, length=100.0, tol=TOL)
                    lv = lvar_of(dr)
                    span = vmax - vmin
                    code = f"({lv}, number) {vmin:g} - {span:g} / 100 * 0 max 100 min"
                    if tr_name not in track_defs:
                        track_defs[tr_name] = {
                            "track": tr_name,
                            "mode": "range",
                            "dataref": dr,
                            "lvar": lv,
                            "vmin": vmin,
                            "vmax": vmax,
                            "length": 100,
                            "wrap": False,
                            "nodes": [],
                            "code": code,
                        }
                    st_entry = {
                        "track": tr_name,
                        "dataref": dr,
                        "lvar": lv,
                        "kind": cls["kind"],
                        "mode": "range",
                        "keys": ks,
                        "interp_err_m": round(float(maxerr), 6),
                    }
                nm = clip(f"EX_{ab}_{short(dr)}_b{b.id:03d}")
                nd_stages = [st_entry]
                role = "anim"
                track_defs[tr_name]["nodes"].append(nm)
            else:
                p0_felis = info[b.id]["end"][:3, 3].copy()
                nm = clip(f"EXV_{ab}_{short(hides[0]['dref'])}_b{b.id:03d}")
                nd_stages = []
                role = "vis"
            vis_obj = None
            if hides:
                vis_obj = {"rules": hides, "code": vis_rpn(hides)}
            org_tu = [round(float(x), 6) for x in P.to_tu(p0_felis)]
            nd = {
                "node": nm,
                "role": role,
                "file": stem,
                "block": b.id,
                "line": b.line,
                "parent": parent_node_name,
                "draws": [],
                "tris": 0,
                "stages": nd_stages,
                "visibility": vis_obj,
                "emissive": None,
                "origin": org_tu,
                "origin_felis": [float(x) for x in p0_felis],
            }
            nodes_out.append(nd)
            node_by_name[nm] = nd
            block_node[b.id] = nm
        # Assign every draw in this file to its node (splitting lit draws in lamps.obj into child lit nodes)
        lit_children = {}
        for d in o["draws"]:
            if not d["enabled"]:
                continue
            p_name = block_node[d["block"]]
            light = d.get("light")
            # Only lamps.obj uses ATTR_light_level for runtime emissive right now (glass_LIT is window ice)
            if stem == "lamps" and light and light[2] not in UNLIT:
                v1, v2, dr = light[0], light[1], light[2]
                lkey = (p_name, dr, v1, v2)
                if lkey not in lit_children:
                    lnm = clip(f"EXL_{ab}_{short(dr)}_b{d['block']:03d}")
                    # Ensure unique name if same block has multiple light drivers
                    suffix = 1
                    base_lnm = lnm
                    while lnm in node_by_name:
                        lnm = clip(f"{base_lnm}_{suffix}")
                        suffix += 1
                    p_nd = node_by_name[p_name]
                    lv = lvar_of(dr)
                    denom = (v2 - v1) if abs(v2 - v1) > 1e-9 else 1.0
                    ecode = f"({lv}, number) {v1:g} - {denom:g} / 0 max 1 min"
                    lnd = {
                        "node": lnm,
                        "role": "lit",
                        "file": stem,
                        "block": d["block"],
                        "line": d["line"],
                        "parent": p_name,
                        "draws": [],
                        "tris": 0,
                        "stages": [],
                        "visibility": None,
                        "emissive": {"dataref": dr, "lvar": lv, "v1": v1, "v2": v2, "code": ecode},
                        "origin": list(p_nd["origin"]),
                        "origin_felis": list(p_nd["origin_felis"]),
                    }
                    nodes_out.append(lnd)
                    node_by_name[lnm] = lnd
                    lit_children[lkey] = lnm
                    emissive_list.append({"node": lnm, "dataref": dr, "lvar": lv, "code": ecode})
                tgt_name = lit_children[lkey]
            else:
                tgt_name = p_name
            tgt = node_by_name[tgt_name]
            tgt["draws"].append(d["line"])
            tgt["tris"] += d["cnt"] // 3
            draw_map_rows.append({"file": stem, "tris_line": d["line"], "node": tgt_name})
    # Strip internal origin_felis before dumping JSON
    for nd in nodes_out:
        nd.pop("origin_felis", None)
    table = {
        "meta": {
            "source": "Felis Tu-154M CE 2.0.6 exterior OBJ8 files (read-only), port/model/tools/gen_exterior.py",
            "frame": "Tu model frame (Blender): x port, y aft, z up, metres, origin = acf attachment point 0 / 6.7 / 70 ft",
            "rest_pose": "every dataref 0, Felis key tables clamped (ck_obj8.walk); keys are relative to it",
            "tolerance_m": TOL,
        },
        "files": {stem: {"path": f"objects\\{stem}.obj", "abbr": ab} for stem, ab in FILES},
        "tracks": [track_defs[k] for k in sorted(track_defs)],
        "emissive": emissive_list,
        "nodes": nodes_out,
    }
    open(os.path.join(OUT, "ext_anim_table.json"), "w", encoding="utf-8").write(json.dumps(table, indent=1))
    with open(os.path.join(OUT, "ext_draw_map.csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["file", "tris_line", "node"])
        w.writeheader()
        w.writerows(draw_map_rows)
    # Generate tu154_exterior.xml
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<!-- Tupolev Tu-154M exterior model behavior (generated by port/model/tools/gen_exterior.py) -->',
        '<ModelInfo guid="{7a154e0e-4b1d-4e2a-9c54-154154154e01}" version="1.1">',
        "\t<LODS>",
        '\t\t<LOD minSize="0" ModelFile="TU154_LOD0.gltf"/>',
        "\t</LODS>",
        '\t<Behaviors Version="2">',
        '\t\t<Component ID="TU154_EXT_ANIMATIONS">',
    ]
    for tr in table["tracks"]:
        wrap_str = "True" if tr["wrap"] else "False"
        lines.append(f'\t\t\t<Animation Name="{tr["track"]}" Guid="" Length="{tr["length"]}" Type="Sim" TypeParam="AutoPlay">')
        lines.append("\t\t\t\t<Parameter>")
        lines.append(f'\t\t\t\t\t<Code>{xml_esc(tr["code"])}</Code>')
        lines.append("\t\t\t\t\t<Lag>0</Lag>")
        lines.append(f"\t\t\t\t\t<Wrap>{wrap_str}</Wrap>")
        lines.append("\t\t\t\t\t<Delta>False</Delta>")
        lines.append("\t\t\t\t\t<BlendWeight>1.0</BlendWeight>")
        lines.append("\t\t\t\t</Parameter>")
        lines.append("\t\t\t</Animation>")
    lines.append("\t\t</Component>")
    vis_nodes = [nd for nd in nodes_out if nd["visibility"]]
    if vis_nodes:
        lines.append('\t\t<Component ID="TU154_EXT_VISIBILITY">')
        for nd in vis_nodes:
            lines.append(f'\t\t\t<Component ID="EXV_C_{nd["node"]}" Node="{nd["node"]}">')
            lines.append("\t\t\t\t<Visibility>")
            lines.append("\t\t\t\t\t<Parameter>")
            lines.append(f'\t\t\t\t\t\t<Code>{xml_esc(nd["visibility"]["code"])}</Code>')
            lines.append("\t\t\t\t\t</Parameter>")
            lines.append("\t\t\t\t</Visibility>")
            lines.append("\t\t\t</Component>")
        lines.append("\t\t</Component>")
    if emissive_list:
        lines.append('\t\t<Component ID="TU154_EXT_LAMPS">')
        for em in emissive_list:
            lines.append(f'\t\t\t<Component ID="EXE_C_{em["node"]}" Node="{em["node"]}">')
            lines.append("\t\t\t\t<Material>")
            lines.append("\t\t\t\t\t<EmissiveFactor>")
            lines.append("\t\t\t\t\t\t<Parameter>")
            lines.append(f'\t\t\t\t\t\t\t<Code>{xml_esc(em["code"])}</Code>')
            lines.append("\t\t\t\t\t\t</Parameter>")
            lines.append("\t\t\t\t\t</EmissiveFactor>")
            lines.append("\t\t\t\t</Material>")
            lines.append("\t\t\t</Component>")
        lines.append("\t\t</Component>")
    lines.append("\t</Behaviors>")
    lines.append("</ModelInfo>")
    open(os.path.join(OUT, "tu154_exterior.xml"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    max_err = max((st["interp_err_m"] for nd in nodes_out for st in nd["stages"]), default=0.0)
    print(json.dumps({
        "nodes": len(nodes_out),
        "tracks": len(table["tracks"]),
        "wrap_tracks": sum(1 for t in table["tracks"] if t["wrap"]),
        "range_tracks": sum(1 for t in table["tracks"] if not t["wrap"]),
        "vis_nodes": len(vis_nodes),
        "emissive_nodes": len(emissive_list),
        "draws_mapped": len(draw_map_rows),
        "max_fit_err_mm": round(max_err * 1000.0, 4),
    }, indent=2))
if __name__ == "__main__":
    build()
