import os
_REL_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
# Exterior lights of the Tu-154: Felis' lights -> MSFS lightdefs and light effect files.
import bpy, csv, math, os
import numpy as np
HERE = os.path.join(_REL_ROOT, "port", "model")
FE = os.path.join(_REL_ROOT, "felis_ce") + os.sep
OUT = os.path.join(HERE, "lights")
FT = 0.3048
ns = {}; exec(open(os.path.join(HERE, "tools", "obj8.py")).read(), ns)
XP2B = ns["XP2B"]
ATT = np.array([0.0, 6.7, 70.0])  # acf feet of the OBJ origin
def xp_to_b(p):  # X-Plane OBJ metres (x right, y up, z aft) -> Blender (x port, y aft, z up)
    return np.array([-p[0], p[2], p[1]])
def acf_to_obj(p_ft):
    return (np.asarray(p_ft, float) - ATT) * FT
def acf_dir(psi, the):  # X-Plane heading right-positive, pitch up-positive -> OBJ direction
    ps, th = math.radians(psi), math.radians(the)
    return np.array([math.cos(th) * math.sin(ps), math.sin(th), -math.cos(th) * math.cos(ps)])
def msfs_pos(b):  # Blender metres -> MSFS feet (forward, right, up) from the model origin
    return (round(-b[1] / FT, 2), round(-b[0] / FT, 2), round(b[2] / FT, 2))
def msfs_rot(d_b):
    fwd, left, up = -d_b[1], d_b[0], d_b[2]
    return (round(-math.degrees(math.atan2(up, math.hypot(fwd, left))), 1) + 0.0, 0.0, round(math.degrees(math.atan2(left, fwd)), 1) + 0.0)
def col255(c, floor=20):
    # SDK implementing-lights: avoid pure colours; scaled to the brightest channel
    m = max(c)
    if m <= 0: return (255, 255, 255)
    c = [v / m for v in c]
    if all(v >= 0.99 for v in c): return (255, 255, 255)
    return tuple(max(floor, int(round(v * 255))) for v in c)
# MSFS effect per light kind: (type id, type name, particle size, range m, intensity cd, inner/outer deg, volumetric, flash rate /s or 0, flash on s).
KINDS = {
    "LANDING_WING": (5, "Landing", 0.4, 1000, 200000, 16, 34, 1, 0, 0),
    "LANDING_FRONT": (5, "Landing", 0.4, 1000, 200000, 16, 34, 1, 0, 0),
    "TAXI": (6, "Taxi", 0.3, 600, 75000, 28, 54, 1, 0, 0),
    "FLIGHT": (7, "Recognition", 0.3, 150, 30000, 14, 28, 1, 0, 0),
    "LOGO": (9, "Logo", 0.2, 20, 4500, 28, 56, 1, 0, 0),
    "WING": (8, "Wing", 0.2, 25, 2000, 45, 90, 0, 0, 0),
    "CARGO": (10, "Cabin", 0.1, 2, 1600, 50, 99, 0, 0, 0),
    "NAV_RED": (3, "Navigation", 0.15, 37, 1000, 60, 120, 0, 0, 0),
    "NAV_GREEN": (3, "Navigation", 0.15, 37, 1000, 60, 120, 0, 0, 0),
    "NAV_WHITE": (3, "Navigation", 0.15, 37, 1000, 60, 120, 0, 0, 0),
    "WING_WHITE": (3, "Navigation", 0.15, 37, 1000, 60, 120, 0, 0, 0),
    "BEACON_BOTTOM": (1, "Beacon", 0.2, 40, 2000, 90, 180, 1, 1 / 1.3, 0.05),
    "BEACON_TOP": (1, "Beacon", 0.2, 40, 2000, 90, 180, 1, 1 / 1.4, 0.05),
}
# Felis output -> potentiometer (runtime bridge writes the Felis value / its full value)
POTS = {}
def pot_of(ref):
    if ref not in POTS: POTS[ref] = 60 + len(POTS)
    return POTS[ref]
