// Tu-154M 3D EFB — Virtual Flight Engineer (Auto FE) console (GPL-3).
function tu154AutoFeApp(efb, host) {
  var t = efb.t().autofe;
  var PHASES = [
    { id: 1, tier: "6a", en: "1. Cold & Dark Power-Up", ru: "1. Питание из Cold & Dark", descEn: "Init safety, BAT 1-4 V check, GPU/RAP, VU1/2, PTS-250 36V test", descRu: "Исходное полож., АКБ 1-4, РАП, ВУ1/2, тест ПТС-250 36В" },
    { id: 2, tier: "6a", en: "2. RLE Tests, APU & Hydro", ru: "2. Тесты РЛЭ, ВСУ и ГС", descEn: "11 lamp tests, SPZ/smoke/SRD sirens, UT-7A/vibro, fuel H/P, SOI-21, MSRP, APU & hydro", descRu: "11 ламп-тестов, СПЗ/дым/СРД сирены, УТ-7А/вибро, Н/Р топл., СОИ-21, МСРП, ВСУ и ГС" },
    { id: 3, tier: "6a", en: "3. Before Start FE Flow", ru: "3. Перед запуском (Б/И)", descEn: "Covers off, doors, RA-56 x9, fire valves, pumps AUTO, APU bleed, CL #1", descRu: "Заглушки, двери, РА-56 x9, краны, насосы АВТО, отбор ВСУ, КП #1" },
    { id: 4, tier: "6a", en: "4. 3-Engine Start (2-3-1)", ru: "4. Запуск двиг. (2-3-1)", descEn: "Start Eng 2, 3, 1 sequentially, gen test & online, APU bleed off", descRu: "Запуск двиг. 2, 3, 1, проверка и вкл. генераторов, отбор ВСУ выкл" },
    { id: 5, tier: "6b", en: "5. Before Taxi & SRD", ru: "5. Перед рулением и СРД", descEn: "Elec users, engine bleed, SRD 650/0.59, SOI-21 ON, drain heat, CL #2", descRu: "Потребители, отбор двиг., СРД 650/0.59, СОИ-21 ВКЛ, обогрев, КП #2" },
    { id: 6, tier: "6b", en: "6. Before Takeoff", ru: "6. Перед взлётом", descEn: "APU cooldown & stop (RPM<2%), fuel AUTO verify, CL #3/#4/#5", descRu: "Останов ВСУ (об.<2%), топливо АВТО, КП #3/#4/#5" },
    { id: 7, tier: "6b", en: "7. Climb & Cruise", ru: "7. Набор и эшелон", descEn: "5000m Tank 1 check, 6-tank burn balance, 0.59 diff press, auto ice", descRu: "Бак 1 на 5000м, баланс 6 баков, перепад 0.59, авто ПОС" },
    { id: 8, tier: "6c", en: "8. Descent & Approach", ru: "8. Снижение и заход", descEn: "Dest QNH -> SRD, door heat, landing fuel report, gear check CL #6/#9", descRu: "Давление аэродр. в СРД, обогр. дверей, остаток топл., шасси КП #6/#9" },
    { id: 9, tier: "6c", en: "9. After Landing / Taxi-In", ru: "9. После посадки (руление)", descEn: "Wing/slat anti-ice & SOI-21 off, gear fan ON, start APU (engines stay running)", descRu: "ПОС/СОИ выкл, вент. шасси ВКЛ, запуск ВСУ (двиг. работают)" },
    { id: 10, tier: "6c", en: "10. Gate Shutdown (Turn.)", ru: "10. Останов на стоянке", descEn: "Requires stopped + park brake: APU/GPU bus, cut 3 engines, pumps/MSRP off", descRu: "Треб. стоян. тормоз: ВСУ/РАП на сеть, останов 3 двиг., МСРП выкл" },
    { id: 11, tier: "6c", en: "11. Securing / Cold & Dark", ru: "11. Обесточивание (Cold&Dark)", descEn: "Safe APU stop (wait RPM<2%), SPZ, gear fan, VU & batteries OFF", descRu: "Останов ВСУ (об.<2%), выкл. СПЗ, вент., ВУ и аккумуляторов" }
  ];
  if (!window.TU154_FE_STATE) {
    window.TU154_FE_STATE = {
      selectedPhase: 1,
      activePhase: 0,
      doneMask: 0,
      paused: false,
      fullTests: true,
      subFuel: true,
      subPress: true,
      subIce: true,
      subCl: true
    };
  }
  var st = window.TU154_FE_STATE;
  if (st.fullTests === undefined) st.fullTests = true;
  function subRow(id, label) {
    return (
      '<div class="w2k-row">' +
        '<div class="w2k-btn w2k-toggle-btn" id="' + id + '" data-input-group="TU154_EFB">' +
          '<div class="w2k-toggle-left"><span class="w2k-led" id="' + id + '_led"></span><span>' + label + '</span></div>' +
          '<span class="w2k-state-tag" id="' + id + '_tag">ON</span>' +
        '</div>' +
      '</div>'
    );
  }
  host.innerHTML =
    '<div class="flt-top-bar">' +
      '<div class="w2k-btn flt-act-btn" id="feMasterBtn" data-input-group="TU154_EFB">' + t.btnMaster + ': <span id="feMasterVal" style="margin-left:6px">ON</span></div>' +
      '<div class="w2k-btn flt-act-btn" id="feRunBtn" data-input-group="TU154_EFB">' + t.btnRunPhase + '</div>' +
      '<div class="w2k-btn flt-act-btn" id="feRun6aBtn" data-input-group="TU154_EFB">' + (t.btnRun6a || "Run 1->4") + '</div>' +
      '<div class="w2k-btn flt-act-btn" id="fePauseBtn" data-input-group="TU154_EFB">' + t.btnPause + '</div>' +
      '<div class="bevel-in flt-id-chip" id="feStateChip">READY</div>' +
    '</div>' +
    '<div class="w2k-cols" style="margin-top:2px">' +
      // Left Column: 9 Auto FE Flight Phases
      '<div class="w2k-col" style="flex:1.08 1 0">' +
        '<div class="w2k-group" style="flex:1 1 auto;min-height:0">' +
          '<div class="w2k-group-title">' + t.grpPhases + '</div>' +
          '<div class="bevel-in cl-items-wrap" id="fePhaseList"></div>' +
        '</div>' +
      '</div>' +
      // Right Column: Background Subsystems + Live FE Monitor
      '<div class="w2k-col" style="flex:0.92 1 0">' +
        '<div class="w2k-group">' +
          '<div class="w2k-group-title">' + t.grpSubs + '</div>' +
          subRow("feSubFullTests", t.subFullTests) +
          subRow("feSubFuel", t.subFuel) +
          subRow("feSubPress", t.subPress) +
          subRow("feSubIce", t.subIce) +
          subRow("feSubCl", t.subCl) +
        '</div>' +
        '<div class="w2k-group" style="flex:1 1 auto">' +
          '<div class="w2k-group-title">' + t.grpMon + '</div>' +
          '<div class="bevel-in w2k-readout" style="flex:1 1 auto">' +
            '<div class="w2k-kv"><span class="k">' + t.kPhase + '</span><span class="v ok" id="feMonPhase">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kStep + '</span><span class="v" id="feMonStep">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kBus + '</span><span class="v" id="feMonBus">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kApu + '</span><span class="v" id="feMonApu">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kN2 + '</span><span class="v" id="feMonN2">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kRule + '</span><span class="v ok">' + t.rulePilot + '</span></div>' +
          '</div>' +
          '<div class="w2k-alert-box" style="margin-top:8px" id="feDetailBox">--</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  function setSubVis(id, on) {
    q(id + "_led").className = "w2k-led " + (on ? "ok" : "");
    var tg = q(id + "_tag");
    tg.className = "w2k-state-tag " + (on ? "ok" : "");
    tg.textContent = on ? efb.t().settings.btnOn : efb.t().settings.btnOff;
  }
  efb.press(q("feMasterBtn"), function () {
    efb.toggleL("TU_autofe_master");
    update();
  });
  var WARN_LABELS = {
    1: { en: "LOW BATTERY", ru: "НИЗК. АКБ" },
    2: { en: "DOORS OPEN", ru: "ДВЕРИ ОТКР" },
    3: { en: "COVERS ON", ru: "ЗАГЛУШКИ" },
    4: { en: "LOW OIL QTY", ru: "МАЛО МАСЛА" },
    5: { en: "LOW HYDRO", ru: "ГИДРОСИСТ." },
    6: { en: "THROTTLES NOT IDLE", ru: "РУД НЕ МГ" },
    7: { en: "START TIMEOUT", ru: "ТАЙМАУТ ЗАП" },
    8: { en: "PILOT OVERRIDE", ru: "ПЕРЕХВАТ ПИЛ" },
    9: { en: "APU FAULT", ru: "ОТКАЗ ВСУ" },
    10: { en: "LOW FUEL <2.5t", ru: "ОСТАТ. <2.5т" },
    11: { en: "CABIN PRESS!", ru: "ДАВЛ. КАБ!" },
    12: { en: "GEAR NOT 3 GRN", ru: "ШАССИ!" },
    13: { en: "STOP & SET PARK BRAKE", ru: "СТОП И СТОЯН. ТОРМОЗ" }
  };
  function parseDestQnhHpa() {
    // destination METAR from the flight plan (Flight page): SimBrief's first, the sim's METAR as fallback
    var ofp = efb.getOfp() || {};
    var metar = String(ofp.arrMetar || "") + " " + String(ofp.simArrMetar || "");
    var mq = metar.match(/\bQ(\d{4})\b/);
    if (mq) return Number(mq[1]);
    var ma = metar.match(/\bA(\d{4})\b/);
    if (ma) return Math.round((Number(ma[1]) / 100) * 33.8639);
    return 0;
  }
  function pushFlightData() {
    // transition altitude / level from the flight plan for the Auto FE altimeter monitor (0 = not known)
    var ofp = efb.getOfp() || {};
    var ta = Number(ofp.depTransAltFt) || 0, tl = Number(ofp.arrTransLevelFt) || 0;
    efb.setL("TU_EFB_FE_TA_FT", ta >= 1000 && ta <= 20000 ? ta : 0);
    efb.setL("TU_EFB_FE_TL_FT", tl >= 1000 && tl <= 20000 ? tl : 0);
  }
  efb.press(q("feRunBtn"), function () {
    pushFlightData();
    if (efb.getL("TU_autofe_master") < 0.5) {
      efb.setL("TU_autofe_master", 1);
    }
    st.activePhase = st.selectedPhase;
    st.paused = false;
    efb.setL("TU_autofe_pause", 0);
    if (st.selectedPhase === 8) {
      var qnh = parseDestQnhHpa();
      if (qnh >= 850 && qnh <= 1080) efb.setL("TU_EFB_FE_DEST_QNH", qnh);
    }
    // Send command handshake to WASM runtime (TU_EFB_FE_REQ / _OP)
    var seq = Math.round(efb.getL("TU_EFB_FE_REQ")) + 1;
    efb.setL("TU_EFB_FE_OP", st.selectedPhase);
    efb.setL("TU_EFB_FE_REQ", seq);
    efb.toast(t.toastStarted + " #" + st.selectedPhase);
    update();
  });
  efb.press(q("feRun6aBtn"), function () {
    pushFlightData();
    if (efb.getL("TU_autofe_master") < 0.5) {
      efb.setL("TU_autofe_master", 1);
    }
    st.selectedPhase = 1;
    st.activePhase = 1;
    st.paused = false;
    efb.setL("TU_autofe_pause", 0);
    var seq = Math.round(efb.getL("TU_EFB_FE_REQ")) + 1;
    efb.setL("TU_EFB_FE_OP", 100);
    efb.setL("TU_EFB_FE_REQ", seq);
    efb.toast(t.toastStarted6a || (t.toastStarted + " 1->4"));
    update();
  });
  efb.press(q("fePauseBtn"), function () {
    st.paused = !st.paused;
    efb.setL("TU_autofe_pause", st.paused ? 1 : 0);
    update();
  });
  efb.press(q("feSubFullTests"), function () { st.fullTests = !st.fullTests; efb.setL("TU_EFB_FE_SKIP_TESTS", st.fullTests ? 0 : 1); update(); });
  efb.press(q("feSubFuel"), function () { st.subFuel = !st.subFuel; efb.setL("TU_EFB_FE_OFF_FUEL", st.subFuel ? 0 : 1); update(); });
  efb.press(q("feSubPress"), function () { st.subPress = !st.subPress; efb.setL("TU_EFB_FE_OFF_PRESS", st.subPress ? 0 : 1); update(); });
  efb.press(q("feSubIce"), function () { st.subIce = !st.subIce; efb.setL("TU_EFB_FE_OFF_ICE", st.subIce ? 0 : 1); update(); });
  efb.press(q("feSubCl"), function () { st.subCl = !st.subCl; efb.setL("TU_EFB_FE_OFF_CL", st.subCl ? 0 : 1); update(); });
  function update() {
    var isRu = efb.lang === "ru";
    var master = efb.getL("TU_autofe_master") >= 0.5;
    var rtAct = Math.round(efb.getL("TU_EFB_FE_ACTIVE"));
    var rtStep = Math.round(efb.getL("TU_EFB_FE_STEP"));
    var rtTotal = Math.round(efb.getL("TU_EFB_FE_STEP_TOTAL"));
    var rtDone = Math.round(efb.getL("TU_EFB_FE_DONE_MASK"));
    var rtWarn = Math.round(efb.getL("TU_EFB_FE_WARN"));
    var rtOvrd = efb.getL("TU_EFB_FE_OVERRIDE") >= 0.5;
    if (rtAct > 0 || rtDone > 0 || rtOvrd) {
      st.activePhase = rtAct;
      st.doneMask = rtDone;
    }
    q("feMasterVal").textContent = master ? efb.t().settings.btnOn : efb.t().settings.btnOff;
    q("feMasterBtn").classList.toggle("pushed", master);
    q("fePauseBtn").classList.toggle("pushed", st.paused);
    var chip = !master ? t.stOff : (rtOvrd ? "OVERRIDE" : (st.paused ? t.stPaused : (st.activePhase ? t.stRunning + " #" + st.activePhase : t.stReady)));
    q("feStateChip").textContent = chip;
    setSubVis("feSubFullTests", st.fullTests);
    setSubVis("feSubFuel", st.subFuel && master);
    setSubVis("feSubPress", st.subPress && master);
    setSubVis("feSubIce", st.subIce && master);
    setSubVis("feSubCl", st.subCl && master);
    var list = q("fePhaseList");
    var html = "";
    for (var i = 0; i < PHASES.length; i++) {
      var p = PHASES[i];
      var isSel = p.id === st.selectedPhase;
      var isAct = p.id === st.activePhase && master && !st.paused;
      var isDone = (st.doneMask & (1 << p.id)) !== 0;
      var tag = isAct ? t.tagActive : (isDone ? t.tagDone : p.tier.toUpperCase());
      var cls = "fe-phase-row" + (isAct ? " act" : (isDone ? " done" : "")) + (isSel ? " sel" : "");
      html +=
        '<div class="' + cls + '" data-pid="' + p.id + '" data-input-group="TU154_EFB">' +
          '<span class="fe-tier">' + p.tier + '</span>' +
          '<span class="fe-pname">' + (isRu ? p.ru : p.en) + '</span>' +
          '<span class="fe-ptag">' + tag + '</span>' +
        '</div>';
    }
    list.innerHTML = html;
    var rows = list.querySelectorAll("[data-pid]");
    for (var r = 0; r < rows.length; r++) {
      (function (el) {
        var pid = Number(el.getAttribute("data-pid"));
        efb.press(el, function () {
          st.selectedPhase = pid;
          update();
        });
      })(rows[r]);
    }
    var selObj = PHASES[st.selectedPhase - 1] || PHASES[0];
    var actObj = st.activePhase ? PHASES[st.activePhase - 1] : selObj;
    q("feMonPhase").textContent = isRu ? actObj.ru : actObj.en;
    var wObj = WARN_LABELS[rtWarn];
    var wStr = wObj ? (" [" + (isRu ? wObj.ru : wObj.en) + "]") : "";
    var stepTxt = master
      ? (rtOvrd ? (isRu ? "ПЕРЕХВАТ ПИЛОТОМ" : "PILOT OVERRIDE (YIELDED)")
        : (st.paused ? t.stPaused
          : (st.activePhase ? (rtTotal > 0 ? ("STEP " + rtStep + "/" + rtTotal + wStr) : t.stepWatching)
            : (wStr ? ("OK" + wStr) : t.stepStandby))))
      : t.stOff;
    q("feMonStep").textContent = stepTxt;
    var v27 = efb.getL("TU_elec_bus27_volt_left");
    var apu = Math.round(efb.getL("TU_gauges_eng_apu_rpm"));
    var n1 = Math.round(efb.getA("TURB ENG N2:1", "percent"));
    var n2 = Math.round(efb.getA("TURB ENG N2:2", "percent"));
    var n3 = Math.round(efb.getA("TURB ENG N2:3", "percent"));
    q("feMonBus").textContent = Math.max(0, v27).toFixed(1) + " V";
    q("feMonApu").textContent = apu + " %";
    q("feMonN2").textContent = n1 + " / " + n2 + " / " + n3 + " %";
    q("feDetailBox").textContent = (isRu ? selObj.ru : selObj.en) + ": " + (isRu ? selObj.descRu : selObj.descEn);
    efb.setStatus("Auto FE: " + chip + " | " + t.rulePilot, !master);
  }
  update();
  return { update: update };
}
