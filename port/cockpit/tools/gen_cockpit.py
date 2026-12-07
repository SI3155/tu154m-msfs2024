import collections, csv, hashlib, json, math, os, re, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ck_obj8 as P
FE = os.path.normpath(os.path.join(HERE, "..", "..", "..", "felis_ce")) + "\\"
OUT = os.path.normpath(os.path.join(HERE, "..", "out"))
ACF = FE + "tu154.acf"
MX_STEM = "tu154_cockpit"  # the X-Plane cockpit object: every hot spot (ATTR_cockpit quads)
MAXLEN = 63  # node / animation name length
EPS_REL = 1e-4  # float32 echo tolerance (runtime stores float datarefs as float32, L:1 is a double)
HOLD_DELAY = 0.4  # s before the "hold delta per second" starts: one click = one step
HOLD_REPEAT = 0.1
REL_DRAG_FULL = 0.25  # fallback relative drags: M:RelativeX/Y change for the full range
WRAP_STEP = 60  # wrap tracks: a key every 60 deg (slerp exact for a fixed hinge)
TOL = 0.0007  # key interpolation limit: fitted at 3 points per segment and 400 sample vertices, 0.7 mm keeps the checked error (check_keys.py, every vertex) <= 1 mm
# Felis' own values when parked, cold and dark (port\model\state\parked_state.json, from the harness): range tracks cover them too, as X-Plane extrapolates key tables
PARKED = json.load(open(os.path.normpath(os.path.join(HERE, "..", "..", "model", "state", "parked_state.json"))))
UNLIT = {"", "sim/custom/light/no_LIT"}  # no_LIT: always 0, "objects with a LIT texture that must not glow"
PAIRED = [("cockpit_1", "C1"), ("cockpit_center_panel", "CP"), ("cockpit_eng_panel", "EP"), ("cockpit_front_panel", "FP"),
          ("cockpit_lamps", "LA"), ("cockpit_side_panel", "SP"), ("sard_panel", "SD"), ("tks_scale", "TK"),
          ("cockpit_windows", "WI")]
COMMON = [("vm15_scale", "VM"), ("cockpit_2", "C2"), ("cockpit_chairs", "CH"), ("cockpit_details", "DT"),
          ("cockpit_glass", "GL"), ("azs_panels", "AZ"), ("sard_scales", "SS")]
FILES = [(MX_STEM, FE + "tu154_cockpit.obj", "PN")] + \
        [(s, FE + "objects\\" + s + ".obj", a) for s, a in COMMON] + \
        [(s, FE + "objects\\" + s + ".obj", a) for s, a in PAIRED] + \
        [(s + "_RUS", FE + "objects\\" + s + "_RUS.obj", a + "R") for s, a in PAIRED]
CABIN = [("salon", "SA"), ("salon2", "S2"), ("salon_floor", "SF")]
FILES += [(s, FE + "objects\\" + s + ".obj", a) for s, a in CABIN]
TWIN_AB = {a: a + "R" for _, a in PAIRED}  # ENG file code -> RUS file code (same blocks, same geometry)
FMC_DROPPED = re.compile(r"^$a")  # never matches
CAPTURE_KEYS = re.compile(r"^$a")
MCP_ACCEL = set()
VS_KNOB = None
ROTARY_ACCEL_WINDOW, ROTARY_ACCEL_MAX = 0.2, 4
WHEEL_ACCEL = ""
LINKS = {}
RT_LVARS, CMDX = set(), {}  # the Tu runtime bridge has no export lists yet
RT_SOURCE = "none (Tu runtime bridge not built yet)"
def mcp_unit(d1, cur):
    return None
def mcp_round(d1):
    return ""
# names
def lname(name):
    m = re.match(r"^(.*)\[(\d+)\]$", name)
    base = re.sub(r"[^A-Za-z0-9_]", "_", m.group(1) if m else name)
    return base + "_" + m.group(2) if m else base
def lvar_of(dref):
    # runtime L:1 mirror of a Felis dataref: sim/custom/<x> -> TU_<x>, other sim/<x> -> XP_<x
    if dref.startswith("sim/custom/"):
        return "L:1:TU_" + lname(dref[len("sim/custom/"):])
    return "L:1:XP_" + lname(re.sub(r"^sim/", "", dref))
def short(dref):
    return lname(dref[len("sim/custom/"):] if dref.startswith("sim/custom/") else re.sub(r"^sim/", "XP/", dref))
def clip(name, maxlen=MAXLEN):
    if len(name) <= maxlen:
        return name
    return name[:maxlen - 5] + "_" + hashlib.md5(name.encode()).hexdigest()[:4]
def g(x):
    # compact number for RPN / XML
    if x is None:
        return "0"
    if abs(x - round(x)) < 1e-9:
        return str(int(round(x)))
    return ("%.6f" % x).rstrip("0").rstrip(".")
def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
def cmd_vars(cmd):
    # command variables: once counter TU_CMD_<name> (+1 per run), press counter TU_CMDH_<name> (+1 on press, +1 on release, odd = held); <name> = command path, sim/custom/ and sim/ dropped
    base = lname(re.sub(r"^sim/(custom/)?", "", cmd))
    return "L:1:TU_CMD_" + base, "L:1:TU_CMDH_" + base, False
# RPN pieces
def V(lv):
    return f"({lv}, number)"
def SET(lv):
    return f"(>{lv}, number)"
def ev(name):
    return f"(M:Event) '{name}' scmi 0 =="
PRESS = f"{ev('LeftSingle')} {ev('Lock')} or"
RELEASE = f"{ev('LeftRelease')} {ev('Unlock')} or {ev('Leave')} or"
RELEASE_DRAG = f"{ev('LeftRelease')} {ev('Unlock')} or"
def held(lv):
    # TU_CMDH_* press counter: 1 if odd
    return f"{V(lv)} {V(lv)} 2 / flr 2 * -"
def hold_press(lv):
    # press: +1 only from an even (released) count, so press/release parity cannot drift
    return f"{held(lv)} 0.5 < if{{ {V(lv)} 1 + {SET(lv)} }}"
def hold_release(lv):
    # release: +1 only from an odd (held) count
    return f"{held(lv)} 0.5 > if{{ {V(lv)} 1 + {SET(lv)} }}"
def near(lv, x):
    return f"{V(lv)} {g(x)} - abs {g(max(1.0, abs(x)) * EPS_REL)} <"
def clamp(lo, hi):
    return f"{g(lo)} max {g(hi)} min"
def in_range(e, v1, v2):
    lo = v1 - max(1.0, abs(v1)) * EPS_REL
    hi = v2 + max(1.0, abs(v2)) * EPS_REL
    return f"{e} {g(lo)} >= {e} {g(hi)} <= and"
# Lock interaction model (MouseRect IMDrag instances)
# A mouse rect with only an IMDefault instance uses it in BOTH interaction models (SDK animation-xml-properties
THR_SW = "(M:InputType) 1 == if{ 0.05 } els{ 0.001 }"
THR_KNOB = "(M:InputType) 1 == if{ 0.2 } els{ 0.01 }"
THR_KNOB_CONT = "(M:InputType) 1 == if{ 0.00025 } els{ 0.01 }"  # continuous knobs: pad 0.00025 at DragScalar 0.0001
LOCK_REARM = "(M:InputType) 1 == if{ 0.05 } els{ 0.10 }"
SELECTOR_MAX = 12  # rotaries with at most this many positions step like switches, more turn like knobs
RECT_CLASS = {
    "oneshot":      dict(lock=False, scalar=0.025, anim_lag=True),  # 2-position toggles, buttons, radios, commands, guards
    "step":         dict(lock=True, scalar=0.025, anim_lag=True),  # multi-position switches and selectors (drag steps)
    "knob_detent":  dict(lock=True, scalar=0.025, anim_lag=False),  # command knobs (a command per detent, radio knobs)
    "knob":         dict(lock=True, scalar=0.0001, anim_lag=False),  # continuous knobs (rheostats, bugs, trims)
    "lever":        dict(lock=True, scalar=0.0001, anim_lag=False),
    "lever_detent": dict(lock=True, scalar=0.025, anim_lag=False),  # flap and gear levers
    "slider":       dict(lock=True, scalar=0.0001, anim_lag=False),
    "yoke":         dict(lock=True, scalar=0.025, anim_lag=False),
}
LEVER_DETENT = {"sim/cockpit2/controls/flap_ratio"}
DRAG_UP_DREFS = re.compile(r"^sim/cockpit2/engine/actuators/mixture_ratio\[\d\]$")
# Switch travel animation: Lag 400 on 100 frames per position -> 0.25 s per position step.
THROW_S = 0.25  # s per position step
MAX_SWEEP_S = 3.0  # longest end-to-end sweep; caps odd tiny steps
GAUGE_FILES = set()  # Tu: gauges share cockpit_1 with the switches; the dataref name rule below decides
DISPLAY_WORD = re.compile(r"needle|drum|digit|flag|pointer|tape|card|disp|(?<![a-z])ind(icator)?(?![a-z])", re.I)  # in a dataref name ...
CONTROL_WORD = re.compile(r"_sel|_sw|but|button|knob|switch|lever|cap\b|cover|guard|rotary|toggle|lights", re.I)  # ... unless a control
WIN_TOL = 0.001  # deg: a wrap window may touch 0 / 360 by float noise
# Wrap tracks whose switch positions straddle the 0/360 seam (3-position switches -1 / 0 / +1 at the import pose 0) cannot get a seam-free window.
LAG_WRAP_SEAM = False
# Wrap tracks whose switch positions fit in 0..360 get a seam-free window (Wrap False) and lag: no wrap is involved, so the lag runs straight whatever MSFS does on Wrap True.
LAG_WRAP_WINDOW = True
# Spring-loaded up positions the wheel may enter: WheelUp / WheelDown step into START and hold until cond holds for min_s (or at most max_s), then the 30 Hz Update returns the switch to rest.
SPRING_HOLD = {}
# Right / middle click = the push of Felis' "knob + push" controls (Right = push hot spot on right/only, middle = left).
PUSH_FLAGS = "RightSingle+RightRelease+MiddleSingle+MiddleRelease+Leave"
def lock_step_code(axis, up, dn, wheel_up, wheel_dn, release, guard, gate=None):
    rel = f"(M:Relative{axis})"
    pre = at = ""
    if gate:
        lv, spu = gate
        pre = f"{V(lv)} sp7 "
        at = f" (E:SIMULATION TIME, seconds) {V(lv)} l7 - abs {g(spu)} * + (>O:CK_AT)"
    parts = []
    if release:
        parts.append(f"{ev('Unlock')} if{{ {release} quit }}")
    if guard:
        parts.append(guard)
    parts.append(f"{ev('Lock')} if{{ {rel} (>O:CK_M0) 0 (>O:CK_LK) quit }}")
    if wheel_up:
        parts.append(f"{ev('WheelUp')} if{{ {pre}{wheel_up}{at} quit }}")
    if wheel_dn:
        parts.append(f"{ev('WheelDown')} if{{ {pre}{wheel_dn}{at} quit }}")
    wait = "(O:CK_AT) (E:SIMULATION TIME, seconds) > if{ quit } " if gate else ""
    parts.append(f"{ev('LeftDrag')} if{{ (O:CK_RT) (E:SIMULATION TIME, seconds) < if{{ 0 (>O:CK_LK) }} "
                 f"(E:SIMULATION TIME, seconds) {LOCK_REARM} + (>O:CK_RT) (O:CK_LK) if{{ {rel} (>O:CK_M0) quit }} "
                 f"{rel} (O:CK_M0) - s0 abs {THR_SW} > if{{ {wait}{pre}1 (>O:CK_LK) {rel} (>O:CK_M0) l0 0 > if{{ {up} }} els{{ {dn} }}{at} }} quit }}")
    return " ".join(parts)
def lock_tri_code(act, wheel_up, wheel_dn, release, guard):
    parts = []
    if release:
        parts.append(f"{ev('Unlock')} if{{ {release} quit }}")
    if guard:
        parts.append(guard)
    parts.append(f"{ev('Lock')} if{{ (M:RelativeX) (>O:CK_M0) (M:RelativeY) (>O:CK_M1) 0 (>O:CK_LK) quit }}")
    if wheel_up:
        parts.append(f"{ev('WheelUp')} if{{ {wheel_up} quit }}")
    if wheel_dn:
        parts.append(f"{ev('WheelDown')} if{{ {wheel_dn} quit }}")
    parts.append(f"{ev('LeftDrag')} if{{ (O:CK_RT) (E:SIMULATION TIME, seconds) < if{{ 0 (>O:CK_LK) }} "
                 f"(E:SIMULATION TIME, seconds) {LOCK_REARM} + (>O:CK_RT) "
                 f"(O:CK_LK) if{{ (M:RelativeX) (>O:CK_M0) (M:RelativeY) (>O:CK_M1) quit }} "
                 f"(M:RelativeX) (O:CK_M0) - s0 (M:RelativeY) (O:CK_M1) - s1 "
                 f"l0 abs l1 abs max {THR_SW} > if{{ 1 (>O:CK_LK) (M:RelativeX) (>O:CK_M0) (M:RelativeY) (>O:CK_M1) "
                 f"l1 abs l0 abs > if{{ l1 0 > if{{ {act['up']} }} els{{ {act['down']} }} }} "
                 f"els{{ l0 0 > if{{ {act['right']} }} els{{ {act['left']} }} }} }} quit }}")
    return " ".join(parts)
def push_code(push):
    # right / middle button = a push hot spot of the same control (rp/mp press code, rr/mr release code): press on Single, release on Release, Leave or Unlock (O:CK_RB = the button held: 1 right, 2 middle).
    rp, mp, rr, mr = push
    rel = (f"{ev('RightRelease')} {ev('MiddleRelease')} or {ev('Leave')} or {ev('Unlock')} or if{{ (O:CK_RB) 1 == if{{ {rr} }} "
           f"(O:CK_RB) 2 == if{{ {mr} }} 0 (>O:CK_RB) quit }}")
    prs = (f"{ev('RightSingle')} if{{ (O:CK_RB) 0 == if{{ 1 (>O:CK_RB) {rp} }} quit }} "
           f"{ev('MiddleSingle')} if{{ (O:CK_RB) 0 == if{{ 2 (>O:CK_RB) {mp} }} quit }}")
    return rel, prs
def lock_knob_code(inc, dec, wheel_inc, wheel_dec, guard, thr=THR_KNOB, push=None):
    # a step per thr of horizontal travel (right = inc), one step per drag event, the reference follows
    parts = []
    if push:
        p_rel, p_prs = push_code(push)
        parts.append(p_rel)
    if guard:
        parts.append(guard)
    if push:
        parts.append(p_prs)
    parts.append(f"{ev('Lock')} if{{ (M:RelativeX) (>O:CK_M0) quit }}")
    if wheel_inc:
        parts.append(f"{ev('WheelUp')} if{{ {wheel_inc} quit }}")
        parts.append(f"{ev('WheelDown')} if{{ {wheel_dec} quit }}")
    parts.append(f"{ev('LeftDrag')} if{{ (M:RelativeX) (O:CK_M0) - s0 abs {thr} s1 > if{{ l0 0 > if{{ {inc} (O:CK_M0) l1 + (>O:CK_M0) }} "
                 f"els{{ {dec} (O:CK_M0) l1 - (>O:CK_M0) }} }} quit }}")
    return " ".join(parts)
def lock_click_code(press, wheel_up, wheel_dn, guard):
    parts = [guard] if guard else []
    parts.append(f"{ev('Lock')} if{{ {press} quit }}")
    if wheel_up:
        parts.append(f"{ev('WheelUp')} if{{ {wheel_up} quit }}")
        parts.append(f"{ev('WheelDown')} if{{ {wheel_dn} quit }}")
    return " ".join(parts)
WORD_STOP = {"sim", "command", "cockpit", "ck", "panel", "sw", "switch", "knob", "button", "but", "rotary", "set", "lever", "anim",
             "vis", "ap", "cw", "ccw", "the", "of", "on", "off", "up", "down", "dn", "toggle", "ratio", "both", "all", "main"}
def words(s):
    # function words of a dataref/command/node name for the Lock highlight match (no unit numbers, no generic words)
    out = set()
    for t in re.split(r"[^a-z0-9]+", (s or "").lower()):
        if not t or re.search(r"\d", t) or t in WORD_STOP or (len(t) == 1 and t not in ("l", "r")):
            continue
        t = {"l": "left", "r": "right"}.get(t, t)
        if len(t) > 3 and t.endswith("s"):
            t = t[:-1]
        t = {"speedbrake": "spoiler"}.get(t, t)
        out.add(t)
    return out
def drag_steps(axis, moves, t0=0.016):
    # test helper: Lock at 0, then LeftDrag events at the given positions along axis (dt per event)
    out = [["Lock", 0.0, 0.0, 0.0]]
    for p, dt in moves:
        out.append(["LeftDrag", p if axis == "X" else 0.0, p if axis == "Y" else 0.0, dt])
    return out
def knob_params(m):
    # (lo, hi, click, hold, npos) of an axis / delta / wrap manipulator, as the mouse code uses them
    if m["type"] in ("delta", "wrap"):
        lo, hi, click, hold = m["v1"], m["v2"], m["down"], m["hold"]
    else:
        lo, hi, click, hold = min(m["v1"], m["v2"]), max(m["v1"], m["v2"]), m["click"], m["hold"]
    ck = abs(click) if click else 0
    return lo, hi, click, hold, (int(round((hi - lo) / ck)) + 1 if ck else 0)
def click_writes(m):
    # [(dataref, positions, smallest step or 0, discrete?)] that a click on this manipulator writes
    ty, d1, d2 = m["type"], m.get("dref1") or "", m.get("dref2") or ""
    if str(d2).lower() == "none":
        d2 = ""
    if (m.get("cmd1") and FMC_DROPPED.match(m["cmd1"])) or CAPTURE_KEYS.search(d1):
        return []
    w = abs(m.get("wheel") or 0)
    if ty == "toggle":
        st = abs(m["v2"] - m["v1"])
        return [(d1, {m["v1"], m["v2"]}, min(x for x in (st, w) if x > 0) if (st or w) else 0, True)]
    if ty == "push":
        return [(d1, {m["v1"], m["v2"]}, abs(m["v1"] - m["v2"]), True)]
    if ty == "radio":
        return [(d1, {m["v1"]}, 0, True)]
    if ty in ("axis_knob", "axis_switch_up_down", "axis_switch_left_right", "delta", "wrap"):
        lo, hi, click, hold, npos = knob_params(m)
        ck = abs(click) if click else 0
        disc = (ty.startswith("axis_switch") or 2 <= npos <= SELECTOR_MAX) and not hold and ty != "wrap" and ck > 0
        pos = {min(hi, lo + i * ck) for i in range(npos)} | {hi} if disc else {lo, hi}
        return [(d1, pos, min(x for x in (ck, w) if x > 0) if disc else 0, disc)]
    if ty in ("drag_axis", "drag_rotate", "drag_axis_pix", "drag_xy"):
        return [(d, set(), 0, False) for d in (d1, d2) if d]
    return []
def switch_lag(manips, tracks, nodes):
    # per dataref: the s per value unit of its switch travel, for the datarefs that only discrete clicks write (no drag, no hold, no continuous knob) and whose tracks show no gauge part.
    wr = collections.defaultdict(list)
    for m in manips:
        for d, pos, st, disc in click_writes(m):
            wr[d].append((pos, st, disc))
    tr_of = collections.defaultdict(list)
    for k, t in tracks.items():
        tr_of[t["dataref"]].append(k)
    rep = collections.Counter()
    dref_lag, track_lag = {}, {}
    for d, ws in wr.items():
        if not tr_of.get(d):
            continue
        if not all(disc for _, _, disc in ws):
            rep["continuous (drag, hold or knob > %d positions)" % SELECTOR_MAX] += 1
            continue
        pos = sorted({round(float(x), 9) for p, _, _ in ws for x in p})
        if len(pos) < 2:
            pos = sorted(set(pos) | {0.0})
        if len(pos) < 2:
            rep["one value only"] += 1
            continue
        steps = [b - a for a, b in zip(pos, pos[1:])] + [s for _, s, _ in ws if s > 0]
        step = min(steps)
        spu = THROW_S / step
        if spu * (pos[-1] - pos[0]) > MAX_SWEEP_S:
            spu = MAX_SWEEP_S / (pos[-1] - pos[0])
            rep["sweep capped at %.1f s" % MAX_SWEEP_S] += 1
        names = [nn for k in tr_of[d] for nn in tracks[k]["nodes"]]
        if any(nodes[nn]["file"] in GAUGE_FILES for nn in names):
            rep["a track part lies in a gauge file"] += 1
            continue
        if DISPLAY_WORD.search(d) and not CONTROL_WORD.search(d):
            rep["display-like dataref name"] += 1
            continue
        tl, ok = {}, True
        lo, hi = min(pos[0], 0.0), max(pos[-1], 0.0)
        for k in tr_of[d]:
            t = tracks[k]
            if t["mode"] == "range":
                fpu = 100.0 / (t["vmax"] - t["vmin"])
                tl[k] = dict(lag=fpu / spu, window=None)
            else:
                xa, xb = sorted((t["slope"] * lo + t["offset"], t["slope"] * hi + t["offset"]))
                kk = math.ceil((-xa - WIN_TOL) / 360.0)
                if LAG_WRAP_WINDOW and xb + 360.0 * kk <= 360.0 + WIN_TOL and xb - xa <= 360.0 - 1e-6:
                    tl[k] = dict(lag=abs(t["slope"]) / spu, window=round(t["offset"] + 360.0 * kk, 6))
                elif LAG_WRAP_SEAM and all(abs(t["slope"]) * (b - a) < 170.0 for a, b in zip(pos, pos[1:])):
                    tl[k] = dict(lag=abs(t["slope"]) / spu, window=None, seam=True)
                else:
                    ok = False
                    break
        if not ok:
            rep["wrap track: positions straddle the 0/360 seam (Lag 0 kept)"] += 1
            continue
        rep["lagged"] += 1
        dref_lag[d] = dict(spu=spu, step=step, positions=pos)
        track_lag.update(tl)
    return dref_lag, track_lag, rep