def lites_obj():
    L = []; ns["load_obj8"](FE + "objects\\lites.obj", L)
    out = []
    for k, p, M, hides in L:
        ref = hides[-1].split()[3] if hides else ""
        if k == "LIGHT_PARAM" and p[0] == "full_custom_halo":
            v = [float(x) for x in p[1:]]  # x y z r g b a size dx dy dz width
            pos = (M @ np.r_[v[0:3], 1])[:3]; d = M[:3, :3] @ np.array(v[8:11])
            out.append(dict(src="lites.obj LIGHT_PARAM full_custom_halo", ref=ref, pos=pos, dir=d / max(np.linalg.norm(d), 1e-9),
                            rgb=v[3:6], size=v[7]))
        elif k == "LIGHT_CUSTOM":
            v = [float(x) for x in p]
            out.append(dict(src="lites.obj LIGHT_CUSTOM", ref=ref, pos=(M @ np.r_[v[0:3], 1])[:3], dir=None, rgb=v[3:6], size=v[7]))
    return out
def acf_lites():
    t = open(FE + "tu154.acf", "r", encoding="latin-1").read().splitlines()
    L = {}; P = {}
    for line in t:
        s = line.split(" ", 2)
        if len(s) < 3 or s[0] != "P": continue
        key, val = s[1], s[2]
        if key.count("/") < 2: continue  # lite/count, _part/count
        if key.startswith("_lite/"):
            _, n, f = key.split("/", 2); L.setdefault(int(n), {})[f] = val
        elif key.startswith("_part/"):
            _, n, f = key.split("/", 2)
            if f in ("_part_x", "_part_y", "_part_z"): P.setdefault(int(n), {})[f] = float(val)
    out = []
    for n in sorted(L):
        o = L[n]; g = lambda f: float(o.get(f, 0.0))
        off = np.array([g("_v10_att_x_acf_prt_ref"), g("_v10_att_y_acf_prt_ref"), g("_v10_att_z_acf_prt_ref")])
        part = int(o.get("_v10_att_part", "-1"))
        base = np.array([P[part]["_part_x"], P[part]["_part_y"], P[part]["_part_z"]]) if part >= 0 else np.zeros(3)
        out.append(dict(n=n, type=o["_lite_type"], index=int(o.get("_index", "0")), part=part,
                        pos=acf_to_obj(base + off), dir=acf_dir(g("_v10_att_psi_ref"), g("_v10_att_the_ref")),
                        width=g("_width"), dist=g("_dist"), rgb=[g(f"_rgb/{i}") for i in range(3)]))
    return out
