// Tu-154M 3D EFB — Flight Plan, SimBrief OFP & Weather (METAR/TAF) application (GPL-3).
function tu154BuildMsfsOfp(data, meta) {
  function gcKm(a, b) {
    var d = Math.PI / 180;
    var dLat = (b.lat - a.lat) * d, dLon = (b.lon - a.lon) * d;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * d) * Math.cos(b.lat * d) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h))));
  }
  var fixes = (data && data.fixes) ? data.fixes : [];
  var rawCrzFt = (data && data.cruiseFt > 0) ? data.cruiseFt : (meta && meta.cruiseFt > 0 ? meta.cruiseFt : 0);
  var crzFl = rawCrzFt > 0 ? Math.round(rawCrzFt / 100) : 340;
  var depElevFt = (data && typeof data.depElevFt === "number") ? Math.round(data.depElevFt) : ((meta && meta.depElevFt) ? Math.round(meta.depElevFt) : 0);
  var destElevFt = (data && typeof data.destElevFt === "number") ? Math.round(data.destElevFt) : ((meta && meta.destElevFt) ? Math.round(meta.destElevFt) : 0);
  var wpts = [];
  var totKm = 0;
  for (var i = 0; i < fixes.length; i++) {
    var f = fixes[i];
    var legKm = i > 0 ? gcKm(fixes[i - 1], f) : 0;
    totKm += legKm;
    var altFt;
    if (typeof f.altFt === "number" && isFinite(f.altFt) && (f.altFt > 0 || f.phase === "dep" || f.phase === "dest")) {
      altFt = Math.round(f.altFt);
    } else if (i === 0 || f.phase === "dep") {
      altFt = depElevFt;
    } else if (i === fixes.length - 1 || f.phase === "dest") {
      altFt = destElevFt;
    } else {
      altFt = crzFl * 100;
    }
    wpts.push({
      ident: f.ident || ("WPT" + (i + 1)),
      lat: Number(f.lat),
      lon: Number(f.lon),
      altFt: altFt,
      legKm: legKm,
      isFaf: !!f.isFaf,
      isIaf: !!f.isIaf,
      isIf: !!f.isIf,
      isMap: !!f.isMap,
      phase: f.phase || "enr"
    });
  }
  var routeParts = [];
  for (var j = 0; j < wpts.length; j++) routeParts.push(wpts[j].ident);
  return {
    source: "MSFS EFB",
    callsign: "TU154",
    dep: (data && data.dep) || (wpts.length ? wpts[0].ident : "----"),
    depName: (data && data.depName) || "",
    depElevFt: depElevFt,
    depMagVar: 0,
    arr: (data && data.dest) || (wpts.length ? wpts[wpts.length - 1].ident : "----"),
    arrName: (data && data.destName) || "",
    arrElevFt: destElevFt,
    altn: "",
    cruiseFl: crzFl,
    distNm: Math.round(totKm / 1.852),
    blockFuelKg: 0,
    paxCount: 0,
    cargoKg: 0,
    zfwKg: 0,
    approach: (data && data.approach) ? data.approach : [],
    approachName: (data && data.approachName) || "",
    fafIdent: (data && data.fafIdent) || "",
    fafAltFt: (data && typeof data.fafAltFt === "number") ? data.fafAltFt : null,
    route: routeParts.join(" "),
    depMetar: "SIM METAR",
    depTaf: "--",
    arrMetar: "SIM METAR",
    arrTaf: "--",
    waypoints: wpts
  };
}
window.TU154_BUILD_MSFS_OFP = tu154BuildMsfsOfp;
function tu154FlightApp(efb, host) {
  var t = efb.t().flight;
  var wxSrc = "ofp";  // "sim" | "ofp"
  var sbBusy = false;
  var lastWptKey = null;
  var lastRouteId = "";
  var wptCount = 0;
  var wptScroll = null;
  var wxScroll = null;
  var SVG_UP = '<svg viewBox="0 0 10 8" width="10" height="8"><path d="M5 1 L9 7 L1 7 Z" fill="currentColor"/></svg>';
  var SVG_DN = '<svg viewBox="0 0 10 8" width="10" height="8"><path d="M1 1 L9 1 L5 7 Z" fill="currentColor"/></svg>';
  host.innerHTML =
    '<div class="flt-top-bar">' +
      '<div class="w2k-btn flt-act-btn" id="fltImportSb" data-input-group="TU154_EFB">' + t.btnImportSb + '</div>' +
      '<div class="w2k-btn flt-act-btn" id="fltImportMsfs" data-input-group="TU154_EFB">' + t.btnImportMsfs + '</div>' +
      '<div class="w2k-btn flt-act-btn" id="fltSendLoad" data-input-group="TU154_EFB">' + t.btnSendLoad + '</div>' +
      '<div class="w2k-btn flt-act-btn" id="fltOpenNvu" data-input-group="TU154_EFB">' + t.btnOpenNvu + '</div>' +
      '<div class="bevel-in flt-id-chip" id="fltSbChip" data-input-group="TU154_EFB">SB: --</div>' +
    '</div>' +
    '<div class="flt-banner hidden" id="fltMsfsBanner">' +
      '<span id="fltBannerTxt"></span>' +
      '<div style="display:flex">' +
        '<div class="w2k-btn flt-sm-btn" id="fltAcceptMsfs" data-input-group="TU154_EFB">' + t.btnAccept + '</div>' +
        '<div class="w2k-btn flt-sm-btn" id="fltIgnoreMsfs" data-input-group="TU154_EFB" style="margin-left:6px">' + t.btnIgnore + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="w2k-cols" style="margin-top:4px">' +
      // Left Column: OFP Summary & Waypoint List
      '<div class="w2k-col" style="flex:1.05 1 0;min-height:0">' +
        '<div class="w2k-group">' +
          '<div class="w2k-group-title">' + t.grpOfp + '</div>' +
          '<div class="bevel-in w2k-readout flt-sum">' +
            '<div class="w2k-kv"><span class="k">' + t.kRoute + '</span><span class="v ok" id="fltRoute">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kFlight + '</span><span class="v" id="fltCall">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kCruise + '</span><span class="v" id="fltCrz">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kDist + '</span><span class="v" id="fltDist">--</span></div>' +
            '<div class="w2k-kv"><span class="k">' + t.kFuelPax + '</span><span class="v" id="fltFuelPax">--</span></div>' +
          '</div>' +
        '</div>' +
        '<div class="w2k-group" style="flex:1 1 0;min-height:0">' +
          '<div class="w2k-group-title">' + t.grpWpts + '</div>' +
          '<div class="bevel-in flt-tbl-wrap">' +
            '<div class="flt-tbl-hdr">' +
              '<span style="width:36px">#</span>' +
              '<span style="width:84px">' + t.colIdent + '</span>' +
              '<span style="flex:1 1 auto">' + t.colCoord + '</span>' +
              '<span style="width:68px;text-align:right">' + t.colAlt + '</span>' +
              '<span style="width:64px;text-align:right">' + t.colLeg + '</span>' +
            '</div>' +
            '<div class="flt-tbl-body" id="fltWptBody" data-input-group="TU154_EFB"></div>' +
          '</div>' +
          '<div class="w2k-scroll-bar">' +
            '<span class="w2k-scroll-info" id="fltWptInfo">0 WPT</span>' +
            '<div class="w2k-scroll-ctl">' +
              '<div class="w2k-btn w2k-scroll-btn" id="fltWptUp" data-input-group="TU154_EFB">' + SVG_UP + '</div>' +
              '<div class="w2k-btn w2k-scroll-btn" id="fltWptDn" data-input-group="TU154_EFB">' + SVG_DN + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      // Right Column: Departure & Destination METAR / TAF
      '<div class="w2k-col" style="flex:0.95 1 0;min-height:0">' +
        '<div class="w2k-group" style="flex:1 1 0;min-height:0">' +
          '<div class="w2k-group-title">' + t.grpWx + '</div>' +
          '<div class="flt-wx-top">' +
            '<span class="ld-lbl">' + t.wxSource + '</span>' +
            '<div class="w2k-seg" id="fltWxSeg">' +
              '<div class="w2k-btn w2k-seg-item" style="height:28px;min-width:64px;font-size:13px" data-val="sim" data-input-group="TU154_EFB">SIM</div>' +
              '<div class="w2k-btn w2k-seg-item" style="height:28px;min-width:64px;font-size:13px" data-val="ofp" data-input-group="TU154_EFB">OFP</div>' +
            '</div>' +
          '</div>' +
          '<div class="flt-wx-scroll" id="fltWxScroll" data-input-group="TU154_EFB">' +
            '<div class="flt-wx-card">' +
              '<div class="flt-wx-hdr"><span id="fltDepIcao">DEP</span><span class="flt-wx-tag">METAR</span></div>' +
              '<div class="bevel-in flt-wx-txt" id="fltDepMetar">--</div>' +
              '<div class="flt-wx-hdr" style="margin-top:6px"><span id="fltDepTafLbl">TAF</span></div>' +
              '<div class="bevel-in flt-wx-txt sm" id="fltDepTaf">--</div>' +
            '</div>' +
            '<div class="flt-wx-card" style="margin-top:10px">' +
              '<div class="flt-wx-hdr"><span id="fltArrIcao">ARR</span><span class="flt-wx-tag">METAR</span></div>' +
              '<div class="bevel-in flt-wx-txt" id="fltArrMetar">--</div>' +
              '<div class="flt-wx-hdr" style="margin-top:6px"><span id="fltArrTafLbl">TAF</span></div>' +
              '<div class="bevel-in flt-wx-txt sm" id="fltArrTaf">--</div>' +
            '</div>' +
            '<div class="flt-wx-card" style="margin-top:10px">' +
              '<div class="flt-wx-hdr"><span>' + t.routeStr + '</span></div>' +
              '<div class="bevel-in flt-wx-txt sm" id="fltRouteStr">--</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  function fmtCoord(lat, lon) {
    var ns = lat >= 0 ? "N" : "S";
    var ew = lon >= 0 ? "E" : "W";
    return ns + Math.abs(lat).toFixed(2) + " " + ew + Math.abs(lon).toFixed(2);
  }
  function parseSimBriefJson(j) {
    var orig = j.origin || {};
    var dest = j.destination || {};
    var altn = j.alternate || {};
    var gen = j.general || {};
    var fuel = j.fuel || {};
    var weights = j.weights || {};
    var fixes = (j.navlog && j.navlog.fix) ? j.navlog.fix : [];
    var wpts = [];
    if (orig.icao_code && orig.pos_lat && orig.pos_long) {
      wpts.push({
        ident: orig.icao_code,
        lat: Number(orig.pos_lat),
        lon: Number(orig.pos_long),
        altFt: Number(orig.elevation) || 0,
        legKm: 0
      });
    }
    for (var i = 0; i < fixes.length; i++) {
      var f = fixes[i];
      if (!f || !f.ident || f.type === "ltlg") continue;
      if (f.ident === "TOC" || f.ident === "TOD") continue;
      var lat = Number(f.pos_lat), lon = Number(f.pos_long);
      if (isNaN(lat) || isNaN(lon)) continue;
      wpts.push({
        ident: String(f.ident),
        lat: lat,
        lon: lon,
        altFt: Number(f.altitude_feet) || 0,
        legKm: Math.round((Number(f.distance) || 0) * 1.852)
      });
    }
    if (dest.icao_code && dest.pos_lat && dest.pos_long) {
      var last = wpts.length ? wpts[wpts.length - 1] : null;
      if (!last || last.ident !== dest.icao_code) {
        wpts.push({
          ident: dest.icao_code,
          lat: Number(dest.pos_lat),
          lon: Number(dest.pos_long),
          altFt: Number(dest.elevation) || 0,
          legKm: 0
        });
      }
    }
    var toKg = (j.params && j.params.units === "lbs") ? 0.45359237 : 1;
    return {
      source: "SimBrief",
      callsign: (gen.icao_airline || "") + (gen.flight_number || "") || "AFL154",
      dep: orig.icao_code || "----",
      depName: orig.name || "",
      depElevFt: Number(orig.elevation) || 0,
      depMagVar: Number(orig.magvar) || 0,
      arr: dest.icao_code || "----",
      arrName: dest.name || "",
      arrElevFt: Number(dest.elevation) || 0,
      depTransAltFt: Number(orig.trans_alt) || 0,
      arrTransLevelFt: Number(dest.trans_level) || 0,
      altn: altn.icao_code || "----",
      cruiseFl: Math.round((Number(gen.initial_altitude) || 34000) / 100),
      distNm: Number(gen.air_distance) || Number(gen.gc_distance) || 0,
      blockFuelKg: Math.round((Number(fuel.plan_ramp) || 0) * toKg),
      paxCount: Number(weights.pax_count) || 0,
      cargoKg: Math.round((Number(weights.cargo) || 0) * toKg),
      zfwKg: Math.round((Number(weights.est_zfw) || 0) * toKg),
      route: gen.route || "",
      depMetar: orig.metar || "NO METAR",
      depTaf: orig.taf || "NO TAF",
      arrMetar: dest.metar || "NO METAR",
      arrTaf: dest.taf || "NO TAF",
      waypoints: wpts
    };
  }
  function editSimBriefId(afterSave) {
    var st = efb.t().settings;
    efb.openTextKeyboard(st.kpSimbrief, efb.simbriefId, 24, function (val) {
      efb.setSimbriefId(val);
      update();
      if (afterSave && efb.simbriefId) afterSave();
    });
  }
  function importSimBrief() {
    var id = String(efb.simbriefId || "").trim();
    if (!id) {
      editSimBriefId(function () { importSimBrief(); });
      return;
    }
    var param = /^[0-9]+$/.test(id) ? ("userid=" + encodeURIComponent(id)) : ("username=" + encodeURIComponent(id));
    var url = "https://www.simbrief.com/api/xml.fetcher.php?" + param + "&json=1";
    if (typeof XMLHttpRequest === "function") {
      if (sbBusy) return;
      sbBusy = true;
      efb.toast(t.toastFetching);
      var xhr = new XMLHttpRequest();
      xhr.open("GET", url, true);
      xhr.timeout = 25000;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        sbBusy = false;
        if (xhr.status !== 200) {
          efb.toast(t.toastFetchFail + " (HTTP " + xhr.status + ")");
          return;
        }
        var j = null;
        try { j = JSON.parse(xhr.responseText); } catch (e) { efb.toast(t.toastFetchFail); return; }
        var ofp = parseSimBriefJson(j);
        efb.setOfp(ofp);
        efb.toast(t.toastImported + " " + ofp.dep + "-" + ofp.arr);
        update();
      };
      xhr.onerror = function () { sbBusy = false; efb.toast(t.toastFetchFail); };
      xhr.ontimeout = function () { sbBusy = false; efb.toast(t.toastFetchFail); };
      try { xhr.send(); } catch (e) { sbBusy = false; efb.toast(t.toastFetchFail); }
      return;
    }
    if (typeof fetch !== "function") {
      efb.toast(t.toastOffline);
      return;
    }
    efb.toast(t.toastFetching);
    fetch(url).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      var ofp = parseSimBriefJson(j);
      efb.setOfp(ofp);
      efb.toast(t.toastImported + " " + ofp.dep + "-" + ofp.arr);
      update();
    }).catch(function () {
      efb.toast(t.toastFetchFail);
    });
  }
  function sendToLoad() {
    var ofp = efb.getOfp();
    if (!ofp) { efb.toast(t.toastNoOfp); return; }
    // Distribute passengers across 5 Felis zones proportionally (max 166)
    var pax = Math.max(0, Math.min(166, Math.round(ofp.paxCount || 0)));
    var caps = [18, 44, 48, 42, 14];
    var keys = ["TU_payload_zone_1", "TU_payload_zone_2", "TU_payload_zone_4", "TU_payload_zone_5", "TU_payload_zone_6"];
    var rem = pax;
    for (var i = 0; i < caps.length; i++) {
      var take = i === caps.length - 1 ? Math.min(caps[i], rem) : Math.min(caps[i], Math.round((pax * caps[i]) / 166));
      efb.setL(keys[i], take);
      rem = Math.max(0, rem - take);
    }
    var cTot = Math.max(0, Math.min(23300, Math.round(ofp.cargoKg || 0)));
    var c1 = Math.min(12900, Math.round(cTot * 0.55));
    var c2 = Math.min(10400, cTot - c1);
    efb.setL("TU_payload_cargo_1", c1);
    efb.setL("TU_payload_cargo_2", c2);
    // Distribute block fuel across 6 tanks (1 -> 2L/2R -> 3L/3R -> 4)
    var f = Math.max(0, Math.min(39750, Math.round(ofp.blockFuelKg || 0)));
    var t1 = Math.min(3300, f); f -= t1;
    var t2 = Math.min(9500, Math.floor(f / 2)); f -= t2 * 2;
    var t3 = Math.min(5405, Math.floor(f / 2)); f -= t3 * 2;
    var t4 = Math.min(6595, f);
    efb.setL("TU_payload_tank_1", t1);
    efb.setL("TU_payload_tank_2L", t2);
    efb.setL("TU_payload_tank_2R", t2);
    efb.setL("TU_payload_tank_3L", t3);
    efb.setL("TU_payload_tank_3R", t3);
    efb.setL("TU_payload_tank_4", t4);
    efb.toast(t.toastSentLoad);
  }
  function importMsfsEfb() {
    if (window.TU154Nav && window.TU154Nav.plannedFixes && typeof RegisterViewListener === "function") {
      efb.toast(t.toastFetchingMsfs);
      window.TU154Nav.plannedFixes().then(function (data) {
        if (!data || !data.fixes || data.fixes.length < 2) {
          if (window.TU154_MSFS_PLAN) {
            efb.setOfp(window.TU154_MSFS_PLAN);
            window.TU154_MSFS_BANNER_DISMISSED = true;
            efb.toast(t.toastMsfsAccepted);
            update();
            return;
          }
          efb.toast(t.toastNoMsfsPlan);
          return;
        }
        var ofp = tu154BuildMsfsOfp(data, null);
        efb.setOfp(ofp);
        window.TU154_MSFS_PLAN = ofp;
        window.TU154_MSFS_BANNER_DISMISSED = true;
        efb.toast(t.toastMsfsAccepted + ": " + ofp.dep + "-" + ofp.arr + (ofp.approachName ? " (" + ofp.approachName + ")" : ""));
        update();
      }).catch(function () {
        if (window.TU154_MSFS_PLAN) {
          efb.setOfp(window.TU154_MSFS_PLAN);
          window.TU154_MSFS_BANNER_DISMISSED = true;
          efb.toast(t.toastMsfsAccepted);
          update();
          return;
        }
        efb.toast(t.toastNoMsfsPlan);
      });
      return;
    }
    if (window.TU154_MSFS_PLAN) {
      efb.setOfp(window.TU154_MSFS_PLAN);
      window.TU154_MSFS_BANNER_DISMISSED = true;
      efb.toast(t.toastMsfsAccepted);
      update();
      return;
    }
    if (typeof RegisterViewListener === "function" && typeof Coherent !== "undefined") {
      efb.toast(t.toastFetchingMsfs);
      try {
        RegisterViewListener("JS_LISTENER_PLANNEDROUTE", function () {
          Coherent.call("GET_EFB_ROUTE").then(function (r) {
            if (!r || !r.enroute) { efb.toast(t.toastNoMsfsPlan); return; }
            var fixes = [];
            for (var i = 0; i < r.enroute.length; i++) {
              var lg = r.enroute[i];
              if (lg && lg.hasLatLon) fixes.push({ ident: lg.name || ("LL" + (i + 1)), lat: lg.lat, lon: lg.lon });
            }
            if (fixes.length < 2) { efb.toast(t.toastNoMsfsPlan); return; }
            var ofp = tu154BuildMsfsOfp({
              fixes: fixes,
              dep: r.departureAirport && r.departureAirport.ident ? r.departureAirport.ident : "",
              dest: r.destinationAirport && r.destinationAirport.ident ? r.destinationAirport.ident : ""
            }, null);
            efb.setOfp(ofp);
            efb.toast(t.toastMsfsAccepted + ": " + ofp.dep + "-" + ofp.arr);
            update();
          }).catch(function () { efb.toast(t.toastNoMsfsPlan); });
        });
      } catch (e) {
        efb.toast(t.toastNoMsfsPlan);
      }
      return;
    }
    efb.toast(t.toastNoMsfsPlan);
  }
  efb.press(q("fltSbChip"), function () { editSimBriefId(); });
  efb.press(q("fltImportSb"), importSimBrief);
  efb.press(q("fltImportMsfs"), importMsfsEfb);
  efb.press(q("fltSendLoad"), sendToLoad);
  efb.press(q("fltOpenNvu"), function () { efb.openApp("nvu"); });
  var wxBtns = q("fltWxSeg").querySelectorAll(".w2k-seg-item");
  for (var i = 0; i < wxBtns.length; i++) {
    (function (el) {
      efb.press(el, function () {
        wxSrc = el.getAttribute("data-val");
        update();
      });
    })(wxBtns[i]);
  }
  efb.press(q("fltAcceptMsfs"), function () {
    if (window.TU154_MSFS_PLAN) {
      efb.setOfp(window.TU154_MSFS_PLAN);
      window.TU154_MSFS_BANNER_DISMISSED = true;
      efb.toast(t.toastMsfsAccepted);
      update();
    }
  });
  efb.press(q("fltIgnoreMsfs"), function () {
    window.TU154_MSFS_BANNER_DISMISSED = true;
    update();
  });
  function updateWptScrollInfo() {
    var info = q("fltWptInfo");
    var body = q("fltWptBody");
    if (!info || !body) return;
    if (!wptCount) {
      info.textContent = "0 WPT";
      return;
    }
    var maxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
    if (maxScroll <= 4) {
      info.textContent = wptCount + " WPT";
    } else {
      var pct = Math.round((body.scrollTop / maxScroll) * 100);
      info.textContent = wptCount + " WPT (" + pct + "%)";
    }
  }
  wptScroll = efb.bindScrollList(q("fltWptBody"), { onScroll: updateWptScrollInfo });
  wxScroll = efb.bindScrollList(q("fltWxScroll"));
  efb.press(q("fltWptUp"), function () { if (wptScroll) wptScroll.scrollBy(-180); });
  efb.press(q("fltWptDn"), function () { if (wptScroll) wptScroll.scrollBy(180); });
  function update() {
    q("fltSbChip").textContent = "SB: " + (efb.simbriefId || "--");
    for (var j = 0; j < wxBtns.length; j++) {
      wxBtns[j].classList.toggle("on", wxBtns[j].getAttribute("data-val") === wxSrc);
    }
    var msfsPlan = window.TU154_MSFS_PLAN;
    var ban = q("fltMsfsBanner");
    if (msfsPlan && !window.TU154_MSFS_BANNER_DISMISSED) {
      q("fltBannerTxt").textContent = t.msfsPlanAvail + ": " + msfsPlan.dep + " -> " + msfsPlan.arr + (msfsPlan.approachName ? " [" + msfsPlan.approachName + "]" : "") + " (" + msfsPlan.waypoints.length + " WPT)";
      ban.classList.remove("hidden");
    } else {
      ban.classList.add("hidden");
    }
    var ofp = efb.getOfp();
    var wptBody = q("fltWptBody");
    if (!ofp) {
      q("fltRoute").textContent = t.noPlan;
      q("fltCall").textContent = "--";
      q("fltCrz").textContent = "--";
      q("fltDist").textContent = "--";
      q("fltFuelPax").textContent = "--";
      wptCount = 0;
      if (lastWptKey !== "EMPTY") {
        lastWptKey = "EMPTY";
        lastRouteId = "";
        wptBody.innerHTML = '<div style="padding:14px;color:var(--ink-muted)">' + t.noPlanHint + '</div>';
      }
      updateWptScrollInfo();
      efb.setStatus(t.noPlan, false);
      return;
    }
    var distKm = Math.round((ofp.distNm || 0) * 1.852);
    q("fltRoute").textContent = ofp.dep + " -> " + ofp.arr + (ofp.altn ? "  (ALTN " + ofp.altn + ")" : "");
    q("fltCall").textContent = ofp.callsign + "  [" + ofp.source + "]";
    q("fltCrz").textContent = "FL" + ofp.cruiseFl + " (" + Math.round(ofp.cruiseFl * 30.48) + " m)";
    q("fltDist").textContent = efb.fmtNum(distKm) + " km / " + efb.fmtNum(ofp.distNm) + " nm";
    q("fltFuelPax").textContent = efb.fmtNum(ofp.blockFuelKg) + " kg  |  " + ofp.paxCount + " PAX";
    var wpts = ofp.waypoints || [];
    wptCount = wpts.length;
    var routeId = (ofp.dep || "") + "-" + (ofp.arr || "") + "-" + (ofp.source || "");
    var keyParts = [routeId, wpts.length];
    for (var kp = 0; kp < wpts.length; kp++) {
      var kw = wpts[kp];
      keyParts.push(kw.ident + ":" + Math.round(kw.altFt || 0) + ":" + (kw.legKm || 0));
    }
    var wptKey = keyParts.join("|");
    if (wptKey !== lastWptKey) {
      var prevTop = routeId === lastRouteId ? wptBody.scrollTop : 0;
      lastWptKey = wptKey;
      lastRouteId = routeId;
      var rowsHtml = "";
      for (var k = 0; k < wpts.length; k++) {
        var w = wpts[k];
        var altStr = w.altFt >= 10000 ? "FL" + Math.round(w.altFt / 100) : Math.round(w.altFt) + "ft";
        var idLabel = w.ident + (w.isFaf ? " *" : "");
        rowsHtml +=
          '<div class="flt-tbl-row">' +
            '<span style="width:36px;opacity:0.75">' + (k + 1 < 10 ? "0" + (k + 1) : (k + 1)) + '</span>' +
            '<span style="width:84px;font-weight:700">' + idLabel + '</span>' +
            '<span style="flex:1 1 auto">' + fmtCoord(w.lat, w.lon) + '</span>' +
            '<span style="width:68px;text-align:right">' + altStr + '</span>' +
            '<span style="width:64px;text-align:right">' + (w.legKm ? w.legKm + "k" : "--") + '</span>' +
          '</div>';
      }
      wptBody.innerHTML = rowsHtml;
      wptBody.scrollTop = prevTop;
    }
    updateWptScrollInfo();
    q("fltDepIcao").textContent = ofp.dep + (ofp.depName ? " - " + ofp.depName : "");
    q("fltArrIcao").textContent = ofp.arr + (ofp.arrName ? " - " + ofp.arrName : "");
    q("fltDepMetar").textContent = (wxSrc === "sim" && ofp.simDepMetar) ? ofp.simDepMetar : (ofp.depMetar || "--");
    q("fltDepTaf").textContent = ofp.depTaf || "--";
    q("fltArrMetar").textContent = (wxSrc === "sim" && ofp.simArrMetar) ? ofp.simArrMetar : (ofp.arrMetar || "--");
    q("fltArrTaf").textContent = ofp.arrTaf || "--";
    q("fltRouteStr").textContent = ofp.route || "--";
    efb.setStatus(ofp.source + ": " + ofp.dep + " -> " + ofp.arr + " (" + wpts.length + " WPT, " + distKm + " km)", false);
  }
  update();
  return {
    update: update,
    onResize: updateWptScrollInfo,
    destroy: function () {
      if (wptScroll) {
        try { wptScroll.destroy(); } catch (e) {}
        wptScroll = null;
      }
      if (wxScroll) {
        try { wxScroll.destroy(); } catch (e) {}
        wxScroll = null;
      }
    }
  };
}
