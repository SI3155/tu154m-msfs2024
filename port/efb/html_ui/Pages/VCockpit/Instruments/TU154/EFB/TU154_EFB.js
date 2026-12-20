var TU154_EFB_APP_ORDER = [
  "flight", "charts", "nvu", "vnav", "autofe", "ground",
  "load", "perf", "checklist", "aircraft", "sound", "settings"
];
class Tu154Efb extends BaseInstrument {
  get templateID() { return "TU154_EFB"; }
  get isInteractive() { return true; }
  connectedCallback() {
    super.connectedCallback();
    this.frame = 0;
    this.side = this.detectSide();
    this.lang = this.loadPref("LANG", "en");
    this.theme = this.loadPref("THEME", "day");
    this.brightness = Number(this.loadPref("BRT", "100")) || 100;
    this.simbriefId = this.loadGlobalPref("SIMBRIEF", "");
    this.windows = {};
    this.openList = [];
    this.zOrder = [];
    this.focusedApp = null;
    this.activeApp = null;
    this.deskHiddenApps = null;
    this.snapGrid = this.loadPref("SNAP_GRID", "1") !== "0";
    this.iconPos = this.loadIconPositions();
    this.dragState = null;
    this.lastTitleClickMs = 0;
    this.lastTitleClickApp = null;
    this.resizeRafPending = false;
    this.resizeRafApp = null;
    this.powerState = "on";  // "on" | "booting" | "shutting" | "off"
    this.lastPwrSeq = this.getL("TU_efb_pwr_seq_" + this.side);
    this.lastRtRuns = -1;
    this.bootTimers = [];
    this.toastUntil = 0;
    this.statusText = "";
    this.statusWarn = false;
    this.el = function (id) { return this.querySelector("#" + id); }.bind(this);
    this.applyTheme();
    this.applyBrightness();
    this.bindChrome();
    this.renderChrome();
    // Preview harness hook (offline screenshots only; ignored in sim)
    var pv = window.TU154_EFB_PREVIEW;
    if (pv) {
      if (pv.side) this.side = pv.side;
      if (pv.lang) this.lang = pv.lang;
      if (pv.theme) this.theme = pv.theme;
      if (typeof pv.brightness === "number") this.brightness = pv.brightness;
      if (typeof pv.simbriefId === "string") this.simbriefId = pv.simbriefId;
      if (pv.iconPos) this.iconPos = Object.assign(this.defaultIconPositions(), pv.iconPos);
      this.applyTheme();
      this.applyBrightness();
      this.renderChrome();
      if (pv.mode === "boot") {
        this.showBootFrame(pv.bootStep || 2);
      } else if (pv.mode === "off") {
        this.setPowerOff();
      } else if (pv.multiApps && pv.multiApps.length) {
        for (var mi = 0; mi < pv.multiApps.length; mi++) {
          var item = pv.multiApps[mi];
          if (typeof item === "string") {
            this.openApp(item);
          } else if (item && item.app) {
            this.openApp(item.app, item);
          }
        }
        if (pv.tile) this.tileWindowsSideBySide();
        if (pv.focusApp && this.windows[pv.focusApp]) this.focusWindow(pv.focusApp);
      } else if (pv.app) {
        var singleOpts = {};
        if (typeof pv.maximized === "boolean") singleOpts.maximized = pv.maximized;
        if (pv.winRect) {
          singleOpts.x = pv.winRect.x;
          singleOpts.y = pv.winRect.y;
          singleOpts.w = pv.winRect.w;
          singleOpts.h = pv.winRect.h;
        }
        if (pv.minimized) singleOpts.minimized = true;
        this.openApp(pv.app, singleOpts);
      }
      if (pv.openMenu) this.toggleStartMenu(true);
      if (pv.showCtxMenu) this.openContextMenu(pv.showCtxMenu.x || 420, pv.showCtxMenu.y || 240);
      this.updateClock();
      return;
    }
    // Default on spawn: mounted & powered on, Ground Servicing open on Captain side, Settings on FO side
    if (this.side === "L") {
      try { this.syncSoundMixer(); } catch (e) {}
      try { this.syncAutoLightsPref(); } catch (e) {}
      try { this.syncAircraftPrefs(); } catch (e) {}
      try { this.bindNavRouteSync(); } catch (e) {}
    }
    try { this.syncCablePref(); } catch (e) {}
    try { this.openApp(this.side === "R" ? "settings" : "ground"); } catch (e) {}
    try { this.updateClock(); } catch (e) {}
  }
  syncAutoLightsPref() {
    if (this.getL("TU_prefs_loaded") >= 0.5) return;
    var saved = this.loadGlobalPref("AUTO_CK_LTS", "1");
    this.setL("TU_auto_cockpit_lights_off", saved === "0" ? 1 : 0);
  }
  syncAircraftPrefs() {
    if (this.getL("TU_prefs_loaded") >= 0.5) return;
    var map = [
      ["NAV_UNS", "TU_nav_uns_enabled"],
      ["SHOW_GNS", "TU_anim_show_gns"],
      ["MCP_SHOW", "TU_mcp_as140_enabled"],
      ["YOKES_HIDE", "XP_cockpit2_switches_custom_slider_on_8"],
      ["PEDALS", "TU_have_pedals"],
      ["CREW_VO", "TU_sounds_enable_crew_vo"],
      ["AUTOFE", "TU_autofe_master"],
      ["RAND_FAIL", "TU_failures_failures_enabled"],
      ["OP_LIMITS", "TU_port_op_limits_enabled"],
      ["WEAR_OIL", "TU_port_wear_enabled"],
      ["NVU_GPS_OFF", "TU_EFB_NVU_GPS_OFF"]
    ];
    var restored = false;
    for (var i = 0; i < map.length; i++) {
      var v = this.loadGlobalPref(map[i][0], "");
      if (v !== "") {
        this.setL(map[i][1], Number(v) >= 0.5 ? 1 : 0);
        restored = true;
      }
    }
    var ck = this.loadGlobalPref("CK_LANG", "");
    if (ck === "en") {
      this.setL("TU_lang_hide_rus_objects", 1);
      this.setL("TU_lang_hide_eng_objects", 0);
      restored = true;
    } else if (ck === "ru") {
      this.setL("TU_lang_hide_rus_objects", 0);
      this.setL("TU_lang_hide_eng_objects", 1);
      restored = true;
    }
    if (restored) this.setL("TU_save_state", 1);
  }
  saveAllPrefsNow() {
    this.savePref("LANG", this.lang);
    this.savePref("THEME", this.theme);
    this.savePref("BRT", String(this.brightness));
    this.savePref("CABLE", this.getL("TU_efb_cable_" + this.side) >= 0.5 ? "1" : "0");
    this.saveGlobalPref("SIMBRIEF", this.simbriefId || "");
    this.saveGlobalPref("AUTO_CK_LTS", this.getL("TU_auto_cockpit_lights_off") >= 0.5 ? "0" : "1");
    this.saveGlobalPref("NAV_UNS", this.getL("TU_nav_uns_enabled") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("SHOW_GNS", this.getL("TU_anim_show_gns") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("MCP_SHOW", this.getL("TU_mcp_as140_enabled") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("CK_LANG", this.getL("TU_lang_hide_rus_objects") >= 0.5 ? "en" : "ru");
    this.saveGlobalPref("YOKES_HIDE", this.getL("XP_cockpit2_switches_custom_slider_on_8") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("PEDALS", this.getL("TU_have_pedals") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("CREW_VO", this.getL("TU_sounds_enable_crew_vo") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("AUTOFE", this.getL("TU_autofe_master") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("RAND_FAIL", this.getL("TU_failures_failures_enabled") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("OP_LIMITS", this.getL("TU_port_op_limits_enabled") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("WEAR_OIL", this.getL("TU_port_wear_enabled") >= 0.5 ? "1" : "0");
    this.saveGlobalPref("NVU_GPS_OFF", this.getL("TU_EFB_NVU_GPS_OFF") >= 0.5 ? "1" : "0");
    this.setL("TU_save_state", 1);
  }
  syncCablePref() {
    var saved = this.loadPref("CABLE", this.side === "L" ? "1" : "0");
    this.setL("TU_efb_cable_" + this.side, saved === "1" ? 1 : 0);
  }
  bindNavRouteSync() {
    var self = this;
    if (!window.TU154Nav || !window.TU154Nav.onRouteSync || !window.TU154Nav.plannedFixes) return;
    window.TU154Nav.onRouteSync(function (rawRoute) {
      window.TU154Nav.plannedFixes(rawRoute).then(function (data) {
        if (!data || !data.fixes || data.fixes.length < 2) return;
        if (typeof window.TU154_BUILD_MSFS_OFP === "function") {
          window.TU154_MSFS_PLAN = window.TU154_BUILD_MSFS_OFP(data, null);
          window.TU154_MSFS_BANNER_DISMISSED = false;
          var fw = self.windows.flight;
          if (fw && fw.appObj && fw.appObj.update) fw.appObj.update();
        }
      }).catch(function () {});
    });
  }
  syncSoundMixer() {
    if (this.getL("TU_prefs_loaded") >= 0.5) return;
    var defs = [
      { key: "master", lv: "TU_sounds_voulme", def: 100, scale: 10 },
      { key: "engines", lv: "TU_snd_gain_engines", def: 100, scale: 0.01 },
      { key: "wind", lv: "TU_snd_gain_wind", def: 85, scale: 0.01 },
      { key: "cockpit", lv: "TU_snd_gain_cockpit", def: 90, scale: 0.01 },
      { key: "warn", lv: "TU_snd_gain_warnings", def: 100, scale: 0.01 },
      { key: "crew", lv: "TU_snd_gain_crew", def: 95, scale: 0.01 }
    ];
    for (var i = 0; i < defs.length; i++) {
      var d = defs[i];
      var saved = this.loadGlobalPref("SND_" + d.key, "");
      var v = saved !== "" ? Number(saved) : d.def;
      if (!isFinite(v)) v = d.def;
      v = Math.max(0, Math.min(100, Math.round(v)));
      this.setL(d.lv, v * d.scale);
    }
    this.setL("TU_snd_mixer_init", 1);
  }
  detectSide() {
    try {
      if (Number(this.instrumentIndex) === 2) return "R";
      if (this.urlConfig && Number(this.urlConfig.index) === 2) return "R";
      if (typeof this.getAttribute === "function") {
        var u = String(this.getAttribute("url") || "");
        if (u.indexOf("Index=2") >= 0 || u.indexOf("side=R") >= 0) return "R";
      }
      var q = window.location && window.location.search ? window.location.search : "";
      if (q.indexOf("Index=2") >= 0 || q.indexOf("side=R") >= 0) return "R";
    } catch (e) {}
    return "L";
  }
  loadPref(key, fallback) {
    try {
      if (typeof GetStoredData === "function") {
        var v = GetStoredData("TU154_EFB_" + this.side + "_" + key);
        if (v !== null && v !== undefined && v !== "") return String(v);
      }
    } catch (e) {}
    return fallback;
  }
  savePref(key, val) {
    try {
      if (typeof SetStoredData === "function") {
        SetStoredData("TU154_EFB_" + this.side + "_" + key, String(val));
      }
    } catch (e) {}
  }
  loadGlobalPref(key, fallback) {
    try {
      if (typeof GetStoredData === "function") {
        var v = GetStoredData("TU154_EFB_ALL_" + key);
        if (v !== null && v !== undefined && v !== "") return String(v);
      }
    } catch (e) {}
    return fallback;
  }
  saveGlobalPref(key, val) {
    try {
      if (typeof SetStoredData === "function") {
        SetStoredData("TU154_EFB_ALL_" + key, String(val));
      }
    } catch (e) {}
  }
  t() {
    return TU154_EFB_I18N[this.lang] || TU154_EFB_I18N.en;
  }
  unitLabel() {
    var d = this.t();
    return this.side === "R" ? d.unitR : d.unitL;
  }
  fmtNum(n) {
    var s = String(Math.round(n));
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  getL(name) {
    try {
      return Number(SimVar.GetSimVarValue("L:1:" + name, "number")) || 0;
    } catch (e) { return 0; }
  }
  setL(name, val) {
    try {
      SimVar.SetSimVarValue("L:1:" + name, "number", Number(val));
      if (name !== "TU_CK_DIRTY") {
        var d = (Number(SimVar.GetSimVarValue("L:1:TU_CK_DIRTY", "number")) || 0) + 1;
        SimVar.SetSimVarValue("L:1:TU_CK_DIRTY", "number", d);
      }
    } catch (e) {}
  }
  toggleL(name) {
    this.setL(name, this.getL(name) >= 0.5 ? 0 : 1);
  }
  getA(name, unit) {
    try {
      return Number(SimVar.GetSimVarValue("A:" + name, unit || "number")) || 0;
    } catch (e) { return 0; }
  }
  triggerK(ev) {
    try {
      SimVar.SetSimVarValue("K:" + ev, "number", 0);
    } catch (e) {}
  }
  press(el, fn) {
    if (!el) return;
    el.setAttribute("data-input-group", "TU154_EFB");
    el.addEventListener("mousedown", function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      el.classList.add("press");
      fn(e);
    });
    el.addEventListener("mouseup", function () { el.classList.remove("press"); });
    el.addEventListener("mouseleave", function () { el.classList.remove("press"); });
  }
  bindScrollList(scrollEl, opts) {
    if (!scrollEl) {
      return {
        scrollBy: function () {},
        destroy: function () {}
      };
    }
    opts = opts || {};
    scrollEl.setAttribute("data-input-group", "TU154_EFB");
    var drag = null;
    var threshold = typeof opts.threshold === "number" ? opts.threshold : 6;
    var onTap = typeof opts.onTap === "function" ? opts.onTap : null;
    var onScroll = typeof opts.onScroll === "function" ? opts.onScroll : null;
    function onDown(e) {
      if (!e || e.button === 2) return;
      var rect = scrollEl.getBoundingClientRect ? scrollEl.getBoundingClientRect() : null;
      if (rect && scrollEl.scrollHeight > scrollEl.clientHeight && e.clientX >= rect.right - 18) {
        return;
      }
      drag = {
        startX: e.clientX,
        startY: e.clientY,
        startTop: scrollEl.scrollTop,
        moved: false,
        target: e.target
      };
    }
    function onMove(e) {
      if (!drag || !e) return;
      var dx = e.clientX - drag.startX;
      var dy = e.clientY - drag.startY;
      if (!drag.moved && (Math.abs(dy) >= threshold || Math.abs(dx) >= threshold)) {
        drag.moved = true;
        scrollEl.classList.add("dragging-scroll");
      }
      if (drag.moved) {
        var maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
        scrollEl.scrollTop = Math.max(0, Math.min(maxTop, drag.startTop - dy));
        if (onScroll) onScroll();
      }
    }
    function onUp(e) {
      if (!drag) return;
      var d = drag;
      drag = null;
      scrollEl.classList.remove("dragging-scroll");
      if (!d.moved && onTap) {
        onTap(d.target, e);
      }
    }
    function onWheel(e) {
      if (!e) return;
      if (e.preventDefault) e.preventDefault();
      if (e.stopPropagation) e.stopPropagation();
      var step = (e.deltaY > 0 ? 1 : -1) * 72;
      var maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      scrollEl.scrollTop = Math.max(0, Math.min(maxTop, scrollEl.scrollTop + step));
      if (onScroll) onScroll();
    }
    function onScrollEv() {
      if (onScroll) onScroll();
    }
    scrollEl.addEventListener("mousedown", onDown);
    scrollEl.addEventListener("wheel", onWheel);
    scrollEl.addEventListener("scroll", onScrollEv);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return {
      scrollBy: function (dy) {
        var maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
        scrollEl.scrollTop = Math.max(0, Math.min(maxTop, scrollEl.scrollTop + dy));
        if (onScroll) onScroll();
      },
      destroy: function () {
        scrollEl.removeEventListener("mousedown", onDown);
        scrollEl.removeEventListener("wheel", onWheel);
        scrollEl.removeEventListener("scroll", onScrollEv);
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      }
    };
  }
  setTheme(mode) {
    this.theme = mode === "night" ? "night" : "day";
    this.savePref("THEME", this.theme);
    this.applyTheme();
    this.renderTrayLabels();
    for (var i = 0; i < this.openList.length; i++) {
      var rec = this.windows[this.openList[i]];
      if (rec && !rec.minimized && rec.appObj && rec.appObj.update) {
        try { rec.appObj.update(); } catch (e) {}
      }
    }
  }
  applyTheme() {
    var root = this.el("EfbRoot");
    if (!root) return;
    root.classList.toggle("theme-day", this.theme !== "night");
    root.classList.toggle("theme-night", this.theme === "night");
  }
  setLang(lang) {
    this.lang = lang === "ru" ? "ru" : "en";
    this.savePref("LANG", this.lang);
    var savedOrder = this.openList.slice();
    var savedZ = this.zOrder.slice();
    var savedFocus = this.focusedApp;
    var savedMeta = {};
    for (var i = 0; i < savedOrder.length; i++) {
      var id = savedOrder[i];
      var rec = this.windows[id];
      if (rec) {
        savedMeta[id] = {
          x: rec.x,
          y: rec.y,
          w: rec.w,
          h: rec.h,
          maximized: rec.maximized,
          minimized: rec.minimized
        };
      }
    }
    this.closeAllWindows();
    this.renderChrome();
    for (var j = 0; j < savedOrder.length; j++) {
      var aid = savedOrder[j];
      this.openApp(aid, savedMeta[aid]);
    }
    this.zOrder = [];
    for (var k = 0; k < savedZ.length; k++) {
      if (this.windows[savedZ[k]]) this.zOrder.push(savedZ[k]);
    }
    this.focusedApp = (savedFocus && this.windows[savedFocus] && !this.windows[savedFocus].minimized) ? savedFocus : null;
    this.activeApp = this.focusedApp;
    this.syncZOrder();
    this.syncSelection();
  }
  setBrightness(val) {
    this.brightness = Math.max(30, Math.min(100, Math.round(val)));
    this.savePref("BRT", String(this.brightness));
    this.applyBrightness();
  }
  applyBrightness() {
    var dim = this.el("EfbDimmer");
    if (!dim) return;
    var op = (100 - this.brightness) / 100 * 0.72;
    dim.style.opacity = String(op.toFixed(3));
  }
  setSimbriefId(val) {
    this.simbriefId = String(val || "").trim().replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 24);
    this.saveGlobalPref("SIMBRIEF", this.simbriefId);
    for (var i = 0; i < this.openList.length; i++) {
      var rec = this.windows[this.openList[i]];
      if (rec && rec.appObj && rec.appObj.update && (rec.appId === "flight" || rec.appId === "settings" || rec.appId === "load")) {
        try { rec.appObj.update(); } catch (e) {}
      }
    }
  }
  getOfp() {
    if (!window.TU154_OFP) {
      try {
        var raw = this.loadGlobalPref("OFP_JSON", "");
        if (raw) window.TU154_OFP = JSON.parse(raw);
      } catch (e) {}
    }
    return window.TU154_OFP || null;
  }
  setOfp(ofp) {
    window.TU154_OFP = ofp;
    try { this.saveGlobalPref("OFP_JSON", JSON.stringify(ofp)); } catch (e) {}
  }
  bindChrome() {
    var self = this;
    this.press(this.el("EfbStartBtn"), function () {
      self.hideContextMenu();
      self.toggleStartMenu();
    });
    this.press(this.el("EfbShowDeskBtn"), function () {
      self.toggleStartMenu(false);
      self.hideContextMenu();
      self.toggleShowDesktop();
    });
    this.press(this.el("EfbTrayTheme"), function () {
      self.setTheme(self.theme === "night" ? "day" : "night");
    });
    this.press(this.el("EfbTrayLang"), function () {
      self.setLang(self.lang === "en" ? "ru" : "en");
    });
    this.press(this.el("EfbTrayPwr"), function () {
      self.togglePower();
    });
    this.press(this.el("EfbPowerScreen"), function () {
      if (self.powerState === "off") self.startBoot();
    });
    var desk = this.el("EfbDesktop");
    desk.addEventListener("mousedown", function (e) {
      self.toggleStartMenu(false);
      if (e && e.button === 2) {
        var r = desk.getBoundingClientRect();
        self.openContextMenu(e.clientX - r.left, e.clientY - r.top);
        return;
      }
      self.hideContextMenu();
    });
    desk.addEventListener("contextmenu", function (e) {
      if (e && e.preventDefault) e.preventDefault();
      var r = desk.getBoundingClientRect();
      self.openContextMenu(e.clientX - r.left, e.clientY - r.top);
    });
    this._onGlobalMove = function (e) { self.handleGlobalMove(e); };
    this._onGlobalUp = function (e) { self.handleGlobalUp(e); };
    window.addEventListener("mousemove", this._onGlobalMove);
    window.addEventListener("mouseup", this._onGlobalUp);
  }
  disconnectedCallback() {
    if (this._onGlobalMove) window.removeEventListener("mousemove", this._onGlobalMove);
    if (this._onGlobalUp) window.removeEventListener("mouseup", this._onGlobalUp);
  }
  // Desktop Grid, Icon Drag & Window Geometry
  defaultIconPositions() {
    var leftApps = ["flight", "charts", "nvu", "vnav", "perf", "checklist"];
    var rightApps = ["ground", "load", "autofe", "aircraft", "sound", "settings"];
    var map = {};
    var i;
    for (i = 0; i < leftApps.length; i++) {
      map[leftApps[i]] = { x: 10, y: 12 + i * 114 };
    }
    for (i = 0; i < rightApps.length; i++) {
      map[rightApps[i]] = { x: 1040, y: 12 + i * 114 };
    }
    var extra = 0;
    for (i = 0; i < TU154_EFB_APP_ORDER.length; i++) {
      var aid = TU154_EFB_APP_ORDER[i];
      if (!map[aid]) {
        var col = 1 + Math.floor(extra / 6);
        var row = extra % 6;
        map[aid] = { x: 10 + col * 103, y: 12 + row * 114 };
        extra++;
      }
    }
    return map;
  }
  loadIconPositions() {
    var def = this.defaultIconPositions();
    try {
      var raw = this.loadPref("ICON_POS", "");
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          for (var i = 0; i < TU154_EFB_APP_ORDER.length; i++) {
            var aid = TU154_EFB_APP_ORDER[i];
            var p = parsed[aid];
            if (p && isFinite(p.x) && isFinite(p.y)) {
              def[aid] = {
                x: Math.max(2, Math.min(1050, Math.round(p.x))),
                y: Math.max(2, Math.min(622, Math.round(p.y)))
              };
            }
          }
        }
      }
    } catch (e) {}
    return def;
  }
  saveIconPositions() {
    try { this.savePref("ICON_POS", JSON.stringify(this.iconPos)); } catch (e) {}
  }
  resetIconPositions() {
    this.iconPos = this.defaultIconPositions();
    this.saveIconPositions();
    this.renderDesktopIcons();
    this.syncSelection();
    this.toast(this.t().toastIconsReset);
  }
  loadWinRectFor(appId, idx) {
    var k = typeof idx === "number" ? idx : 0;
    var def = {
      x: Math.min(240, 118 + k * 28),
      y: Math.min(84, 12 + k * 24),
      w: 880,
      h: 656,
      maximized: false
    };
    try {
      var raw = this.loadPref("WIN_RECT_" + appId, "");
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === "object") {
          if (typeof o.max === "boolean") def.maximized = o.max;
          if (isFinite(o.x) && isFinite(o.y) && isFinite(o.w) && isFinite(o.h)) {
            var w = Math.max(520, Math.min(1152, Math.round(o.w)));
            var h = Math.max(380, Math.min(722, Math.round(o.h)));
            var x = Math.max(-(w - 160), Math.min(1152 - 160, Math.round(o.x)));
            var y = Math.max(0, Math.min(722 - 42, Math.round(o.y)));
            def.x = x;
            def.y = y;
            def.w = w;
            def.h = h;
          }
        }
      }
    } catch (e) {}
    return def;
  }
  saveWinRectFor(appId) {
    var rec = this.windows[appId];
    if (!rec) return;
    try {
      this.savePref("WIN_RECT_" + appId, JSON.stringify({
        x: rec.x,
        y: rec.y,
        w: rec.w,
        h: rec.h,
        max: !!rec.maximized
      }));
    } catch (e) {}
  }
  applyWinRect(appId) {
    var rec = this.windows[appId];
    if (!rec || !rec.el) return;
    if (rec.maximized) {
      rec.el.classList.add("maximized");
      rec.el.style.left = "0px";
      rec.el.style.top = "0px";
      rec.el.style.width = "1152px";
      rec.el.style.height = "722px";
      if (rec.maxBtnEl) rec.maxBtnEl.innerHTML = TU154_EFB_ICONS.winRestore;
    } else {
      rec.el.classList.remove("maximized");
      rec.el.style.left = rec.x + "px";
      rec.el.style.top = rec.y + "px";
      rec.el.style.width = rec.w + "px";
      rec.el.style.height = rec.h + "px";
      if (rec.maxBtnEl) rec.maxBtnEl.innerHTML = TU154_EFB_ICONS.winMax;
    }
    if (rec.appObj && rec.appObj.onResize) {
      try { rec.appObj.onResize(); } catch (e) {}
    }
  }
  toggleMaximizeWindow(appId) {
    var rec = this.windows[appId];
    if (!rec) return;
    if (rec.minimized) this.focusWindow(appId);
    rec.maximized = !rec.maximized;
    this.saveWinRectFor(appId);
    this.applyWinRect(appId);
  }
  toggleMaximize() {
    if (this.focusedApp) this.toggleMaximizeWindow(this.focusedApp);
  }
  syncZOrder() {
    for (var i = 0; i < this.zOrder.length; i++) {
      var id = this.zOrder[i];
      var rec = this.windows[id];
      if (!rec || !rec.el) continue;
      rec.el.style.zIndex = String(10 + i);
      rec.el.classList.toggle("inactive", id !== this.focusedApp);
    }
  }
  topVisibleApp() {
    for (var i = this.zOrder.length - 1; i >= 0; i--) {
      var id = this.zOrder[i];
      var rec = this.windows[id];
      if (rec && !rec.minimized) return id;
    }
    return null;
  }
  focusWindow(appId) {
    var rec = this.windows[appId];
    if (!rec) return;
    if (rec.minimized) {
      rec.minimized = false;
      if (rec.el) rec.el.classList.remove("hidden");
    }
    var idx = this.zOrder.indexOf(appId);
    if (idx >= 0) this.zOrder.splice(idx, 1);
    this.zOrder.push(appId);
    this.focusedApp = appId;
    this.activeApp = appId;
    this.deskHiddenApps = null;
    this.syncZOrder();
    this.syncSelection();
    if (rec.appObj && rec.appObj.onResize) {
      try { rec.appObj.onResize(); } catch (e) {}
    }
  }
  toggleShowDesktop() {
    var visible = [];
    for (var i = 0; i < this.zOrder.length; i++) {
      var id = this.zOrder[i];
      var rec = this.windows[id];
      if (rec && !rec.minimized) visible.push(id);
    }
    if (visible.length > 0) {
      this.deskHiddenApps = visible;
      for (var j = 0; j < visible.length; j++) {
        var r = this.windows[visible[j]];
        if (r) {
          r.minimized = true;
          if (r.el) r.el.classList.add("hidden");
        }
      }
      this.focusedApp = null;
      this.activeApp = null;
      this.syncZOrder();
      this.syncSelection();
      return;
    }
    var restoreIds = [];
    if (this.deskHiddenApps && this.deskHiddenApps.length) {
      for (var k = 0; k < this.deskHiddenApps.length; k++) {
        if (this.windows[this.deskHiddenApps[k]]) restoreIds.push(this.deskHiddenApps[k]);
      }
    }
    if (!restoreIds.length) restoreIds = this.zOrder.slice();
    if (!restoreIds.length) return;
    for (var m = 0; m < restoreIds.length; m++) {
      var rr = this.windows[restoreIds[m]];
      if (rr) {
        rr.minimized = false;
        if (rr.el) rr.el.classList.remove("hidden");
      }
    }
    this.deskHiddenApps = null;
    this.focusWindow(restoreIds[restoreIds.length - 1]);
  }
  tileWindowsSideBySide() {
    var ids = this.openList.slice();
    var n = ids.length;
    if (n === 0) return;
    for (var i = 0; i < n; i++) {
      var rec = this.windows[ids[i]];
      if (!rec) continue;
      rec.minimized = false;
      if (rec.el) rec.el.classList.remove("hidden");
    }
    if (n === 1) {
      var r1 = this.windows[ids[0]];
      r1.maximized = true;
      this.applyWinRect(ids[0]);
      this.saveWinRectFor(ids[0]);
      this.focusWindow(ids[0]);
      return;
    }
    if (n === 2) {
      var rects2 = [
        { x: 0, y: 0, w: 576, h: 722 },
        { x: 576, y: 0, w: 576, h: 722 }
      ];
      for (var a = 0; a < 2; a++) {
        var ra = this.windows[ids[a]];
        ra.maximized = false;
        ra.x = rects2[a].x;
        ra.y = rects2[a].y;
        ra.w = rects2[a].w;
        ra.h = rects2[a].h;
        this.applyWinRect(ids[a]);
        this.saveWinRectFor(ids[a]);
      }
    } else if (n === 3) {
      var rects3 = [
        { x: 0, y: 0, w: 576, h: 722 },
        { x: 576, y: 0, w: 576, h: 361 },
        { x: 576, y: 361, w: 576, h: 361 }
      ];
      for (var b = 0; b < 3; b++) {
        var rb = this.windows[ids[b]];
        rb.maximized = false;
        rb.x = rects3[b].x;
        rb.y = rects3[b].y;
        rb.w = rects3[b].w;
        rb.h = rects3[b].h;
        this.applyWinRect(ids[b]);
        this.saveWinRectFor(ids[b]);
      }
    } else {
      var cols = Math.ceil(Math.sqrt(n));
      var rows = Math.ceil(n / cols);
      var cw = Math.floor(1152 / cols);
      var ch = Math.floor(722 / rows);
      for (var c = 0; c < n; c++) {
        var rc = this.windows[ids[c]];
        var col = c % cols;
        var row = Math.floor(c / cols);
        rc.maximized = false;
        rc.x = col * cw;
        rc.y = row * ch;
        rc.w = (col === cols - 1) ? (1152 - col * cw) : cw;
        rc.h = (row === rows - 1) ? (722 - row * ch) : ch;
        this.applyWinRect(ids[c]);
        this.saveWinRectFor(ids[c]);
      }
    }
    this.deskHiddenApps = null;
    if (!this.focusedApp || !this.windows[this.focusedApp]) {
      this.focusedApp = ids[n - 1];
      this.activeApp = this.focusedApp;
    }
    this.syncZOrder();
    this.syncSelection();
  }
  handleGlobalMove(e) {
    var ds = this.dragState;
    if (!ds || !e) return;
    var dx = e.clientX - ds.startX;
    var dy = e.clientY - ds.startY;
    if (ds.kind === "icon") {
      if (!ds.moved && Math.sqrt(dx * dx + dy * dy) >= 6) {
        ds.moved = true;
        ds.el.classList.add("dragging");
      }
      if (ds.moved) {
        var nx = Math.max(2, Math.min(1050, Math.round(ds.origX + dx)));
        var ny = Math.max(2, Math.min(622, Math.round(ds.origY + dy)));
        ds.curX = nx;
        ds.curY = ny;
        ds.el.style.left = nx + "px";
        ds.el.style.top = ny + "px";
      }
      return;
    }
    if (ds.kind === "win-move") {
      var mRec = this.windows[ds.appId];
      if (!mRec) return;
      if (!ds.moved && Math.sqrt(dx * dx + dy * dy) >= 5) {
        ds.moved = true;
        if (mRec.maximized) {
          var desk = this.el("EfbDesktop");
          var r = desk ? desk.getBoundingClientRect() : { left: 0, top: 0 };
          var fracX = Math.max(0.15, Math.min(0.85, (e.clientX - r.left) / 1152));
          mRec.maximized = false;
          ds.origX = Math.round((e.clientX - r.left) - mRec.w * fracX);
          ds.origY = 0;
          ds.startX = e.clientX;
          ds.startY = e.clientY;
          dx = 0;
          dy = 0;
          this.applyWinRect(ds.appId);
        }
      }
      if (ds.moved) {
        var wx = Math.max(-(mRec.w - 160), Math.min(1152 - 160, Math.round(ds.origX + dx)));
        var wy = Math.max(0, Math.min(722 - 42, Math.round(ds.origY + dy)));
        mRec.x = wx;
        mRec.y = wy;
        if (mRec.el) {
          mRec.el.style.left = wx + "px";
          mRec.el.style.top = wy + "px";
        }
      }
      return;
    }
    if (ds.kind === "win-resize") {
      var rRec = this.windows[ds.appId];
      if (!rRec) return;
      ds.moved = true;
      var nw = Math.max(520, Math.min(1152 - rRec.x, Math.round(ds.origW + dx)));
      var nh = Math.max(380, Math.min(722 - rRec.y, Math.round(ds.origH + dy)));
      rRec.w = nw;
      rRec.h = nh;
      if (rRec.el) {
        rRec.el.style.width = nw + "px";
        rRec.el.style.height = nh + "px";
      }
      this.resizeRafApp = ds.appId;
      if (!this.resizeRafPending) {
        this.resizeRafPending = true;
        var self = this;
        requestAnimationFrame(function () {
          self.resizeRafPending = false;
          var target = self.windows[self.resizeRafApp];
          if (target && target.appObj && target.appObj.onResize) {
            try { target.appObj.onResize(); } catch (err) {}
          }
        });
      }
    }
  }
  handleGlobalUp() {
    var ds = this.dragState;
    if (!ds) return;
    this.dragState = null;
    if (ds.kind === "icon") {
      ds.el.classList.remove("dragging");
      ds.el.classList.remove("press");
      if (!ds.moved) {
        this.toggleStartMenu(false);
        this.hideContextMenu();
        this.openApp(ds.appId);
        return;
      }
      var fx = typeof ds.curX === "number" ? ds.curX : ds.origX;
      var fy = typeof ds.curY === "number" ? ds.curY : ds.origY;
      if (this.snapGrid) {
        var col = Math.max(0, Math.min(10, Math.round((fx - 10) / 103)));
        var row = Math.max(0, Math.min(5, Math.round((fy - 12) / 114)));
        fx = 10 + col * 103;
        fy = 12 + row * 114;
        for (var k in this.iconPos) {
          if (k === ds.appId || !this.iconPos.hasOwnProperty(k)) continue;
          var op = this.iconPos[k];
          if (Math.abs(op.x - fx) < 28 && Math.abs(op.y - fy) < 28) {
            this.iconPos[k] = { x: ds.origX, y: ds.origY };
            var otherEl = this.el("EfbIcons").querySelector('[data-app="' + k + '"]');
            if (otherEl) {
              otherEl.style.left = ds.origX + "px";
              otherEl.style.top = ds.origY + "px";
            }
            break;
          }
        }
      }
      this.iconPos[ds.appId] = { x: fx, y: fy };
      ds.el.style.left = fx + "px";
      ds.el.style.top = fy + "px";
      this.saveIconPositions();
      return;
    }
    if (ds.kind === "win-move") {
      if (ds.moved) {
        this.saveWinRectFor(ds.appId);
      } else {
        var now = Date.now();
        if (this.lastTitleClickApp === ds.appId && now - this.lastTitleClickMs < 380) {
          this.lastTitleClickMs = 0;
          this.lastTitleClickApp = null;
          this.toggleMaximizeWindow(ds.appId);
        } else {
          this.lastTitleClickMs = now;
          this.lastTitleClickApp = ds.appId;
        }
      }
      return;
    }
    if (ds.kind === "win-resize") {
      this.saveWinRectFor(ds.appId);
      var rRec = this.windows[ds.appId];
      if (rRec && rRec.appObj && rRec.appObj.onResize) {
        try { rRec.appObj.onResize(); } catch (e) {}
      }
    }
  }
  hideContextMenu() {
    var cm = this.el("EfbCtxMenu");
    if (cm) cm.classList.add("hidden");
  }
  openContextMenu(x, y) {
    var cm = this.el("EfbCtxMenu");
    if (!cm) return;
    var d = this.t();
    var self = this;
    this.toggleStartMenu(false);
    var html =
      '<div class="efb-ctx-item" id="ctxArrange" data-input-group="TU154_EFB"><span>' + d.ctxArrange + '</span></div>' +
      '<div class="efb-ctx-item" id="ctxSnap" data-input-group="TU154_EFB"><span>' + d.ctxSnap + '</span><span class="efb-ctx-chk">' + (this.snapGrid ? "&#10003;" : "") + '</span></div>' +
      '<div class="efb-start-div"></div>';
    if (this.openList.length >= 2) {
      html += '<div class="efb-ctx-item" id="ctxTile" data-input-group="TU154_EFB"><span>' + d.ctxTile + '</span></div>';
    }
    if (this.focusedApp) {
      html += '<div class="efb-ctx-item" id="ctxMax" data-input-group="TU154_EFB"><span>' + d.ctxMaxWin + '</span></div>';
    }
    if (this.openList.length >= 1) {
      html += '<div class="efb-ctx-item" id="ctxCloseAll" data-input-group="TU154_EFB"><span>' + d.ctxCloseAll + '</span></div>';
      html += '<div class="efb-start-div"></div>';
    }
    html +=
      '<div class="efb-ctx-item" id="ctxTheme" data-input-group="TU154_EFB"><span>' + d.ctxTheme + '</span></div>' +
      '<div class="efb-ctx-item" id="ctxSettings" data-input-group="TU154_EFB"><span>' + d.ctxSettings + '</span></div>';
    cm.innerHTML = html;
    var cx = Math.max(6, Math.min(1152 - 240, Math.round(x)));
    var cy = Math.max(6, Math.min(722 - 260, Math.round(y)));
    cm.style.left = cx + "px";
    cm.style.top = cy + "px";
    cm.classList.remove("hidden");
    this.press(this.el("ctxArrange"), function () {
      self.hideContextMenu();
      self.resetIconPositions();
    });
    this.press(this.el("ctxSnap"), function () {
      self.snapGrid = !self.snapGrid;
      self.savePref("SNAP_GRID", self.snapGrid ? "1" : "0");
      self.hideContextMenu();
    });
    if (this.openList.length >= 2) {
      this.press(this.el("ctxTile"), function () {
        self.hideContextMenu();
        self.tileWindowsSideBySide();
      });
    }
    if (this.focusedApp) {
      this.press(this.el("ctxMax"), function () {
        self.hideContextMenu();
        self.toggleMaximize();
      });
    }
    if (this.openList.length >= 1) {
      this.press(this.el("ctxCloseAll"), function () {
        self.hideContextMenu();
        self.closeAllWindows();
      });
    }
    this.press(this.el("ctxTheme"), function () {
      self.hideContextMenu();
      self.setTheme(self.theme === "night" ? "day" : "night");
    });
    this.press(this.el("ctxSettings"), function () {
      self.hideContextMenu();
      self.openApp("settings");
    });
  }
  renderDesktopIcons() {
    var d = this.t();
    var self = this;
    var icHost = this.el("EfbIcons");
    icHost.innerHTML = "";
    for (var i = 0; i < TU154_EFB_APP_ORDER.length; i++) {
      (function (appId) {
        var meta = d.apps[appId];
        var pos = self.iconPos[appId] || { x: 10, y: 12 };
        var cell = document.createElement("div");
        cell.className = "efb-icon";
        cell.setAttribute("data-app", appId);
        cell.setAttribute("data-input-group", "TU154_EFB");
        cell.style.left = pos.x + "px";
        cell.style.top = pos.y + "px";
        cell.innerHTML =
          '<div class="efb-icon-img">' + TU154_EFB_ICONS[appId] + '</div>' +
          '<div class="efb-icon-lbl">' + meta.icon + '</div>';
        cell.addEventListener("mousedown", function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          if (e && e.button === 2) return;
          cell.classList.add("press");
          var cur = self.iconPos[appId] || pos;
          self.dragState = {
            kind: "icon",
            appId: appId,
            el: cell,
            startX: e ? e.clientX : 0,
            startY: e ? e.clientY : 0,
            origX: cur.x,
            origY: cur.y,
            curX: cur.x,
            curY: cur.y,
            moved: false
          };
        });
        icHost.appendChild(cell);
      })(TU154_EFB_APP_ORDER[i]);
    }
  }
  renderChrome() {
    var d = this.t();
    var self = this;
    this.el("EfbStartBtn").innerHTML = TU154_EFB_ICONS.menu + '<span>' + d.menu + '</span>';
    this.el("EfbShowDeskBtn").innerHTML = TU154_EFB_ICONS.desk + '<span>' + d.showDesktop + '</span>';
    this.renderDesktopIcons();
    var sm = this.el("EfbStartMenu");
    sm.className = "efb-start-menu bevel-out hidden";
    var itemsHtml = '<div class="efb-start-banner">' + d.osName + '</div><div class="efb-start-items">';
    for (var j = 0; j < TU154_EFB_APP_ORDER.length; j++) {
      var qid = TU154_EFB_APP_ORDER[j];
      itemsHtml += '<div class="efb-start-item" data-sm-app="' + qid + '" data-input-group="TU154_EFB">' +
        TU154_EFB_ICONS[qid] + '<span>' + d.apps[qid].icon + '</span></div>';
    }
    itemsHtml += '<div class="efb-start-div"></div>';
    itemsHtml += '<div class="efb-start-item" id="smTile" data-input-group="TU154_EFB">' + TU154_EFB_ICONS.winRestore + '<span>' + d.ctxTile + '</span></div>';
    itemsHtml += '<div class="efb-start-item" id="smCloseAll" data-input-group="TU154_EFB">' + TU154_EFB_ICONS.desk + '<span>' + d.ctxCloseAll + '</span></div>';
    itemsHtml += '<div class="efb-start-item" id="smResetIcons" data-input-group="TU154_EFB">' + TU154_EFB_ICONS.desk + '<span>' + d.ctxArrange + '</span></div>';
    itemsHtml += '<div class="efb-start-item" id="smStow" data-input-group="TU154_EFB">' + TU154_EFB_ICONS.stow + '<span>' + d.stowTablet + '</span></div>';
    itemsHtml += '<div class="efb-start-item" id="smShut" data-input-group="TU154_EFB">' + TU154_EFB_ICONS.power + '<span>' + d.shutDown + '</span></div>';
    itemsHtml += '</div>';
    sm.innerHTML = itemsHtml;
    var smApps = sm.querySelectorAll("[data-sm-app]");
    for (var k = 0; k < smApps.length; k++) {
      (function (el) {
        var aid = el.getAttribute("data-sm-app");
        self.press(el, function () {
          self.toggleStartMenu(false);
          self.openApp(aid);
        });
      })(smApps[k]);
    }
    this.press(this.el("smTile"), function () {
      self.toggleStartMenu(false);
      self.tileWindowsSideBySide();
    });
    this.press(this.el("smCloseAll"), function () {
      self.toggleStartMenu(false);
      self.closeAllWindows();
    });
    this.press(this.el("smResetIcons"), function () {
      self.toggleStartMenu(false);
      self.resetIconPositions();
    });
    this.press(this.el("smStow"), function () {
      self.toggleStartMenu(false);
      self.setL("TU_efb_stowed_" + self.side, 1);
    });
    this.press(this.el("smShut"), function () {
      self.toggleStartMenu(false);
      self.startShutdown();
    });
    this.renderTrayLabels();
    this.syncSelection();
  }
  renderTrayLabels() {
    var d = this.t();
    this.el("EfbTraySide").textContent = this.unitLabel();
    this.el("EfbTrayTheme").textContent = this.theme === "night" ? d.night : d.day;
    this.el("EfbTrayLang").textContent = this.lang === "ru" ? "РУС" : "ENG";
    this.el("EfbTrayPwr").textContent = d.pwr;
  }
  toggleStartMenu(force) {
    var sm = this.el("EfbStartMenu");
    var btn = this.el("EfbStartBtn");
    if (!sm) return;
    var show = typeof force === "boolean" ? force : sm.classList.contains("hidden");
    sm.classList.toggle("hidden", !show);
    if (btn) btn.classList.toggle("pushed", show);
  }
  syncSelection() {
    var icons = this.el("EfbIcons").querySelectorAll(".efb-icon");
    for (var i = 0; i < icons.length; i++) {
      var aid = icons[i].getAttribute("data-app");
      var r = this.windows[aid];
      icons[i].classList.toggle("selected", aid === this.focusedApp && !!r && !r.minimized);
    }
    var tl = this.el("EfbTaskList");
    tl.innerHTML = "";
    var self = this;
    var d = this.t();
    for (var j = 0; j < this.openList.length; j++) {
      (function (appId) {
        var rec = self.windows[appId];
        if (!rec) return;
        var meta = d.apps[appId];
        var tb = document.createElement("div");
        var isFocused = (appId === self.focusedApp && !rec.minimized);
        tb.className = "w2k-btn efb-task-item" + (isFocused ? " pushed" : "");
        tb.innerHTML = TU154_EFB_ICONS[appId] + '<span>' + meta.icon + '</span>';
        self.press(tb, function () {
          if (rec.minimized) self.restoreWindow(appId);
          else if (self.focusedApp === appId) self.minimizeWindow(appId);
          else self.focusWindow(appId);
        });
        tl.appendChild(tb);
      })(this.openList[j]);
    }
  }
  openApp(appId, opts) {
    if (this.powerState !== "on") return;
    var existing = this.windows[appId];
    if (existing) {
      if (opts && typeof opts === "object") {
        if (isFinite(opts.x)) existing.x = Math.round(opts.x);
        if (isFinite(opts.y)) existing.y = Math.round(opts.y);
        if (isFinite(opts.w)) existing.w = Math.max(520, Math.min(1152, Math.round(opts.w)));
        if (isFinite(opts.h)) existing.h = Math.max(380, Math.min(722, Math.round(opts.h)));
        if (typeof opts.maximized === "boolean") existing.maximized = opts.maximized;
        this.applyWinRect(appId);
      }
      if (opts && opts.minimized) {
        this.minimizeWindow(appId);
      } else {
        this.focusWindow(appId);
      }
      return;
    }
    var d = this.t();
    var meta = d.apps[appId];
    if (!meta) return;
    var rect = this.loadWinRectFor(appId, this.openList.length);
    if (opts && typeof opts === "object") {
      if (isFinite(opts.w)) rect.w = Math.max(520, Math.min(1152, Math.round(opts.w)));
      if (isFinite(opts.h)) rect.h = Math.max(380, Math.min(722, Math.round(opts.h)));
      if (isFinite(opts.x)) rect.x = Math.max(-(rect.w - 160), Math.min(1152 - 160, Math.round(opts.x)));
      if (isFinite(opts.y)) rect.y = Math.max(0, Math.min(722 - 42, Math.round(opts.y)));
      if (typeof opts.maximized === "boolean") rect.maximized = opts.maximized;
    }
    var layer = this.el("EfbWinLayer");
    var winEl = document.createElement("div");
    winEl.className = "efb-window bevel-out";
    winEl.setAttribute("data-win-app", appId);
    winEl.setAttribute("data-input-group", "TU154_EFB");
    winEl.innerHTML =
      '<div class="efb-titlebar" data-input-group="TU154_EFB">' +
        '<div class="efb-title-left">' +
          '<div class="efb-title-ico">' + TU154_EFB_ICONS[appId] + '</div>' +
          '<div class="efb-title-text">' + meta.title + '</div>' +
        '</div>' +
        '<div class="efb-win-btns">' +
          '<div class="w2k-btn efb-win-ctl" data-ctl="min" data-input-group="TU154_EFB">_</div>' +
          '<div class="w2k-btn efb-win-ctl" data-ctl="max" data-input-group="TU154_EFB">' + (rect.maximized ? TU154_EFB_ICONS.winRestore : TU154_EFB_ICONS.winMax) + '</div>' +
          '<div class="w2k-btn efb-win-ctl" data-ctl="close" data-input-group="TU154_EFB">X</div>' +
        '</div>' +
      '</div>' +
      '<div class="efb-win-body" data-input-group="TU154_EFB"></div>' +
      '<div class="efb-win-statusbar">' +
        '<div class="efb-sb-pane grow" data-sb="main">' + d.osName + '</div>' +
        '<div class="efb-sb-pane">' + this.unitLabel() + '</div>' +
        '<div class="efb-resize-grip" data-ctl="resize" data-input-group="TU154_EFB"></div>' +
      '</div>';
    layer.appendChild(winEl);
    var titleBarEl = winEl.querySelector(".efb-titlebar");
    var btnsEl = winEl.querySelector(".efb-win-btns");
    var minBtnEl = winEl.querySelector('[data-ctl="min"]');
    var maxBtnEl = winEl.querySelector('[data-ctl="max"]');
    var closeBtnEl = winEl.querySelector('[data-ctl="close"]');
    var bodyEl = winEl.querySelector(".efb-win-body");
    if (appId === "charts" || appId === "flight" || appId === "nvu") {
      bodyEl.classList.add("efb-body-fixed");
    }
    var sbMainEl = winEl.querySelector('[data-sb="main"]');
    var resizeEl = winEl.querySelector('[data-ctl="resize"]');
    var rec = {
      appId: appId,
      el: winEl,
      bodyEl: bodyEl,
      titleBarEl: titleBarEl,
      maxBtnEl: maxBtnEl,
      sbMainEl: sbMainEl,
      appObj: null,
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      maximized: !!rect.maximized,
      minimized: false
    };
    this.windows[appId] = rec;
    this.openList.push(appId);
    this.zOrder.push(appId);
    this.focusedApp = appId;
    this.activeApp = appId;
    this.deskHiddenApps = null;
    var self = this;
    winEl.addEventListener("mousedown", function () {
      self.focusWindow(appId);
    }, true);
    this.press(minBtnEl, function () { self.minimizeWindow(appId); });
    this.press(maxBtnEl, function () { self.toggleMaximizeWindow(appId); });
    this.press(closeBtnEl, function () { self.closeWindow(appId); });
    btnsEl.addEventListener("mousedown", function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
    });
    titleBarEl.addEventListener("mousedown", function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (e && e.button === 2) return;
      self.focusWindow(appId);
      self.toggleStartMenu(false);
      self.hideContextMenu();
      self.dragState = {
        kind: "win-move",
        appId: appId,
        startX: e ? e.clientX : 0,
        startY: e ? e.clientY : 0,
        origX: rec.x,
        origY: rec.y,
        moved: false
      };
    });
    resizeEl.addEventListener("mousedown", function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (rec.maximized || (e && e.button === 2)) return;
      self.focusWindow(appId);
      self.toggleStartMenu(false);
      self.hideContextMenu();
      self.dragState = {
        kind: "win-resize",
        appId: appId,
        startX: e ? e.clientX : 0,
        startY: e ? e.clientY : 0,
        origW: rec.w,
        origH: rec.h,
        moved: false
      };
    });
    this.applyWinRect(appId);
    var winCtx = {
      get side() { return self.side; },
      get lang() { return self.lang; },
      get theme() { return self.theme; },
      get brightness() { return self.brightness; },
      get simbriefId() { return self.simbriefId; },
      t: function () { return self.t(); },
      unitLabel: function () { return self.unitLabel(); },
      fmtNum: function (n) { return self.fmtNum(n); },
      getL: function (n) { return self.getL(n); },
      setL: function (n, v) { return self.setL(n, v); },
      toggleL: function (n) { return self.toggleL(n); },
      getA: function (n, u) { return self.getA(n, u); },
      triggerK: function (ev) { return self.triggerK(ev); },
      press: function (el, fn) { return self.press(el, fn); },
      bindScrollList: function (el, opts) { return self.bindScrollList(el, opts); },
      loadPref: function (k, fb) { return self.loadPref(k, fb); },
      savePref: function (k, v) { return self.savePref(k, v); },
      loadGlobalPref: function (k, fb) { return self.loadGlobalPref(k, fb); },
      saveGlobalPref: function (k, v) { return self.saveGlobalPref(k, v); },
      setTheme: function (m) { return self.setTheme(m); },
      setLang: function (l) { return self.setLang(l); },
      setBrightness: function (v) { return self.setBrightness(v); },
      setSimbriefId: function (v) { return self.setSimbriefId(v); },
      getOfp: function () { return self.getOfp(); },
      setOfp: function (o) { return self.setOfp(o); },
      openApp: function (id, o) { return self.openApp(id, o); },
      openKeypad: function (ti, iv, cb) { return self.openKeypad(ti, iv, cb); },
      openIcaoKeyboard: function (ti, iv, cb) { return self.openIcaoKeyboard(ti, iv, cb); },
      openTextKeyboard: function (ti, iv, ml, cb) { return self.openTextKeyboard(ti, iv, ml, cb); },
      saveAllPrefsNow: function () { return self.saveAllPrefsNow(); },
      toast: function (msg) { return self.toast(msg); },
      startBoot: function () { return self.startBoot(); },
      startShutdown: function () { return self.startShutdown(); },
      setStatus: function (text, isWarn) {
        self.statusText = text;
        self.statusWarn = !!isWarn;
        if (rec.sbMainEl) {
          rec.sbMainEl.textContent = text;
          rec.sbMainEl.classList.toggle("warn", !!isWarn);
        }
      }
    };
    if (appId === "flight") {
      rec.appObj = tu154FlightApp(winCtx, bodyEl);
    } else if (appId === "charts") {
      rec.appObj = tu154ChartsApp(winCtx, bodyEl);
    } else if (appId === "nvu") {
      rec.appObj = tu154NvuApp(winCtx, bodyEl);
    } else if (appId === "vnav") {
      rec.appObj = tu154VnavApp(winCtx, bodyEl);
    } else if (appId === "perf") {
      rec.appObj = tu154PerfApp(winCtx, bodyEl);
    } else if (appId === "checklist") {
      rec.appObj = tu154ChecklistApp(winCtx, bodyEl);
    } else if (appId === "autofe") {
      rec.appObj = tu154AutoFeApp(winCtx, bodyEl);
    } else if (appId === "aircraft") {
      rec.appObj = tu154AircraftApp(winCtx, bodyEl);
    } else if (appId === "sound") {
      rec.appObj = tu154SoundApp(winCtx, bodyEl);
    } else if (appId === "ground") {
      rec.appObj = tu154GroundApp(winCtx, bodyEl);
    } else if (appId === "load") {
      rec.appObj = tu154LoadApp(winCtx, bodyEl);
    } else if (appId === "settings") {
      rec.appObj = tu154SettingsApp(winCtx, bodyEl);
    } else {
      bodyEl.innerHTML =
        '<div class="w2k-stub">' +
          '<div class="bevel-out w2k-stub-box">' +
            '<div style="width:52px;height:52px">' + TU154_EFB_ICONS[appId] + '</div>' +
            '<div class="w2k-stub-title">' + meta.title + '</div>' +
            '<div class="w2k-stub-desc">' + d.phaseSoon + '</div>' +
          '</div>' +
        '</div>';
      winCtx.setStatus(meta.title, false);
    }
    this.syncZOrder();
    this.syncSelection();
    if (rec.appObj && rec.appObj.onResize) {
      try { rec.appObj.onResize(); } catch (e) {}
    }
    if (opts && opts.minimized) {
      this.minimizeWindow(appId);
    }
  }
  minimizeWindow(appId) {
    var rec = this.windows[appId];
    if (!rec) return;
    rec.minimized = true;
    if (rec.el) rec.el.classList.add("hidden");
    if (this.focusedApp === appId) {
      this.focusedApp = this.topVisibleApp();
      this.activeApp = this.focusedApp;
    }
    this.syncZOrder();
    this.syncSelection();
  }
  minimizeApp() {
    if (this.focusedApp) this.minimizeWindow(this.focusedApp);
  }
  restoreWindow(appId) {
    this.focusWindow(appId);
  }
  restoreApp() {
    if (this.focusedApp) this.focusWindow(this.focusedApp);
    else if (this.zOrder.length) this.focusWindow(this.zOrder[this.zOrder.length - 1]);
  }
  closeWindow(appId) {
    var rec = this.windows[appId];
    if (!rec) return;
    if (rec.appObj && rec.appObj.destroy) {
      try { rec.appObj.destroy(); } catch (e) {}
    }
    if (rec.el && rec.el.parentNode) {
      rec.el.parentNode.removeChild(rec.el);
    }
    delete this.windows[appId];
    var oi = this.openList.indexOf(appId);
    if (oi >= 0) this.openList.splice(oi, 1);
    var zi = this.zOrder.indexOf(appId);
    if (zi >= 0) this.zOrder.splice(zi, 1);
    if (this.focusedApp === appId) {
      this.focusedApp = this.topVisibleApp();
      this.activeApp = this.focusedApp;
    }
    this.syncZOrder();
    this.syncSelection();
  }
  closeApp() {
    if (this.focusedApp) this.closeWindow(this.focusedApp);
  }
  closeAllWindows() {
    var ids = this.openList.slice();
    for (var i = 0; i < ids.length; i++) {
      var rec = this.windows[ids[i]];
      if (rec && rec.appObj && rec.appObj.destroy) {
        try { rec.appObj.destroy(); } catch (e) {}
      }
    }
    this.windows = {};
    this.openList = [];
    this.zOrder = [];
    this.focusedApp = null;
    this.activeApp = null;
    this.deskHiddenApps = null;
    var layer = this.el("EfbWinLayer");
    if (layer) layer.innerHTML = "";
    this.syncSelection();
  }
  setStatus(text, isWarn) {
    this.statusText = text;
    this.statusWarn = !!isWarn;
    var rec = this.focusedApp ? this.windows[this.focusedApp] : null;
    if (rec && rec.sbMainEl) {
      rec.sbMainEl.textContent = text;
      rec.sbMainEl.classList.toggle("warn", !!isWarn);
    }
  }
  toast(msg) {
    var el = this.el("EfbToast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
    this.toastUntil = Date.now() + 3000;
  }
  openKeypad(title, initialVal, onDone) {
    var modal = this.el("EfbModal");
    var d = this.t();
    var initStr = String(initialVal === undefined || initialVal === null ? "" : initialVal);
    var buf = "";
    var dirty = false;
    modal.innerHTML =
      '<div class="bevel-out efb-kp-win" data-input-group="TU154_EFB">' +
        '<div class="efb-titlebar">' +
          '<div class="efb-title-text">' + title + '</div>' +
          '<div class="w2k-btn efb-win-ctl" id="kpX" data-input-group="TU154_EFB">X</div>' +
        '</div>' +
        '<div class="efb-kp-body">' +
          '<div class="bevel-in efb-kp-disp' + (initStr ? ' old' : '') + '" id="kpDisp">' + (initStr || "_") + '</div>' +
          '<div class="efb-kp-row"><div class="w2k-btn efb-kp-key" data-k="7" data-input-group="TU154_EFB">7</div><div class="w2k-btn efb-kp-key" data-k="8" data-input-group="TU154_EFB">8</div><div class="w2k-btn efb-kp-key" data-k="9" data-input-group="TU154_EFB">9</div></div>' +
          '<div class="efb-kp-row"><div class="w2k-btn efb-kp-key" data-k="4" data-input-group="TU154_EFB">4</div><div class="w2k-btn efb-kp-key" data-k="5" data-input-group="TU154_EFB">5</div><div class="w2k-btn efb-kp-key" data-k="6" data-input-group="TU154_EFB">6</div></div>' +
          '<div class="efb-kp-row"><div class="w2k-btn efb-kp-key" data-k="1" data-input-group="TU154_EFB">1</div><div class="w2k-btn efb-kp-key" data-k="2" data-input-group="TU154_EFB">2</div><div class="w2k-btn efb-kp-key" data-k="3" data-input-group="TU154_EFB">3</div></div>' +
          '<div class="efb-kp-row"><div class="w2k-btn efb-kp-key" data-k="CLR" data-input-group="TU154_EFB">' + d.clear + '</div><div class="w2k-btn efb-kp-key" data-k="0" data-input-group="TU154_EFB">0</div><div class="w2k-btn efb-kp-key" data-k="DEL" data-input-group="TU154_EFB">' + d.back + '</div></div>' +
          '<div class="efb-kp-row" style="margin-top:6px;margin-bottom:0">' +
            '<div class="w2k-btn efb-kp-key" id="kpCancel" data-input-group="TU154_EFB">' + d.cancel + '</div>' +
            '<div class="w2k-btn efb-kp-key" id="kpOk" data-input-group="TU154_EFB">' + d.ok + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    modal.classList.remove("hidden");
    var disp = this.el("kpDisp");
    var refresh = function () {
      var cur = dirty ? buf : initStr;
      disp.textContent = cur || "_";
      disp.classList.toggle("old", !dirty && !!initStr);
    };
    var pressKey = function (k) {
      if (k === "CLR") {
        buf = "";
        dirty = true;
      } else if (k === "DEL") {
        if (!dirty) {
          buf = initStr.slice(0, -1);
          dirty = true;
        } else {
          buf = buf.slice(0, -1);
        }
      } else {
        if (!dirty) {
          buf = "";
          dirty = true;
        }
        if (buf.length < 12) buf += k;
      }
      refresh();
    };
    var keys = modal.querySelectorAll("[data-k]");
    for (var i = 0; i < keys.length; i++) {
      (function (btn) {
        var k = btn.getAttribute("data-k");
        this.press(btn, function () { pressKey(k); });
      }).call(this, keys[i]);
    }
    var onKeyDown;
    var closeModal = function () {
      window.removeEventListener("keydown", onKeyDown, true);
      modal.classList.add("hidden");
      modal.innerHTML = "";
    };
    onKeyDown = function (e) {
      if (!e || modal.classList.contains("hidden")) return;
      var k = e.key || "";
      if (/^[0-9]$/.test(k)) {
        e.preventDefault(); e.stopPropagation(); pressKey(k);
      } else if (k === "Backspace") {
        e.preventDefault(); e.stopPropagation(); pressKey("DEL");
      } else if (k === "Delete") {
        e.preventDefault(); e.stopPropagation(); pressKey("CLR");
      } else if (k === "Enter") {
        e.preventDefault(); e.stopPropagation();
        var out = dirty ? buf : initStr;
        closeModal();
        if (onDone) onDone(out);
      } else if (k === "Escape") {
        e.preventDefault(); e.stopPropagation(); closeModal();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    this.press(this.el("kpX"), closeModal);
    this.press(this.el("kpCancel"), closeModal);
    this.press(this.el("kpOk"), function () {
      var out = dirty ? buf : initStr;
      closeModal();
      if (onDone) onDone(out);
    });
  }
  openIcaoKeyboard(title, initialVal, onDone) {
    var modal = this.el("EfbModal");
    var d = this.t();
    var buf = String(initialVal || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    var rows = [
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
      ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
      ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
      ["Z", "X", "C", "V", "B", "N", "M", "CLR", "DEL"]
    ];
    var rowsHtml = "";
    for (var r = 0; r < rows.length; r++) {
      rowsHtml += '<div class="efb-kb-row">';
      for (var c = 0; c < rows[r].length; c++) {
        var k = rows[r][c];
        var lbl = k === "CLR" ? d.clear : (k === "DEL" ? d.back : k);
        var cls = (k === "CLR" || k === "DEL") ? " wide" : "";
        rowsHtml += '<div class="w2k-btn efb-kb-key' + cls + '" data-k="' + k + '" data-input-group="TU154_EFB">' + lbl + '</div>';
      }
      rowsHtml += '</div>';
    }
    modal.innerHTML =
      '<div class="bevel-out efb-kb-win" data-input-group="TU154_EFB">' +
        '<div class="efb-titlebar">' +
          '<div class="efb-title-text">' + title + '</div>' +
          '<div class="w2k-btn efb-win-ctl" id="kbX" data-input-group="TU154_EFB">X</div>' +
        '</div>' +
        '<div class="efb-kb-body">' +
          '<div class="bevel-in efb-kb-disp" id="kbDisp">' + (buf || "____") + '</div>' +
          rowsHtml +
          '<div class="efb-kb-row" style="margin-top:8px;margin-bottom:0">' +
            '<div class="w2k-btn efb-kb-act" id="kbCancel" data-input-group="TU154_EFB">' + d.cancel + '</div>' +
            '<div class="w2k-btn efb-kb-act" id="kbOk" data-input-group="TU154_EFB">' + d.ok + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    modal.classList.remove("hidden");
    var disp = this.el("kbDisp");
    var applyKey = function (k) {
      if (k === "CLR") buf = "";
      else if (k === "DEL") buf = buf.slice(0, -1);
      else if (buf.length < 4) buf += k;
      disp.textContent = buf || "____";
    };
    var keys = modal.querySelectorAll("[data-k]");
    for (var i = 0; i < keys.length; i++) {
      (function (btn) {
        var k = btn.getAttribute("data-k");
        this.press(btn, function () { applyKey(k); });
      }).call(this, keys[i]);
    }
    var onKeyDown;
    var closeModal = function () {
      window.removeEventListener("keydown", onKeyDown, true);
      modal.classList.add("hidden");
      modal.innerHTML = "";
    };
    onKeyDown = function (e) {
      if (!e || modal.classList.contains("hidden")) return;
      var k = e.key || "";
      if (/^[A-Za-z0-9]$/.test(k)) {
        e.preventDefault(); e.stopPropagation(); applyKey(k.toUpperCase());
      } else if (k === "Backspace") {
        e.preventDefault(); e.stopPropagation(); applyKey("DEL");
      } else if (k === "Delete") {
        e.preventDefault(); e.stopPropagation(); applyKey("CLR");
      } else if (k === "Enter") {
        e.preventDefault(); e.stopPropagation();
        closeModal();
        if (onDone) onDone(buf);
      } else if (k === "Escape") {
        e.preventDefault(); e.stopPropagation(); closeModal();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    this.press(this.el("kbX"), closeModal);
    this.press(this.el("kbCancel"), closeModal);
    this.press(this.el("kbOk"), function () {
      closeModal();
      if (onDone) onDone(buf);
    });
  }
  openTextKeyboard(title, initialVal, maxLen, onDone) {
    var modal = this.el("EfbModal");
    var d = this.t();
    var lim = Math.max(4, Math.min(32, maxLen || 24));
    var buf = String(initialVal || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, lim);
    var rows = [
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
      ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
      ["A", "S", "D", "F", "G", "H", "J", "K", "L", "_"],
      ["Z", "X", "C", "V", "B", "N", "M", "-", "."],
      ["CLR", "DEL"]
    ];
    var rowsHtml = "";
    for (var r = 0; r < rows.length; r++) {
      rowsHtml += '<div class="efb-kb-row">';
      for (var c = 0; c < rows[r].length; c++) {
        var k = rows[r][c];
        var lbl = k === "CLR" ? d.clear : (k === "DEL" ? d.back : k);
        var cls = (k === "CLR" || k === "DEL") ? " wide" : "";
        rowsHtml += '<div class="w2k-btn efb-kb-key' + cls + '" data-k="' + k + '" data-input-group="TU154_EFB">' + lbl + '</div>';
      }
      rowsHtml += '</div>';
    }
    modal.innerHTML =
      '<div class="bevel-out efb-kb-win" data-input-group="TU154_EFB">' +
        '<div class="efb-titlebar">' +
          '<div class="efb-title-text">' + title + '</div>' +
          '<div class="w2k-btn efb-win-ctl" id="kbX" data-input-group="TU154_EFB">X</div>' +
        '</div>' +
        '<div class="efb-kb-body">' +
          '<div class="bevel-in efb-kb-disp text-mode" id="kbDisp">' + (buf || "_") + '</div>' +
          rowsHtml +
          '<div class="efb-kb-row" style="margin-top:8px;margin-bottom:0">' +
            '<div class="w2k-btn efb-kb-act" id="kbCancel" data-input-group="TU154_EFB">' + d.cancel + '</div>' +
            '<div class="w2k-btn efb-kb-act" id="kbOk" data-input-group="TU154_EFB">' + d.ok + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    modal.classList.remove("hidden");
    var disp = this.el("kbDisp");
    var applyKey = function (k) {
      if (k === "CLR") buf = "";
      else if (k === "DEL") buf = buf.slice(0, -1);
      else if (buf.length < lim) buf += k;
      disp.textContent = buf || "_";
    };
    var keys = modal.querySelectorAll("[data-k]");
    for (var i = 0; i < keys.length; i++) {
      (function (btn) {
        var k = btn.getAttribute("data-k");
        this.press(btn, function () { applyKey(k); });
      }).call(this, keys[i]);
    }
    var onKeyDown;
    var closeModal = function () {
      window.removeEventListener("keydown", onKeyDown, true);
      modal.classList.add("hidden");
      modal.innerHTML = "";
    };
    onKeyDown = function (e) {
      if (!e || modal.classList.contains("hidden")) return;
      var k = e.key || "";
      if (/^[A-Za-z0-9_.-]$/.test(k)) {
        e.preventDefault(); e.stopPropagation(); applyKey(k);
      } else if (k === "Backspace") {
        e.preventDefault(); e.stopPropagation(); applyKey("DEL");
      } else if (k === "Delete") {
        e.preventDefault(); e.stopPropagation(); applyKey("CLR");
      } else if (k === "Enter") {
        e.preventDefault(); e.stopPropagation();
        closeModal();
        if (onDone) onDone(buf);
      } else if (k === "Escape") {
        e.preventDefault(); e.stopPropagation(); closeModal();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    this.press(this.el("kbX"), closeModal);
    this.press(this.el("kbCancel"), closeModal);
    this.press(this.el("kbOk"), function () {
      closeModal();
      if (onDone) onDone(buf);
    });
  }
  // Power / Boot / Shutdown
  clearBootTimers() {
    for (var i = 0; i < this.bootTimers.length; i++) clearTimeout(this.bootTimers[i]);
    this.bootTimers = [];
  }
  togglePower() {
    if (this.powerState === "off") this.startBoot();
    else if (this.powerState === "on") this.startShutdown();
  }
  showBootFrame(step) {
    var d = this.t();
    var pwr = this.el("EfbPowerScreen");
    var msg = step === 1 ? d.bootMsg1 : step === 2 ? d.bootMsg2 : step === 3 ? d.bootMsg3 : d.shutMsg;
    var blocks = step === 1 ? 6 : step === 2 ? 14 : step === 3 ? 21 : 10;
    var blkHtml = "";
    for (var i = 0; i < blocks; i++) blkHtml += '<div class="efb-boot-block"></div>';
    pwr.innerHTML =
      '<div class="efb-boot-box">' +
        '<div class="efb-boot-top">' +
          '<div class="efb-boot-brand">' + d.bootBrand + '</div>' +
          '<div class="efb-boot-title">' + d.bootTitle + '</div>' +
          '<div class="efb-boot-sub">' + d.bootSub + '</div>' +
        '</div>' +
        '<div class="efb-boot-strip"></div>' +
        '<div class="efb-boot-mid">' +
          '<div class="efb-boot-msg">' + msg + '</div>' +
          '<div class="efb-boot-track">' + blkHtml + '</div>' +
          '<div class="efb-boot-foot"><span>UNIT: ' + this.unitLabel() + '</span><span>TU-154M // GPL-3</span></div>' +
        '</div>' +
      '</div>';
    pwr.classList.remove("hidden");
  }
  startBoot() {
    this.clearBootTimers();
    this.powerState = "booting";
    this.toggleStartMenu(false);
    var self = this;
    this.showBootFrame(1);
    this.bootTimers.push(setTimeout(function () { self.showBootFrame(2); }, 750));
    this.bootTimers.push(setTimeout(function () { self.showBootFrame(3); }, 1500));
    this.bootTimers.push(setTimeout(function () {
      self.powerState = "on";
      self.el("EfbPowerScreen").classList.add("hidden");
      if (!self.openList.length) {
        self.openApp(self.side === "R" ? "settings" : "ground");
      } else {
        for (var bi = 0; bi < self.openList.length; bi++) {
          var br = self.windows[self.openList[bi]];
          if (br && !br.minimized && br.appObj && br.appObj.update) {
            try { br.appObj.update(); } catch (e) {}
          }
        }
      }
    }, 2200));
  }
  startShutdown() {
    this.clearBootTimers();
    this.powerState = "shutting";
    this.toggleStartMenu(false);
    var self = this;
    this.showBootFrame(4);
    this.bootTimers.push(setTimeout(function () {
      self.setPowerOff();
    }, 1100));
  }
  setPowerOff() {
    this.clearBootTimers();
    this.closeAllWindows();
    this.powerState = "off";
    var pwr = this.el("EfbPowerScreen");
    pwr.innerHTML = '<div class="efb-off-hint">' + this.t().offHint + '</div>';
    pwr.classList.remove("hidden");
  }
  updateClock() {
    var sec = 0;
    try {
      sec = Number(SimVar.GetSimVarValue("E:ZULU TIME", "seconds")) || 0;
    } catch (e) {}
    if (!sec) sec = this.getA("ZULU TIME", "seconds");
    var hh = Math.floor(sec / 3600) % 24;
    var mm = Math.floor(sec / 60) % 60;
    var hs = hh < 10 ? "0" + hh : String(hh);
    var ms = mm < 10 ? "0" + mm : String(mm);
    var cl = this.el("EfbClock");
    if (cl) cl.textContent = hs + ":" + ms + " UTC";
  }
  Update() {
    super.Update();
    if (++this.frame % 12) return;
    // Re-push global mixer & cable preferences whenever WASM enters RUN (TU_RT_runs increments)
    var rtRuns = Math.round(this.getL("TU_RT_runs"));
    if (rtRuns > 0 && rtRuns !== this.lastRtRuns) {
      this.lastRtRuns = rtRuns;
      if (this.side === "L") {
        try { this.syncSoundMixer(); } catch (e) {}
        try { this.syncAutoLightsPref(); } catch (e) {}
        try { this.syncAircraftPrefs(); } catch (e) {}
        var self = this;
        setTimeout(function () {
          try { self.syncAircraftPrefs(); } catch (e) {}
        }, 1500);
      }
      try { this.syncCablePref(); } catch (e) {}
    }
    // Watch external 3D bezel power button pulse (L:1:TU_efb_pwr_seq_L/R)
    var pwrSeq = this.getL("TU_efb_pwr_seq_" + this.side);
    if (pwrSeq !== this.lastPwrSeq) {
      this.lastPwrSeq = pwrSeq;
      this.togglePower();
    }
    if (window.TU154_NVU_STATE && window.TU154_NVU_STATE.pump) {
      try { window.TU154_NVU_STATE.pump(); } catch (e) {}
    }
    if (this.powerState !== "on") return;
    // Sync shared SimBrief ID across Left & Right tablets
    var storedSb = this.loadGlobalPref("SIMBRIEF", "");
    if (storedSb !== this.simbriefId) this.simbriefId = storedSb;
    this.updateClock();
    if (this.toastUntil && Date.now() > this.toastUntil) {
      this.toastUntil = 0;
      var ts = this.el("EfbToast");
      if (ts) ts.classList.add("hidden");
    }
    for (var wi = 0; wi < this.openList.length; wi++) {
      var wRec = this.windows[this.openList[wi]];
      if (wRec && !wRec.minimized && wRec.appObj && wRec.appObj.update) {
        try { wRec.appObj.update(); } catch (e) {}
      }
    }
  }
}
registerInstrument("tu154-efb", Tu154Efb);