def lights():
    # one row per MSFS light
    rows = []
    def add(name, kind, ref, full, src, pos_xp, dir_xp, rgb, note=""):
        b = xp_to_b(pos_xp); d = xp_to_b(dir_xp) if dir_xp is not None else np.array([0.0, 0.0, 1.0])
        rows.append(dict(name=name, kind=kind, ref=ref, full=full, src=src, b=b, d=d, rgb=rgb, note=note))
    LO = lites_obj(); A = acf_lites()
    halos = [l for l in LO if l["src"].endswith("halo")]
    def halo(ref, side):
        c = [l for l in halos if l["ref"] == ref and (side == 0 or np.sign(l["pos"][0]) == side)]
        return c[0]
    nav = "sim/cockpit2/switches/navigation_lights_on"
    h = halo(nav, -1); add("TU154_NAV_L_RED", "NAV_RED", nav, 1, h["src"], h["pos"], h["dir"], h["rgb"])
    h = halo(nav, 1); add("TU154_NAV_R_GREEN", "NAV_GREEN", nav, 1, h["src"], h["pos"], h["dir"], h["rgb"])
    h = [l for l in halos if l["ref"] == nav and abs(l["pos"][0]) < 0.1][0]
    add("TU154_NAV_TAIL", "NAV_WHITE", nav, 1, h["src"] + " (= acf _lite/6 nav_tail)", h["pos"], h["dir"], h["rgb"])
    for side, nm in ((-1, "L"), (1, "R")):
        ref = "sim/custom/lights/white_light_" + ("left" if side < 0 else "right")
        h = halo(ref, side)
        add(f"TU154_WING_WHITE_{nm}", "WING_WHITE", ref, 1, h["src"], h["pos"], h["dir"], h["rgb"],
            "Felis alternates L / R each 1 s (ext_lights.lua:214-225); the bridge writes the value")
    for ref, nm in (("sim/custom/lights/beacon_light_B", "BOTTOM"), ("sim/custom/lights/beacon_light_T", "TOP")):
        c = [l for l in LO if l["ref"] == ref and l["src"].endswith("CUSTOM")][0]
        add(f"TU154_BEACON_{nm}", "BEACON_" + nm, "sim/cockpit2/switches/beacon_on", 1, c["src"] + f" (flash {ref})",
            c["pos"], np.array([0.0, -1.0 if nm == "BOTTOM" else 1.0, 0.0]), [1.0, 0.0, 0.0],
            "flashes in the .fx at Felis' period; pot = beacon_on")
    names = {4: ("LANDING_WING", "TU154_LDG_WING_R"), 5: ("LANDING_WING", "TU154_LDG_WING_L"),
             6: ("LANDING_FRONT", "TU154_LDG_FRONT_R"), 7: ("LANDING_FRONT", "TU154_LDG_FRONT_L"),
             8: ("TAXI", "TU154_TAXI_NOSE_R"), 9: ("TAXI", "TU154_TAXI_NOSE_L")}
    count = {}
    for a in A:
        src = f"tu154.acf _lite/{a['n']} {a['type']} index {a['index']}" + (f" part {a['part']}" if a["part"] >= 0 else "")
        if a["type"] == "landing":
            kind, nm = names[a["index"]]; ref = f"sim/cockpit2/switches/landing_lights_switch[{a['index']}]"
            add(nm, kind, ref, 1.5 if kind != "TAXI" else 1, src, a["pos"], a["dir"], a["rgb"],
                "lamp deploys (lamp_deploy_*); Felis lights it only when extended" if kind != "TAXI" else "off while the nose gear is up (ext_lights.lua:262)")
        elif a["type"] == "spot":
            nm = "TU154_FLIGHT_" + ("L" if a["pos"][0] < 0 else "R")
            add(nm, "FLIGHT", "sim/cockpit2/switches/spot_light_on", 1, src, a["pos"], a["dir"], a["rgb"], "Felis 'flight lamps' (light_signal_set)")
        elif a["type"] == "generic":
            kind = {0: "LOGO", 1: "WING", 2: "WING", 3: "CARGO", 4: "CARGO"}[a["index"]]
            ref = f"sim/cockpit2/switches/generic_lights_switch[{a['index']}]"
            base = {0: "TU154_LOGO", 1: "TU154_WING_L", 2: "TU154_WING_R", 3: "TU154_CARGO_1", 4: "TU154_CARGO_2"}[a["index"]]
            if a["index"] == 0: base += "_" + ("L" if a["pos"][0] < 0 else "R")
            k = count[base] = count.get(base, 0) + 1
            add(base + (f"_{k}" if a["index"] else ""), kind, ref, 1, src, a["pos"], a["dir"], a["rgb"])
        # nav_tail: same lamp as the lites.obj tail halo (TU154_NAV_TAIL)
    return rows
