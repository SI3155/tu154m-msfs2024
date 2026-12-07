// Tu-154M 3D EFB — Performance (Takeoff/Landing Speed Card) & Metric/Imperial Converter (GPL-3).
function tu154PerfApp(efb, host) {
  var t = efb.t().perf;
  var LB_TO_KG = 0.45359237;
  var T_V1_28 = [[70, 205], [75, 210], [80, 220], [85, 230], [90, 235], [95, 240], [100, 250]];
  var T_VR_28 = [[70, 215], [75, 220], [80, 230], [85, 240], [90, 245], [95, 250], [100, 260]];
  var T_V2_28 = [[70, 235], [75, 245], [80, 250], [85, 260], [90, 270], [95, 275], [100, 280]];
  var T_V1_15 = [[70, 220], [75, 230], [80, 235], [85, 245], [90, 250], [95, 260], [100, 270]];
  var T_VR_15 = [[70, 230], [75, 240], [80, 245], [85, 255], [90, 260], [95, 270], [100, 280]];
  var T_V2_15 = [[70, 270], [75, 280], [80, 285], [85, 295], [90, 305], [95, 315], [100, 320]];
  var T_VFL0  = [[70, 360], [95, 360], [100, 365]];
  var L_F0  = [[60, 318], [65, 332], [70, 344], [75, 356], [80, 368], [85, 380], [90, 401]];
  var L_F15 = [[60, 251], [65, 261], [70, 270], [75, 280], [80, 288], [85, 297], [90, 305]];
  var L_F28 = [[60, 236], [65, 247], [70, 255], [75, 265], [80, 273], [85, 282], [90, 288]];
  var L_F36 = [[60, 232], [65, 242], [70, 250], [75, 260], [80, 268], [85, 276], [90, 283]];
  var L_F45 = [[60, 230], [65, 240], [70, 247], [75, 257], [80, 265], [85, 272], [90, 280]];
  function interp(tbl, x) {
    if (x <= tbl[0][0]) return tbl[0][1];
    var last = tbl[tbl.length - 1];
    if (x >= last[0]) return last[1];
    for (var i = 0; i + 1 < tbl.length; i++) {
      var a = tbl[i], b = tbl[i + 1];
      if (x >= a[0] && x <= b[0]) {
        return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
      }
    }
    return last[1];
  }
  function kmhKt(kmh) {
    var k = Math.round(kmh);
    return k + " km/h  /  " + Math.round(k / 1.852) + " kt";
  }
  if (!window.TU154_PERF_STATE) {
    window.TU154_PERF_STATE = {
      toFlap: 28,
      weightSrc: "live",  // "live" | "manual"
      manualTon: 94.2,
      ldTon: 76.0,
      convTab: "press",  // "press" | "alt" | "spd" | "wt"
      qnhHpa: 1013,
      altM: 10100,
      vsMps: 10.0,
      spdKmh: 500,
      distKm: 150,
      wtKg: 94200
    };
  }
  var st = window.TU154_PERF_STATE;
  host.innerHTML =
    '<div class="w2k-cols">' +
      // Left Column: Felis RLE Speed Card (Takeoff + Landing)
      '<div class="w2k-col" style="flex:1.05 1 0">' +
        '<div class="w2k-group">' +
          '<div class="w2k-group-title">' + t.grpTo + '</div>' +
          '<div class="w2k-row">' +
            '<span class="ld-lbl">' + t.toWeight + '</span>' +
            '<div class="ld-ctl">' +
              '<div class="w2k-btn" style="height:28px;padding:0 8px;font-size:13px;margin-right:6px" id="pfSyncLive" data-input-group="TU154_EFB">' + t.btnLive + '</div>' +
              '<div class="w2k-btn ld-step" id="pfToWM" data-input-group="TU154_EFB">-</div>' +
              '<div class="bevel-in ld-val" id="pfToWV" data-input-group="TU154_EFB">94.2 t</div>' +
              '<div class="w2k-btn ld-step" id="pfToWP" data-input-group="TU154_EFB">+</div>' +
            '</div>' +
          '</div>' +
          '<div class="w2k-row">' +
            '<span class="ld-lbl">' + t.toFlaps + '</span>' +
            '<div class="w2k-seg" id="pfFlapSeg">' +
              '<div class="w2k-btn w2k-seg-item" style="height:30px;min-width:86px;font-size:14px" data-val="28" data-input-group="TU154_EFB">28°</div>' +
              '<div class="w2k-btn w2k-seg-item" style="height:30px;min-width:86px;font-size:14px" data-val="15" data-input-group="TU154_EFB">15°</div>' +
            '</div>' +
          '</div>' +
          '<div class="bevel-in w2k-readout" style="margin-top:4px">' +
            '<div class="w2k-kv"><span class="k">V1</span><span class="v ok" id="pfV1">--</span></div>' +
            '<div class="w2k-kv"><span class="k">VR</span><span class="v ok" id="pfVr">--</span></div>' +
            '<div class="w2k-kv"><span class="k">V2</span><span class="v ok" id="pfV2">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.flRetract + '</span><span class="v" id="pfVfl0">--</span></div>' +
          '</div>' +
          '<div class="w2k-row" style="margin-top:6px">' +
            '<div class="w2k-btn" style="flex:1 1 auto;height:34px;font-size:14px" id="pfSetBugs" data-input-group="TU154_EFB">' + t.btnSetBugs + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="w2k-group" style="flex:1 1 auto">' +
          '<div class="w2k-group-title">' + t.grpLdg + '</div>' +
          '<div class="w2k-row">' +
            '<span class="ld-lbl">' + t.ldWeight + '</span>' +
            '<div class="ld-ctl">' +
              '<div class="w2k-btn ld-step" id="pfLdWM" data-input-group="TU154_EFB">-</div>' +
              '<div class="bevel-in ld-val" id="pfLdWV" data-input-group="TU154_EFB">76.0 t</div>' +
              '<div class="w2k-btn ld-step" id="pfLdWP" data-input-group="TU154_EFB">+</div>' +
            '</div>' +
          '</div>' +
          '<div class="bevel-in w2k-readout" style="flex:1 1 auto;margin-top:4px">' +
            '<div class="w2k-kv"><span class="k">' + t.flaps + ' 0°</span><span class="v" id="pfL0">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.flaps + ' 15°</span><span class="v" id="pfL15">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.flaps + ' 28°</span><span class="v" id="pfL28">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.flaps + ' 36°</span><span class="v" id="pfL36">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.flaps + ' 45° (Vref)</span><span class="v ok" id="pfL45">--</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      // Right Column: Metric <-> Imperial Aviation Converter (UConvert)
      '<div class="w2k-col" style="flex:0.95 1 0">' +
        '<div class="w2k-group" style="flex:1 1 auto">' +
          '<div class="w2k-group-title">' + t.grpConv + '</div>' +
          '<div class="w2k-btn-pair" id="pfConvTabs" style="margin-bottom:10px">' +
            '<div class="w2k-btn ld-preset" data-tab="press" data-input-group="TU154_EFB">' + t.tabPress + '</div>' +
            '<div class="w2k-btn ld-preset" data-tab="alt" data-input-group="TU154_EFB">' + t.tabAlt + '</div>' +
            '<div class="w2k-btn ld-preset" data-tab="spd" data-input-group="TU154_EFB">' + t.tabSpd + '</div>' +
            '<div class="w2k-btn ld-preset" data-tab="wt" data-input-group="TU154_EFB">' + t.tabWt + '</div>' +
          '</div>' +
          '<div id="pfConvBody" style="display:flex;flex-direction:column;flex:1 1 auto"></div>' +
          '<div class="bevel-in w2k-readout" style="margin-top:auto">' +
            '<div style="font-weight:700;margin-bottom:4px">' + t.quickRef + '</div>' +
            '<div class="w2k-kv"><span class="k">Flaps 15/28/36/45</span><span class="v">420/360/330/300 km/h</span></div>' +
            '<div class="w2k-kv"><span class="k">Gear Vle / Vmo / Mmo</span><span class="v">400 / 600 km/h / M0.88</span></div>' +
            '<div class="w2k-kv"><span class="k">1013.25 hPa</span><span class="v">760.0 mmHg / 29.92 inHg</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  function liveTon() {
    var kg = efb.getA("TOTAL WEIGHT", "pounds") * LB_TO_KG;
    return kg > 50000 ? Math.round((kg / 1000) * 10) / 10 : st.manualTon;
  }
  var flapBtns = q("pfFlapSeg").querySelectorAll(".w2k-seg-item");
  for (var i = 0; i < flapBtns.length; i++) {
    (function (el) {
      efb.press(el, function () {
        st.toFlap = Number(el.getAttribute("data-val"));
        update();
      });
    })(flapBtns[i]);
  }
  efb.press(q("pfSyncLive"), function () {
    st.weightSrc = "live";
    st.manualTon = liveTon();
    update();
  });
  efb.press(q("pfToWM"), function () { st.weightSrc = "manual"; st.manualTon = Math.max(60, Math.round((st.manualTon - 1) * 10) / 10); update(); });
  efb.press(q("pfToWP"), function () { st.weightSrc = "manual"; st.manualTon = Math.min(102, Math.round((st.manualTon + 1) * 10) / 10); update(); });
  efb.press(q("pfToWV"), function () {
    efb.openKeypad(t.toWeight + " (t)", String(Math.round(st.manualTon)), function (s) {
      st.weightSrc = "manual";
      st.manualTon = Math.max(60, Math.min(102, Number(s) || 90));
      update();
    });
  });
  efb.press(q("pfLdWM"), function () { st.ldTon = Math.max(58, Math.round((st.ldTon - 1) * 10) / 10); update(); });
  efb.press(q("pfLdWP"), function () { st.ldTon = Math.min(92, Math.round((st.ldTon + 1) * 10) / 10); update(); });
  efb.press(q("pfLdWV"), function () {
    efb.openKeypad(t.ldWeight + " (t)", String(Math.round(st.ldTon)), function (s) {
      st.ldTon = Math.max(58, Math.min(92, Number(s) || 76));
      update();
    });
  });
  efb.press(q("pfSetBugs"), function () {
    var wt = st.weightSrc === "live" ? liveTon() : st.manualTon;
    var v1 = Math.round(interp(st.toFlap === 15 ? T_V1_15 : T_V1_28, wt));
    var vr = Math.round(interp(st.toFlap === 15 ? T_VR_15 : T_VR_28, wt));
    var v2 = Math.round(interp(st.toFlap === 15 ? T_V2_15 : T_V2_28, wt));
    if (st.toFlap === 15) {
      efb.setL("TU_speeds_v1_15", v1);
      efb.setL("TU_speeds_vr_15", vr);
      efb.setL("TU_speeds_v2_15", v2);
    } else {
      efb.setL("TU_speeds_v1_28", v1);
      efb.setL("TU_speeds_vr_28", vr);
      efb.setL("TU_speeds_v2_28", v2);
    }
    efb.toast(t.toastBugs + ": V1 " + v1 + " / VR " + vr + " / V2 " + v2 + " km/h");
  });
  var convTabs = q("pfConvTabs").querySelectorAll("[data-tab]");
  for (var k = 0; k < convTabs.length; k++) {
    (function (el) {
      efb.press(el, function () {
        st.convTab = el.getAttribute("data-tab");
        renderConverter();
      });
    })(convTabs[k]);
  }
  function convRow(id, label, valText) {
    return (
      '<div class="ld-row" style="margin-bottom:8px">' +
        '<span class="ld-lbl" style="font-weight:700">' + label + '</span>' +
        '<div class="ld-ctl">' +
          '<div class="w2k-btn ld-step" id="' + id + '_m" data-input-group="TU154_EFB">-</div>' +
          '<div class="bevel-in ld-val wide" style="min-width:118px;font-size:16px" id="' + id + '_v" data-input-group="TU154_EFB">' + valText + '</div>' +
          '<div class="w2k-btn ld-step" id="' + id + '_p" data-input-group="TU154_EFB">+</div>' +
        '</div>' +
      '</div>'
    );
  }
  function renderConverter() {
    for (var i = 0; i < convTabs.length; i++) {
      convTabs[i].classList.toggle("pushed", convTabs[i].getAttribute("data-tab") === st.convTab);
    }
    var box = q("pfConvBody");
    if (st.convTab === "press") {
      var hpa = st.qnhHpa;
      var mmhg = hpa * 0.750064;
      var inhg = hpa * 0.02953;
      box.innerHTML =
        convRow("cvHpa", "QNH (hPa / mbar)", hpa.toFixed(1)) +
        convRow("cvMm", "QFE / QNH (mmHg)", mmhg.toFixed(1)) +
        convRow("cvIn", "Altimeter (inHg)", inhg.toFixed(2)) +
        '<div class="w2k-btn-pair" style="margin-top:4px">' +
          '<div class="w2k-btn ld-preset" id="cvStd" data-input-group="TU154_EFB">STD 1013.2 / 760</div>' +
          '<div class="w2k-btn ld-preset" id="cv750" data-input-group="TU154_EFB">750 mmHg</div>' +
        '</div>';
      efb.press(q("cvHpa_m"), function () { st.qnhHpa = Math.max(850, st.qnhHpa - 1); renderConverter(); });
      efb.press(q("cvHpa_p"), function () { st.qnhHpa = Math.min(1065, st.qnhHpa + 1); renderConverter(); });
      efb.press(q("cvHpa_v"), function () { efb.openKeypad("hPa", String(Math.round(st.qnhHpa)), function (s) { st.qnhHpa = Math.max(850, Math.min(1065, Number(s) || 1013)); renderConverter(); }); });
      efb.press(q("cvMm_m"), function () { st.qnhHpa = Math.max(850, st.qnhHpa - 1.33322); renderConverter(); });
      efb.press(q("cvMm_p"), function () { st.qnhHpa = Math.min(1065, st.qnhHpa + 1.33322); renderConverter(); });
      efb.press(q("cvMm_v"), function () { efb.openKeypad("mmHg", String(Math.round(mmhg)), function (s) { st.qnhHpa = Math.max(850, Math.min(1065, (Number(s) || 760) * 1.33322)); renderConverter(); }); });
      efb.press(q("cvIn_m"), function () { st.qnhHpa = Math.max(850, st.qnhHpa - 0.33864); renderConverter(); });
      efb.press(q("cvIn_p"), function () { st.qnhHpa = Math.min(1065, st.qnhHpa + 0.33864); renderConverter(); });
      efb.press(q("cvStd"), function () { st.qnhHpa = 1013.25; renderConverter(); });
      efb.press(q("cv750"), function () { st.qnhHpa = 1000.0; renderConverter(); });
    } else if (st.convTab === "alt") {
      box.innerHTML =
        convRow("cvAltM", "Altitude (m)", efb.fmtNum(Math.round(st.altM))) +
        convRow("cvAltFt", "Altitude (ft)", efb.fmtNum(Math.round(st.altM / 0.3048))) +
        convRow("cvVsM", "Vert Speed (m/s)", st.vsMps.toFixed(1)) +
        convRow("cvVsF", "Vert Speed (fpm)", efb.fmtNum(Math.round(st.vsMps * 196.85)));
      efb.press(q("cvAltM_m"), function () { st.altM = Math.max(0, st.altM - 300); renderConverter(); });
      efb.press(q("cvAltM_p"), function () { st.altM = Math.min(13000, st.altM + 300); renderConverter(); });
      efb.press(q("cvAltM_v"), function () { efb.openKeypad("Meters", String(Math.round(st.altM)), function (s) { st.altM = Math.max(0, Number(s) || 0); renderConverter(); }); });
      efb.press(q("cvAltFt_m"), function () { st.altM = Math.max(0, st.altM - 1000 * 0.3048); renderConverter(); });
      efb.press(q("cvAltFt_p"), function () { st.altM = Math.min(13000, st.altM + 1000 * 0.3048); renderConverter(); });
      efb.press(q("cvVsM_m"), function () { st.vsMps = Math.max(0, st.vsMps - 1); renderConverter(); });
      efb.press(q("cvVsM_p"), function () { st.vsMps = Math.min(30, st.vsMps + 1); renderConverter(); });
      efb.press(q("cvVsF_m"), function () { st.vsMps = Math.max(0, st.vsMps - 200 / 196.85); renderConverter(); });
      efb.press(q("cvVsF_p"), function () { st.vsMps = Math.min(30, st.vsMps + 200 / 196.85); renderConverter(); });
    } else if (st.convTab === "spd") {
      box.innerHTML =
        convRow("cvKmh", "Speed (km/h)", String(Math.round(st.spdKmh))) +
        convRow("cvKt", "Speed (kt)", String(Math.round(st.spdKmh / 1.852))) +
        convRow("cvKm", "Distance (km)", String(Math.round(st.distKm))) +
        convRow("cvNm", "Distance (nm)", String(Math.round(st.distKm / 1.852)));
      efb.press(q("cvKmh_m"), function () { st.spdKmh = Math.max(0, st.spdKmh - 10); renderConverter(); });
      efb.press(q("cvKmh_p"), function () { st.spdKmh = Math.min(1000, st.spdKmh + 10); renderConverter(); });
      efb.press(q("cvKt_m"), function () { st.spdKmh = Math.max(0, st.spdKmh - 10 * 1.852); renderConverter(); });
      efb.press(q("cvKt_p"), function () { st.spdKmh = Math.min(1000, st.spdKmh + 10 * 1.852); renderConverter(); });
      efb.press(q("cvKm_m"), function () { st.distKm = Math.max(0, st.distKm - 10); renderConverter(); });
      efb.press(q("cvKm_p"), function () { st.distKm = Math.min(5000, st.distKm + 10); renderConverter(); });
      efb.press(q("cvNm_m"), function () { st.distKm = Math.max(0, st.distKm - 10 * 1.852); renderConverter(); });
      efb.press(q("cvNm_p"), function () { st.distKm = Math.min(5000, st.distKm + 10 * 1.852); renderConverter(); });
    } else {
      box.innerHTML =
        convRow("cvKg", "Weight (kg)", efb.fmtNum(Math.round(st.wtKg))) +
        convRow("cvLb", "Weight (lb)", efb.fmtNum(Math.round(st.wtKg * 2.20462)));
      efb.press(q("cvKg_m"), function () { st.wtKg = Math.max(0, st.wtKg - 500); renderConverter(); });
      efb.press(q("cvKg_p"), function () { st.wtKg = Math.min(120000, st.wtKg + 500); renderConverter(); });
      efb.press(q("cvLb_m"), function () { st.wtKg = Math.max(0, st.wtKg - 1000 * LB_TO_KG); renderConverter(); });
      efb.press(q("cvLb_p"), function () { st.wtKg = Math.min(120000, st.wtKg + 1000 * LB_TO_KG); renderConverter(); });
    }
  }
  function update() {
    var wt = st.weightSrc === "live" ? liveTon() : st.manualTon;
    for (var i = 0; i < flapBtns.length; i++) {
      flapBtns[i].classList.toggle("on", Number(flapBtns[i].getAttribute("data-val")) === st.toFlap);
    }
    q("pfToWV").textContent = wt.toFixed(1) + " t";
    q("pfLdWV").textContent = st.ldTon.toFixed(1) + " t";
    var v1 = interp(st.toFlap === 15 ? T_V1_15 : T_V1_28, wt);
    var vr = interp(st.toFlap === 15 ? T_VR_15 : T_VR_28, wt);
    var v2 = interp(st.toFlap === 15 ? T_V2_15 : T_V2_28, wt);
    var vfl0 = interp(T_VFL0, wt);
    q("pfV1").textContent = kmhKt(v1);
    q("pfVr").textContent = kmhKt(vr);
    q("pfV2").textContent = kmhKt(v2);
    q("pfVfl0").textContent = kmhKt(vfl0);
    q("pfL0").textContent = kmhKt(interp(L_F0, st.ldTon));
    q("pfL15").textContent = kmhKt(interp(L_F15, st.ldTon));
    q("pfL28").textContent = kmhKt(interp(L_F28, st.ldTon));
    q("pfL36").textContent = kmhKt(interp(L_F36, st.ldTon));
    q("pfL45").textContent = kmhKt(interp(L_F45, st.ldTon));
    efb.setStatus("TO " + wt.toFixed(1) + "t F" + st.toFlap + "°: V1 " + Math.round(v1) + " / VR " + Math.round(vr) + " / V2 " + Math.round(v2) + " km/h | LDG F45° " + Math.round(interp(L_F45, st.ldTon)) + " km/h", false);
  }
  renderConverter();
  update();
  return { update: update };
}
