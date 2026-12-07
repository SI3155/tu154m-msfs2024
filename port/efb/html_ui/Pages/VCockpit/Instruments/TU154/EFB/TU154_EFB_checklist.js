// Tu-154M 3D EFB — Interactive 9-Stage Crew Checklist application (GPL-3).
function tu154ChecklistApp(efb, host) {
  var t = efb.t().checklist;
  // All 9 stages directly from Felis checklist_tex.png / checklist_tex_RUS.png & checklist_panel_2d.lua
  var STAGES = [
    {
      id: 1, side: 0, doneVal: 0,
      en: "1. Before Start", ru: "1. Перед запуском",
      items: [
        { f: 1, role: "FE",  en: "Voice Recorder (MARS)", ru: "Магнитофон (МАРС)", chk: "mars" },
        { f: 2, role: "FE",  en: "Rod, Plugs, Keys (Covers/Chocks)", ru: "Штанга, заглушки, ключи", chk: "covers" },
        { f: 3, role: "FE",  en: "Doors & Hatches", ru: "Двери, люки", chk: "doors" },
        { f: 4, role: "FE",  en: "Flgt Rec (MSRP), TAWS, R/Alt 1", ru: "МСРП, ССОС, РВ #1", chk: "msrp" },
        { f: 5, role: "FE",  en: "Fuel & Pumps", ru: "Топливо, насосы", chk: "pumps" },
        { f: 6, role: "FE",  en: "Hydr. Press, Brakes, Accum", ru: "Давл. г/сист., тормоза, г/аккум.", chk: "brake" },
        { f: 7, role: "CPT", en: "Trim Positions (Neutral)", ru: "Триммирование (нейтрально)" },
        { f: 8, role: "NAV", en: "Takeoff Data (V1/VR/V2)", ru: "Взлётные данные (V1/VR/V2)" },
        { f: 9, role: "CPT", en: "Stabilizer Setting (CG)", ru: "Задатчик стабилизатора" }
      ]
    },
    {
      id: 2, side: 0, doneVal: 0,
      en: "2. Before Taxi", ru: "2. Перед выруливанием",
      items: [
        { f: 11, role: "FE",  en: "Electrical System & Users", ru: "Электросистемы, потребители" },
        { f: 12, role: "FE",  en: "Air Pressurization (SRD)", ru: "СРД, командный прибор" },
        { f: 13, role: "NAV", en: "Navigation Complex (NVU/UNS)", ru: "Навигационный комплекс" },
        { f: 14, role: "NAV", en: "Kurs-MP & ADF", ru: "Курс-МП, АРК" },
        { f: 15, role: "COP", en: "Transponder (Squawk)", ru: "Опознавание (ответчик)" },
        { f: 16, role: "FE",  en: "Boosters & Limiters", ru: "Бустера, загружатели" },
        { f: 17, role: "CPT", en: "Artificial Horizons (AGB/PKP)", ru: "Авиагоризонты" },
        { f: 18, role: "NAV", en: "Compass System (TKS)", ru: "ТКС (курсовая система)" },
        { f: 19, role: "CPT", en: "Autopilot / FD (ABSU)", ru: "АБСУ" },
        { f: 20, role: "FE",  en: "Anti-Icers", ru: "Противообледенители" }
      ]
    },
    {
      id: 3, side: 0, doneVal: 1,
      en: "3. On Taxi", ru: "3. На рулении",
      items: [
        { f: 1, role: "CPT", en: "Brakes Check", ru: "Тормоза" },
        { f: 2, role: "FE",  en: "Anti-Icers", ru: "Противообледенители" },
        { f: 3, role: "CPT", en: "Turn Indicator (EUP)", ru: "ЭУП" }
      ]
    },
    {
      id: 4, side: 0, doneVal: 1,
      en: "4. Before Line-Up", ru: "4. На предварительном",
      items: [
        { f: 4,  role: "CPT", en: "Altimeters (QNH / QFE)", ru: "Высотомеры" },
        { f: 5,  role: "CPT", en: "Flaps & Slats (15° / 28°)", ru: "Механизация крыла" },
        { f: 6,  role: "CPT", en: "Stabilizer Position", ru: "Стабилизатор" },
        { f: 7,  role: "FE",  en: "Rudder & Elev Limiters", ru: "Загружатели РВ, РН" },
        { f: 8,  role: "CPT", en: "Spoilers (Retracted / Armed)", ru: "Интерцепторы" },
        { f: 9,  role: "CPT", en: "Artificial Horizons", ru: "Авиагоризонты" },
        { f: 10, role: "CPT", en: "Cockpit Windows Closed", ru: "Форточки закрыты", chk: "windows" },
        { f: 11, role: "CPT", en: "Flight Controls Free & Full", ru: "Рули, элероны" },
        { f: 12, role: "FE",  en: "APU Off & Fuel System Auto", ru: "ВСУ выкл., топлив. сист.", chk: "apuOff" }
      ]
    },
    {
      id: 5, side: 0, doneVal: 1,
      en: "5. Before Takeoff", ru: "5. На исполнительном",
      items: [
        { f: 13, role: "ALL", en: "Takeoff Ready Report", ru: "Готовность к взлёту" }
      ]
    },
    {
      id: 6, side: 1, doneVal: 0,
      en: "6. Top of Descent", ru: "6. Перед снижением",
      items: [
        { f: 8,  role: "NAV", en: "Approach Charts Briefed", ru: "Схема захода" },
        { f: 9,  role: "CPT", en: "Landing Data (Weight / Vref)", ru: "Посадочные данные" },
        { f: 10, role: "NAV", en: "Compass System (TKS)", ru: "ТКС" },
        { f: 11, role: "CPT", en: "Radio Altimeter DH Set", ru: "РВ задатчик" },
        { f: 12, role: "FE",  en: "Fuel Quantity Checked", ru: "Количество топлива" }
      ]
    },
    {
      id: 7, side: 1, doneVal: 0,
      en: "7. After Trans. Level", ru: "7. После давл. аэродрома",
      items: [
        { f: 15, role: "CPT", en: "Altimeters (QFE / QNH)", ru: "Высотомеры" },
        { f: 16, role: "NAV", en: "Nav System ILS (Kurs-MP)", ru: "Курс-МП (СП, ILS)" },
        { f: 17, role: "CPT", en: "Landing Course on HSI (PNP)", ru: "Посад. курс на ПНП" },
        { f: 18, role: "NAV", en: "ADF Tuned (ARK)", ru: "АРК" },
        { f: 19, role: "CPT", en: "AP Console (PN-5 / PN-6)", ru: "ПН-5, ПН-6" }
      ]
    },
    {
      id: 8, side: 1, doneVal: 1,
      en: "8. Before Base Turn", ru: "8. Перед 3-м разворотом",
      items: [
        { f: 1, role: "CPT", en: "Spoilers Armed", ru: "Интерцепторы" },
        { f: 2, role: "CPT", en: "Stabilizer Setting", ru: "Задатчик стабилизатора" },
        { f: 3, role: "CPT", en: "Radio Altimeter Setting", ru: "РВ задатчик" }
      ]
    },
    {
      id: 9, side: 1, doneVal: 1,
      en: "9. Final (ILS Estab.)", ru: "9. До пролёта ДПРМ",
      items: [
        { f: 10, role: "CPT", en: "Flaps & Slats (Landing)", ru: "Механизация крыла" },
        { f: 11, role: "CPT", en: "Stabilizer Position", ru: "Стабилизатор" },
        { f: 12, role: "CPT", en: "Landing Gear Down & 3 Green", ru: "Шасси выпущены" },
        { f: 13, role: "FE",  en: "Rudder & Elev Limiters", ru: "Загружатели РВ, РН" },
        { f: 14, role: "COP", en: "Landing Lights Extended/On", ru: "Фары выпущены/вкл." }
      ]
    }
  ];
  if (!window.TU154_CL_STATE) {
    window.TU154_CL_STATE = { stageId: 1 };
  }
  var st = window.TU154_CL_STATE;
  function curStage() {
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i].id === st.stageId) return STAGES[i];
    return STAGES[0];
  }
  function checkLive(key) {
    if (!key) return null;
    if (key === "covers") {
      var bad = efb.getL("TU_anim_engine_caps") >= 0.5 || efb.getL("TU_anim_sensors_caps") >= 0.5;
      return bad ? { ok: false, msg: t.holdCovers } : { ok: true, msg: t.okRemoved };
    }
    if (key === "doors") {
      var open = efb.getL("XP_cockpit2_switches_custom_slider_on_4") >= 0.5 ||
        efb.getL("XP_cockpit2_switches_custom_slider_on_5") >= 0.5 ||
        efb.getL("XP_cockpit2_switches_custom_slider_on_2") >= 0.5 ||
        efb.getL("XP_cockpit2_switches_custom_slider_on_3") >= 0.5;
      return open ? { ok: false, msg: t.holdDoors } : { ok: true, msg: t.okClosed };
    }
    if (key === "brake") {
      var set = efb.getL("TU_controll_parking_brake") >= 0.5;
      return set ? { ok: true, msg: t.okBrake } : { ok: false, msg: t.holdBrake };
    }
    if (key === "windows") {
      var wopen = efb.getL("XP_cockpit2_switches_custom_slider_on_0") >= 0.5 || efb.getL("XP_cockpit2_switches_custom_slider_on_1") >= 0.5;
      return wopen ? { ok: false, msg: t.holdWindows } : { ok: true, msg: t.okClosed };
    }
    if (key === "apuOff") {
      var apu = efb.getL("TU_gauges_eng_apu_rpm");
      return apu > 15 ? { ok: false, msg: t.holdApu + " (" + Math.round(apu) + "%)" } : { ok: true, msg: t.okApuOff };
    }
    if (key === "mars") {
      var on = efb.getL("TU_switchers_ovhd_mars_on") >= 0.5;
      return on ? { ok: true, msg: t.okOn } : { ok: false, msg: t.holdMars };
    }
    if (key === "pumps") {
      var p1 = efb.getL("TU_switchers_fuel_pump_tank1_1") >= 0.5;
      return p1 ? { ok: true, msg: t.okOn } : { ok: false, msg: t.holdPumps };
    }
    if (key === "msrp") {
      var ms = efb.getL("TU_msrp_msrp_27_L_cc") > 0.1;
      return ms ? { ok: true, msg: t.okOn } : { ok: false, msg: t.holdMsrp };
    }
    return null;
  }
  host.innerHTML =
    '<div class="w2k-cols">' +
      // Left Column: 9 Flight Stages Selector
      '<div class="w2k-col" style="width:248px;flex:0 0 248px">' +
        '<div class="w2k-group" style="flex:1 1 auto">' +
          '<div class="w2k-group-title">' + t.grpStages + '</div>' +
          '<div class="cl-stage-list" id="clStageList"></div>' +
        '</div>' +
      '</div>' +
      // Right Column: Mechanical Fishka Checklist Items + Actions
      '<div class="w2k-col" style="flex:1 1 0">' +
        '<div class="w2k-group" style="flex:1 1 auto;min-height:0">' +
          '<div class="w2k-group-title" id="clItemsTitle">--</div>' +
          '<div class="flt-top-bar" style="margin-bottom:8px">' +
            '<div class="w2k-btn flt-act-btn" id="clRunFelis" data-input-group="TU154_EFB">' + t.btnRunFelis + '</div>' +
            '<div class="w2k-btn flt-act-btn" id="clCheckAll" data-input-group="TU154_EFB">' + t.btnCheckAll + '</div>' +
            '<div class="w2k-btn flt-act-btn" id="clReset" data-input-group="TU154_EFB">' + t.btnReset + '</div>' +
            '<div class="bevel-in flt-id-chip" id="clProgChip">0 / 0</div>' +
          '</div>' +
          '<div class="bevel-in cl-items-wrap" id="clItemsWrap"></div>' +
          '<div class="nvu-foot" style="margin-top:6px">' +
            '<span>' + t.legend + '</span>' +
            '<span id="clSideNote">--</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  function isItemDone(stage, item) {
    var v = efb.getL("TU_checklist_fishka_" + item.f) >= 0.5 ? 1 : 0;
    return v === stage.doneVal;
  }
  function setItemDone(stage, item, done) {
    var val = done ? stage.doneVal : (1 - stage.doneVal);
    efb.setL("TU_checklist_fishka_" + item.f, val);
  }
  efb.press(q("clRunFelis"), function () {
    var s = curStage();
    efb.setL("TU_checklist_side", s.side);
    // Reset fishkas for this stage so Felis chk_*.lua checks each item live
    for (var i = 0; i < s.items.length; i++) setItemDone(s, s.items[i], false);
    efb.setL("TU_checklist_checklist_selected", s.id);
    efb.toast(t.toastRun + ": " + (efb.lang === "ru" ? s.ru : s.en));
    update();
  });
  efb.press(q("clCheckAll"), function () {
    var s = curStage();
    efb.setL("TU_checklist_side", s.side);
    for (var i = 0; i < s.items.length; i++) setItemDone(s, s.items[i], true);
    update();
  });
  efb.press(q("clReset"), function () {
    var s = curStage();
    efb.setL("TU_checklist_side", s.side);
    for (var i = 0; i < s.items.length; i++) setItemDone(s, s.items[i], false);
    efb.setL("TU_checklist_checklist_selected", 0);
    update();
  });
  function update() {
    var isRu = efb.lang === "ru";
    var s = curStage();
    // Render 9 stage buttons
    var sl = q("clStageList");
    var sHtml = "";
    for (var i = 0; i < STAGES.length; i++) {
      var sg = STAGES[i];
      var doneCnt = 0;
      for (var k = 0; k < sg.items.length; k++) if (isItemDone(sg, sg.items[k])) doneCnt++;
      var allDone = doneCnt === sg.items.length;
      var active = sg.id === s.id;
      sHtml +=
        '<div class="w2k-btn cl-stage-btn' + (active ? ' pushed on' : '') + '" data-st="' + sg.id + '" data-input-group="TU154_EFB">' +
          '<span class="cl-st-name">' + (isRu ? sg.ru : sg.en) + '</span>' +
          '<span class="cl-st-cnt' + (allDone ? ' ok' : '') + '">' + doneCnt + '/' + sg.items.length + '</span>' +
        '</div>';
    }
    sl.innerHTML = sHtml;
    var sBtns = sl.querySelectorAll("[data-st]");
    for (var b = 0; b < sBtns.length; b++) {
      (function (el) {
        var id = Number(el.getAttribute("data-st"));
        efb.press(el, function () {
          st.stageId = id;
          var ns = curStage();
          efb.setL("TU_checklist_side", ns.side);
          update();
        });
      })(sBtns[b]);
    }
    q("clItemsTitle").textContent = (isRu ? s.ru : s.en) + " - " + (s.side === 0 ? t.sideTo : t.sideLdg);
    q("clSideNote").textContent = (s.side === 0 ? t.sideTo : t.sideLdg) + " (side=" + s.side + ")";
    // Render checklist rows with mechanical fishka slider & live hold reason
    var wrap = q("clItemsWrap");
    var doneTotal = 0;
    var holdCount = 0;
    var rHtml = "";
    for (var j = 0; j < s.items.length; j++) {
      var it = s.items[j];
      var done = isItemDone(s, it);
      if (done) doneTotal++;
      var probe = checkLive(it.chk);
      if (probe && !probe.ok && !done) holdCount++;
      var roleCls = it.role === "FE" ? "fe" : (it.role === "NAV" ? "nav" : "cpt");
      var probeHtml = "";
      if (probe) {
        probeHtml = '<span class="cl-probe ' + (probe.ok ? 'ok' : 'bad') + '">' + probe.msg + '</span>';
      }
      rHtml +=
        '<div class="cl-item-row' + (done ? ' done' : '') + '" data-fi="' + j + '" data-input-group="TU154_EFB">' +
          '<div class="cl-fishka ' + (done ? 'checked' : '') + '"><div class="cl-knob"></div></div>' +
          '<span class="cl-role ' + roleCls + '">' + it.role + '</span>' +
          '<span class="cl-label">' + (isRu ? it.ru : it.en) + '</span>' +
          probeHtml +
        '</div>';
    }
    wrap.innerHTML = rHtml;
    var rows = wrap.querySelectorAll("[data-fi]");
    for (var r = 0; r < rows.length; r++) {
      (function (el) {
        var idx = Number(el.getAttribute("data-fi"));
        efb.press(el, function () {
          var item = s.items[idx];
          setItemDone(s, item, !isItemDone(s, item));
          update();
        });
      })(rows[r]);
    }
    q("clProgChip").textContent = doneTotal + " / " + s.items.length;
    var sb = (isRu ? s.ru : s.en) + ": " + doneTotal + "/" + s.items.length + (holdCount ? (" | " + holdCount + " " + t.holdSuffix) : (" | " + t.sbClear));
    efb.setStatus(sb, holdCount > 0);
  }
  update();
  return { update: update };
}