# input
def load_files():
    files = collections.OrderedDict()
    for stem, path, ab in FILES:
        o = P.parse(path)
        o["stem"], o["abbr"], o["path"] = stem, ab, path
        o["imp"] = P.walk(o["blocks"])  # import pose: dataref 0, clamped tables
        files[stem] = o
    return files
def assert_structure(o):
    # X-Plane semantics the node mapping relies on (measured on Felis CE 2.0.6)
    for b in o["blocks"][1:]:
        st = P.stage_list(b)
        assert len(st) <= 1, f"{o['stem']} block {b.id}: {len(st)} keyed stages"
        seen = False
        for k, it in b.items:
            if k in ("draw", "child"):
                seen = True
            elif seen and it["k"] in ("H", "S", "RK", "TK"):
                raise AssertionError(f"{o['stem']} block {b.id}: animation command after a draw/child (line {it['line']})")
    assert all(d["enabled"] for d in o["draws"]), f"{o['stem']}: ATTR_draw_disable (hit boxes) not handled here"
def draw_points(o, d, F):
    ids = np.unique(o["IDX"][d["off"]:d["off"] + d["cnt"]])
    p = o["VT"][ids, :3]
    return (F @ np.c_[p, np.ones(len(p))].T).T[:, :3]
def acf_object_hides():
    # {object file name: hide dataref} from tu154.acf (_obja/N/_v10_att_file_stl + _obj_hide_dataref)
    att, hide = {}, {}
    with open(ACF, encoding="utf-8", errors="replace") as fh:
        for ln in fh:
            m = re.match(r"^P _obja/(\d+)/(_v10_att_file_stl|_obj_hide_dataref) (.+?)\s*$", ln)
            if m:
                (att if m.group(2) == "_v10_att_file_stl" else hide)[m.group(1)] = m.group(3).replace("\\", "/")
    return {os.path.basename(att[n]): hide[n] for n in att if n in hide and hide[n].strip()}
def _ancestors(nodes, name):
    out, p = [], nodes[name]["parent"]
    while p:
        out.append(p); p = nodes[p]["parent"]
    return out