FX = """[Library Effect]
Lifetime=5
Version=2.0
Radius=-1
Priority=0
[Properties]
Spot=1
Tower=1
Map=1
[Emitter.0]
Lifetime={elife}, {elife}
Delay=0.0, 0.0
Bounce=0.0
Light=1
No Interpolate=1
Rate={rate}, {rate}
X Emitter Velocity=0.0, 0.0
Y Emitter Velocity=0.0, 0.0
Z Emitter Velocity=0.0, 0.0
Drag=0.0, 0.0
X Particle Velocity=0.0, 0.0
Y Particle Velocity=0.0, 0.0
Z Particle Velocity=0.0, 0.0
X Rotation=0.0, 0.0
Y Rotation=0.0, 0.0
Z Rotation=0.0, 0.0
X Offset=0.0, 0.0
Y Offset=0.0, 0.0
Z Offset=0.0, 0.0
[Particle.0]
Lifetime={plife}, {plife}
Type=19
X Scale={scale}, {scale}
Y Scale={scale}, {scale}
Z Scale=0.0, 0.0
X Scale Rate=0.0, 0.0
Y Scale Rate=0.0, 0.0
Z Scale Rate=0.0, 0.0
Drag=0.0, 0.0
Color Rate=0.0, 0.0
X Offset=0.0, 0.0
Y Offset=0.0, 0.0
Z Offset=0.0, 0.0
Fade In=0.0, 0.0
Fade Out=0.0, 0.0
Rotation=0.0, 0.0
Static=1
Face=1, 1, 1
[ParticleAttributes.0]
Blend Mode=2
Texture=fx_0.png
Bounce=0.0
Color Start={col}, 255
Color End={col}, 255
Jitter Distance=0.0
Jitter Time=0.0
uv1=0.0, 0.0
uv2=1.0, 1.0
NearEndFade=1.0
NearFade=6.0
MinProjSize={minproj}
[LightAttributes.0]
Type=spot
Size={size}
Range={range}
Intensity={intensity}
Softness={softness}
SpotInner={inner}
SpotOuter={outer}
Volumetric={vol}
ScatDir={scat}
ChannelInterior=0
ChannelExterior=1
"""
def write_fx(kind, col):
    t, tn, scale, rng, inten, inner, outer, vol, rate, on = KINDS[kind]
    soft = 0.30 if kind == "TAXI" else (0.25 if "LANDING" in kind else 0.15)
    scat = 0.05 if vol else 0.0
    txt = FX.format(elife="0.0" if rate else "1.0", rate=f"{rate:.3f}" if rate else "1.0", plife=f"{on}" if rate else "0.0",
                    scale=scale, col=", ".join(str(c) for c in col), minproj=0.7 if rate else 0.4, size=0.08 if rate else 0.1,
                    range=rng, intensity=inten, softness=f"{soft:.2f}", inner=inner, outer=outer, vol=vol, scat=f"{scat:.2f}")
    os.makedirs(os.path.join(OUT, "effects"), exist_ok=True)
    open(os.path.join(OUT, "effects", f"TU154_LIGHT_{kind}.fx"), "w", newline="\r\n").write(txt)
def lens_check(rows):
    # distance from each light to the nearest lamps.obj face drawn with the same switch (None: no lens for it)
    cent = {}
    for o in bpy.data.collections["TU_EXT"].objects:
        if o["fe_src"] != "lamps": continue
        me = o.data; refs = list(o["fe_light_refs"]); fl = np.zeros(len(me.polygons), np.int32)
        me.attributes["fe_light"].data.foreach_get("value", fl)
        c = np.zeros(len(me.polygons) * 3, np.float32); me.polygons.foreach_get("center", c); c = c.reshape(-1, 3)
        W = np.array(o.matrix_world)
        c = (W @ np.c_[c, np.ones(len(c))].T).T[:, :3]
        for i, r in enumerate(refs): cent.setdefault(r, []).append(c[fl == i])
    lensref = {"sim/cockpit2/switches/beacon_on": None}
    for r in rows:
        key = r["ref"]
        if r["kind"].startswith("BEACON"): key = "sim/custom/lights/beacon_light_" + ("B" if "BOTTOM" in r["kind"] else "T")
        pts = np.vstack(cent[key]) if key in cent else None
        if r["kind"] == "TAXI" and pts is not None:
            # Place emitter 4.3 cm ahead of the front glass lens face (-y_min in Blender) rather than buried at pts.mean(0)
            c_mean = pts.mean(0)
            r["b"] = np.array([c_mean[0], pts[:, 1].min() - 0.043, c_mean[2]])
            r["note"] += "; position = 4.3 cm ahead of Felis taxi lens face"
        r["lens_m"] = round(float(np.min(np.linalg.norm(pts - r["b"], axis=1))), 3) if pts is not None and len(pts) else None
