// Tu-154M 3D EFB — Weight, Balance & 6-Tank Fuel application (GPL-3).
function tu154LoadApp(efb, host) {
  var t = efb.t().load;
  var LIMITS = {
    crew: 5, cabin: 10, z1: 18, z2: 44, z4: 48, z5: 42, z6: 14,
    c1: 12900, c2: 10400, kit: 1000, varw: 1000,
    t1: 3300, t2L: 9500, t2R: 9500, t3L: 5405, t3R: 5405, t4: 6595
  };
  function calcCg(weight, idx) {
    var MID_CG = 40, MID_POS = 60, MIN_W = 54000, MAX_W = 74000;
    var MIN_CG = 22, LOW_P = 25.7, HIGH_P = 35.2;
    var z = (weight - MIN_W) / (MAX_W - MIN_W);
    var denom = z * HIGH_P - z * LOW_P + LOW_P;
    if (Math.abs(denom) < 1e-6) return 28;
    var b = ((MID_POS - idx) * LOW_P) / denom;
    return MID_CG - b * (MID_CG - MIN_CG) / LOW_P;
  }
  function stabBand(cg) {
    if (cg > 32) return t.stabAft;
    if (cg >= 24) return t.stabCtr;
    return t.stabFwd;
  }
  function stepRow(id, label) {
    return (
      '<div class="ld-row">' +
        '<span class="ld-lbl">' + label + '</span>' +
        '<div class="ld-ctl">' +
          '<div class="w2k-btn ld-step" id="' + id + '_m" data-input-group="TU154_EFB">-</div>' +
          '<div class="bevel-in ld-val" id="' + id + '_v" data-input-group="TU154_EFB">0</div>' +
          '<div class="w2k-btn ld-step" id="' + id + '_p" data-input-group="TU154_EFB">+</div>' +
        '</div>' +
      '</div>'
    );
  }
  function tankRow(id, label) {
    return (
      '<div class="ld-tank-row">' +
        '<span class="ld-tank-lbl">' + label + '</span>' +
        '<div class="bevel-in ld-bar-wrap"><div class="ld-bar-fill" id="' + id + '_bar"></div></div>' +
        '<div class="ld-ctl">' +
          '<div class="w2k-btn ld-step" id="' + id + '_m" data-input-group="TU154_EFB">-</div>' +
          '<div class="bevel-in ld-val sm" id="' + id + '_v" data-input-group="TU154_EFB">0</div>' +
          '<div class="w2k-btn ld-step" id="' + id + '_p" data-input-group="TU154_EFB">+</div>' +
        '</div>' +
      '</div>'
    );
  }
  host.innerHTML =
    '<div class="w2k-cols">' +
    // Left Column: Cabin Zones, Cargo & Presets
    '<div class="w2k-col" style="flex:0.96 1 0">' +
      '<div class="w2k-group">' +
        '<div class="w2k-group-title">' + t.grpPax + '</div>' +
        '<div class="w2k-btn-pair" style="margin-bottom:6px">' +
          '<div class="w2k-btn ld-preset" id="ldPreEmpty" data-input-group="TU154_EFB">' + t.preEmpty + '</div>' +
          '<div class="w2k-btn ld-preset" id="ldPreHalf" data-input-group="TU154_EFB">' + t.preHalf + '</div>' +
          '<div class="w2k-btn ld-preset" id="ldPreFull" data-input-group="TU154_EFB">' + t.preFull + '</div>' +
          '<div class="w2k-btn ld-preset" id="ldPreSb" data-input-group="TU154_EFB">SimBrief</div>' +
        '</div>' +
        stepRow("ldCrew", t.crew) +
        stepRow("ldCabin", t.cabin) +
        stepRow("ldZ1", t.z1) +
        stepRow("ldZ2", t.z2) +
        stepRow("ldZ4", t.z4) +
        stepRow("ldZ5", t.z5) +
        stepRow("ldZ6", t.z6) +
      '</div>' +
      '<div class="w2k-group" style="flex:1 1 auto">' +
        '<div class="w2k-group-title">' + t.grpCargo + '</div>' +
        stepRow("ldC1", t.c1) +
        stepRow("ldC2", t.c2) +
        stepRow("ldKit", t.kit) +
        stepRow("ldVar", t.varw) +
      '</div>' +
    '</div>' +
    // Right Column: 6-Tank Fuel + Weight & CG Summary + Load Buttons
    '<div class="w2k-col" style="flex:1.04 1 0">' +
      '<div class="w2k-group">' +
        '<div class="w2k-group-title">' + t.grpFuel + '</div>' +
        '<div class="ld-row" style="margin-bottom:6px">' +
          '<span class="ld-lbl" style="font-weight:700">' + t.totalFuelSet + '</span>' +
          '<div class="ld-ctl">' +
            '<div class="w2k-btn ld-step" id="ldTotM" data-input-group="TU154_EFB">-</div>' +
            '<div class="bevel-in ld-val wide" id="ldTotV" data-input-group="TU154_EFB">0 kg</div>' +
            '<div class="w2k-btn ld-step" id="ldTotP" data-input-group="TU154_EFB">+</div>' +
            '<div class="w2k-btn" style="height:28px;padding:0 8px;margin-left:6px;font-size:13px" id="ldDist" data-input-group="TU154_EFB">' + t.btnDist + '</div>' +
          '</div>' +
        '</div>' +
        tankRow("ldT1", t.t1) +
        tankRow("ldT2L", t.t2L) +
        tankRow("ldT2R", t.t2R) +
        tankRow("ldT3L", t.t3L) +
        tankRow("ldT3R", t.t3R) +
        tankRow("ldT4", t.t4) +
      '</div>' +
      '<div class="w2k-group" style="flex:1 1 auto">' +
        '<div class="w2k-group-title">' + t.grpSummary + '</div>' +
        '<div class="bevel-in w2k-readout ld-sum">' +
          '<div class="w2k-kv"><span class="k">' + t.sPax + '</span><span class="v" id="ldSumPax">--</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.sDow + '</span><span class="v" id="ldSumDow">--</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.sZfw + '</span><span class="v" id="ldSumZfw">--</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.sTow + '</span><span class="v" id="ldSumTow">--</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.sStab + '</span><span class="v" id="ldSumStab">--</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.sOnBoard + '</span><span class="v" id="ldSumOnBoard">--</span></div>' +
        '</div>' +
        '<div class="ld-cg-wrap">' +
          '<div class="ld-cg-hdr"><span>' + t.cgEnv + '</span><span id="ldCgTxt">-- % MAC</span></div>' +
          '<div class="bevel-in ld-cg-bar">' +
            '<div class="ld-cg-safe"></div>' +
            '<div class="ld-cg-pin" id="ldCgPin"></div>' +
          '</div>' +
          '<div class="ld-cg-scale"><span>18%</span><span>24% ' + t.stabFwd + '/' + t.stabCtr + '</span><span>32% ' + t.stabAft + '</span><span>40%</span></div>' +
        '</div>' +
        '<div class="w2k-btn-pair" style="margin-top:auto;margin-bottom:0;padding-top:6px">' +
          '<div class="w2k-btn" id="ldFast" data-input-group="TU154_EFB">' + t.btnFast + '</div>' +
          '<div class="w2k-btn" id="ldSlow" data-input-group="TU154_EFB">' + t.btnSlow + '</div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  var pending = {};
  function readL(lvar) {
    var p = pending[lvar];
    if (p && Date.now() < p.until) return p.v;
    return efb.getL(lvar);
  }
  function writeL(lvar, v) {
    pending[lvar] = { v: v, until: Date.now() + 300 };
    efb.setL(lvar, v);
  }
  function bindStepper(id, lvar, step, minV, maxV, kpTitle) {
    efb.press(q(id + "_m"), function () {
      var v = Math.max(minV, Math.round(readL(lvar) - step));
      writeL(lvar, v);
      update();
    });
    efb.press(q(id + "_p"), function () {
      var v = Math.min(maxV, Math.round(readL(lvar) + step));
      writeL(lvar, v);
      update();
    });
    efb.press(q(id + "_v"), function () {
      efb.openKeypad(kpTitle, String(Math.round(readL(lvar))), function (str) {
        var n = Math.max(minV, Math.min(maxV, Number(str) || 0));
        writeL(lvar, Math.round(n));
        update();
      });
    });
  }
  function distributeFuel(totalKg) {
    // Tu-154M RLE CG-balanced fill schedule: Tank 1 -> 3L/3R to 1725 -> 2L/2R/3L/3R equally up to 3L/3R full -> 2L/2R -> Tank 4
    var rem = Math.max(0, Math.min(39750, Math.round(totalKg)));
    var t1 = Math.min(LIMITS.t1, rem); rem -= t1;
    var s1 = Math.min(1725, Math.floor(rem / 2));
    var t3L = s1, t3R = s1; rem -= s1 * 2;
    var s2 = Math.min(3680, Math.floor(rem / 4));
    var t2L = s2, t2R = s2;
    t3L = Math.min(LIMITS.t3L, t3L + s2);
    t3R = Math.min(LIMITS.t3R, t3R + s2);
    rem -= s2 * 4;
    var s3 = Math.min(LIMITS.t2L - t2L, Math.floor(rem / 2));
    t2L += s3; t2R += s3; rem -= s3 * 2;
    var t4 = Math.min(LIMITS.t4, rem);
    writeL("TU_payload_tank_1", t1);
    writeL("TU_payload_tank_2L", t2L);
    writeL("TU_payload_tank_2R", t2R);
    writeL("TU_payload_tank_3L", t3L);
    writeL("TU_payload_tank_3R", t3R);
    writeL("TU_payload_tank_4", t4);
  }
  bindStepper("ldCrew", "TU_payload_crew_num", 1, 2, LIMITS.crew, t.crew);
  bindStepper("ldCabin", "TU_payload_cabin_num", 1, 0, LIMITS.cabin, t.cabin);
  bindStepper("ldZ1", "TU_payload_zone_1", 2, 0, LIMITS.z1, t.z1);
  bindStepper("ldZ2", "TU_payload_zone_2", 4, 0, LIMITS.z2, t.z2);
  bindStepper("ldZ4", "TU_payload_zone_4", 4, 0, LIMITS.z4, t.z4);
  bindStepper("ldZ5", "TU_payload_zone_5", 4, 0, LIMITS.z5, t.z5);
  bindStepper("ldZ6", "TU_payload_zone_6", 2, 0, LIMITS.z6, t.z6);
  bindStepper("ldC1", "TU_payload_cargo_1", 500, 0, LIMITS.c1, t.c1);
  bindStepper("ldC2", "TU_payload_cargo_2", 500, 0, LIMITS.c2, t.c2);
  bindStepper("ldKit", "TU_payload_kitchens", 100, 0, LIMITS.kit, t.kit);
  bindStepper("ldVar", "TU_payload_various", 100, 0, LIMITS.varw, t.varw);
  bindStepper("ldT1", "TU_payload_tank_1", 300, 0, LIMITS.t1, t.t1);
  bindStepper("ldT2L", "TU_payload_tank_2L", 500, 0, LIMITS.t2L, t.t2L);
  bindStepper("ldT2R", "TU_payload_tank_2R", 500, 0, LIMITS.t2R, t.t2R);
  bindStepper("ldT3L", "TU_payload_tank_3L", 500, 0, LIMITS.t3L, t.t3L);
  bindStepper("ldT3R", "TU_payload_tank_3R", 500, 0, LIMITS.t3R, t.t3R);
  bindStepper("ldT4", "TU_payload_tank_4", 500, 0, LIMITS.t4, t.t4);
  function curTotalFuel() {
    return Math.round(
      readL("TU_payload_tank_1") + readL("TU_payload_tank_2L") + readL("TU_payload_tank_2R") +
      readL("TU_payload_tank_3L") + readL("TU_payload_tank_3R") + readL("TU_payload_tank_4")
    );
  }
  efb.press(q("ldTotM"), function () { distributeFuel(curTotalFuel() - 1000); update(); });
  efb.press(q("ldTotP"), function () { distributeFuel(curTotalFuel() + 1000); update(); });
  efb.press(q("ldTotV"), function () {
    efb.openKeypad(t.totalFuelSet, String(curTotalFuel()), function (str) {
      distributeFuel(Number(str) || 0);
      update();
    });
  });
  efb.press(q("ldDist"), function () {
    distributeFuel(curTotalFuel());
    efb.toast(t.toastDist);
    update();
  });
  function applyPreset(frac) {
    writeL("TU_payload_crew_num", 3);
    writeL("TU_payload_cabin_num", frac === 0 ? 0 : 6);
    writeL("TU_payload_zone_1", Math.round(LIMITS.z1 * frac));
    writeL("TU_payload_zone_2", Math.round(LIMITS.z2 * frac));
    writeL("TU_payload_zone_4", Math.round(LIMITS.z4 * frac));
    writeL("TU_payload_zone_5", Math.round(LIMITS.z5 * frac));
    writeL("TU_payload_zone_6", Math.round(LIMITS.z6 * frac));
    writeL("TU_payload_cargo_1", Math.round(3500 * frac));
    writeL("TU_payload_cargo_2", Math.round(2500 * frac));
    writeL("TU_payload_kitchens", frac === 0 ? 0 : 400);
    writeL("TU_payload_various", frac === 0 ? 0 : 300);
    update();
  }
  efb.press(q("ldPreEmpty"), function () { applyPreset(0); });
  efb.press(q("ldPreHalf"), function () { applyPreset(0.55); });
  efb.press(q("ldPreFull"), function () { applyPreset(0.92); });
  efb.press(q("ldPreSb"), function () {
    var ofp = efb.getOfp();
    if (!ofp || ofp.source !== "SimBrief") {
      efb.toast(efb.simbriefId ? t.toastSbWait : t.toastNoSb);
      return;
    }
    var zones = ["z1", "z2", "z4", "z5", "z6"], seats = 0;
    zones.forEach(function (z) { seats += LIMITS[z]; });
    var pax = Math.max(0, Math.min(seats, Math.round(Number(ofp.paxCount) || 0))), left = pax;
    zones.forEach(function (z, i) {
      var n = i === zones.length - 1 ? left : Math.min(LIMITS[z], Math.round(pax * LIMITS[z] / seats));
      n = Math.max(0, Math.min(LIMITS[z], n, left));
      writeL("TU_payload_zone_" + z.slice(1), n);
      left -= n;
    });
    var cargo = Math.max(0, Math.min(LIMITS.c1 + LIMITS.c2, Math.round(Number(ofp.cargoKg) || 0)));
    var c1 = Math.round(cargo * LIMITS.c1 / (LIMITS.c1 + LIMITS.c2));
    writeL("TU_payload_crew_num", 3);
    writeL("TU_payload_cabin_num", pax > 0 ? 6 : 0);
    writeL("TU_payload_cargo_1", c1);
    writeL("TU_payload_cargo_2", cargo - c1);
    writeL("TU_payload_kitchens", pax > 0 ? 400 : 0);
    writeL("TU_payload_various", pax > 0 ? 300 : 0);
    if (Number(ofp.blockFuelKg) > 0) distributeFuel(Number(ofp.blockFuelKg));
    update();
  });
  efb.press(q("ldFast"), function () {
    efb.setL("TU_payload_load_fast_btn", 1);
    efb.toast(t.toastFast);
  });
  efb.press(q("ldSlow"), function () {
    if (efb.getA("SIM ON GROUND", "bool") < 0.5 || efb.getA("GROUND VELOCITY", "knots") >= 1.0) {
      efb.toast(t.toastNeedGnd);
      return;
    }
    if (efb.getL("TU_controll_parking_brake") < 0.5 && efb.getL("TU_anim_gear_blocks") < 0.5) {
      efb.toast(t.toastNeedBrake);
      return;
    }
    efb.setL("TU_anim_gear_blocks", 1);
    efb.setL("TU_payload_load_slow_btn", 1);
    efb.toast(t.toastSlow);
  });
  function update() {
    var crew = Math.round(readL("TU_payload_crew_num"));
    var cab = Math.round(readL("TU_payload_cabin_num"));
    var z1 = Math.round(readL("TU_payload_zone_1"));
    var z2 = Math.round(readL("TU_payload_zone_2"));
    var z4 = Math.round(readL("TU_payload_zone_4"));
    var z5 = Math.round(readL("TU_payload_zone_5"));
    var z6 = Math.round(readL("TU_payload_zone_6"));
    var c1 = Math.round(readL("TU_payload_cargo_1"));
    var c2 = Math.round(readL("TU_payload_cargo_2"));
    var kit = Math.round(readL("TU_payload_kitchens"));
    var varw = Math.round(readL("TU_payload_various"));
    var t1 = Math.round(readL("TU_payload_tank_1"));
    var t2L = Math.round(readL("TU_payload_tank_2L"));
    var t2R = Math.round(readL("TU_payload_tank_2R"));
    var t3L = Math.round(readL("TU_payload_tank_3L"));
    var t3R = Math.round(readL("TU_payload_tank_3R"));
    var t4 = Math.round(readL("TU_payload_tank_4"));
    q("ldCrew_v").textContent = String(crew);
    q("ldCabin_v").textContent = String(cab);
    q("ldZ1_v").textContent = z1 + "/" + LIMITS.z1;
    q("ldZ2_v").textContent = z2 + "/" + LIMITS.z2;
    q("ldZ4_v").textContent = z4 + "/" + LIMITS.z4;
    q("ldZ5_v").textContent = z5 + "/" + LIMITS.z5;
    q("ldZ6_v").textContent = z6 + "/" + LIMITS.z6;
    q("ldC1_v").textContent = efb.fmtNum(c1);
    q("ldC2_v").textContent = efb.fmtNum(c2);
    q("ldKit_v").textContent = String(kit);
    q("ldVar_v").textContent = String(varw);
    function setTank(id, val, maxv) {
      q(id + "_v").textContent = efb.fmtNum(val);
      var pct = Math.max(0, Math.min(100, Math.round((val / maxv) * 100)));
      q(id + "_bar").style.width = pct + "%";
    }
    setTank("ldT1", t1, LIMITS.t1);
    setTank("ldT2L", t2L, LIMITS.t2L);
    setTank("ldT2R", t2R, LIMITS.t2R);
    setTank("ldT3L", t3L, LIMITS.t3L);
    setTank("ldT3R", t3R, LIMITS.t3R);
    setTank("ldT4", t4, LIMITS.t4);
    var totFuel = t1 + t2L + t2R + t3L + t3R + t4;
    q("ldTotV").textContent = efb.fmtNum(totFuel) + " kg";
    var pax = z1 + z2 + z4 + z5 + z6;
    var paxW = pax * 75;
    var dow = 54865 + crew * 80 + cab * 75 + kit + varw;
    var zfw = dow + paxW + c1 + c2;
    var tow = zfw + totFuel;
    var zfwIdx = 72.03 - 0.84 * crew - 0.413 * cab - 0.63 * z1 - 0.49 * z2 - 0.17 * z4 + 0.04 * z5 + 0.18 * z6
      - 0.0050667 * c1 + 0.0014933 * c2 - 0.0059 * kit - 0.0053 * varw;
    var towIdx = zfwIdx - 0.0011993 * t1 - 0.0000509 * (t2L + t2R) + 0.0014161 * (t3L + t3R) - 0.00194 * t4;
    var zfwCg = calcCg(zfw, zfwIdx);
    var toCg = calcCg(tow, towIdx);
    efb.setL("TU_EFB_FE_TO_CG", Math.round(toCg * 10) / 10);
    efb.setL("TU_EFB_FE_ZFW_CG", Math.round(zfwCg * 10) / 10);
    var zfwOver = zfw > 74000;
    var towOver = tow > 100000;
    var cgBad = toCg < 21 || toCg > 34;
    q("ldSumPax").textContent = pax + " / " + efb.fmtNum(paxW) + " kg";
    q("ldSumDow").textContent = efb.fmtNum(dow) + " kg";
    q("ldSumZfw").textContent = efb.fmtNum(zfw) + " kg (" + zfwCg.toFixed(1) + "%)" + (zfwOver ? " !" : "");
    q("ldSumZfw").className = "v " + (zfwOver ? "warn" : "");
    q("ldSumTow").textContent = efb.fmtNum(tow) + " kg (" + toCg.toFixed(1) + "%)" + (towOver ? " !" : "");
    q("ldSumTow").className = "v " + (towOver ? "warn" : "ok");
    q("ldSumStab").textContent = stabBand(zfwCg) + " / " + stabBand(toCg);
    var obPl = 0, obFl = 0;
    for (var si = 1; si <= 11; si++) obPl += efb.getA("PAYLOAD STATION WEIGHT:" + si, "kilograms");
    for (var fi = 1; fi <= 6; fi++) obFl += efb.getA("FUELSYSTEM TANK WEIGHT:" + fi, "kilograms");
    var slowAct = efb.getL("TU_slow_load_active") >= 0.5;
    var obEl = q("ldSumOnBoard");
    if (obEl) {
      obEl.textContent = "PL " + efb.fmtNum(obPl) + " + F " + efb.fmtNum(obFl) + " kg" + (slowAct ? " [LOADING]" : "");
      obEl.className = "v " + (slowAct ? "warn" : "");
    }
    q("ldCgTxt").textContent = toCg.toFixed(1) + "% MAC";
    q("ldCgTxt").style.color = cgBad ? "var(--led-bad)" : "var(--ink)";
    var pinPct = Math.max(0, Math.min(100, ((toCg - 18) / (40 - 18)) * 100));
    var pin = q("ldCgPin");
    pin.style.left = pinPct.toFixed(1) + "%";
    pin.classList.toggle("bad", cgBad);
    var warn = zfwOver || towOver || cgBad;
    var sb = warn
      ? t.sbWarn + " (ZFW " + efb.fmtNum(zfw) + " / TOW " + efb.fmtNum(tow) + " / CG " + toCg.toFixed(1) + "%)"
      : t.sbOk + " - TOW " + efb.fmtNum(tow) + " kg, CG " + toCg.toFixed(1) + "% MAC";
    efb.setStatus(sb, warn);
  }
  update();
  return { update: update };
}
