import os, re
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
FELIS = os.path.join(ROOT, "felis_ce")
GAUGES = os.path.join(FELIS, "Custom Avionics", "engines_system", "engine_gauges.lua")
START = os.path.join(FELIS, "Custom Avionics", "start_system", "start_logic.lua")
ACF = os.path.join(FELIS, "tu154.acf")
OUT = os.path.join(ROOT, "port", "msfs", "cfg", "engines.cfg")
KGF_TO_LBF = 2.20462262
def acf():
    v = {}
    for line in open(ACF, encoding="latin-1"):
        p = line.split()
        if len(p) >= 3 and p[0] == "P":
            v[p[1]] = p[2]
    return v
def xp11_tables():
    # name -> [(sim value, gauge value, comment)] from the XP11 block of engine_gauges.lua
    src = open(GAUGES, encoding="latin-1").read()
    blk = src[src.index("if XP11 then"):]
    out = {}
    for m in re.finditer(r"\n(\w+) = \{(.*?)\}\}", blk, re.S):
        rows = []
        for r in re.finditer(r"\{\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\}\s*,?\s*--([^\n]*)", m.group(2)):
            rows.append((float(r.group(1)), float(r.group(2)), r.group(3).strip()))
        out[m.group(1)] = rows
    return out
def regimes(rows):
    return [r for r in rows if r[0] > 1 and re.match(r"(IDLE|0\.\d+|nominal|TO)\b", r[2])]
def start_consts():
    src = open(START, encoding="latin-1").read()
    return {k: float(re.search(rf"local {k} = ([\d.]+)", src).group(1)) for k in ("RPM_FOR_FUEL_IN", "RPM_FOR_IGNITER", "RPM_APD_OFF")}
def simplify(pts, n, keep):
    pts, worst = list(pts), 0.0
    while len(pts) > n:
        best = None
        for k in range(1, len(pts) - 1):
            if pts[k][0] in keep: continue
            (x0, y0), (x1, y1), (x2, y2) = pts[k - 1], pts[k], pts[k + 1]
            dev = abs(y0 + (y2 - y0) * (x1 - x0) / (x2 - x0) - y1)
            if best is None or dev < best[0]: best = (dev, k)
        worst = max(worst, best[0])
        del pts[best[1]]
    return pts, worst
