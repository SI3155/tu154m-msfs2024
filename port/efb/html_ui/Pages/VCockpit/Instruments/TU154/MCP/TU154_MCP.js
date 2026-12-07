// Tu-154M Under-Mounted Compact Airliner MCP-154 7-Segment Display Instrument (GPL-3).
var MCP_LAT_NAMES = {
  0: "---", 1: "ROL", 2: "HDG", 3: "NVU", 4: "GPS",
  5: "VOR1", 6: "VOR2", 7: "LOC", 8: "LOC", 12: "HDG", 13: "NAV"
};
var MCP_VERT_NAMES = {
  0: "V/S", 1: "PIT", 2: "IAS", 3: "MCH", 4: "ALT", 5: "V/S",
  6: "CAP", 7: "G/S", 8: "GA", 12: "IAS", 14: "ALT", 15: "V/S"
};
var MCP_TOASTS = {
  1: "CHECK HYD / PWR",
  2: "HDG SYNC",
  3: "NO NVU / VOR",
  4: "G/S CAPTURE",
  5: "ALT CAPTURE",
  6: "PROG RESET",
  7: "CHECK AHZ / BKK",
  8: "CENTER YOKE"
};
var SEG7_MAP = {
  "0": 63, "1": 6, "2": 91, "3": 79, "4": 102,
  "5": 109, "6": 125, "7": 7, "8": 127, "9": 111,
  "-": 64, " ": 0
};
var SEG7_NAMES = ["a", "b", "c", "d", "e", "f", "g"];
class Tu154Mcp extends BaseInstrument {
  get templateID() { return "TU154_MCP"; }
  get isInteractive() { return true; }
  connectedCallback() {
    super.connectedCallback();
    this.lastRenderMs = 0;
    this.lastToastSeq = -1;
    this.toastText = "";
    this.toastUntil = 0;
    this.elRoot = this.querySelector("#McpRoot");
    this.elAtBadge = this.querySelector("#McpAtBadge");
    this.elSpdLbl = this.querySelector("#McpSpdLbl");
    this.elLatMode = this.querySelector("#McpLatMode");
    this.elLatSub = this.querySelector("#McpLatSub");
    this.elAltTag = this.querySelector("#McpAltTag");
    this.elGsTag = this.querySelector("#McpGsTag");
    this.elVsLbl = this.querySelector("#McpVsLbl");
    this.elApBadge = this.querySelector("#McpApBadge");
    this.elToast = this.querySelector("#McpToast");
    this.spdCells = this.buildSegRow(this.querySelector("#McpSpdDigits"), 3, false, true);
    this.hdgCells = this.buildSegRow(this.querySelector("#McpHdgDigits"), 3, false, false);
    this.altCells = this.buildSegRow(this.querySelector("#McpAltDigits"), 5, false, false);
    this.vsSign = this.buildSign(this.querySelector("#McpVsDigits"));
    this.vsCells = this.buildSegRow(this.querySelector("#McpVsDigits"), 4, true, false);
    var colSpd = this.querySelector("#McpColSpd");
    var colHdg = this.querySelector("#McpColHdg");
    var self = this;
    if (colSpd) {
      colSpd.setAttribute("data-input-group", "TU154_MCP");
      colSpd.addEventListener("mousedown", function () {
        if (self.getL("TU_mcp_pwr") < 0.5) return;
        self.setL("TU_mcp_btn_co", self.getL("TU_mcp_btn_co") + 1);
      });
    }
    if (colHdg) {
      colHdg.setAttribute("data-input-group", "TU154_MCP");
      colHdg.addEventListener("mousedown", function () {
        if (self.getL("TU_mcp_pwr") < 0.5) return;
        self.setL("TU_mcp_btn_sync", self.getL("TU_mcp_btn_sync") + 1);
      });
    }
    this.render(Date.now());
  }
  buildSign(parent) {
    if (!parent) return null;
    parent.classList.add("seg7-sm");
    var s = document.createElement("div");
    s.className = "seg-sign";
    var h = document.createElement("div"); h.className = "seg-sign-h";
    var v = document.createElement("div"); v.className = "seg-sign-v";
    s.appendChild(h);
    s.appendChild(v);
    parent.appendChild(s);
    return s;
  }
  buildSegRow(parent, count, small, withDp) {
    var cells = [];
    if (!parent) return cells;
    if (small) parent.classList.add("seg7-sm");
    for (var i = 0; i < count; i++) {
      var box = document.createElement("div");
      box.className = "seg7";
      var segs = [];
      for (var s = 0; s < 7; s++) {
        var el = document.createElement("div");
        el.className = "seg seg-" + SEG7_NAMES[s];
        box.appendChild(el);
        segs.push(el);
      }
      var dp = null;
      if (withDp && i === 0) {
        dp = document.createElement("div");
        dp.className = "seg-dp";
        box.appendChild(dp);
      }
      parent.appendChild(box);
      cells.push({ segs: segs, dp: dp });
    }
    return cells;
  }
  setSegRow(cells, str, dpIndex) {
    for (var i = 0; i < cells.length; i++) {
      var ch = i < str.length ? str.charAt(i) : " ";
      var mask = SEG7_MAP[ch];
      if (mask === undefined) mask = 0;
      var segs = cells[i].segs;
      for (var s = 0; s < 7; s++) {
        if ((mask & (1 << s)) !== 0) segs[s].classList.add("on");
        else segs[s].classList.remove("on");
      }
      if (cells[i].dp) {
        if (i === dpIndex) cells[i].dp.classList.add("on");
        else cells[i].dp.classList.remove("on");
      }
    }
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
  padN(n, len) {
    var s = String(Math.max(0, Math.round(n)));
    while (s.length < len) s = "0" + s;
    return s;
  }
  padSpace(n, len) {
    var s = String(Math.max(0, Math.round(n)));
    while (s.length < len) s = " " + s;
    return s;
  }
  pad3(n) {
    var v = ((Math.round(n) % 360) + 360) % 360;
    if (v < 10) return "00" + v;
    if (v < 100) return "0" + v;
    return String(v);
  }
  render(now) {
    this.lastRenderMs = now;
    if (!this.elRoot) return;
    var pwr = this.getL("TU_mcp_pwr") >= 0.5;
    this.elRoot.classList.toggle("powered-off", !pwr);
    if (!pwr) return;
    var atState = Math.round(this.getL("TU_mcp_at_state"));
    var isMach = this.getL("TU_mcp_is_mach") >= 0.5;
    var spdDisp = Math.round(this.getL("TU_mcp_spd_disp"));
    var hdgDisp = Math.round(this.getL("TU_mcp_hdg_disp"));
    var altDisp = Math.round(this.getL("TU_mcp_alt_disp"));
    var vsMode = Math.round(this.getL("TU_mcp_vs_mode"));
    var vsDisp = Math.round(this.getL("TU_mcp_vs_disp"));
    var apState = Math.round(this.getL("TU_mcp_ap_state"));
    var latMode = Math.round(this.getL("TU_mcp_lat_mode"));
    var vertMode = Math.round(this.getL("TU_mcp_vert_mode"));
    var altArm = Math.round(this.getL("TU_mcp_alt_arm"));
    var gsArm = Math.round(this.getL("TU_mcp_gs_arm"));
    if (atState === 2) {
      this.elAtBadge.className = "mcp-badge active";
      this.elAtBadge.textContent = "A/T";
    } else if (atState === 1) {
      this.elAtBadge.className = "mcp-badge arming";
      this.elAtBadge.textContent = "ARM";
    } else {
      this.elAtBadge.className = "mcp-badge";
      this.elAtBadge.textContent = "A/T";
    }
    if (isMach) {
      this.elSpdLbl.textContent = "M";
      this.setSegRow(this.spdCells, "0" + this.padN(Math.min(99, Math.max(0, spdDisp)), 2), 0);
    } else {
      this.elSpdLbl.textContent = "IAS";
      this.setSegRow(this.spdCells, this.padSpace(Math.min(999, Math.max(0, spdDisp)), 3), -1);
    }
    this.setSegRow(this.hdgCells, this.pad3(hdgDisp), -1);
    var latTxt = MCP_LAT_NAMES[latMode] || "---";
    var latArmed = (latMode === 7 || latMode === 12 || latMode === 13);
    var latActive = (latMode >= 1 && latMode <= 8 && !latArmed);
    this.elLatMode.textContent = latTxt;
    this.elLatMode.className = "mcp-fma" + (latActive ? " active" : (latArmed ? " armed" : ""));
    this.elLatSub.textContent = latArmed ? "ARM" : "";
    this.setSegRow(this.altCells, this.padSpace(Math.min(99999, Math.max(0, altDisp)), 5), -1);
    if (vertMode === 4) {
      this.elAltTag.className = "mcp-tag active";
      this.elAltTag.textContent = "HLD";
    } else if (altArm === 2) {
      this.elAltTag.className = "mcp-tag active";
      this.elAltTag.textContent = "CAP";
    } else if (altArm === 1 || vertMode === 14) {
      this.elAltTag.className = "mcp-tag armed";
      this.elAltTag.textContent = "ARM";
    } else {
      this.elAltTag.className = "mcp-tag";
      this.elAltTag.textContent = "";
    }
    if (gsArm === 2) {
      this.elGsTag.className = "mcp-tag active";
      this.elGsTag.textContent = "G/S";
    } else if (gsArm === 1) {
      this.elGsTag.className = "mcp-tag armed";
      this.elGsTag.textContent = "GS";
    } else {
      this.elGsTag.className = "mcp-tag";
      this.elGsTag.textContent = "";
    }
    this.elVsLbl.textContent = MCP_VERT_NAMES[vertMode] || "V/S";
    if (vsMode === 1) {
      this.vsSign.className = "seg-sign " + (vsDisp >= 0 ? "pos" : "neg");
      this.setSegRow(this.vsCells, this.padSpace(Math.min(9900, Math.abs(vsDisp)), 4), -1);
    } else {
      this.vsSign.className = "seg-sign";
      this.setSegRow(this.vsCells, "----", -1);
    }
    if (apState === 2) {
      this.elApBadge.className = "mcp-badge mcp-badge-ap active";
      this.elApBadge.textContent = "AP";
    } else if (apState === 1) {
      this.elApBadge.className = "mcp-badge mcp-badge-ap ready";
      this.elApBadge.textContent = "STBY";
    } else {
      this.elApBadge.className = "mcp-badge mcp-badge-ap";
      this.elApBadge.textContent = "OFF";
    }
    var tSeq = Math.round(this.getL("TU_mcp_toast_seq"));
    if (this.lastToastSeq < 0) {
      this.lastToastSeq = tSeq;
    } else if (tSeq !== this.lastToastSeq) {
      this.lastToastSeq = tSeq;
      var tCode = Math.round(this.getL("TU_mcp_toast_code"));
      if (MCP_TOASTS[tCode]) {
        this.toastText = MCP_TOASTS[tCode];
        this.toastUntil = now + 1500;
      }
    }
    if (this.toastUntil && now < this.toastUntil) {
      this.elToast.textContent = this.toastText;
      this.elToast.classList.remove("hidden");
    } else {
      this.toastUntil = 0;
      this.elToast.classList.add("hidden");
    }
  }
  Update() {
    super.Update();
    var now = Date.now();
    if (now - this.lastRenderMs >= 65) {
      this.render(now);
    }
  }
}
registerInstrument("tu154-mcp", Tu154Mcp);
