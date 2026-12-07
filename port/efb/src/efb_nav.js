import {
  AirportUtils,
  AltitudeRestrictionType,
  BuiltInChartProvider,
  ChartsClient,
  EventBus,
  FacilityLoader,
  FacilityRepository,
  FacilitySearchType,
  FacilityType,
  FixTypeFlags,
  ICAO,
  RunwayUtils,
} from '@microsoft/msfs-sdk';
const M_FT = 3.280839895;
let loader = null;
let routeReady = null;
let syncCallbacks = [];
let syncAttached = false;
async function init() {
  if (!loader) {
    loader = new FacilityLoader(FacilityRepository.getRepository(new EventBus()));
    await loader.awaitInitialization();
  }
  return loader;
}
function routeListener() {
  if (!routeReady) {
    routeReady = new Promise((res, rej) => {
      try {
        const l = RegisterViewListener('JS_LISTENER_PLANNEDROUTE', () => {
          if (l && typeof l.on === 'function' && !syncAttached) {
            syncAttached = true;
            try {
              l.on('AvionicsRouteSync', (route) => {
                for (let i = 0; i < syncCallbacks.length; i++) {
                  try { syncCallbacks[i](route); } catch (e) {   }
                }
              });
            } catch (e) {   }
          }
          res(l);
        });
      } catch (e) {
        rej(e);
      }
      setTimeout(() => rej(new Error('planned route listener timeout')), 8000);
    }).catch((e) => {
      routeReady = null;
      throw e;
    });
  }
  return routeReady;
}
function onRouteSync(cb) {
  if (typeof cb !== 'function') return () => {};
  syncCallbacks.push(cb);
  // Kick listener registration lazily (safe if called in sim; no-op if Coherent absent)
  if (typeof RegisterViewListener === 'function') {
    routeListener().catch(() => {});
  }
  return () => {
    syncCallbacks = syncCallbacks.filter((fn) => fn !== cb);
  };
}
function idOf(v) {
  return v && v.ident ? String(v.ident).trim() : '';
}
function legAltFt(leg) {
  if (!leg) return null;
  const desc = leg.altDesc;
  if (!desc || desc === AltitudeRestrictionType.Unused) return null;
  const a1 = Number(leg.altitude1) || 0;
  const a2 = Number(leg.altitude2) || 0;
  if (desc === AltitudeRestrictionType.Between) {
    const m = (a1 > 0 && a2 > 0) ? Math.min(a1, a2) : (a1 > 0 ? a1 : a2);
    return m > 0 ? Math.round(m * M_FT) : null;
  }
  return a1 > 0 ? Math.round(a1 * M_FT) : null;
}
async function facOf(icao) {
  try {
    if (!ICAO.isValueFacility(icao)) return null;
    return await (await init()).getFacility(ICAO.getFacilityTypeFromValue(icao), icao);
  } catch (e) {
    return null;
  }
}
function rwyMatch(t, rid) {
  if (!rid || !rid.number) return false;
  let letter = '';
  try { letter = RunwayUtils.getDesignatorLetter(t.runwayDesignation) || ''; } catch (e) {   }
  return String(t.runwayNumber) === String(parseInt(rid.number, 10)) && letter === (rid.designator || '');
}
async function legsFixes(legs, out, phase) {
  for (const leg of legs || []) {
    const flags = Number(leg.fixTypeFlags) || 0;
    const isFaf = (flags & FixTypeFlags.FAF) !== 0;
    const isIaf = (flags & FixTypeFlags.IAF) !== 0;
    const isIf = (flags & FixTypeFlags.IF) !== 0;
    const isMap = (flags & FixTypeFlags.MAP) !== 0;
    const altFt = legAltFt(leg);
    const ic = leg.fixIcaoStruct;
    if (ic && ICAO.isValueFacility(ic)) {
      const f = await facOf(ic);
      if (f && isFinite(f.lat) && isFinite(f.lon)) {
        out.push({
          ident: idOf(ic) || f.name || 'WPT',
          lat: f.lat,
          lon: f.lon,
          icao: ic,
          altFt,
          isFaf,
          isIaf,
          isIf,
          isMap,
          phase,
        });
        continue;
      }
    }
    if (isFinite(leg.lat) && isFinite(leg.lon) && (Math.abs(leg.lat) > 1e-4 || Math.abs(leg.lon) > 1e-4)) {
      out.push({
        ident: idOf(ic) || 'FIX',
        lat: leg.lat,
        lon: leg.lon,
        icao: null,
        altFt,
        isFaf,
        isIaf,
        isIf,
        isMap,
        phase,
      });
    }
  }
}
async function airwayFixes(prev, leg, out) {
  try {
    const l = await init();
    const entry = await l.getFacility(FacilityType.Intersection, prev);
    const seg = entry && entry.routes ? entry.routes.find((r) => r.name === leg.via) : null;
    if (!seg) return false;
    const aw = await l.getAirway(leg.via, seg.type, prev);
    const w = aw && aw.waypoints ? aw.waypoints : [];
    const i0 = w.findIndex((x) => ICAO.valueEquals(x.icaoStruct, prev) || idOf(x.icaoStruct) === idOf(prev));
    const i1 = w.findIndex((x) => ICAO.valueEquals(x.icaoStruct, leg.fixIcao) || idOf(x.icaoStruct) === idOf(leg.fixIcao));
    if (i0 < 0 || i1 < 0 || i0 === i1) return false;
    const step = i1 > i0 ? 1 : -1;
    for (let k = i0 + step; k !== i1 + step; k += step) {
      out.push({
        ident: idOf(w[k].icaoStruct),
        lat: w[k].lat,
        lon: w[k].lon,
        icao: w[k].icaoStruct,
        altFt: null,
        isFaf: false,
        isIaf: false,
        isIf: false,
        isMap: false,
        phase: 'enr',
      });
    }
    return true;
  } catch (e) {
    return false;
  }
}
// Airports within radiusM metres of lat/lon, sorted nearest first.
async function nearestAirports(lat, lon, radiusM, max) {
  const l = await init();
  const session = await l.startNearestSearchSessionWithIcaoStructs(FacilitySearchType.Airport);
  const r = await session.searchNearest(lat, lon, radiusM, max || 10);
  const out = [];
  for (const icao of r.added || []) {
    let d = 1e9;
    let elevFt = 0;
    let name = '';
    try {
      const f = await l.getFacility(FacilityType.Airport, icao, 0);
      if (f) {
        const dy = (f.lat - lat) * 60;
        const dx = (f.lon - lon) * 60 * Math.cos((lat * Math.PI) / 180);
        d = Math.hypot(dx, dy);
        elevFt = Math.round((f.altitude || 0) * M_FT);
        name = f.name || '';
      }
    } catch (e) {   }
    out.push({ icao, ident: icao.ident, distNm: d, elevFt, name });
  }
  out.sort((p, q) => p.distNm - q.distNm);
  return out;
}
// Lookup an airport by 3-4 character ICAO ident: { icao, ident, elevFt, lat, lon, name } or null.
async function airportByIdent(ident) {
  const id = String(ident || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(id)) return null;
  try {
    const icao = ICAO.value('A', '', '', id);
    const f = await (await init()).getFacility(FacilityType.Airport, icao);
    if (!f) return null;
    return {
      icao,
      ident: id,
      elevFt: Math.round((f.altitude || 0) * M_FT),
      lat: f.lat,
      lon: f.lon,
      name: f.name || '',
    };
  } catch (e) {
    return null;
  }
}
// One-way runways of an airport: [{ name, courseTrue, lengthFt, elevFt, slopePct, lat, lon, ident }].
async function runways(icao) {
  const l = await init();
  const apt = await l.getFacility(FacilityType.Airport, icao);
  if (!apt) return [];
  return RunwayUtils.getOneWayRunwaysFromAirport(apt).map((r) => {
    const lengthFt = Math.floor((r.length - r.startThresholdLength - r.endThresholdLength) * M_FT + 0.5);
    const elevFt = r.elevation * M_FT;
    const endFt = r.elevationEnd * M_FT;
    return {
      name: r.designation,
      courseTrue: r.course,
      lengthFt,
      elevFt: Math.round(elevFt),
      slopePct: lengthFt > 0 ? Math.floor(((endFt - elevFt) / lengthFt) * 100 * 10 + 0.5) / 10 : 0,
      lat: r.latitude,
      lon: r.longitude,
      ident: apt.icaoStruct ? apt.icaoStruct.ident : '',
    };
  });
}
function parseCruiseFt(r) {
  const ca = r && r.cruiseAltitude;
  if (ca && ca.altitude > 0) {
    return Math.round(ca.isFlightLevel ? ca.altitude * 100 : ca.altitude);
  }
  return 0;
}
// Lightweight route summary from MSFS 2024 EFB / World Map (cruiseFt, dep/dest ICAO & elevation).
async function plannedRoute(rawRoute) {
  let r = rawRoute;
  if (!r) {
    await routeListener();
    r = await Coherent.call('GET_EFB_ROUTE');
  }
  if (!r) return null;
  const out = {
    cruiseFt: parseCruiseFt(r),
    dep: '',
    depElevFt: null,
    dest: '',
    destElevFt: null,
  };
  const l = await init();
  const orig = r.departureAirport;
  if (orig && ICAO.isValue(orig) && orig.ident) {
    out.dep = orig.ident;
    try {
      const apt = await l.getFacility(FacilityType.Airport, orig);
      if (apt) out.depElevFt = Math.round((apt.altitude || 0) * M_FT);
    } catch (e) {   }
  }
  const d = r.destinationAirport;
  if (d && ICAO.isValue(d) && d.ident) {
    out.dest = d.ident;
    try {
      const apt = await l.getFacility(FacilityType.Airport, d);
      if (apt) out.destElevFt = Math.round((apt.altitude || 0) * M_FT);
    } catch (e) {   }
  }
  return out;
}
// Full positioned flight plan from MSFS 2024 EFB / World Map
async function plannedFixes(rawRoute) {
  let r = rawRoute;
  if (!r) {
    await routeListener();
    r = await Coherent.call('GET_EFB_ROUTE');
  }
  if (!r) return null;
  const out = [];
  const l = await init();
  const depIcao = r.departureAirport;
  const destIcao = r.destinationAirport;
  let dep = null;
  let dest = null;
  try { if (ICAO.isValueFacility(depIcao)) dep = await l.getFacility(FacilityType.Airport, depIcao); } catch (e) {   }
  try { if (ICAO.isValueFacility(destIcao)) dest = await l.getFacility(FacilityType.Airport, destIcao); } catch (e) {   }
  const depElevFt = dep ? Math.round((dep.altitude || 0) * M_FT) : 0;
  const destElevFt = dest ? Math.round((dest.altitude || 0) * M_FT) : 0;
  if (dep && isFinite(dep.lat) && isFinite(dep.lon)) {
    out.push({
      ident: dep.icaoStruct ? idOf(dep.icaoStruct) : (idOf(depIcao) || 'DEP'),
      lat: dep.lat,
      lon: dep.lon,
      icao: dep.icaoStruct || depIcao,
      altFt: depElevFt,
      isFaf: false,
      isIaf: false,
      isIf: false,
      isMap: false,
      phase: 'dep',
    });
  }
  // SID
  if (dep && r.departure) {
    const p = (dep.departures || []).find((d) => d.name === r.departure);
    if (p) {
      const rt = (p.runwayTransitions || []).find((t) => rwyMatch(t, r.departureRunway));
      if (rt) await legsFixes(rt.legs, out, 'sid');
      await legsFixes(p.commonLegs, out, 'sid');
      const et = (p.enRouteTransitions || []).find((t) => t.name === r.departureTransition);
      if (et) await legsFixes(et.legs, out, 'sid');
    }
  }
  let prev = null;
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].phase === 'sid' && out[i].icao) { prev = out[i].icao; break; }
  }
  for (const leg of r.enroute || []) {
    if (leg.isPpos) continue;
    if (leg.hasLatLon && isFinite(leg.lat) && isFinite(leg.lon)) {
      out.push({
        ident: leg.name || 'LL',
        lat: leg.lat,
        lon: leg.lon,
        icao: null,
        altFt: null,
        isFaf: false,
        isIaf: false,
        isIf: false,
        isMap: false,
        phase: 'enr',
      });
      prev = null;
      continue;
    }
    if (!ICAO.isValueFacility(leg.fixIcao)) continue;
    if (leg.via && prev && (await airwayFixes(prev, leg, out))) {
      prev = leg.fixIcao;
      continue;
    }
    const f = await facOf(leg.fixIcao);
    if (f && isFinite(f.lat) && isFinite(f.lon)) {
      out.push({
        ident: idOf(leg.fixIcao) || leg.name || 'WPT',
        lat: f.lat,
        lon: f.lon,
        icao: leg.fixIcao,
        altFt: null,
        isFaf: false,
        isIaf: false,
        isIf: false,
        isMap: false,
        phase: 'enr',
      });
    }
    prev = leg.fixIcao;
  }
  // STAR
  if (dest && r.arrival) {
    const p = (dest.arrivals || []).find((d) => d.name === r.arrival);
    if (p) {
      const et = (p.enRouteTransitions || []).find((t) => t.name === r.arrivalTransition);
      if (et) await legsFixes(et.legs, out, 'star');
      await legsFixes(p.commonLegs, out, 'star');
      const rt = (p.runwayTransitions || []).find((t) => rwyMatch(t, r.destinationRunway));
      if (rt) await legsFixes(rt.legs, out, 'star');
    }
  }
  // Approach (transition + finalLegs up to runway/MAP; excludes missed approach)
  const app = [];
  let approachName = '';
  if (dest && r.approach && r.approach.type) {
    try {
      const ix = AirportUtils.findApproachIndexesFromIdentifier(dest, r.approach, r.approachTransition || '');
      const ap = ix && ix.approachIndex >= 0 ? (dest.approaches || [])[ix.approachIndex] : null;
      if (ap) {
        approachName = ap.name || '';
        if (ix.transitionIndex >= 0 && ap.transitions && ap.transitions[ix.transitionIndex]) {
          await legsFixes(ap.transitions[ix.transitionIndex].legs, app, 'app');
        }
        await legsFixes(ap.finalLegs, app, 'app');
      }
    } catch (e) {   }
    for (const f of app) out.push(f);
  }
  // Destination airport
  if (dest && isFinite(dest.lat) && isFinite(dest.lon)) {
    out.push({
      ident: dest.icaoStruct ? idOf(dest.icaoStruct) : (idOf(destIcao) || 'DEST'),
      lat: dest.lat,
      lon: dest.lon,
      icao: dest.icaoStruct || destIcao,
      altFt: destElevFt,
      isFaf: false,
      isIaf: false,
      isIf: false,
      isMap: false,
      phase: 'dest',
    });
  }
  // Deduplicate consecutive identical positions while preserving FAF / altitude constraints from procedure legs
  const fixes = [];
  for (const f0 of out) {
    if (!isFinite(f0.lat) || !isFinite(f0.lon)) continue;
    const f = {
      ident: f0.ident,
      lat: f0.lat,
      lon: f0.lon,
      altFt: f0.altFt,
      isFaf: !!f0.isFaf,
      isIaf: !!f0.isIaf,
      isIf: !!f0.isIf,
      isMap: !!f0.isMap,
      phase: f0.phase || 'enr',
    };
    const q = fixes[fixes.length - 1];
    if (q && Math.abs(q.lat - f.lat) < 1e-6 && Math.abs(q.lon - f.lon) < 1e-6) {
      if (f.isFaf) q.isFaf = true;
      if (f.isIaf) q.isIaf = true;
      if (f.isIf) q.isIf = true;
      if (f.isMap) q.isMap = true;
      if (f.altFt !== null && f.altFt !== undefined) q.altFt = f.altFt;
      if (f.phase === 'app' || f.phase === 'dest') q.phase = f.phase;
      continue;
    }
    fixes.push(f);
  }
  const approach = app
    .filter((f) => isFinite(f.lat) && isFinite(f.lon))
    .map((f) => ({
      ident: f.ident,
      lat: f.lat,
      lon: f.lon,
      altFt: f.altFt,
      isFaf: !!f.isFaf,
      isIaf: !!f.isIaf,
      isIf: !!f.isIf,
      isMap: !!f.isMap,
    }));
  let fafIdent = '';
  let fafAltFt = null;
  for (let i = fixes.length - 1; i >= 0; i--) {
    if (fixes[i].isFaf) {
      fafIdent = fixes[i].ident;
      fafAltFt = fixes[i].altFt;
      break;
    }
  }
  return {
    fixes,
    approach,
    approachName,
    fafIdent,
    fafAltFt,
    dep: depIcao && depIcao.ident ? depIcao.ident : '',
    depName: dep && dep.name ? dep.name : '',
    depElevFt,
    dest: destIcao && destIcao.ident ? destIcao.ident : '',
    destName: dest && dest.name ? dest.name : '',
    destElevFt,
    cruiseFt: parseCruiseFt(r),
  };
}
// Built-in LIDO / FAA Charts Bridge
let sharedChartView = null;
let sharedChartViewInit = null;
let sharedChartLive = { name: '', chartUrl: '', errorCode: 0 };
let sharedChartListeners = [];
let destroyHooked = false;
class Tu154ChartView {
  constructor(onEvent) {
    this._isAlive = true;
    this._id = null;
    this.listener = null;
    this.requestedChartUrl = '';
    this.onEvent = onEvent;
    this.onSendLiveViewName = (guid, liveViewName, chartUrl) => {
      if (!this._isAlive || String(this._id) !== String(guid)) return;
      if (this.requestedChartUrl && chartUrl && chartUrl !== this.requestedChartUrl) return;
      if (this.onEvent) {
        this.onEvent({
          name: String(liveViewName || ''),
          chartUrl: String(chartUrl || this.requestedChartUrl || ''),
          errorCode: 0,
        });
      }
    };
    this.onSendLiveViewError = (guid, errorCode, chartUrl) => {
      if (!this._isAlive || String(this._id) !== String(guid)) return;
      if (this.requestedChartUrl && chartUrl && chartUrl !== this.requestedChartUrl) return;
      if (this.onEvent) {
        this.onEvent({
          name: '',
          chartUrl: String(chartUrl || this.requestedChartUrl || ''),
          errorCode: Number(errorCode) || -1,
        });
      }
    };
  }
  get isAlive() {
    return this._isAlive;
  }
  async init(listener) {
    if (!this._isAlive) throw new Error('ChartView destroyed');
    if (this.listener) return;
    this._id = await listener.call('CREATE_CHART_VIEW');
    if (!this._isAlive) {
      try { listener.call('DESTROY_CHART_VIEW', this._id); } catch (e) {   }
      return;
    }
    listener.on('SendLiveViewName', this.onSendLiveViewName);
    listener.on('SendLiveViewError', this.onSendLiveViewError);
    this.listener = listener;
    if (this.requestedChartUrl) {
      this.listener.call('SET_CHART_VIEW_URL', this._id, this.requestedChartUrl);
    }
  }
  showChartImage(pageUrl) {
    if (!this._isAlive) throw new Error('ChartView destroyed');
    const url = String(pageUrl || '');
    this.requestedChartUrl = url;
    if (!url) {
      if (this.onEvent) this.onEvent({ name: '', chartUrl: '', errorCode: 0 });
      return;
    }
    if (this.listener) {
      this.listener.call('SET_CHART_VIEW_URL', this._id, url);
    }
  }
  destroy() {
    if (!this._isAlive) return;
    this._isAlive = false;
    if (this.listener) {
      try { this.listener.off('SendLiveViewName', this.onSendLiveViewName); } catch (e) {   }
      try { this.listener.off('SendLiveViewError', this.onSendLiveViewError); } catch (e) {   }
      try { this.listener.call('DESTROY_CHART_VIEW', this._id); } catch (e) {   }
      this.listener = null;
    }
  }
}
function ensureDestroyHook() {
  if (destroyHooked || typeof window === 'undefined') return;
  destroyHooked = true;
  window.addEventListener('OnDestroy', () => {
    try {
      if (sharedChartView) {
        sharedChartView.destroy();
        sharedChartView = null;
        sharedChartViewInit = null;
      }
    } catch (e) {   }
    for (const entry of bingMapRegistry.values()) {
      try {
        if (entry.retryTimer) { clearInterval(entry.retryTimer); entry.retryTimer = null; }
        if (entry.keepaliveTimer) { clearInterval(entry.keepaliveTimer); entry.keepaliveTimer = null; }
        if (entry.listener && entry.bound) {
          entry.listener.trigger('JS_UNBIND_BINGMAP', entry.id);
        }
      } catch (e) {   }
    }
    bingMapRegistry.clear();
  });
}
async function getChartIndex(ident, provider) {
  const id = String(ident || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(id)) {
    return { ident: id, provider: provider || BuiltInChartProvider.Lido, categories: [], total: 0 };
  }
  const prov = provider || BuiltInChartProvider.Lido;
  const icao = ICAO.value('A', '', '', id);
  const idx = await Promise.race([
    ChartsClient.getIndexForAirport(icao, prov),
    new Promise((res) => setTimeout(() => res({ airportIcao: icao, charts: [] }), 9000)),
  ]);
  const categories = [];
  let total = 0;
  for (const cat of (idx && idx.charts) || []) {
    const list = (cat && cat.charts) || [];
    if (!list.length) continue;
    categories.push({
      name: String(cat.name || 'OTHER'),
      charts: list.map((c) => ({
        guid: String(c.guid || ''),
        type: String(c.type || cat.name || ''),
        name: String(c.name || ''),
        geoReferenced: !!c.geoReferenced,
        runways: (c.runways || []).map((r) => {
          const num = r && r.number ? String(r.number) : '';
          const des = r && r.designator ? String(r.designator) : '';
          return num + des;
        }).filter(Boolean),
        procedures: (c.procedures || []).map((p) => {
          if (!p) return '';
          if (p.ident) return String(p.ident);
          if (p.approachIdentifier) {
            const ai = p.approachIdentifier;
            const rwy = ai.runway ? ((ai.runway.number || '') + (ai.runway.designator || '')) : '';
            return [ai.type || '', rwy, ai.suffix || ''].filter(Boolean).join(' ');
          }
          return '';
        }).filter(Boolean),
      })),
    });
    total += list.length;
  }
  return { ident: id, provider: prov, categories, total };
}
async function getChartPages(chartGuid) {
  if (!chartGuid) return { pages: [] };
  const res = await Promise.race([
    ChartsClient.getChartPages(String(chartGuid)),
    new Promise((res) => setTimeout(() => res({ pages: [] }), 10000)),
  ]);
  return { pages: (res && Array.isArray(res.pages)) ? res.pages : [] };
}
function pickChartPageUrl(page, wantDark) {
  const urls = (page && Array.isArray(page.urls)) ? page.urls.filter((u) => u && u.url) : [];
  if (!urls.length) {
    return { url: '', isDarkAsset: false, name: '', altUrl: '', altIsDarkAsset: false, altName: '' };
  }
  const byExact = (nm) => urls.find((u) => String(u.name || '').toLowerCase() === nm);
  const isPng = (u) => /png/i.test(String(u.name || '')) || /\.png(\?|$)/i.test(String(u.url || ''));
  const isNotPdf = (u) => !/pdf/i.test(String(u.name || '')) && !/\.pdf(\?|$)/i.test(String(u.url || ''));
  const pngs = urls.filter(isPng);
  const pool = pngs.length ? pngs : urls.filter(isNotPdf);
  const list = pool.length ? pool : urls;
  const darkHit = byExact('dark_png') || list.find((u) => /dark|night/i.test(String(u.name || '')));
  const lightHit = byExact('light_png') || list.find((u) => /light|day/i.test(String(u.name || '')));
  const nonDark = lightHit || list.find((u) => !/dark|night/i.test(String(u.name || '')));
  const isDarkEntry = (u) => !!u && /dark|night/i.test(String(u.name || ''));
  let primary;
  let alt = null;
  if (wantDark) {
    primary = darkHit || nonDark || list[0];
    if (darkHit && nonDark && nonDark.url !== primary.url) alt = nonDark;
  } else {
    primary = lightHit || nonDark || list[0];
    if (darkHit && darkHit.url !== primary.url) alt = darkHit;
  }
  if (!alt) {
    alt = list.find((u) => u.url !== primary.url) || null;
  }
  return {
    url: primary.url,
    isDarkAsset: isDarkEntry(primary),
    name: primary.name || '',
    altUrl: alt ? alt.url : '',
    altIsDarkAsset: alt ? isDarkEntry(alt) : false,
    altName: alt ? (alt.name || '') : '',
  };
}
function notifyChartListeners(ev) {
  sharedChartLive = {
    name: ev && ev.name ? String(ev.name) : '',
    chartUrl: ev && ev.chartUrl ? String(ev.chartUrl) : '',
    errorCode: ev && ev.errorCode ? Number(ev.errorCode) : 0,
  };
  for (let i = 0; i < sharedChartListeners.length; i++) {
    try { sharedChartListeners[i](sharedChartLive); } catch (e) {   }
  }
}
async function ensureChartView(forceRecreate) {
  ensureDestroyHook();
  if (forceRecreate && sharedChartView) {
    try { sharedChartView.destroy(); } catch (e) {   }
    sharedChartView = null;
    sharedChartViewInit = null;
    sharedChartLive = { name: '', chartUrl: '', errorCode: 0 };
  }
  if (sharedChartView && sharedChartView.isAlive) {
    if (sharedChartViewInit) await sharedChartViewInit;
    return sharedChartView;
  }
  const view = new Tu154ChartView(notifyChartListeners);
  sharedChartView = view;
  sharedChartViewInit = Promise.race([
    ChartsClient.initializeChartView(view),
    new Promise((_, rej) => setTimeout(() => rej(new Error('CREATE_CHART_VIEW timeout')), 10000)),
  ]).catch((e) => {
    try { view.destroy(); } catch (err) {   }
    if (sharedChartView === view) {
      sharedChartView = null;
      sharedChartViewInit = null;
    }
    throw e;
  });
  await sharedChartViewInit;
  return sharedChartView;
}
function acquireChartViewer(onLiveView) {
  if (typeof onLiveView === 'function') {
    sharedChartListeners.push(onLiveView);
  }
  return {
    async showUrl(url, opts) {
      if (!url) return;
      const forceRecreate = !!(opts && opts.recreate);
      const forceReload = !!(opts && opts.force);
      if (!forceRecreate && !forceReload && sharedChartLive.name && !sharedChartLive.errorCode && sharedChartLive.chartUrl === url) {
        if (typeof onLiveView === 'function') {
          const cached = sharedChartLive;
          Promise.resolve().then(() => {
            try { onLiveView(cached); } catch (e) {   }
          });
        }
        return;
      }
      const v = await ensureChartView(forceRecreate);
      if (v && v.isAlive) v.showChartImage(url);
    },
    getLiveView() {
      return sharedChartLive;
    },
    detach() {
      if (typeof onLiveView === 'function') {
        sharedChartListeners = sharedChartListeners.filter((fn) => fn !== onLiveView);
      }
    },
  };
}
function projectLcc(proj, lat, lon) {
  const DEG = Math.PI / 180;
  const R = 6378137;
  const sp1 = Number(proj && proj.standardParallel1) || 0;
  const sp2 = Number(proj && proj.standardParallel2) || sp1;
  const cm = Number(proj && proj.centralMeridian) || 0;
  const phi1 = sp1 * DEG;
  const phi2 = sp2 * DEG;
  const phi = Math.max(-85, Math.min(85, lat)) * DEG;
  let dLon = lon - cm;
  while (dLon > 180) dLon -= 360;
  while (dLon < -180) dLon += 360;
  // Equatorial Mercator fallback
  if (Math.abs(phi1) < 1e-4 && Math.abs(phi2) < 1e-4) {
    return [R * dLon * DEG, R * Math.log(Math.tan(Math.PI / 4 + phi / 2))];
  }
  let n;
  if (Math.abs(phi1 - phi2) < 1e-5) {
    n = Math.sin(phi1);
  } else {
    const num = Math.log(Math.cos(phi1) / Math.cos(phi2));
    const den = Math.log(Math.tan(Math.PI / 4 + phi2 / 2) / Math.tan(Math.PI / 4 + phi1 / 2));
    n = Math.abs(den) > 1e-9 ? num / den : Math.sin(phi1);
  }
  if (!isFinite(n) || Math.abs(n) < 1e-6) {
    return [R * dLon * DEG, R * Math.log(Math.tan(Math.PI / 4 + phi / 2))];
  }
  const t1 = Math.tan(Math.PI / 4 + phi1 / 2);
  const t = Math.tan(Math.PI / 4 + phi / 2);
  const F = (Math.cos(phi1) * Math.pow(t1, n)) / n;
  const p0 = (R * F) / Math.pow(t1, n);
  const p = (R * F) / Math.pow(t, n);
  const theta = n * dLon * DEG;
  return [p * Math.sin(theta), p0 - p * Math.cos(theta)];
}
function projectChartOwnship(page, lat, lon, hdgTrue) {
  if (!page || !page.geoReferenced || !Array.isArray(page.areas) || !page.width || !page.height) {
    return null;
  }
  const geoAreas = page.areas.filter(
    (a) => a && a.geoReferenced && a.worldRectangle && a.chartRectangle && a.projection
  );
  if (!geoAreas.length) return null;
  // Prefer 'plan' layer, otherwise largest chartRectangle area
  geoAreas.sort((a, b) => {
    const aPlan = String(a.layer || '').toLowerCase() === 'plan' ? 1 : 0;
    const bPlan = String(b.layer || '').toLowerCase() === 'plan' ? 1 : 0;
    if (aPlan !== bPlan) return bPlan - aPlan;
    const aSize = Math.abs((a.chartRectangle.lowerRight[0] - a.chartRectangle.upperLeft[0]) * (a.chartRectangle.lowerRight[1] - a.chartRectangle.upperLeft[1]));
    const bSize = Math.abs((b.chartRectangle.lowerRight[0] - b.chartRectangle.upperLeft[0]) * (b.chartRectangle.lowerRight[1] - b.chartRectangle.upperLeft[1]));
    return bSize - aSize;
  });
  let fallback = null;
  for (const area of geoAreas) {
    const wr = area.worldRectangle;
    const cr = area.chartRectangle;
    if (!wr.upperLeft || !wr.lowerRight || !cr.upperLeft || !cr.lowerRight) continue;
    const ul = projectLcc(area.projection, wr.upperLeft[1], wr.upperLeft[0]);
    const lr = projectLcc(area.projection, wr.lowerRight[1], wr.lowerRight[0]);
    const pt = projectLcc(area.projection, lat, lon);
    const rotDeg = (Number(wr.orientation) || 0) + (Number(cr.orientation) || 0);
    const rotRad = rotDeg * (Math.PI / 180);
    const euX = Math.cos(rotRad);
    const euY = Math.sin(rotRad);
    const evX = Math.sin(rotRad);
    const evY = -Math.cos(rotRad);
    const dBoxX = lr[0] - ul[0];
    const dBoxY = lr[1] - ul[1];
    const boxW = dBoxX * euX + dBoxY * euY;
    const boxH = dBoxX * evX + dBoxY * evY;
    if (!isFinite(boxW) || !isFinite(boxH) || Math.abs(boxW) < 1e-3 || Math.abs(boxH) < 1e-3) continue;
    const dPtX = pt[0] - ul[0];
    const dPtY = pt[1] - ul[1];
    const u = (dPtX * euX + dPtY * euY) / boxW;
    const v = (dPtX * evX + dPtY * evY) / boxH;
    const cx = cr.upperLeft[0] + u * (cr.lowerRight[0] - cr.upperLeft[0]);
    const cy = cr.upperLeft[1] + v * (cr.lowerRight[1] - cr.upperLeft[1]);
    const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
    const out = {
      xFrac: cx / page.width,
      yFrac: cy / page.height,
      rotDeg: ((Number(hdgTrue) || 0) + rotDeg + 360) % 360,
      inside,
      layer: String(area.layer || ''),
    };
    if (inside) return out;
    if (!fallback) fallback = out;
  }
  return fallback;
}
// Native MSFS 2024 Bing Map Bridge
const bingMapRegistry = new Map();
function rgbInt(hex) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return r + g * 256 + b * 65536;
}
const BING_PALETTE_DAY = [
  '#45749e', '#b9d1a3', '#c8d6a3', '#d7d69e', '#d6c38e', '#c9ab7a', '#b89468', '#a8835c', '#c8bfb5', '#e4e2df',
].map(rgbInt);
const BING_PALETTE_NIGHT = [
  '#0b1824', '#13211b', '#19261d', '#222a1e', '#2c2c20', '#362e22', '#403326', '#4a3a2c', '#58483a', '#6a5d52',
].map(rgbInt);
const BING_PALETTE_TERR = [
  '#08131d', '#0c2414', '#163c1a', '#245220', '#706818', '#b88212', '#c83a14', '#d81a1a',
].map(rgbInt);
function makeLatLong(lat, lon) {
  const la = Number(lat) || 0;
  const lo = Number(lon) || 0;
  if (typeof LatLong === 'function') return new LatLong(la, lo);
  return { __Type: 'LatLong', lat: la, long: lo };
}
const BING_CLEAR_COLOR = rgbInt('#0b1824');
function acquireBingMap(mapId, onImgSrc) {
  ensureDestroyHook();
  let entry = bingMapRegistry.get(mapId);
  if (!entry) {
    entry = {
      id: mapId,
      listener: null,
      uid: 0,
      bound: false,
      imgSrc: '',
      flags: 0,
      style: 'topo',
      isNight: false,
      visible: true,
      lat: 55.9726,
      lon: 37.4146,
      radiusM: 40000,
      resolution: 896,
      lastRes: 0,
      retryTimer: null,
      retryCount: 0,
      keepaliveTimer: null,
      callbacks: [],
    };
    bingMapRegistry.set(mapId, entry);
    const stopTimers = () => {
      if (entry.retryTimer) { clearInterval(entry.retryTimer); entry.retryTimer = null; }
      if (entry.keepaliveTimer) { clearInterval(entry.keepaliveTimer); entry.keepaliveTimer = null; }
    };
    const pushParams = () => {
      if (!entry.bound || !entry.visible || entry.style === 'dark') return;
      try {
        Coherent.call('SET_MAP_PARAMS', entry.uid, makeLatLong(entry.lat, entry.lon), Math.max(250, entry.radiusM));
      } catch (e) {   }
    };
    // MSFS 2024 ignores SET_MAP_PARAMS for ~10 frames after SET_MAP_RESOLUTION / bind (BingComponent POSITION_RADIUS_INHIBIT_FRAMES).
    const scheduleParamRetries = () => {
      if (entry.retryTimer) { clearInterval(entry.retryTimer); entry.retryTimer = null; }
      entry.retryCount = 0;
      entry.retryTimer = setInterval(() => {
        entry.retryCount++;
        if (!entry.bound || !entry.visible || entry.style === 'dark' || entry.retryCount > 12) {
          if (entry.retryTimer) { clearInterval(entry.retryTimer); entry.retryTimer = null; }
          return;
        }
        pushParams();
      }, 120);
      if (!entry.keepaliveTimer && !entry.imgSrc) {
        entry.keepaliveTimer = setInterval(() => {
          if (!entry.visible || entry.style === 'dark' || entry.imgSrc) {
            if (entry.keepaliveTimer) { clearInterval(entry.keepaliveTimer); entry.keepaliveTimer = null; }
            return;
          }
          if (entry.bound) pushParams();
        }, 1500);
      }
    };
    const applyStyle = () => {
      if (!entry.bound) return;
      if (entry.style === 'dark' || !entry.visible) {
        stopTimers();
        Coherent.call('SHOW_MAP', entry.uid, false);
        return;
      }
      Coherent.call('SHOW_MAP', entry.uid, true);
      Coherent.call('SET_MAP_CLEAR_COLOR', entry.uid, BING_CLEAR_COLOR);
      if (entry.lastRes !== entry.resolution) {
        entry.lastRes = entry.resolution;
        Coherent.call('SET_MAP_RESOLUTION', entry.uid, entry.resolution, entry.resolution);
      }
      if (entry.style === 'topo') {
        const pal = entry.isNight ? BING_PALETTE_NIGHT : BING_PALETTE_DAY;
        Coherent.call('SET_MAP_HEIGHT_COLORS', entry.uid, pal);
        Coherent.call('SET_MAP_ALTITUDE_RANGE', entry.uid, -2200, 18000);
        Coherent.call('SHOW_MAP_ISOLINES', entry.uid, true);
      } else if (entry.style === 'terr') {
        Coherent.call('SET_MAP_HEIGHT_COLORS', entry.uid, BING_PALETTE_TERR);
        Coherent.call('SET_MAP_ALTITUDE_RANGE', entry.uid, -2500, 1500);
        Coherent.call('SHOW_MAP_ISOLINES', entry.uid, false);
      } else {
        Coherent.call('SHOW_MAP_ISOLINES', entry.uid, false);
      }
      pushParams();
      scheduleParamRetries();
    };
    entry.applyStyle = applyStyle;
    entry.pushParams = pushParams;
    entry.scheduleParamRetries = scheduleParamRetries;
    entry.stopTimers = stopTimers;
    if (typeof RegisterViewListener === 'function') {
      try {
        const l = RegisterViewListener('JS_LISTENER_MAPS', () => {
          entry.listener = l;
          l.on('MapBinded', (binder, uid) => {
            if (!binder || binder.friendlyName !== entry.id) return;
            entry.uid = uid;
            entry.bound = true;
            entry.lastRes = 0;
            applyStyle();
          });
          l.on('MapUpdated', (uid, imgSrc) => {
            if (!entry.bound || entry.uid !== uid) return;
            entry.imgSrc = imgSrc || '';
            if (entry.imgSrc && entry.keepaliveTimer) {
              clearInterval(entry.keepaliveTimer);
              entry.keepaliveTimer = null;
            }
            for (let i = 0; i < entry.callbacks.length; i++) {
              try { entry.callbacks[i](entry.imgSrc); } catch (e) {   }
            }
          });
          l.trigger('JS_BIND_BINGMAP', entry.id, entry.flags);
        });
      } catch (e) {   }
    }
  }
  if (typeof onImgSrc === 'function') {
    entry.callbacks.push(onImgSrc);
    if (entry.imgSrc) {
      try { onImgSrc(entry.imgSrc); } catch (e) {   }
    }
  }
  return {
    setParams(lat, lon, radiusM, resolution) {
      if (!isFinite(lat) || !isFinite(lon) || !isFinite(radiusM)) return;
      entry.lat = lat;
      entry.lon = lon;
      entry.radiusM = Math.max(250, radiusM);
      if (resolution && resolution !== entry.resolution) {
        entry.resolution = resolution;
        if (entry.bound && entry.lastRes !== entry.resolution) {
          entry.lastRes = entry.resolution;
          Coherent.call('SET_MAP_RESOLUTION', entry.uid, entry.resolution, entry.resolution);
          if (entry.scheduleParamRetries) entry.scheduleParamRetries();
        }
      }
      if (entry.pushParams) entry.pushParams();
    },
    setStyle(style, isNight) {
      const nextStyle = style || 'topo';
      const nextNight = !!isNight;
      const nextFlags = nextStyle === 'sat' ? 2 : (nextStyle === 'terr' ? 1 : 0);
      const flagsChanged = nextFlags !== entry.flags;
      entry.style = nextStyle;
      entry.isNight = nextNight;
      entry.flags = nextFlags;
      if (entry.listener && flagsChanged && nextStyle !== 'dark') {
        entry.lastRes = 0;
        entry.listener.trigger('JS_BIND_BINGMAP', entry.id, entry.flags);
      }
      if (entry.applyStyle) entry.applyStyle();
    },
    setVisible(vis) {
      entry.visible = !!vis;
      if (entry.applyStyle) entry.applyStyle();
    },
    getImgSrc() {
      return entry.imgSrc;
    },
    detach() {
      if (typeof onImgSrc === 'function') {
        entry.callbacks = entry.callbacks.filter((fn) => fn !== onImgSrc);
      }
      if (!entry.callbacks.length) {
        entry.visible = false;
        if (entry.stopTimers) entry.stopTimers();
        if (entry.bound) {
          try { Coherent.call('SHOW_MAP', entry.uid, false); } catch (e) {   }
        }
      }
    },
  };
}
// Nearby Airports, VORs, and NDBs around (lat, lon) within radiusM metres for Moving Map.
async function nearestNavAids(lat, lon, radiusM) {
  const l = await init();
  const rM = Math.max(10000, Math.min(400000, Number(radiusM) || 90000));
  const out = { airports: [], vors: [], ndbs: [] };
  const queries = [
    { type: FacilitySearchType.Airport, facType: FacilityType.Airport, max: 14, target: out.airports, kind: 'APT' },
    { type: FacilitySearchType.Vor, facType: FacilityType.VOR, max: 12, target: out.vors, kind: 'VOR' },
    { type: FacilitySearchType.Ndb, facType: FacilityType.NDB, max: 10, target: out.ndbs, kind: 'NDB' },
  ];
  await Promise.all(queries.map(async (q) => {
    try {
      const sess = await l.startNearestSearchSessionWithIcaoStructs(q.type);
      const res = await sess.searchNearest(lat, lon, rM, q.max);
      for (const icao of (res && res.added) || []) {
        try {
          const f = await l.getFacility(q.facType, icao, 0);
          if (!f || !isFinite(f.lat) || !isFinite(f.lon)) continue;
          const item = {
            ident: idOf(icao) || (f.icaoStruct ? idOf(f.icaoStruct) : ''),
            lat: f.lat,
            lon: f.lon,
            kind: q.kind,
          };
          if (q.kind === 'VOR' && isFinite(f.freqMHz)) item.freq = f.freqMHz.toFixed(2);
          else if (q.kind === 'NDB' && isFinite(f.freqMHz)) item.freq = String(Math.round(f.freqMHz));
          q.target.push(item);
        } catch (e) {   }
      }
    } catch (e) {   }
  }));
  return out;
}
if (typeof window !== 'undefined') {
  window.TU154Nav = {
    nearestAirports,
    airportByIdent,
    runways,
    plannedRoute,
    plannedFixes,
    onRouteSync,
    getChartIndex,
    getChartPages,
    pickChartPageUrl,
    acquireChartViewer,
    projectChartOwnship,
    acquireBingMap,
    nearestNavAids,
  };
}
