# Offline physics, geometry, contact-point, fuel-system, and D-30KU-154 engine validator for Tu-154M.
import configparser, json, math, os, re, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
CFG_DIR = os.path.join(ROOT, "port", "msfs", "cfg")
ACF_PATH = os.path.join(ROOT, "felis_ce", "tu154.acf")
GEARS_OBJ = os.path.join(ROOT, "felis_ce", "objects", "gears.obj")
PARKED_PATH = os.path.join(ROOT, "port", "model", "state", "parked_state.json")
sys.path.insert(0, os.path.join(ROOT, "port", "cockpit", "tools"))
import ck_obj8 as P
FT = 3.280839895
LB_PER_GAL = 6.7  # Jet-A1 standard MSFS density
def parse_cfg(path):
    cp = configparser.ConfigParser(interpolation=None, strict=False, inline_comment_prefixes=(";",))
    cp.optionxform = str
    cp.read(path, encoding="utf-8")
    return cp
def parse_acf():
    return {
        l.split()[1]: " ".join(l.split()[2:])
        for l in open(ACF_PATH, errors="ignore")
        if l.startswith("P ") and len(l.split()) >= 3
    }
def measure_gears_obj():
    o = P.parse(GEARS_OBJ)
    pk = json.load(open(PARKED_PATH, encoding="utf-8"))
    un = dict(pk)
    un.update({
        "sim/custom/anim/lg/front_defl": 0.0,
        "sim/custom/anim/lg/main_pos_left": -1.0,
        "sim/custom/anim/lg/main_pos_right": -1.0,
        "sim/custom/anim/lg/main_rot_left": 0.0,
        "sim/custom/anim/lg/main_rot_right": 0.0,
    })
    out = {}
    for lb, st in [("parked", pk), ("unloaded", un)]:
        inf = P.walk(o["blocks"], st, extrapolate=True)
        pts = []
        for b in o["blocks"]:
            for i, (k, it) in enumerate(b.items):
                if k == "draw" and it["enabled"]:
                    F, V = inf[b.id]["pre"][i]
                    if not V:
                        continue
                    u = np.unique(o["IDX"][it["off"] : it["off"] + it["cnt"]])
                    p = o["VT"][u, :3]
                    pts.append(P.to_tu((F @ np.c_[p, np.ones(len(p))].T).T[:, :3]))
        A = np.vstack(pts)
        for nm, S in [
            ("nose", A[A[:, 1] < -10]),
            ("main_L", A[(A[:, 1] > -5) & (A[:, 0] > 2)]),
            ("main_R", A[(A[:, 1] > -5) & (A[:, 0] < -2)]),
        ]:
            lo = S[S[:, 2] < S[:, 2].min() + 0.05]
            out[f"{lb}_{nm}"] = (
                -float(lo[:, 1].mean()) * FT,
                -float(lo[:, 0].mean()) * FT,
                float(S[:, 2].min()) * FT,
            )
    return out
def parse_kv_line(val):
    d = {}
    for part in val.split("#"):
        if ":" in part:
            k, v = part.split(":", 1)
            d[k.strip()] = v.strip()
    return d
