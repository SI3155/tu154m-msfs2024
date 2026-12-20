const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert/strict');
const BUNDLE = path.join(__dirname, '..', 'html_ui', 'Pages', 'VCockpit', 'Instruments', 'TU154', 'KLN', 'TU154_KLN.js');
const FIXTURE = path.join(__dirname, '..', 'fixtures', 'kln_proc_uuee.txt');
const sent = [];
let onAsk = null;
const g = {
  console, setTimeout, clearTimeout, Promise, Math, Date, JSON, Number, String, Array, Object, Map, Set, WeakMap, Symbol, Error, RegExp,
  Float64Array, Uint8Array, Int32Array, Uint32Array, ArrayBuffer, DataView, isFinite, parseFloat, parseInt,
  BaseInstrument: class { connectedCallback() {} },
  registerInstrument(name, cls) { g.__cls = cls; },
  RegisterCommBusListener(cb) {
    const l = { on(n, f) { if (n === 'TU154_KLN_ASK') onAsk = f; }, off() {}, callWasm(n, s) { sent.push([n, s]); return Promise.resolve(); } };
    setTimeout(cb, 0);
    return l;
  },
  SimVar: { GetSimVarValue: () => 0, SetSimVarValue: () => Promise.resolve() },
  Coherent: { call: () => Promise.resolve(), on: () => ({ clear() {} }) },
  RegisterViewListener: (n, cb) => { setTimeout(() => cb && cb(), 0); return { on() {}, off() {}, call: () => Promise.resolve(), unregister() {} }; },
  RunwayDesignator: { RUNWAY_DESIGNATOR_NONE: 0, RUNWAY_DESIGNATOR_LEFT: 1, RUNWAY_DESIGNATOR_RIGHT: 2, RUNWAY_DESIGNATOR_CENTER: 3,
    RUNWAY_DESIGNATOR_WATER: 4, RUNWAY_DESIGNATOR_A: 5, RUNWAY_DESIGNATOR_B: 6 },
  Avionics: { Utils: { DEG2RAD: Math.PI / 180, RAD2DEG: 180 / Math.PI } },
  RegisterGenericDataListener: (cb) => { setTimeout(() => cb && cb(), 0); return { send: () => { g.GDL_SENT = (g.GDL_SENT || 0) + 1; }, onDataReceived() {} }; },
  requestAnimationFrame: (fn) => { g.RAFN = (g.RAFN || 0) + 1; if (g.RAFN < 200) setTimeout(fn, 5); },
  Utils: { Translate: (s) => s },
};
g.window = g; g.globalThis = g; g.self = g;
vm.createContext(g);
const code = fs.readFileSync(BUNDLE, 'utf8');
assert.equal(/[!+\-~]\s*await\b/.test(code), false, 'Old JSC forbids unary op on await');
assert.equal(/=>\s*\/[^/*]/.test(code), false, 'Old JSC forbids =>/regex/');
assert.equal(/[^\x00-\x7f]/.test(code), false, 'bundle must be ASCII-only');
vm.runInContext(code, g);
assert.equal(typeof g.__cls, 'function', 'registerInstrument must be called');
const st = g.TU154_KLN_NAV;
// fake facility database
const ic = (type, region, airport, ident) => ({ __Type: 'JS_ICAO', type, region, airport, ident });
const key = (i) => `${i.type}|${i.region}|${i.airport}|${i.ident}`;
const W = (id, lat, lon, region = 'UU', apt = '') => ({ icaoStruct: ic('W', region, apt, id), name: '', lat, lon, region });
const fixes = [
  W('SVISI', 56.19134, 37.41905), W('BWZUG', 56.06281, 37.26556), W('QTFHD', 56.07115, 37.42526), W('VFUPF', 55.84624, 37.43002),
  W('AVKBA', 55.84744, 37.70242), W('JCAFO', 55.82602, 37.75456), W('CI01L', 55.90, 37.40, 'UU', 'UUEE'), W('D140A', 55.93, 37.48, 'UU', 'UUEE'),
  W('CF19R', 56.08, 37.43, 'UU', 'UUEE'), W('FF19R', 56.04, 37.425, 'UU', 'UUEE'), W('SD19R', 56.01, 37.42, 'UU', 'UUEE'), W('FF01L', 55.92, 37.405, 'UU', 'UUEE'),
  { icaoStruct: ic('V', 'UU', '', 'SHR'), name: 'Sheremetyevo', lat: 55.95, lon: 37.36, freqMHz: 114.0, magneticVariation: 349, navRange: 240760, type: 5, vorClass: 3, dme: { alt: 190 } },
];
const RWI = { latitude: 55.9726, longitude: 37.4146, elevation: 190, primaryElevation: 190, secondaryElevation: 190, primaryThresholdLength: 0, secondaryThresholdLength: 0,
  primaryBlastpadLength: 0, secondaryBlastpadLength: 0, primaryOverrunLength: 0, secondaryOverrunLength: 0, width: 60, surface: 4, lighting: 3 };
const R = (n, d) => ic('R', '', 'UUEE', 'RW' + String(n).padStart(2, '0') + d);
const leg = (type, fix, flyOver = false) => ({ type, fixIcaoStruct: fix || ic('', '', '', ''), flyOver });
const f = (id) => { const x = fixes.find((y) => y.icaoStruct.ident === id); if (!x) throw new Error('no fix ' + id); return x.icaoStruct; };
const uuee = {
  icaoStruct: ic('A', '', '', 'UUEE'), name: 'Sheremetyevo', lat: 55.972642, lon: 37.414589, altitude: 190, region: 'UU',
  runways: [
    { ...RWI, designation: '1-19', designatorCharPrimary: 1, designatorCharSecondary: 2, direction: 10, length: 3460,
      primaryILSFrequency: { freqMHz: 110.1, localizerCourse: 10, hasGlideslope: true, glideslopeAngle: 3 }, secondaryILSFrequency: { freqMHz: 0 } },
    { ...RWI, latitude: 55.96, longitude: 37.43, designation: '14-32', designatorCharPrimary: 3, designatorCharSecondary: 3, direction: 140, length: 3420,
      primaryILSFrequency: { freqMHz: 0 }, secondaryILSFrequency: { freqMHz: 0 } },
  ],
  frequencies: [{ type: 6, freqMHz: 118.1 }],
  departures: [
    { name: 'SVI1A', commonLegs: [leg(18, f('SVISI'))],
      runwayTransitions: [{ runwayNumber: 1, runwayDesignation: 1, legs: [leg(19), leg(7, f('CI01L'))] },
        { runwayNumber: 14, runwayDesignation: 3, legs: [leg(2), leg(7, f('D140A'))] }],
      enRouteTransitions: [{ name: 'BWZUG', legs: [leg(15, f('SVISI')), leg(18, f('BWZUG'))] }] },
    { name: 'QTF2B', commonLegs: [leg(4, R(1, 'L')), leg(18, f('QTFHD'), true)], runwayTransitions: [], enRouteTransitions: [] },
    { name: 'SVI1A', commonLegs: [leg(18, f('QTFHD'))], runwayTransitions: [], enRouteTransitions: [] },  // same name: left out
    { name: 'VEC1', commonLegs: [leg(19), leg(22)], runwayTransitions: [], enRouteTransitions: [] },  // no fix: left out
  ],
  arrivals: [
    { name: 'VFU1C', commonLegs: [leg(15, f('VFUPF')), leg(18, f('SHR'))],
      runwayTransitions: [{ runwayNumber: 19, runwayDesignation: 2, legs: [leg(18, f('SHR')), leg(18, f('CF19R'))] }],
      enRouteTransitions: [{ name: 'AVKBA', legs: [leg(15, f('AVKBA')), leg(18, f('VFUPF'))] }, { name: 'JCAFO', legs: [leg(15, f('JCAFO')), leg(18, f('VFUPF'))] }] },
  ],
  approaches: [
    { name: 'RNAV 19R', approachType: 10, approachSuffix: '', runwayNumber: 19, runwayDesignator: 2,
      transitions: [{ name: 'SVISI', legs: [leg(15, f('SVISI')), leg(18, f('CF19R'))] }],
      finalLegs: [leg(15, f('CF19R')), leg(18, f('FF19R')), leg(18, f('SD19R')), leg(18, R(19, 'R'), true)],
      missedLegs: [leg(2), leg(7, f('QTFHD')), leg(14, f('QTFHD'))] },
    { name: 'ILS 01L', approachType: 4, approachSuffix: '', runwayNumber: 1, runwayDesignator: 1, transitions: [],
      finalLegs: [leg(15, f('FF01L')), leg(18, ic('R', '', 'UUEE', 'RW1L'))], missedLegs: [] },  // unpadded runway ident
    { name: 'VOR/DME Z 32C', approachType: 8, approachSuffix: 'Z', runwayNumber: 32, runwayDesignator: 3, transitions: [],
      finalLegs: [leg(15, f('SHR')), leg(18, R(32, 'C'))], missedLegs: [] },
    { name: 'VOR-A', approachType: 2, approachSuffix: 'A', runwayNumber: 0, runwayDesignator: 0, transitions: [],  // circling: left out
      finalLegs: [leg(15, f('SHR'))], missedLegs: [] },
    { name: 'GPS 19R', approachType: 1, approachSuffix: '', runwayNumber: 19, runwayDesignator: 2, transitions: [],  // R19R again: left out
      finalLegs: [leg(15, f('QTFHD'))], missedLegs: [] },
  ],
};
const uuww = {
  icaoStruct: ic('A', '', '', 'UUWW'), name: 'Vnukovo', lat: 55.59, lon: 37.26, altitude: 200, region: 'UU',
  runways: [{ ...RWI, latitude: 55.59, longitude: 37.26, designation: '18-36', designatorCharPrimary: 1, designatorCharSecondary: 2, direction: 180, length: 3000,
    primaryILSFrequency: { freqMHz: 0 }, secondaryILSFrequency: { freqMHz: 0 } }],
  frequencies: [], departures: [], arrivals: [],
  approaches: [
    { name: 'RNAV 19L', approachType: 10, approachSuffix: '-', runwayNumber: 19, runwayDesignator: 1, transitions: [],
      finalLegs: [leg(15, ic('W', 'UU', 'UUWW', 'AB-1')), leg(18, ic('R', '', 'UUWW', 'RW19L'))], missedLegs: [] },
    { name: 'RNAV Y 36R', approachType: 10, approachSuffix: 'Y', runwayNumber: 36, runwayDesignator: 2, transitions: [],
      finalLegs: [leg(15, ic('W', 'UU', 'UUWW', 'AB-1')), leg(18, f('QTFHD')), leg(18, ic('R', '', 'UUWW', 'RW36R'))], missedLegs: [] },
  ],
};
fixes.push(W('AB-1', 55.70, 37.25, 'UU', 'UUWW'));
const all = [uuee, uuww, ...fixes];
const flagsSeen = [];
let opened = 0;
st.loader = {
  // intersections (search type 2): 1st search SVISI + BWZUG, 2nd QTFHD in and SVISI out, then nothing new
  async startNearestSearchSessionWithIcaoStructs(t) {
    opened++;
    let n = 0;
    return { async searchNearest() {
      n++;
      if (t !== 2) return { added: [], removed: [] };
      if (n === 1) return { added: [f('SVISI'), f('BWZUG')], removed: [] };
      if (n === 2) return { added: [f('QTFHD')], removed: [f('SVISI')] };
      return { added: [], removed: [] };
    } };
  },
  async getFacilities(icaos, flags) { flagsSeen.push(flags); return icaos.map((i) => all.find((x) => key(x.icaoStruct) === key(i)) || null); },
  async searchByIdentWithIcaoStructs(t, p, max) { return all.filter((x) => x.icaoStruct.type === 'A' && x.icaoStruct.ident.startsWith(p)).map((x) => x.icaoStruct).slice(0, max); },
};
(async () => {
  const inst = new g.__cls();
  inst.connectedCallback();
  await new Promise((r) => setTimeout(r, 10));
  assert(st.ready && onAsk, 'gauge did not register its listener');
  onAsk('T|5|UUEE\0');
  onAsk('T|6|ZZZZ');  // unknown airport: just Z
  onAsk('T|7|bad id');  // not an ident: ignored
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(st.errors, 0, 'gauge errors: ' + st.lastError);
  assert(flagsSeen.includes(1 | 2 | 4 | 64), 'airport not loaded with procedures + runways');
  const lines = sent.map((s) => s[1]).join('\n').split('\n');
  const z = lines.filter((l) => l.startsWith('Z|'));
  assert.deepEqual(z, ['Z|UUEE|' + lines.filter((l) => l.startsWith('X|')).length, 'Z|ZZZZ|0'], 'Z lines ' + JSON.stringify(z));
  const X = lines.filter((l) => l.startsWith('X|')).map((l) => l.split('|').slice(2).join('|'));
  const exp = [
    'sid|SVI1A,01L,CI01L,55.900000,37.400000,0,', 'sid|SVI1A,01L,SVISI,56.191340,37.419050,0,',
    'sid|SVI1A,14C,D140A,55.930000,37.480000,0,', 'sid|SVI1A,14C,SVISI,56.191340,37.419050,0,',
    'sid|QTF2B,ALL,QTFHD,56.071150,37.425260,1,',
    'sidtrs|BWZUG,SVI1A,BWZUG,56.062810,37.265560,0,',
    'star|VFU1C,19R,VFUPF,55.846240,37.430020,0,', 'star|VFU1C,19R,SHR,55.950000,37.360000,0,', 'star|VFU1C,19R,CF19R,56.080000,37.430000,0,',
    'startrs|AVKBA,VFU1C,AVKBA,55.847440,37.702420,0,', 'startrs|AVKBA,VFU1C,VFUPF,55.846240,37.430020,0,',
    'startrs|JCAFO,VFU1C,JCAFO,55.826020,37.754560,0,', 'startrs|JCAFO,VFU1C,VFUPF,55.846240,37.430020,0,',
  ];
  assert.deepEqual(X.slice(0, exp.length), exp, 'SID / STAR lines:\n' + X.join('\n'));
  const app = X.slice(exp.length);
  assert.equal(app.length, 11, 'approach lines:\n' + app.join('\n'));
  assert.deepEqual(app.slice(0, 5).map((l) => l.split(',').slice(0, 3).join(',')),
    ['app|R19R,19R,CF19R', 'app|R19R,19R,FF19R', 'app|R19R,19R,SD19R', 'app|R19R,19R,RW19R', 'app|R19R,19R,QTFHD']);
  assert(/,1,$/.test(app[3]), 'runway fix fly-over lost');
  const rw19 = app[3].split(','); assert(Math.abs(+rw19[3] - 55.988) < 0.01 && Math.abs(+rw19[4] - 37.42) < 0.01, 'RW19R not at its threshold: ' + app[3]);
  assert.deepEqual(app.slice(5, 9).map((l) => l.split(',').slice(0, 3).join(',')),
    ['app|I01L,01L,FF01L', 'app|I01L,01L,RW01L', 'app|D32CZ,32C,SHR', 'app|D32CZ,32C,RW32C']);
  assert.deepEqual(app.slice(9).map((l) => l.split(',').slice(0, 3).join(',')), ['apptrs|SVISI,R19R,SVISI', 'apptrs|SVISI,R19R,CF19R']);
  // the fixes' own records come before the X lines: every intersection once, the VOR as a V line
  const recs = lines.filter((l) => /^[VNI]\|/.test(l));
  assert.equal(recs.filter((l) => l.startsWith('I|')).length, 12, 'intersection records:\n' + recs.join('\n'));
  assert(recs.some((l) => l.startsWith('V|SHR|SHEREMETYEVO|11400|1|130|')), 'VOR record');
  assert(lines.findIndex((l) => l.startsWith('X|')) > lines.findIndex((l) => l.startsWith('I|')), 'records after X lines');
  const area = async (msg) => {
    const k = sent.length;
    onAsk(msg);
    await new Promise((r) => setTimeout(r, 300));
    return sent.slice(k).map((x) => x[1]).join('\n').split('\n');
  };
  let a = await area('P|55.97|37.41|250|1');
  assert.deepEqual(a.map((l) => l.split('|')[1]), ['SVISI', 'BWZUG', '0'], 'first area: ' + a.join(' / '));
  a = await area('P|56.5|37.41|250');
  assert.deepEqual(a, ['I|QTFHD|56.071150|37.425260|UU', 'E|0'], 'second area (only new): ' + a.join(' / '));
  a = await area('P|56.5|37.41|250');
  assert.deepEqual(a, ['E|0'], 'third area (nothing new): ' + a.join(' / '));
  a = await area('P|56.5|37.41|250|1');
  assert.deepEqual(a.map((l) => l.split('|')[1]).sort(), ['BWZUG', 'QTFHD', '0'].sort(), 'full area: ' + a.join(' / '));
  assert.equal(opened, 4, 'search sessions opened: ' + opened);
  // UUWW: RW19L found as the scenery's 18L threshold; AB-1 and suffix "-" as AB1 / no suffix; Lua's line check passes
  const LUA_X = /^[A-Za-z0-9]+,[A-Za-z0-9]+,[A-Za-z0-9]+,-?[\d.]+,-?[\d.]+,[01],$/;
  const ww = async (max) => {
    st.procMax = max;
    const k = sent.length;
    onAsk('T|9|UUWW');
    await new Promise((r) => setTimeout(r, 300));
    st.procMax = 0;
    return sent.slice(k).map((x) => x[1]).join('\n').split('\n').filter((l) => /^[XZ]\|/.test(l));
  };
  let w = await ww(0);
  assert.deepEqual(w.map((l) => l.split('|').slice(2).join('|').split(',').slice(0, 3).join(',')),
    ['app|R19L,19L,AB1', 'app|R19L,19L,RW19L', 'app|R36RY,36R,AB1', 'app|R36RY,36R,QTFHD', 'app|R36RY,36R,RW36R', '5'], 'UUWW: ' + w.join(' / '));
  assert(w.filter((l) => l.startsWith('X|')).every((l) => LUA_X.test(l.split('|')[3])), 'UUWW lines Lua would drop: ' + w.join(' / '));
  const r19 = w[1].split('|')[3].split(','), r18 = w[4].split('|')[3].split(',');
  assert(Math.abs(+r19[3] - 55.6035) < 0.002 && Math.abs(+r19[4] - 37.26) < 0.002, 'RW19L not at the 18L threshold: ' + w[1]);
  assert(Math.abs(+r18[3] - 55.5765) < 0.002, 'RW36R threshold: ' + w[4]);
  // line cap 4: the first approach (2 lines) goes, the second (3 lines) is left out whole
  w = await ww(4);
  assert.deepEqual(w.map((l) => l.split('|')[3] === undefined ? l : l.split('|')[3].split(',').slice(0, 3).join(',')),
    ['R19L,19L,AB1', 'R19L,19L,RW19L', 'Z|UUWW|2'], 'UUWW capped: ' + w.join(' / '));
  // burst > 4 T requests during an active area search: never drop the latest airport, answer LIFO before E|0
  const burstStart = sent.length;
  onAsk('P|55.97|37.41|250|1');
  onAsk('T|20|A001');
  onAsk('T|21|A002');
  onAsk('T|22|A003');
  onAsk('T|23|A004');
  onAsk('T|24|A005');
  onAsk('T|25|UUWW');
  await new Promise((r) => setTimeout(r, 400));
  const burstLines = sent.slice(burstStart).map((x) => x[1]).join('\n').split('\n');
  const idxUuww = burstLines.indexOf('Z|UUWW|5');
  const idxA005 = burstLines.indexOf('Z|A005|0');
  const idxEnd = burstLines.indexOf('E|0');
  assert(idxUuww >= 0, 'latest T request UUWW was dropped after >4 queued airports: ' + burstLines.join(' / '));
  assert(idxA005 > idxUuww, `LIFO failed: expected Z|UUWW|5 (${idxUuww}) before Z|A005|0 (${idxA005})`);
  assert(idxEnd > idxUuww, `near() preemption failed: expected Z|UUWW|5 (${idxUuww}) before E|0 (${idxEnd})`);
  // never-resolving FacilityLoader promise must time out cleanly without wedging st.busy or losing sibling fixes
  const origGetFac = st.loader.getFacilities;
  const origSearch = st.loader.searchByIdentWithIcaoStructs;
  const hangIcao = ic('W', 'UU', '', 'HANG1');
  const hangApt = {
    ...uuww,
    icaoStruct: ic('A', '', '', 'UHNG'),
    approaches: [
      { name: 'RNAV 19L', approachType: 10, approachSuffix: '', runwayNumber: 19, runwayDesignator: 1, transitions: [],
        finalLegs: [leg(15, hangIcao), leg(18, f('QTFHD')), leg(18, ic('R', '', 'UHNG', 'RW19L'))], missedLegs: [] },
    ],
  };
  all.push(hangApt);
  st.loader.getFacilities = (icaos, flags) => {
    if (icaos.some((i) => i.ident === 'HANG1')) return new Promise(() => {});  // simulates dropped Coherent event
    return origGetFac(icaos, flags);
  };
  const t0Hang = Date.now();
  const hangStart = sent.length;
  onAsk('T|30|UHNG');
  while (Date.now() - t0Hang < 6000 && (st.busy || !sent.slice(hangStart).some((x) => x[1].includes('Z|UHNG|')))) {
    await new Promise((r) => setTimeout(r, 100));
  }
  st.loader.getFacilities = origGetFac;
  st.loader.searchByIdentWithIcaoStructs = origSearch;
  const hangLines = sent.slice(hangStart).map((x) => x[1]).join('\n').split('\n');
  assert(!st.busy, 'st.busy stayed wedged after hanging facility');
  assert(st.timeouts >= 1, 'expected timeout counter >= 1, got ' + st.timeouts);
  assert(hangLines.some((l) => l.startsWith('I|QTFHD|')), 'valid sibling fix QTFHD lost during hanging-item recovery');
  assert(hangLines.some((l) => l === 'Z|UHNG|2'), 'expected Z|UHNG|2 after recovering sibling fixes: ' + hangLines.join(' / '));
  assert.equal(st.errors, 0, 'gauge errors: ' + st.lastError);
  if (process.argv.includes('--write')) {
    const ans = lines.slice(0, lines.indexOf('Z|UUEE|' + X.length) + 1);
    fs.writeFileSync(FIXTURE, ans.join('\n') + '\n');
    console.log('wrote', FIXTURE, ans.length, 'lines');
  }
  console.log(`PASS test_kln_nav: ${X.length} procedure lines, ${recs.length} fix records, ${sent.length} message(s)`);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
