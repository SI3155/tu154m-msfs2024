// Tu-154M 3D EFB — Aircraft & Tablet Settings application (GPL-3).
function tu154SettingsApp(efb, host) {
  var t = efb.t().settings;
  function segHtml(id, items) {
    var s = '<div class="w2k-seg" id="' + id + '">';
    for (var i = 0; i < items.length; i++) {
      s += '<div class="w2k-btn w2k-seg-item" data-val="' + items[i][0] + '" data-input-group="TU154_EFB">' + items[i][1] + '</div>';
    }
    s += '</div>';
    return s;
  }
  host.innerHTML =
    '<div class="w2k-cols">' +
    // Left column: Navigation Suite & Aircraft Options
    '<div class="w2k-col" style="flex:1.08 1 0">' +
      '<div class="w2k-group">' +
        '<div class="w2k-group-title">' + t.grpNav + '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.navPrimary + '</div><div class="w2k-set-desc">' + t.navPrimaryDesc + '</div></div>' +
          segHtml("sNavMode", [["0", t.navNvu], ["1", t.navUns]]) +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.gnsShow + '</div><div class="w2k-set-desc">' + t.gnsDesc + '</div></div>' +
          segHtml("sGns", [["1", t.btnShow], ["0", t.btnHide]]) +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.mcpShow + '</div><div class="w2k-set-desc">' + t.mcpDesc + '</div></div>' +
          segHtml("sMcp", [["1", t.btnShow], ["0", t.btnHide]]) +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.simbrief + '</div><div class="w2k-set-desc">' + t.simbriefDesc + '</div></div>' +
          '<div class="bevel-in w2k-input-box" id="sSimbrief" data-input-group="TU154_EFB"><span id="sSimbriefVal">--</span><span style="opacity:0.65">#</span></div>' +
        '</div>' +
        '<div style="font-size:12px;color:var(--ink-muted);margin-top:6px">' + t.navCaveat + '</div>' +
      '</div>' +
      '<div class="w2k-group" style="flex:1 1 auto">' +
        '<div class="w2k-group-title">' + t.grpAircraft + '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.ckLang + '</div><div class="w2k-set-desc">' + t.ckLangDesc + '</div></div>' +
          segHtml("sCkLang", [["ru", t.langRu], ["en", t.langEn]]) +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.yokes + '</div><div class="w2k-set-desc">' + t.yokesDesc + '</div></div>' +
          segHtml("sYokes", [["0", t.btnShow], ["1", t.btnHide]]) +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.pedals + '</div><div class="w2k-set-desc">' + t.pedalsDesc + '</div></div>' +
          segHtml("sPedals", [["1", t.btnYes], ["0", t.btnNo]]) +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.crewVo + '</div><div class="w2k-set-desc">' + t.crewVoDesc + '</div></div>' +
          '<div class="w2k-seg">' +
            '<div class="w2k-btn w2k-seg-item" id="sCrewOn" data-input-group="TU154_EFB">' + t.btnOn + '</div>' +
            '<div class="w2k-btn w2k-seg-item" id="sCrewRst" data-input-group="TU154_EFB">' + t.btnResetCrew + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.autofe + '</div><div class="w2k-set-desc">' + t.autofeDesc + '</div></div>' +
          segHtml("sAutoFe", [["1", t.btnOn], ["0", t.btnOff]]) +
        '</div>' +
      '</div>' +
    '</div>' +
    // Right column: Independent Tablet Settings & Power
    '<div class="w2k-col" style="flex:0.92 1 0">' +
      '<div class="w2k-group" style="flex:1 1 auto">' +
        '<div class="w2k-group-title">' + t.grpEfb + ' (' + efb.unitLabel() + ')</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.efbLang + '</div><div class="w2k-set-desc">' + t.efbLangDesc + '</div></div>' +
          segHtml("sEfbLang", [["en", t.langEn], ["ru", t.langRu]]) +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.theme + '</div><div class="w2k-set-desc">' + t.themeDesc + '</div></div>' +
          segHtml("sTheme", [["day", efb.t().day], ["night", efb.t().night]]) +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.bright + '</div><div class="w2k-set-desc">' + t.brightDesc + '</div></div>' +
          '<div style="display:flex;align-items:center">' +
            '<div class="w2k-btn" style="width:34px;height:34px;padding:0" id="sBrtDec" data-input-group="TU154_EFB">-</div>' +
            '<div class="bevel-in w2k-bar-track"><div class="w2k-bar-fill" id="sBrtFill"></div></div>' +
            '<div class="w2k-btn" style="width:34px;height:34px;padding:0" id="sBrtInc" data-input-group="TU154_EFB">+</div>' +
          '</div>' +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.cable + '</div><div class="w2k-set-desc">' + t.cableDesc + '</div></div>' +
          segHtml("sCable", [["1", t.btnShow], ["0", t.btnHide]]) +
        '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.powerTest + '</div><div class="w2k-set-desc">' + t.powerTestDesc + '</div></div>' +
          '<div class="w2k-seg">' +
            '<div class="w2k-btn w2k-seg-item" id="sReboot" data-input-group="TU154_EFB">' + t.btnReboot + '</div>' +
            '<div class="w2k-btn w2k-seg-item" id="sShut" data-input-group="TU154_EFB">' + t.btnShutdown + '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="w2k-group" style="margin-top:8px">' +
        '<div class="w2k-group-title">' + t.grpLighting + '</div>' +
        '<div class="w2k-set-row">' +
          '<div class="w2k-set-meta"><div class="w2k-set-title">' + t.autoLights + '</div><div class="w2k-set-desc">' + t.autoLightsDesc + '</div></div>' +
          '<div class="w2k-seg" id="sAutoLt">' +
            '<div class="w2k-btn w2k-seg-item" data-val="1" data-input-group="TU154_EFB">' + t.btnOn + '</div>' +
            '<div class="w2k-btn w2k-seg-item" data-val="0" data-input-group="TU154_EFB">' + t.btnOff + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="w2k-row" style="margin-top:8px">' +
          '<div class="w2k-btn" style="flex:1 1 auto;height:36px" id="sSaveState" data-input-group="TU154_EFB">' + t.btnSave + '</div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  function bindSeg(id, getFn, setFn) {
    var box = q(id);
    if (!box) return function () {};
    var items = box.querySelectorAll(".w2k-seg-item");
    for (var i = 0; i < items.length; i++) {
      (function (el) {
        var val = el.getAttribute("data-val");
        efb.press(el, function () {
          setFn(val);
          sync();
        });
      })(items[i]);
    }
    function sync() {
      var cur = String(getFn());
      for (var j = 0; j < items.length; j++) {
        items[j].classList.toggle("on", items[j].getAttribute("data-val") === cur);
      }
    }
    sync();
    return sync;
  }
  var syncNav = bindSeg("sNavMode",
    function () { return efb.getL("TU_nav_uns_enabled") >= 0.5 ? "1" : "0"; },
    function (v) {
      var val = v === "1" ? "1" : "0";
      efb.setL("TU_nav_uns_enabled", Number(val));
      efb.saveGlobalPref("NAV_UNS", val);
      efb.setL("TU_save_state", 1);
    }
  );
  var syncGns = bindSeg("sGns",
    function () { return efb.getL("TU_anim_show_gns") >= 0.5 ? "1" : "0"; },
    function (v) {
      var val = v === "1" ? "1" : "0";
      efb.setL("TU_anim_show_gns", Number(val));
      efb.saveGlobalPref("SHOW_GNS", val);
      efb.setL("TU_save_state", 1);
    }
  );
  var syncMcp = bindSeg("sMcp",
    function () { return efb.getL("TU_mcp_as140_enabled") >= 0.5 ? "1" : "0"; },
    function (v) {
      var val = v === "1" ? "1" : "0";
      efb.setL("TU_mcp_as140_enabled", Number(val));
      efb.saveGlobalPref("MCP_SHOW", val);
      efb.setL("TU_save_state", 1);
    }
  );
  var syncCkLang = bindSeg("sCkLang",
    function () { return efb.getL("TU_lang_hide_rus_objects") >= 0.5 ? "en" : "ru"; },
    function (v) {
      if (v === "en") {
        efb.setL("TU_lang_hide_rus_objects", 1);
        efb.setL("TU_lang_hide_eng_objects", 0);
        efb.saveGlobalPref("CK_LANG", "en");
      } else {
        efb.setL("TU_lang_hide_rus_objects", 0);
        efb.setL("TU_lang_hide_eng_objects", 1);
        efb.saveGlobalPref("CK_LANG", "ru");
      }
      efb.setL("TU_save_state", 1);
    }
  );
  var syncYokes = bindSeg("sYokes",
    function () { return efb.getL("XP_cockpit2_switches_custom_slider_on_8") >= 0.5 ? "1" : "0"; },
    function (v) {
      var val = v === "1" ? "1" : "0";
      efb.setL("XP_cockpit2_switches_custom_slider_on_8", Number(val));
      efb.saveGlobalPref("YOKES_HIDE", val);
      efb.setL("TU_save_state", 1);
    }
  );
  var syncPedals = bindSeg("sPedals",
    function () { return efb.getL("TU_have_pedals") >= 0.5 ? "1" : "0"; },
    function (v) {
      var val = v === "1" ? "1" : "0";
      efb.setL("TU_have_pedals", Number(val));
      efb.saveGlobalPref("PEDALS", val);
      efb.setL("TU_save_state", 1);
    }
  );
  var syncAutoFe = bindSeg("sAutoFe",
    function () { return efb.getL("TU_autofe_master") >= 0.5 ? "1" : "0"; },
    function (v) {
      var val = v === "1" ? "1" : "0";
      efb.setL("TU_autofe_master", Number(val));
      efb.saveGlobalPref("AUTOFE", val);
      efb.setL("TU_save_state", 1);
    }
  );
  var syncEfbLang = bindSeg("sEfbLang",
    function () { return efb.lang; },
    function (v) { efb.setLang(v); }
  );
  var syncTheme = bindSeg("sTheme",
    function () { return efb.theme; },
    function (v) { efb.setTheme(v); }
  );
  var cableLv = "TU_efb_cable_" + efb.side;
  var syncCable = bindSeg("sCable",
    function () { return efb.getL(cableLv) >= 0.5 ? "1" : "0"; },
    function (v) { efb.savePref("CABLE", v === "1" ? "1" : "0"); efb.setL(cableLv, v === "1" ? 1 : 0); }
  );
  var syncAutoLt = bindSeg("sAutoLt",
    function () { return efb.getL("TU_auto_cockpit_lights_off") >= 0.5 ? "0" : "1"; },
    function (v) {
      var on = (v === "1");
      efb.saveGlobalPref("AUTO_CK_LTS", on ? "1" : "0");
      efb.setL("TU_auto_cockpit_lights_off", on ? 0 : 1);
      if (on) {
        var nextRst = Math.round(efb.getL("TU_auto_cockpit_lights_rst")) + 1;
        efb.setL("TU_auto_cockpit_lights_rst", nextRst);
      }
      efb.setL("TU_save_state", 1);
    }
  );
  efb.press(q("sSimbrief"), function () {
    efb.openTextKeyboard(t.kpSimbrief, efb.simbriefId, 24, function (val) {
      efb.setSimbriefId(val);
      update();
    });
  });
  efb.press(q("sCrewOn"), function () {
    efb.toggleL("TU_sounds_enable_crew_vo");
    var on = efb.getL("TU_sounds_enable_crew_vo") >= 0.5 ? "1" : "0";
    efb.saveGlobalPref("CREW_VO", on);
    efb.setL("TU_save_state", 1);
    update();
  });
  efb.press(q("sCrewRst"), function () {
    efb.setL("TU_sound_reset_crew", 1);
  });
  efb.press(q("sBrtDec"), function () { efb.setBrightness(efb.brightness - 10); update(); });
  efb.press(q("sBrtInc"), function () { efb.setBrightness(efb.brightness + 10); update(); });
  efb.press(q("sReboot"), function () { efb.startBoot(); });
  efb.press(q("sShut"), function () { efb.startShutdown(); });
  efb.press(q("sSaveState"), function () {
    if (efb.saveAllPrefsNow) efb.saveAllPrefsNow();
    else efb.setL("TU_save_state", 1);
    efb.toast(t.toastSaved);
  });
  function update() {
    syncNav();
    syncGns();
    syncMcp();
    syncCkLang();
    syncYokes();
    syncPedals();
    syncAutoFe();
    syncEfbLang();
    syncTheme();
    syncCable();
    syncAutoLt();
    var sb = q("sSimbriefVal");
    if (sb) sb.textContent = efb.simbriefId ? efb.simbriefId : t.simbriefNone;
    var crewOn = efb.getL("TU_sounds_enable_crew_vo") >= 0.5;
    var crewBtn = q("sCrewOn");
    if (crewBtn) {
      crewBtn.classList.toggle("on", crewOn);
      crewBtn.textContent = crewOn ? t.btnOn : t.btnOff;
    }
    var fill = q("sBrtFill");
    if (fill) {
      var pct = Math.max(0, Math.min(100, Math.round(((efb.brightness - 30) / 70) * 100)));
      fill.style.width = pct + "%";
    }
    var navTxt = efb.getL("TU_nav_uns_enabled") >= 0.5 ? t.navUns : t.navNvu;
    efb.setStatus(efb.unitLabel() + " | " + navTxt + " | " + efb.brightness + "%", false);
  }
  update();
  return { update: update };
}