def main():
    fm = parse_cfg(os.path.join(CFG_DIR, "flight_model.cfg"))
    eng = parse_cfg(os.path.join(CFG_DIR, "engines.cfg"))
    acf = parse_acf()
    gears = measure_gears_obj()
    errs = []
    wb = fm["WEIGHT_AND_BALANCE"]
    empty_lb = float(wb["empty_weight"])
    mtow_lb = float(wb["max_gross_weight"])
    acf_empty = float(acf["acf/_m_empty"])
    # MTOW from the real RLE 2.5.1(2), 100 t
    rle_mtow = 100000.0 / 0.45359237
    if abs(empty_lb - acf_empty) > 5.0:
        errs.append(f"empty_weight {empty_lb} != acf {acf_empty:.1f}")
    if abs(mtow_lb - rle_mtow) > 5.0:
        errs.append(f"max_gross_weight {mtow_lb} != RLE 100 t ({rle_mtow:.1f} lb)")
    # Verify MOI from acf radii of gyration
    m_slug = acf_empty / 32.17405
    exp_moi = {
        "empty_weight_pitch_MOI": m_slug * float(acf["acf/_Jxx_unitmass"]) ** 2,
        "empty_weight_roll_MOI": m_slug * float(acf["acf/_Jzz_unitmass"]) ** 2,
        "empty_weight_yaw_MOI": m_slug * float(acf["acf/_Jyy_unitmass"]) ** 2,
    }
    for k, ev in exp_moi.items():
        gv = float(wb[k])
        if abs(gv - ev) / ev > 0.01:
            errs.append(f"{k}={gv:.0f} deviates >1% from acf radius-of-gyration {ev:.0f}")
    cp = fm["CONTACT_POINTS"]
    pts = {}
    for idx, nm in [(0, "nose"), (1, "main_L"), (2, "main_R")]:
        raw_pt = cp[f"point.{idx}"].split("#Properties:")[-1]
        vals = [float(x.strip()) for x in raw_pt.split(",")]
        lon, lat, vert_unloaded, stat_comp, ratio, damp = vals[1], vals[2], vals[3], vals[8], vals[9], vals[10]
        vert_parked = vert_unloaded + stat_comp
        g_lon, g_lat, g_vert = gears[f"parked_{nm}"]
        _u_lon, _u_lat, u_vert = gears[f"unloaded_{nm}"]
        # mains: the contact point is the bogie pivot, 0.73 ft ahead of the tyre-bottom centre in gears.obj
        g_lon += 0.73 if nm != "nose" else 0.0
        if abs(lon - g_lon) > 0.35 or abs(lat - g_lat) > 0.25 or abs(vert_parked - g_vert) > 0.15:
            errs.append(
                f"point.{idx} ({nm}) parked=({lon:.2f},{lat:.2f},{vert_parked:.2f}) vs gears.obj=({g_lon:.2f},{g_lat:.2f},{g_vert:.2f})"
            )
        if abs(vert_unloaded - u_vert) > 0.15:
            errs.append(
                f"point.{idx} ({nm}) unloaded vert={vert_unloaded:.2f} vs gears.obj={u_vert:.2f}"
            )
        if not (1.5 <= ratio <= 2.8) or not (0.6 <= damp <= 1.0):
            errs.append(f"point.{idx} spring ratio={ratio} or damping={damp} out of stable range")
        pts[nm] = (lon, lat, vert_parked)
    # Check static_cg_height & static_pitch consistency
    scgh = float(cp["static_cg_height"])
    spitch = float(cp["static_pitch"])
    exp_pitch = math.degrees(math.atan2(abs(pts["main_L"][2]) - abs(pts["nose"][2]), pts["nose"][0] - pts["main_L"][0]))
    if abs(spitch - exp_pitch) > 0.15:
        errs.append(f"static_pitch {spitch:.2f} deg != gear geometry {exp_pitch:.2f} deg")
    # static_cg_height = the empty CG's height above the ground when parked (SDK: CG altitude at rest), not the datum's
    cg_z = float(wb["empty_weight_CG_position"].split(",")[2])
    exp_cgh = cg_z - pts["main_L"][2]
    if abs(scgh - exp_cgh) > 0.10:
        errs.append(f"static_cg_height {scgh:.2f} ft != empty CG height above parked mains {exp_cgh:.2f} ft")
    fs = fm["FUEL_SYSTEM"]
    if fs.get("Version") != "Latest":
        errs.append("FUEL_SYSTEM Version must be Latest")
    acf_fuel_lb = float(acf["acf/_m_fuel_max_tot"])
    total_gal = 0.0
    tanks_info = []
    for i in range(1, 7):
        tkey = f"Tank.{i}"
        if tkey not in fs:
            errs.append(f"FUEL_SYSTEM missing {tkey}")
            continue
        kv = parse_kv_line(fs[tkey])
        cap = float(kv["Capacity"])
        pos = [float(x) for x in kv["Position"].split(",")]
        total_gal += cap
        acf_i = i - 1
        exp_cap = acf_fuel_lb * float(acf[f"acf/_tank_rat/{acf_i}"]) / LB_PER_GAL
        if abs(cap - exp_cap) > 2.0:
            errs.append(f"{tkey} capacity {cap:.1f} gal != acf {exp_cap:.1f} gal")
        exp_lon = 70.0 - float(acf[f"acf/_tank_xyz/{acf_i},2"])
        # tanks 1, 2, 3: lon from Felis' load sheet index; tank 4 (acf 9.01, sheet 9.02) stays on acf
        sheet_idx = {1: -0.0011993, 3: -0.0000509, 4: -0.0000509, 5: 0.0014161, 6: 0.0014161}.get(i)
        if sheet_idx is not None:
            mac_ft = 5.28 / 0.3048
            exp_lon = (70.0 - float(acf["acf/_cgZ"])) + 0.25 * mac_ft - 0.40 * mac_ft - sheet_idx * 37895.0 * mac_ft / 100.0
        exp_lat = float(acf[f"acf/_tank_xyz/{acf_i},0"])
        exp_vert = float(acf[f"acf/_tank_xyz/{acf_i},1"]) - 6.7
        if abs(pos[0] - exp_lon) > 0.05 and sheet_idx is not None or abs(pos[0] - exp_lon) > 0.15 or abs(pos[1] - exp_lat) > 0.15 or abs(pos[2] - exp_vert) > 0.15:
            errs.append(f"{tkey} pos {pos} != acf ({exp_lon:.2f},{exp_lat:.2f},{exp_vert:.2f})")
        tanks_info.append((kv["Name"], cap * LB_PER_GAL, pos[0]))
    total_fuel_lb = total_gal * LB_PER_GAL
    if abs(total_fuel_lb - acf_fuel_lb) > 20.0:
        errs.append(f"total fuel {total_fuel_lb:.1f} lb != acf {acf_fuel_lb:.1f} lb")
    # Check CG envelope (Empty, ZFW with full payload, Typical 50% fuel, Full fuel)
    cg_empty = float(wb["empty_weight_CG_position"].split(",")[0])
    cg_fwd_lim = float(wb["CG_forward_limit"])
    cg_aft_lim = float(wb["CG_aft_limit"])
    mac = 5.28 / 0.3048
    lemac_lon = (70.0 - float(acf["acf/_cgZ"])) + 0.25 * mac
    def pct_mac(cg_lon):
        return (lemac_lon - cg_lon) / mac
    # empty CG = Felis load sheet: initial index 72.03 at the empty mass
    def felis_cg(w_kg, index):
        z = (w_kg - 54000.0) / 20000.0
        lo, hi = 60.0 - 34.3, 60.0 - 24.8
        b = ((60.0 - index) * lo) / (z * hi - z * lo + lo)
        return 40.0 - b * (40.0 - 22.0) / lo
    # station arms = Felis load sheet item indices: its chart is 37895 x MAC / 100 kg ft per index unit about the 40 % MAC point (calc_CG), so arm = x40 - index_per_kg x that
    k_idx = 37895.0 * mac / 100.0
    x40 = lemac_lon - 0.40 * mac
    galley = (525 * (x40 + 0.413 / 75 * k_idx) + 500 * (x40 + 0.0059 * k_idx) + 500 * (x40 + 0.0053 * k_idx)) / 1525
    sheet = {3: galley, 4: x40 + 0.63 / 75 * k_idx, 5: x40 + 0.49 / 75 * k_idx, 6: x40 + 0.17 / 75 * k_idx,
             7: x40 - 0.04 / 75 * k_idx, 8: x40 - 0.18 / 75 * k_idx, 9: x40 + 0.0050667 * k_idx, 10: x40 - 0.0014933 * k_idx}
    for i, want in sheet.items():
        got = float(wb[f"station_load.{i}"].split(",")[1])
        if abs(got - want) > 0.05:
            errs.append(f"station_load.{i} lon {got:.2f} != Felis load sheet {want:.2f} ft")
    exp_empty_pct = felis_cg(empty_lb * 0.45359237, 72.03)
    if abs(pct_mac(cg_empty) * 100 - exp_empty_pct) > 0.5:
        errs.append(f"empty CG {pct_mac(cg_empty)*100:.1f}% MAC != Felis load sheet {exp_empty_pct:.1f}%")
    stations = []
    for i in range(int(wb["max_number_of_stations"])):
        parts = [x.strip() for x in wb[f"station_load.{i}"].split(",")]
        stations.append((float(parts[0]), float(parts[1])))
    def calc_cg(payload_frac, fuel_frac):
        w = empty_lb
        m = empty_lb * cg_empty
        for sw, slon in stations:
            w += sw * payload_frac
            m += sw * payload_frac * slon
        for _nm, fw, flon in tanks_info:
            w += fw * fuel_frac
            m += fw * fuel_frac * flon
        return w, m / w, pct_mac(m / w)
    cg_cases = {}
    for label, pf, ff in [("empty", 0.0, 0.0), ("zfw", 1.0, 0.0), ("typical", 0.85, 0.50), ("heavy", 1.00, 0.86)]:
        w, cglon, pm = calc_cg(pf, ff)
        cg_cases[label] = {"weight_lb": round(w, 0), "cg_lon_ft": round(cglon, 2), "pct_mac": round(pm * 100, 1)}
        # the empty aircraft is not flown: only the ground tip-over limit applies (RLE 2.5.3, 52.5 % MAC)
        aft = 0.525 if label == "empty" else cg_aft_lim
        if not (cg_fwd_lim <= pm <= aft):
            errs.append(f"CG case '{label}': {pm*100:.1f}% MAC outside [{cg_fwd_lim*100:.0f}%, {aft*100:.1f}%]")
    # ground: CG ahead of the main gear with margin, nose wheel load share, incl. aft-only loadings
    main_lon, nose_lon = pts["main_L"][0], pts["nose"][0]
    st_aft = [(sw, slon) for sw, slon in stations if slon < main_lon + 15.0]
    tk_aft = [(fw, flon) for _nm, fw, flon in tanks_info if flon < 0]
    gnd = {}
    for label, items in [
        ("empty", []),
        ("aft tanks", tk_aft),
        ("aft tanks + aft stations", tk_aft + st_aft),
        ("full", [(sw, slon) for sw, slon in stations] + [(fw, flon) for _n, fw, flon in tanks_info]),
    ]:
        w = empty_lb + sum(x for x, _ in items)
        cg = (empty_lb * cg_empty + sum(x * p for x, p in items)) / w
        nose = (cg - main_lon) / (nose_lon - main_lon)
        gnd[label] = {"cg_lon_ft": round(cg, 2), "nose_load_pct": round(nose * 100, 1)}
        if cg - main_lon < 0.5:
            errs.append(f"ground '{label}': CG {cg:.2f} ft is < 0.5 ft ahead of the mains {main_lon:.2f} (tip-over)")
        if label == "full" and not 0.05 <= nose <= 0.15:
            errs.append(f"ground 'full': nose wheel load {nose*100:.1f}% outside 5..15 %")
    ge = eng["GENERALENGINEDATA"]
    te = eng["TURBINEENGINEDATA"]
    je = eng["JET_ENGINE"]
    for i in range(3):
        if f"Engine.{i}" not in ge:
            errs.append(f"engines.cfg missing Engine.{i}")
    if int(ge["engine_type"]) != 1:
        errs.append("engine_type must be 1 (jet)")
    if abs(float(te["static_thrust"]) - 23148.0) > 100.0:
        errs.append(f"static_thrust {te['static_thrust']} != 23148 lbf")
    # high fuel flow = static thrust x X-Plane's full-thrust sea-level SFC
    sfc = float(te["high_fuel_flow"]) / float(te["static_thrust"])
    if abs(sfc - float(acf["acf/_SFC_full_lo_JET"])) > 0.01:
        errs.append(f"high_fuel_flow / static_thrust = {sfc:.3f} != acf SFC {acf['acf/_SFC_full_lo_JET']}")
    if float(te["reverser_available"]) <= 0 or float(ge["min_throttle_limit"]) >= 0:
        errs.append("thrust reverser not enabled cleanly in engines.cfg")
    # X-Plane sim idle / takeoff N2, N1 that Felis' gauges expect (engine_gauges.lua XP11 ground tables)
    for k, want in (("low_idle_n2", 73.78), ("low_idle_n1", 34.5), ("high_n2", 99.52), ("high_n1", 98.32)):
        if abs(float(te[k]) - want) > 0.01:
            errs.append(f"{k} {te[k]} != Felis X-Plane {want}")
    # SDK 2D tables: first row = 0 : column keys, every row the same length (cfg-files/engines.cfg)
    for k in ("n2_to_n1_table", "n1_and_mach_on_thrust_table"):
        rows = [r.strip().split(":") for r in te[k].split(",")]
        if float(rows[0][0]) != 0 or len({len(r) for r in rows}) != 1 or len(rows[0]) < 3:
            errs.append(f"{k} is not an SDK 2D table (header 0:col:col..., equal rows)")
        if any(float(b[0]) <= float(a[0]) for a, b in zip(rows[1:], rows[2:])):
            errs.append(f"{k} row keys not ascending")
    # units the SDK states: psf, Rankine
    if not 2000 < float(te["oil_press_max"]) < 15000:
        errs.append(f"oil_press_max {te['oil_press_max']} is not psf (SDK)")
    for k in ("egt_peak_temperature", "oil_temp_heating_constant"):
        if float(te[k]) < 491.67:
            errs.append(f"{k} {te[k]} is below 0 C in Rankine (SDK unit)")
    # Verify flaps detents match Tu-154M (0, 15, 28, 36, 45)
    fl0 = fm["FLAPS.0"]
    exp_flaps = [0.0, 15.0, 28.0, 36.0, 45.0]
    for i, ef in enumerate(exp_flaps):
        got_f = float(fl0[f"flaps-position.{i}"].split(",")[0])
        if abs(got_f - ef) > 0.1:
            errs.append(f"FLAPS.0 position.{i} = {got_f} != {ef}")
    rep = {
        "weights_lb": {"empty": empty_lb, "mtow": mtow_lb, "max_fuel": round(total_fuel_lb, 1)},
        "mac_ft": round(mac, 2),
        "lemac_lon_ft": round(lemac_lon, 2),
        "cg_cases": cg_cases,
        "ground": gnd,
        "gear_parked_ft": {k: [round(x, 2) for x in v] for k, v in pts.items()},
        "fuel_tanks": len(tanks_info),
        "engines": 3,
        "errors": errs,
    }
    print(json.dumps(rep, indent=2))
    if errs:
        print(f"FAIL FLIGHT-MODEL-CHECK: {len(errs)} error(s)", file=sys.stderr)
        sys.exit(1)
    print(f"PASS FLIGHT-MODEL-CHECK: {len(tanks_info)} tanks ({round(total_fuel_lb)} lb), 3x D-30KU-154, MAC {mac:.2f} ft, CG {cg_cases['empty']['pct_mac']}%..{cg_cases['typical']['pct_mac']}%..{cg_cases['heavy']['pct_mac']}% MAC")
if __name__ == "__main__":
    main()
