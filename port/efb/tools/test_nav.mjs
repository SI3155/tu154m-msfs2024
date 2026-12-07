// Offline verification for bundled TU154_EFB_nav.js + TU154_EFB_flight.js (tu154BuildMsfsOfp).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const EFB_DIR = path.resolve(HERE, '..', 'html_ui', 'Pages', 'VCockpit', 'Instruments', 'TU154', 'EFB');
const navBundle = fs.readFileSync(path.join(EFB_DIR, 'TU154_EFB_nav.js'), 'utf8');
const fltCode = fs.readFileSync(path.join(EFB_DIR, 'TU154_EFB_flight.js'), 'utf8');
// Mock MSFS 2024 Coherent + Facility DB
const mkIcao = (type, region, airport, ident) => ({
  __Type: 'JS_ICAO',
  type,
  region: region || '',
  airport: airport || '',
  ident,
});
const icaoV1 = (ic) => `${ic.type}${(ic.region || '').padEnd(2, ' ')}${(ic.airport || '').padEnd(4, ' ')}${(ic.ident || '').padEnd(5, ' ')}`;
const UUEE_ICAO = mkIcao('A', '', '', 'UUEE');
const ULLI_ICAO = mkIcao('A', '', '', 'ULLI');
const KN_ICAO = mkIcao('W', 'UU', '', 'KN');
const SUGIN_ICAO = mkIcao('W', 'UU', '', 'SUGIN');
const OKUDI_ICAO = mkIcao('W', 'UL', '', 'OKUDI');
const BEPOL_ICAO = mkIcao('W', 'UL', '', 'BEPOL');
const KR_ICAO = mkIcao('W', 'UL', 'ULLI', 'KR');
const D08R_ICAO = mkIcao('W', 'UL', 'ULLI', 'D08R');
const RW28R_ICAO = mkIcao('W', 'UL', 'ULLI', 'RW28R');
const MISSED_ICAO = mkIcao('W', 'UL', 'ULLI', 'MISSED');
const FAC_DB = {
  UUEE: {
    __Type: 'JS_FacilityAirport',
    loadedDataFlags: 0xFFFFFFFF,
    icao: icaoV1(UUEE_ICAO),
    icaoStruct: UUEE_ICAO,
    name: 'Sheremetyevo',
    lat: 55.9726,
    lon: 37.4146,
    altitude: 190,
    magvar: -10,
    runways: [
      {
        designation: '06C-24C',
        direction: 66,
        length: 3550,
        width: 60,
        elevation: 190,
        latitude: 55.9726,
        longitude: 37.4146,
        primaryThresholdLength: 0,
        secondaryThresholdLength: 0,
        primaryElevation: 190,
        secondaryElevation: 193,
        designatorCharPrimary: 3,  // Center
        designatorCharSecondary: 3,
        primaryILSFrequency: { freqMHz: 110.5 },
        secondaryILSFrequency: { freqMHz: 109.1 },
        lighting: 1,
        surface: 0,
      },
    ],
    departures: [
      {
        name: 'SUGIN1E',
        runwayTransitions: [
          {
            runwayNumber: 24,
            runwayDesignation: 3,
            legs: [
              { fixIcaoStruct: KN_ICAO, altDesc: 2, altitude1: 914.4, altitude2: 0, fixTypeFlags: 0 },
            ],
          },
        ],
        commonLegs: [
          { fixIcaoStruct: SUGIN_ICAO, altDesc: 2, altitude1: 3048, altitude2: 0, fixTypeFlags: 0 },
        ],
        enRouteTransitions: [],
      },
    ],
    arrivals: [],
    approaches: [],
  },
  ULLI: {
    __Type: 'JS_FacilityAirport',
    loadedDataFlags: 0xFFFFFFFF,
    icao: icaoV1(ULLI_ICAO),
    icaoStruct: ULLI_ICAO,
    name: 'Pulkovo',
    lat: 59.8003,
    lon: 30.2625,
    altitude: 24,
    magvar: -11,
    runways: [
      {
        designation: '10L-28R',
        direction: 98,
        length: 3782,
        width: 60,
        elevation: 24,
        latitude: 59.8003,
        longitude: 30.2625,
        primaryThresholdLength: 0,
        secondaryThresholdLength: 0,
        primaryElevation: 24,
        secondaryElevation: 24,
        designatorCharPrimary: 1,
        designatorCharSecondary: 2,
        primaryILSFrequency: { freqMHz: 111.3 },
        secondaryILSFrequency: { freqMHz: 111.9 },
        lighting: 1,
        surface: 0,
      },
    ],
    departures: [],
    arrivals: [
      {
        name: 'OKUDI1A',
        enRouteTransitions: [],
        commonLegs: [
          { fixIcaoStruct: OKUDI_ICAO, altDesc: 3, altitude1: 3657.6, altitude2: 0, fixTypeFlags: 0 },
          { fixIcaoStruct: KR_ICAO, altDesc: 1, altitude1: 914.4, altitude2: 0, fixTypeFlags: 1 },
        ],
        runwayTransitions: [],
      },
    ],
    approaches: [
      {
        name: 'ILS 28R',
        approachType: 4,  // APPROACH_TYPE_ILS
        approachSuffix: '',
        runwayNumber: 28,
        runwayDesignator: 2,  // Right
        runway: '28R',
        transitions: [
          {
            name: 'KR',
            legs: [
              { fixIcaoStruct: KR_ICAO, altDesc: 1, altitude1: 914.4, altitude2: 0, fixTypeFlags: 1 },  // IAF
            ],
          },
        ],
        finalLegs: [
          { fixIcaoStruct: D08R_ICAO, altDesc: 1, altitude1: 600, altitude2: 0, fixTypeFlags: 8 },
          { fixIcaoStruct: RW28R_ICAO, altDesc: 1, altitude1: 39, altitude2: 0, fixTypeFlags: 4 },  // MAP
        ],
        missedLegs: [
          { fixIcaoStruct: MISSED_ICAO, altDesc: 2, altitude1: 900, altitude2: 0, fixTypeFlags: 16 },
        ],
      },
    ],
  },
  KN: { __Type: 'JS_FacilityIntersection', icao: icaoV1(KN_ICAO), icaoStruct: KN_ICAO, name: 'KN', lat: 56.25, lon: 36.80, routes: [] },
  SUGIN: {
    __Type: 'JS_FacilityIntersection',
    icao: icaoV1(SUGIN_ICAO),
    icaoStruct: SUGIN_ICAO,
    name: 'SUGIN',
    lat: 56.85,
    lon: 35.90,
    routes: [{ name: 'B160', type: 2, prevIcao: '            ', prevIcaoStruct: mkIcao('', '', '', ''), nextIcao: icaoV1(BEPOL_ICAO), nextIcaoStruct: BEPOL_ICAO }],
  },
  BEPOL: {
    __Type: 'JS_FacilityIntersection',
    icao: icaoV1(BEPOL_ICAO),
    icaoStruct: BEPOL_ICAO,
    name: 'BEPOL',
    lat: 57.95,
    lon: 34.10,
    routes: [{ name: 'B160', type: 2, prevIcao: icaoV1(SUGIN_ICAO), prevIcaoStruct: SUGIN_ICAO, nextIcao: icaoV1(OKUDI_ICAO), nextIcaoStruct: OKUDI_ICAO }],
  },
  OKUDI: {
    __Type: 'JS_FacilityIntersection',
    icao: icaoV1(OKUDI_ICAO),
    icaoStruct: OKUDI_ICAO,
    name: 'OKUDI',
    lat: 59.10,
    lon: 31.80,
    routes: [{ name: 'B160', type: 2, prevIcao: icaoV1(BEPOL_ICAO), prevIcaoStruct: BEPOL_ICAO, nextIcao: '            ', nextIcaoStruct: mkIcao('', '', '', '') }],
  },
  KR: { __Type: 'JS_FacilityIntersection', icao: icaoV1(KR_ICAO), icaoStruct: KR_ICAO, name: 'KR', lat: 59.72, lon: 30.78, routes: [] },
  D08R: { __Type: 'JS_FacilityIntersection', icao: icaoV1(D08R_ICAO), icaoStruct: D08R_ICAO, name: 'D08R', lat: 59.78, lon: 30.52, routes: [] },
  RW28R: { __Type: 'JS_FacilityIntersection', icao: icaoV1(RW28R_ICAO), icaoStruct: RW28R_ICAO, name: 'RW28R', lat: 59.8001, lon: 30.29, routes: [] },
  MISSED: { __Type: 'JS_FacilityIntersection', icao: icaoV1(MISSED_ICAO), icaoStruct: MISSED_ICAO, name: 'MISSED', lat: 59.85, lon: 29.90, routes: [] },
};
const EFB_ROUTE = {
  departureAirport: UUEE_ICAO,
  departureRunway: { number: '24', designator: 'C' },
  departure: 'SUGIN1E',
  departureTransition: '',
  enroute: [
    { isPpos: false, hasLatLon: false, fixIcao: OKUDI_ICAO, via: 'B160', name: 'OKUDI' },
    { isPpos: false, hasLatLon: true, lat: 59.40, lon: 31.20, name: '5924N' },
  ],
  arrival: 'OKUDI1A',
  arrivalTransition: '',
  destinationAirport: ULLI_ICAO,
  destinationRunway: { number: '28', designator: 'R' },
  approach: { type: 'ILS', runway: { number: '28', designator: 'R' }, suffix: '' },
  approachTransition: 'KR',
  cruiseAltitude: { altitude: 340, isFlightLevel: true },
};
const listeners = {};
let nextSessionId = 1;
function makeListener(name) {
  const handlers = {};
  const obj = {
    on: (ev, cb) => { (handlers[ev] = handlers[ev] || []).push(cb); },
    off: (ev, cb) => { handlers[ev] = (handlers[ev] || []).filter((fn) => fn !== cb); },
    emit: (ev, ...args) => { for (const fn of handlers[ev] || []) fn(...args); },
    call: (cmd, ...args) => sandbox.Coherent.call(cmd, ...args),
    trigger: (cmd, ...args) => {
      coherentCalls.push(['TRIG:' + cmd, ...args]);
      if (cmd === 'JS_BIND_BINGMAP') {
        setTimeout(() => obj.emit('MapBinded', { friendlyName: args[0] }, 77), 10);
      }
    },
  };
  listeners[name] = obj;
  return obj;
}
const coherentCalls = [];
function lookupFac(key) {
  if (!key) return null;
  if (typeof key === 'object' && key.ident) return FAC_DB[key.ident.trim()] || null;
  const s = String(key).trim();
  const ident = s.length >= 12 ? s.slice(7).trim() : s;
  return FAC_DB[ident] || null;
}
const quietConsole = {
  log: (...a) => console.log(...a),
  warn: (...a) => {
    if (String(a[0] || '').includes('Failed to send sync data package')) return;
    console.warn(...a);
  },
  error: (...a) => {
    if (String(a[0] || '').includes('Failed to send sync data package')) return;
    console.error(...a);
  },
};
const sandbox = {
  console: quietConsole,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  Promise,
  Math,
  Number,
  String,
  Boolean,
  Array,
  Object,
  Map,
  Set,
  Error,
  isFinite,
  isNaN,
  parseInt,
  parseFloat,
  SimVar: { GetSimVarValue: () => 0, SetSimVarValue: () => {} },
  Avionics: {
    Utils: {
      DEG2RAD: Math.PI / 180,
      RAD2DEG: 180 / Math.PI,
      LERP: (x, a, b) => a + (b - a) * x,
      clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    },
  },
  performance: { now: () => Date.now() },
  requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 50),
  cancelAnimationFrame: (id) => clearTimeout(id),
  HTMLElement: class HTMLElement {},
  BaseInstrument: class BaseInstrument {},
  RunwayDesignator: {
    RUNWAY_DESIGNATOR_NONE: 0,
    RUNWAY_DESIGNATOR_LEFT: 1,
    RUNWAY_DESIGNATOR_RIGHT: 2,
    RUNWAY_DESIGNATOR_CENTER: 3,
    RUNWAY_DESIGNATOR_WATER: 4,
    RUNWAY_DESIGNATOR_A: 5,
    RUNWAY_DESIGNATOR_B: 6,
  },
  ApproachType: {
    APPROACH_TYPE_UNKNOWN: 0,
    APPROACH_TYPE_GPS: 1,
    APPROACH_TYPE_VOR: 2,
    APPROACH_TYPE_NDB: 3,
    APPROACH_TYPE_ILS: 4,
    APPROACH_TYPE_LOCALIZER: 5,
    APPROACH_TYPE_SDF: 6,
    APPROACH_TYPE_LDA: 7,
    APPROACH_TYPE_VORDME: 8,
    APPROACH_TYPE_NDBDME: 9,
    APPROACH_TYPE_RNAV: 10,
    APPROACH_TYPE_LOCALIZER_BACK_COURSE: 11,
  },
  RegisterViewListener: (name, cb, _extra) => {
    const l = listeners[name] || makeListener(name);
    setTimeout(() => { if (cb) cb(l); }, 5);
    return l;
  },
  Coherent: {
    trigger: () => {},
    on: (ev, cb) => {
      for (const l of Object.values(listeners)) l.on(ev, cb);
      (listeners.__global = listeners.__global || makeListener('__global')).on(ev, cb);
    },
    call: async (cmd, ...args) => {
      coherentCalls.push([cmd, ...args]);
      if (cmd === 'CREATE_CHART_VIEW') return 'cv-test-1';
      if (cmd === 'DESTROY_CHART_VIEW' || cmd === 'SHOW_MAP' || cmd === 'SHOW_MAP_ISOLINES') return null;
      if (cmd === 'GET_EFB_ROUTE') return EFB_ROUTE;
      if (/^LOAD_(AIRPORT|INTERSECTION|VOR|NDB)/.test(cmd)) {
        const fac = lookupFac(args[0]);
        if (fac) {
          const ev = cmd.startsWith('LOAD_AIRPORT') ? 'SendAirport'
            : cmd.startsWith('LOAD_INTERSECTION') ? 'SendIntersection'
            : cmd.startsWith('LOAD_VOR') ? 'SendVor' : 'SendNdb';
          setTimeout(() => {
            if (listeners.JS_LISTENER_FACILITY) listeners.JS_LISTENER_FACILITY.emit(ev, fac);
            if (listeners.__global) listeners.__global.emit(ev, fac);
          }, 2);
          return true;
        }
        return false;
      }
      if (/^START_NEAREST_SEARCH_SESSION/.test(cmd)) {
        return nextSessionId++;
      }
      if (cmd === 'SEARCH_NEAREST') {
        const [sessionId] = args;
        setTimeout(() => {
          const payload = { sessionId, searchId: 1, added: [ULLI_ICAO, UUEE_ICAO], removed: [] };
          for (const ev of ['NearestSearchCompletedWithStruct', 'NearestSearchCompleted']) {
            if (listeners.JS_LISTENER_FACILITY) listeners.JS_LISTENER_FACILITY.emit(ev, payload);
            if (listeners.__global) listeners.__global.emit(ev, payload);
          }
        }, 5);
        return 1;
      }
      if (cmd === 'GET_AIRWAY_WAYPOINTS') {
        return [FAC_DB.SUGIN, FAC_DB.BEPOL, FAC_DB.OKUDI];
      }
      if (!/^SET_|^REGISTER_/.test(cmd)) console.log('MOCK UNHANDLED:', cmd, args);
      return null;
    },
  },
  addEventListener: () => {},
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);
vm.runInContext(navBundle, sandbox, { filename: 'TU154_EFB_nav.js' });
vm.runInContext(fltCode, sandbox, { filename: 'TU154_EFB_flight.js' });
// Assertions
let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) pass++;
  else { fail++; console.error('FAIL:', name, detail !== undefined ? `-- ${JSON.stringify(detail)}` : ''); }
};
check('window.TU154Nav exported', !!sandbox.TU154Nav);
check('window.TU154_BUILD_MSFS_OFP exported', typeof sandbox.TU154_BUILD_MSFS_OFP === 'function');
console.log('step 1: plannedRoute');
const pr = await sandbox.TU154Nav.plannedRoute();
check('plannedRoute cruiseFt == 34000', pr && pr.cruiseFt === 34000, pr);
check('plannedRoute dep == UUEE', pr && pr.dep === 'UUEE', pr);
check('plannedRoute depElevFt == 623', pr && Math.abs(pr.depElevFt - 623) <= 1, pr);
check('plannedRoute dest == ULLI', pr && pr.dest === 'ULLI', pr);
check('plannedRoute destElevFt == 79', pr && Math.abs(pr.destElevFt - 79) <= 1, pr);
// 2. plannedFixes() — full SID + Airway + LatLon + STAR + Approach (FAF + altitudes, no missed) + DEP/DEST
console.log('step 2: plannedFixes');
const pf = await sandbox.TU154Nav.plannedFixes();
const idents = (pf && pf.fixes || []).map((f) => f.ident);
check('plannedFixes returned >= 8 fixes', idents.length >= 8, idents);
check('starts at DEP UUEE', idents[0] === 'UUEE', idents);
check('ends at DEST ULLI', idents[idents.length - 1] === 'ULLI', idents);
check('SID fix KN present', idents.includes('KN'), idents);
check('SID fix SUGIN present', idents.includes('SUGIN'), idents);
check('Airway B160 intermediate BEPOL expanded', idents.includes('BEPOL'), idents);
check('Enroute lat/lon 5924N present', idents.includes('5924N'), idents);
check('Approach name ILS 28R captured', pf.approachName === 'ILS 28R', pf.approachName);
check('FAF D08R detected', pf.fafIdent === 'D08R', pf.fafIdent);
check('FAF altitude ~ 1969 ft (600 m)', Math.abs((pf.fafAltFt || 0) - 1969) <= 2, pf.fafAltFt);
check('Missed approach fix MISSED excluded', !idents.includes('MISSED'), idents);
// Verify deduplication preserved KR's IAF & altitude constraint (STAR KR + Approach KR merged into one)
const krEntries = pf.fixes.filter((f) => f.ident === 'KR');
check('duplicate STAR/Approach fix KR merged to 1', krEntries.length === 1, krEntries);
check('merged KR kept IAF flag & 3000 ft alt', krEntries[0] && krEntries[0].isIaf && Math.abs(krEntries[0].altFt - 3000) <= 2, krEntries[0]);
const ofp = sandbox.TU154_BUILD_MSFS_OFP(pf, null);
check('OFP source == MSFS EFB', ofp.source === 'MSFS EFB');
check('OFP depElevFt == 623', Math.abs(ofp.depElevFt - 623) <= 1, ofp.depElevFt);
check('OFP arrElevFt == 79', Math.abs(ofp.arrElevFt - 79) <= 1, ofp.arrElevFt);
check('OFP cruiseFl == 340', ofp.cruiseFl === 340, ofp.cruiseFl);
check('OFP distance reasonable (~350-450 nm)', ofp.distNm >= 330 && ofp.distNm <= 480, ofp.distNm);
const fafWpt = ofp.waypoints.find((w) => w.isFaf);
check('OFP waypoint carries isFaf & 1969 ft for VNAV BOD', fafWpt && fafWpt.ident === 'D08R' && Math.abs(fafWpt.altFt - 1969) <= 2, fafWpt);
// 4. airportByIdent & runways & nearestAirports
console.log('step 4: airportByIdent/runways/nearest');
const apt = await sandbox.TU154Nav.airportByIdent('UUEE');
check('airportByIdent(UUEE) returns Sheremetyevo', apt && apt.ident === 'UUEE' && apt.name === 'Sheremetyevo' && Math.abs(apt.elevFt - 623) <= 1, apt);
const rwys = await sandbox.TU154Nav.runways(UUEE_ICAO);
check('runways(UUEE) returns 2 one-way ends', rwys.length === 2, rwys);
const near = await sandbox.TU154Nav.nearestAirports(56.0, 37.4, 500000, 5);
check('nearestAirports sorts UUEE before ULLI', near.length === 2 && near[0].ident === 'UUEE', near);
// 5. onRouteSync live push event
let syncedRoute = null;
sandbox.TU154Nav.onRouteSync((r) => { syncedRoute = r; });
listeners.JS_LISTENER_PLANNEDROUTE.emit('AvionicsRouteSync', EFB_ROUTE);
check('onRouteSync receives AvionicsRouteSync payload', syncedRoute === EFB_ROUTE);
console.log('step 6: charts & bingmap');
const mockPage = {
  urls: [
    { name: 'light_png', url: 'https://lido.test/light.png' },
    { name: 'dark_png', url: 'https://lido.test/dark.png' },
    { name: 'dark_pdf', url: 'https://lido.test/dark.pdf' },
  ],
};
const pkDark = sandbox.TU154Nav.pickChartPageUrl(mockPage, true);
check('pickChartPageUrl(dark) selects dark_png with light_png altUrl', pkDark.url === 'https://lido.test/dark.png' && pkDark.isDarkAsset && pkDark.altUrl === 'https://lido.test/light.png' && !pkDark.altIsDarkAsset, pkDark);
const pkLight = sandbox.TU154Nav.pickChartPageUrl(mockPage, false);
check('pickChartPageUrl(light) selects light_png with dark_png altUrl', pkLight.url === 'https://lido.test/light.png' && !pkLight.isDarkAsset && pkLight.altUrl === 'https://lido.test/dark.png' && pkLight.altIsDarkAsset, pkLight);
const chartEvents = [];
const cv = sandbox.TU154Nav.acquireChartViewer((ev) => chartEvents.push(ev));
await cv.showUrl('https://lido.test/dark.png');
listeners.JS_LISTENER_CHARTS.emit('SendLiveViewError', 'cv-test-1', 1, 'https://lido.test/dark.png');
await cv.showUrl('https://lido.test/light.png');
listeners.JS_LISTENER_CHARTS.emit('SendLiveViewName', 'cv-test-1', 'coui://liveview/chart1', 'https://lido.test/light.png');
check('ChartView forwards SendLiveViewError code=1', chartEvents.length >= 1 && chartEvents[0].errorCode === 1, chartEvents);
check('ChartView forwards SendLiveViewName liveView url', chartEvents.length >= 2 && chartEvents[1].name === 'coui://liveview/chart1' && chartEvents[1].errorCode === 0, chartEvents);
cv.detach();
let bingSrc = '';
const bm = sandbox.TU154Nav.acquireBingMap('TEST_EFB_MAP', (s) => { bingSrc = s; });
bm.setParams(52.165, 20.967, 50000, 896);
await new Promise((res) => setTimeout(res, 320));
const bingParamCalls = coherentCalls.filter((c) => c[0] === 'SET_MAP_PARAMS');
check('BingMap sends delayed SET_MAP_PARAMS retries after bind', bingParamCalls.length >= 2, bingParamCalls.length);
check('BingMap constructs LatLong fallback object without global LatLong', bingParamCalls[0] && bingParamCalls[0][2] && bingParamCalls[0][2].__Type === 'LatLong', bingParamCalls[0]);
listeners.JS_LISTENER_MAPS.emit('MapUpdated', 77, 'coui://bing/map77');
check('BingMap delivers MapUpdated imgSrc callback', bingSrc === 'coui://bing/map77', bingSrc);
bm.detach();
console.log(`EFB_NAV_TEST: ${pass} passed, ${fail} failed | route=${ofp.dep}->${ofp.arr} (${ofp.waypoints.length} wpts, FAF=${ofp.fafIdent}@${ofp.fafAltFt}ft, dist=${ofp.distNm}nm)`);
process.exit(fail > 0 ? 1 : 0);
