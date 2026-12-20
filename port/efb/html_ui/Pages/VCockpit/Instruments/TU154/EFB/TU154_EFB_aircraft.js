// Tu-154M 3D EFB — Aircraft Maintenance, Wear, Fluids & Failures application (GPL-3).
function tu154AircraftApp(efb, host) {
  var t = efb.t().aircraft;
  var curCat = "eng";
  var FAULTS = {
    eng: [
      { lv: "TU_failures_eng_stall_1", en: "Eng #1 Compressor Surge", ru: "Помпаж двиг. #1", onVal: 6 },
      { lv: "TU_failures_eng_stall_2", en: "Eng #2 Compressor Surge", ru: "Помпаж двиг. #2", onVal: 6 },
      { lv: "TU_failures_eng_stall_3", en: "Eng #3 Compressor Surge", ru: "Помпаж двиг. #3", onVal: 6 },
      { lv: "TU_failures_apu_fail", en: "APU Failure", ru: "Отказ ВСУ" },
      { lv: "TU_failures_apu_start_fail", en: "APU Starter Fail", ru: "Отказ стартера ВСУ" },
      { lv: "TU_failures_apu_press_fail", en: "APU Bleed Air Fail", ru: "Отказ отбора ВСУ" },
      { lv: "TU_failures_eng_fuel_pmp_fail_1", en: "Eng #1 Fuel Pump Fail", ru: "Отказ топл. насоса #1" },
      { lv: "TU_failures_eng_fuel_pmp_fail_2", en: "Eng #2 Fuel Pump Fail", ru: "Отказ топл. насоса #2" },
      { lv: "TU_failures_eng_fuel_pmp_fail_3", en: "Eng #3 Fuel Pump Fail", ru: "Отказ топл. насоса #3" }
    ],
    elec: [
      { lv: "TU_failures_apu_gen_fail", en: "APU Generator Fail", ru: "Отказ генератора ВСУ" },
      { lv: "TU_failures_vu1_fail", en: "Rectifier VU-1 Fail", ru: "Отказ ВУ-1" },
      { lv: "TU_failures_vu2_fail", en: "Rectifier VU-2 Fail", ru: "Отказ ВУ-2" },
      { lv: "TU_failures_tr1_fail", en: "Transformer TR-1 Fail", ru: "Отказ ТР-1" },
      { lv: "TU_failures_bat_1_fail", en: "Battery #1 Failure", ru: "Отказ акк. батареи #1" }
    ],
    hyd: [
      { lv: "TU_failures_ail_fail_left", en: "Left Aileron Jam", ru: "Отказ левого элерона" },
      { lv: "TU_failures_rudder_fail", en: "Rudder Failure", ru: "Отказ руля направления" },
      { lv: "TU_failures_flap_fail_left", en: "Left Flaps Failure", ru: "Отказ левых закрылков" },
      { lv: "TU_failures_flap_fail_right", en: "Right Flaps Failure", ru: "Отказ правых закрылков" },
      { lv: "TU_failures_stab_eng_fail", en: "Stabilizer Mechanics", ru: "Отказ механики стаб." },
      { lv: "TU_failures_slats_fail", en: "Slats Failure", ru: "Отказ предкрылков" }
    ],
    ice: [
      { lv: "TU_antiice_ppd_3_heat_fail", en: "ABSU Pitot Heat Fail", ru: "Обогрев ППД АБСУ" },
      { lv: "TU_failures_rio_fail", en: "RIO-3 Ice Detector", ru: "Датчик обледенения РИО-3" },
      { lv: "TU_failures_window_heat_fail_1", en: "Left Window Heat", ru: "Обогрев лев. стекла" },
      { lv: "TU_failures_pitot1", en: "Pitot #1 Blockage", ru: "Закупорка ППД #1" },
      { lv: "TU_failures_static1", en: "Left Static Port Fail", ru: "Отказ левой статики" }
    ]
  };
  function barRow(id, label) {
    return (
      '<div class="ld-tank-row">' +
        '<span class="ac-lbl">' + label + '</span>' +
        '<div class="bevel-in ld-bar-wrap"><div class="ld-bar-fill" id="' + id + '_bar"></div></div>' +
        '<span class="ac-val" id="' + id + '_v">--</span>' +
      '</div>'
    );
  }
  host.innerHTML =
    '<div class="w2k-cols">' +
      // Left Column: Runtime, Brakes & Fluids
      '<div class="w2k-col" style="flex:0.96 1 0">' +
        '<div class="w2k-group">' +
          '<div class="w2k-group-title">' + t.grpWear + '</div>' +
          '<div class="flt-top-bar" style="margin-bottom:6px">' +
            '<div class="w2k-btn flt-act-btn" id="acWearToggle" data-input-group="TU154_EFB" style="flex:1 1 auto">' + t.btnWear + ': <span id="acWearVal" style="margin-left:6px">OFF</span></div>' +
          '</div>' +
          barRow("acApu", t.apuRt) +
          barRow("acE1", t.eng1Rt) +
          barRow("acE2", t.eng2Rt) +
          barRow("acE3", t.eng3Rt) +
          barRow("acBrkL", t.brkL) +
          barRow("acBrkR", t.brkR) +
        '</div>' +
        '<div class="w2k-group" style="flex:1 1 auto">' +
          '<div class="w2k-group-title">' + t.grpFluids + '</div>' +
          barRow("acOil1", t.oil1) +
          barRow("acOil2", t.oil2) +
          barRow("acOil3", t.oil3) +
          barRow("acHyd1", t.hyd1) +
          barRow("acHyd2", t.hyd2) +
          barRow("acHyd3", t.hyd3) +
          '<div class="w2k-btn-pair" style="margin-top:auto;margin-bottom:0;padding-top:8px">' +
            '<div class="w2k-btn" id="acServiceBtn" data-input-group="TU154_EFB">' + t.btnService + '</div>' +
            '<div class="w2k-btn" id="acRepairBtn" data-input-group="TU154_EFB">' + t.btnRepair + '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      // Right Column: Failures Master & Trigger List
      '<div class="w2k-col" style="flex:1.04 1 0">' +
        '<div class="w2k-group" style="flex:1 1 auto;min-height:0">' +
          '<div class="w2k-group-title">' + t.grpFail + '</div>' +
          '<div class="flt-top-bar" style="margin-bottom:6px;gap:4px">' +
            '<div class="w2k-btn flt-act-btn" id="acOpLimits" data-input-group="TU154_EFB" style="flex:1 1 0;padding:4px 6px;font-size:13px;white-space:nowrap">' + t.btnOpLimits + ': <span id="acOpLVal" style="margin-left:4px">OFF</span></div>' +
            '<div class="w2k-btn flt-act-btn" id="acFailMaster" data-input-group="TU154_EFB" style="flex:1 1 0;padding:4px 6px;font-size:13px;white-space:nowrap">' + t.btnRandFail + ': <span id="acFailMVal" style="margin-left:4px">OFF</span></div>' +
            '<div class="bevel-in flt-id-chip" id="acActiveCnt" style="flex:0 0 auto;white-space:nowrap">0 ACTIVE</div>' +
          '</div>' +
          '<div class="w2k-btn-pair" id="acCatTabs" style="margin-bottom:8px">' +
            '<div class="w2k-btn ld-preset" data-cat="eng" data-input-group="TU154_EFB">' + t.catEng + '</div>' +
            '<div class="w2k-btn ld-preset" data-cat="elec" data-input-group="TU154_EFB">' + t.catElec + '</div>' +
            '<div class="w2k-btn ld-preset" data-cat="hyd" data-input-group="TU154_EFB">' + t.catHyd + '</div>' +
            '<div class="w2k-btn ld-preset" data-cat="ice" data-input-group="TU154_EFB">' + t.catIce + '</div>' +
          '</div>' +
          '<div class="bevel-in cl-items-wrap" id="acFaultList"></div>' +
          '<div style="font-size:12px;color:var(--ink-muted);margin-top:6px">' + t.groundNote + '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  function onGroundStopped() {
    return efb.getA("GROUND VELOCITY", "knots") < 2;
  }
  efb.press(q("acServiceBtn"), function () {
    if (!onGroundStopped()) { efb.toast(t.toastNeedGnd); return; }
    efb.setL("TU_failures_apu_runtime", 300 * 3600);
    efb.setL("TU_failures_engine_runtime_1", 300 * 3600);
    efb.setL("TU_failures_engine_runtime_2", 300 * 3600);
    efb.setL("TU_failures_engine_runtime_3", 300 * 3600);
    efb.setL("TU_failures_brake_runtime_left", 1);
    efb.setL("TU_failures_brake_runtime_right", 1);
    efb.setL("TU_failures_engn_oil_qty_1", 26.5);
    efb.setL("TU_failures_engn_oil_qty_2", 26.5);
    efb.setL("TU_failures_engn_oil_qty_3", 26.5);
    efb.setL("TU_hydro_gs_qty_1", 58);
    efb.setL("TU_hydro_gs_qty_2", 58);
    efb.setL("TU_hydro_gs_qty_3", 45);
    efb.setL("TU_save_state", 1);
    efb.toast(t.toastServiced);
    update();
  });
  efb.press(q("acRepairBtn"), function () {
    if (!onGroundStopped()) { efb.toast(t.toastNeedGnd); return; }
    var cats = ["eng", "elec", "hyd", "ice"];
    for (var c = 0; c < cats.length; c++) {
      var arr = FAULTS[cats[c]];
      for (var i = 0; i < arr.length; i++) efb.setL(arr[i].lv, 0);
    }
    efb.setL("TU_port_repair_all", 1);
    efb.setL("TU_save_state", 1);
    efb.toast(t.toastRepaired);
    update();
  });
  efb.press(q("acWearToggle"), function () {
    efb.toggleL("TU_port_wear_enabled");
    efb.saveGlobalPref("WEAR_OIL", efb.getL("TU_port_wear_enabled") >= 0.5 ? "1" : "0");
    efb.setL("TU_save_state", 1);
    update();
  });
  efb.press(q("acOpLimits"), function () {
    efb.toggleL("TU_port_op_limits_enabled");
    efb.saveGlobalPref("OP_LIMITS", efb.getL("TU_port_op_limits_enabled") >= 0.5 ? "1" : "0");
    efb.setL("TU_save_state", 1);
    update();
  });
  efb.press(q("acFailMaster"), function () {
    efb.toggleL("TU_failures_failures_enabled");
    efb.saveGlobalPref("RAND_FAIL", efb.getL("TU_failures_failures_enabled") >= 0.5 ? "1" : "0");
    efb.setL("TU_save_state", 1);
    update();
  });
  var catBtns = q("acCatTabs").querySelectorAll("[data-cat]");
  for (var i = 0; i < catBtns.length; i++) {
    (function (el) {
      efb.press(el, function () {
        curCat = el.getAttribute("data-cat");
        update();
      });
    })(catBtns[i]);
  }
  function setBar(id, pct, txt, warnLow) {
    var p = Math.max(0, Math.min(100, Math.round(pct)));
    var bar = q(id + "_bar");
    bar.style.width = p + "%";
    bar.style.background = warnLow ? (p < 35 ? "var(--led-bad)" : (p < 65 ? "var(--led-warn)" : "var(--led-ok)"))
      : (p > 80 ? "var(--led-bad)" : (p > 55 ? "var(--led-warn)" : "var(--title-b)"));
    q(id + "_v").textContent = txt;
  }
  function update() {
    var isRu = efb.lang === "ru";
    var apuH = efb.getL("TU_failures_apu_runtime") / 3600;
    var e1H = efb.getL("TU_failures_engine_runtime_1") / 3600;
    var e2H = efb.getL("TU_failures_engine_runtime_2") / 3600;
    var e3H = efb.getL("TU_failures_engine_runtime_3") / 3600;
    var bLPct = efb.getL("TU_failures_brake_runtime_left") * 100;
    var bRPct = efb.getL("TU_failures_brake_runtime_right") * 100;
    setBar("acApu", (apuH / 320) * 100, apuH.toFixed(1) + " h", true);
    setBar("acE1", (e1H / 320) * 100, e1H.toFixed(1) + " h", true);
    setBar("acE2", (e2H / 320) * 100, e2H.toFixed(1) + " h", true);
    setBar("acE3", (e3H / 320) * 100, e3H.toFixed(1) + " h", true);
    setBar("acBrkL", bLPct, Math.round(bLPct) + "%", true);
    setBar("acBrkR", bRPct, Math.round(bRPct) + "%", true);
    function fluidPct(lv, maxVal) {
      var v = efb.getL(lv);
      if (!(v > 0)) return 0;
      return Math.min(100, (v / maxVal) * 100);
    }
    var o1 = fluidPct("TU_failures_engn_oil_qty_1", 26.5);
    var o2 = fluidPct("TU_failures_engn_oil_qty_2", 26.5);
    var o3 = fluidPct("TU_failures_engn_oil_qty_3", 26.5);
    var h1 = fluidPct("TU_hydro_gs_qty_1", 58);
    var h2 = fluidPct("TU_hydro_gs_qty_2", 58);
    var h3 = fluidPct("TU_hydro_gs_qty_3", 45);
    setBar("acOil1", o1, Math.round(o1) + "%", true);
    setBar("acOil2", o2, Math.round(o2) + "%", true);
    setBar("acOil3", o3, Math.round(o3) + "%", true);
    setBar("acHyd1", h1, Math.round(h1) + "%", true);
    setBar("acHyd2", h2, Math.round(h2) + "%", true);
    setBar("acHyd3", h3, Math.round(h3) + "%", true);
    var onTxt = efb.t().settings.btnOn;
    var offTxt = efb.t().settings.btnOff;
    var wearOn = efb.getL("TU_port_wear_enabled") >= 0.5;
    q("acWearVal").textContent = wearOn ? onTxt : offTxt;
    q("acWearToggle").classList.toggle("pushed", wearOn);
    var opOn = efb.getL("TU_port_op_limits_enabled") >= 0.5;
    q("acOpLVal").textContent = opOn ? onTxt : offTxt;
    q("acOpLimits").classList.toggle("pushed", opOn);
    var randOn = efb.getL("TU_failures_failures_enabled") >= 0.5;
    q("acFailMVal").textContent = randOn ? onTxt : offTxt;
    q("acFailMaster").classList.toggle("pushed", randOn);
    for (var k = 0; k < catBtns.length; k++) {
      catBtns[k].classList.toggle("pushed", catBtns[k].getAttribute("data-cat") === curCat);
    }
    // Count all active failures across all categories
    var totalActive = 0;
    var allCats = ["eng", "elec", "hyd", "ice"];
    for (var c = 0; c < allCats.length; c++) {
      var listC = FAULTS[allCats[c]];
      for (var m = 0; m < listC.length; m++) if (efb.getL(listC[m].lv) >= 0.5) totalActive++;
    }
    q("acActiveCnt").textContent = totalActive + " " + t.activeTag;
    var curList = FAULTS[curCat] || [];
    var fHtml = "";
    for (var i = 0; i < curList.length; i++) {
      var f = curList[i];
      var failed = efb.getL(f.lv) >= 0.5;
      fHtml +=
        '<div class="cl-item-row' + (failed ? ' ac-failed' : '') + '" data-flv="' + f.lv + '" data-onval="' + (f.onVal || 1) + '" data-input-group="TU154_EFB">' +
          '<span class="w2k-led ' + (failed ? 'bad' : 'ok') + '"></span>' +
          '<span class="cl-label">' + (isRu ? f.ru : f.en) + '</span>' +
          '<span class="w2k-state-tag ' + (failed ? 'bad' : 'ok') + '">' + (failed ? t.stFail : t.stOk) + '</span>' +
        '</div>';
    }
    q("acFaultList").innerHTML = fHtml;
    var fRows = q("acFaultList").querySelectorAll("[data-flv]");
    for (var r = 0; r < fRows.length; r++) {
      (function (el) {
        var lv = el.getAttribute("data-flv");
        var onVal = Number(el.getAttribute("data-onval")) || 1;
        efb.press(el, function () {
          efb.setL(lv, efb.getL(lv) >= 0.5 ? 0 : onVal);
          update();
        });
      })(fRows[r]);
    }
    efb.setStatus(
      t.sbPrefix + " " + totalActive + " " + t.activeTag +
      " | " + t.btnOpLimits + ": " + (opOn ? onTxt : offTxt) +
      " | " + t.btnWear + ": " + (wearOn ? onTxt : offTxt) +
      " | " + t.btnRandFail + ": " + (randOn ? onTxt : offTxt),
      totalActive > 0
    );
  }
  update();
  return { update: update };
}