def empties(rows):
    old = bpy.data.collections.get("TU_LIGHTS")
    if old:
        for o in list(old.objects): bpy.data.objects.remove(o)
        bpy.data.collections.remove(old)
    coll = bpy.data.collections.new("TU_LIGHTS"); bpy.context.scene.collection.children.link(coll)
    import mathutils
    for r in rows:
        e = bpy.data.objects.new("LIGHT_" + r["name"][6:], None); e.empty_display_type = "SINGLE_ARROW"; e.empty_display_size = 0.6
        e.location = r["b"]; e.rotation_euler = mathutils.Vector(r["d"]).to_track_quat("Z", "Y").to_euler()
        e["tu_light"] = r["name"]; coll.objects.link(e)
def attach(rows):
    # parent each light empty to the moving part it sits on (nearest TU_EXT surface within 5 cm, animated group): the glTF exporter makes it a child node, so the light follows wing flex / the nose strut
    from mathutils.bvhtree import BVHTree
    import mathutils
    dg = bpy.context.evaluated_depsgraph_get()
    trees = [(o, BVHTree.FromObject(o, dg)) for o in bpy.data.collections["TU_EXT"].objects]
    coll = bpy.data.collections["TU_LIGHTS"]
    for r in rows:
        e = [o for o in coll.objects if o["tu_light"] == r["name"]][0]; best = (9e9, None)
        for o, t in trees:
            h = t.find_nearest(o.matrix_world.inverted() @ mathutils.Vector(r["b"]))
            if h[0] is not None and h[3] < best[0]: best = (h[3], o)
        o = best[1]; r["parent"] = ""
        if o is not None and best[0] < 0.05 and o["fe_group"] != "static":
            mw = e.matrix_world.copy(); e.parent = o; e.matrix_world = mw; r["parent"] = o.name
def run():
    POTS.clear(); rows = lights(); lens_check(rows); empties(rows); attach(rows); os.makedirs(OUT, exist_ok=True)
    fx_done = {}
    cfg = ["[LIGHTS]", "; Tu-154 exterior lights (port\\model\\tools\\lights_exterior.py). LocalPosition: feet (forward, right, up)",
           "; from the model origin (= the OBJ origin, acf 0 / 6.7 / 70 ft): the flight model's datum must be put there."]
    with open(os.path.join(OUT, "lights_exterior.csv"), "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["msfs_name", "msfs_type", "type_name", "effect", "potentiometer", "felis_switch", "felis_full_value", "felis_source",
                    "blender_x", "blender_y", "blender_z", "msfs_fwd_ft", "msfs_right_ft", "msfs_up_ft", "local_rotation",
                    "colour", "range_m", "cone_inner_outer", "intensity_cd", "flash", "lens_distance_m", "moves_with", "note"])
        for i, r in enumerate(rows):
            t, tn, scale, rng, inten, inner, outer, vol, rate, on = KINDS[r["kind"]]
            col = col255(r["rgb"]); fx = f"TU154_LIGHT_{r['kind']}"
            if r["kind"] not in fx_done: write_fx(r["kind"], col); fx_done[r["kind"]] = col
            pos = msfs_pos(r["b"]); rot = msfs_rot(r["d"]); pot = pot_of(r["ref"])
            w.writerow([r["name"], t, tn, fx, pot, r["ref"], r["full"], r["src"]] + [round(float(v), 3) for v in r["b"]] +
                       list(pos) + [",".join(str(v) for v in rot), ",".join(str(c) for c in col), rng, f"{inner} / {outer}", inten,
                       f"{on} s every {1 / rate:.1f} s" if rate else "steady", r["lens_m"], r["parent"], r["note"]])
            cfg.append(f"lightdef.{i} = Name:{r['name']} #Type:{t} #Index:1 #LocalPosition:{pos[0]:.2f},{pos[1]:.2f},{pos[2]:.2f} "
                       f"#LocalRotation:{rot[0]},{rot[1]},{rot[2]} #EffectFile:{fx} #PotentiometerIndex:{pot}")
    cfg.append("; potentiometers (runtime bridge: value = Felis dataref / its full value)")
    for ref, p in POTS.items(): cfg.append(f"; {p} = {ref}")
    open(os.path.join(OUT, "lights_systems_cfg.txt"), "w", newline="\r\n").write("\n".join(cfg) + "\n")
    return [(r["name"], r["kind"], [round(float(v), 2) for v in r["b"]], r["lens_m"]) for r in rows], dict(POTS)