def main():
    os.makedirs(OUT, exist_ok=True)
    files = load_files()
    for o in files.values():
        assert_structure(o)
    # manipulator ranges and drag datarefs (tu154_cockpit.obj holds every click spot)
    MX = files["tu154_cockpit"]
    # Felis turns most knobs by drag_axis with a rotate cursor and a wheel step (QFE / brightness / course knobs, 76)
    n_knob = 0
    for m in MX["manips"]:
        if m["type"] == "drag_axis" and str(m.get("cursor", "")).startswith("rotate") and m.get("wheel"):
            lo_, hi_ = min(m["v1"], m["v2"]), max(m["v1"], m["v2"])
            m.update(felis_type="drag_axis", type="delta", v1=lo_, v2=hi_, down=abs(m["wheel"]), hold=0.0)
            n_knob += 1
    print(f"drag_axis knobs (rotate cursor + wheel) -> delta knobs: {n_knob}")
    mrange = collections.defaultdict(list)
    drag_drefs = set()
    for m in MX["manips"]:
        for a, b, d in (("v1", "v2", "dref1"), ("v1min", "v1max", "dref1"), ("v2min", "v2max", "dref2")):
            dr = m.get(d)
            if dr and str(dr).lower() != "none" and m.get(a) is not None and m.get(b) is not None:
                mrange[dr] += [m[a], m[b]]
        if m["type"] in ("drag_rotate", "drag_axis", "drag_axis_pix", "drag_xy"):
            drag_drefs.add(m["dref1"])
            if m.get("dref2") and str(m["dref2"]).lower() != "none":
                drag_drefs.add(m["dref2"])
    # stages
    stages = []
    for stem, o in files.items():
        B, inf = o["blocks"], o["imp"]
        for b in B[1:]:
            st = P.stage_list(b)
            if not st:
                continue
            s = st[0]
            D, F0 = P.stage_motion(b, inf[b.id], s["idx"], s["dref"])
            cmds = [b.items[i][1] for i in s["idx"]]
            keys = sorted({kv[0] for c in cmds if c["k"] in ("RK", "TK") for kv in c["keys"]})
            probe = sorted(set(keys) | {0.0, 0.1, 0.37} | {0.5 * (a + b_) for a, b_ in zip(keys, keys[1:])})
            c = P.classify_stage(D, probe)
            rec = dict(file=stem, block=b.id, line=b.line, dref=s["dref"], idx=s["idx"], D=D, F0=F0, keys=keys, kind=c["kind"],
                       axis=c.get("axis"), pivot=c.get("pivot"), direction=c.get("direction"), linear=False)
            if c["kind"] == "hinge":
                def ang(v, a_=c["axis"], D_=D):
                    r = P.rigid_decompose(D_(v), a_)
                    return r["angle"] if r["rot"] else 0.0
                c0 = ang(0.0)
                s_ = ((ang(0.01) - c0 + 180) % 360 - 180) / 0.01
                ok = True
                for v in (-3.7, 0.5, 1.0, 2.5, 7.3, -0.25) + tuple(keys):
                    d = (ang(v) - (c0 + s_ * v)) % 360
                    if min(d, 360 - d) > 2e-3:
                        ok = False
                        break
                rec.update(linear=ok, slope=s_, offset=c0)
            stages.append(rec)
    # mode: wrap = linear hinge whose dataref no drag manipulator writes; range = the rest
    for s in stages:
        s["mode"] = "wrap" if (s["kind"] == "hinge" and s["linear"] and s["dref"] not in drag_drefs) else "range"
    vr = collections.defaultdict(set)
    for s in stages:
        if s["mode"] == "range":
            vr[s["dref"]] |= set(s["keys"]) | {0.0} | set(mrange.get(s["dref"], []))
            pv = PARKED.get(s["dref"])
            if isinstance(pv, (int, float)):
                vr[s["dref"]].add(float(pv))
    for d in vr:
        if d not in drag_drefs:
            lo, hi = min(vr[d]), max(vr[d]); sp = (hi - lo) or 1.0
            vr[d] |= {lo - sp, hi + sp}
    tracks = collections.OrderedDict()
    for s in sorted(stages, key=lambda s: (s["dref"], s["file"], s["block"])):
        if s["mode"] == "range":
            nm = clip("CK_" + short(s["dref"]))
            t = tracks.setdefault(nm, dict(track=nm, mode="range", dataref=s["dref"], lvar=lvar_of(s["dref"]),
                                           vmin=min(vr[s["dref"]]), vmax=max(vr[s["dref"]]), length=100, wrap=False, nodes=[]))
            if t["vmax"] - t["vmin"] < 1e-9:
                t["vmax"] = t["vmin"] + 1.0
            t["code"] = f"{V(t['lvar'])} {g(t['vmin'])} - {g(t['vmax'] - t['vmin'])} / 100 * 0 max 100 min"
        else:
            sig = (s["dref"], round(s["slope"], 5), round(s["offset"] % 360, 4))
            nm = next((k for k, t in tracks.items() if t.get("sig") == sig), None)
            if nm is None:
                n = 1 + sum(1 for t in tracks.values() if t["mode"] == "wrap" and t["dataref"] == s["dref"])
                nm = clip("CKW_" + short(s["dref"]) + ("" if n == 1 else f"_{n}"))
                code = f"{V(lvar_of(s['dref']))} {g(round(s['slope'], 6))} * {g(round(s['offset'] % 360, 6))} + s0 l0 360 / flr 360 * -"
                tracks[nm] = dict(track=nm, mode="wrap", dataref=s["dref"], lvar=lvar_of(s["dref"]), slope=round(s["slope"], 6),
                                  offset=round(s["offset"] % 360, 6), vmin=0, vmax=360, length=360, wrap=True, sig=sig, nodes=[], code=code)
        s["track"] = nm
    # nodes: one per animated / visibility block
    nodes = collections.OrderedDict()
    block_node = {}
    stage_of = {(s["file"], s["block"]): s for s in stages}
    def add_node(nd):
        assert nd["node"] not in nodes, nd["node"]
        assert len(nd["node"]) <= MAXLEN and re.fullmatch(r"[A-Za-z0-9_]+", nd["node"]), nd["node"]
        nd.setdefault("emissive", None)
        nodes[nd["node"]] = nd
        return nd
    for stem, o in files.items():
        ab, B, inf = o["abbr"], o["blocks"], o["imp"]
        for b in B[1:]:
            s = stage_of.get((stem, b.id))
            hs = [it for k, it in b.items if k == "cmd" and it["k"] in ("H", "S")]
            if not s and not hs:
                continue
            what = short(s["dref"]) if s else "VIS"
            name = clip(f"CK_{ab}_{what}", MAXLEN - 6) + f"_b{b.id:04d}"
            p = b.parent
            while p and (stem, p) not in block_node:
                p = B[p].parent
            nd = dict(node=name, role="anim" if s else "vis", file=stem, block=b.id, line=b.line,
                      parent=block_node.get((stem, p)) if p else None, draws=[], tris=0, stages=[], visibility=None)
            if s:
                F0 = s["F0"]
                if s["kind"] == "hinge":
                    a, pv = s["axis"], s["pivot"]
                    p0 = pv + a * np.dot(F0[:3, 3] - pv, a)
                else:
                    p0 = F0[:3, 3].copy()
            else:
                p0 = inf[b.id]["end"][:3, 3].copy()
            nd["p0_felis"] = p0
            if hs:
                parts, rules = [], []
                for it in hs:
                    parts.append((it["k"], V(lvar_of(it["dref"])), it["v1"], it["v2"], it["dref"]))
                    rules.append(f"{'hide' if it['k'] == 'H' else 'show'} {g(it['v1'])}..{g(it['v2'])} {it['dref']}")
                code = "1"
                for k_, e, v1, v2, _ in parts:  # X-Plane: the later matching hide / show wins
                    code = f"{in_range(e, v1, v2)} if{{ {0 if k_ == 'H' else 1} }} els{{ {code} }}"
                nd["visibility"] = dict(code=code, rules=rules, felis=[dict(k=k_, v1=v1, v2=v2, dref=d) for k_, _, v1, v2, d in parts])
            add_node(nd)
            block_node[(stem, b.id)] = name
            if s:
                tracks[s["track"]]["nodes"].append(name)
                nd["_stage"] = s
    # a child ANIM_show cannot re-show what an ancestor hid in MSFS (children hide with the parent): report
    show_conflicts = []
    for nd in nodes.values():
        if nd["visibility"] and any(r["k"] == "S" for r in nd["visibility"]["felis"]):
            p = nd["parent"]
            while p:
                if nodes[p]["visibility"]:
                    show_conflicts.append(nd["node"])
                    break
                p = nodes[p]["parent"]
    # draws -> nodes
    hit_nodes = collections.defaultdict(list)  # Tu: no hidden hit meshes (every hot spot is an ATTR_cockpit quad)
    lit_groups = collections.OrderedDict()
    static_lit = collections.OrderedDict()
    static_plain = collections.defaultdict(list)
    for stem, o in files.items():
        ab, B, inf = o["abbr"], o["blocks"], o["imp"]
        own = {}
        for b in B:
            bid = b.id
            while bid and (stem, bid) not in block_node:
                bid = B[bid].parent
            own[b.id] = block_node.get((stem, bid)) if bid else None
        for d in o["draws"]:
            d["owner"] = own[d["block"]]
            d["F"] = next(inf[d["block"]]["pre"][n_][0] for n_, (kind, it) in enumerate(B[d["block"]].items)
                          if kind == "draw" and it is d)
            if d["panel"]:
                d["role"] = "display"  # ATTR_cockpit: Felis' 2D panel texture (SASL gauges, click spots)
            elif d["light"] and d["light"][2] not in UNLIT:
                d["role"] = "lit"
            else:
                d["role"] = "mesh"
        for d in o["draws"]:
            if d["role"] == "display":
                pts = draw_points(o, d, d["F"])
                c = 0.5 * (pts.min(0) + pts.max(0))
                uv = o["VT"][np.unique(o["IDX"][d["off"]:d["off"] + d["cnt"]]), 6:8]
                add_node(dict(node=clip(f"CKD_{ab}_{d['line']}"), role="display", file=stem, block=d["block"], line=d["line"],
                              parent=d["owner"], draws=[d["line"]], tris=d["cnt"] // 3, stages=[], visibility=None, p0_felis=c,
                              manip=d["manip"],
                              panel_px=[int(round(uv[:, 0].min() * 2048)), int(round(uv[:, 1].min() * 2048)),
                                        int(round(uv[:, 0].max() * 2048)), int(round(uv[:, 1].max() * 2048))]))
                d["node"] = clip(f"CKD_{ab}_{d['line']}")
                nodes[d["node"]]["size_m"] = round(float(np.max(pts.max(0) - pts.min(0))), 4)
                if d["manip"] is not None:  # hot spot quad
                    o["manips"][d["manip"]].setdefault("on_display", []).append(d["node"])
            elif d["role"] == "lit":
                key = (d["owner"], d["light"][:3]) if d["owner"] else (stem, d["light"][:3])
                (lit_groups if d["owner"] else static_lit).setdefault(key, []).append(d)
            elif d["owner"]:
                d["node"] = d["owner"]
            else:
                static_plain[stem].append(d)
    # LIT: an animated / visibility node whose own draws all share one channel carries it; else one child per channel
    own_vis = collections.defaultdict(list)
    for o in files.values():
        for d in o["draws"]:
            if d["role"] in ("lit", "mesh") and d["owner"]:
                own_vis[d["owner"]].append(d)
    emissive = []
    per_owner_k = collections.Counter()
    for (owner, light), ds in lit_groups.items():
        if all(d["role"] == "lit" and d["light"][:3] == light for d in own_vis[owner]):
            for d in ds:
                d["node"] = owner
            if (owner, light) not in emissive:
                emissive.append((owner, light))
            continue
        per_owner_k[owner] += 1
        name = clip(owner, MAXLEN - 4) + f"_L{per_owner_k[owner]}"
        o = files[nodes[owner]["file"]]
        pts = np.vstack([draw_points(o, d, d["F"]) for d in ds])
        c = 0.5 * (pts.min(0) + pts.max(0))
        add_node(dict(node=name, role="lit", file=nodes[owner]["file"], block=ds[0]["block"], line=ds[0]["line"], parent=owner,
                      draws=[d["line"] for d in ds], tris=sum(d["cnt"] for d in ds) // 3, stages=[], visibility=None, p0_felis=c))
        for d in ds:
            d["node"] = name
        emissive.append((name, light))
    chan_k = collections.Counter()
    for (stem, light), ds in static_lit.items():
        o = files[stem]
        chan_k[stem] += 1
        name = clip(f"CKL_{o['abbr']}_{short(light[2])}", MAXLEN - 4) + f"_{chan_k[stem]:03d}"
        pts = np.vstack([draw_points(o, d, d["F"]) for d in ds])
        c = 0.5 * (pts.min(0) + pts.max(0))
        add_node(dict(node=name, role="lit_static", file=stem, block=0, line=ds[0]["line"], parent=None, draws=[d["line"] for d in ds],
                      tris=sum(d["cnt"] for d in ds) // 3, stages=[], visibility=None, p0_felis=c))
        for d in ds:
            d["node"] = name
        emissive.append((name, light))
    for stem, ds in static_plain.items():
        name = f"CKS_{files[stem]['abbr']}"
        add_node(dict(node=name, role="static", file=stem, block=0, line=0, parent=None, draws=[d["line"] for d in ds],
                      tris=sum(d["cnt"] for d in ds) // 3, stages=[], visibility=None, p0_felis=np.zeros(3)))
        for d in ds:
            d["node"] = name
    for o in files.values():
        for d in o["draws"]:
            nd = nodes[d["node"]]
            if nd["role"] in ("anim", "vis") and d["line"] not in nd["draws"]:
                nd["draws"].append(d["line"])
                nd["tris"] += d["cnt"] // 3
    for name in list(show_conflicts):
        par = nodes[nodes[name]["parent"]]
        pv = par["visibility"]
        if pv is None:
            continue  # already pushed down (two conflicting children)
        assert not any(d.get("node") == par["node"] for o in files.values() for d in o["draws"]), f"{par['node']} has own draws"
        assert not any(nodes[a]["visibility"] for a in _ancestors(nodes, par["node"])), f"{par['node']}: deeper conflict"
        for c in [nd for nd in nodes.values() if nd["parent"] == par["node"]]:
            cv = c["visibility"]
            if cv:
                code = pv["code"]
                for r in cv["felis"]:
                    code = f"{in_range(V(lvar_of(r['dref'])), r['v1'], r['v2'])} if{{ {0 if r['k'] == 'H' else 1} }} els{{ {code} }}"
                c["visibility"] = dict(code=code, rules=pv["rules"] + cv["rules"], felis=pv["felis"] + cv["felis"], pushed_from=par["node"])
            else:
                c["visibility"] = dict(pv, pushed_from=par["node"])
        par["visibility"] = None
    pushed = [nd["node"] for nd in nodes.values() if nd["visibility"] and nd["visibility"].get("pushed_from")]
    show_conflicts = [nd["node"] for nd in nodes.values() if nd["visibility"] and any(r["k"] == "S" for r in nd["visibility"]["felis"])
                      and any(nodes[a]["visibility"] for a in _ancestors(nodes, nd["node"]))]
    assert not show_conflicts, show_conflicts
    # keys per animated node (subtree geometry for the error test)
    children = collections.defaultdict(list)
    for nd in nodes.values():
        if nd["parent"]:
            children[nd["parent"]].append(nd["node"])
    pts_cache = {}
    def subtree_pts(name):
        if name in pts_cache:
            return pts_cache[name]
        nd = nodes[name]
        o = files[nd["file"]]
        own = [draw_points(o, d, d["F"]) for d in o["draws"] if d.get("node") == name]
        own += [sp for sp in (subtree_pts(c) for c in children[name]) if sp is not None]
        r = np.vstack(own) if own else None
        if r is not None and len(r) > 400:
            r = r[np.linspace(0, len(r) - 1, 400).astype(int)]
        pts_cache[name] = r
        return r
    worst = []
    for nd in nodes.values():
        s = nd.pop("_stage", None)
        if not s:
            continue
        t = tracks[s["track"]]
        pts = subtree_pts(nd["node"])
        p0 = nd["p0_felis"]
        if t["mode"] == "range":
            vmin, vmax = t["vmin"], t["vmax"]
            vals = {v for v in s["keys"] if vmin <= v <= vmax} | {vmin, vmax, 0.0}
            if s["kind"] == "hinge" and s["linear"] and abs(s["slope"]) * (vmax - vmin) > 90:
                n = int(math.ceil(abs(s["slope"]) * (vmax - vmin) / 90.0))  # slerp takes the short way round
                vals |= set(np.linspace(vmin, vmax, n + 1).tolist())
            keys, err = P.stage_keys(s["D"], p0, pts, sorted(vals), vmin, vmax, 100.0, TOL)
        else:
            a = s["axis"]
            Dw = lambda f, a=a, p0=p0: P.trans(p0) @ P.rotm(a, f) @ P.trans(-p0)
            keys, err = P.stage_keys(Dw, p0, pts, list(range(0, 361, WRAP_STEP)), 0.0, 360.0, 360.0, TOL)
            for v in (-37.3, -3.7, 0.0, 0.5, 1.0, 2.5, 7.3, 123.4, 1234.5):  # X-Plane pose vs wrapped track
                f = (s["slope"] * v + s["offset"]) % 360
                Dx, Dv = s["D"](v), Dw(f)
                q = pts if pts is not None else p0[None, :]
                e = float(np.abs((Dx[:3, :3] @ q.T).T + Dx[:3, 3] - ((Dv[:3, :3] @ q.T).T + Dv[:3, 3])).max())
                err = max(err, e)
        st = dict(track=s["track"], dataref=s["dref"], lvar=lvar_of(s["dref"]), kind=s["kind"], mode=t["mode"], keys=keys,
                  interp_err_m=round(err, 5), felis_keys=s["keys"], obj_line=s["line"])
        if s["kind"] == "hinge":
            st["axis"] = [round(float(x), 6) for x in P.dir_tu(s["axis"])]
            if t["mode"] == "wrap":
                st["slope_deg_per_unit"], st["offset_deg"] = round(s["slope"], 6), round(s["offset"] % 360, 6)
        elif s["kind"] in ("slide", "translate"):
            st["direction"] = [round(float(x), 6) for x in P.dir_tu(s["direction"])]
        nd["stages"].append(st)
        worst.append((err, nd["node"]))
    worst.sort(reverse=True)
    # geometry centre of every node (own + subtree vertices at the import pose): what "nearest visible part" compares
    for nd in nodes.values():
        sp = subtree_pts(nd["node"])
        nd["gc_felis"] = 0.5 * (sp.min(0) + sp.max(0)) if sp is not None else nd["p0_felis"]
        nd["ext_felis"] = float(np.max(sp.max(0) - sp.min(0))) if sp is not None else 9.0
        nd["bb_felis"] = (sp.min(0), sp.max(0)) if sp is not None else None
    # Lock model highlight fallback: small visible parts (anim / vis nodes of the visible files, < 25 cm) for hot spots whose dataref or command animates nothing (radio knobs, reverse levers, test buttons)
    small_vis = [(nn, nd["bb_felis"], nd["ext_felis"]) for nn, nd in nodes.items()
                 if nd["role"] in ("anim", "vis") and nd["file"] != MX_STEM and nd["ext_felis"] < 0.25 and nd["bb_felis"] is not None]
    # effective visibility (for click guards)
    def vis_chain(name):
        codes = []
        while name:
            if nodes[name]["visibility"]:
                codes.append(nodes[name]["visibility"]["code"])
            name = nodes[name]["parent"]
        return codes
    # switch travel: Animation Lag on the tracks of click-written switches
    dref_lag, track_lag, lag_rep = switch_lag(MX["manips"], tracks, nodes)
    for k, tl in track_lag.items():
        t = tracks[k]
        t["lag"] = round(tl["lag"], 1)  # frames per second; 0.1 is < 0.1 % of a step's 0.25 s
        t["switch_positions"] = dref_lag[t["dataref"]]["positions"]
        if tl.get("seam"):
            t["lag_seam"] = True  # LAG_WRAP_SEAM: Wrap True kept, MSFS must take the short way round
        if tl["window"] is not None:
            t["xml_wrap"] = False
            t["window_offset"] = tl["window"]
            t["code"] = (f"{V(t['lvar'])} {g(t['slope'])} * {g(tl['window'])} + s0 l0 {g(-WIN_TOL)} >= l0 {g(360 + WIN_TOL)} <= and "
                         f"if{{ l0 0 max 360 min }} els{{ l0 l0 360 / flr 360 * - }}")
    lag_rep["tracks lagged (range / wrap made seam-free)"] = f"{sum(1 for k in track_lag if tracks[k]['mode'] == 'range')} / " \
                                                             f"{sum(1 for k in track_lag if tracks[k]['mode'] == 'wrap')}"
    print("switch travel (datarefs written by clicks):", dict(lag_rep))
    gate_of = lambda d: (lvar_of(d), dref_lag[d]["spu"]) if d in dref_lag else None
    # Felis' "knob + push" controls: a push hot spot on the dataref of a knob hot spot
    push_of = collections.defaultdict(list)
    for m in MX["manips"]:
        if m["type"] == "push" and m.get("dref1"):
            push_of[m["dref1"]].append(m)
    cmd_pair = command_pairs(MX["manips"])
    anim_by_dref = collections.defaultdict(list)  # dataref -> animated node names (any file)
    for nd in nodes.values():
        for st in nd["stages"]:
            anim_by_dref[st["dataref"]].append(nd["node"])
    controls, comps, hold_count = [], [], 0
    xml_mouse = []
    tests = []
    dir_halves = []  # X-Plane switch halves (toggle/push with an up/down/left/right cursor): Lock model per switch
    # Wheel direction of levers and sliders: wheel up moves the handle physically forward / up (matching mouse drag up).
    lever_sign = {}
    drag_dir = {}
    man_by_id = {m["id"]: m for m in MX["manips"]}
    lv_rng = {}
    for m in MX["manips"]:
        if m["type"] in ("drag_rotate", "drag_axis", "drag_axis_pix") and m.get("dref1"):
            lo_, hi_ = (m["v1min"], m["v1max"]) if m["type"] == "drag_rotate" else (m["v1"], m["v2"])
            lv_rng[m["id"]] = (m["dref1"], min(lo_, hi_), max(lo_, hi_))
    if lv_rng:
        st_lo = {d: lo_ for d, lo_, hi_ in lv_rng.values()}
        st_hi = {d: hi_ for d, lo_, hi_ in lv_rng.values()}
        B = MX["blocks"]
        w_lo, w_hi = P.walk(B, st_lo, extrapolate=True), P.walk(B, st_hi, extrapolate=True)
        for d in MX["draws"]:
            if d["manip"] not in lv_rng:
                continue
            for n_, (kind_, it) in enumerate(B[d["block"]].items):
                if kind_ == "draw" and it is d:
                    ids = np.unique(MX["IDX"][d["off"]:d["off"] + d["cnt"]])
                    p = np.c_[MX["VT"][ids, :3], np.ones(len(ids))]
                    a_ = (w_lo[d["block"]]["pre"][n_][0] @ p.T).T[:, :3].mean(0)
                    b_ = (w_hi[d["block"]]["pre"][n_][0] @ p.T).T[:, :3].mean(0)
                    dd = b_ - a_
                    score = dd[1] - dd[2] + dd[0]
                    lever_sign.setdefault(d["manip"], []).append(score)
                    mm = man_by_id[d["manip"]]
                    if mm["type"] == "drag_axis" and d["manip"] not in drag_dir:
                        w = w_lo[d["block"]]["pre"][n_][0][:3, :3] @ np.array([mm["dx"], mm["dy"], mm["dz"]], float)
                        w = w / (np.linalg.norm(w) or 1.0)
                        sv = 1.0 if mm["v2"] >= mm["v1"] else -1.0
                        drag_dir[d["manip"]] = (sv * (w[1] - w[2]), sv * w[0])  # (value change per mouse up, per mouse right)
                    break
        lever_sign = {k: (1 if sum(v) >= -0.002 else -1) for k, v in lever_sign.items()}
        for k, (sy, sx) in drag_dir.items():
            if abs(sy) >= 0.3 and abs(sy) >= abs(sx):
                lever_sign[k] = 1 if sy > 0 else -1
        print(f"lever wheel direction: {sum(1 for v in lever_sign.values() if v > 0)} levers/sliders wheel up = value up, "
              f"{sum(1 for v in lever_sign.values() if v < 0)} wheel up = value down; "
              f"{sum(1 for k in drag_dir if k in lv_rng)} drag axes read")
    knob_sense = {}
    cab = np.mean([nd["p0_felis"] for nd in nodes.values() if nd.get("p0_felis") is not None], axis=0)
    node_at = {(nd["file"], nd["block"]): np.asarray(nd["gc_felis"], float) for nd in nodes.values()
               if nd.get("role") == "anim" and nd.get("gc_felis") is not None}
    hinge_of = collections.defaultdict(list)
    for s in stages:
        if s["kind"] == "hinge" and s.get("axis") is not None:
            hinge_of[s["dref"]].append(s)
    for m in MX["manips"]:
        if m["type"] not in ("delta", "wrap", "axis_knob", "axis_switch_left_right", "drag_axis", "drag_axis_pix") or not m.get("dref1"):
            continue
        hit = hit_nodes[m["id"]] or [n for n in m.get("on_display", []) if n in nodes]
        if not hit:
            continue
        c0 = nodes[hit[0]]["gc_felis"]
        # the hinge's part nearest the hot spot (a stage's pivot is any point of its axis, not the part)
        cand = sorted((float(np.linalg.norm(node_at[(s["file"], s["block"])] - c0)), i, s)
                      for i, s in enumerate(hinge_of.get(m["dref1"], [])) if (s["file"], s["block"]) in node_at)
        if not cand or cand[0][0] > 0.10:
            continue
        s = cand[0][2]
        a = np.asarray(s["axis"], float); a = a / (np.linalg.norm(a) or 1.0)
        to_cab = cab - node_at[(s["file"], s["block"])]; to_cab = to_cab / (np.linalg.norm(to_cab) or 1.0)
        if abs(float(a @ to_cab)) < 0.3:
            continue
        if m["type"].startswith("drag_axis"):
            if m.get("cursor") == "up_down":  # thumbwheels (MSRP): wheel up = drag up, the lever rule
                continue
            r_ = node_at[(s["file"], s["block"])] - np.asarray(s.get("pivot") if s.get("pivot") is not None else node_at[(s["file"], s["block"])], float)
            if float(np.linalg.norm(r_ - (r_ @ a) * a)) > 0.03:
                continue
        lo_, hi_ = (m["v1"], m["v2"]) if m["type"] in ("delta", "wrap") else (min(m["v1"], m["v2"]), max(m["v1"], m["v2"]))
        v0 = lo_ + 0.4 * (hi_ - lo_); dv = 0.001 * ((hi_ - lo_) or 1.0)
        def ang(v, s_=s, a_=a):
            r = P.rigid_decompose(s_["D"](v), a_)
            return r["angle"] if r["rot"] else 0.0
        da = (ang(v0 + dv) - ang(v0) + 180) % 360 - 180
        if abs(da) < 1e-6:
            continue
        # right-hand rotation about a is counter-clockwise seen from where a points: seen from the cabin side
        knob_sense[m["id"]] = -1 if da * float(a @ to_cab) > 0 else 1
    # X-Plane's split knobs (two delta halves, cursor rotate_*_left / _right): the right half turns clockwise, so its step sign is the clockwise sense.
    n_cur = 0
    for m in MX["manips"]:
        cur = m.get("cursor") or ""
        if m["type"] == "delta" and m["id"] not in knob_sense and m.get("down") and re.search(r"rotate.*_(left|right)$", cur):
            sib = [x for x in MX["manips"] if x["type"] == "delta" and x.get("dref1") == m.get("dref1") and x["id"] != m["id"]
                   and x["id"] in knob_sense]
            if sib:
                knob_sense[m["id"]] = knob_sense[sib[0]["id"]]
            else:
                knob_sense[m["id"]] = (1 if m["down"] > 0 else -1) * (1 if cur.endswith("_right") else -1)
                n_cur += 1
    print("drag-axis knobs (wheel by the knob rule):", sorted((m["line"], m["dref1"], knob_sense[m["id"]]) for m in MX["manips"]
          if m["type"].startswith("drag_axis") and m["id"] in knob_sense))
    print(f"knob turn sense: {sum(1 for v in knob_sense.values() if v > 0)} value up = clockwise, "
          f"{sum(1 for v in knob_sense.values() if v < 0)} value up = counter-clockwise; {n_cur} from the X-Plane cursor only")
    for m in MX["manips"]:
        names = hit_nodes[m["id"]] or [n for n in m.get("on_display", []) if n in nodes]
        ty = m["type"]
        d1 = m.get("dref1") or ""
        d2 = m.get("dref2") or ""
        if str(d2).lower() == "none":
            d2 = ""
        cmd1, cmd2 = m.get("cmd1") or "", m.get("cmd2") or ""
        status, why = "mapped", ""
        if cmd1 and FMC_DROPPED.match(cmd1):
            status, why = "excluded", "X-Plane FMS CDU key: excluded"
        elif CAPTURE_KEYS.search(d1):
            status, why = "excluded", "CDU keyboard capture: excluded"
        elif not names:
            # Felis sets the manipulator, then a child block sets its own before any TRIS
            status, why = "excluded", "no TRIS drawn with this manipulator in X-Plane (dead hot spot)"
        hc = names[0] if names else None
        c0 = nodes[hc]["p0_felis"] if hc else np.zeros(3)
        # visible counterpart for the highlight: nearest node animated by the same dataref (other files first)
        hl_drefs = [d1] if d1 else []
        if not hl_drefs and cmd1:
            key = cmd1 + ((" | " + cmd2) if cmd2 else "")
            guess = (LINKS.get(key) or {}).get("visual_guess", "")
            hl_drefs = guess.split()
        cand = []
        for dr in hl_drefs:
            for nn in anim_by_dref.get(dr, []):
                if nodes[nn]["file"] == MX_STEM:
                    continue
                cand.append((float(np.linalg.norm(nodes[nn]["gc_felis"] - c0)), nn))
        cand.sort()
        highlight = cand[0][1] if cand and cand[0][0] < 0.30 else None
        if highlight is None and hc:
            # the smallest visible part whose box (+1 cm) holds the hit box centre: the knob or lever under the hot spot; a mere neighbour (the next switch, a gauge needle) does not hold it.
            c1, e1 = nodes[hc]["gc_felis"], max(nodes[hc]["ext_felis"], 0.005)
            want = words(d1 or cmd1)
            geo = sorted((-len(want & words(nn)), abs(math.log(ext / e1)), nn) for nn, (lo_, hi_), ext in small_vis
                         if np.all(c1 >= lo_ - 0.01) and np.all(c1 <= hi_ + 0.01) and 0.2 * e1 <= ext <= 4 * e1
                         and not re.search(r"ghost|letters|digits|needle", nn, re.I))
            if geo and geo[0][0] < 0:
                highlight = geo[0][2]
        guards = vis_chain(names[0]) if names else []
        guard = " ".join(f"{c} ! if{{ quit }}" for c in guards)
        kind, code, flags, cursor, drag, update = None, None, None, None, None, None
        lvars_w = []
        wheel = m.get("wheel")
        lv1 = lvar_of(d1) if d1 else None
        lv2 = lvar_of(d2) if d2 else None
        tv = []  # test vectors
        if status == "mapped":
            if ty == "toggle":
                kind = "toggle"
                v1, v2 = m["v1"], m["v2"]
                press = f"{near(lv1, v1)} if{{ {g(v2)} }} els{{ {g(v1)} }} {SET(lv1)}"
                lo, hi = min(v1, v2), max(v1, v2)
                wu = f"{V(lv1)} {g(wheel)} + {clamp(lo, hi)} {SET(lv1)}" if wheel else None
                wd = f"{V(lv1)} {g(wheel)} - {clamp(lo, hi)} {SET(lv1)}" if wheel else None
                code = dict(press=press, wheelup=wu, wheeldown=wd)
                lvars_w = [lv1]
                for start in sorted({v1, v2, 0.0, lo - 1, hi + 0.5}):
                    exp = v2 if abs(start - v1) < max(1, abs(v1)) * EPS_REL else v1
                    tv.append(dict(set={lv1: start}, events=["LeftSingle", "LeftRelease"], expect={lv1: exp}))
                if wheel:
                    tv.append(dict(set={lv1: lo}, events=["WheelUp"], expect={lv1: min(hi, lo + wheel)}))
                    tv.append(dict(set={lv1: hi}, events=["WheelUp"], expect={lv1: hi}))
            elif ty == "push":
                kind = "push"
                code = dict(press=f"{g(m['v1'])} {SET(lv1)}", release=f"{g(m['v2'])} {SET(lv1)}")
                lvars_w = [lv1]
                tv.append(dict(set={lv1: 7.5}, events=["LeftSingle"], expect={lv1: m["v1"]}))
                tv.append(dict(set={lv1: 7.5}, events=["LeftSingle", "Lock", "Unlock", "LeftRelease"], expect={lv1: m["v2"]}))
                tv.append(dict(set={lv1: 7.5}, events=["Lock", "Leave"], expect={lv1: m["v2"]}))
            elif ty == "radio":
                kind = "radio"
                code = dict(press=f"{g(m['v1'])} {SET(lv1)}")
                lvars_w = [lv1]
                tv.append(dict(set={lv1: -9}, events=["LeftSingle"], expect={lv1: m["v1"]}))
            elif ty in ("axis_knob", "axis_switch_up_down", "axis_switch_left_right", "delta", "wrap"):
                kind = {"axis_knob": "knob", "axis_switch_up_down": "switch_ud", "axis_switch_left_right": "switch_lr"}.get(ty, ty)
                if ty in ("delta", "wrap"):
                    lo, hi, click, hold = m["v1"], m["v2"], m["down"], m["hold"]
                else:
                    lo, hi, click, hold = min(m["v1"], m["v2"]), max(m["v1"], m["v2"]), m["click"], m["hold"]
                rel = "(M:RelativeY)" if ty == "axis_switch_up_down" else "(M:RelativeX)"
                step = wheel if wheel else click
                ksg = knob_sense.get(m["id"])
                if ksg:
                    step, click, hold = abs(step) * ksg, abs(click) * ksg, abs(hold) * ksg
                lim = clamp(lo, hi)
                press = f"{rel} 0 > if{{ {V(lv1)} {g(click)} + {g(hold)} }} els{{ {V(lv1)} {g(click)} - {g(-hold)} }} (>O:CK_HOLD) {lim} {SET(lv1)}"
                if hold:
                    press += f" (E:SIMULATION TIME, seconds) {g(HOLD_DELAY)} + (>O:CK_T)"
                if d1 in MCP_ACCEL:  # rotary acceleration rule (MCP_ACCEL above)
                    sgn = 1 if step > 0 else -1  # the knob's own sense (the V/S wheel is reversed)
                    unit = mcp_unit(d1, V(lv1)) or g(abs(step))
                    rnd = mcp_round(d1)
                    press = (f"{rel} 0 > if{{ {g(sgn)} }} els{{ {g(-sgn)} }} (>O:CK_HOLD) "
                             f"{V(lv1)} {unit} (O:CK_HOLD) * +{rnd} {lim} {SET(lv1)} "
                             f"(E:SIMULATION TIME, seconds) d (>O:CK_T0) {g(HOLD_DELAY)} + (>O:CK_T)")
                    code = dict(press=press, release="0 (>O:CK_HOLD)",
                                wheelup=f"{WHEEL_ACCEL} {V(lv1)} {unit} l7 * {g(sgn)} * +{rnd} {lim} {SET(lv1)}",
                                wheeldown=f"{WHEEL_ACCEL} {V(lv1)} {unit} l7 * {g(sgn)} * -{rnd} {lim} {SET(lv1)}")
                    hold_count += 1
                    update = (f"(O:CK_HOLD) 0 == if{{ quit }} (E:SIMULATION TIME, seconds) s0 (O:CK_T) < if{{ quit }} "
                              f"(O:CK_T) {g(HOLD_REPEAT)} + (>O:CK_T) l0 (O:CK_T0) - 1.4 * flr 1 max {ROTARY_ACCEL_MAX} min s1 p "
                              f"{V(lv1)} {unit} l1 * (O:CK_HOLD) * +{rnd} {lim} {SET(lv1)}")
                else:
                    code = dict(press=press, release="0 (>O:CK_HOLD)" if hold else None,
                                wheelup=f"{V(lv1)} {g(step)} + {lim} {SET(lv1)}", wheeldown=f"{V(lv1)} {g(step)} - {lim} {SET(lv1)}")
                    if hold:
                        hold_count += 1
                        update = (f"(O:CK_HOLD) 0 == if{{ quit }} (E:SIMULATION TIME, seconds) s0 (O:CK_T) - s1 0 <= if{{ quit }} l0 (>O:CK_T) "
                                  f"{V(lv1)} (O:CK_HOLD) l1 * + {lim} {SET(lv1)}")
                lvars_w = [lv1]
                mid = lo + (hi - lo) * 0.37
                if d1 != VS_KNOB:
                    tv.append(dict(set={lv1: mid}, rel=(0.3, 0.3), events=["LeftSingle", "LeftRelease"], expect={lv1: min(hi, max(lo, mid + click))}))
                    tv.append(dict(set={lv1: mid}, rel=(-0.3, -0.3), events=["LeftSingle", "LeftRelease"], expect={lv1: min(hi, max(lo, mid - click))}))
                    tv.append(dict(set={lv1: hi}, rel=(0.3, 0.3), events=["LeftSingle", "LeftRelease"], expect={lv1: min(hi, max(lo, hi + click))}))
                if d1 in MCP_ACCEL:
                    u = (0.05 if abs(mid) < 0.999 else 0.1) if d1 == VS_KNOB else abs(step)
                    rd_ = (lambda x: math.floor(x * 20 + 0.5) / 20) if d1 == VS_KNOB else (lambda x: x)
                    sg = 1 if step > 0 else -1
                    tv.append(dict(set={lv1: mid}, events=["WheelUp"], expect={lv1: min(hi, max(lo, rd_(mid + u * sg)))}, tol=1e-6))
                    tv.append(dict(set={lv1: mid}, events=["WheelDown"], expect={lv1: min(hi, max(lo, rd_(mid - u * sg)))}, tol=1e-6))
                    # a short click (released before HOLD_DELAY) is exactly one unit
                    tv.append(dict(set={lv1: mid}, rel=(0.3, 0.3), events=["LeftSingle", "@update:0.3", "LeftRelease", "@update:0.5"],
                                   expect={lv1: min(hi, max(lo, rd_(mid + u * sg)))}, tol=1e-6))
                elif True:
                    tv.append(dict(set={lv1: mid}, events=["WheelUp"], expect={lv1: min(hi, max(lo, mid + step))}))
                    tv.append(dict(set={lv1: mid}, events=["WheelDown"], expect={lv1: min(hi, max(lo, mid - step))}))
                if hold and d1 not in MCP_ACCEL:
                    # hold-to-repeat starts HOLD_DELAY after the press: a click shorter than that is exactly one step
                    tv.append(dict(set={lv1: mid}, rel=(0.3, 0.3), events=["LeftSingle", "@update:0.5", "LeftRelease", "@update:0.5"],
                                   expect={lv1: min(hi, max(lo, mid + click + hold * max(0.0, 0.5 - HOLD_DELAY)))}, tol=abs(hold) * 0.02 + 1e-6))
                    tv.append(dict(set={lv1: mid}, rel=(0.3, 0.3), events=["LeftSingle", "@update:0.3", "LeftRelease", "@update:0.5"],
                                   expect={lv1: min(hi, max(lo, mid + click))}, tol=1e-9 + abs(click) * 1e-6))
                    tv.append(dict(set={lv1: mid}, rel=(-0.3, -0.3), events=["LeftSingle", "@update:1.0", "LeftRelease", "@update:0.5"],
                                   expect={lv1: min(hi, max(lo, mid - click - hold * (1.0 - HOLD_DELAY)))}, tol=abs(hold) * 0.04 + 1e-6))
            elif ty == "command":
                kind = "command"
                once, holdv, known = cmd_vars(cmd1)
                code = dict(press=hold_press(holdv), release=hold_release(holdv))
                lvars_w = [holdv]
                pr = cmd_pair.get(m["line"])
                if pr:
                    # one hot spot of an up/down command pair: the wheel runs the pair (command_pairs)
                    o_up, _, _ = cmd_vars(pr["plus"])
                    o_dn, _, _ = cmd_vars(pr["minus"])
                    code.update(wheelup=f"{V(o_up)} 1 + {SET(o_up)}", wheeldown=f"{V(o_dn)} 1 + {SET(o_dn)}")
                    lvars_w += [o_up, o_dn]
                    tv.append(dict(set={o_up: 3, o_dn: 5}, events=["WheelUp"], expect={o_up: 4, o_dn: 5}))
                    tv.append(dict(set={o_up: 3, o_dn: 5}, events=["WheelDown", "WheelDown"], expect={o_up: 3, o_dn: 7}))
                # press counter: +1 press, +1 release; a stale odd count is closed by the next release
                tv.append(dict(set={holdv: 0}, events=["LeftSingle"], expect={holdv: 1}))
                tv.append(dict(set={holdv: 0}, events=["LeftSingle", "Lock", "LeftRelease", "Unlock"], expect={holdv: 2}))
                tv.append(dict(set={holdv: 4}, events=["Lock", "Leave"], expect={holdv: 6}))
                tv.append(dict(set={holdv: 5}, events=["LeftSingle"], expect={holdv: 5}))
                tv.append(dict(set={holdv: 5}, events=["LeftSingle", "LeftRelease"], expect={holdv: 6}))
            elif ty in ("command_knob", "command_switch_left_right", "command_switch_up_down"):
                kind = {"command_knob": "cmd_knob", "command_switch_left_right": "cmd_switch_lr", "command_switch_up_down": "cmd_switch_ud"}[ty]
                o1, h1, _ = cmd_vars(cmd1)
                o2, h2, _ = cmd_vars(cmd2)
                rel = "(M:RelativeY)" if ty == "command_switch_up_down" else "(M:RelativeX)"
                code = dict(press=f"{rel} 0 > if{{ {hold_press(h1)} 1 }} els{{ {hold_press(h2)} 2 }} (>O:CK_SIDE)",
                            release=f"(O:CK_SIDE) 1 == if{{ {hold_release(h1)} }} (O:CK_SIDE) 2 == if{{ {hold_release(h2)} }} 0 (>O:CK_SIDE)",
                            wheelup=f"{V(o1)} 1 + {SET(o1)}", wheeldown=f"{V(o2)} 1 + {SET(o2)}")
                lvars_w = [h1, h2, o1, o2]
                tv.append(dict(set={h1: 0, h2: 0}, rel=(0.3, 0.3), events=["LeftSingle"], expect={h1: 1, h2: 0}))
                tv.append(dict(set={h1: 0, h2: 0}, rel=(-0.3, -0.3), events=["LeftSingle"], expect={h1: 0, h2: 1}))
                tv.append(dict(set={h1: 0, h2: 0}, rel=(-0.3, -0.3), events=["LeftSingle", "LeftRelease"], expect={h1: 0, h2: 2}))
                tv.append(dict(set={h1: 6, h2: 2}, rel=(0.3, 0.3), events=["Lock", "Unlock", "LeftSingle"], expect={h1: 9, h2: 2}))
                tv.append(dict(set={o1: 4, o2: 9}, events=["WheelUp", "WheelUp", "WheelDown"], expect={o1: 6, o2: 10}))
            elif ty in ("drag_axis", "drag_rotate", "drag_axis_pix"):
                kind = "lever" if ty == "drag_rotate" else "slider"
                lo, hi = (min(m["v1min"], m["v1max"]), max(m["v1min"], m["v1max"])) if ty == "drag_rotate" else (min(m["v1"], m["v2"]), max(m["v1"], m["v2"]))
                tname = clip("CK_" + short(d1))
                t = tracks.get(tname)
                # drag node: the hit node if it rides on a node driven by the same range track, else a visible node driven by it (slides move their origin; hinge pivots do not: those get a helper child at the hit box)
                dnode, helper = None, None
                if t and t["mode"] == "range" and names:
                    p = nodes[names[0]]["parent"]
                    while p:
                        if any(st["track"] == tname for st in nodes[p]["stages"]):
                            dnode = names[0]
                            break
                        p = nodes[p]["parent"]
                    if not dnode:
                        vis_c = sorted((float(np.linalg.norm(nodes[nn]["gc_felis"] - c0)), nn) for nn in t["nodes"] if nodes[nn]["file"] != MX_STEM)
                        if vis_c:
                            vn = vis_c[0][1]
                            if nodes[vn]["stages"][0]["kind"] in ("slide", "translate"):
                                dnode = vn
                            else:
                                helper = clip(f"CKH_{short(d1)}", MAXLEN - 7) + f"_{m['line']}"
                                add_node(dict(node=helper, role="drag_helper", file=MX_STEM, block=0, line=m["line"], parent=vn,
                                              draws=[], tris=0, stages=[], visibility=None, p0_felis=c0))
                                dnode = helper
                if dnode:
                    dp = f"(M:DragPercent) {g(t['vmax'] - t['vmin'])} * {g(t['vmin'])} + {clamp(lo, hi)}"
                    drag_code = f"{dp} s0 {SET(lv1)}"
                    drag = dict(mode="Trajectory", anim=tname, node=dnode)
                else:
                    gain = (hi - lo) / REL_DRAG_FULL
                    use_x = m.get("cursor") == "left_right"
                    sy, sx = drag_dir.get(m["id"], (0.0, 0.0))
                    if abs(sy) >= 0.3 or abs(sx) >= 0.3:
                        if m.get("cursor") not in ("left_right", "up_down"):
                            use_x = abs(sx) > abs(sy)  # hand cursor: the screen axis X-Plane's drag axis lies along
                        s_ = sx if use_x else sy
                        if abs(s_) >= 0.3 and s_ < 0:
                            gain = -gain
                    if DRAG_UP_DREFS.match(d1 or ""):
                        use_x, gain = False, abs(gain)
                    axis_rel = "(M:RelativeX)" if use_x else "(M:RelativeY)"
                    drag_code = f"(O:CK_V0) {axis_rel} (O:CK_R0) - {g(gain)} * + {clamp(lo, hi)} s0 {SET(lv1)}"
                    drag = dict(mode="Relative", gain=gain)
                lvars_w = [lv1]
                if m["detents"] and lv2:
                    # X-Plane detent gates: the lift (dataref 2) follows the height of the detent range the lever is in; Felis' Lua does the rest
                    det = m["detents"]
                    expr = "0"
                    for a, b, h in reversed(det):
                        expr = f"l0 {g(a)} >= l0 {g(b)} <= and if{{ {g(h)} }} els{{ {expr} }}"
                    drag_code += f" {expr} {SET(lv2)}"
                    lvars_w.append(lv2)
                press = (f"{V(lv1)} (>O:CK_V0) {axis_rel} (>O:CK_R0)"
                         if drag["mode"] == "Relative" else None)
                stops = []
                dets = m["detents"] or []
                for a, b, hh in dets:
                    if abs(hh) < 1e-9:
                        s = lo if a <= lo + 1e-6 else hi if b >= hi - 1e-6 else (a + b) / 2
                        stops.append(round(min(hi, max(lo, s)), 6))
                # a lifted range at an end of the travel with no gate there is continuous (speed brake: ARMED ..
                zero = [(a, b) for a, b, hh in dets if abs(hh) < 1e-9]
                for a, b, hh in dets:
                    if abs(hh) < 1e-9:
                        continue
                    at_lo = a <= lo + 1e-6 and not any(za <= lo + 1e-6 for za, zb in zero)
                    at_hi = b >= hi - 1e-6 and not any(zb >= hi - 1e-6 for za, zb in zero)
                    if at_lo or at_hi:
                        st10 = (hi - lo) / 10
                        x = a
                        while x < b - 1e-9:
                            x = min(b, x + st10)
                            stops.append(round(x, 6))
                        if at_lo:
                            stops.append(round(a, 6))
                stops = sorted(set(stops))
                eps = max(abs(hi - lo), 1e-6) * 1e-4
                if wheel:
                    wu = f"{V(lv1)} {g(wheel)} + {clamp(lo, hi)} {SET(lv1)}"
                    wd = f"{V(lv1)} {g(wheel)} - {clamp(lo, hi)} {SET(lv1)}"
                elif len(stops) >= 2:
                    up_expr, dn_expr = V(lv1), V(lv1)
                    for s in reversed(stops):  # nearest stop above: test the stops from the top down, the lowest wins
                        up_expr = f"{V(lv1)} {g(s - eps)} < if{{ {g(s)} }} els{{ {up_expr} }}"
                    for s in stops:  # nearest stop below
                        dn_expr = f"{V(lv1)} {g(s + eps)} > if{{ {g(s)} }} els{{ {dn_expr} }}"
                    if dets and lv2:  # the lift the drag code gives that position (0 at a gate)
                        lexpr = "0"
                        for a, b, hh in reversed(dets):
                            lexpr = f"l0 {g(a)} >= l0 {g(b)} <= and if{{ {g(hh)} }} els{{ {lexpr} }}"
                        lift = f" {lexpr} {SET(lv2)}"
                    else:
                        lift = ""
                    wu, wd = f"{up_expr} s0 {SET(lv1)}{lift}", f"{dn_expr} s0 {SET(lv1)}{lift}"
                else:
                    st = (hi - lo) / 20
                    wu = f"{V(lv1)} {g(st)} + {clamp(lo, hi)} {SET(lv1)}"
                    wd = f"{V(lv1)} {g(st)} - {clamp(lo, hi)} {SET(lv1)}"
                sgn = lever_sign.get(m["id"], 1)  # 1: the value rises as the handle moves forward / up
                if ty.startswith("drag_axis") and m["id"] in knob_sense:
                    sgn = knob_sense[m["id"]]
                if sgn < 0:
                    wu, wd = wd, wu
                code = dict(press=press, drag=drag_code, wheelup=wu, wheeldown=wd)
                # wheel test vectors (legacy and Lock code alike): "fwd" = the wheel-up event, "aft" = wheel down
                fwd, aft = ("WheelUp", "WheelDown") if sgn > 0 else ("WheelDown", "WheelUp")
                if not wheel and len(stops) >= 2:
                    def lift_at(v):
                        for a, b, hh in dets:
                            if a - 1e-9 <= v <= b + 1e-9:
                                return hh
                        return 0.0
                    exp_up = {lv1: stops[1]}; exp_dn = {lv1: stops[-2]}
                    if dets and lv2: exp_up[lv2] = lift_at(stops[1]); exp_dn[lv2] = lift_at(stops[-2])
                    tv.append(dict(set={lv1: stops[0]}, events=[fwd], expect=exp_up))
                    tv.append(dict(set={lv1: stops[-1]}, events=[aft], expect=exp_dn))
                    tv.append(dict(set={lv1: stops[-1]}, events=[fwd], expect={lv1: stops[-1]}))
                    mid = (stops[0] + stops[1]) / 2
                    tv.append(dict(set={lv1: mid}, events=[fwd], expect={lv1: stops[1]}))
                    tv.append(dict(set={lv1: mid}, events=[aft], expect={lv1: stops[0]}))
                elif not wheel:
                    tv.append(dict(set={lv1: lo}, events=[fwd], expect={lv1: min(hi, lo + (hi - lo) / 20)}))
                    tv.append(dict(set={lv1: hi}, events=[fwd], expect={lv1: hi}))
                if drag["mode"] == "Trajectory":
                    for dpc in (0.0, 0.31, 0.77, 1.0):
                        v = min(hi, max(lo, t["vmin"] + dpc * (t["vmax"] - t["vmin"])))
                        exp = {lv1: v}
                        if m["detents"] and lv2:
                            h = 0.0
                            for a, b, hh in m["detents"]:
                                if a <= v <= b:
                                    h = hh
                                    break
                            exp[lv2] = h
                        tv.append(dict(set={lv1: lo}, drag=dpc, events=["LeftSingle", "LeftDrag"], expect=exp))
                        if dpc == 0.77:  # the cursor leaving the box mid-drag must not stop the drag
                            tv.append(dict(set={lv1: lo}, drag=dpc, events=["LeftSingle", "Leave", "LeftDrag"], expect=exp))
                if wheel:
                    tv.append(dict(set={lv1: lo}, events=[fwd], expect={lv1: min(hi, lo + wheel)}))
            elif ty == "drag_xy":
                kind = "yoke_xy"
                lo1, hi1, lo2, hi2 = m["v1min"], m["v1max"], m["v2min"], m["v2max"]
                g1, g2 = (hi1 - lo1) / (2 * REL_DRAG_FULL), (hi2 - lo2) / (2 * REL_DRAG_FULL)
                press = f"{V(lv1)} (>O:CK_V0) {V(lv2)} (>O:CK_V1) (M:RelativeX) (>O:CK_R0) (M:RelativeY) (>O:CK_R1)"
                drag_code = (f"(O:CK_V0) (M:RelativeX) (O:CK_R0) - {g(g1)} * + {clamp(min(lo1, hi1), max(lo1, hi1))} {SET(lv1)} "
                             f"(O:CK_V1) (M:RelativeY) (O:CK_R1) - {g(g2)} * + {clamp(min(lo2, hi2), max(lo2, hi2))} {SET(lv2)}")
                code = dict(press=press, drag=drag_code)
                drag = dict(mode="Relative", gain=g1)
                lvars_w = [lv1, lv2]
            else:
                status, why = "unmapped", f"manipulator type {ty} not handled"
        # assemble the callback
        if code:
            parts = []
            rel_ev = RELEASE_DRAG if code.get("drag") else RELEASE
            if code.get("release"):
                parts.append(f"{rel_ev} if{{ (O:CK_DN) if{{ 0 (>O:CK_DN) {code['release']} }} quit }}")
            else:
                parts.append(f"{rel_ev} if{{ 0 (>O:CK_DN) quit }}")
            if guard:
                parts.append(guard)
            if code.get("wheelup"):
                parts.append(f"{ev('WheelUp')} if{{ {code['wheelup']} quit }}")
            if code.get("wheeldown"):
                parts.append(f"{ev('WheelDown')} if{{ {code['wheeldown']} quit }}")
            if code.get("press") is not None:
                parts.append(f"{PRESS} if{{ (O:CK_DN) ! if{{ 1 (>O:CK_DN) {code['press']} }} quit }}")
            else:
                parts.append(f"{PRESS} if{{ 1 (>O:CK_DN) quit }}")
            if code.get("drag"):
                parts.append(f"{ev('LeftDrag')} if{{ {code['drag']} quit }}")
            cb = " ".join(parts)
            flags = ["LeftSingle", "LeftRelease", "Lock", "Unlock"] + ([] if code.get("drag") else ["Leave"])
            if code.get("drag"):
                flags.append("LeftDrag")
            if code.get("wheelup"):
                flags += ["WheelUp", "WheelDown"]
            cur = m.get("cursor", "")
            # side cursors paired with <Cursor>Dynamic</Cursor
            if kind in ("knob", "cmd_knob"):
                small = "_Small" if "small" in cur else ""
                cursor = dict(CursorLeft=f"TurnLeft{small}", CursorRight=f"TurnRight{small}", Cursor="Dynamic")
            elif kind in ("switch_lr", "cmd_switch_lr"):
                cursor = dict(CursorLeft="LeftArrow", CursorRight="RightArrow", Cursor="Dynamic")
            elif kind in ("switch_ud", "cmd_switch_ud"):
                cursor = dict(CursorUp="UpArrow", CursorDown="DownArrow", Cursor="Dynamic")
            elif kind in ("lever", "slider"):
                cursor = dict(Cursor="Grab")
            elif kind == "yoke_xy":
                cursor = dict(Cursor="DiagonalArrows")
            else:
                cursor = dict(Cursor={"up": "UpArrow", "down": "DownArrow", "left": "LeftArrow", "right": "RightArrow", "up_down": "UpDownArrows",
                                      "left_right": "LeftRightArrows", "four_arrows": "DiagonalArrows"}.get(cur, "Hand"))
            label = m.get("tooltip") or label_of(d1 or cmd1, cmd2)
            # Lock interaction model (IMDrag instance), see lock_step_code
            lock, lock_tv = None, []
            wu_c, wd_c = code.get("wheelup"), code.get("wheeldown")
            wflags = "+WheelUp+WheelDown" if wu_c else ""
            STEP_FLAGS = "Lock+Unlock+LeftDrag+WheelUp+WheelDown"
            if kind in ("toggle", "push") and cur in ("up", "down", "left", "right"):
                lock = "group"  # one half of an X-Plane split switch: the group pass below writes it
            elif kind == "toggle":
                lock = dict(code=lock_click_code(code["press"], wu_c, wd_c, guard), flags="Lock" + wflags, cursor="Hand", axis="Any", cls="oneshot")
                v1, v2 = m["v1"], m["v2"]
                lock_tv += [dict(set={lv1: v1}, steps=[["Lock", 0, 0, 0]], expect={lv1: v2}),
                            dict(set={lv1: v2}, steps=[["Lock", 0, 0, 0]], expect={lv1: v1}),
                            dict(set={lv1: v1}, steps=[["Lock", 0, 0, 0], ["Lock", 0, 0, 0.5]], expect={lv1: v1}),
                            # one-shot (Lock False): a click with the button dragged on toggles once, nothing steps
                            dict(set={lv1: v1}, only_flagged=True, steps=[["Lock", 0, 0, 0], ["LeftDrag", 0.05, 0.05, 0.016],
                                                                          ["LeftDrag", 0.1, 0.1, 0.2], ["Unlock", 0.1, 0.1, 0.1]], expect={lv1: v2})]
            elif kind == "command" and cmd_pair.get(m["line"]):
                pr = cmd_pair[m["line"]]
                pcode, pvars = pair_lock(pr, guard, False)
                lock = dict(code=pcode, flags=STEP_FLAGS, cursor="Grab", axis=pr["axis"], cls="step",
                            group=f"command pair {pr['plus'].split('/')[-1]} (wheel up) | {pr['minus'].split('/')[-1]}")
                lock_tv += pair_lock_tests(pr, pvars, False)
            elif kind in ("push", "radio", "command"):
                lock = dict(code=cb, flags="Lock+Unlock" + wflags, cursor="Hand", axis="Any", cls="oneshot")
                held_drag = [["Lock", 0, 0, 0], ["LeftDrag", 0.05, 0.05, 0.016], ["LeftDrag", 0.1, 0.1, 0.2]]
                if kind == "push":
                    lock_tv += [dict(set={lv1: 7.5}, steps=[["Lock", 0, 0, 0]], expect={lv1: m["v1"]}),
                                dict(set={lv1: 7.5}, steps=[["Lock", 0, 0, 0], ["Unlock", 0, 0, 0.2]], expect={lv1: m["v2"]}),
                                dict(set={lv1: 7.5}, only_flagged=True, steps=held_drag, expect={lv1: m["v1"]}),
                                dict(set={lv1: 7.5}, only_flagged=True, steps=held_drag + [["Unlock", 0.1, 0.1, 0.1]], expect={lv1: m["v2"]})]
                elif kind == "command":
                    lock_tv += [dict(set={holdv: 0}, steps=[["Lock", 0, 0, 0]], expect={holdv: 1}),
                                dict(set={holdv: 0}, steps=[["Lock", 0, 0, 0], ["Unlock", 0, 0, 0.2]], expect={holdv: 2}),
                                dict(set={holdv: 0}, only_flagged=True, steps=held_drag + [["Unlock", 0.1, 0.1, 0.1]], expect={holdv: 2})]
                else:
                    lock_tv += [dict(set={lv1: -9}, steps=[["Lock", 0, 0, 0]], expect={lv1: m["v1"]}),
                                dict(set={lv1: -9}, only_flagged=True, steps=held_drag + [["Unlock", 0.1, 0.1, 0.1]], expect={lv1: m["v1"]})]
            elif kind in ("knob", "switch_ud", "switch_lr", "delta", "wrap"):
                axis = "Y" if kind == "switch_ud" else "X"
                ck = abs(click) * (knob_sense.get(m["id"]) or 1) if click else 0
                inc = f"{V(lv1)} {g(ck)} + {lim} {SET(lv1)}"
                dec = f"{V(lv1)} {g(ck)} - {lim} {SET(lv1)}"
                npos = int(round(abs(hi - lo) / abs(ck))) + 1 if ck else 0
                cl = lambda v: min(hi, max(lo, v))
                if kind in ("switch_ud", "switch_lr") or 2 <= npos <= SELECTOR_MAX:
                    gate = gate_of(d1)
                    lock = dict(code=lock_step_code(axis, inc, dec, wu_c, wd_c, None, guard, gate), flags=STEP_FLAGS, cursor="Grab", axis=axis,
                                cls="step", gate_s=round(gate[1] * abs(ck), 4) if gate else 0)
                    gt = gate[1] * abs(ck) if gate else 0.0  # s the animation needs for one step
                    p = (lo + ck if ck > 0 else hi + ck) if npos >= 3 else (lo if ck > 0 else hi)
                    lock_tv += [dict(set={lv1: p}, steps=drag_steps(axis, [(0.01, 0.016)]), expect={lv1: cl(p + ck)}),
                                dict(set={lv1: p}, steps=drag_steps(axis, [(0.01, 0.016), (0.03, 0.016), (0.05, 0.016)]), expect={lv1: cl(p + ck)}),
                                dict(set={lv1: p}, steps=drag_steps(axis, [(0.01, 0.016), (0.012, max(0.2, gt + 0.05))]), expect={lv1: cl(p + 2 * ck)}),
                                dict(set={lv1: p}, steps=drag_steps(axis, [(-0.01, 0.016)]), expect={lv1: cl(p - ck)}),
                                dict(set={lv1: p}, steps=[["WheelUp", 0, 0, 0]], expect={lv1: cl(p + step)}),
                                dict(set={lv1: p}, steps=[["Lock", 0, 0, 0, 1], ["LeftDrag", 0.06, 0.06, 0.016, 1]], expect={lv1: cl(p + ck)})]
                    if gt > 0.135:
                        # the drag-step gate: re-armed after 0.13 s but the switch is still moving -> held; the next drag event after the animation is home steps (one step, nothing lost)
                        lock_tv += [dict(set={lv1: p}, gate=True, steps=drag_steps(axis, [(0.01, 0.016), (-0.02, 0.13)]), expect={lv1: cl(p + ck)}),
                                    dict(set={lv1: p}, gate=True, steps=drag_steps(axis, [(0.01, 0.016), (-0.02, 0.13), (-0.03, gt)]), expect={lv1: p}),
                                    dict(set={lv1: p}, gate=True, steps=drag_steps(axis, [(0.01, 0.016), (-0.02, 0.13), (-0.03, gt), (-0.04, 0.016)]),
                                         expect={lv1: p})]
                    if gate and abs(cl(p + step) - p) * gate[1] > 0.135:
                        # a wheel step starts the wait too: a drag 0.13 s later is held
                        lock_tv.append(dict(set={lv1: p}, gate=True, steps=[["WheelUp", 0, 0, 0], ["Lock", 0, 0, 0.01],
                                                                            ["LeftDrag", -0.01 if axis == "X" else 0, -0.01 if axis == "Y" else 0, 0.12]],
                                            expect={lv1: cl(p + step)}))
                else:
                    # continuous knob; Felis' knob + push controls also push on the right / middle button
                    pushes = [pm for pm in push_of.get(d1, []) if pm["id"] != m["id"]]
                    push, pf = None, ""
                    if pushes:
                        pr = [pm for pm in pushes if pm.get("cursor") in ("right", "up")] or pushes
                        pl = [pm for pm in pushes if pm.get("cursor") in ("left", "down") and pm is not pr[0]] or pr
                        push = (f"{g(pr[0]['v1'])} {SET(lv1)}", f"{g(pl[0]['v1'])} {SET(lv1)}", f"{g(pr[0]['v2'])} {SET(lv1)}", f"{g(pl[0]['v2'])} {SET(lv1)}")
                        pf = "+" + PUSH_FLAGS
                    lock = dict(code=lock_knob_code(inc, dec, wu_c, wd_c, guard, THR_KNOB_CONT, push), flags=STEP_FLAGS + pf, cursor="Grab", axis="X",
                                cls="knob", push=(f"right {g(pr[0]['v1'])}/{g(pr[0]['v2'])} (line {pr[0]['line']}), middle {g(pl[0]['v1'])}/{g(pl[0]['v2'])} "
                                                  f"(line {pl[0]['line']})") if push else None)
                    p = lo + (hi - lo) * 0.37
                    lock_tv += [dict(set={lv1: p}, steps=drag_steps("X", [(0.011, 0.016)]), expect={lv1: cl(p + ck)}),
                                dict(set={lv1: p}, steps=drag_steps("X", [(0.011, 0.016), (0.025, 0.016)]), expect={lv1: cl(p + 2 * ck)}),
                                dict(set={lv1: p}, steps=drag_steps("X", [(-0.011, 0.016)]), expect={lv1: cl(p - ck)}),
                                dict(set={lv1: p}, steps=drag_steps("X", [(0.005, 0.016)]), expect={lv1: p}),
                                dict(set={lv1: p}, steps=[["WheelDown", 0, 0, 0]], expect={lv1: cl(p - step) if d1 not in MCP_ACCEL else
                                     cl((lambda x: math.floor(x * 20 + 0.5) / 20 if d1 == VS_KNOB else x)(p - (1 if step > 0 else -1) *
                                        ((0.05 if abs(p) < 0.999 else 0.1) if d1 == VS_KNOB else abs(step))))}, tol=1e-6),
                                dict(set={lv1: p}, steps=[["Lock", 0, 0, 0, 1], ["LeftDrag", 0.0003, 0, 0.016, 1]], expect={lv1: cl(p + ck)}),
                                dict(set={lv1: p}, steps=[["Lock", 0, 0, 0, 1], ["LeftDrag", 0.0002, 0, 0.016, 1]], expect={lv1: p})]
                    if push:
                        R1, M1, R2, M2 = pr[0]["v1"], pl[0]["v1"], pr[0]["v2"], pl[0]["v2"]
                        lock_tv += [dict(set={lv1: p}, steps=[["RightSingle", 0, 0, 0]], expect={lv1: R1}),
                                    dict(set={lv1: p}, steps=[["RightSingle", 0, 0, 0], ["RightRelease", 0, 0, 0.2]], expect={lv1: R2}),
                                    dict(set={lv1: p}, steps=[["MiddleSingle", 0, 0, 0]], expect={lv1: M1}),
                                    dict(set={lv1: p}, steps=[["MiddleSingle", 0, 0, 0], ["MiddleRelease", 0, 0, 0.2]], expect={lv1: M2}),
                                    dict(set={lv1: p}, steps=[["RightSingle", 0, 0, 0], ["MiddleSingle", 0, 0, 0.1]], expect={lv1: R1}),
                                    dict(set={lv1: p}, steps=[["MiddleSingle", 0, 0, 0], ["Leave", 0, 0, 0.1]], expect={lv1: M2}),
                                    dict(set={lv1: p}, steps=[["RightSingle", 0, 0, 0], ["Unlock", 0, 0, 0.1], ["RightRelease", 0, 0, 0.1]], expect={lv1: R2}),
                                    dict(set={lv1: p}, steps=[["Leave", 0, 0, 0], ["RightRelease", 0, 0, 0.1]], expect={lv1: p})]
            elif kind in ("cmd_knob", "cmd_switch_lr", "cmd_switch_ud"):
                inc, dec = f"{V(o1)} 1 + {SET(o1)}", f"{V(o2)} 1 + {SET(o2)}"
                if kind == "cmd_switch_ud":
                    lock = dict(code=lock_step_code("Y", inc, dec, inc, dec, None, guard), flags=STEP_FLAGS, cursor="Grab", axis="Y", cls="step", gate_s=0)
                    lock_tv += [dict(set={o1: 4, o2: 9}, steps=drag_steps("Y", [(0.01, 0.016), (0.03, 0.016)]), expect={o1: 5, o2: 9}),
                                dict(set={o1: 4, o2: 9}, steps=drag_steps("Y", [(-0.01, 0.016)]), expect={o1: 4, o2: 10})]
                else:
                    lock = dict(code=lock_knob_code(inc, dec, inc, dec, guard), flags=STEP_FLAGS, cursor="Grab", axis="X", cls="knob_detent")
                    lock_tv += [dict(set={o1: 4, o2: 9}, steps=drag_steps("X", [(0.011, 0.016), (0.025, 0.016)]), expect={o1: 6, o2: 9}),
                                dict(set={o1: 4, o2: 9}, steps=drag_steps("X", [(-0.011, 0.016)]), expect={o1: 4, o2: 10}),
                                dict(set={o1: 4, o2: 9}, steps=[["WheelUp", 0, 0, 0], ["WheelDown", 0, 0, 0]], expect={o1: 5, o2: 10})]
            elif kind in ("lever", "slider", "yoke_xy"):
                lock = dict(code=cb, flags="Lock+Unlock+LeftDrag" + wflags, cursor="Grab", axis="Any",
                            cls="yoke" if kind == "yoke_xy" else "lever_detent" if d1 in LEVER_DETENT else "slider" if kind == "slider" else "lever")
                for t0 in tv:
                    if t0.get("events") == ["LeftSingle", "LeftDrag"]:
                        lock_tv.append(dict(set=t0["set"], drag=t0["drag"], steps=[["Lock", 0, 0, 0], ["LeftDrag", 0, 0, 0.016]], expect=t0["expect"]))
                    elif t0.get("events") in (["WheelUp"], ["WheelDown"]):
                        lock_tv.append(dict(set=t0["set"], steps=[[t0["events"][0], 0, 0, 0]], expect=t0["expect"]))
            mstart = len(xml_mouse)
            for i, nn in enumerate(names):
                xml_mouse.append(dict(node=nn, cb=cb, flags="+".join(flags), cursor=cursor, highlight=highlight, drag=drag, update=update,
                                      label=label, line=m["line"], type=ty, kind=kind, lock=lock))
            tentry = None
            if tv or lock_tv or lock == "group":
                tentry = dict(line=m["line"], node=names[0] if names else None, code=cb, tests=tv, guard_codes=guards,
                              lock_code=(lock["code"] if isinstance(lock, dict) else None), lock_flags=(lock["flags"] if isinstance(lock, dict) else None),
                              lock_tests=lock_tv)
                tests.append(tentry)
            for i in range(mstart, len(xml_mouse)):
                xml_mouse[i].update(test=tentry, guards=guards, hits=list(names), size=float(nodes[names[0]].get("size_m", 0.02)) if names else 0.02)
            if lock == "group":
                dir_halves.append(dict(lv=lv1, highlight=highlight, kind=kind, dir=cur, v1=m["v1"], v2=m["v2"], guard=guard, guards=list(guards), cb=cb,
                                       press=code.get("press"), wu=wu_c, wd=wd_c, idx=range(mstart, len(xml_mouse)), test=tentry, line=m["line"]))
        controls.append(dict(line=m["line"], type=ty, cursor=m.get("cursor", ""), dataref=d1, dataref2=d2, cmd=cmd1, cmd2=cmd2,
                             kind=kind or "", status=status, reason=why, nodes=" ".join(names), highlight=highlight or "",
                             drag=(f"{drag['mode']}:{drag.get('anim', '')}:{drag.get('node', '')}" if drag else ""),
                             hold=("yes" if update else ""), lvars=" ".join(lvars_w), conditional=len(guards), tooltip=m.get("tooltip", ""),
                             wheel=wheel if wheel is not None else "", keyframes=len(m["keyframes"]), detents=len(m["detents"]),
                             size_m=nodes[names[0]].get("size_m", "") if names else "", on_display=int(bool(m.get("on_display")))))
    # Lock model of X-Plane's split switches
    # X-Plane draws many 3-position switches as two hot halves on one lever (e.g. TCAS range: the upper half toggles 0/1, the lower half 0/-1; spring-loaded positions are push halves).
    groups = collections.defaultdict(list)
    for h in dir_halves:
        groups[(h["lv"], h["highlight"])].append(h)
    same = lambda a, b: abs(a - b) <= max(1.0, abs(a)) * EPS_REL
    lv_spu = {lvar_of(d): v["spu"] for d, v in dref_lag.items()}
    grp_info = {}
    n_grouped = n_single = 0
    for (lv, hl), hs in groups.items():
        spec = None
        pos = [h for h in hs if h["dir"] in ("up", "right")]
        neg = [h for h in hs if h["dir"] in ("down", "left")]
        dirs = {h["dir"] for h in hs}
        if len(hs) == 2 and len(pos) == 1 and len(neg) == 1 and (dirs == {"up", "down"} or dirs == {"left", "right"}):
            hp, hn = pos[0], neg[0]
            common = [x for x in (hp["v1"], hp["v2"]) if any(same(x, y) for y in (hn["v1"], hn["v2"]))]
            common = [x for i, x in enumerate(common) if not any(same(x, y) for y in common[:i])]
            if len(common) == 1:
                r = common[0]
                tgt = []
                for h in (hp, hn):
                    if h["kind"] == "push":
                        tgt.append(h["v1"] if (same(h["v2"], r) and not same(h["v1"], r)) else None)
                    else:
                        o = [x for x in (h["v1"], h["v2"]) if not same(x, r)]
                        tgt.append(o[0] if len(o) == 1 else None)
                if None not in tgt and not same(tgt[0], tgt[1]):
                    spec = dict(r=r, tp=tgt[0], tn=tgt[1], mp=hp["kind"] == "push", mn=hn["kind"] == "push",
                                axis="Y" if "up" in dirs else "X")
        tri = None
        if not spec and len(hs) == 3 and dirs in ({"up", "left", "right"}, {"down", "left", "right"}) \
                and all(h["guards"] == hs[0]["guards"] for h in hs):
            rests = [v for v in (hs[0]["v1"], hs[0]["v2"]) if all(any(same(v, y) for y in (h["v1"], h["v2"])) for h in hs)]
            if rests:
                r = rests[0]
                tg = {}
                for h in hs:
                    if h["kind"] == "push":
                        t_ = h["v1"] if (same(h["v2"], r) and not same(h["v1"], r)) else None
                    else:
                        o = [x for x in (h["v1"], h["v2"]) if not same(x, r)]
                        t_ = o[0] if len(o) == 1 else None
                    tg[h["dir"]] = (t_, h["kind"] == "push")
                if all(t_ is not None for t_, _ in tg.values()) and len({round(t_, 6) for t_, _ in tg.values()}) == 3:
                    tri = dict(r=r, tg=tg)
        if tri:
            n_grouped += 1
            r, tg = tri["r"], tri["tg"]
            to = lambda x: f"{g(x)} {SET(lv)}"
            vert = "up" if "up" in tg else "down"
            act = {}
            for d_ in ("up", "down", "left", "right"):
                if d_ in tg:
                    t_ = tg[d_][0]
                    act[d_] = f"{near(lv, r)} if{{ {to(t_)} }} els{{ {near(lv, t_)} ! if{{ {to(r)} }} }}"
                else:  # the side with no position: back to rest
                    act[d_] = to(r)
            order = [tg[d_][0] for d_ in ("left", vert, "right") if not tg[d_][1]]  # latched positions, wheel order
            seq = [r] + order
            wu = " ".join(f"{near(lv, a_)} if{{ {to(b_)} quit }}" for a_, b_ in zip(seq, seq[1:])) if order else None
            wd = " ".join(f"{near(lv, b_)} if{{ {to(a_)} quit }}" for a_, b_ in zip(seq, seq[1:])) if order else None
            rel = " ".join(f"{near(lv, t_)} if{{ {to(r)} }}" for t_, mm in tg.values() if mm) or None
            lk = dict(code=lock_tri_code(act, wu, wd, rel, hs[0]["guard"]), flags="Lock+Unlock+LeftDrag+WheelUp+WheelDown",
                      cursor="Grab", axis="Any", cls="step", gate_s=0.0,
                      group=" | ".join(f"{d_} {g(tg[d_][0])}" + (" (spring)" if tg[d_][1] else "") for d_ in ("left", vert, "right")) + f" | rest {g(r)}")
            dv = {"up": (0.0, 0.01), "down": (0.0, -0.01), "left": (-0.01, 0.0), "right": (0.01, 0.0)}
            drag = lambda d_: [["Lock", 0.0, 0.0, 0.0], ["LeftDrag", dv[d_][0], dv[d_][1], 0.016]]
            tv = []
            for d_, (t_, mm) in tg.items():
                tv.append(dict(set={lv: r}, steps=drag(d_), expect={lv: t_}))
                tv.append(dict(set={lv: t_}, steps=drag({"up": "down", "down": "up", "left": "right", "right": "left"}[d_]), expect={lv: r}))
                if mm:
                    tv.append(dict(set={lv: r}, steps=drag(d_) + [["Unlock", 0, 0, 0.3]], expect={lv: r}))
                else:
                    tv.append(dict(set={lv: t_}, steps=drag(d_), expect={lv: t_}))
            tv.append(dict(set={lv: r}, steps=drag("down" if vert == "up" else "up"), expect={lv: r}))
            for a_, b_ in zip(seq, seq[1:]):
                tv.append(dict(set={lv: a_}, steps=[["WheelUp", 0, 0, 0]], expect={lv: b_}))
                tv.append(dict(set={lv: b_}, steps=[["WheelDown", 0, 0, 0]], expect={lv: a_}))
            for h in hs:
                for i in h["idx"]:
                    xml_mouse[i]["lock"] = lk
                    xml_mouse[i]["grp"] = (lv, hl)
                if h["test"] is not None:
                    h["test"].update(lock_code=lk["code"], lock_flags=lk["flags"], lock_tests=tv)
            grp_info[(lv, hl)] = dict(tri=True, hs={h["dir"]: h for h in hs}, vert=vert)
        elif spec:
            n_grouped += 1
            r, tp, tn, mp, mn, axis = spec["r"], spec["tp"], spec["tn"], spec["mp"], spec["mn"], spec["axis"]
            to = lambda x: f"{g(x)} {SET(lv)}"
            xp_ = "".join(f" {c} and" for c in hp["guards"] if c not in hn["guards"])
            xn_ = "".join(f" {c} and" for c in hn["guards"] if c not in hp["guards"])
            up = f"{near(lv, tn)} if{{ {to(r)} }} els{{ {near(lv, r)}{xp_} if{{ {to(tp)} }} }}"
            dn = f"{near(lv, tp)} if{{ {to(r)} }} els{{ {near(lv, r)}{xn_} if{{ {to(tn)} }} }}"
            wu = f"{near(lv, tn)} if{{ {to(r)} }}" if mp else up
            wd = f"{near(lv, tp)} if{{ {to(r)} }}" if mn else dn
            rel = " ".join(f"{near(lv, t)} if{{ {to(r)} }}" for t, mm in ((tp, mp), (tn, mn)) if mm) or None
            sh = SPRING_HOLD.get(lv) if mp else None
            if sh:
                # wheel / release into the spring-loaded up position, held by the Update below (SPRING_HOLD)
                arm = f"(E:SIMULATION TIME, seconds) (>O:CK_SPT) 1 (>O:CK_SPR)"
                wu = f"{near(lv, tn)} if{{ {to(r)} }} els{{ {near(lv, r)} if{{ {to(tp)} {arm} }} }}"
                rel = (f"{near(lv, tp)} if{{ (O:CK_SPR) ! if{{ {arm} }} }} " +
                       " ".join(f"{near(lv, t)} if{{ {to(r)} }}" for t, mm in ((tn, mn),) if mm)).strip()
                upd = (f"(O:CK_SPR) ! if{{ quit }} {near(lv, tp)} ! if{{ 0 (>O:CK_SPR) quit }} "
                       f"(E:SIMULATION TIME, seconds) (O:CK_SPT) - s0 {g(sh['min_s'])} > {sh['cond']} and l0 {g(sh['max_s'])} > or "
                       f"if{{ {to(r)} 0 (>O:CK_SPR) }}")
                for h in hs:
                    for i in h["idx"]:
                        xml_mouse[i]["update"] = ((xml_mouse[i].get("update") + " ") if xml_mouse[i].get("update") else "") + upd
            gate = (lv, lv_spu[lv]) if lv in lv_spu else None
            g_up, g_rn = (abs(tp - r) * gate[1], abs(r - tn) * gate[1]) if gate else (0.0, 0.0)  # s per step r -> tp, tn -> r
            tv = [dict(set={lv: r}, steps=drag_steps(axis, [(0.01, 0.016)]), expect={lv: tp}),
                  dict(set={lv: r}, steps=drag_steps(axis, [(-0.01, 0.016)]), expect={lv: tn}),
                  dict(set={lv: tn}, steps=drag_steps(axis, [(0.01, 0.016), (0.03, 0.016)]), expect={lv: r}),
                  dict(set={lv: tn}, steps=drag_steps(axis, [(0.01, 0.016), (0.012, max(0.2, g_rn + 0.05))]), expect={lv: tp}),
                  dict(set={lv: tp}, steps=drag_steps(axis, [(0.01, 0.016)]), expect={lv: tp}),
                  dict(set={lv: r}, steps=[["WheelUp", 0, 0, 0]], expect={lv: r if (mp and not sh) else tp}),
                  dict(set={lv: r}, steps=[["WheelDown", 0, 0, 0]], expect={lv: r if mn else tn})]
            free_ = {}
            for gl_, tgt_, sg_ in ((hn["guards"], tn, -1), (hp["guards"], tp, 1)):
                other_ = hp["guards"] if sg_ < 0 else hn["guards"]
                for c_ in (c for c in gl_ if c not in other_):
                    mm_ = re.match(r"\((L:1:[^,]+), number\) (-?[\d.]+) >= \(\1, number\) (-?[\d.]+) <= and if\{ 0 \} els\{ 1 \}$", c_)
                    if not mm_:
                        raise ValueError(f"{lv}: per-direction guard not in the hide-range form: {c_}")
                    gv_, hid_ = mm_.group(1), (float(mm_.group(2)) + float(mm_.group(3))) / 2
                    shown_ = hid_ + 1.0
                    free_[gv_] = shown_
                    wev_ = "WheelDown" if sg_ < 0 else "WheelUp"
                    tv += [dict(set={lv: r, gv_: hid_}, steps=drag_steps(axis, [(0.01 * sg_, 0.016)]), expect={lv: r}),
                           dict(set={lv: r, gv_: hid_}, steps=[[wev_, 0, 0, 0]], expect={lv: r}),
                           dict(set={lv: r, gv_: shown_}, steps=drag_steps(axis, [(0.01 * sg_, 0.016)]), expect={lv: tgt_}),
                           dict(set={lv: r, gv_: shown_}, steps=[[wev_, 0, 0, 0]], expect={lv: tgt_})]
            if mp:
                # SPRING_HOLD: released in the up position it stays there; the Update returns it to rest
                tv.append(dict(set={lv: r}, steps=drag_steps(axis, [(0.01, 0.016)]) + [["Unlock", 0, 0, 0.3]], expect={lv: tp if sh else r}))
            if mn:
                tv.append(dict(set={lv: r}, steps=drag_steps(axis, [(-0.01, 0.016)]) + [["Unlock", 0, 0, 0.3]], expect={lv: r}))
            if g_up > 0.135:
                # drag-step gate (see lock_step_code): held while the switch is still moving, then one step
                tv += [dict(set={lv: r}, gate=True, steps=drag_steps(axis, [(0.01, 0.016), (-0.02, 0.13)]), expect={lv: tp}),
                       dict(set={lv: r}, gate=True, steps=drag_steps(axis, [(0.01, 0.016), (-0.02, 0.13), (-0.03, g_up)]), expect={lv: r})]
            for t_ in tv:
                t_["set"] = {**free_, **t_["set"]}
            for h in hs:
                lk = dict(code=lock_step_code(axis, up, dn, wu, wd, rel, h["guard"], gate), flags="Lock+Unlock+LeftDrag+WheelUp+WheelDown",
                          cursor="Grab", axis=axis, group=f"{g(tn)} | {g(r)} | {g(tp)}" + (" (spring up)" if mp else "") + (" (spring down)" if mn else ""),
                          cls="step", gate_s=round(max(g_up, g_rn), 4))
                for i in h["idx"]:
                    xml_mouse[i]["lock"] = lk
                if h["test"] is not None:
                    h["test"].update(lock_code=lk["code"], lock_flags=lk["flags"], lock_tests=tv)
                for i in h["idx"]:
                    xml_mouse[i]["grp"] = (lv, hl)
            grp_info[(lv, hl)] = dict(hp=pos[0], hn=neg[0], axis=axis)
        else:
            for h in hs:
                n_single += 1
                for i in h["idx"]:
                    xml_mouse[i]["single_half"] = True
                held_drag = [["Lock", 0, 0, 0], ["LeftDrag", 0.05, 0.05, 0.016], ["LeftDrag", 0.1, 0.1, 0.2], ["Unlock", 0.1, 0.1, 0.1]]
                if h["kind"] == "toggle":
                    lk = dict(code=lock_click_code(h["press"], h["wu"], h["wd"], h["guard"]), flags="Lock" + ("+WheelUp+WheelDown" if h["wu"] else ""),
                              cursor="Hand", axis="Any", cls="oneshot")
                    tv = [dict(set={lv: h["v1"]}, steps=[["Lock", 0, 0, 0]], expect={lv: h["v2"]}),
                          dict(set={lv: h["v1"]}, only_flagged=True, steps=held_drag, expect={lv: h["v2"]})]
                else:
                    lk = dict(code=h["cb"], flags="Lock+Unlock", cursor="Hand", axis="Any", cls="oneshot")
                    tv = [dict(set={lv: 7.5}, steps=[["Lock", 0, 0, 0]], expect={lv: h["v1"]}),
                          dict(set={lv: 7.5}, steps=[["Lock", 0, 0, 0], ["Unlock", 0, 0, 0.2]], expect={lv: h["v2"]}),
                          dict(set={lv: 7.5}, only_flagged=True, steps=held_drag, expect={lv: h["v2"]})]
                for i in h["idx"]:
                    xml_mouse[i]["lock"] = lk
                if h["test"] is not None:
                    h["test"].update(lock_code=lk["code"], lock_flags=lk["flags"], lock_tests=tv)
    print(f"Lock model: {len(xml_mouse)} mouse rects; split switches {n_grouped} grouped, {n_single} single halves kept as clicks")
    cls_n = collections.Counter(x["lock"]["cls"] for x in xml_mouse)
    print("Lock classes (rects):", ", ".join(f"{c} {cls_n[c]} (Lock {RECT_CLASS[c]['lock']}, DragScalar {g(RECT_CLASS[c]['scalar'])})" for c in RECT_CLASS),
          f"| gated step rects {sum(1 for x in xml_mouse if x['lock'].get('gate_s'))}, right/middle push rects {sum(1 for x in xml_mouse if x['lock'].get('push'))}")
    # command pairs with one hot spot per direction: candidates for one rect on the visible part (cursor half = command)
    by_line = collections.defaultdict(list)
    for i, x in enumerate(xml_mouse):
        by_line[x["line"]].append(i)
    for pid in sorted({p["pid"] for p in cmd_pair.values()}):
        prs = [(ln, p) for ln, p in cmd_pair.items() if p["pid"] == pid]
        if len(prs) != 2 or any(ln not in by_line for ln, _ in prs):
            continue
        (lp, pp), = [(ln, p) for ln, p in prs if p["me"] == p["plus"]]
        (lm, _), = [(ln, p) for ln, p in prs if p["me"] == p["minus"]]
        xp, xm = xml_mouse[by_line[lp][0]], xml_mouse[by_line[lm][0]]
        if not xp["highlight"] or xp["highlight"] != xm["highlight"]:
            continue
        guard = " ".join(f"{c} ! if{{ quit }}" for c in xp["guards"])
        pcode, pvars = pair_lock(pp, guard, True)
        lk = dict(code=pcode, flags="Lock+Unlock+LeftDrag+WheelUp+WheelDown", cursor="Grab", axis=pp["axis"], cls="step",
                  group=f"command pair {pp['plus'].split('/')[-1]} (wheel up / upper half) | {pp['minus'].split('/')[-1]}")
        for i in by_line[lp] + by_line[lm]:
            xml_mouse[i]["grp"] = ("cmd", pid)
        half = lambda ln: dict(idx=by_line[ln], test=xml_mouse[by_line[ln][0]]["test"], cb=xml_mouse[by_line[ln][0]]["cb"], line=ln)
        grp_info[("cmd", pid)] = dict(hp=half(lp), hn=half(lm), axis=pp["axis"], lock=lk, lock_tests=pair_lock_tests(pp, pvars, True))
    xml_mouse[:] = place_rects(xml_mouse, tests, nodes, files, grp_info, vis_chain)
    xml_mouse[:] = twin_rects(xml_mouse, nodes, files)
    # whole-object hides (.acf): the label language switch
    hides = acf_object_hides()
    for stem, o in files.items():
        d = hides.get(os.path.basename(o["path"]))
        if not d:
            continue
        o["acf_hide"] = d
        cond = f"{V(lvar_of(d))} abs 0.0001 >="
        for nd in nodes.values():
            if nd["file"] != stem or nd["parent"]:
                continue
            old = nd["visibility"]
            nd["visibility"] = dict(code=f"{cond} if{{ 0 }} els{{ {old['code'] if old else '1'} }}",
                                    rules=(old["rules"] if old else []) + [f"hide whole object while {d} != 0 (.acf _obj_hide_dataref)"],
                                    felis=(old["felis"] if old else []), acf_hide=d)
    emis = []
    for nn, (v1, v2, dref) in emissive:
        lv = lvar_of(dref)
        code = f"{V(lv)} {g(v1)} >= if{{ 1 }} els{{ 0 }}" if abs(v2 - v1) < 1e-9 else f"{V(lv)} {g(v1)} - {g(v2 - v1)} / 0 max 1 min"
        emis.append(dict(node=nn, dref=dref, lvar=lv, v1=v1, v2=v2, code=code))
        nodes[nn]["emissive"] = dict(dref=dref, v1=v1, v2=v2, code=code)
    write_outputs(files, nodes, tracks, controls, xml_mouse, emis, tests, show_conflicts, worst, collections.Counter(), hold_count, stages)
DIR_PLUS = re.compile(r"(?i)(?:^|_)(up|cw|inc|right)$")
DIR_MINUS = re.compile(r"(?i)(?:^|_)(down|dn|ccw|dec|left)$")
def command_pairs(manips):
    # {manip line: dict(pid, plus, minus, me, axis)}: single-command hot spots that come in opposite-direction pairs
    groups = collections.defaultdict(list)
    for m in manips:
        c = m.get("cmd1") or ""
        if m["type"] != "command" or not c or FMC_DROPPED.match(c):
            continue
        mm = DIR_PLUS.search(c) or DIR_MINUS.search(c)
        if mm:
            groups[c[:mm.start()]].append((m, 1 if DIR_PLUS.search(c) else -1))
    out = {}
    for base, ms in groups.items():
        cmds = {m["cmd1"]: s for m, s in ms}
        if sorted(set(cmds.values())) != [-1, 1] or any(m.get("cursor") not in ("up", "down", "left", "right") for m, _ in ms):
            continue  # e.g. IAS_bugs_set_left / _right: two buttons, not two directions
        # physical side from the hot spot cursors (upper / right half = wheel up), else the name
        cur = {m["cmd1"]: m.get("cursor", "") for m, s in ms}
        up_c = [c for c in cmds if cur[c] in ("up", "right")]
        dn_c = [c for c in cmds if cur[c] in ("down", "left")]
        if len(set(up_c)) == 1 and len(set(dn_c)) == 1 and up_c[0] != dn_c[0]:
            plus, minus = up_c[0], dn_c[0]
            axis = "Y" if cur[plus] == "up" else "X"
        else:
            plus = next(c for c, s in cmds.items() if s > 0)
            minus = next(c for c, s in cmds.items() if s < 0)
            axis = "Y" if re.search(r"(?i)(up|down|dn)$", plus) else "X"
        if len(cmds) != 2:
            continue
        for m, s in ms:
            out[m["line"]] = dict(pid=base, plus=plus, minus=minus, me=m["cmd1"], axis=axis,
                                  n=len(ms), lines=[x["line"] for x, _ in ms])
    return out
def pair_lock(pr, guard, cursor_half):
    o_up, h_up, _ = cmd_vars(pr["plus"])
    o_dn, h_dn, _ = cmd_vars(pr["minus"])
    axis = pr["axis"]
    rel_held = f"(O:CK_HF) 1 == if{{ {hold_release(h_up)} }} (O:CK_HF) 2 == if{{ {hold_release(h_dn)} }} 0 (>O:CK_HF)"
    if cursor_half:
        press = f"(M:Relative{axis}) 0 > if{{ {hold_press(h_up)} 1 }} els{{ {hold_press(h_dn)} 2 }} (>O:CK_HF)"
    elif pr["me"] == pr["plus"]:
        press = f"{hold_press(h_up)} 1 (>O:CK_HF)"
    else:
        press = f"{hold_press(h_dn)} 2 (>O:CK_HF)"
    pre = f"{ev('Lock')} if{{ (O:CK_HF) 0 == if{{ {press} }} }}"
    once_up, once_dn = f"{V(o_up)} 1 + {SET(o_up)}", f"{V(o_dn)} 1 + {SET(o_dn)}"
    code = lock_step_code(axis, f"{rel_held} {once_up}", f"{rel_held} {once_dn}", once_up, once_dn, rel_held,
                          (guard + " " + pre).strip())
    return code, (o_up, h_up, o_dn, h_dn)
def pair_lock_tests(pr, vars_, cursor_half):
    o_up, h_up, o_dn, h_dn = vars_
    z = {o_up: 0, h_up: 0, o_dn: 0, h_dn: 0}
    ax = pr["axis"]
    at = lambda v: (v, 0) if ax == "X" else (0, v)
    mine_up = pr["me"] == pr["plus"]
    tv = [dict(set=dict(z), steps=[["WheelUp", 0, 0, 0]], expect=dict(z, **{o_up: 1})),
          dict(set=dict(z), steps=[["WheelDown", 0, 0, 0], ["WheelDown", 0, 0, 0.1]], expect=dict(z, **{o_dn: 2}))]
    if cursor_half:
        for sgn, hv in ((1, h_up), (-1, h_dn)):
            tv += [dict(set=dict(z), steps=[["Lock", *at(0.3 * sgn), 0]], expect=dict(z, **{hv: 1})),
                   dict(set=dict(z), steps=[["Lock", *at(0.3 * sgn), 0], ["Unlock", *at(0.3 * sgn), 0.3]], expect=dict(z, **{hv: 2}))]
        tv.append(dict(set=dict(z), steps=[["Lock", *at(-0.3), 0], ["LeftDrag", *at(-0.29), 0.016]], expect=dict(z, **{h_dn: 2, o_up: 1})))
    else:
        hv = h_up if mine_up else h_dn
        tv += [dict(set=dict(z), steps=[["Lock", 0, 0, 0]], expect=dict(z, **{hv: 1})),
               dict(set=dict(z), steps=[["Lock", 0, 0, 0], ["Unlock", 0, 0, 0.3]], expect=dict(z, **{hv: 2})),
               dict(set=dict(z), steps=[["Lock", 0, 0, 0], ["LeftDrag", *at(-0.01), 0.016]], expect=dict(z, **{hv: 2, o_dn: 1})),
               dict(set=dict(z), steps=[["Lock", 0, 0, 0], ["LeftDrag", *at(0.01), 0.016], ["LeftDrag", *at(0.03), 0.016]],
                    expect=dict(z, **{hv: 2, o_up: 1}))]
    return tv
# mouse rects on the visible parts (round 2)
# Put each MouseRect on the control's own visible node and highlight that node (a multi-position switch is ONE rect where the cursor half picks the direction: "(M:RelativeY) 0 > if{ up }").
RECT_PRIO = {"lever": 5, "slider": 5, "yoke_xy": 5, "knob": 4, "cmd_knob": 4, "switch_ud": 4, "switch_lr": 4, "delta": 4, "wrap": 4,
             "cmd_switch_lr": 4, "cmd_switch_ud": 4, "toggle": 3, "push": 2, "radio": 2, "command": 1}
MAX_PART_M = 0.35  # a visible part larger than this is a panel, not a control part
MAX_OWN_PART_M = 0.45  # ... unless the control itself moves it and it holds no other hot spot (emergency gear handle 37 cm)
NEAR_M = 0.02  # hot spot centre may lie this far outside the part's own mesh box
INSIDE_FRAC = 0.75  # a part with this share of its mesh box inside a larger rect part stays on its hit mesh
def place_rects(xml_mouse, tests, nodes, files, grp_info, vis_chain):
    # move rects onto visible nodes (see above); returns the new rect list; x["moved"] / x["why"] / x["hits"] set
    def drefs_up(n_):
        ds = set()
        while n_:
            ds |= {st["dataref"] for st in nodes[n_]["stages"]}
            n_ = nodes[n_]["parent"]
        return {lvar_of(d) for d in ds}
    def own_moving_part(V_, xs_, lo_, hi_):
        writes = {w for x_ in xs_ for w in re.findall(r"\(>(L:1:[^,)]+)", x_["cb"])}
        if not (drefs_up(V_) & writes):
            return False
        lines = {x_["line"] for x_ in xs_}
        pts = np.vstack(own_pts[V_])
        # another control's hot spot in the part's box blocks it only when it lies within 3 cm of the part's own vertices (an L-shaped handle's box holds switches its triangles do not cover)
        near_ = [ln for ln, c in hot_all if ln not in lines and np.all(c >= lo_ - 0.005) and np.all(c <= hi_ + 0.005)
                 and float(np.min(np.linalg.norm(pts - np.asarray(c).reshape(1, 3), axis=1))) < 0.03]
        if os.environ.get("CK_DEBUG_OWN"):
            print("  OWNPART", V_, near_, (hi_ - lo_).round(3))
        return not near_
    own = {}
    own_pts = collections.defaultdict(list)
    for stem, o in files.items():
        for d in o["draws"]:
            nn = d.get("node")
            if nn and d["role"] in ("mesh", "lit") and nn in nodes and d.get("F") is not None:
                p = draw_points(o, d, d["F"])
                own_pts[nn].append(p)
                lo, hi = p.min(0), p.max(0)
                if nn in own:
                    lo, hi = np.minimum(own[nn][0], lo), np.maximum(own[nn][1], hi)
                own[nn] = (lo, hi)
    children_of = collections.defaultdict(list)
    for nn, nd in nodes.items():
        if nd["parent"]:
            children_of[nd["parent"]].append(nn)
    # units: one per manipulator, one per grouped split switch (both halves)
    units = collections.OrderedDict()
    for i, x in enumerate(xml_mouse):
        key = ("grp",) + tuple(x["grp"]) if x.get("grp") else ("line", x["line"])
        units.setdefault(key, []).append(i)
    plan = {}
    hot_all = [(x["line"], nodes[h]["gc_felis"]) for x in xml_mouse for h in x["hits"]]
    for key, idx in units.items():
        xs = [xml_mouse[i] for i in idx]
        x0 = xs[0]
        V = x0["highlight"]
        hits = [h for x in xs for h in x["hits"]]
        size = max(x["size"] for x in xs) * (2 if key[0] == "grp" else 1)
        why = None
        strong = False  # part found by element index + word: counts as the control's own part
        spec = True  # False: found by word only for a control without an element index (Throttle ALL)
        if not V and x0["kind"] in ("lever", "slider") and not x0.get("single_half"):
            d_ = (re.search(r"\(>(L:1:[^,)]+)", x0["cb"]) or [None, ""])[1]
            want = words(d_.replace("L:1:XP_", "").replace("L:1:TU_", ""))
            idx_ = re.search(r"_(\d+)$", d_)
            cands = []
            for nn, (lo, hi) in own.items():
                nd = nodes[nn]
                if nd["role"] != "anim" or nd["file"] == MX_STEM or not nd["stages"]:
                    continue
                nd_d = nd["stages"][0]["dataref"]
                ni = re.search(r"\[(\d+)\]$", nd_d)
                if not (want & words(nd_d)) or (ni and (not idx_ or ni.group(1) != idx_.group(1))):
                    continue
                if float(np.max(hi - lo)) > MAX_PART_M:
                    continue
                if all(np.all(nodes[h]["gc_felis"] >= lo - NEAR_M) and np.all(nodes[h]["gc_felis"] <= hi + NEAR_M) for h in hits):
                    cands.append((float(np.prod(np.maximum(hi - lo, 1e-4))), nn))
            if cands:
                V = sorted(cands)[0][1]
                strong = True
                spec = bool(idx_)
        if x0.get("single_half"):
            why = "X-Plane split-switch half that does not fit a 3-position switch"
        elif not V:
            why = "no visible part found for the control"
        elif nodes[V]["role"] not in ("anim", "vis") or nodes[V]["file"] == MX_STEM:
            why = f"highlight {V} is not a visible part"
        if not why and V not in own:
            # a transform-only part (lit push buttons: the cap meshes are its LIT children): its largest meshed descendant on the hot spot carries the rect and the highlight
            desc, stack = [], [V]
            while stack:
                n_ = stack.pop()
                for c_ in children_of.get(n_, []):
                    desc.append(c_)
                    stack.append(c_)
            cands = []
            for c_ in desc:
                if c_ in own and nodes[c_]["role"] in ("anim", "vis", "lit"):
                    lo, hi = own[c_]
                    if all(np.all(nodes[h]["gc_felis"] >= lo - max(NEAR_M, size)) and np.all(nodes[h]["gc_felis"] <= hi + max(NEAR_M, size)) for h in hits):
                        cands.append((-float(np.prod(np.maximum(hi - lo, 1e-4))), c_))
            if cands:
                V = sorted(cands)[0][1]
            else:
                why = "visible part has no mesh of its own on the hot spot"
        if why:
            pass
        elif any(x["guards"] != x0["guards"] for x in xs):
            why = "the two halves differ in visibility"
        elif not set(vis_chain(V)) <= set(x0["guards"]):
            opt = re.search(r"TU_anim_(show_gns)", " ".join(vis_chain(V)))
            why = (f"the visible part belongs to one cockpit option ({opt.group(1)}); the hot spot serves both" if opt
                   else "visible part has a hide/show rule the hot spot does not have")
        else:
            lo, hi = own[V]
            far = [h for h in hits if np.any(nodes[h]["gc_felis"] < lo - max(NEAR_M, size)) or np.any(nodes[h]["gc_felis"] > hi + max(NEAR_M, size))]
            ext = float(np.max(nodes[V]["bb_felis"][1] - nodes[V]["bb_felis"][0])) if nodes[V].get("bb_felis") is not None else 0.0
            if far:
                why = "visible part lies away from the hot spot"
            elif ((ext > MAX_PART_M or (ext > max(3 * size, size + 0.03, 0.04) and x0["kind"] not in ("lever", "slider")))
                  and not (ext <= MAX_OWN_PART_M and own_moving_part(V, xs, lo, hi))):
                # levers and sliders put the rect on the whole lever; only panels are refused
                why = f"visible part ({ext * 100:.0f} cm) much larger than the hot spot ({size * 100:.0f} cm)"
        # the control that moves this part itself (its code writes the part's dataref) has the first claim on it
        mine = False
        if V and not why:
            n_, drefs = V, set()
            while n_:
                drefs |= {st["dataref"] for st in nodes[n_]["stages"]}
                n_ = nodes[n_]["parent"]
            mine = strong or bool({lvar_of(d) for d in drefs} & {w for x in xs for w in re.findall(r"\(>?(L:1:[^,)]+)", x["cb"])})
        plan[key] = dict(idx=idx, V=V, why=why, prio=3.5 if key[0] == "grp" else RECT_PRIO.get(x0["kind"], 1), size=size, line=x0["line"], mine=mine, spec=spec)
    owner = {}
    for key in sorted((k for k in plan if not plan[k]["why"]), key=lambda k: (not plan[k]["mine"], not plan[k]["spec"], -plan[k]["prio"], -plan[k]["size"], plan[k]["line"])):
        V = plan[key]["V"]
        if V in owner:
            plan[key]["why"] = f"visible part already carries the rect of Felis line {plan[owner[V]]['line']}"
        else:
            owner[V] = key
    # a part lying (mostly) inside another rect's part cannot be clicked: the outer part's triangles are hit first (sun visor slide arm inside the visor panel).
    def kin(a, b):
        for x_, y_ in ((a, b), (b, a)):
            p_ = nodes[x_]["parent"]
            while p_:
                if p_ == y_:
                    return True
                p_ = nodes[p_]["parent"]
        return False
    for V, key in list(owner.items()):
        lo, hi = own[V]
        vol = float(np.prod(np.maximum(hi - lo, 1e-4)))
        for W in owner:
            if W == V or not kin(V, W):
                continue
            lo2, hi2 = own[W]
            ov = float(np.prod(np.maximum(np.minimum(hi, hi2) - np.maximum(lo, lo2), 0)))
            if ov / vol > INSIDE_FRAC and vol < float(np.prod(np.maximum(hi2 - lo2, 1e-4))):
                plan[key]["why"] = f"visible part lies inside the part of Felis line {plan[owner[W]]['line']} ({W})"
                del owner[V]
                break
    out = []
    test_drop = set()
    for key, p in plan.items():
        xs = [xml_mouse[i] for i in p["idx"]]
        if p["why"]:
            for x in xs:
                x.update(moved=False, why=p["why"], hits=[x["node"]])
                out.append(x)
            continue
        V = p["V"]
        if key[0] != "grp":
            x = dict(xs[0], node=V, highlight=V, moved=True, why="", hits=[h for y in xs for h in y["hits"]], vis_codes=vis_chain(V), box=[own[V][0].tolist(), own[V][1].tolist()])
            if x["test"] is not None:
                x["test"]["node"] = V
            out.append(x)
            continue
        gi = grp_info[key[1:]]
        if gi.get("tri"):
            hsd, vert = gi["hs"], gi["vert"]
            xp = next(y for y in xs if y["line"] == hsd[vert]["line"])
            # click model: the cursor's sector of the rect picks the X-Plane half (vertical side when |Y| > |X|)
            vcmp = "(M:RelativeY) abs (M:RelativeX) abs > (M:RelativeY) 0 " + (">" if vert == "up" else "<") + " and"
            cb = (f"{PRESS} {ev('WheelUp')} or {ev('WheelDown')} or if{{ (O:CK_DN) ! if{{ {vcmp} if{{ 1 }} els{{ (M:RelativeX) 0 < if{{ 2 }} els{{ 3 }} }} (>O:CK_HF) }} }} "
                  f"(O:CK_HF) 1 == if{{ {hsd[vert]['cb']} }} els{{ (O:CK_HF) 2 == if{{ {hsd['left']['cb']} }} els{{ {hsd['right']['cb']} }} }}")
            flags = []
            for y in xs:
                for f in y["flags"].split("+"):
                    if f not in flags:
                        flags.append(f)
            x = dict(xp, node=V, highlight=V, cb=cb, flags="+".join(flags), cursor=dict(Cursor="Hand"), moved=True, why="",
                     hits=[h for y in xs for h in y["hits"]], vis_codes=vis_chain(V), box=[own[V][0].tolist(), own[V][1].tolist()])
            rel_of = {vert: (0.0, 0.3 if vert == "up" else -0.3), "left": (-0.3, 0.0), "right": (0.3, 0.0)}
            tvs, src = [], None
            for d_, h in hsd.items():
                tt = h["test"]
                if tt is None:
                    continue
                src = src or tt
                test_drop.add(id(tt))
                for tv in tt["tests"]:
                    tvs.append(dict(tv, rel=rel_of[d_]))
            if src is not None:
                T = dict(src, node=V, code=cb, tests=tvs, line=xp["line"])
                x["test"] = T
                tests.append(T)
            out.append(x)
            continue
        hp, hn, axis = gi["hp"], gi["hn"], gi["axis"]
        xp = next(y for y in xs if y["line"] == hp["line"])  # by line: list indices shift when rects are dropped
        rel = f"(M:Relative{axis})"
        cb = (f"{PRESS} {ev('WheelUp')} or {ev('WheelDown')} or if{{ (O:CK_DN) ! if{{ {rel} 0 > if{{ 1 }} els{{ 2 }} (>O:CK_HF) }} }} "
              f"(O:CK_HF) 2 == if{{ {hn['cb']} }} els{{ {hp['cb']} }}")
        flags = []
        for y in xs:
            for f in y["flags"].split("+"):
                if f not in flags:
                    flags.append(f)
        cur = dict(CursorUp="UpArrow", CursorDown="DownArrow", Cursor="Dynamic") if axis == "Y" else dict(CursorLeft="LeftArrow", CursorRight="RightArrow", Cursor="Dynamic")
        x = dict(xp, node=V, highlight=V, cb=cb, flags="+".join(flags), cursor=cur, moved=True, why="", hits=[h for y in xs for h in y["hits"]],
                 vis_codes=vis_chain(V), box=[own[V][0].tolist(), own[V][1].tolist()])
        tp_, tn_ = hp["test"], hn["test"]
        tvs = []
        for tt, sgn in ((tp_, 1), (tn_, -1)):
            if tt is None:
                continue
            test_drop.add(id(tt))
            for tv in tt["tests"]:
                tv = dict(tv)
                if not tv.get("rel"):
                    tv["rel"] = (0.3 * sgn, 0.3 * sgn)
                elif (tv["rel"][0 if axis == "X" else 1] > 0) != (sgn > 0):
                    continue  # a vector aimed at the other half's side: covered by that half's own vectors
                tvs.append(tv)
        src = tp_ or tn_
        T = dict(src, node=V, code=cb, tests=tvs, line=hp["line"])
        if gi.get("lock"):  # command pair: Lock model by cursor half too
            x["lock"] = gi["lock"]
            T.update(lock_code=gi["lock"]["code"], lock_flags=gi["lock"]["flags"], lock_tests=gi["lock_tests"])
        x["test"] = T
        tests.append(T)
        out.append(x)
    tests[:] = [t for t in tests if id(t) not in test_drop]
    rect_nodes = {x["node"] for x in out}
    claim = {}
    for x in out:
        if not x["moved"] or (x.get("drag") or {}).get("node"):
            continue
        Vn = x["node"]
        writes = set(re.findall(r"\(>(L:1:[^,)]+)", x["cb"]))
        if not (drefs_up(Vn) & writes):
            continue
        lo, hi = own[Vn]
        for nn, (lo2, hi2) in own.items():
            nd = nodes[nn]
            if nn in rect_nodes or nd["file"] != nodes[Vn]["file"] or nd["role"] != "anim" or nd["file"] == MX_STEM:
                continue
            if float(np.max(hi2 - lo2)) > MAX_PART_M or not (drefs_up(nn) & writes) or set(vis_chain(nn)) != set(vis_chain(Vn)):
                continue
            gap = float(np.max(np.maximum(np.maximum(lo - hi2, lo2 - hi), 0)))
            if gap <= 0.03 and (nn not in claim or gap < claim[nn][0]):
                claim[nn] = (gap, x)
    for nn, (gap, x) in sorted(claim.items()):
        out.append(dict(x, node=nn, highlight=nn, hits=[], extra_of=x["node"], box=[own[nn][0].tolist(), own[nn][1].tolist()]))
    print(f"   extra parts of one control given its rect: {len(claim)}")
    n_mv = sum(1 for x in out if x["moved"])
    print(f"rects on visible parts: {n_mv} moved, {len(out) - n_mv} kept on Felis' hit meshes "
          f"({len(xml_mouse)} rects before, {len(out)} after: split halves merged, extra hit meshes of one control dropped)")
    print("   kept because:", dict(collections.Counter(re.sub(r"\d+", "N", x["why"]) for x in out if not x["moved"])))
    # quality audit: is the part moved by the control's own dataref, and does its box cover other controls' hot spots?
    hc = [(x["line"], nodes[h]["gc_felis"]) for x in out for h in x["hits"]]
    same, other, cover = 0, [], []
    for x in out:
        if not x["moved"]:
            continue
        V = x["node"]
        drefs = set()
        n_ = V
        while n_:
            drefs |= {st["dataref"] for st in nodes[n_]["stages"]}
            n_ = nodes[n_]["parent"]
        mine = {lvar_of(d) for d in drefs}
        if mine & set(re.findall(r"\(>?(L:1:[^,)]+)", x["cb"])):
            same += 1
        else:
            other.append((x["line"], x["kind"], V))
        lo, hi = own[V]
        cov = [ln for ln, c in hc if ln != x["line"] and np.all(c >= lo) and np.all(c <= hi) and ln not in {y for y in (x.get("grp_lines") or [])}]
        if cov:
            cover.append((x["line"], V, sorted(set(cov))))
    print(f"   moved rects whose part moves with a var the control writes: {same}; others (command / geometry match): {len(other)}; "
          f"moved parts whose mesh box holds another control's hot-spot centre: {len(cover)}")
    if os.environ.get("CK_DEBUG_RECTS"):
        for o_ in other:
            print("  OTHER", o_)
        for c_ in cover:
            print("  COVER", c_)
        for x in out:
            if not x["moved"]:
                V = x["highlight"]
                kids = [n for n, nd in nodes.items() if nd["parent"] == V] if V else []
                print("  KEPT", x["line"], x["kind"], x["node"], "V=", V, "|", x["why"], "| V vis", [c[:60] for c in vis_chain(V)] if V else "",
                      "| hit guards", [c[:60] for c in x["guards"]], "| kids", [(k, nodes[k]["role"], k in own) for k in kids][:4])
    return out
def label_of(a, b=""):
    # readable tooltip from a Felis dataref/command (Felis' own 29 tooltips are used where it has them)
    a = a or ""
    if a.startswith("sim/") and not a.startswith("sim/custom/"):
        s = a.split("/")[-1]  # X-Plane names: the last element says what it is
    else:
        s = re.sub(r"^sim/custom/", "", a)
        parts = s.split("/")
        s = " ".join(parts[-2:]) if len(parts) > 1 else s  # unit + item, e.g. "OVHD alt flaps TE arm cap"
    s = s.replace("_", " ")
    s = re.sub(r"\[(\d+)\]", lambda m_: f" {int(m_.group(1)) + 1}", s)
    if b:
        s = re.sub(r"\s+(CW|CCW|UP|DN|DOWN|INC|DEC|LEFT|RIGHT|L|R)$", "", s, flags=re.I) + " (left/right)"
    s = re.sub(r"\s+", " ", re.sub(r"[^A-Za-z0-9 +\-/().,]", "", s)).strip()
    return s[:60] or "Control"
# label language twins (Tu)
def twin_of(nodes, files, name):
    # the same node in the other label set (CK_C1_x_b0123 <-> CK_C1R_x_b0123): same block of the twin file
    nd = nodes[name]
    ab = files[nd["file"]]["abbr"]
    tw_ab = TWIN_AB.get(ab) or next((a for a, r in TWIN_AB.items() if r == ab), None)
    if not tw_ab:
        return None
    tw_file = next(s for s, o in files.items() if o["abbr"] == tw_ab)
    c = [n for n, x in nodes.items() if x["file"] == tw_file and x["block"] == nd["block"] and x["role"] == nd["role"]
         and x["line"] == nd["line"]]
    return c[0] if len(c) == 1 else None
def twin_rects(xml_mouse, nodes, files):
    out, n, miss = [], 0, []
    for x in xml_mouse:
        out.append(x)
        if not x.get("moved"):
            continue
        tw = twin_of(nodes, files, x["node"])
        if tw is None:
            if files[nodes[x["node"]]["file"]]["abbr"] in set(TWIN_AB) | set(TWIN_AB.values()):
                miss.append(x["node"])
            continue
        y = dict(x, node=tw, highlight=tw, twin_of=x["node"])
        dn = (y.get("drag") or {}).get("node")
        if dn == x["node"]:
            y["drag"] = dict(y["drag"], node=tw)
        elif dn and nodes[dn]["role"] == "drag_helper":
            # helper child of a labelled part: hidden with that part, so the twin rect drags a helper on the twin part
            tp = twin_of(nodes, files, nodes[dn]["parent"])
            assert tp, f"drag helper {dn}: parent without a twin"
            th = dn + "T"
            if th not in nodes:
                assert len(th) <= MAXLEN, th
                nodes[th] = dict(nodes[dn], node=th, parent=tp)
            y["drag"] = dict(y["drag"], node=th)
        out.append(y)
        n += 1
    assert not miss, f"labelled rect parts without a twin: {miss[:5]}"
    print(f"label twins: {n} rects copied onto the other label set's part")
    return out
# writers
def write_outputs(files, nodes, tracks, controls, xml_mouse, emis, tests, show_conflicts, worst, unmapped_lit, hold_count, stages):
    for nd in nodes.values():
        nd["origin"] = [round(float(x), 5) for x in P.to_tu(nd["p0_felis"])]
        nd.pop("p0_felis", None)
        nd.pop("ext_felis", None)
        nd.pop("bb_felis", None)
        gc = nd.pop("gc_felis", None)
        if gc is not None:
            nd["geom_center"] = [round(float(x), 4) for x in P.to_tu(gc)]
    table = dict(
        meta=dict(source="Felis Tu-154M CE 2.0.6 cockpit OBJ8 files (read-only), port/cockpit/tools/gen_cockpit.py",
                  frame="Tu model frame (Blender): x port, y aft, z up, metres, origin = acf attachment point 0 / 6.7 / 70 ft",
                  rest_pose="every dataref 0, Felis key tables clamped (ck_obj8.walk); keys are relative to it",
                  keys="quat_wxyz = rotation of the node about its origin relative to the rest pose; disp = displacement of the origin; "
                       "frame = (v - vmin)/(vmax - vmin) x 100 (range tracks) or the wrapped angle in degrees (wrap tracks, Length 360)",
                  tolerance_m=TOL),
        files={s: dict(path=os.path.relpath(o["path"], FE), abbr=o["abbr"], acf_hide=o.get("acf_hide", "")) for s, o in files.items()},
        tracks=[{kk: vv for kk, vv in t.items() if kk != "sig"} for t in tracks.values()],
        emissive=emis,
        nodes=list(nodes.values()),
        controls=controls)  # written after the L:1 cross-check below (it adds the "inert" notes)
    # draw map
    with open(os.path.join(OUT, "cockpit_draw_map.csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["file", "tris_line", "tris_offset", "tris_count", "node", "role", "block", "draw_enabled", "panel_texture", "light_dref", "manip_line"])
        for stem, o in files.items():
            for d in o["draws"]:
                w.writerow([stem, d["line"], d["off"], d["cnt"], d.get("node") or "", d["role"], d["block"], int(d["enabled"]), int(d["panel"]),
                            (d["light"][2] if d["light"] else ""), (o["manips"][d["manip"]]["line"] if d["manip"] is not None else "")])
    # nodes csv
    with open(os.path.join(OUT, "cockpit_nodes.csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["node", "role", "parent", "file", "block", "obj_line", "tris", "track", "kind", "mode", "dataref", "visibility", "emissive", "origin"])
        for nd in nodes.values():
            st = nd["stages"][0] if nd["stages"] else {}
            w.writerow([nd["node"], nd["role"], nd["parent"] or "", nd["file"], nd["block"], nd["line"], nd["tris"], st.get("track", ""), st.get("kind", ""),
                        st.get("mode", ""), st.get("dataref", ""), "; ".join(nd["visibility"]["rules"]) if nd["visibility"] else "",
                        (nd.get("emissive") or {}).get("dref", ""), " ".join(f"{x:.4f}" for x in nd["origin"])])
    # L:1 vars
    use = collections.defaultdict(lambda: dict(read=set(), write=set()))
    for t in tracks.values():
        use[t["lvar"]]["read"].add("anim")
    for nd in nodes.values():
        if nd["visibility"]:
            for r in nd["visibility"]["felis"]:
                use[lvar_of(r["dref"])]["read"].add("visibility")
    for e in emis:
        use[e["lvar"]]["read"].add("emissive")
    for c in controls:
        if c["status"] == "mapped":
            for lv in c["lvars"].split():
                use[lv]["write"].add(c["kind"])
    rt_names = RT_LVARS
    cmd_names = {}
    for r in CMDX.values():
        cmd_names[r["lvar_once"]] = r
        cmd_names[r["lvar_hold"]] = r
    lv_rows, req_rows = [], []
    felis_of = {}
    for d in set([t["dataref"] for t in tracks.values()] + [r["dref"] for nd in nodes.values() if nd["visibility"] for r in nd["visibility"]["felis"]]
                 + [e["dref"] for e in emis] + [c["dataref"] for c in controls if c["dataref"]] + [c["dataref2"] for c in controls if c["dataref2"]]):
        felis_of[lvar_of(d)] = d
    for c in controls:
        for cm in (c["cmd"], c["cmd2"]):
            if cm:
                o1, h1, _ = cmd_vars(cm)
                felis_of[o1] = cm
                felis_of[h1] = cm
    for lv in sorted(use):
        u = use[lv]
        f = felis_of.get(lv, "")
        known = lv in rt_names or lv in cmd_names
        lv_rows.append([lv, f, " ".join(sorted(u["read"])), " ".join(sorted(u["write"])), "yes" if known else "no"])
        if not known:
            arr = re.match(r"^(.*)\[(\d+)\]$", f)
            hint = ""
            if arr and lvar_of(arr.group(1)) in rt_names:
                hint = f"element of {arr.group(1)}: the runtime list has only the unindexed name (REA obj_refs strips indices of animation datarefs)"
            elif f.startswith("sim/"):
                hint = "X-Plane dataref read/written by the cockpit: export it like the other sim/* rows (XP_ prefix)"
            elif lv.startswith("L:1:TU_CMD"):
                hint = "command variable (architecture 3.7 rule)"
            elif u["write"] and not u["read"]:
                hint = ("inert as in Felis: only a manipulator writes it, no Lua creates or reads it and no OBJ animates it "
                        "(X-Plane ignores the click too); no export needed")
                for c in controls:
                    if lv in c["lvars"].split() and c["status"] == "mapped":
                        c["reason"] = "inert in Felis: " + f + " is never created (the click does nothing in X-Plane either)"
            req_rows.append([lv, f, "read" if u["read"] else "", "write" if u["write"] else "", hint])
    with open(os.path.join(OUT, "cockpit_lvars.csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["lvar", "felis", "read_by", "written_by", "in_runtime_lists"])
        w.writerows(lv_rows)
    print(f"runtime cross-check against {RT_SOURCE}: {len(lv_rows)} L:1 vars used, {len(req_rows)} not in the runtime's tables")
    sem = [["(all two-way vars)", "", "", "", "XML writes the L:1 var on a click/drag; the runtime must take it as the property's new value before the "
            "Lua frame (architecture 3.7 'XML wins for that frame')"],
           ["L:1:TU_CMDH_*", "", "", "write", "press counters: +1 on press from an even count, +1 on release from an odd count "
            "(odd = held); the bridge runs the command's begin / end phases on them"],
           ["L:1:TU_CMD_*", "", "", "write", "once counters: +1 = run the command once (wheel notches, command knobs)"],
           ["array without index", "", "read", "", "an OBJ reference to an array dataref without [n] reads element 0 (X-Plane rule, inferred): export "
            "element 0 under the plain name (the runtime list already does for these names)"]]
    with open(os.path.join(OUT, "runtime_requests.csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["lvar", "felis", "read", "write", "note"])
        w.writerows(req_rows + sem)
    # contract table + controls csv (after the cross-check: it adds the "inert" notes)
    with open(os.path.join(OUT, "cockpit_anim_table.json"), "w", encoding="utf-8") as fh:
        json.dump(table, fh, indent=0, default=lambda x: x.tolist() if hasattr(x, "tolist") else float(x))
    with open(os.path.join(OUT, "cockpit_controls.csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(controls[0].keys()))
        w.writeheader()
        w.writerows(controls)
    # XML
    write_xml(nodes, tracks, xml_mouse, emis)
    write_inputs(controls)
    # tests for check_rpn.mjs
    vis_tests = []
    for nd in nodes.values():
        if nd["visibility"]:
            acf = nd["visibility"].get("acf_hide")
            cases = []
            for r in nd["visibility"]["felis"]:
                # test values from the rules of the same kind (the .acf object hide's +-0.0001 edges are not Felis OBJ values)
                vals = sorted({x for q in nd["visibility"]["felis"] if (q["dref"] == acf) == (r["dref"] == acf)
                               for x in (q["v1"], q["v2"], q["v1"] - 0.5, q["v2"] + 0.5, 0.0, (q["v1"] + q["v2"]) / 2)})
                for v in vals:
                    state = {lvar_of(rr["dref"]): (v if rr["dref"] == r["dref"] else 0.0 if rr["dref"] == nd["visibility"].get("acf_hide") else -1234.5) for rr in nd["visibility"]["felis"]}
                    vis = True
                    for rr in nd["visibility"]["felis"]:
                        x = state[lvar_of(rr["dref"])]
                        if rr["v1"] <= x <= rr["v2"]:
                            vis = rr["k"] == "S"
                    cases.append(dict(state=state, expect=1 if vis else 0))
            vis_tests.append(dict(node=nd["node"], code=nd["visibility"]["code"], cases=cases))
    anim_tests = []
    for t in tracks.values():
        cases = []
        for v in (t["vmin"] - 1, t["vmin"], 0.0, 0.5, 1.0, t["vmax"], t["vmax"] + 1, 7.3, -2.2) if t["mode"] == "range" else (-37.3, -1, 0, 0.5, 1, 7.3, 123.4, 1234.5):
            if t["mode"] == "range":
                f = min(100.0, max(0.0, (v - t["vmin"]) / (t["vmax"] - t["vmin"]) * 100))
            else:
                f = (t["slope"] * v + t["offset"]) % 360
            cases.append(dict(state={t["lvar"]: v}, expect=f))
        at = dict(track=t["track"], code=t["code"], cases=cases, wrap=t["mode"] == "wrap", lag=t.get("lag", 0), xml_wrap=t.get("xml_wrap", t["wrap"]),
                  lag_seam=bool(t.get("lag_seam")))
        if t.get("lag"):
            at["nodes"] = [[nn, nodes[nn]["file"]] for nn in t["nodes"]]
            if t.get("window_offset") is not None:
                ps = t["switch_positions"]
                vals = sorted(set(ps) | {0.0} | {(a + b) / 2 for a, b in zip(ps, ps[1:])})
                at["exact"] = [dict(state={t["lvar"]: v}, expect=min(360.0, max(0.0, t["slope"] * v + t["window_offset"]))) for v in vals]
        anim_tests.append(at)
    rects = [dict(node=x["node"], line=x["line"], cls=x["lock"]["cls"], dynamic="Cursor" in x["cursor"] and x["cursor"]["Cursor"] == "Dynamic",
                  side=any(k in x["cursor"] for k in ("CursorLeft", "CursorRight", "CursorUp", "CursorDown")),
                  gate_s=x["lock"].get("gate_s", 0), push=bool(x["lock"].get("push")), moved=x["moved"], why=x["why"], hits=x["hits"],
                  vis_codes=x.get("vis_codes", []), guard_codes=x["guards"], kind=x["kind"], box=x.get("box")) for x in xml_mouse]
    # where each rect sits (round 2): visible part or Felis' hit mesh, and the hit meshes left without a rect
    on_rect = {x["node"] for x in xml_mouse}
    drag_nodes = {x["drag"]["node"] for x in xml_mouse if x.get("drag") and x["drag"].get("node")}
    with open(os.path.join(OUT, "cockpit_rect_nodes.csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["felis_line", "kind", "rect_node", "on", "felis_hit_meshes", "why_kept_on_hit_mesh"])
        for x in xml_mouse:
            w.writerow([x["line"], x["kind"], x["node"], "visible part" if x["moved"] else "hit mesh", " ".join(x["hits"]), x["why"]])
    free = sorted(nn for nn, nd in nodes.items() if nd["role"] == "hit" and nn not in on_rect)
    with open(os.path.join(OUT, "cockpit_hit_meshes_unused.csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["node", "still_needed_as", "note"])
        for nn in free:
            w.writerow([nn, "DragNodeId" if nn in drag_nodes else "", "keep in the model (lever drag trajectory), invisible" if nn in drag_nodes
                        else "no rect any more: may be dropped from the model export"])
    print(f"hit meshes: {sum(1 for nd in nodes.values() if nd['role'] == 'hit')}, still carrying a rect {len(on_rect & {n for n, d in nodes.items() if d['role'] == 'hit'})}, "
          f"without a rect {len(free)} (of which {len(set(free) & drag_nodes)} still DragNodeId)")
    emis_tests = [dict(node=e["node"], code=e["code"], cases=[dict(state={e["lvar"]: v}, expect=(min(1.0, max(0.0, (v - e["v1"]) / (e["v2"] - e["v1"]))) if abs(e["v2"] - e["v1"]) > 1e-9 else (1.0 if v >= e["v1"] else 0.0)))
                                                                for v in (e["v1"] - 1, e["v1"], (e["v1"] + e["v2"]) / 2, e["v2"], e["v2"] + 1)]) for e in emis]
    with open(os.path.join(OUT, "rpn_tests.json"), "w", encoding="utf-8") as fh:
        json.dump(dict(mouse=tests, visibility=vis_tests, anim=anim_tests, emissive=emis_tests, rects=rects,
                       rect_classes=RECT_CLASS, gauge_files=sorted(GAUGE_FILES), throw_s=THROW_S, hold_delay=HOLD_DELAY,
                       lag_wrap_seam=LAG_WRAP_SEAM), fh)
    # coverage
    cov = coverage(files, nodes, tracks, controls, emis, show_conflicts, worst, unmapped_lit, hold_count, stages)
    cov["rects_by_lock_class"] = dict(collections.Counter(r["cls"] for r in rects))
    cov["rects_lock_false"] = sum(1 for r in rects if not RECT_CLASS[r["cls"]]["lock"])
    cov["rects_drag_scalar"] = dict(collections.Counter(g(RECT_CLASS[r["cls"]]["scalar"]) for r in rects))
    cov["rects_cursor_dynamic"] = sum(1 for r in rects if r["dynamic"])
    cov["rects_gated_steps"] = sum(1 for r in rects if r["gate_s"])
    cov["rects_right_middle_push"] = sum(1 for r in rects if r["push"])
    cov["tracks_lagged"] = dict(collections.Counter(t["mode"] for t in tracks.values() if t.get("lag")))
    cov["track_lag_values"] = dict(sorted(collections.Counter(g(t["lag"]) for t in tracks.values() if t.get("lag")).items(), key=lambda kv: -kv[1]))
    cov["hold_delay_s"] = HOLD_DELAY
    cov["rects"] = len(rects)
    cov["rects_on_visible_part"] = sum(1 for r in rects if r["moved"])
    cov["rects_on_hit_mesh_by_reason"] = dict(collections.Counter(re.sub(r"\d+", "N", r["why"]) for r in rects if not r["moved"]))
    cov["hit_meshes_without_rect"] = len(free)
    cov["hit_meshes_without_rect_still_drag_node"] = len(set(free) & drag_nodes)
    with open(os.path.join(OUT, "coverage.json"), "w", encoding="utf-8") as fh:
        json.dump(cov, fh, indent=1)
    print(json.dumps({k: v for k, v in cov.items() if k not in ("unmapped_controls", "largest_key_errors", "per_file")}, indent=1))
def write_xml(nodes, tracks, xml_mouse, emis):
    L = ['<?xml version="1.0" encoding="utf-8"?>',
         "<!-- Tu-154 interior (Felis' cockpit): GENERATED by port/cockpit/tools/gen_cockpit.py, do not edit by hand.",
         "     Raw elements as the Asobo templates expand them (ASOBO_GT_MouseRect_Impl, ASOBO_Anim_Code_Base_Template, ASOBO_Visibility_Code_Base_Template,",
         "     ASOBO_Material_Code_Base_Template), wrapper <Behaviors Version=\"2\"> like msfs/build.cjs.",
         "     Values are Felis' own (L:1 vars of the systems runtime). -->",
         '<ModelInfo guid="{7a154c0c-4b1d-4e2a-9c54-154154154c01}" version="1.1">',
         "\t<LODS>", '\t\t<LOD minSize="0" ModelFile="TU154_INTERIOR.gltf"/>', "\t</LODS>", '\t<Behaviors Version="2">']
    # animations, by group of 250 (one component each)
    tl = list(tracks.values())
    for i in range(0, len(tl), 250):
        L.append(f'\t\t<Component ID="TU154_CK_ANIMATIONS_{i // 250 + 1}">')
        for t in tl[i:i + 250]:
            rng = f"v {g(t['vmin'])}..{g(t['vmax'])} -> 0..100" if t["mode"] == "range" else f"angle = {g(t['slope'])} deg x v + {g(t['offset'])}, wrapped 0..360"
            if t.get("window_offset") is not None:
                rng = f"angle = {g(t['slope'])} deg x v + {g(t['window_offset'])} (switch positions inside 0..360, no seam), else wrapped"
            lag = f" | switch travel {THROW_S:g} s per position" if t.get("lag") else ""
            L.append(f"\t\t\t<!-- {esc(t['dataref'])} | {len(t['nodes'])} node(s) | {rng}{lag} -->")
            L.append(f'\t\t\t<Animation Name="{t["track"]}" Guid="" Length="{t["length"]}" Type="Sim" TypeParam="AutoPlay">')
            L.append("\t\t\t\t<Parameter>")
            L.append(f"\t\t\t\t\t<Code>{esc(t['code'])}</Code>")
            L.append(f"\t\t\t\t\t<Lag>{g(t.get('lag', 0))}</Lag>")
            L.append(f"\t\t\t\t\t<Wrap>{'True' if t.get('xml_wrap', t['wrap']) else 'False'}</Wrap>")
            L.append("\t\t\t\t\t<Delta>False</Delta>")
            L.append("\t\t\t\t\t<BlendWeight>1.0</BlendWeight>")
            L.append("\t\t\t\t</Parameter>")
            L.append("\t\t\t</Animation>")
        L.append("\t\t</Component>")
    # visibility
    L.append('\t\t<Component ID="TU154_CK_VISIBILITY">')
    for nd in nodes.values():
        if nd["visibility"]:
            L.append(f"\t\t\t<!-- {esc('; '.join(nd['visibility']['rules']))} -->")
            L.append(f'\t\t\t<Component ID="CKV_{nd["node"]}" Node="{nd["node"]}">')
            L.append(f"\t\t\t\t<Visibility><Parameter><Code>{esc(nd['visibility']['code'])}</Code></Parameter></Visibility>")
            L.append("\t\t\t</Component>")
    L.append("\t\t</Component>")
    # emissive
    L.append('\t\t<Component ID="TU154_CK_EMISSIVE">')
    for e in emis:
        L.append(f'\t\t\t<Component ID="CKE_{e["node"]}" Node="{e["node"]}">')
        L.append(f"\t\t\t\t<Material><EmissiveFactor><Parameter><Code>{esc(e['code'])}</Code></Parameter><OverrideBaseEmissive>True</OverrideBaseEmissive></EmissiveFactor></Material>")
        L.append("\t\t\t</Component>")
    L.append("\t\t</Component>")
    # mouse rects
    L.append('\t\t<Component ID="TU154_CK_INTERACTIONS">')
    for x in xml_mouse:
        lk = x.get("lock") if isinstance(x.get("lock"), dict) else None
        assert lk and lk.get("cls") in RECT_CLASS, f"mouse rect {x['node']} has no Lock class"
        rc = RECT_CLASS[lk["cls"]]
        grp = f"; Lock: switch {lk['group']}" if lk.get("group") else ""
        grp += f"; {lk['cls']}" + (f", drag steps wait {g(lk['gate_s'])} s for the switch" if lk.get("gate_s") else "")
        grp += f"; right / middle click: {lk['push']}" if lk.get("push") else ""
        grp += (f"; rect on the visible part (Felis hit mesh {' '.join(x['hits'])})" if x.get("moved")
                else f"; rect on Felis' hit mesh: {x.get('why', '')}")
        L.append(f"\t\t\t<!-- Felis line {x['line']}: {x['type']} -> {x['kind']}{grp} -->")
        L.append(f'\t\t\t<Component ID="CKI_{x["node"]}" Node="{x["node"]}">')
        L.append("\t\t\t\t<MouseRect>")
        cur = "".join(f"<{k}>{v}</{k}>" for k, v in x["cursor"].items())
        cur_drag = f"<IMDrag><Cursor>{lk['cursor']}</Cursor></IMDrag>" if lk else ""
        L.append(f"\t\t\t\t\t<IMCursorsInstances><IMDefault>{cur}</IMDefault>{cur_drag}</IMCursorsInstances>")
        flags_drag = f"<IMDrag>{lk['flags']}</IMDrag>" if lk else ""
        L.append(f"\t\t\t\t\t<IMMouseFlagsInstances><IMDefault>{x['flags']}</IMDefault>{flags_drag}</IMMouseFlagsInstances>")
        lab = re.sub(r"'", "", x["label"])
        L.append(f"\t\t\t\t\t<IMTooltipsInstances><IMDefault><TooltipID>{esc(lab)}</TooltipID></IMDefault><IMDrag><TooltipEntries Disabled=\"False\"><TTTitle RPN=\"True\">'{esc(lab)}'</TTTitle></TooltipEntries></IMDrag></IMTooltipsInstances>")
        L.append(f"\t\t\t\t\t<Lock>{rc['lock']}</Lock>")
        L.append("\t\t\t\t\t<LockFlagsTemporary>LeftSingle</LockFlagsTemporary>")
        if x["highlight"]:
            L.append(f"\t\t\t\t\t<HighlightNodeId>{x['highlight']}</HighlightNodeId>")
        L.append("\t\t\t\t\t<CallbackCode>")
        code_drag = f"<IMDrag>{esc(lk['code'])}</IMDrag>" if lk else ""
        L.append(f"\t\t\t\t\t\t<IMCodeInstances><IMDefault>{esc(x['cb'])}</IMDefault>{code_drag}</IMCodeInstances>")
        if x["drag"] and x["drag"]["mode"] == "Trajectory":
            L.append(f"\t\t\t\t\t\t<DragAnimName>{x['drag']['anim']}</DragAnimName>")
            L.append(f"\t\t\t\t\t\t<DragNodeId>{x['drag']['node']}</DragNodeId>")
            L.append("\t\t\t\t\t\t<DragAnimSynced>True</DragAnimSynced>")
            L.append("\t\t\t\t\t\t<DragMode>Trajectory</DragMode>")
        else:
            L.append("\t\t\t\t\t\t<DragMode>Default</DragMode>")
        L.append(f"\t\t\t\t\t\t<DragUseAnimLag>{rc['anim_lag']}</DragUseAnimLag>")
        # DragAxis: X for horizontal step/knob codes, Y for vertical switches, Any for the rest
        L.append(f"\t\t\t\t\t\t<DragAxis>{lk['axis']}</DragAxis>")
        L.append(f"\t\t\t\t\t\t<DragScalar>{g(rc['scalar'])}</DragScalar>")
        L.append("\t\t\t\t\t\t<DragFlagsLockable>LeftDrag+RightDrag+MiddleDrag</DragFlagsLockable>")
        L.append("\t\t\t\t\t</CallbackCode>")
        L.append("\t\t\t\t</MouseRect>")
        if x["update"]:
            L.append(f'\t\t\t\t<Update Frequency="30" InteractionModel="All">{esc(x["update"])}</Update>')
        L.append("\t\t\t</Component>")
    L.append("\t\t</Component>")
    L += ["\t</Behaviors>", "</ModelInfo>", ""]
    with open(os.path.join(OUT, "tu154_interior.xml"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(L))
def write_inputs(controls):
    cmds = sorted({c for row in controls if row["status"] == "mapped" for c in (row["cmd"], row["cmd2"]) if c})
    L = ['<?xml version="1.0" encoding="utf-8"?>',
         "<!-- Tu-154 cockpit command input events: GENERATED by port/cockpit/tools/gen_cockpit.py. Bindable presets",
         "     (B:TU154_<name>_Inc = command once; B:TU154_<name>_Set p0 = hold: p0 > 0 press, p0 0 release; _Dec = release) writing",
         "     the command vars (TU_CMD_* once counters, TU_CMDH_* press counters).",
         "     Syntax per SDK input-event-xml-properties + model-xml-examples. -->",
         "<ModelBehaviors>", '\t<InputEvent ID="TU154_COCKPIT_COMMANDS">', "\t\t<Presets>"]
    for c in cmds:
        once, hold, _ = cmd_vars(c)
        pid = clip("TU154_" + lname(re.sub(r"^sim/(custom/)?", "", c)), MAXLEN)
        L += [f'\t\t\t<Preset ID="{pid}">',
              f"\t\t\t\t<Tooltip><TTDescription RPN=\"True\">'{esc(label_of(c))}'</TTDescription></Tooltip>",
              f"\t\t\t\t<Value><Units>number</Units><Code>{esc(held(hold))}</Code></Value>",
              f"\t\t\t\t<Inc><Code>{esc(V(once) + ' 1 + ' + SET(once))}</Code></Inc>",
              f"\t\t\t\t<Dec><Code>{esc(hold_release(hold))}</Code></Dec>",
              f"\t\t\t\t<Set><Code>{esc('p0 0 > if{ ' + hold_press(hold) + ' } els{ ' + hold_release(hold) + ' }')}</Code>"
              f"<Parameters><Param Type=\"Float\" RPN=\"True\">p0</Param></Parameters></Set>",
              "\t\t\t</Preset>"]
    L += ["\t\t</Presets>", "\t</InputEvent>", "</ModelBehaviors>", ""]
    with open(os.path.join(OUT, "tu154_cockpit_inputs.xml"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(L))
def coverage(files, nodes, tracks, controls, emis, show_conflicts, worst, unmapped_lit, hold_count, stages):
    by_role = collections.Counter(nd["role"] for nd in nodes.values())
    hs = collections.Counter(c["status"] for c in controls)
    kinds = collections.Counter(c["kind"] for c in controls if c["status"] == "mapped")
    # physical controls = unique dataref or command pair (control_links.csv rule)
    phys = collections.OrderedDict()
    for c in controls:
        key = (c["cmd"], c["cmd2"]) if c["type"].startswith("command") else (c["dataref"], "")
        phys.setdefault(key, []).append(c)
    pst = collections.Counter()
    pkind = collections.Counter()
    for key, cs in phys.items():
        st = "mapped" if any(c["status"] == "mapped" for c in cs) else cs[0]["status"]
        pst[st] += 1
        if st == "mapped":
            pkind[" + ".join(sorted({c["kind"] for c in cs if c["status"] == "mapped"}))] += 1
    tris = collections.Counter()
    for nd in nodes.values():
        tris[nd["role"]] += nd["tris"]
    lit_blank = sum(1 for o in files.values() for d in o["draws"] if d["light"] and not d["light"][2] and d["enabled"])
    no_node = collections.Counter(d["role"] for o in files.values() for d in o["draws"] if not d.get("node"))
    return dict(
        files=len(files), animated_stages=len(stages), stage_kinds=dict(collections.Counter(s["kind"] for s in stages)),
        tracks=len(tracks), tracks_by_mode=dict(collections.Counter(t["mode"] for t in tracks.values())),
        nodes=len(nodes), nodes_by_role=dict(by_role), tris_by_role=dict(tris),
        visibility_nodes=sum(1 for nd in nodes.values() if nd["visibility"]), emissive_nodes=len(emis),
        lit_draws_with_blank_dataref=lit_blank, draws_without_node_by_role=dict(no_node),
        hot_spots=len(controls), hot_spots_by_status=dict(hs), hot_spots_by_kind=dict(kinds), hold_updates=hold_count,
        inert_as_in_felis=[c["dataref"] for c in controls if c["reason"].startswith("inert")],
        physical_controls=len(phys), physical_by_status=dict(pst), physical_mapped_by_kind=dict(pkind),
        highlight_found=sum(1 for c in controls if c["status"] == "mapped" and c["highlight"]),
        drags=dict(collections.Counter(c["drag"].split(":")[0] for c in controls if c["drag"])),
        child_show_under_hidden_parent=show_conflicts,
        max_key_error_m=round(worst[0][0], 5) if worst else 0, largest_key_errors=[(round(e, 5), n) for e, n in worst[:12]],
        unmapped_controls=[dict(line=c["line"], type=c["type"], ref=c["dataref"] or c["cmd"], reason=c["reason"]) for c in controls if c["status"] != "mapped"][:400],
        per_file={stem: dict(blocks=len(o["blocks"]) - 1, draws=len(o["draws"]), manips=len(o["manips"])) for stem, o in files.items()})
if __name__ == "__main__":
    main()
