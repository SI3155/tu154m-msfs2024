// Tu-154M 3D EFB — Moving Map & Built-in MSFS 2024 LIDO Charts application (GPL-3).
function tu154ChartsApp(efb, host) {
  var t = efb.t().charts;
  var nav = window.TU154Nav || null;
  var stateKey = "TU154_CHARTS_STATE_" + efb.side;
  var st = window[stateKey];
  if (!st) {
    st = {
      mode: "map",  // "map" | "charts"
      // Map state
      mapStyle: "topo",  // "topo" | "sat" | "terr" | "dark"
      northUp: true,
      rangeIdx: 3,  // index into RANGES_NM (20 NM default)
      showRoute: true,
      showNav: true,
      followPlane: true,
      centerLat: 55.9726,
      centerLon: 37.4146,
      trail: [],
      lastTrailMs: 0,
      navCache: { airports: [], vors: [], ndbs: [] },
      lastNavLat: 999,
      lastNavLon: 999,
      lastNavRange: 0,
      lastNavMs: 0,
      navBusy: false,
      // Charts state
      icao: "",
      provider: "LIDO",  // "LIDO" | "FAA"
      catFilter: "ALL",  // "ALL" | "GND" | "SID" | "STAR" | "APP" | "PIN"
      rwyFilter: "",
      sidebarOpen: true,
      indexData: null,
      indexLoading: false,
      indexErr: "",
      selectedChart: null,
      pages: [],
      pageIdx: 0,
      chartZoom: 1.0,
      chartRot: 0,
      chartPanX: 0,
      chartPanY: 0,
      chartDark: efb.theme === "night",
      chartDarkManual: false,
      chartIsDarkAsset: false,
      chartShowOwnship: true,
      chartImgSrc: "",
      chartLoading: false,
      chartNatW: 0,
      chartNatH: 0,
      pins: []  // [{ guid, name, type, icao, provider, geoReferenced }]
    };
    window[stateKey] = st;
  }
  // Restore persisted pins once if empty
  if (!st.pinsLoaded) {
    st.pinsLoaded = true;
    try {
      var savedPins = efb.loadPref("CH_PINS", "");
      if (savedPins) {
        var arr = JSON.parse(savedPins);
        if (Array.isArray(arr)) st.pins = arr.slice(0, 6);
      }
    } catch (e) {}
  }
  var RANGES_NM = [1, 2, 5, 10, 20, 40, 80, 160, 320];
  var mapW = 876;
  var mapH = 552;
  var bingSize = Math.ceil(Math.sqrt(mapW * mapW + mapH * mapH));
  var EARTH_R = 6378100;
  var DEG = Math.PI / 180;
  var destroyed = false;
  var bingHandle = null;
  var chartViewer = null;
  var lastBingKey = "";
  var lastBingPushMs = 0;
  var lastTheme = efb.theme;
  var mapDrag = null;
  var chartDrag = null;
  var mapReqSeq = 0;
  var chartIdxSeq = 0;
  var chartPageSeq = 0;
  var chartReqSeq = 0;
  var activeChartReq = null;
  var chartTimeoutId = 0;
  var renderedListItems = [];
  var listScroll = null;
  var SVG_UP = '<svg viewBox="0 0 10 8" width="10" height="8"><path d="M5 1 L9 7 L1 7 Z" fill="currentColor"/></svg>';
  var SVG_DN = '<svg viewBox="0 0 10 8" width="10" height="8"><path d="M1 1 L9 1 L5 7 Z" fill="currentColor"/></svg>';
  function savePins() {
    try { efb.savePref("CH_PINS", JSON.stringify(st.pins)); } catch (e) {}
  }
  function esc(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function classifyType(typeStr) {
    var s = String(typeStr || "").toUpperCase();
    if (s === "AGC" || s === "APC" || s === "AFC" || s === "AOI" || s === "LVC" || s === "APD" || s === "HOT" || s === "LAH" || s === "MIN" || s === "DAU") {
      return "GND";
    }
    if (s === "SID" || s === "SIDPT" || s === "OBSTDEP" || s === "DP" || s === "ODP" || s.indexOf("SID") === 0) {
      return "SID";
    }
    if (s === "STAR" || s === "MRC") {
      return "STAR";
    }
    if (s === "IAC" || s === "VAC" || s === "IAP") {
      return "APP";
    }
    return "GND";
  }
  function badgeClass(typeStr) {
    var g = classifyType(typeStr);
    if (g === "SID") return "ch-b-sid";
    if (g === "STAR") return "ch-b-star";
    if (g === "APP") return "ch-b-app";
    return "ch-b-gnd";
  }
  function getPlaneState() {
    var lat = efb.getA("PLANE LATITUDE", "degrees");
    var lon = efb.getA("PLANE LONGITUDE", "degrees");
    var hdgTrue = efb.getA("PLANE HEADING DEGREES TRUE", "degrees");
    var hdgMag = efb.getA("PLANE HEADING DEGREES MAGNETIC", "degrees");
    var trkTrue = efb.getA("GPS GROUND TRUE TRACK", "degrees");
    var gsKt = efb.getA("GROUND VELOCITY", "knots");
    var altFt = efb.getA("INDICATED ALTITUDE", "feet");
    var valid = isFinite(lat) && isFinite(lon) && (Math.abs(lat) > 0.001 || Math.abs(lon) > 0.001);
    if (!valid) {
      lat = st.centerLat || 55.9726;
      lon = st.centerLon || 37.4146;
    }
    if (!isFinite(hdgTrue)) hdgTrue = 0;
    if (!isFinite(hdgMag)) hdgMag = hdgTrue;
    if (!isFinite(trkTrue) || gsKt < 3) trkTrue = hdgTrue;
    if (!isFinite(gsKt)) gsKt = 0;
    if (!isFinite(altFt)) altFt = 0;
    return {
      valid: valid,
      lat: lat,
      lon: lon,
      hdgTrue: ((hdgTrue % 360) + 360) % 360,
      hdgMag: ((hdgMag % 360) + 360) % 360,
      trkTrue: ((trkTrue % 360) + 360) % 360,
      gsKt: gsKt,
      altFt: altFt
    };
  }
  function gcDistNm(lat1, lon1, lat2, lon2) {
    var dLat = (lat2 - lat1) * DEG;
    var dLon = (lon2 - lon1) * DEG;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function fmtCoord(lat, lon) {
    var ns = lat >= 0 ? "N" : "S";
    var ew = lon >= 0 ? "E" : "W";
    return ns + Math.abs(lat).toFixed(3) + " " + ew + Math.abs(lon).toFixed(3);
  }
  function mercY(latDeg) {
    var clamped = Math.max(-85, Math.min(85, latDeg));
    return Math.log(Math.tan(Math.PI / 4 + (clamped * DEG) / 2));
  }
  function invMercY(y) {
    return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / DEG;
  }
  // Build DOM
  host.innerHTML =
    '<div class="ch-root" data-input-group="TU154_EFB">' +
      // Top toolbar
      '<div class="ch-topbar">' +
        '<div class="w2k-seg ch-mode-seg">' +
          '<div class="w2k-btn w2k-seg-item ch-tb-btn" id="chModeMap" data-input-group="TU154_EFB">' + t.tabMap + '</div>' +
          '<div class="w2k-btn w2k-seg-item ch-tb-btn" id="chModeCharts" data-input-group="TU154_EFB">' + t.tabCharts + '</div>' +
        '</div>' +
        // Map controls
        '<div class="ch-ctl-bar" id="chMapBar">' +
          '<div class="w2k-seg">' +
            '<div class="w2k-btn w2k-seg-item ch-sm-btn" data-style="topo" data-input-group="TU154_EFB">' + t.stTopo + '</div>' +
            '<div class="w2k-btn w2k-seg-item ch-sm-btn" data-style="sat" data-input-group="TU154_EFB">' + t.stSat + '</div>' +
            '<div class="w2k-btn w2k-seg-item ch-sm-btn" data-style="terr" data-input-group="TU154_EFB">' + t.stTerr + '</div>' +
            '<div class="w2k-btn w2k-seg-item ch-sm-btn" data-style="dark" data-input-group="TU154_EFB">' + t.stDark + '</div>' +
          '</div>' +
          '<div class="ch-sep"></div>' +
          '<div class="w2k-btn ch-sm-btn" id="chMapOrient" data-input-group="TU154_EFB">N-UP</div>' +
          '<div class="w2k-btn ch-sm-btn" id="chMapRte" data-input-group="TU154_EFB">RTE</div>' +
          '<div class="w2k-btn ch-sm-btn" id="chMapNav" data-input-group="TU154_EFB">NAV</div>' +
          '<div class="w2k-btn ch-sm-btn" id="chMapCtr" data-input-group="TU154_EFB">' + t.btnCtr + '</div>' +
          '<div class="ch-sep"></div>' +
          '<div class="w2k-btn ch-sq-btn" id="chMapZOut" data-input-group="TU154_EFB">-</div>' +
          '<div class="bevel-in ch-rng-chip" id="chMapRng">20 NM</div>' +
          '<div class="w2k-btn ch-sq-btn" id="chMapZIn" data-input-group="TU154_EFB">+</div>' +
        '</div>' +
        // Charts controls
        '<div class="ch-ctl-bar hidden" id="chChartsBar">' +
          '<div class="w2k-btn ch-sm-btn" id="chBtnList" data-input-group="TU154_EFB">' + t.btnList + '</div>' +
          '<div class="w2k-btn ch-icao-btn" id="chBtnIcao" data-input-group="TU154_EFB">----</div>' +
          '<div class="w2k-btn ch-sm-btn" id="chBtnDep" data-input-group="TU154_EFB">DEP</div>' +
          '<div class="w2k-btn ch-sm-btn" id="chBtnArr" data-input-group="TU154_EFB">ARR</div>' +
          '<div class="w2k-btn ch-sm-btn" id="chBtnNear" data-input-group="TU154_EFB">' + t.btnNear + '</div>' +
          '<div class="ch-sep"></div>' +
          '<div class="w2k-seg">' +
            '<div class="w2k-btn w2k-seg-item ch-sm-btn" data-prov="LIDO" data-input-group="TU154_EFB">LIDO</div>' +
            '<div class="w2k-btn w2k-seg-item ch-sm-btn" data-prov="FAA" data-input-group="TU154_EFB">FAA</div>' +
          '</div>' +
          '<div class="w2k-btn ch-sm-btn" id="chBtnReload" data-input-group="TU154_EFB">' + t.btnReload + '</div>' +
        '</div>' +
      '</div>' +
      // MAP PANE
      '<div class="ch-pane bevel-in" id="chMapPane" data-input-group="TU154_EFB">' +
        '<div class="ch-map-stage" id="chMapStage" data-input-group="TU154_EFB">' +
          '<div class="ch-bing-wrap" id="chBingWrap">' +
            '<img id="chBingImg" class="ch-bing-img" src="" />' +
          '</div>' +
          '<canvas id="chMapCanvas" class="ch-map-canvas" width="' + mapW + '" height="' + mapH + '"></canvas>' +
          '<div class="ch-map-hud" id="chMapHud">HDG --- | GS --- KT | ALT ----- FT</div>' +
          '<div class="ch-map-coord" id="chMapCoord">--</div>' +
          '<div class="ch-map-pan-badge hidden" id="chPanBadge">' + t.pannedHint + '</div>' +
        '</div>' +
      '</div>' +
      // CHARTS PANE
      '<div class="ch-pane ch-charts-pane hidden" id="chChartsPane" data-input-group="TU154_EFB">' +
        // Left sidebar: category filters + chart list
        '<div class="ch-sidebar" id="chSidebar">' +
          '<div class="ch-cat-row" id="chCatRow">' +
            '<div class="w2k-btn ch-cat-btn" data-cat="ALL" data-input-group="TU154_EFB">' + t.catAll + '</div>' +
            '<div class="w2k-btn ch-cat-btn" data-cat="GND" data-input-group="TU154_EFB">' + t.catGnd + '</div>' +
            '<div class="w2k-btn ch-cat-btn" data-cat="SID" data-input-group="TU154_EFB">SID</div>' +
            '<div class="w2k-btn ch-cat-btn" data-cat="STAR" data-input-group="TU154_EFB">STAR</div>' +
            '<div class="w2k-btn ch-cat-btn" data-cat="APP" data-input-group="TU154_EFB">' + t.catApp + '</div>' +
            '<div class="w2k-btn ch-cat-btn" data-cat="PIN" data-input-group="TU154_EFB">&#9733;</div>' +
          '</div>' +
          '<div class="ch-rwy-row" id="chRwyRow"></div>' +
          '<div class="bevel-in ch-list-wrap" id="chListWrap" data-input-group="TU154_EFB"></div>' +
          '<div class="ch-list-foot">' +
            '<span class="w2k-scroll-info" id="chListCount">0</span>' +
            '<div class="w2k-scroll-ctl">' +
              '<div class="w2k-btn w2k-scroll-btn" id="chListUp" data-input-group="TU154_EFB">' + SVG_UP + '</div>' +
              '<div class="w2k-btn w2k-scroll-btn" id="chListDn" data-input-group="TU154_EFB">' + SVG_DN + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        // Right viewer: pinbar + chart toolbar + zoomable viewport
        '<div class="ch-viewer-col">' +
          '<div class="ch-pinbar hidden" id="chPinBar"></div>' +
          '<div class="ch-view-bar">' +
            '<div class="w2k-btn ch-sq-btn" id="chZOut" data-input-group="TU154_EFB">-</div>' +
            '<div class="w2k-btn ch-sm-btn" id="chZFit" data-input-group="TU154_EFB">100%</div>' +
            '<div class="w2k-btn ch-sq-btn" id="chZIn" data-input-group="TU154_EFB">+</div>' +
            '<div class="w2k-btn ch-sm-btn" id="chRotBtn" data-input-group="TU154_EFB">0&deg;</div>' +
            '<div class="w2k-btn ch-sm-btn" id="chThemeBtn" data-input-group="TU154_EFB">DAY</div>' +
            '<div class="w2k-btn ch-sm-btn" id="chOwnBtn" data-input-group="TU154_EFB">POS</div>' +
            '<div class="w2k-btn ch-sm-btn" id="chPinBtn" data-input-group="TU154_EFB">&#9734;</div>' +
            '<div class="ch-page-ctl hidden" id="chPageCtl">' +
              '<div class="w2k-btn ch-sq-btn" id="chPgPrev" data-input-group="TU154_EFB">&lt;</div>' +
              '<span class="ch-pg-lbl" id="chPgLbl">1/1</span>' +
              '<div class="w2k-btn ch-sq-btn" id="chPgNext" data-input-group="TU154_EFB">&gt;</div>' +
            '</div>' +
            '<div class="ch-view-title" id="chViewTitle">' + t.noChart + '</div>' +
          '</div>' +
          '<div class="bevel-in ch-viewport" id="chViewport" data-input-group="TU154_EFB">' +
            '<div class="ch-stage hidden" id="chStage">' +
              '<img id="chImg" class="ch-img" src="" />' +
              '<div id="chOwnship" class="ch-ownship hidden">' +
                '<svg viewBox="0 0 32 32" width="28" height="28">' +
                  '<path d="M16 2 L19 12 L29 19 L29 22 L19 18 L18.5 25 L23 28 L23 30 L16 28.5 L9 30 L9 28 L13.5 25 L13 18 L3 22 L3 19 L13 12 Z" fill="#ff2a9d" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>' +
                '</svg>' +
              '</div>' +
            '</div>' +
            '<div class="ch-placeholder" id="chPlaceholder">' + t.selectPrompt + '</div>' +
            '<div class="ch-geo-chip hidden" id="chGeoChip">GEO</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  var mapCanvas = q("chMapCanvas");
  var mapCtx = mapCanvas.getContext("2d");
  var bingWrap = q("chBingWrap");
  var bingImg = q("chBingImg");
  function syncMapSize() {
    var pane = q("chMapPane");
    if (!pane) return;
    var w = pane.clientWidth;
    var h = pane.clientHeight;
    if (w > 120 && h > 120 && (w !== mapW || h !== mapH)) {
      mapW = w;
      mapH = h;
      mapCanvas.width = mapW;
      mapCanvas.height = mapH;
      bingSize = Math.ceil(Math.sqrt(mapW * mapW + mapH * mapH));
      lastBingKey = "";
    }
    bingWrap.style.width = bingSize + "px";
    bingWrap.style.height = bingSize + "px";
    bingWrap.style.left = Math.round((mapW - bingSize) / 2) + "px";
    bingWrap.style.top = Math.round((mapH - bingSize) / 2) + "px";
  }
  syncMapSize();
  // Mode & Toolbar Sync
  function syncToolbar() {
    var isMap = st.mode === "map";
    q("chModeMap").classList.toggle("pushed", isMap);
    q("chModeCharts").classList.toggle("pushed", !isMap);
    q("chMapBar").classList.toggle("hidden", !isMap);
    q("chChartsBar").classList.toggle("hidden", isMap);
    q("chMapPane").classList.toggle("hidden", !isMap);
    q("chChartsPane").classList.toggle("hidden", isMap);
    // Map buttons
    var stBtns = host.querySelectorAll("[data-style]");
    for (var i = 0; i < stBtns.length; i++) {
      stBtns[i].classList.toggle("pushed", stBtns[i].getAttribute("data-style") === st.mapStyle);
    }
    q("chMapOrient").textContent = st.northUp ? "N-UP" : "TRK";
    q("chMapOrient").classList.toggle("pushed", !st.northUp);
    q("chMapRte").classList.toggle("pushed", st.showRoute);
    q("chMapNav").classList.toggle("pushed", st.showNav);
    q("chMapCtr").classList.toggle("pushed", st.followPlane);
    q("chMapRng").textContent = RANGES_NM[st.rangeIdx] + " NM";
    q("chPanBadge").classList.toggle("hidden", st.followPlane);
    // Bing visibility
    if (bingHandle) {
      bingHandle.setVisible(isMap && st.mapStyle !== "dark");
    }
    bingWrap.classList.toggle("hidden", !isMap || st.mapStyle === "dark");
    // Charts buttons
    q("chBtnList").classList.toggle("pushed", st.sidebarOpen);
    q("chSidebar").classList.toggle("hidden", !st.sidebarOpen);
    q("chBtnIcao").textContent = st.icao || "----";
    var ofp = efb.getOfp();
    q("chBtnDep").textContent = (ofp && ofp.dep && ofp.dep !== "----") ? ofp.dep : "DEP";
    q("chBtnArr").textContent = (ofp && ofp.arr && ofp.arr !== "----") ? ofp.arr : "ARR";
    var provBtns = host.querySelectorAll("[data-prov]");
    for (var j = 0; j < provBtns.length; j++) {
      provBtns[j].classList.toggle("pushed", provBtns[j].getAttribute("data-prov") === st.provider);
    }
    var catBtns = host.querySelectorAll("[data-cat]");
    for (var k = 0; k < catBtns.length; k++) {
      catBtns[k].classList.toggle("pushed", catBtns[k].getAttribute("data-cat") === st.catFilter);
    }
    q("chZFit").textContent = Math.round(st.chartZoom * 100) + "%";
    q("chRotBtn").textContent = st.chartRot + "\u00B0";
    q("chThemeBtn").textContent = st.chartDark ? t.chNight : t.chDay;
    q("chThemeBtn").classList.toggle("pushed", st.chartDark);
    q("chOwnBtn").classList.toggle("pushed", st.chartShowOwnship);
    var isPinned = st.selectedChart && st.pins.some(function (p) { return p.guid === st.selectedChart.guid; });
    q("chPinBtn").innerHTML = isPinned ? "&#9733;" : "&#9734;";
    q("chPinBtn").classList.toggle("pushed", !!isPinned);
    var pgCtl = q("chPageCtl");
    if (st.pages.length > 1) {
      pgCtl.classList.remove("hidden");
      q("chPgLbl").textContent = (st.pageIdx + 1) + "/" + st.pages.length;
    } else {
      pgCtl.classList.add("hidden");
    }
    if (isMap) {
      efb.setStatus(t.sbMap + " " + RANGES_NM[st.rangeIdx] + " NM (" + st.mapStyle.toUpperCase() + ")", false);
    } else {
      var curName = st.selectedChart ? (st.selectedChart.icao + " " + st.selectedChart.name) : (st.icao || "--");
      efb.setStatus(t.sbCharts + " " + st.provider + " | " + curName, false);
    }
  }
  // Moving Map Engine
  function initBing() {
    if (!nav || !nav.acquireBingMap) return;
    bingHandle = nav.acquireBingMap("TU154_EFB_MAP_" + efb.side, function (imgSrc) {
      if (destroyed) return;
      if (imgSrc && bingImg.src !== imgSrc) bingImg.src = imgSrc;
    });
    bingHandle.setStyle(st.mapStyle, efb.theme === "night");
    bingHandle.setVisible(st.mode === "map" && st.mapStyle !== "dark");
    var existing = bingHandle.getImgSrc();
    if (existing) bingImg.src = existing;
  }
  function mapScaleFactor(centerLat, rangeNm) {
    var radiusGARad = (rangeNm * 1852) / EARTH_R;
    return (mapH / 2) * Math.cos(centerLat * DEG) / Math.max(1e-7, radiusGARad);
  }
  function projectToMap(lat, lon, cLat, cLon, scaleF, rotRad) {
    var dx = (lon - cLon) * DEG * scaleF;
    var dy = -(mercY(lat) - mercY(cLat)) * scaleF;
    var c = Math.cos(rotRad);
    var s = Math.sin(rotRad);
    return [
      mapW / 2 + dx * c - dy * s,
      mapH / 2 + dx * s + dy * c
    ];
  }
  function requestNearbyNav(cLat, cLon, rangeNm) {
    if (!nav || !nav.nearestNavAids || !st.showNav || st.navBusy) return;
    var now = Date.now();
    var movedNm = gcDistNm(cLat, cLon, st.lastNavLat, st.lastNavLon);
    var rangeChanged = Math.abs(rangeNm - st.lastNavRange) > st.lastNavRange * 0.35;
    if (now - st.lastNavMs < 2500) return;
    if (movedNm < rangeNm * 0.25 && !rangeChanged) return;
    st.navBusy = true;
    st.lastNavMs = now;
    var seq = ++mapReqSeq;
    var radiusM = Math.max(15000, Math.min(350000, rangeNm * 1852 * 1.45));
    nav.nearestNavAids(cLat, cLon, radiusM).then(function (data) {
      st.navBusy = false;
      if (destroyed || seq !== mapReqSeq || !data) return;
      st.navCache = data;
      st.lastNavLat = cLat;
      st.lastNavLon = cLon;
      st.lastNavRange = rangeNm;
      drawMap();
    }).catch(function () {
      st.navBusy = false;
    });
  }
  function drawMap() {
    if (destroyed || st.mode !== "map") return;
    syncMapSize();
    var p = getPlaneState();
    var now = Date.now();
    if (p.valid && now - st.lastTrailMs > 3000) {
      st.lastTrailMs = now;
      var lastPt = st.trail.length ? st.trail[st.trail.length - 1] : null;
      if (!lastPt || gcDistNm(lastPt[0], lastPt[1], p.lat, p.lon) > 0.08) {
        st.trail.push([p.lat, p.lon]);
        if (st.trail.length > 200) st.trail.shift();
      }
    }
    if (st.followPlane && p.valid) {
      st.centerLat = p.lat;
      st.centerLon = p.lon;
    }
    var rangeNm = RANGES_NM[st.rangeIdx];
    var rotDeg = st.northUp ? 0 : -p.trkTrue;
    var rotRad = rotDeg * DEG;
    var scaleF = mapScaleFactor(st.centerLat, rangeNm);
    // Push Bing map parameters (throttled when idle, instant on zoom/pan)
    if (bingHandle && st.mapStyle !== "dark") {
      var bingRadM = rangeNm * 1852 * (bingSize / mapH);
      var bKey = st.centerLat.toFixed(4) + "," + st.centerLon.toFixed(4) + "," + Math.round(bingRadM);
      if (bKey !== lastBingKey && now - lastBingPushMs > 180) {
        lastBingKey = bKey;
        lastBingPushMs = now;
        bingHandle.setParams(st.centerLat, st.centerLon, bingRadM, 896);
      }
      bingWrap.style.transform = "rotate(" + rotDeg.toFixed(2) + "deg)";
    }
    requestNearbyNav(st.centerLat, st.centerLon, rangeNm);
    // Clear canvas
    var isDarkCanvas = st.mapStyle === "dark" || st.mapStyle === "terr" || efb.theme === "night" || st.mapStyle === "sat";
    mapCtx.clearRect(0, 0, mapW, mapH);
    if (st.mapStyle === "dark") {
      mapCtx.fillStyle = "#08121a";
      mapCtx.fillRect(0, 0, mapW, mapH);
    }
    // Subtle lat/lon grid in DARK mode
    if (st.mapStyle === "dark") {
      var stepDeg = rangeNm <= 10 ? 0.1 : rangeNm <= 40 ? 0.5 : rangeNm <= 120 ? 1 : 2;
      var latMin = Math.floor((st.centerLat - rangeNm / 45) / stepDeg) * stepDeg;
      var latMax = st.centerLat + rangeNm / 45;
      var lonSpan = (rangeNm / 40) / Math.max(0.2, Math.cos(st.centerLat * DEG));
      var lonMin = Math.floor((st.centerLon - lonSpan) / stepDeg) * stepDeg;
      var lonMax = st.centerLon + lonSpan;
      mapCtx.strokeStyle = "rgba(80,150,190,0.16)";
      mapCtx.lineWidth = 1;
      for (var glat = latMin; glat <= latMax; glat += stepDeg) {
        var g0 = projectToMap(glat, lonMin, st.centerLat, st.centerLon, scaleF, rotRad);
        var g1 = projectToMap(glat, lonMax, st.centerLat, st.centerLon, scaleF, rotRad);
        mapCtx.beginPath();
        mapCtx.moveTo(g0[0], g0[1]);
        mapCtx.lineTo(g1[0], g1[1]);
        mapCtx.stroke();
      }
      for (var glon = lonMin; glon <= lonMax; glon += stepDeg) {
        var v0 = projectToMap(latMin, glon, st.centerLat, st.centerLon, scaleF, rotRad);
        var v1 = projectToMap(latMax, glon, st.centerLat, st.centerLon, scaleF, rotRad);
        mapCtx.beginPath();
        mapCtx.moveTo(v0[0], v0[1]);
        mapCtx.lineTo(v1[0], v1[1]);
        mapCtx.stroke();
      }
    }
    // Range rings around aircraft (or screen center)
    var ringCtr = p.valid
      ? projectToMap(p.lat, p.lon, st.centerLat, st.centerLon, scaleF, rotRad)
      : [mapW / 2, mapH / 2];
    var rHalf = mapH * 0.25;
    var rFull = mapH * 0.46;
    mapCtx.strokeStyle = isDarkCanvas ? "rgba(180,230,255,0.28)" : "rgba(10,30,50,0.30)";
    mapCtx.lineWidth = 1;
    mapCtx.setLineDash([5, 5]);
    mapCtx.beginPath();
    mapCtx.arc(ringCtr[0], ringCtr[1], rHalf, 0, Math.PI * 2);
    mapCtx.stroke();
    mapCtx.beginPath();
    mapCtx.arc(ringCtr[0], ringCtr[1], rFull, 0, Math.PI * 2);
    mapCtx.stroke();
    mapCtx.setLineDash([]);
    // Ring distance labels
    mapCtx.font = "600 11px TU154EFB, Tahoma, sans-serif";
    mapCtx.fillStyle = isDarkCanvas ? "rgba(200,240,255,0.72)" : "rgba(10,30,50,0.72)";
    mapCtx.textAlign = "center";
    var halfLabel = (rangeNm * 0.5 >= 1 ? (rangeNm * 0.5).toFixed(rangeNm % 2 ? 1 : 0) : (rangeNm * 0.5).toFixed(1)) + " NM";
    mapCtx.fillText(halfLabel, ringCtr[0], ringCtr[1] - rHalf + 13);
    // Nearby Airports / VOR / NDB
    if (st.showNav && st.navCache) {
      mapCtx.textAlign = "left";
      // Airports
      var apts = st.navCache.airports || [];
      for (var ia = 0; ia < apts.length; ia++) {
        var apt = apts[ia];
        var pa = projectToMap(apt.lat, apt.lon, st.centerLat, st.centerLon, scaleF, rotRad);
        if (pa[0] < -30 || pa[0] > mapW + 30 || pa[1] < -20 || pa[1] > mapH + 20) continue;
        mapCtx.strokeStyle = isDarkCanvas ? "#4cd6ff" : "#004b8d";
        mapCtx.lineWidth = 2;
        mapCtx.beginPath();
        mapCtx.arc(pa[0], pa[1], 5, 0, Math.PI * 2);
        mapCtx.stroke();
        mapCtx.font = "700 12px TU154EFB, Tahoma, sans-serif";
        mapCtx.fillStyle = isDarkCanvas ? "#7be3ff" : "#003060";
        mapCtx.fillText(apt.ident, pa[0] + 8, pa[1] + 4);
      }
      // VORs
      if (rangeNm <= 160) {
        var vors = st.navCache.vors || [];
        for (var iv = 0; iv < vors.length; iv++) {
          var vor = vors[iv];
          var pv = projectToMap(vor.lat, vor.lon, st.centerLat, st.centerLon, scaleF, rotRad);
          if (pv[0] < -30 || pv[0] > mapW + 30 || pv[1] < -20 || pv[1] > mapH + 20) continue;
          mapCtx.strokeStyle = isDarkCanvas ? "#5ee88b" : "#0c6b2d";
          mapCtx.lineWidth = 1.6;
          mapCtx.beginPath();
          for (var h = 0; h < 6; h++) {
            var ang = (h * Math.PI) / 3;
            var hx = pv[0] + Math.cos(ang) * 5.5;
            var hy = pv[1] + Math.sin(ang) * 5.5;
            if (h === 0) mapCtx.moveTo(hx, hy); else mapCtx.lineTo(hx, hy);
          }
          mapCtx.closePath();
          mapCtx.stroke();
          mapCtx.font = "600 11px TU154EFB, Tahoma, sans-serif";
          mapCtx.fillStyle = isDarkCanvas ? "#8cf5ad" : "#085422";
          mapCtx.fillText(vor.ident + (vor.freq ? " " + vor.freq : ""), pv[0] + 8, pv[1] + 4);
        }
      }
      // NDBs
      if (rangeNm <= 80) {
        var ndbs = st.navCache.ndbs || [];
        for (var ind = 0; ind < ndbs.length; ind++) {
          var ndb = ndbs[ind];
          var pn = projectToMap(ndb.lat, ndb.lon, st.centerLat, st.centerLon, scaleF, rotRad);
          if (pn[0] < -30 || pn[0] > mapW + 30 || pn[1] < -20 || pn[1] > mapH + 20) continue;
          mapCtx.strokeStyle = isDarkCanvas ? "#f5b841" : "#9c5600";
          mapCtx.lineWidth = 1.4;
          mapCtx.setLineDash([2, 2]);
          mapCtx.beginPath();
          mapCtx.arc(pn[0], pn[1], 5, 0, Math.PI * 2);
          mapCtx.stroke();
          mapCtx.setLineDash([]);
          mapCtx.font = "600 11px TU154EFB, Tahoma, sans-serif";
          mapCtx.fillStyle = isDarkCanvas ? "#ffd070" : "#784000";
          mapCtx.fillText(ndb.ident + (ndb.freq ? " " + ndb.freq : ""), pn[0] + 8, pn[1] + 4);
        }
      }
    }
    // Ownship flown breadcrumb trail
    if (st.trail.length > 1) {
      mapCtx.strokeStyle = "rgba(80,240,140,0.65)";
      mapCtx.lineWidth = 2;
      mapCtx.beginPath();
      for (var it = 0; it < st.trail.length; it++) {
        var tp = projectToMap(st.trail[it][0], st.trail[it][1], st.centerLat, st.centerLon, scaleF, rotRad);
        if (it === 0) mapCtx.moveTo(tp[0], tp[1]); else mapCtx.lineTo(tp[0], tp[1]);
      }
      mapCtx.stroke();
    }
    // Active Flight Plan Route (OFP / MSFS)
    var ofp = efb.getOfp();
    var nextWptInfo = "";
    if (st.showRoute && ofp && Array.isArray(ofp.waypoints) && ofp.waypoints.length >= 2) {
      var wpts = ofp.waypoints;
      mapCtx.lineJoin = "round";
      mapCtx.lineCap = "round";
      mapCtx.strokeStyle = "rgba(0,0,0,0.75)";
      mapCtx.lineWidth = 5;
      mapCtx.beginPath();
      for (var ir = 0; ir < wpts.length; ir++) {
        var rp = projectToMap(wpts[ir].lat, wpts[ir].lon, st.centerLat, st.centerLon, scaleF, rotRad);
        if (ir === 0) mapCtx.moveTo(rp[0], rp[1]); else mapCtx.lineTo(rp[0], rp[1]);
      }
      mapCtx.stroke();
      mapCtx.strokeStyle = "#ff38c8";
      mapCtx.lineWidth = 2.6;
      mapCtx.stroke();
      // Waypoint markers & labels
      var bestDist = 1e9;
      var bestWpt = null;
      mapCtx.textAlign = "left";
      for (var iw = 0; iw < wpts.length; iw++) {
        var w = wpts[iw];
        if (p.valid) {
          var dNm = gcDistNm(p.lat, p.lon, w.lat, w.lon);
          if (dNm < bestDist && iw > 0) {
            bestDist = dNm;
            bestWpt = w;
          }
        }
        var wp = projectToMap(w.lat, w.lon, st.centerLat, st.centerLon, scaleF, rotRad);
        if (wp[0] < -40 || wp[0] > mapW + 40 || wp[1] < -20 || wp[1] > mapH + 20) continue;
        var isEnd = iw === 0 || iw === wpts.length - 1;
        var isFaf = !!w.isFaf;
        mapCtx.fillStyle = isEnd ? "#ffe14d" : (isFaf ? "#ff5252" : "#ffffff");
        mapCtx.strokeStyle = "#000000";
        mapCtx.lineWidth = 1.5;
        mapCtx.beginPath();
        mapCtx.moveTo(wp[0], wp[1] - 5);
        mapCtx.lineTo(wp[0] + 5, wp[1]);
        mapCtx.lineTo(wp[0], wp[1] + 5);
        mapCtx.lineTo(wp[0] - 5, wp[1]);
        mapCtx.closePath();
        mapCtx.fill();
        mapCtx.stroke();
        // Label with subtle dark pill for legibility over satellite/topo
        var lbl = w.ident + (isFaf ? " (FAF)" : "");
        mapCtx.font = "700 12px TU154EFB, Tahoma, sans-serif";
        var tw = mapCtx.measureText(lbl).width;
        mapCtx.fillStyle = "rgba(8,14,20,0.72)";
        mapCtx.fillRect(wp[0] + 7, wp[1] - 10, tw + 6, 16);
        mapCtx.fillStyle = isEnd ? "#ffe14d" : (isFaf ? "#ff8a8a" : "#ffffff");
        mapCtx.fillText(lbl, wp[0] + 10, wp[1] + 2);
      }
      if (bestWpt) {
        nextWptInfo = " | WPT " + bestWpt.ident + " " + bestDist.toFixed(1) + " NM";
      }
    }
    // Ownship vector + Tu-154M aircraft icon
    if (p.valid) {
      var op = projectToMap(p.lat, p.lon, st.centerLat, st.centerLon, scaleF, rotRad);
      // 3-minute / trend ground track vector
      if (p.gsKt > 15) {
        var vecNm = Math.min(rangeNm * 0.65, (p.gsKt / 60) * 3);
        var vecPx = (vecNm * 1852 / EARTH_R) * scaleF / Math.max(0.15, Math.cos(p.lat * DEG));
        var trkScreen = (p.trkTrue + rotDeg) * DEG;
        mapCtx.strokeStyle = "#ffe14d";
        mapCtx.lineWidth = 1.8;
        mapCtx.setLineDash([6, 4]);
        mapCtx.beginPath();
        mapCtx.moveTo(op[0], op[1]);
        mapCtx.lineTo(op[0] + Math.sin(trkScreen) * vecPx, op[1] - Math.cos(trkScreen) * vecPx);
        mapCtx.stroke();
        mapCtx.setLineDash([]);
      }
      // Draw Tu-154M tri-jet silhouette
      var acRot = (p.hdgTrue + rotDeg) * DEG;
      mapCtx.save();
      mapCtx.translate(op[0], op[1]);
      mapCtx.rotate(acRot);
      mapCtx.fillStyle = "#ffbf24";
      mapCtx.strokeStyle = "#000000";
      mapCtx.lineWidth = 1.8;
      mapCtx.beginPath();
      mapCtx.moveTo(0, -14);  // nose
      mapCtx.lineTo(2.4, -4);
      mapCtx.lineTo(13, 4);  // right swept wing
      mapCtx.lineTo(13, 7);
      mapCtx.lineTo(2.4, 3);
      mapCtx.lineTo(2.2, 9);
      mapCtx.lineTo(6.5, 13);  // right T-tail
      mapCtx.lineTo(6.5, 15);
      mapCtx.lineTo(0, 12.8);
      mapCtx.lineTo(-6.5, 15);  // left T-tail
      mapCtx.lineTo(-6.5, 13);
      mapCtx.lineTo(-2.2, 9);
      mapCtx.lineTo(-2.4, 3);
      mapCtx.lineTo(-13, 7);  // left swept wing
      mapCtx.lineTo(-13, 4);
      mapCtx.lineTo(-2.4, -4);
      mapCtx.closePath();
      mapCtx.fill();
      mapCtx.stroke();
      mapCtx.restore();
    }
    // North compass indicator in top-right corner
    var nx = mapW - 30;
    var ny = 30;
    mapCtx.save();
    mapCtx.translate(nx, ny);
    mapCtx.fillStyle = "rgba(10,18,26,0.72)";
    mapCtx.strokeStyle = "rgba(180,220,255,0.65)";
    mapCtx.lineWidth = 1.2;
    mapCtx.beginPath();
    mapCtx.arc(0, 0, 18, 0, Math.PI * 2);
    mapCtx.fill();
    mapCtx.stroke();
    mapCtx.rotate(rotRad);
    mapCtx.fillStyle = "#ff4d4d";
    mapCtx.beginPath();
    mapCtx.moveTo(0, -13);
    mapCtx.lineTo(4, -2);
    mapCtx.lineTo(-4, -2);
    mapCtx.closePath();
    mapCtx.fill();
    mapCtx.fillStyle = "#ffffff";
    mapCtx.font = "700 10px TU154EFB, Tahoma, sans-serif";
    mapCtx.textAlign = "center";
    mapCtx.fillText("N", 0, 11);
    mapCtx.restore();
    // Update corner HUD text
    function pad3(v) {
      var s = String(Math.round(v) % 360);
      while (s.length < 3) s = "0" + s;
      return s;
    }
    var hdgStr = pad3(p.hdgMag);
    var trkStr = pad3(p.trkTrue);
    q("chMapHud").textContent =
      "HDG " + hdgStr + "\u00B0M  TRK " + trkStr + "\u00B0T  GS " + Math.round(p.gsKt) + " KT  ALT " +
      Math.round(p.altFt) + " FT" + nextWptInfo;
    q("chMapCoord").textContent = fmtCoord(p.lat, p.lon);
  }
  // LIDO / FAA Charts Engine
  function clearChartTimer() {
    if (chartTimeoutId) {
      clearTimeout(chartTimeoutId);
      chartTimeoutId = 0;
    }
  }
  function startChartRequest(req, opts) {
    if (destroyed || !chartViewer || !req || !req.url) return;
    clearChartTimer();
    st.chartLoading = true;
    st.chartIsDarkAsset = !!req.isDarkAsset;
    var ph = q("chPlaceholder");
    if (ph) {
      var suffix = req.triedAlt ? " (alt)..." : (req.triedRecreate ? " (retry)..." : "...");
      ph.textContent = t.loadingChart + " " + (st.selectedChart ? st.selectedChart.name : "") + suffix;
      ph.classList.remove("hidden");
    }
    chartTimeoutId = setTimeout(function () {
      chartTimeoutId = 0;
      if (destroyed || !st.chartLoading || activeChartReq !== req) return;
      fallbackOrFailChart(req, "timeout");
    }, 9000);
    chartViewer.showUrl(req.url, opts).catch(function () {
      if (destroyed || activeChartReq !== req) return;
      fallbackOrFailChart(req, "init");
    });
  }
  function fallbackOrFailChart(req, reason) {
    if (destroyed || !req || activeChartReq !== req) return;
    clearChartTimer();
    if (!req.triedAlt && req.altUrl && req.altUrl !== req.url) {
      req.triedAlt = true;
      req.url = req.altUrl;
      req.isDarkAsset = !!req.altIsDarkAsset;
      startChartRequest(req, { force: true });
      return;
    }
    if (!req.triedRecreate) {
      req.triedRecreate = true;
      startChartRequest(req, { recreate: true });
      return;
    }
    st.chartLoading = false;
    q("chStage").classList.add("hidden");
    var ph = q("chPlaceholder");
    if (ph) {
      ph.textContent = t.errChartView + (reason ? " [" + reason + "]" : "");
      ph.classList.remove("hidden");
    }
  }
  function initChartViewer() {
    if (!nav || !nav.acquireChartViewer) return;
    chartViewer = nav.acquireChartViewer(function (lv) {
      if (destroyed || !lv) return;
      if (lv.errorCode) {
        if (activeChartReq && (!lv.chartUrl || lv.chartUrl === activeChartReq.url)) {
          fallbackOrFailChart(activeChartReq, "ERR " + lv.errorCode);
        }
        return;
      }
      if (lv.name) {
        if (activeChartReq && lv.chartUrl && lv.chartUrl !== activeChartReq.url) return;
        clearChartTimer();
        st.chartImgSrc = lv.name;
        st.chartLoading = false;
        applyChartImage(lv.name);
      }
    });
    var cur = chartViewer.getLiveView();
    if (st.selectedChart && st.chartImgSrc) {
      applyChartImage(st.chartImgSrc);
    } else if (cur && cur.name && !cur.errorCode && st.selectedChart) {
      st.chartImgSrc = cur.name;
      applyChartImage(cur.name);
    }
  }
  function applyChartImage(src) {
    var img = q("chImg");
    var stage = q("chStage");
    var ph = q("chPlaceholder");
    if (!img || !stage || !ph) return;
    if (!src) {
      stage.classList.add("hidden");
      ph.classList.remove("hidden");
      return;
    }
    if (img.src === src) img.src = "";
    img.src = src;
    img.classList.toggle("ch-img-invert", st.chartDark && !st.chartIsDarkAsset);
    stage.classList.remove("hidden");
    ph.classList.add("hidden");
    updateChartTransform();
    updateChartOwnship();
  }
  function updateChartTransform() {
    var vp = q("chViewport");
    var stage = q("chStage");
    var img = q("chImg");
    if (!vp || !stage || !img) return;
    var vw = vp.clientWidth || (st.sidebarOpen ? 592 : 876);
    var vh = vp.clientHeight || 490;
    var page = st.pages[st.pageIdx];
    var nw = st.chartNatW || (page && page.width) || 1000;
    var nh = st.chartNatH || (page && page.height) || 1400;
    if (nw < 10) nw = 1000;
    if (nh < 10) nh = 1400;
    // Fit chart cleanly inside viewport taking 90/270 rotation into account
    var swap = st.chartRot === 90 || st.chartRot === 270;
    var effW = swap ? nh : nw;
    var effH = swap ? nw : nh;
    var fitScale = Math.min((vw - 12) / effW, (vh - 12) / effH);
    var baseW = Math.max(100, Math.round(nw * fitScale));
    var baseH = Math.max(100, Math.round(nh * fitScale));
    stage.style.width = baseW + "px";
    stage.style.height = baseH + "px";
    img.style.width = baseW + "px";
    img.style.height = baseH + "px";
    var maxPanX = Math.max(40, (baseW * st.chartZoom) * 0.55);
    var maxPanY = Math.max(40, (baseH * st.chartZoom) * 0.55);
    st.chartPanX = Math.max(-maxPanX, Math.min(maxPanX, st.chartPanX));
    st.chartPanY = Math.max(-maxPanY, Math.min(maxPanY, st.chartPanY));
    stage.style.transform =
      "translate(" + Math.round(st.chartPanX) + "px, " + Math.round(st.chartPanY) + "px) " +
      "scale(" + st.chartZoom.toFixed(3) + ") " +
      "rotate(" + st.chartRot + "deg)";
  }
  function updateChartOwnship() {
    var marker = q("chOwnship");
    var chip = q("chGeoChip");
    if (!marker || !chip) return;
    var page = st.pages[st.pageIdx];
    if (!page || !st.selectedChart) {
      marker.classList.add("hidden");
      chip.classList.add("hidden");
      return;
    }
    chip.classList.remove("hidden");
    if (!page.geoReferenced) {
      marker.classList.add("hidden");
      chip.textContent = st.provider + " | " + t.nonGeo;
      chip.classList.remove("geo-on");
      return;
    }
    chip.textContent = st.provider + " | " + t.geoOn;
    chip.classList.add("geo-on");
    if (!st.chartShowOwnship || !nav || !nav.projectChartOwnship) {
      marker.classList.add("hidden");
      return;
    }
    var p = getPlaneState();
    if (!p.valid) {
      marker.classList.add("hidden");
      return;
    }
    var proj = nav.projectChartOwnship(page, p.lat, p.lon, p.hdgTrue);
    if (!proj || !proj.inside || !isFinite(proj.xFrac) || !isFinite(proj.yFrac)) {
      marker.classList.add("hidden");
      return;
    }
    marker.classList.remove("hidden");
    marker.style.left = (proj.xFrac * 100).toFixed(3) + "%";
    marker.style.top = (proj.yFrac * 100).toFixed(3) + "%";
    marker.style.transform = "translate(-50%, -50%) rotate(" + proj.rotDeg.toFixed(1) + "deg) scale(" + (1 / Math.max(0.85, Math.sqrt(st.chartZoom))).toFixed(3) + ")";
  }
  function showCurrentChartPage() {
    var page = st.pages[st.pageIdx];
    var ph = q("chPlaceholder");
    clearChartTimer();
    activeChartReq = null;
    if (!page || !nav || !nav.pickChartPageUrl || !chartViewer) {
      if (ph) {
        ph.textContent = t.noPageImg;
        ph.classList.remove("hidden");
      }
      q("chStage").classList.add("hidden");
      return;
    }
    var picked = nav.pickChartPageUrl(page, st.chartDark);
    st.chartIsDarkAsset = !!picked.isDarkAsset;
    if (!picked.url) {
      if (ph) {
        ph.textContent = t.noPageImg;
        ph.classList.remove("hidden");
      }
      q("chStage").classList.add("hidden");
      return;
    }
    st.chartNatW = page.width || 0;
    st.chartNatH = page.height || 0;
    activeChartReq = {
      seq: ++chartReqSeq,
      url: picked.url,
      isDarkAsset: !!picked.isDarkAsset,
      altUrl: picked.altUrl || "",
      altIsDarkAsset: !!picked.altIsDarkAsset,
      triedAlt: false,
      triedRecreate: false
    };
    syncToolbar();
    startChartRequest(activeChartReq, null);
  }
  function openChart(chartMeta) {
    if (!chartMeta || !chartMeta.guid || !nav || !nav.getChartPages) return;
    st.selectedChart = {
      guid: chartMeta.guid,
      name: chartMeta.name,
      type: chartMeta.type,
      icao: chartMeta.icao || st.icao,
      provider: chartMeta.provider || st.provider,
      geoReferenced: !!chartMeta.geoReferenced
    };
    st.pages = [];
    st.pageIdx = 0;
    st.chartZoom = 1.0;
    st.chartRot = 0;
    st.chartPanX = 0;
    st.chartPanY = 0;
    st.chartImgSrc = "";
    st.chartLoading = true;
    q("chViewTitle").textContent = st.selectedChart.icao + " - " + st.selectedChart.name;
    q("chStage").classList.add("hidden");
    var ph = q("chPlaceholder");
    ph.textContent = t.loadingChart + " " + chartMeta.name + "...";
    ph.classList.remove("hidden");
    renderChartList();
    renderPinBar();
    syncToolbar();
    var seq = ++chartPageSeq;
    nav.getChartPages(chartMeta.guid).then(function (res) {
      if (destroyed || seq !== chartPageSeq) return;
      st.pages = (res && res.pages) ? res.pages : [];
      st.pageIdx = 0;
      if (!st.pages.length) {
        st.chartLoading = false;
        ph.textContent = t.noPageImg;
        syncToolbar();
        return;
      }
      showCurrentChartPage();
    }).catch(function () {
      if (destroyed || seq !== chartPageSeq) return;
      st.chartLoading = false;
      ph.textContent = t.errChartView;
      syncToolbar();
    });
  }
  function loadAirportCharts(icao, providerOverride) {
    var code = String(icao || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    if (code.length < 3) {
      efb.toast(t.toastBadIcao);
      return;
    }
    st.icao = code;
    if (providerOverride) st.provider = providerOverride;
    st.rwyFilter = "";
    st.indexLoading = true;
    st.indexErr = "";
    st.indexData = null;
    if (st.catFilter === "PIN") st.catFilter = "ALL";
    syncToolbar();
    renderChartList(true);
    if (!nav || !nav.getChartIndex) {
      st.indexLoading = false;
      st.indexErr = t.errNoBridge;
      renderChartList(true);
      return;
    }
    var seq = ++chartIdxSeq;
    nav.getChartIndex(code, st.provider).then(function (res) {
      if (destroyed || seq !== chartIdxSeq) return;
      st.indexLoading = false;
      st.indexData = res || { ident: code, provider: st.provider, categories: [], total: 0 };
      renderRwyChips();
      renderChartList(true);
      syncToolbar();
    }).catch(function () {
      if (destroyed || seq !== chartIdxSeq) return;
      st.indexLoading = false;
      st.indexErr = t.errIndex;
      renderChartList(true);
      syncToolbar();
    });
  }
  function getFlatCharts() {
    if (st.catFilter === "PIN") {
      return st.pins.slice();
    }
    if (!st.indexData || !st.indexData.categories) return [];
    var out = [];
    for (var i = 0; i < st.indexData.categories.length; i++) {
      var cat = st.indexData.categories[i];
      for (var j = 0; j < cat.charts.length; j++) {
        var c = cat.charts[j];
        var grp = classifyType(c.type || cat.name);
        if (st.catFilter !== "ALL" && grp !== st.catFilter) continue;
        if (st.rwyFilter && (!c.runways || c.runways.indexOf(st.rwyFilter) < 0)) continue;
        out.push({
          guid: c.guid,
          type: c.type || cat.name,
          name: c.name,
          icao: st.indexData.ident,
          provider: st.indexData.provider,
          geoReferenced: !!c.geoReferenced,
          runways: c.runways || []
        });
      }
    }
    return out;
  }
  function renderRwyChips() {
    var row = q("chRwyRow");
    if (!row) return;
    if (st.catFilter === "PIN" || !st.indexData || !st.indexData.categories) {
      row.innerHTML = "";
      row.classList.add("hidden");
      return;
    }
    var rwys = [];
    var seen = {};
    for (var i = 0; i < st.indexData.categories.length; i++) {
      var list = st.indexData.categories[i].charts || [];
      for (var j = 0; j < list.length; j++) {
        var rs = list[j].runways || [];
        for (var k = 0; k < rs.length; k++) {
          if (rs[k] && !seen[rs[k]]) {
            seen[rs[k]] = true;
            rwys.push(rs[k]);
          }
        }
      }
    }
    if (!rwys.length) {
      row.innerHTML = "";
      row.classList.add("hidden");
      return;
    }
    rwys.sort();
    row.classList.remove("hidden");
    var html = '<div class="w2k-btn ch-rwy-btn' + (st.rwyFilter === "" ? " pushed" : "") + '" data-rwy="" data-input-group="TU154_EFB">' + t.rwyAll + '</div>';
    var lim = Math.min(rwys.length, 6);
    for (var r = 0; r < lim; r++) {
      var rn = rwys[r];
      html += '<div class="w2k-btn ch-rwy-btn' + (st.rwyFilter === rn ? " pushed" : "") + '" data-rwy="' + esc(rn) + '" data-input-group="TU154_EFB">' + esc(rn) + '</div>';
    }
    row.innerHTML = html;
    var btns = row.querySelectorAll("[data-rwy]");
    for (var b = 0; b < btns.length; b++) {
      (function (el) {
        efb.press(el, function () {
          st.rwyFilter = el.getAttribute("data-rwy") || "";
          renderRwyChips();
          renderChartList(true);
        });
      })(btns[b]);
    }
  }
  function updateListFoot() {
    var cntEl = q("chListCount");
    var wrap = q("chListWrap");
    if (!cntEl || !wrap) return;
    var n = renderedListItems.length;
    if (!n) {
      cntEl.textContent = "0";
      return;
    }
    var maxScroll = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
    if (maxScroll <= 4) {
      cntEl.textContent = n + " charts";
    } else {
      var pct = Math.round((wrap.scrollTop / maxScroll) * 100);
      cntEl.textContent = n + " charts (" + pct + "%)";
    }
  }
  function renderChartList(resetScroll) {
    var wrap = q("chListWrap");
    if (!wrap) return;
    var prevTop = resetScroll ? 0 : wrap.scrollTop;
    renderedListItems = [];
    if (st.indexLoading && st.catFilter !== "PIN") {
      wrap.innerHTML = '<div class="ch-list-msg">' + t.loadingIdx + ' ' + esc(st.icao) + ' (' + esc(st.provider) + ')...</div>';
      updateListFoot();
      return;
    }
    if (st.indexErr && st.catFilter !== "PIN") {
      wrap.innerHTML = '<div class="ch-list-msg warn">' + esc(st.indexErr) + '</div>';
      updateListFoot();
      return;
    }
    var items = getFlatCharts();
    if (!items.length) {
      var msg = st.catFilter === "PIN"
        ? t.noPins
        : (!st.icao ? t.enterIcaoHint : (t.noChartsFor + " " + st.icao + " (" + st.provider + ")"));
      wrap.innerHTML = '<div class="ch-list-msg">' + esc(msg) + '</div>';
      updateListFoot();
      return;
    }
    renderedListItems = items;
    var html = "";
    var activeGuid = st.selectedChart ? st.selectedChart.guid : "";
    for (var i = 0; i < items.length; i++) {
      var c = items[i];
      var sel = c.guid === activeGuid ? " sel" : "";
      var geo = c.geoReferenced ? '<span class="ch-geo-dot" title="Geo-referenced">GPS</span>' : '';
      var sub = (st.catFilter === "PIN" && c.icao) ? ('<span class="ch-item-icao">' + esc(c.icao) + '</span>') : '';
      html +=
        '<div class="ch-list-item' + sel + '" data-idx="' + i + '" data-input-group="TU154_EFB">' +
          '<span class="ch-badge ' + badgeClass(c.type) + '">' + esc(c.type.slice(0, 5)) + '</span>' +
          sub +
          '<span class="ch-item-name">' + esc(c.name) + '</span>' +
          geo +
        '</div>';
    }
    wrap.innerHTML = html;
    wrap.scrollTop = prevTop;
    updateListFoot();
  }
  function renderPinBar() {
    var bar = q("chPinBar");
    if (!bar) return;
    if (!st.pins.length) {
      bar.innerHTML = "";
      bar.classList.add("hidden");
      return;
    }
    bar.classList.remove("hidden");
    var activeGuid = st.selectedChart ? st.selectedChart.guid : "";
    var html = "";
    for (var i = 0; i < st.pins.length; i++) {
      var p = st.pins[i];
      var pushed = p.guid === activeGuid ? " pushed" : "";
      var shortNm = (p.icao ? p.icao + " " : "") + (p.name || p.type);
      if (shortNm.length > 22) shortNm = shortNm.slice(0, 21) + "..";
      html += '<div class="w2k-btn ch-pin-tab' + pushed + '" data-pin="' + i + '" data-input-group="TU154_EFB">' +
        '<span class="ch-badge sm ' + badgeClass(p.type) + '">' + esc(String(p.type || "").slice(0, 4)) + '</span>' +
        '<span>' + esc(shortNm) + '</span></div>';
    }
    bar.innerHTML = html;
    var tabs = bar.querySelectorAll("[data-pin]");
    for (var j = 0; j < tabs.length; j++) {
      (function (el, pinItem) {
        efb.press(el, function () {
          openChart(pinItem);
        });
      })(tabs[j], st.pins[j]);
    }
  }
  function togglePinCurrent() {
    if (!st.selectedChart) return;
    var idx = -1;
    for (var i = 0; i < st.pins.length; i++) {
      if (st.pins[i].guid === st.selectedChart.guid) { idx = i; break; }
    }
    if (idx >= 0) {
      st.pins.splice(idx, 1);
    } else {
      if (st.pins.length >= 4) st.pins.shift();
      st.pins.push({
        guid: st.selectedChart.guid,
        name: st.selectedChart.name,
        type: st.selectedChart.type,
        icao: st.selectedChart.icao,
        provider: st.selectedChart.provider,
        geoReferenced: st.selectedChart.geoReferenced
      });
    }
    savePins();
    renderPinBar();
    if (st.catFilter === "PIN") renderChartList();
    syncToolbar();
  }
  function loadNearestAirport() {
    if (!nav || !nav.nearestAirports) {
      efb.toast(t.errNoBridge);
      return;
    }
    var p = getPlaneState();
    efb.toast(t.searchingNear);
    nav.nearestAirports(p.lat, p.lon, 120000, 3).then(function (list) {
      if (destroyed) return;
      if (list && list.length && list[0].ident) {
        loadAirportCharts(list[0].ident);
      } else {
        efb.toast(t.noNearApt);
      }
    }).catch(function () {
      if (!destroyed) efb.toast(t.noNearApt);
    });
  }
  // Bind Controls & Gestures
  efb.press(q("chModeMap"), function () {
    st.mode = "map";
    syncToolbar();
    drawMap();
  });
  efb.press(q("chModeCharts"), function () {
    st.mode = "charts";
    syncToolbar();
    if (!st.icao) {
      var ofp = efb.getOfp();
      if (ofp && ofp.dep && ofp.dep !== "----") {
        loadAirportCharts(ofp.dep);
      } else if (ofp && ofp.arr && ofp.arr !== "----") {
        loadAirportCharts(ofp.arr);
      } else {
        loadNearestAirport();
      }
    } else if (!st.indexData && !st.indexLoading) {
      loadAirportCharts(st.icao);
    } else {
      renderRwyChips();
      renderChartList();
      renderPinBar();
      updateChartTransform();
      updateChartOwnship();
    }
  });
  // Map style buttons
  var styleEls = host.querySelectorAll("[data-style]");
  for (var si = 0; si < styleEls.length; si++) {
    (function (el) {
      efb.press(el, function () {
        st.mapStyle = el.getAttribute("data-style") || "topo";
        if (bingHandle) bingHandle.setStyle(st.mapStyle, efb.theme === "night");
        lastBingKey = "";
        syncToolbar();
        drawMap();
      });
    })(styleEls[si]);
  }
  efb.press(q("chMapOrient"), function () {
    st.northUp = !st.northUp;
    syncToolbar();
    drawMap();
  });
  efb.press(q("chMapRte"), function () {
    st.showRoute = !st.showRoute;
    syncToolbar();
    drawMap();
  });
  efb.press(q("chMapNav"), function () {
    st.showNav = !st.showNav;
    syncToolbar();
    drawMap();
  });
  efb.press(q("chMapCtr"), function () {
    st.followPlane = true;
    lastBingKey = "";
    syncToolbar();
    drawMap();
  });
  efb.press(q("chMapZIn"), function () {
    if (st.rangeIdx > 0) {
      st.rangeIdx--;
      lastBingKey = "";
      syncToolbar();
      drawMap();
    }
  });
  efb.press(q("chMapZOut"), function () {
    if (st.rangeIdx < RANGES_NM.length - 1) {
      st.rangeIdx++;
      lastBingKey = "";
      syncToolbar();
      drawMap();
    }
  });
  // Map drag pan + wheel zoom
  var mapStage = q("chMapStage");
  mapStage.addEventListener("mousedown", function (e) {
    if (!e) return;
    mapDrag = {
      x: e.clientX,
      y: e.clientY,
      cLat: st.centerLat,
      cLon: st.centerLon
    };
  });
  mapStage.addEventListener("wheel", function (e) {
    if (!e) return;
    if (e.preventDefault) e.preventDefault();
    if (e.deltaY < 0 && st.rangeIdx > 0) {
      st.rangeIdx--;
      lastBingKey = "";
      syncToolbar();
      drawMap();
    } else if (e.deltaY > 0 && st.rangeIdx < RANGES_NM.length - 1) {
      st.rangeIdx++;
      lastBingKey = "";
      syncToolbar();
      drawMap();
    }
  });
  // Charts bar buttons
  efb.press(q("chBtnList"), function () {
    st.sidebarOpen = !st.sidebarOpen;
    syncToolbar();
    updateChartTransform();
  });
  efb.press(q("chBtnIcao"), function () {
    if (typeof efb.openIcaoKeyboard === "function") {
      efb.openIcaoKeyboard(t.kbTitle, st.icao || "", function (val) {
        if (val && val.length >= 3) loadAirportCharts(val);
      });
    }
  });
  efb.press(q("chBtnDep"), function () {
    var ofp = efb.getOfp();
    if (ofp && ofp.dep && ofp.dep !== "----") loadAirportCharts(ofp.dep);
    else efb.toast(t.toastNoOfp);
  });
  efb.press(q("chBtnArr"), function () {
    var ofp = efb.getOfp();
    if (ofp && ofp.arr && ofp.arr !== "----") loadAirportCharts(ofp.arr);
    else efb.toast(t.toastNoOfp);
  });
  efb.press(q("chBtnNear"), function () {
    loadNearestAirport();
  });
  efb.press(q("chBtnReload"), function () {
    if (st.icao) loadAirportCharts(st.icao);
    else loadNearestAirport();
  });
  var provEls = host.querySelectorAll("[data-prov]");
  for (var pi = 0; pi < provEls.length; pi++) {
    (function (el) {
      efb.press(el, function () {
        var pr = el.getAttribute("data-prov") || "LIDO";
        if (pr !== st.provider) {
          st.provider = pr;
          if (st.icao) loadAirportCharts(st.icao, pr);
          else syncToolbar();
        }
      });
    })(provEls[pi]);
  }
  var catEls = host.querySelectorAll("[data-cat]");
  for (var ci = 0; ci < catEls.length; ci++) {
    (function (el) {
      efb.press(el, function () {
        st.catFilter = el.getAttribute("data-cat") || "ALL";
        renderRwyChips();
        renderChartList(true);
        syncToolbar();
      });
    })(catEls[ci]);
  }
  // Chart sidebar drag-scroll + button scroll
  var chListWrap = q("chListWrap");
  listScroll = efb.bindScrollList(chListWrap, {
    onScroll: updateListFoot,
    onTap: function (target) {
      var node = target;
      while (node && node !== chListWrap) {
        if (node.getAttribute && node.getAttribute("data-idx") !== null) {
          var idx = Number(node.getAttribute("data-idx"));
          if (isFinite(idx) && renderedListItems[idx]) {
            openChart(renderedListItems[idx]);
          }
          return;
        }
        node = node.parentNode;
      }
    }
  });
  efb.press(q("chListUp"), function () { if (listScroll) listScroll.scrollBy(-180); });
  efb.press(q("chListDn"), function () { if (listScroll) listScroll.scrollBy(180); });
  // Chart viewer toolbar
  efb.press(q("chZIn"), function () {
    st.chartZoom = Math.min(3.5, Math.round((st.chartZoom + 0.25) * 100) / 100);
    syncToolbar();
    updateChartTransform();
    updateChartOwnship();
  });
  efb.press(q("chZOut"), function () {
    st.chartZoom = Math.max(0.6, Math.round((st.chartZoom - 0.25) * 100) / 100);
    if (st.chartZoom <= 1.0) { st.chartPanX = 0; st.chartPanY = 0; }
    syncToolbar();
    updateChartTransform();
    updateChartOwnship();
  });
  efb.press(q("chZFit"), function () {
    st.chartZoom = 1.0;
    st.chartPanX = 0;
    st.chartPanY = 0;
    syncToolbar();
    updateChartTransform();
    updateChartOwnship();
  });
  efb.press(q("chRotBtn"), function () {
    st.chartRot = (st.chartRot + 90) % 360;
    st.chartPanX = 0;
    st.chartPanY = 0;
    syncToolbar();
    updateChartTransform();
  });
  efb.press(q("chThemeBtn"), function () {
    st.chartDark = !st.chartDark;
    st.chartDarkManual = true;
    syncToolbar();
    if (st.pages.length) showCurrentChartPage();
  });
  efb.press(q("chOwnBtn"), function () {
    st.chartShowOwnship = !st.chartShowOwnship;
    syncToolbar();
    updateChartOwnship();
  });
  efb.press(q("chPinBtn"), function () {
    togglePinCurrent();
  });
  efb.press(q("chPgPrev"), function () {
    if (st.pageIdx > 0) {
      st.pageIdx--;
      st.chartPanX = 0;
      st.chartPanY = 0;
      showCurrentChartPage();
    }
  });
  efb.press(q("chPgNext"), function () {
    if (st.pageIdx < st.pages.length - 1) {
      st.pageIdx++;
      st.chartPanX = 0;
      st.chartPanY = 0;
      showCurrentChartPage();
    }
  });
  // Chart image natural dimensions & error callbacks
  q("chImg").addEventListener("load", function () {
    if (destroyed) return;
    var img = q("chImg");
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      st.chartNatW = img.naturalWidth;
      st.chartNatH = img.naturalHeight;
    }
    updateChartTransform();
    updateChartOwnship();
  });
  q("chImg").addEventListener("error", function () {
    if (destroyed || !st.chartImgSrc) return;
    if (activeChartReq) {
      fallbackOrFailChart(activeChartReq, "img");
    }
  });
  // Chart viewport drag pan + wheel zoom
  var chVp = q("chViewport");
  chVp.addEventListener("mousedown", function (e) {
    if (!e || !st.selectedChart) return;
    chartDrag = { x: e.clientX, y: e.clientY, px: st.chartPanX, py: st.chartPanY };
  });
  chVp.addEventListener("wheel", function (e) {
    if (!e || !st.selectedChart) return;
    if (e.preventDefault) e.preventDefault();
    var step = e.deltaY < 0 ? 0.2 : -0.2;
    st.chartZoom = Math.max(0.6, Math.min(3.5, Math.round((st.chartZoom + step) * 100) / 100));
    if (st.chartZoom <= 1.0) { st.chartPanX = 0; st.chartPanY = 0; }
    syncToolbar();
    updateChartTransform();
    updateChartOwnship();
  });
  // Shared mousemove/mouseup handlers on window (cleaned up in destroy)
  function onWinMove(e) {
    if (!e) return;
    if (mapDrag) {
      var dx = e.clientX - mapDrag.x;
      var dy = e.clientY - mapDrag.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        st.followPlane = false;
        var p = getPlaneState();
        var rangeNm = RANGES_NM[st.rangeIdx];
        var rotRad = (st.northUp ? 0 : -p.trkTrue) * DEG;
        var scaleF = mapScaleFactor(mapDrag.cLat, rangeNm);
        // Unrotate screen drag back to North-Up Mercator delta
        var c = Math.cos(-rotRad);
        var s = Math.sin(-rotRad);
        var ux = dx * c - dy * s;
        var uy = dx * s + dy * c;
        st.centerLon = mapDrag.cLon - (ux / scaleF) / DEG;
        st.centerLat = Math.max(-82, Math.min(82, invMercY(mercY(mapDrag.cLat) + uy / scaleF)));
        syncToolbar();
        drawMap();
      }
    } else if (chartDrag) {
      st.chartPanX = chartDrag.px + (e.clientX - chartDrag.x);
      st.chartPanY = chartDrag.py + (e.clientY - chartDrag.y);
      updateChartTransform();
    }
  }
  function onWinUp() {
    mapDrag = null;
    chartDrag = null;
  }
  window.addEventListener("mousemove", onWinMove);
  window.addEventListener("mouseup", onWinUp);
  // Initialize
  var p0 = getPlaneState();
  if (p0.valid && st.followPlane) {
    st.centerLat = p0.lat;
    st.centerLon = p0.lon;
  }
  initBing();
  initChartViewer();
  renderRwyChips();
  renderChartList();
  renderPinBar();
  syncToolbar();
  if (st.mode === "map") {
    drawMap();
  } else if (st.selectedChart) {
    q("chViewTitle").textContent = st.selectedChart.icao + " - " + st.selectedChart.name;
    if (st.chartImgSrc) applyChartImage(st.chartImgSrc);
    else if (st.pages.length) showCurrentChartPage();
  }
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(function () {
      if (destroyed) return;
      if (st.mode === "map") {
        syncMapSize();
        drawMap();
      } else {
        updateChartTransform();
        updateChartOwnship();
        updateListFoot();
      }
    });
  }
  return {
    update: function () {
      if (destroyed) return;
      if (efb.theme !== lastTheme) {
        lastTheme = efb.theme;
        if (bingHandle) bingHandle.setStyle(st.mapStyle, efb.theme === "night");
        if (!st.chartDarkManual) {
          st.chartDark = efb.theme === "night";
          if (st.mode === "charts" && st.pages.length) showCurrentChartPage();
        }
        syncToolbar();
      }
      if (st.mode === "map") {
        drawMap();
      } else {
        updateChartOwnship();
      }
    },
    onResize: function () {
      if (destroyed) return;
      if (st.mode === "map") {
        syncMapSize();
        drawMap();
      } else {
        updateChartTransform();
        updateChartOwnship();
        updateListFoot();
      }
    },
    destroy: function () {
      destroyed = true;
      clearChartTimer();
      window.removeEventListener("mousemove", onWinMove);
      window.removeEventListener("mouseup", onWinUp);
      if (listScroll) {
        try { listScroll.destroy(); } catch (e) {}
        listScroll = null;
      }
      if (bingHandle) {
        try { bingHandle.detach(); } catch (e) {}
        bingHandle = null;
      }
      if (chartViewer) {
        try { chartViewer.detach(); } catch (e) {}
        chartViewer = null;
      }
    }
  };
}