AIRFLOW_TABLE = "0:0:0.1:0.2:0.3:0.4:0.5:0.6:0.7:0.8:0.9, 0:0:0:0:0:0:0:0:0:0:0, 20:3.8955:4.6573:6.0839:7.2643:8.1724:8.7426:9.3783:10.3725:11.3251:12.7861, 25:5.5036:6.0966:7.5358:8.808:9.5344:10.0556:10.6903:11.6002:12.4475:13.7595, 30:7.0918:7.5785:8.7635:10.1819:10.8384:11.4522:12.1087:12.8706:13.6751:14.8183, 35:8.7008:9.0604:10.0338:11.198:11.9389:12.7434:13.4635:14.1618:14.861:15.898, 40:10.2881:10.5423:11.2833:12.3838:13.2092:14.0982:14.8392:15.3894:16.0251:16.9141, 45:11.9389:12.0243:12.7225:13.6115:14.4796:15.453:16.194:16.6598:17.2527:17.9728, 50:13.5062:13.548:14.1618:14.9454:15.7917:16.8078:17.5706:17.8875:18.4378:18.9889, 55:15.0934:15.0934:15.6438:16.2793:17.1683:18.1417:18.9254:19.1787:19.6027:19.9623, 60:16.7025:16.7233:17.3163:17.7604:18.6076:19.4539:20.449:20.4064:20.8305:21.0211, 65:18.1844:18.3115:18.8618:19.3058:19.9833:20.8086:21.3172:21.6349:22.0154:21.9945, 70:19.8352:19.9623:20.47:20.8513:21.4016:22.1008:22.5239:22.8626:23.1796:23.0107, 75:21.486:21.6558:22.0154:22.4604:22.8835:23.4338:23.8997:24.1539:24.0903:23.9632, 80:23.2649:23.392:23.7307:24.0476:24.4081:24.9584:25.2971:25.4242:25.2753:25.2117, 85:25.2753:25.2971:25.5931:25.8265:26.0589:26.3549:26.7154:26.6518:26.5456:26.482, 90:27.4773:27.5054:27.5336:27.5627:27.5908:27.619:27.6471:27.6761:27.7043:27.7324, 95:29.1708:29.1989:29.2271:29.2562:29.2843:29.3124:29.3406:29.3696:29.3977:29.426, 100:30.5047:30.5328:30.5609:30.5892:30.6182:30.6463:30.6745:30.7026:30.7317:30.7599, 105:31.5208:31.5489:31.5771:31.6052:31.6343:31.6625:31.6906:31.7187:31.7478:31.776, 110:32.0493:32.0783:32.1065:32.1346:32.1627:32.1919:32.22:32.2481:32.2763:32.3053"
# Mach 0.8 column of the thrust table = the ground column x this: net thrust ~27 kN at 11 km, M 0.8, ISA near full N1 (Perm Motors D-30KU cruise 2750 kgf at that point), found with tools/jet_static.py
MACH08_FACTOR = 1.273
# static_thrust is the take-off thrust at the take-off regime's N1 (98.32): the bridge's throttle map (gen_throttle_map.py) commands that N1 at the take-off lever
def main():
    a = acf()
    t = xp11_tables()
    st = start_consts()
    hi_g, lo_g = regimes(t["high_gnd_table"]), regimes(t["low_gnd_table"])
    hi_c, lo_c = regimes(t["high_11km_table"]), regimes(t["low_11km_table"])
    assert len(hi_g) == len(lo_g) == len(hi_c) == len(lo_c) == 7, (len(hi_g), len(lo_g), len(hi_c), len(lo_c))
    # ground thrust per regime: the kgf figure in the high_table_start comments ("IDLE - 940 kgs - 2072", "TO - 10500 kgs")
    kgf = [float(re.search(r"([\d.]+) kgs", r[2]).group(1)) for r in regimes(t["high_table_start"])]
    to_kgf = kgf[-1]
    static_thrust = round(to_kgf * KGF_TO_LBF)
    n2_idle, n2_to = hi_g[0][0], hi_g[-1][0]
    n1_idle, n1_to = lo_g[0][0], lo_g[-1][0]
    pairs = sorted({(h[0], l[0]) for h, l in zip(hi_g, lo_g)} | {(h[0], l[0]) for h, l in zip(hi_c, lo_c)})
    pts = [(0.0, 0.0)]
    # start range: straight line from 0 to ground idle (no X-Plane figure below idle)
    for n2 in (20.0, 40.0, 60.0):
        pts.append((n2, round(n2 * n1_idle / n2_idle, 2)))
    pts += pairs
    pts.append((105.0, round(pairs[-1][1] + (105.0 - pairs[-1][0]) * (pairs[-1][1] - pairs[-2][1]) / (pairs[-1][0] - pairs[-2][0]), 2)))
    pts, worst = simplify(pts, 12, keep={0.0, 105.0, n2_idle, n2_to})
    print(" n2_to_n1: %d points, largest deviation of a dropped point %.2f N1" % (len(pts), worst))
    machs = (0.0, 0.9)
    n2n1 = ", ".join([":".join(["0"] + [f"{m:g}" for m in machs])] + [":".join([f"{n2:g}"] + [f"{n1:g}"] * len(machs)) for n2, n1 in pts])
    # thrust multiplier vs N1 (ground, Felis' kgf / TO kgf at the regime's sim N1); same in every Mach column
    th = [(0.0, 0.0)] + [(l[0], round(k / to_kgf, 4)) for l, k in zip(lo_g, kgf)]
    slope = (th[-1][1] - th[-2][1]) / (th[-1][0] - th[-2][0])
    TAIL = 0.2  # past 105 the ground slope x TAIL: the net thrust at 11 km then reaches Felis' 32 kN at the take-off regime (full slope gave 40 kN)
    for n1x in (105.0, 110.0, 115.0):  # corrected N1 reaches 114 at 11 km, M 0.8 (actual 104.9 / sqrt(theta_t 0.8486)): a table that ends at 105 made the thrust flat
        th.append((n1x, round(1.0 + (min(n1x, 105.0) - n1_to) * slope + max(n1x - 105.0, 0.0) * slope * TAIL, 4)))
    tmachs = (0.0, 0.8, 0.9)
    tfac = (1.0, MACH08_FACTOR, MACH08_FACTOR)
    thr = ", ".join([":".join(["0"] + [f"{m:g}" for m in tmachs])] + [":".join([f"{n1:g}"] + [f"{f * k:.4f}".rstrip("0").rstrip(".") for k in tfac]) for n1, f in th])
    sfc_to = float(a["acf/_SFC_full_lo_JET"])
    high_ff = round(static_thrust * sfc_to)
    idle_ff = round(high_ff * float(a["acf/_ff_rat_idle_JET"]))
    egt_c = float(a["acf/_max_EGT"])
    rankine = lambda c: round(c * 9 / 5 + 32 + 459.67, 1)
    oil_psi = float(a["acf/_nom_oilP"])
    oil_hot_c = float(a["acf/_green_hi_oilT"])
    L = []
    w = L.append
    w("; 3 x Soloviev D-30KU-154 for MSFS 2024. Generated by port/msfs/tools/gen_engines_cfg.py: edit the generator, not this file.")
    w("; MSFS has to give the X-Plane N1 / N2 / EGT / oil / fuel flow Felis' gauges were built on (bindings_phase1.lua:110-119).")
    w("; Units and table formats: SDK cfg-files/engines.cfg. Positions: MSFS datum = acf point (0, 6.70, 70.0) ft, feet.")
    w("")
    w("[VERSION]\nmajor = 1\nminor = 0\n")
    w("[GENERALENGINEDATA]")
    w("engine_type = 1                      ; jet")
    w("; Side engines: lat / vert = the fan's spin axis in Felis' engines.obj (port/model/out/ext_anim_table.json, fan node")
    w(";   origin 3.226 m port, 1.503 m down); lon 4.0 m behind the fan face (8.938 m aft). Centre engine: acf _part/1 (x 0, y 2.6, z 125 ft;")
    w(";   the side engines' acf _part/0, 2 are x -/+9.9, y 1.6, z 110 ft, within 3 ft of the fan-based positions).")
    w("Engine.0 = -42.49, -10.58, -4.93")
    w("Engine.1 = -55.00,   0.00, -4.10")
    w("Engine.2 = -42.49,  10.58, -4.93")
    w("; Thrust lines as Felis' acf (_part/0, 1, 2 _part_the 0, _part_psi -4 / 0 / +4: side engines 4 deg outboard; X-Plane psi")
    w(";   > 0 = right = SDK heading > 0, pitch > 0 up)")
    w("ThrustAnglesPitchHeading.0 = 0, -4")
    w("ThrustAnglesPitchHeading.1 = 0, 0")
    w("ThrustAnglesPitchHeading.2 = 0, 4")
    w("fuel_flow_scalar = 1.0")
    w("; full reverse = -51 % throttle: effective throttle = 1.6 x that = 0.82, N1 = 34.5 + 70.5 x 0.82 = 92 (SDK Effective Throttle), the N1 of")
    w(";   Felis' full-reverse lever (virtual lever 0.835 -> sim N1 ~91); the bridge sends it (port/systems/runtime/config.lua minThrottleLimit)")
    w("min_throttle_limit = -0.51")
    w("master_ignition_switch = 0")
    w("starter_type = 0                     ; electric in MSFS: Felis owns the APU bleed duct pressure (start_logic.lua)")
    w("min_fuel_press_for_combustion_psf = 0")
    w("max_contrail_temperature = -39.0")
    w("")
    w("[TURBINEENGINEDATA]")
    w("afterburner_available = 0")
    w("use_old_fuelflow_simvar = 0")
    w("fuel_flow_gain = 0                   ; SDK: no longer used, must be present with 0")
    w(f"static_thrust = {static_thrust}                ; takeoff {to_kgf:g} kgf (engine_gauges.lua XP11 high_table_start 'TO - 10500 kgs')")
    w("reverser_available = 1.35              ; D-30KU clamshell bucket efficiency (~50.6% gross thrust at full nozzle)")
    w("rated_N2_rpm = 11500                 ; no source: only the RPM SimVars use it; the bridge reads N2 in percent")
    w(f"; idle / takeoff: X-Plane sim N2 and N1 of Felis' ground tables (engine_gauges.lua XP11 high_gnd_table / low_gnd_table)")
    w(f"low_idle_n2 = {n2_idle:g}")
    w(f"low_idle_n1 = {n1_idle:g}")
    w(f"high_idle_n1 = {n1_idle:g}")
    w(f"high_n2 = {n2_to:g}")
    w(f"high_n1 = {n1_to:g}                       ; ignored: full_throttle_commanded_n1 replaces it [SDK]")
    w("full_throttle_commanded_n1 = 105      ; N1 the linear law commands at full throttle, above 100 % allowed [SDK]: Felis' 11 km take-off regime is sim N1 104.9")
    w("use_commanded_Ne_table = 0           ; throttle -> N2 from low_idle_n2 .. high_n2 (Felis gives no table by altitude and Mach)")
    w("use_n2_to_n1_table = 1")
    w("use_corrected_N2_from_FF_table = 0")
    w("; N2 -> N1: Felis' X-Plane pairs, ground and 11 km merged (engine_gauges.lua XP11 tables); below idle a straight line")
    w(f"n2_to_n1_table = {n2n1}")
    w("; thrust multiplier vs corrected N1: ground thrust of each Felis regime / takeoff (IDLE 940 ... TO 10500 kgf) at its")
    w(";   X-Plane sim N1. Columns Mach 0, 0.8, 0.9: the Mach 0.8 column is the ground column x %g so the net thrust at 11 km," % MACH08_FACTOR)
    w(";   M 0.8 is ~27 kN near full N1 (Perm Motors D-30KU cruise 2750 kgf; tools/jet_static.py).")
    w(f"n1_and_mach_on_thrust_table = {thr}")
    w("; ram drag = airflow x inlet area x speed; airflow ~264 kg/s at full thrust (AIRFLOW_TABLE in gen_engines_cfg.py)")
    w(f"corrected_airflow_table = {AIRFLOW_TABLE}")
    w(f"high_fuel_flow = {high_ff}               ; static_thrust x SFC at full thrust, sea level (acf _SFC_full_lo_JET {sfc_to:g})")
    w(f"idle_fuel_flow = {idle_ff}                ; {float(a['acf/_ff_rat_idle_JET']):g} x high (acf _ff_rat_idle_JET)")
    w(f"idle_high_fuel_flow = {idle_ff}")
    w(f"fuel_flow_max = {round(high_ff * 1.75)}               ; clamp 75 % above high_fuel_flow: at 11 km, M 0.8 the corrected fuel flow for N1 105 is ~1.7 x (offline, tools/jet_static.py); 1.1 x stopped N1 at 94")
    w("JET_density_on_FF_table = 0.0004601:0.1914, 0.0006139:0.2553, 0.0007365:0.3072, 0.0008893:0.3795, 0.0010651:0.4621, 0.0013546:0.5894, 0.0017553:0.7503, 0.0020481:0.8788, 0.0023769:1.0000, 0.0025191:1.0818")
    w("fuel_flow_controller_p = 1.5")
    w("fuel_flow_controller_i = 0.035")
    w("fuel_flow_controller_d = 0.03")
    w("fuel_flow_controller_iboundary = 1")
    w("fuel_flow_controller_dboundary = 50")
    w("fuel_press_max = 2376")
    w("fuel_press_tc = 2")
    w("fuel_press_tuning_constant = 1")
    w("; start: Felis opens fuel at N2 16 %, ignition at 20 %, holds the starter until 47 % itself (start_logic.lua:157-160,")
    w(";   bridge K:SET_STARTER*_HELD), so MSFS never cuts the starter on its own")
    w('ignition_auto_type = "Starter"')
    w("min_condition_lever_for_combustion = 0")
    w("starter_N1_max_pct = 12")
    w("starter_N1_rate = 2")
    w("min_n1_for_combustion = 2")
    w("n2_raw_starter = 28")
    w("n2_starter_rate = 0.14")
    w("n2_starter_max_rate = 2.0")
    w("min_n2_for_apu_bleed_air_cutoff = 200")
    w(f"min_n2_for_fuel_flow = {st['RPM_FOR_FUEL_IN']:g}")
    w(f"min_n2_for_combustion = {st['RPM_FOR_IGNITER']:g}")
    w("min_n1_for_starter_cutoff = 200")
    w("min_n2_for_starter_cutoff = 200")
    w("n1_normal_tc = 0.5")
    w("n1_start_max_rate = 1")
    w("n1_start_combustion_max_rate = 1.5")
    w("inlet_area = 17.9                    ; sqft = pi/4 x 1.455 m fan diameter squared (ru.wikipedia D-30KU table); with corrected_airflow_table gives ~264 kg/s, the only product that matters")
    w(f"egt_peak_temperature = {rankine(egt_c)}         ; Rankine = acf _max_EGT {egt_c:g} C")
    w("egt_tc = 2")
    w(f"itt_peak_temperature = {rankine(egt_c)}")
    w("itt_tc = 2")
    w("egt_tuning_constant = 1.0")
    w(f"oil_press_max = {round(oil_psi * 144)}                 ; psf = acf _nom_oilP {oil_psi:g} psi")
    w("oil_press_tc = 0.8")
    w("oil_press_tuning_constant = 1.0")
    w(f"oil_temp_heating_constant = {rankine(oil_hot_c)}    ; Rankine = acf _green_hi_oilT {oil_hot_c:g} C")
    w("oil_temp_tc = 0.3")
    w("oil_temp_tuning_constant = 1.0")
    w("")
    w("[JET_ENGINE]\nthrust_scalar = 1.0\n")
    w("[DISABLED_CONTROLS]")
    w("DisableFuelValveControls = 0         ; the bridge opens / cuts fuel with MIXTURE*_RICH / _LEAN (bindings_phase1.lua)")
    w("DisableMixtureControls = 0")
    open(OUT, "w", encoding="utf-8", newline="\n").write("\n".join(L) + "\n")
    print("wrote", OUT)
    print(" static_thrust", static_thrust, "idle N2/N1", n2_idle, n1_idle, "TO N2/N1", n2_to, n1_to, "high_ff", high_ff, "idle_ff", idle_ff)
    print(" n2_to_n1", n2n1)
    print(" thrust", thr)
if __name__ == "__main__":
    main()
