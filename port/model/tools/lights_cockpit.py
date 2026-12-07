import os
_REL_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
# Cockpit and cabin lights of the Tu-154: Felis' objects\cockpit_lt.obj -> MSFS interior lightdefs and light effects.
import csv, math, os, re
HERE = os.path.join(_REL_ROOT, "port", "model")
FE = os.path.join(_REL_ROOT, "felis_ce") + os.sep
OUT = os.path.join(HERE, "lights")
FT = 0.3048
FIRST_INDEX = 32  # lightdef.0-31 are the exterior lights (lights_exterior.py)
# array -> (potentiometer, Felis meaning, MSFS type, typeIndex, fxBase, ltype, rgb, range_m, intensity, inner, outer, full_alpha, max_lamps, override_rot, extra_pts)
GROUPS = {
    "vx":   (76, "left side panel flood",   13, 0, "TU154_CKPT_SIDE_FLOOD",     "spot", (255, 200, 110), 1.4, 75, 40, 105, 1.5, 3, (55.0, 0.0,  90.0), None),
    "vy":   (77, "right side panel flood",  13, 0, "TU154_CKPT_SIDE_FLOOD",     "spot", (255, 200, 110), 1.4, 75, 40, 105, 1.5, 3, (55.0, 0.0, -90.0), None),
    "vz":   (78, "front panel flood",       13, 0, "TU154_CKPT_FRONT_FLOOD",    "spot", (255, 200, 110), 1.3, 90, 50, 110, 1.5, 4, (75.0, 0.0,   0.0), None),
    "x":    (79, "centre pedestal flood",   13, 0, "TU154_CKPT_PEDESTAL_FLOOD", "spot", (255, 200, 110), 1.8, 110, 35,  95, 1.5, 4, (82.0, 0.0,   0.0), None),
    "y":    (80, "overhead front flood",    13, 0, "TU154_CKPT_OVHD_FLOOD",     "omni", (255, 200, 110), 1.2, 35, 30,  50, 1.5, 4, (90.0, 0.0,   0.0), None),
    "z":    (81, "overhead back flood",     13, 0, "TU154_CKPT_OVHD_FLOOD",     "omni", (255, 200, 110), 1.2, 35, 30,  50, 1.5, 4, (90.0, 0.0,   0.0), None),
    # Engineer panel (right wall, face at OBJ x ~0.84-0.96 m, y -2.09..-0.69, z -21.38..-19.02; cockpit_eng_panel.obj has no LIT texture, so only these lights show it).
    "L":    (82, "engine panel flood",      13, 0, "TU154_CKPT_FE_FLOOD",       "spot", (255, 224, 170), 1.5, 300, 40,  80, 1.5, 5, (35.0, 0.0, 90.0),
             [(0.30, -1.03, z, "engine panel") for z in (-21.05, -20.55, -20.05, -19.55, -19.10)]),
    "N":    (82, "engine panel upper fill", 13, 0, "TU154_CKPT_FE_FILL",        "omni", (255, 224, 170), 1.2, 220, 30,  50, 1.5, 2, (90.0, 0.0,   0.0),
             [(0.533, -1.05, -19.995, "FE upper fwd fill"), (0.533, -1.05, -19.294, "FE upper aft fill")]),
    # Passenger cabin (OBJ z -17.2..+8.0 m, cockpit door at -19.02 m, ceiling arch y -0.44..-0.32 m, floor -2.40 m)
    "Prad": (83, "cabin light",             10, 1, "TU154_CKPT_CABIN_FLOOD",    "omni", (255, 224, 180), 4.0, 550, 30,  50, 1.0, 9, (90.0, 0.0,   0.0),
             [(0.0, -0.70, -15.0 + 2.75 * k, "cabin light") for k in range(9)]),
}
FX = """[Library Effect]
Lifetime=5
Version=2.00
Radius=-1
[Properties]
Spot=1
Tower=1
Map=1
[Emitter.0]
Lifetime=1.00, 1.00
Delay=0.00, 0.00
Bounce=0.00
Light=1
No Interpolate=1
Rate=1.00, 1.00
X Emitter Velocity=0.00, 0.00
Y Emitter Velocity=0.00, 0.00
Z Emitter Velocity=0.00, 0.00
Drag=0.00, 0.00
X Particle Velocity=0.00, 0.00
Y Particle Velocity=0.00, 0.00
Z Particle Velocity=0.00, 0.00
X Rotation=0.00, 0.00
Y Rotation=0.00, 0.00
Z Rotation=0.00, 0.00
X Offset=0.0, 0.0
Y Offset=0.0, 0.0
Z Offset=0.0, 0.0
[Particle.0]
Lifetime=0.00, 0.00
Type=19
X Scale=0.2, 0.2
Y Scale=0.2, 0.2
Z Scale=0.00, 0.00
X Scale Rate=0.00, 0.00
Y Scale Rate=0.00, 0.00
Z Scale Rate=0.00, 0.00
Drag=0.00, 0.00
Color Rate=0.00, 0.00
X Offset=0.00, 0.00
Y Offset=0.00, 0.00
Z Offset=0.00, 0.00
Fade In=0.50, 0.50
Fade Out=0.50, 0.50
Rotation=0.00, 0.00
Static=1
Face=1, 1, 1
[ParticleAttributes.0]
Blend Mode=2
Bounce=0.00
Color Start={col}, 255
Color End={col}, 255
Jitter Distance=0.00
Jitter Time=0.00
uv1=0.00, 0.00
uv2=1.0, 1.0
X Scale Goal=0.00
Y Scale Goal=0.00
Z Scale Goal=0.00
Extrude Length=0.00
Extrude Pitch Max=0.00
Extrude Heading Max=0.00
[LightAttributes.0]
Type={ltype}
Size=0
Range={range}
Intensity={intensity}
Softness=1.0
SpotInner={inner}
SpotOuter={outer}
Volumetric=0
ScatDir=0.0
ChannelInterior=1
ChannelExterior=0
"""
def parse_obj():
    # {array: [(x, y, z, comment)]} in OBJ metres (x right, y up, z aft)
    out = {}
    for ln in open(FE + r"objects\cockpit_lt.obj", encoding="latin-1").read().split(chr(10)):
        m = re.match(r"LIGHT_SPILL_CUSTOM\s+(\S+)\s+(\S+)\s+(\S+)(?:\s+\S+){9}\s+sim/weapons/(\w+)\s*(?:#(.*))?", ln)
        if m:
            out.setdefault(m.group(4), []).append((float(m.group(1)), float(m.group(2)), float(m.group(3)), (m.group(5) or "").strip()))
    return out
