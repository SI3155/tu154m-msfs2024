function tu154NvuApp(efb, host) {
  var t = efb.t().nvu;
  var DEG = Math.PI / 180;
  var R_KM = 6371.0;
  if (!window.TU154_NVU_STATE) {
    window.TU154_NVU_STATE = {
      loaded: false,
      autoAdvance: true,
      activeLeg: 0,
      selectedLeg: 0,
      lastChannel: 1,
      legs: []
    };
  }
  var st = window.TU154_NVU_STATE;
  function gcLeg(a, b, refMagVar) {
    var lat1 = a.lat * DEG, lat2 = b.lat * DEG;
    var dLat = (b.lat - a.lat) * DEG;
    var dLon = (b.lon - a.lon) * DEG;
    var sinDLat = Math.sin(dLat / 2), sinDLon = Math.sin(dLon / 2);
    var h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
    var distKm = 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
    var y = Math.sin(dLon) * Math.cos(lat2);
    var x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    var trueBrg = (Math.atan2(y, x) / DEG + 360) % 360;
    // Orthodromic grid course referenced to departure airport magnetic variation
    var zpu = (trueBrg - (refMagVar || 0) + 360) % 360;
    return {
      from: a.ident,
      to: b.ident,
      zpu: Math.round(zpu * 10) / 10,
      distKm: Math.round(distKm * 10) / 10,
      // leg end points for the runtime's GPS position (efb_nvu.lua legSZ)
      lat0: a.lat, lon0: a.lon, lat1: b.lat, lon1: b.lon
    };
  }
  function rebuildLegs() {
    var ofp = efb.getOfp();
    var wpts = ofp && ofp.waypoints ? ofp.waypoints : [];
    if (ofp && !ofp._magVarResolved) {
      if (!isFinite(ofp.depMagVar) || Math.abs(ofp.depMagVar) < 0.001) {
        ofp.depMagVar = efb.getA("MAGVAR", "degrees") || 0;
      }
      ofp._magVarResolved = true;
    }
    var magVar = ofp ? (ofp.depMagVar || 0) : 0;
    var out = [];
    for (var i = 0; i + 1 < wpts.length; i++) {
      var leg = gcLeg(wpts[i], wpts[i + 1], magVar);
      if (leg.distKm >= 0.5) out.push(leg);
    }
    st.legs = out;
    if (st.activeLeg >= out.length) st.activeLeg = 0;
    if (st.selectedLeg >= out.length) st.selectedLeg = 0;
  }
  // The NVU channels (S, Z, ZPU, next S/Z) are written only by efb_nvu.lua; this page sends requests and shows state.
  function activeChannel() {
    var a = Math.round(efb.getL("TU_nvu_nvu_active"));
    return a === 2 ? 2 : 1;
  }
  function sendRuntimeOp(op, arg, zpu, dist, pts) {
    var seq = Math.max(Math.round(efb.getL("TU_EFB_NVU_REQ")), Math.abs(Math.round(efb.getL("TU_EFB_NVU_ACK")))) + 1;
    st.txWait = seq;
    st.txSent = Date.now();
    efb.setL("TU_EFB_NVU_OP", op);
    efb.setL("TU_EFB_NVU_ARG", arg || 0);
    if (zpu !== undefined) efb.setL("TU_EFB_NVU_ZPU", zpu);
    if (dist !== undefined) efb.setL("TU_EFB_NVU_DIST", dist);
    if (op === 2) {
      var ok = pts && isFinite(pts.lat0) && isFinite(pts.lon0) && isFinite(pts.lat1) && isFinite(pts.lon1);
      efb.setL("TU_EFB_NVU_LAT0", ok ? pts.lat0 : 0);
      efb.setL("TU_EFB_NVU_LON0", ok ? pts.lon0 : 0);
      efb.setL("TU_EFB_NVU_LAT1", ok ? pts.lat1 : 0);
      efb.setL("TU_EFB_NVU_LON1", ok ? pts.lon1 : 0);
    }
    efb.setL("TU_EFB_NVU_REQ", seq);
  }
  function loadFromLeg(startIdx) {
    rebuildLegs();
    if (!st.legs.length) {
      efb.toast(t.toastNoRoute);
      return;
    }
    var idx = Math.max(0, Math.min(st.legs.length - 1, startIdx));
    st.activeLeg = idx;
    st.selectedLeg = idx;
    st.loaded = true;
    // Queue full leg table into WASM efb_nvu.lua (CLEAR -> PUSH_LEG x N -> START_AT)
    var q = [{ op: 1, arg: 0 }];
    for (var i = 0; i < st.legs.length; i++) {
      q.push({ op: 2, arg: 0, zpu: st.legs[i].zpu, dist: st.legs[i].distKm, pts: st.legs[i] });
    }
    q.push({ op: 3, arg: idx + 1 });
    if (!st.autoAdvance) q.push({ op: 4, arg: 0 });
    st.txQueue = q;
    pumpTx();
    efb.toast(t.toastLoaded + " #" + (idx + 1) + " (" + st.legs[idx].from + " -> " + st.legs[idx].to + ")");
    update();
  }
  function pumpTx() {
    if (!st.txQueue || !st.txQueue.length) return;
    if (st.txWait) {
      var ack = Math.abs(Math.round(efb.getL("TU_EFB_NVU_ACK")));
      // wait for WASM to answer this exact request (+seq or -seq); resend-free 5 s escape if the runtime is gone
      if (ack !== st.txWait && Date.now() - (st.txSent || 0) < 5000) return;
      st.txWait = 0;
    }
    var item = st.txQueue.shift();
    sendRuntimeOp(item.op, item.arg, item.zpu, item.dist, item.pts);
  }
  // Expose background pumper so TU154_EFB.js Update() finishes uploading legs even after switching apps or minimizing
  st.pump = pumpTx;
  var lastLegKey = null;
  var lastAutoScrollLeg = -1;
  var legScroll = null;
  var SVG_UP = '<svg viewBox="0 0 10 8" width="10" height="8"><path d="M5 1 L9 7 L1 7 Z" fill="currentColor"/></svg>';
  var SVG_DN = '<svg viewBox="0 0 10 8" width="10" height="8"><path d="M1 1 L9 1 L5 7 Z" fill="currentColor"/></svg>';
  host.innerHTML =
    '<div class="w2k-alert-box hidden" id="nvuUnsWarn" style="margin-top:0;margin-bottom:6px">' + t.warnUnsActive + '</div>' +
    // Top Dual-Channel Hardware Monitor + Loader Controls
    '<div class="nvu-top">' +
      '<div class="w2k-group nvu-ch-box" style="margin-top:4px">' +
        '<div class="w2k-group-title">' + t.ch1 + '</div>' +
        '<div class="nvu-ch-hdr"><span class="w2k-led" id="nvuCh1Led"></span><span class="nvu-ch-state" id="nvuCh1St">--</span><span class="nvu-ch-leg" id="nvuCh1Leg">--</span></div>' +
        '<div class="bevel-in w2k-readout nvu-ch-ro">' +
          '<div class="w2k-kv"><span class="k">ЗПУ 1</span><span class="v" id="nvuZpu1">000.0°</span></div>' +
          '<div class="w2k-kv"><span class="k">S1 (km)</span><span class="v" id="nvuS1">0.0</span></div>' +
          '<div class="w2k-kv"><span class="k">Z1 (km)</span><span class="v" id="nvuZ1">0.0</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="w2k-group nvu-ch-box" style="margin-top:4px;margin-left:10px">' +
        '<div class="w2k-group-title">' + t.ch2 + '</div>' +
        '<div class="nvu-ch-hdr"><span class="w2k-led" id="nvuCh2Led"></span><span class="nvu-ch-state" id="nvuCh2St">--</span><span class="nvu-ch-leg" id="nvuCh2Leg">--</span></div>' +
        '<div class="bevel-in w2k-readout nvu-ch-ro">' +
          '<div class="w2k-kv"><span class="k">ЗПУ 2</span><span class="v" id="nvuZpu2">000.0°</span></div>' +
          '<div class="w2k-kv"><span class="k">S2 (km)</span><span class="v" id="nvuS2">0.0</span></div>' +
          '<div class="w2k-kv"><span class="k">Z2 (km)</span><span class="v" id="nvuZ2">0.0</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="w2k-group nvu-ctl-box" style="margin-top:4px;margin-left:10px">' +
        '<div class="w2k-group-title">' + t.grpLoader + '</div>' +
        '<div class="w2k-btn nvu-btn" id="nvuLoadBtn" data-input-group="TU154_EFB">' + t.btnLoadRoute + '</div>' +
        '<div class="w2k-btn-pair" style="margin-bottom:6px">' +
          '<div class="w2k-btn" style="height:34px;font-size:13px" id="nvuAutoBtn" data-input-group="TU154_EFB">' + t.btnAutoShort + ': <span id="nvuAutoVal" style="margin-left:4px">ON</span></div>' +
          '<div class="w2k-btn" style="height:34px;font-size:13px" id="nvuGpsBtn" data-input-group="TU154_EFB">' + t.btnGps + ': <span id="nvuGpsVal" style="margin-left:4px">ON</span></div>' +
        '</div>' +
        '<div class="w2k-btn-pair" style="margin-bottom:0">' +
          '<div class="w2k-btn" style="height:34px;font-size:13px" id="nvuJumpBtn" data-input-group="TU154_EFB">' + t.btnJump + '</div>' +
          '<div class="w2k-btn" style="height:34px;font-size:13px" id="nvuClrBtn" data-input-group="TU154_EFB">' + t.btnClear + '</div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    // Computed Orthodromic Legs Table
    '<div class="w2k-group" style="flex:1 1 0;min-height:0;margin-top:10px">' +
      '<div class="w2k-group-title">' + t.grpLegs + '</div>' +
      '<div class="bevel-in flt-tbl-wrap">' +
        '<div class="flt-tbl-hdr">' +
          '<span style="width:42px;flex:0 0 42px">' + t.colLeg + '</span>' +
          '<span style="flex:1.25 1 110px;min-width:0">' + t.colSeg + '</span>' +
          '<span style="width:76px;flex:0 0 76px;text-align:right">' + t.colZpu + '</span>' +
          '<span style="width:94px;flex:0 0 94px;text-align:right">' + t.colS + '</span>' +
          '<span style="flex:1 1 104px;min-width:0;text-align:right">' + t.colStatus + '</span>' +
        '</div>' +
        '<div class="flt-tbl-body" id="nvuLegBody" data-input-group="TU154_EFB"></div>' +
      '</div>' +
      '<div class="nvu-foot">' +
        '<span id="nvuModeInfo" class="nvu-mode-txt">--</span>' +
        '<div class="w2k-scroll-ctl">' +
          '<span class="w2k-scroll-info" id="nvuLegRange">0</span>' +
          '<div class="w2k-btn w2k-scroll-btn" id="nvuCurBtn" data-input-group="TU154_EFB">CUR</div>' +
          '<div class="w2k-btn w2k-scroll-btn" id="nvuUpBtn" data-input-group="TU154_EFB">' + SVG_UP + '</div>' +
          '<div class="w2k-btn w2k-scroll-btn" id="nvuDnBtn" data-input-group="TU154_EFB">' + SVG_DN + '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  efb.press(q("nvuLoadBtn"), function () { loadFromLeg(0); });
  efb.press(q("nvuAutoBtn"), function () {
    st.autoAdvance = !st.autoAdvance;
    st.txQueue = (st.txQueue || []).concat([{ op: 4, arg: st.autoAdvance ? 1 : 0 }]);
    pumpTx();
    update();
  });
  efb.press(q("nvuGpsBtn"), function () {
    // GPS position for the active NVU leg (efb_nvu.lua); off = pure dead reckoning like the real NVU
    var off = efb.getL("TU_EFB_NVU_GPS_OFF") >= 0.5 ? 0 : 1;
    efb.setL("TU_EFB_NVU_GPS_OFF", off);
    efb.saveGlobalPref("NVU_GPS_OFF", off ? "1" : "0");
    efb.setL("TU_save_state", 1);
    update();
  });
  efb.press(q("nvuJumpBtn"), function () { loadFromLeg(st.selectedLeg); });
  efb.press(q("nvuClrBtn"), function () {
    st.loaded = false;
    st.activeLeg = 0;
    st.txQueue = [{ op: 1, arg: 0 }];
    pumpTx();
    efb.toast(t.toastCleared);
    update();
  });
  function updateLegRange() {
    var el = q("nvuLegRange");
    var body = q("nvuLegBody");
    if (!el || !body) return;
    var n = st.legs.length;
    if (!n) {
      el.textContent = "0";
      return;
    }
    var maxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
    if (maxScroll <= 4) {
      el.textContent = n + " " + t.legsUnit;
    } else {
      var pct = Math.round((body.scrollTop / maxScroll) * 100);
      el.textContent = n + " " + t.legsUnit + " (" + pct + "%)";
    }
  }
  function scrollToLeg(idx) {
    var body = q("nvuLegBody");
    if (!body) return;
    var row = body.querySelector('[data-leg="' + idx + '"]');
    if (!row) return;
    var targetTop = row.offsetTop - Math.max(0, Math.round((body.clientHeight - row.offsetHeight) / 2));
    var maxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
    body.scrollTop = Math.max(0, Math.min(maxScroll, targetTop));
    updateLegRange();
  }
  var legBodyEl = q("nvuLegBody");
  legScroll = efb.bindScrollList(legBodyEl, {
    onScroll: updateLegRange,
    onTap: function (target) {
      var node = target;
      while (node && node !== legBodyEl) {
        if (node.getAttribute && node.getAttribute("data-leg") !== null) {
          var idx = Number(node.getAttribute("data-leg"));
          if (isFinite(idx) && idx >= 0 && idx < st.legs.length) {
            st.selectedLeg = idx;
            update();
          }
          return;
        }
        node = node.parentNode;
      }
    }
  });
  efb.press(q("nvuUpBtn"), function () { if (legScroll) legScroll.scrollBy(-180); });
  efb.press(q("nvuDnBtn"), function () { if (legScroll) legScroll.scrollBy(180); });
  efb.press(q("nvuCurBtn"), function () {
    scrollToLeg(st.loaded ? st.activeLeg : st.selectedLeg);
  });
  function fmtZpu(v) {
    var n = ((Number(v) || 0) % 360 + 360) % 360;
    var s = n.toFixed(1);
    if (n < 10) return "00" + s + "°";
    if (n < 100) return "0" + s + "°";
    return s + "°";
  }
  function update() {
    pumpTx();
    rebuildLegs();
    // Sync live state from WASM efb_nvu.lua when running in sim
    var rtCount = Math.round(efb.getL("TU_EFB_NVU_COUNT"));
    if (rtCount > 0) {
      var rtLeg = Math.round(efb.getL("TU_EFB_NVU_LEG"));
      if (rtLeg >= 1 && rtLeg <= st.legs.length) {
        st.loaded = true;
        st.activeLeg = rtLeg - 1;
      }
      st.autoAdvance = efb.getL("TU_EFB_NVU_AUTO") >= 0.5;
    }
    var unsOn = efb.getL("TU_nav_uns_enabled") >= 0.5;
    q("nvuUnsWarn").classList.toggle("hidden", !unsOn);
    var ch = activeChannel();
    var altCh = ch === 1 ? 2 : 1;
    var s1 = efb.getL("TU_nvu_current_S1");
    var z1 = efb.getL("TU_nvu_current_Z1");
    var zpu1 = efb.getL("TU_nvu_zpu1");
    var s2 = efb.getL("TU_nvu_current_S2");
    var z2 = efb.getL("TU_nvu_current_Z2");
    var zpu2 = efb.getL("TU_nvu_zpu2");
    q("nvuCh1Led").className = "w2k-led " + (ch === 1 ? "ok" : "warn");
    q("nvuCh2Led").className = "w2k-led " + (ch === 2 ? "ok" : "warn");
    q("nvuCh1St").textContent = ch === 1 ? t.stActive : t.stStby;
    q("nvuCh2St").textContent = ch === 2 ? t.stActive : t.stStby;
    var curLeg = st.loaded && st.legs[st.activeLeg] ? st.legs[st.activeLeg] : null;
    var nxtLeg = st.loaded && st.legs[st.activeLeg + 1] ? st.legs[st.activeLeg + 1] : null;
    q("nvuCh1Leg").textContent = ch === 1 ? (curLeg ? curLeg.from + "-" + curLeg.to : "--") : (nxtLeg ? nxtLeg.from + "-" + nxtLeg.to : "--");
    q("nvuCh2Leg").textContent = ch === 2 ? (curLeg ? curLeg.from + "-" + curLeg.to : "--") : (nxtLeg ? nxtLeg.from + "-" + nxtLeg.to : "--");
    q("nvuZpu1").textContent = fmtZpu(zpu1);
    q("nvuS1").textContent = s1.toFixed(1);
    q("nvuZ1").textContent = (z1 >= 0 ? "+" : "") + z1.toFixed(1);
    q("nvuZpu2").textContent = fmtZpu(zpu2);
    q("nvuS2").textContent = s2.toFixed(1);
    q("nvuZ2").textContent = (z2 >= 0 ? "+" : "") + z2.toFixed(1);
    q("nvuAutoVal").textContent = st.autoAdvance ? efb.t().settings.btnOn : efb.t().settings.btnOff;
    q("nvuAutoBtn").classList.toggle("pushed", st.autoAdvance);
    var gpsOn = efb.getL("TU_EFB_NVU_GPS_OFF") < 0.5;
    q("nvuGpsVal").textContent = gpsOn ? efb.t().settings.btnOn : efb.t().settings.btnOff;
    q("nvuGpsBtn").classList.toggle("pushed", gpsOn);
    var body = q("nvuLegBody");
    var legSig = [st.loaded ? 1 : 0, st.activeLeg, st.selectedLeg, ch, st.legs.length];
    for (var ls = 0; ls < st.legs.length; ls++) {
      var sLg = st.legs[ls];
      legSig.push(sLg.from + ">" + sLg.to + ":" + sLg.zpu + ":" + sLg.distKm);
    }
    var legKey = legSig.join("|");
    if (legKey !== lastLegKey) {
      var prevScroll = body.scrollTop;
      lastLegKey = legKey;
      if (!st.legs.length) {
        body.innerHTML = '<div style="padding:16px;color:var(--ink-muted)">' + t.noLegsHint + '</div>';
        lastAutoScrollLeg = -1;
      } else {
        var html = "";
        for (var i = 0; i < st.legs.length; i++) {
          var lg = st.legs[i];
          var stLabel = t.legQueued;
          var stCls = "";
          if (st.loaded) {
            if (i < st.activeLeg) { stLabel = t.legDone; stCls = "done"; }
            else if (i === st.activeLeg) { stLabel = t.legActive + " · CH" + ch; stCls = "act"; }
            else if (i === st.activeLeg + 1) { stLabel = t.legNext + " · CH" + altCh; stCls = "nxt"; }
          }
          var selCls = i === st.selectedLeg ? " sel" : "";
          html +=
            '<div class="flt-tbl-row nvu-leg-row ' + stCls + selCls + '" data-leg="' + i + '" data-input-group="TU154_EFB">' +
              '<span style="width:42px;flex:0 0 42px;font-weight:700">' + (i + 1 < 10 ? "0" + (i + 1) : (i + 1)) + '</span>' +
              '<span style="flex:1.25 1 110px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700">' + lg.from + ' -> ' + lg.to + '</span>' +
              '<span style="width:76px;flex:0 0 76px;text-align:right">' + fmtZpu(lg.zpu) + '</span>' +
              '<span style="width:94px;flex:0 0 94px;text-align:right;font-weight:700">-' + lg.distKm.toFixed(1) + ' km</span>' +
              '<span style="flex:1 1 104px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right;font-weight:700">' + stLabel + '</span>' +
            '</div>';
        }
        body.innerHTML = html;
        body.scrollTop = prevScroll;
        if (st.loaded && st.activeLeg !== lastAutoScrollLeg) {
          lastAutoScrollLeg = st.activeLeg;
          scrollToLeg(st.activeLeg);
        }
      }
    }
    updateLegRange();
    var pwr = efb.getL("TU_switchers_console_nvu_power_on") >= 0.5;
    var calc = efb.getL("TU_switchers_console_nvu_calc_on") >= 0.5;
    var corr = efb.getL("TU_switchers_console_nvu_corr_on") >= 0.5;
    var turnSel = Math.max(0, Math.round(efb.getL("TU_switchers_console_nvu_turn_sel"))) * 5;
    var modeStr = !pwr ? "OFF" : (corr ? "CORR" : (calc ? "CALC" : "STBY"));
    var gpsLive = efb.getL("TU_EFB_NVU_GPS") >= 0.5;
    var ovr = efb.getL("TU_EFB_NVU_OVERRIDE") >= 0.5;
    // selector 0: Felis has no turn lead; with GPS on, efb_nvu.lua leads the turn itself (bank 25 deg)
    var lurStr = turnSel > 0 ? turnSel + " km" : (gpsLive ? t.lurAuto : "0 km");
    q("nvuModeInfo").textContent = "NVU: " + modeStr + "  |  LUR: " + lurStr + "  |  GPS: " + (gpsLive ? t.gpsLive : "--") +
      (ovr ? "  |  " + t.ovrNote : "");
    var sbTxt = st.loaded && curLeg
      ? t.sbLoaded + " #" + (st.activeLeg + 1) + "/" + st.legs.length + " (" + curLeg.from + "->" + curLeg.to + ") | Auto: " + (st.autoAdvance ? "ON" : "OFF") +
        (ovr ? " | " + t.ovrNote : "")
      : t.sbIdle + " (" + st.legs.length + " " + t.legsUnit + ")";
    efb.setStatus(sbTxt, unsOn || ovr);
  }
  update();
  return {
    update: update,
    onResize: updateLegRange,
    destroy: function () {
      if (legScroll) {
        try { legScroll.destroy(); } catch (e) {}
        legScroll = null;
      }
    }
  };
}
