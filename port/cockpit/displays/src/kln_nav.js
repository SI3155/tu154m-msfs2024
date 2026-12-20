// Tu-154M KLN 90B navdata gauge.
import {
  EventBus,
  FacilityLoader,
  FacilityRepository,
  FacilitySearchType,
  FacilityType,
  ICAO,
  RunwayUtils,
} from '@microsoft/msfs-sdk';
const M_FT = 3.280839895;
const NM_M = 1852;
const CHUNK_LINES = 2000;  // lines per comm bus message (the KLN parses 800 lines per frame)
const BATCH = 40;  // facilities per getFacilities call (gentler on Coherent IPC)
const NEAR = [  // per type: search type, facility type, max records within the radius
  { st: FacilitySearchType.Airport, ft: FacilityType.Airport, max: 700 },
  { st: FacilitySearchType.Vor, ft: FacilityType.VOR, max: 400 },
  { st: FacilitySearchType.Ndb, ft: FacilityType.NDB, max: 600 },
  { st: FacilitySearchType.Intersection, ft: FacilityType.Intersection, max: 8000 },
];
const SEARCH = [FacilitySearchType.Airport, FacilitySearchType.Vor, FacilitySearchType.Ndb, FacilitySearchType.Intersection];
const APT_FLAGS = 64 | 8;  // AirportFacilityDataFlags.Runways | Frequencies
const FREQ_LABEL = { 1: 'ATIS', 2: 'MCOM', 3: 'UNIC', 4: 'CTAF', 5: 'GRND', 6: 'TWR', 7: 'CLR', 8: 'APR', 9: 'DEP', 10: 'CTR', 11: 'FSS', 12: 'AWOS', 13: 'ASOS' };
const HARD = new Set([0, 4, 15, 16, 17, 18, 19, 23]);  // concrete, asphalt, oil treated, steel mats, bituminous, brick, macadam, tarmac
const WATER = new Set([2, 26, 27, 28, 29, 30, 31]);
const st = { loader: null, bus: null, ready: false, asks: [], procs: [], near: null, sessions: [], sets: [], sessionsOpened: 0, nearGen: 0, busy: false, sent: 0, errors: 0, lastError: '', timeouts: 0, step: 'idle', lastProc: '', lastZ: '' };
window.TU154_KLN_NAV = st;
function withTimeout(p, ms, fb) {
  return new Promise((res) => {
    let done = false;
    const t = setTimeout(() => {
      if (!done) { done = true; st.timeouts = (st.timeouts || 0) + 1; res(fb); }
    }, ms);
    Promise.resolve(p).then(
      (v) => { if (!done) { done = true; clearTimeout(t); res(v); } },
      () => { if (!done) { done = true; clearTimeout(t); res(fb); } }
    );
  });
}
async function loadBatch(l, part, flags, ms) {
  if (!part || !part.length) return [];
  const batchRes = await withTimeout(l.getFacilities(part, flags), ms || 2500, null);
  if (batchRes !== null) return batchRes;
  const each = await Promise.all(
    part.map((ic) => withTimeout(l.getFacilities([ic], flags), 1200, [null]))
  );
  return each.map((r) => (r && r[0]) || null);
}
async function loader() {
  if (!st.loader) {
    const bus = new EventBus(false, false);
    bus._busSync = { sendEvent() {} };
    st.loader = new FacilityLoader(FacilityRepository.getRepository(bus));
    await st.loader.awaitInitialization();
  }
  return st.loader;
}
// the KLN's font has A-Z, 0-9 and a few signs: names in plain capitals
function text(s) {
  let t = String(s == null ? '' : s);
  if (t.startsWith('TT:') && typeof Utils !== 'undefined' && Utils.Translate) {
    try { t = Utils.Translate(t) || ''; } catch (e) { t = ''; }
  }
  t = t.normalize ? t.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : t;
  return t.toUpperCase().replace(/[^A-Z0-9 \-]/g, ' ').replace(/\s+/g, ' ').trim();
}
const ident = (f) => text((f.icaoStruct && f.icaoStruct.ident) || (f.icao ? ICAO.getIdent(f.icao) : '')).replace(/ /g, '');
const region = (f) => text(f.icaoStruct ? f.icaoStruct.region : '').replace(/ /g, '');
const ok = (n) => typeof n === 'number' && isFinite(n);
const d6 = (n) => n.toFixed(6);
const icaoKey = (i) => `${i.type}|${i.region}|${i.airport}|${i.ident}`;
function airportLines(f, out) {
  const id = ident(f);
  if (!id || !ok(f.lat) || !ok(f.lon) || !f.runways || !f.runways.length) return;
  out.push(`A|${id}|${text(f.name)}|${d6(f.lat)}|${d6(f.lon)}|${Math.round((f.altitude || 0) * M_FT)}|${region(f)}|`);
  f.runways.forEach((r, i) => {
    let ends;
    try { ends = RunwayUtils.getOneWayRunways(r, i); } catch (e) { return; }
    if (!ends || ends.length < 2 || !ends.every((e) => ok(e.latitude) && ok(e.longitude) && ok(e.elevation) && ok(e.course))) return;
    const end = (e) => {
      const ils = e.ilsFrequency && e.ilsFrequency.freqMHz > 0 ? e.ilsFrequency : null;
      const name = RunwayUtils.getRunwayNameString(e.direction, e.runwayDesignator, true).replace(/[^0-9LCR]/g, '');
      return [name, Math.round(e.course), ils ? 1 : 0, ils ? ils.freqMHz.toFixed(2) : '0.00', ils ? Math.round(ils.localizerCourse) : 0,
        d6(e.latitude), d6(e.longitude), Math.round(e.elevation * M_FT),
        ils && ils.hasGlideslope && ils.glideslopeAngle > 0 ? ils.glideslopeAngle.toFixed(2) : '3.00', 50].join('|');
    };
    const surf = HARD.has(r.surface) ? 'HRD' : WATER.has(r.surface) ? 'WTR' : 'SFT';
    const light = r.lighting >= 2 ? 'L' : ' ';
    if (ok(r.length)) out.push(`R|${end(ends[0])}|${end(ends[1])}|${Math.round(r.length * M_FT)}|${surf}|${light}`);
  });
  for (const q of f.frequencies || []) {
    const lab = FREQ_LABEL[q.type];
    if (lab && ok(q.freqMHz) && q.freqMHz >= 100) out.push(`F|${lab.padEnd(5)}${q.freqMHz.toFixed(2)}`);
  }
}
function vorLines(f, out) {
  const id = ident(f);
  if (!id || !ok(f.lat) || !ok(f.lon) || f.type === 6 || f.vorClass === 4 || !(f.freqMHz > 100)) return;  // no localizers
  const dme = f.dme || f.type === 2 || f.type === 3 || f.type === 5 ? 1 : 0;
  const v = ok(f.magneticVariation) ? f.magneticVariation : 0;  // as the GNS 430 reads it: 0..180 west, above east
  const east = v > 180 ? 360 - v : -v;
  const range = ok(f.navRange) && f.navRange > 0 ? Math.round(f.navRange / NM_M) : 130;
  const elev = f.dme && ok(f.dme.alt) ? Math.round(f.dme.alt * M_FT) : 0;
  out.push(`V|${id}|${text(f.name)}|${Math.round(f.freqMHz * 100)}|${dme}|${range}|${d6(f.lat)}|${d6(f.lon)}|${elev}|${region(f)}|${east.toFixed(1)}`);
}
function ndbLines(f, out) {
  const id = ident(f);
  if (!id || !ok(f.lat) || !ok(f.lon) || !(f.freqMHz > 0)) return;
  const range = ok(f.range) && f.range > 0 ? Math.round(f.range / NM_M) : 50;
  out.push(`N|${id}|${text(f.name)}|${Math.round(f.freqMHz * 1000)}|${range}|${d6(f.lat)}|${d6(f.lon)}|${region(f)}`);  // freqMHz is kHz
}
function intLines(f, out) {
  const id = ident(f);
  if (id && ok(f.lat) && ok(f.lon)) out.push(`I|${id}|${d6(f.lat)}|${d6(f.lon)}|${region(f)}`);
}
function linesOf(ft, f, out) {
  if (!f) return;
  if (ft === FacilityType.Airport) airportLines(f, out);
  else if (ft === FacilityType.VOR) vorLines(f, out);
  else if (ft === FacilityType.NDB) ndbLines(f, out);
  else if (ft === FacilityType.Intersection) intLines(f, out);
}
// procedures
const PROC_FLAGS = 1 | 2 | 4 | 64;  // AirportFacilityDataFlags Approaches | Departures | Arrivals | Runways
const APP_LETTER = { 1: 'R', 2: 'S', 3: 'N', 4: 'I', 5: 'L', 6: 'U', 7: 'X', 8: 'D', 9: 'Q', 10: 'R', 11: 'B' };
const PROC_MAX_LINES = 20000;
function rwyName(num, des) {
  if (!(num >= 1 && num <= 36)) return '';
  return RunwayUtils.getRunwayNameString(num, des, true).replace(/[^0-9LCR]/g, '');
}
// names and idents in the procedure lines: letters and digits only
const alnum = (s) => text(s).replace(/[^A-Z0-9]/g, '');
const procName = (s) => alnum(s).slice(0, 7);
async function procedures(apId) {
  const out = [];
  let n = 0;
  if (!/^[A-Z0-9]{2,5}$/.test(apId)) return { out, n };
  st.lastProc = apId;
  st.step = 'apt-search:' + apId;
  const l = await loader();
  const rawIcaos = await withTimeout(l.searchByIdentWithIcaoStructs(FacilitySearchType.Airport, apId, 10), 2500, []);
  const icaos = (rawIcaos || [])
    .filter((i) => ICAO.isValueFacility(i, FacilityType.Airport) && text(i.ident).replace(/ /g, '') === apId);
  if (!icaos.length && apId.length >= 3) icaos.push(ICAO.value('A', '', '', apId));
  if (!icaos.length) return { out, n };
  st.step = 'apt-load:' + apId;
  let apt = (await loadBatch(l, [icaos[0]], PROC_FLAGS, 2500))[0] || null;
  if (!apt) apt = (await loadBatch(l, [icaos[0]], undefined, 2500))[0] || null;
  if (!apt) return { out, n };
  // runway fixes (RWxxx) sit on the runway thresholds
  const rwPos = {};
  (apt.runways || []).forEach((r, i) => {
    let ends;
    try { ends = RunwayUtils.getOneWayRunways(r, i); } catch (e) { return; }
    for (const e of ends || []) {
      const nm = rwyName(e.direction, e.runwayDesignator);
      if (nm && ok(e.latitude) && ok(e.longitude)) rwPos['RW' + nm] = { lat: e.latitude, lon: e.longitude };
    }
  });
  // a runway renumbered in the navdata but not in the scenery (19R vs 18R): the same letter one number off
  const rwNear = (id) => {
    const m = /^RW(\d\d)([LCR]?)$/.exec(id);
    if (!m) return null;
    const num = +m[1];
    for (const d of [-1, 1]) {
      const n2 = ((num + d + 35) % 36) + 1;
      const p = rwPos['RW' + String(n2).padStart(2, '0') + m[2]];
      if (p) return p;
    }
    return null;
  };
  const deps = apt.departures || [], arrs = apt.arrivals || [], apps = apt.approaches || [];
  const allLegs = [];
  for (const p of [...deps, ...arrs]) {
    for (const t of p.runwayTransitions || []) allLegs.push(...t.legs);
    for (const t of p.enRouteTransitions || []) allLegs.push(...t.legs);
    allLegs.push(...(p.commonLegs || []));
  }
  for (const a of apps) {
    for (const t of a.transitions || []) allLegs.push(...t.legs);
    allLegs.push(...(a.finalLegs || []), ...(a.missedLegs || []));
  }
  // the fixes' own records, so the KLN finds them by ident (createSIDSTAR enters each fix by ident and position)
  const want = new Map();
  for (const g of allLegs) {
    const i = g && g.fixIcaoStruct;
    if (!i || !i.ident || i.type === 'R' || i.type === 'A') continue;
    if (!want.has(icaoKey(i))) want.set(icaoKey(i), i);
  }
  const fac = new Map();
  const list = [...want.values()];
  st.step = 'proc-fixes:' + apId;
  for (let k = 0; k < list.length; k += BATCH) {
    const fs = await loadBatch(l, list.slice(k, k + BATCH), undefined, 2500);
    (fs || []).forEach((f, j) => {
      if (!f) return;
      fac.set(icaoKey(list[k + j]), f);
      const ft = ICAO.isValueFacility(list[k + j], FacilityType.VOR) ? FacilityType.VOR
        : ICAO.isValueFacility(list[k + j], FacilityType.NDB) ? FacilityType.NDB : FacilityType.Intersection;
      try { linesOf(ft, f, out); } catch (e) { st.errors++; }
    });
  }
  // a leg's fix: ident, position, fly-over; null when the leg has no fix the KLN can use
  const fix = (g) => {
    const i = g && g.fixIcaoStruct;
    if (!i || !i.ident) return null;
    let id = alnum(i.ident);
    if (!id) return null;
    if (i.type === 'R') id = id.replace(/^RW(\d)(?!\d)/, 'RW0$1');  // RW1L as RW01L (Felis finds the runway in the ident)
    let p = null;
    if (i.type === 'R') p = rwPos[id] || rwNear(id);
    else if (i.type === 'A') p = id === apId ? { lat: apt.lat, lon: apt.lon } : null;
    else { const f = fac.get(icaoKey(i)); if (f && ok(f.lat) && ok(f.lon)) p = { lat: f.lat, lon: f.lon }; }
    if (!p && ok(g.lat) && ok(g.lon)) p = { lat: g.lat, lon: g.lon };
    if (!p) return null;
    return { id, rw: i.type === 'R', lat: p.lat, lon: p.lon, fo: g.flyOver ? 1 : 0 };
  };
  // runway fixes only in approaches: Felis' SID / STAR code enters fixes by ident and has no runway records
  const seqOf = (rw) => (...legs) => {
    const r = [];
    for (const g of legs) {
      const x = fix(g);
      if (x && (rw || !x.rw) && !(r.length && r[r.length - 1].id === x.id)) r.push(x);
    }
    return r;
  };
  const seq = seqOf(false), seqApp = seqOf(true);
  const csv = (a, b, x) => `${a},${b},${x.id},${d6(x.lat)},${d6(x.lon)},${x.fo},`;
  // one group (a procedure's runway, a transition) at a time; a group that would pass PROC_MAX_LINES is left out whole
  const X = (ext, a, b, fixes) => {
    if (n + fixes.length > (st.procMax || PROC_MAX_LINES)) { st.procCut = (st.procCut || 0) + 1; return; }
    for (const x of fixes) { out.push(`X|${apId}|${ext}|${csv(a, b, x)}`); n++; }
  };
  for (const [list2, ext, sid] of [[deps, 'sid', true], [arrs, 'star', false]]) {
    const trs = [], used = new Set();
    for (const p of list2) {
      const name = procName(p.name);
      if (!name || used.has(name)) continue;  // Felis keys procedures by name: one per name
      used.add(name);
      const common = p.commonLegs || [];
      const rts = (p.runwayTransitions || []).map((t) => ({ rw: rwyName(t.runwayNumber, t.runwayDesignation), legs: t.legs }))
        .filter((t) => t.rw);
      let last = null;
      if (rts.length) {
        for (const t of rts) {
          const fx = sid ? seq(...t.legs, ...common) : seq(...common, ...t.legs);
          if (fx.length) { X(ext, name, t.rw, fx); if (sid) last = fx[fx.length - 1].id; }
        }
      } else {
        const fx = seq(...common);
        if (fx.length) { X(ext, name, 'ALL', fx); if (sid) last = fx[fx.length - 1].id; }
      }
      for (const t of p.enRouteTransitions || []) {
        const tn = procName(t.name);
        let fx = seq(...t.legs);
        if (sid && fx.length && fx[0].id === last) fx = fx.slice(1);  // Felis adds SID transition fixes as they come
        if (tn && fx.length) trs.push([tn, name, fx]);
      }
    }
    for (const [tn, name, fx] of trs) X(ext + 'trs', tn, name, fx);
  }
  const atrs = [], aused = new Set();
  for (const a of apps) {
    const rw = rwyName(a.runwayNumber, a.runwayDesignator);
    const letter = APP_LETTER[a.approachType];
    if (!rw || !letter) continue;
    const name = letter + rw + alnum(a.approachSuffix || '').slice(0, 1);
    const fx = seqApp(...(a.finalLegs || []), ...(a.missedLegs || []));
    if (!fx.length || aused.has(name)) continue;
    aused.add(name);
    X('app', name, rw, fx);
    for (const t of a.transitions || []) {
      const tfx = seq(...t.legs);
      const tn = procName(t.name) || (tfx.length ? tfx[0].id : '');
      if (tn && tfx.length) atrs.push([tn, name, tfx]);
    }
  }
  for (const [tn, name, fx] of atrs) X('apptrs', tn, name, fx);
  return { out, n };
}
async function procAnswer(apId) {
  let r = { out: [], n: 0 };
  try { r = await procedures(apId); } catch (e) { st.errors++; st.lastError = String(e && e.message || e); r = { out: [], n: 0 }; }
  r.out.push(`Z|${apId}|${r.n}`);
  send(r.out);
  st.lastZ = apId + ':' + r.n;
  st.step = 'idle';
}
// whole records per message: cut only before a record's first line
function send(lines) {
  let from = 0;
  while (from < lines.length) {
    let to = Math.min(lines.length, from + CHUNK_LINES);
    while (to < lines.length && to > from + 1 && /^[RF]\|/.test(lines[to])) to++;
    st.bus.callWasm('TU154_KLN_DB', lines.slice(from, to).join('\n'));
    st.sent++;
    from = to;
  }
}
async function drainUrgent() {
  while (st.asks.length || st.procs.length) {
    const a = st.asks.length ? st.asks.shift() : null;
    const pr = !a && st.procs.length ? st.procs.pop() : null;
    try {
      if (a) await search(a.id, a.type, a.prefix);
      else if (pr) await procAnswer(pr);
    } catch (e) { st.errors++; st.lastError = String(e && e.message || e); }
  }
}
async function facilities(l, ft, icaos, out, gen) {
  for (let i = 0; i < icaos.length; i += BATCH) {
    if (gen !== undefined && gen !== st.nearGen) return false;
    if (gen !== undefined && (st.asks.length || st.procs.length)) await drainUrgent();
    if (gen !== undefined && gen !== st.nearGen) return false;
    const part = icaos.slice(i, i + BATCH);
    const fs = await loadBatch(l, part, ft === FacilityType.Airport ? APT_FLAGS : undefined, 2500);
    for (const f of fs || []) { try { linesOf(ft, f, out); } catch (e) { st.errors++; } }
  }
  return true;
}
async function near(lat, lon, rNm, gen, full) {
  const l = await loader();
  for (let k = 0; k < NEAR.length; k++) {
    const t = NEAR[k];
    if (gen !== st.nearGen) return;
    st.step = 'near:' + k;
    if (!st.sessions[k]) {
      st.sessions[k] = await l.startNearestSearchSessionWithIcaoStructs(t.st);
      st.sets[k] = { held: new Map(), unsent: new Map() };
      st.sessionsOpened++;
    }
    const set = st.sets[k];
    const r = await withTimeout(st.sessions[k].searchNearest(lat, lon, rNm * NM_M, t.max), 5000, { added: [], removed: [] });
    for (const i of (r && r.removed) || []) { set.held.delete(icaoKey(i)); set.unsent.delete(icaoKey(i)); }
    for (const i of (r && r.added) || []) { set.held.set(icaoKey(i), i); set.unsent.set(icaoKey(i), i); }
    if (full) set.unsent = new Map(set.held);
    const out = [];
    const list = [...set.unsent.values()];
    const done = await facilities(l, t.ft, list, out, gen);  // keep await out of unary !: Coherent GT's JSC rejects !await
    if (!done || gen !== st.nearGen) return;  // cut short: the rest stays unsent for next time
    send(out);
    for (const i of list) set.unsent.delete(icaoKey(i));
    await new Promise((res) => setTimeout(res, 50));  // yield before next facility type
    if (st.asks.length || st.procs.length) await drainUrgent();
  }
  send(['E|0']);
  st.step = 'idle';
}
async function search(id, type, prefix) {
  const out = [];
  const stp = SEARCH[type];
  st.step = 'search:' + prefix;
  if (stp !== undefined && /^[A-Z0-9]{1,5}$/.test(prefix)) {
    const l = await loader();
    const ft = NEAR[type].ft;
    const rawIcaos = await withTimeout(l.searchByIdentWithIcaoStructs(stp, prefix, 40), 2500, []);
    const icaos = (rawIcaos || []).filter((i) => ICAO.isValueFacility(i, ft));
    await facilities(l, ft, icaos, out);
  }
  out.push(`E|${id}`);
  send(out);
  st.step = 'idle';
}
async function pump() {
  if (st.busy) return;
  st.busy = true;
  try {
    while (st.asks.length || st.procs.length || st.near) {
      if (st.asks.length || st.procs.length) {
        await drainUrgent();
      } else {
        const n = st.near;
        st.near = null;
        try { await near(n.lat, n.lon, n.r, n.gen, n.full); }
        catch (e) { st.errors++; st.lastError = String(e && e.message || e); }
      }
    }
  } finally { st.busy = false; }
}
function onAsk(msg) {
  const m = String(msg == null ? '' : msg).replace(/\0+$/, '');
  const f = m.split('|');
  if (f[0] === 'P') {
    const lat = Number(f[1]), lon = Number(f[2]), r = Math.max(10, Math.min(400, Number(f[3]) || 250));
    if (!isFinite(lat) || !isFinite(lon)) return;
    const full = f[4] === '1' || (st.near && st.near.full);  // a replaced full request stays full
    st.nearGen++;  // a newer area replaces one still loading
    st.near = { lat, lon, r, gen: st.nearGen, full };
  } else if (f[0] === 'S') {
    if (st.asks.length < 16) st.asks.push({ id: Number(f[1]) || 0, type: Number(f[2]) || 0, prefix: f.slice(3).join('|') });
  } else if (f[0] === 'T') {
    const id = String(f[2] || '');
    if (/^[A-Z0-9]{2,5}$/.test(id)) {
      const ix = st.procs.indexOf(id);
      if (ix >= 0) st.procs.splice(ix, 1);
      st.procs.push(id);
      while (st.procs.length > 16) st.procs.shift();
    }
  } else return;
  pump();
}
class TU154KlnNav extends BaseInstrument {
  get templateID() { return 'TU154_KLN'; }
  get isInteractive() { return false; }
  connectedCallback() {
    super.connectedCallback();
    this._bindBus(0);
  }
  _bindBus(tries) {
    try {
      if (st.bus) return;
      if (typeof RegisterCommBusListener === 'function') {
        st.bus = RegisterCommBusListener(() => {
          st.bus.on('TU154_KLN_ASK', onAsk);
          st.ready = true;
        });
        return;
      }
      if (tries === 0 && typeof Include !== 'undefined' && Include.addScript) {
        Include.addScript('/JS/Services/CommBus.js', () => this._bindBus(1));
        return;
      }
      if (tries < 20) setTimeout(() => this._bindBus(tries + 1), 250);
    } catch (e) { st.errors++; st.lastError = String(e && e.message || e); }
  }
  disconnectedCallback() {
    try { if (st.bus) st.bus.off('TU154_KLN_ASK', onAsk); } catch (e) {   }
    super.disconnectedCallback && super.disconnectedCallback();
  }
}
registerInstrument('tu154-kln-nav', TU154KlnNav);
