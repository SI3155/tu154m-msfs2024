// Tu-154M 3D EFB — VNAV Descent Profile & TOD Guidance application (GPL-3).
function tu154VnavApp(efb, host) {
  var t = efb.t().vnav;
  var FT_TO_M = 0.3048;
  var KT_TO_KMH = 1.852;
  if (!window.TU154_VNAV_STATE) {
    window.TU154_VNAV_STATE = {
      mode: "route",  // "route" | "manual"
      wptIdx: -1,
      tgtAltFt: 3000,
      distKm: 185,
      angleDeg: 3.0
    };
  }
  var st = window.TU154_VNAV_STATE;
  host.innerHTML =
    '<div class="w2k-cols">' +
      // Left Column: Target Constraint + SVG Profile Diagram
      '<div class="w2k-col" style="flex:1.02 1 0">' +
        '<div class="w2k-group">' +
          '<div class="w2k-group-title">' + t.grpTarget + '</div>' +
          '<div class="w2k-row">' +
            '<span class="ld-lbl">' + t.srcMode + '</span>' +
            '<div class="w2k-seg" id="vnModeSeg">' +
              '<div class="w2k-btn w2k-seg-item" style="height:30px;min-width:96px;font-size:13px" data-val="route" data-input-group="TU154_EFB">' + t.modeRoute + '</div>' +
              '<div class="w2k-btn w2k-seg-item" style="height:30px;min-width:96px;font-size:13px" data-val="manual" data-input-group="TU154_EFB">' + t.modeManual + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="w2k-row" id="vnWptRow">' +
            '<span class="ld-lbl">' + t.routeWpt + '</span>' +
            '<div class="ld-ctl">' +
              '<div class="w2k-btn ld-step" id="vnWptPrev" data-input-group="TU154_EFB">&lt;</div>' +
              '<div class="bevel-in ld-val wide" id="vnWptName" style="min-width:130px">--</div>' +
              '<div class="w2k-btn ld-step" id="vnWptNext" data-input-group="TU154_EFB">&gt;</div>' +
            '</div>' +
          '</div>' +
          '<div class="ld-row">' +
            '<span class="ld-lbl">' + t.tgtAlt + '</span>' +
            '<div class="ld-ctl">' +
              '<div class="w2k-btn ld-step" id="vnAltM" data-input-group="TU154_EFB">-</div>' +
              '<div class="bevel-in ld-val wide" id="vnAltV" data-input-group="TU154_EFB">3,000 ft</div>' +
              '<div class="w2k-btn ld-step" id="vnAltP" data-input-group="TU154_EFB">+</div>' +
            '</div>' +
          '</div>' +
          '<div class="ld-row">' +
            '<span class="ld-lbl">' + t.remDist + '</span>' +
            '<div class="ld-ctl">' +
              '<div class="w2k-btn ld-step" id="vnDistM" data-input-group="TU154_EFB">-</div>' +
              '<div class="bevel-in ld-val wide" id="vnDistV" data-input-group="TU154_EFB">185 km</div>' +
              '<div class="w2k-btn ld-step" id="vnDistP" data-input-group="TU154_EFB">+</div>' +
            '</div>' +
          '</div>' +
          '<div class="w2k-row" style="margin-top:4px">' +
            '<span class="ld-lbl">' + t.descAngle + '</span>' +
            '<div class="w2k-seg" id="vnAngSeg">' +
              '<div class="w2k-btn w2k-seg-item" style="height:30px;min-width:62px;font-size:13px" data-val="2.5" data-input-group="TU154_EFB">2.5°</div>' +
              '<div class="w2k-btn w2k-seg-item" style="height:30px;min-width:62px;font-size:13px" data-val="3.0" data-input-group="TU154_EFB">3.0°</div>' +
              '<div class="w2k-btn w2k-seg-item" style="height:30px;min-width:62px;font-size:13px" data-val="3.5" data-input-group="TU154_EFB">3.5°</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="w2k-group" style="flex:1 1 auto">' +
          '<div class="w2k-group-title">' + t.grpProfile + '</div>' +
          '<div class="bevel-in vn-svg-box" id="vnSvgBox"></div>' +
          '<div style="font-size:12px;color:var(--ink-muted);margin-top:6px">' + t.guidanceNote + '</div>' +
        '</div>' +
      '</div>' +
      // Right Column: Live Guidance Readout + Required Vertical Speed
      '<div class="w2k-col" style="flex:0.98 1 0">' +
        '<div class="w2k-group">' +
          '<div class="w2k-group-title">' + t.grpReqVs + '</div>' +
          '<div class="bevel-in vn-hero">' +
            '<div class="vn-hero-lbl">' + t.reqVsLbl + '</div>' +
            '<div class="vn-hero-big" id="vnReqMps">-0.0 m/s</div>' +
            '<div class="vn-hero-sub" id="vnReqFpm">-0 fpm  |  VAR-30</div>' +
          '</div>' +
          '<div class="vn-dev-bar-wrap">' +
            '<div class="ld-cg-hdr"><span>' + t.vdevLbl + '</span><span id="vnDevTxt">ON PATH</span></div>' +
            '<div class="bevel-in vn-dev-bar">' +
              '<div class="vn-dev-mid"></div>' +
              '<div class="vn-dev-pin" id="vnDevPin"></div>' +
            '</div>' +
            '<div class="ld-cg-scale"><span>-1000 m (' + t.below + ')</span><span>0 m</span><span>+1000 m (' + t.above + ')</span></div>' +
          '</div>' +
        '</div>' +
        '<div class="w2k-group" style="flex:1 1 auto">' +
          '<div class="w2k-group-title">' + t.grpLive + '</div>' +
          '<div class="bevel-in w2k-readout" style="flex:1 1 auto">' +
            '<div class="w2k-kv"><span class="k">' + t.kCurAlt + '</span><span class="v" id="vnCurAlt">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kTgtAlt + '</span><span class="v" id="vnTgtAltRo">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kDeltaH + '</span><span class="v" id="vnDeltaH">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kGs + '</span><span class="v" id="vnGs">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kTodDist + '</span><span class="v ok" id="vnTodDist">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kDistToTod + '</span><span class="v" id="vnToTod">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kFpa + '</span><span class="v" id="vnReqFpa">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kCurVs + '</span><span class="v" id="vnCurVs">--</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  function routeWpts() {
    var ofp = efb.getOfp();
    return (ofp && ofp.waypoints && ofp.waypoints.length) ? ofp.waypoints : [];
  }
  function gcDistKm(lat1, lon1, lat2, lon2) {
    var d = Math.PI / 180;
    var dLat = (lat2 - lat1) * d, dLon = (lon2 - lon1) * d;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * d) * Math.cos(lat2 * d) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function liveRouteDistKm(wpts, tgtIdx) {
    if (!wpts.length || tgtIdx <= 0) return st.distKm;
    var acLat = efb.getA("PLANE LATITUDE", "degrees");
    var acLon = efb.getA("PLANE LONGITUDE", "degrees");
    var nvu = window.TU154_NVU_STATE;
    var nextFixIdx = (nvu && nvu.loaded) ? Math.min(wpts.length - 1, nvu.activeLeg + 1) : 1;
    // If valid live aircraft coordinates exist, compute distance from aircraft -> next fix -> ... -> target fix
    if (Math.abs(acLat) > 0.01 || Math.abs(acLon) > 0.01) {
      if (tgtIdx <= nextFixIdx) {
        return Math.max(0.5, gcDistKm(acLat, acLon, wpts[tgtIdx].lat, wpts[tgtIdx].lon));
      }
      var sum = gcDistKm(acLat, acLon, wpts[nextFixIdx].lat, wpts[nextFixIdx].lon);
      for (var i = nextFixIdx + 1; i <= tgtIdx; i++) {
        sum += (wpts[i].legKm || gcDistKm(wpts[i - 1].lat, wpts[i - 1].lon, wpts[i].lat, wpts[i].lon));
      }
      return Math.max(0.5, sum);
    }
    // Fallback (static offline preview): sum remaining leg distances
    var rem = 0;
    for (var j = Math.max(1, nextFixIdx); j <= tgtIdx; j++) rem += (wpts[j].legKm || 0);
    return rem > 0 ? rem : st.distKm;
  }
  function findDefaultBodIdx(wpts) {
    if (!wpts.length) return -1;
    // Prefer an explicit FAF waypoint if the imported route includes an approach procedure
    for (var i = wpts.length - 1; i >= 1; i--) {
      if (wpts[i].isFaf) return i;
    }
    var ofp = efb.getOfp();
    if (ofp && ofp.approach && ofp.approach.length && wpts.length >= 2) {
      // Approach fixes loaded from MSFS EFB: pick FAF (typically 2nd-to-last approach fix before runway)
      var cand = wpts.length - 2;
      if (cand >= 1 && (wpts[wpts.length - 1].legKm || 99) <= 25) return cand;
    }
    // Otherwise target the destination airport itself at field elevation (3-deg line naturally gives ~3000 ft at 10 nm)
    return wpts.length - 1;
  }
  function syncRouteTarget() {
    var ofp = efb.getOfp();
    var wpts = routeWpts();
    if (!wpts.length) return;
    var key = ofp ? ((ofp.dep || "") + "|" + (ofp.arr || "") + "|" + wpts.length + "|" + (ofp.approachName || "")) : "";
    if (st.ofpKey !== key) {
      st.ofpKey = key;
      st.wptIdx = findDefaultBodIdx(wpts);
    } else if (st.wptIdx < 0 || st.wptIdx >= wpts.length) {
      st.wptIdx = findDefaultBodIdx(wpts);
    }
    var w = wpts[st.wptIdx];
    var alt = w.altFt || 0;
    if (alt <= 0 && st.wptIdx === wpts.length - 1 && ofp && ofp.arrElevFt > 0) alt = ofp.arrElevFt;
    st.tgtAltFt = Math.max(0, Math.round(alt));
    st.distKm = Math.round(liveRouteDistKm(wpts, st.wptIdx));
  }
  var modeBtns = q("vnModeSeg").querySelectorAll(".w2k-seg-item");
  for (var i = 0; i < modeBtns.length; i++) {
    (function (el) {
      efb.press(el, function () {
        st.mode = el.getAttribute("data-val");
        if (st.mode === "route") syncRouteTarget();
        update();
      });
    })(modeBtns[i]);
  }
  var angBtns = q("vnAngSeg").querySelectorAll(".w2k-seg-item");
  for (var j = 0; j < angBtns.length; j++) {
    (function (el) {
      efb.press(el, function () {
        st.angleDeg = Number(el.getAttribute("data-val")) || 3.0;
        update();
      });
    })(angBtns[j]);
  }
  efb.press(q("vnWptPrev"), function () {
    var wpts = routeWpts();
    if (!wpts.length) return;
    st.mode = "route";
    st.wptIdx = Math.max(1, (st.wptIdx < 0 ? wpts.length - 1 : st.wptIdx) - 1);
    syncRouteTarget();
    update();
  });
  efb.press(q("vnWptNext"), function () {
    var wpts = routeWpts();
    if (!wpts.length) return;
    st.mode = "route";
    st.wptIdx = Math.min(wpts.length - 1, (st.wptIdx < 0 ? wpts.length - 1 : st.wptIdx) + 1);
    syncRouteTarget();
    update();
  });
  efb.press(q("vnAltM"), function () { st.mode = "manual"; st.tgtAltFt = Math.max(0, st.tgtAltFt - 500); update(); });
  efb.press(q("vnAltP"), function () { st.mode = "manual"; st.tgtAltFt = Math.min(41000, st.tgtAltFt + 500); update(); });
  efb.press(q("vnAltV"), function () {
    efb.openKeypad(t.tgtAlt, String(st.tgtAltFt), function (s) {
      st.mode = "manual";
      st.tgtAltFt = Math.max(0, Math.min(41000, Number(s) || 0));
      update();
    });
  });
  efb.press(q("vnDistM"), function () { st.mode = "manual"; st.distKm = Math.max(5, st.distKm - 10); update(); });
  efb.press(q("vnDistP"), function () { st.mode = "manual"; st.distKm = Math.min(1500, st.distKm + 10); update(); });
  efb.press(q("vnDistV"), function () {
    efb.openKeypad(t.remDist, String(st.distKm), function (s) {
      st.mode = "manual";
      st.distKm = Math.max(1, Math.min(2000, Number(s) || 10));
      update();
    });
  });
  function drawProfileSvg(curAltM, tgtAltM, distKm, todDistKm, idealAltM) {
    var W = 408, H = 192;
    var maxAlt = Math.max(curAltM, tgtAltM, 2000) * 1.15;
    var maxDist = Math.max(distKm, todDistKm, 40) * 1.12;
    function xOf(remKm) { return 36 + (1 - remKm / maxDist) * (W - 58); }
    function yOf(altM) { return (H - 26) - (altM / maxAlt) * (H - 46); }
    var xAc = xOf(distKm), yAc = yOf(curAltM);
    var xTod = xOf(todDistKm), yTod = yOf(curAltM);
    var xTgt = xOf(0), yTgt = yOf(tgtAltM);
    var yIdeal = yOf(idealAltM);
    var svg =
      '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:100%;display:block">' +
      '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#0d1614"/>' +
      '<line x1="36" y1="' + (H - 26) + '" x2="' + (W - 14) + '" y2="' + (H - 26) + '" stroke="#38544b" stroke-width="1"/>' +
      '<line x1="36" y1="16" x2="36" y2="' + (H - 26) + '" stroke="#38544b" stroke-width="1"/>' +
      // Ideal descent line from TOD to Target
      '<line x1="' + xTod.toFixed(1) + '" y1="' + yTod.toFixed(1) + '" x2="' + xTgt.toFixed(1) + '" y2="' + yTgt.toFixed(1) + '" stroke="#28c74a" stroke-width="2" stroke-dasharray="6,4"/>' +
      // Cruise segment before TOD (if aircraft is before TOD)
      (distKm > todDistKm ? '<line x1="' + xAc.toFixed(1) + '" y1="' + yAc.toFixed(1) + '" x2="' + xTod.toFixed(1) + '" y2="' + yTod.toFixed(1) + '" stroke="#58b8ff" stroke-width="2"/>' : '') +
      // Direct line from aircraft to target
      '<line x1="' + xAc.toFixed(1) + '" y1="' + yAc.toFixed(1) + '" x2="' + xTgt.toFixed(1) + '" y2="' + yTgt.toFixed(1) + '" stroke="#e6a019" stroke-width="1.5" opacity="0.8"/>' +
      // TOD marker
      '<circle cx="' + xTod.toFixed(1) + '" cy="' + yTod.toFixed(1) + '" r="4.5" fill="#ffbf24" stroke="#000"/>' +
      '<text x="' + (xTod - 12).toFixed(1) + '" y="' + (yTod - 9).toFixed(1) + '" fill="#ffbf24" font-size="11" font-family="Consolas,monospace" font-weight="700">TOD</text>' +
      // Target marker
      '<rect x="' + (xTgt - 4).toFixed(1) + '" y="' + (yTgt - 4).toFixed(1) + '" width="8" height="8" fill="#28c74a" stroke="#000"/>' +
      '<text x="' + (xTgt - 32).toFixed(1) + '" y="' + (yTgt - 9).toFixed(1) + '" fill="#7de09b" font-size="11" font-family="Consolas,monospace">BOD</text>' +
      // Aircraft marker
      '<polygon points="' + (xAc - 7).toFixed(1) + ',' + (yAc - 4).toFixed(1) + ' ' + (xAc + 7).toFixed(1) + ',' + yAc.toFixed(1) + ' ' + (xAc - 7).toFixed(1) + ',' + (yAc + 4).toFixed(1) + '" fill="#ffffff" stroke="#000"/>' +
      // Ideal point on path at current distance
      '<circle cx="' + xAc.toFixed(1) + '" cy="' + yIdeal.toFixed(1) + '" r="3" fill="#28c74a"/>' +
      // Axis captions
      '<text x="42" y="' + (H - 8) + '" fill="#7ea094" font-size="11" font-family="Consolas,monospace">' + Math.round(distKm) + ' km</text>' +
      '<text x="' + (W - 58) + '" y="' + (H - 8) + '" fill="#7ea094" font-size="11" font-family="Consolas,monospace">0 km</text>' +
      '<text x="4" y="24" fill="#7ea094" font-size="10" font-family="Consolas,monospace">' + Math.round(maxAlt / 1000) + 'k</text>' +
      '</svg>';
    q("vnSvgBox").innerHTML = svg;
  }
  if (st.mode === "route" && routeWpts().length) syncRouteTarget();
  function update() {
    for (var i = 0; i < modeBtns.length; i++) modeBtns[i].classList.toggle("on", modeBtns[i].getAttribute("data-val") === st.mode);
    for (var j = 0; j < angBtns.length; j++) angBtns[j].classList.toggle("on", Number(angBtns[j].getAttribute("data-val")) === st.angleDeg);
    var wpts = routeWpts();
    var wName = "--";
    if (st.mode === "route" && wpts.length) {
      var ofp = efb.getOfp();
      var key = ofp ? ((ofp.dep || "") + "|" + (ofp.arr || "") + "|" + wpts.length + "|" + (ofp.approachName || "")) : "";
      if (st.ofpKey !== key) syncRouteTarget();
      if (st.wptIdx < 0 || st.wptIdx >= wpts.length) st.wptIdx = findDefaultBodIdx(wpts);
      var sel = wpts[st.wptIdx];
      wName = sel.ident + (sel.isFaf ? " [FAF]" : "") + " (#" + (st.wptIdx + 1) + ")";
      st.distKm = Math.round(liveRouteDistKm(wpts, st.wptIdx));
    } else {
      wName = t.modeManual;
    }
    q("vnWptName").textContent = wName;
    q("vnAltV").textContent = efb.fmtNum(st.tgtAltFt) + " ft";
    q("vnDistV").textContent = Math.round(st.distKm) + " km";
    var curAltFt = efb.getA("INDICATED ALTITUDE", "feet");
    var gsKt = efb.getA("GROUND VELOCITY", "knots");
    var curVsFpm = efb.getA("VERTICAL SPEED", "feet per minute");
    var curAltM = curAltFt * FT_TO_M;
    var tgtAltM = st.tgtAltFt * FT_TO_M;
    var deltaM = Math.max(0, curAltM - tgtAltM);
    var deltaFt = Math.max(0, curAltFt - st.tgtAltFt);
    var tanAng = Math.tan(st.angleDeg * Math.PI / 180);
    var todDistKm = deltaM > 0 ? (deltaM / 1000) / tanAng : 0;
    var distToTodKm = st.distKm - todDistKm;
    // Ideal altitude on target descent angle at current distance
    var idealAltM = Math.min(curAltM, tgtAltM + st.distKm * 1000 * tanAng);
    var vdevM = curAltM - (tgtAltM + st.distKm * 1000 * tanAng);
    var vdevFt = vdevM / FT_TO_M;
    // Required descent rate to meet target exactly from current position
    var gsMps = Math.max(50, gsKt * 0.514444);
    var reqFpaRad = st.distKm > 0.2 ? Math.atan2(deltaM, st.distKm * 1000) : 0;
    var reqFpaDeg = reqFpaRad * 180 / Math.PI;
    var reqMps = deltaM > 0 ? -(gsMps * Math.tan(reqFpaRad)) : 0;
    var reqFpm = reqMps * 196.8504;
    q("vnReqMps").textContent = reqMps.toFixed(1) + " m/s";
    q("vnReqFpm").textContent = efb.fmtNum(Math.round(reqFpm)) + " fpm  |  " + t.varHint;
    // Before TOD (>30 km prior), show "BEFORE TOD" cleanly instead of extrapolating a 3-deg line to space
    var beforeTodFar = distToTodKm > 30;
    var devStr = beforeTodFar
      ? (t.inPrefix + " " + distToTodKm.toFixed(0) + " km")
      : (Math.abs(vdevM) < 30 ? t.onPath : ((vdevM > 0 ? "+" : "") + Math.round(vdevM) + " m (" + (vdevFt > 0 ? "+" : "") + Math.round(vdevFt) + " ft)"));
    q("vnDevTxt").textContent = devStr;
    q("vnDevTxt").style.color = (!beforeTodFar && vdevM > 120) ? "var(--led-warn)" : "var(--ink)";
    var pinPct = beforeTodFar ? 50 : Math.max(4, Math.min(96, 50 + (vdevM / 1000) * 46));
    var pin = q("vnDevPin");
    pin.style.left = pinPct.toFixed(1) + "%";
    pin.classList.toggle("bad", !beforeTodFar && vdevM > 200);
    q("vnCurAlt").textContent = Math.round(curAltM) + " m / " + efb.fmtNum(Math.round(curAltFt)) + " ft";
    q("vnTgtAltRo").textContent = Math.round(tgtAltM) + " m / " + efb.fmtNum(Math.round(st.tgtAltFt)) + " ft";
    q("vnDeltaH").textContent = "-" + Math.round(deltaM) + " m / -" + efb.fmtNum(Math.round(deltaFt)) + " ft";
    q("vnGs").textContent = Math.round(gsKt * KT_TO_KMH) + " km/h / " + Math.round(gsKt) + " kt";
    q("vnTodDist").textContent = todDistKm.toFixed(1) + " km / " + (todDistKm / 1.852).toFixed(1) + " nm";
    q("vnToTod").textContent = distToTodKm >= 0
      ? t.inPrefix + " " + distToTodKm.toFixed(1) + " km (" + (distToTodKm / 1.852).toFixed(1) + " nm)"
      : t.pastTod + " " + Math.abs(distToTodKm).toFixed(1) + " km";
    q("vnToTod").className = "v " + (distToTodKm < 0 ? "warn" : "ok");
    q("vnReqFpa").textContent = "-" + reqFpaDeg.toFixed(2) + "°";
    q("vnCurVs").textContent = (curVsFpm / 196.8504).toFixed(1) + " m/s / " + Math.round(curVsFpm) + " fpm";
    drawProfileSvg(curAltM, tgtAltM, st.distKm, todDistKm, idealAltM);
    var sb = t.sbPrefix + " " + wName + " | TOD " + todDistKm.toFixed(0) + " km | Req " + reqMps.toFixed(1) + " m/s";
    efb.setStatus(sb, distToTodKm < 0 && vdevM > 150);
  }
  update();
  return { update: update };
}