def pos_msfs(p):  # OBJ metres -> MSFS feet (forward, right, up) from the model origin
    return (round(-p[2] / FT, 2), round(p[0] / FT, 2), round(p[1] / FT, 2))
def sample(rows, n):
    if len(rows) <= n: return rows
    return [rows[round(i * (len(rows) - 1) / (n - 1))] for i in range(n)] if n > 1 else [rows[len(rows) // 2]]
def run():
    fx_dir = os.path.join(OUT, "effects")
    os.makedirs(fx_dir, exist_ok=True)
    for f in os.listdir(fx_dir):
        if f.startswith("TU154_CKPT_") and f.lower().endswith(".fx"):
            os.remove(os.path.join(fx_dir, f))
    obj = parse_obj()
    cfg = ["; Tu-154 cockpit and cabin lights (port\\model\\tools\\lights_cockpit.py). Cockpit: Type 13 Ambient; Cabin: Type 10.",
           "; Potentiometers 76-83 (runtime bridge: value = sim/weapons/<array>[3] / full alpha):"]
    for arr, (pot, what, *_r) in GROUPS.items():
        cfg.append(f"; {pot} = sim/weapons/{arr}[3] ({what})")
    rows, idx, fx_done = [], FIRST_INDEX, {}
    for arr, (pot, what, typ, typ_idx, fxname, lt, col, rng, cd, inner, outer, full, nmax, r, extra_pts) in GROUPS.items():
        if fxname not in fx_done:
            txt = FX.format(col=", ".join(map(str, col)), ltype=lt, range=rng, intensity=cd, inner=inner, outer=outer)
            open(os.path.join(fx_dir, fxname + ".fx"), "w", newline="\r\n").write(txt)
            fx_done[fxname] = True
        pts = extra_pts if extra_pts is not None else sample(obj[arr], nmax)
        for k, (x, y, z, note) in enumerate(pts):
            name = f"TU154_CKPT_{arr.upper()}_{k + 1}"
            p = pos_msfs((x, y, z))
            cfg.append(f"lightdef.{idx} = Name:{name} #Type:{typ} #Index:{typ_idx} #LocalPosition:{p[0]:.2f},{p[1]:.2f},{p[2]:.2f} "
                       f"#LocalRotation:{r[0]},{r[1]},{r[2]} #EffectFile:{fxname} #PotentiometerIndex:{pot} #EmMesh:\"\"")
            rows.append([name, typ, lt, fxname, pot, f"sim/weapons/{arr}[3]", full, f"cockpit_lt.obj '{note}'",
                         round(x, 3), round(y, 3), round(z, 3), *p, ",".join(map(str, r)), ",".join(map(str, col))])
            idx += 1
    with open(os.path.join(OUT, "lights_cockpit.csv"), "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["msfs_name", "msfs_type", "kind", "effect", "potentiometer", "felis_alpha", "felis_full_value", "felis_source",
                    "obj_x", "obj_y", "obj_z", "msfs_fwd_ft", "msfs_right_ft", "msfs_up_ft", "local_rotation", "colour"])
        w.writerows(rows)
    open(os.path.join(OUT, "lights_cockpit_cfg.txt"), "w", newline="\r\n").write("\n".join(cfg) + "\n")
    print(f"{len(rows)} cockpit lights, {len(fx_done)} effects, pots 76-83")
    return rows
if __name__ == "__main__":
    run()
