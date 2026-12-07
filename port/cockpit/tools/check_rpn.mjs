// Offline check of the generated cockpit behaviours
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
// RPN
const cache = new Map();
function compile(code) {
  if (cache.has(code)) return cache.get(code);
  const toks = code.match(/\([^)]*\)|'[^']*'|\S+/g) || [];
  const close = new Array(toks.length).fill(-1), elseClose = new Array(toks.length).fill(-1), stack = [];
  toks.forEach((t, i) => {
    if (t === 'if{' || t === 'els{') stack.push(i);
    else if (t === '}') { const j = stack.pop(); if (j === undefined) throw new Error('unbalanced } in ' + code); close[j] = i; }
  });
  if (stack.length) throw new Error('unbalanced { in ' + code);
  // an if-block whose } is followed by els{: remember where that else block ends
  toks.forEach((t, i) => { if (t === 'if{' && toks[close[i] + 1] === 'els{') elseClose[close[i]] = close[close[i] + 1]; });
  const known = /^(-?\d*\.?\d+(e-?\d+)?|'[^']*'|\([^)]*\)|[sl]\d|sp\d|p\d|if\{|els\{|\}|quit|scmi|scmp|[-+*/%<>!]|<=|>=|==|!=|and|or|not|abs|neg|min|max|flr|ceil|d|r|p)$/i;
  for (const t of toks) if (!known.test(t)) throw new Error(`unknown token "${t}" in ${code}`);
  const c = { toks, close, elseClose };
  cache.set(code, c);
  return c;
}
function run(code, env) {
  const { toks, close, elseClose } = compile(code);
  const st = [], reg = [];
  const pop = () => { if (!st.length) throw new Error('stack underflow in ' + code); return st.pop(); };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.startsWith("'")) { st.push(t.slice(1, -1)); continue; }
    if (t.startsWith('(>')) { const name = t.slice(2, -1).split(',')[0].trim(); env.write(name, pop()); continue; }
    if (t.startsWith('(')) { st.push(env.read(t.slice(1, -1).split(',')[0].trim())); continue; }
    if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(t)) { st.push(Number(t)); continue; }
    let m;
    if ((m = /^(sp|s|l)(\d)$/.exec(t))) { if (m[1] === 'l') st.push(reg[m[2]] ?? 0); else { reg[m[2]] = st.at(-1); if (m[1] === 'sp') st.pop(); } continue; }
    if ((m = /^p(\d)$/.exec(t))) { st.push(env.param(+m[1])); continue; }  // input event parameter p0..p9
    switch (t) {
      case 'if{': { const c = pop(); if (!c) { const j = close[i]; i = toks[j + 1] === 'els{' ? j + 1 : j; } break; }
      case 'els{': break;
      case '}': if (elseClose[i] >= 0) i = elseClose[i]; break;
      case 'quit': return st.at(-1);
      case 'scmi': case 'scmp': { const b = String(pop()), a = String(pop()); const x = t === 'scmi' ? [a.toLowerCase(), b.toLowerCase()] : [a, b]; st.push(x[0] === x[1] ? 0 : (x[0] < x[1] ? -1 : 1)); break; }
      case '!': case 'not': st.push(+!pop()); break;
      case 'abs': st.push(Math.abs(pop())); break;
      case 'neg': st.push(-pop()); break;
      case 'flr': st.push(Math.floor(pop())); break;
      case 'ceil': st.push(Math.ceil(pop())); break;
      case 'd': st.push(st.at(-1)); break;
      case 'r': { const b = pop(), a = pop(); st.push(b, a); break; }
      case 'p': pop(); break;
      default: {
        const b = pop(), a = pop();
        const r = { '+': a + b, '-': a - b, '*': a * b, '/': a / b, '%': a % b, '<': +(a < b), '>': +(a > b), '<=': +(a <= b), '>=': +(a >= b),
          '==': +(a === b), '!=': +(a !== b), and: +(!!a && !!b), or: +(!!a || !!b), min: Math.min(a, b), max: Math.max(a, b) }[t];
        if (r === undefined) throw new Error('unhandled ' + t);
        st.push(r);
      }
    }
  }
  return st.at(-1);
}
function makeEnv(L, O, M, E, params = []) {
  return {
    param(i) { if (params[i] === undefined) throw new Error('parameter p' + i + ' not given'); return params[i]; },
    read(n) {
      if (n.startsWith('L:')) return L[n] ?? 0;
      if (n.startsWith('O:')) return O[n] ?? 0;
      if (n.startsWith('M:')) { if (!(n in M)) throw new Error('mouse var ' + n + ' not set'); return M[n]; }
      if (n.startsWith('E:')) { if (!(n in E)) throw new Error('env var ' + n); return E[n]; }
      throw new Error('unexpected read ' + n);
    },
    write(n, v) {
      if (typeof v !== 'number' || Number.isNaN(v)) throw new Error(`non-number ${v} written to ${n}`);
      if (n.startsWith('L:')) L[n] = v; else if (n.startsWith('O:')) O[n] = v; else throw new Error('unexpected write ' + n);
    },
  };
}
// read the XML back
const xml = fs.readFileSync(path.join(OUT, 'tu154_interior.xml'), 'utf8');
const tests = JSON.parse(fs.readFileSync(path.join(OUT, 'rpn_tests.json'), 'utf8'));
const xmlMouse = new Map(), xmlUpdate = new Map(), xmlVis = new Map(), xmlEmis = new Map(), xmlAnim = new Map();
const xmlLock = new Map(), xmlLockFlags = new Map();  // IMDrag (Lock interaction model) code and mouse flags
const xmlRect = new Map();  // Lock>, <DragScalar>, <DragUseAnimLag>, IMDefault cursors per rect
const xmlAnimPar = new Map();  // Lag>, <Wrap> per animation
const tag = (s, t) => { const r = new RegExp(`<${t}>([^<]*)</${t}>`).exec(s); return r ? r[1] : undefined; };
const rectNodeAttr = [];  // [component id, Node attribute, HighlightNodeId]
for (const m of xml.matchAll(/<Component ID="CKI_([^"]+)" Node="([^"]+)">([\s\S]*?)\n\t\t\t<\/Component>/g)) {
  rectNodeAttr.push([m[1], m[2], tag(m[3], 'HighlightNodeId')]);
  m[2] = m[3];
  const cb = /<IMCodeInstances><IMDefault>([\s\S]*?)<\/IMDefault>(?:<IMDrag>([\s\S]*?)<\/IMDrag>)?<\/IMCodeInstances>/.exec(m[2]);
  xmlMouse.set(m[1], unesc(cb[1]));
  if (cb[2] !== undefined) xmlLock.set(m[1], unesc(cb[2]));
  const fl = /<IMMouseFlagsInstances><IMDefault>[^<]*<\/IMDefault><IMDrag>([^<]*)<\/IMDrag><\/IMMouseFlagsInstances>/.exec(m[2]);
  if (fl) xmlLockFlags.set(m[1], fl[1].split('+'));
  const up = /<Update [^>]*>([\s\S]*?)<\/Update>/.exec(m[2]);
  if (up) xmlUpdate.set(m[1], unesc(up[1]));
  const cur = /<IMCursorsInstances><IMDefault>([\s\S]*?)<\/IMDefault>/.exec(m[2]);
  xmlRect.set(m[1], { lock: tag(m[2], 'Lock'), scalar: tag(m[2], 'DragScalar'), animLag: tag(m[2], 'DragUseAnimLag'), cursor: cur ? cur[1] : '' });
}
for (const m of xml.matchAll(/<Component ID="CKV_([^"]+)" Node="[^"]+">\s*<Visibility><Parameter><Code>([\s\S]*?)<\/Code>/g)) xmlVis.set(m[1], unesc(m[2]));
for (const m of xml.matchAll(/<Component ID="CKE_([^"]+)" Node="[^"]+">\s*<Material><EmissiveFactor><Parameter><Code>([\s\S]*?)<\/Code>/g)) xmlEmis.set(m[1], unesc(m[2]));
for (const m of xml.matchAll(/<Animation Name="([^"]+)"[^>]*>\s*<Parameter>\s*<Code>([\s\S]*?)<\/Code>\s*<Lag>([^<]*)<\/Lag>\s*<Wrap>([^<]*)<\/Wrap>/g)) {
  xmlAnim.set(m[1], unesc(m[2]));
  xmlAnimPar.set(m[1], { lag: Number(m[3]), wrap: m[4] });
}
const report = [];
const fail = [];
const near = (a, b, tol) => Math.abs(a - b) <= (tol ?? Math.max(1e-6, Math.abs(b) * 1e-6));
// syntax of every code string in the XML
let nCodes = 0;
for (const map of [xmlMouse, xmlLock, xmlUpdate, xmlVis, xmlEmis, xmlAnim]) for (const [k, c] of map) { try { compile(c); nCodes++; } catch (e) { fail.push(`syntax ${k}: ${e.message.slice(0, 300)}`); } }
report.push(`XML code strings parsed: ${nCodes} (mouse ${xmlMouse.size}, Lock model ${xmlLock.size}, hold updates ${xmlUpdate.size}, visibility ${xmlVis.size}, emissive ${xmlEmis.size}, animations ${xmlAnim.size})`);
const noLock = [...xmlMouse.keys()].filter(k => !xmlLock.has(k) || !xmlLockFlags.has(k));
if (noLock.length) fail.push(`${noLock.length} mouse rects without an IMDrag (Lock model) instance, e.g. ${noLock.slice(0, 5).join(', ')}`);
// mouse
function visibleState(guards, want) {
  // find values of the guard variables that make every guard code 1 (want=true) or some guard 0 (want=false)
  const vars = [...new Set(guards.flatMap(g => [...g.matchAll(/\((L:1:[^,)]+)/g)].map(m => m[1])))];
  const nums = [...new Set(guards.flatMap(g => (g.match(/(?<![\w:])-?\d*\.?\d+(?![\w])/g) || []).map(Number)))];
  const cands = [0, ...nums.flatMap(x => [x, x + 0.5, x - 0.5])];
  const combos = (i, cur) => {
    if (i === vars.length) {
      const L = { ...cur };
      const ok = guards.every(g => run(g, makeEnv(L, {}, {}, {})));
      return ok === want ? cur : null;
    }
    for (const v of cands) { const r = combos(i + 1, { ...cur, [vars[i]]: v }); if (r) return r; }
    return null;
  };
  // all guard variables 0 first (the parked state for most), then the full search for up to 4 variables
  const zero = Object.fromEntries(vars.map(v => [v, 0]));
  if (guards.every(g => run(g, makeEnv({ ...zero }, {}, {}, {}))) === want) return zero;
  if (vars.length > 4) return null;
  return combos(0, {});
}
let mt = 0, mok = 0, guardTests = 0, codeMismatch = 0;
for (const T of tests.mouse) {
  const code = xmlMouse.get(T.node);
  if (!code) { fail.push(`mouse ${T.line}: no CKI_${T.node} in the XML`); continue; }
  if (code !== T.code) { codeMismatch++; fail.push(`mouse ${T.line}: XML code differs from the generator's`); }
  const upd = xmlUpdate.get(T.node);
  const vis = T.guard_codes.length ? visibleState(T.guard_codes, true) : {};
  if (vis === null) { fail.push(`mouse ${T.line}: no visible state found for its guards`); continue; }
  for (const tv of T.tests) {
    mt++;
    const L = { ...vis, ...tv.set }, O = {};
    const E = { 'E:SIMULATION TIME': 100, 'E:ABSOLUTE TIME': 100 };
    // X-Plane cannot click a hot spot its own value has hidden (radio-style buttons whose box vanishes once pressed)
    const hiddenNow = T.guard_codes.length && !T.guard_codes.every(g => run(g, makeEnv({ ...L }, {}, {}, {})));
    const expect = hiddenNow ? Object.fromEntries(Object.keys(tv.expect).map(k => [k, L[k] ?? 0])) : tv.expect;
    try {
      for (const evn of tv.events) {
        if (evn.startsWith('@update:')) {
          const dur = Number(evn.split(':')[1]);
          for (let k = 0; k < Math.round(dur * 30); k++) { E['E:SIMULATION TIME'] += 1 / 30; E['E:ABSOLUTE TIME'] += 1 / 30; if (upd) run(upd, makeEnv(L, O, {}, E)); }
          continue;
        }
        const M = { 'M:Event': evn, 'M:RelativeX': tv.rel ? tv.rel[0] : 0.2, 'M:RelativeY': tv.rel ? tv.rel[1] : 0.2, 'M:DragPercent': tv.drag ?? 0 };
        run(code, makeEnv(L, O, M, E));
      }
      const bad = Object.entries(expect).filter(([k, v]) => !near(L[k] ?? 0, v, tv.tol));
      if (bad.length) fail.push(`mouse ${T.line} ${tv.events.join(',')} from ${JSON.stringify(tv.set)}: got ${bad.map(([k, v]) => `${k}=${L[k]} want ${v}`).join('; ')}`);
      else mok++;
    } catch (e) { fail.push(`mouse ${T.line}: ${e.message.slice(0, 300)}`); }
  }
  // hidden: a press must not change anything
  if (T.guard_codes.length) {
    const hid = visibleState(T.guard_codes, false);
    if (hid) {
      guardTests++;
      const tv = T.tests[0];
      const L = { ...tv.set, ...hid }, before = JSON.stringify(L);
      run(code, makeEnv(L, {}, { 'M:Event': 'LeftSingle', 'M:RelativeX': 0.3, 'M:RelativeY': 0.3, 'M:DragPercent': 0.5 }, { 'E:SIMULATION TIME': 100, 'E:ABSOLUTE TIME': 100 }));
      run(code, makeEnv(L, {}, { 'M:Event': 'WheelUp', 'M:RelativeX': 0.3, 'M:RelativeY': 0.3, 'M:DragPercent': 0.5 }, { 'E:SIMULATION TIME': 100, 'E:ABSOLUTE TIME': 100 }));
      if (JSON.stringify(L) !== before) fail.push(`mouse ${T.line}: click on a hidden hot spot changed ${before} -> ${JSON.stringify(L)}`);
    }
  }
}
report.push(`mouse: ${tests.mouse.length} hot spots, ${mok}/${mt} event sequences as X-Plane's manipulator rules give, ${guardTests} hidden-state checks, ${codeMismatch} XML/generator code mismatches`);
// Lock interaction model (IMDrag)
let lt = 0, lok = 0, lockGuard = 0, lockMismatch = 0, withLock = 0, skipped = 0;
const kindCount = { oneshot: 0, gate: 0, pad: 0, push: 0 };
for (const T of tests.mouse) {
  for (const tv of T.lock_tests || []) {
    if (tv.only_flagged) kindCount.oneshot++;
    if (tv.steps.some(s => s[4] === 1)) kindCount.pad++;
    if (tv.steps.some(s => /^(Right|Middle)/.test(s[0]))) kindCount.push++;
  }
}
for (const T of tests.mouse) {
  if (!T.lock_tests || !T.lock_tests.length) continue;
  withLock++;
  const code = xmlLock.get(T.node), flags = xmlLockFlags.get(T.node) || [];
  if (!code) { fail.push(`lock ${T.line}: no IMDrag code in CKI_${T.node}`); continue; }
  if (code !== T.lock_code) { lockMismatch++; fail.push(`lock ${T.line}: XML IMDrag code differs from the generator's`); }
  if (T.lock_flags && flags.join('+') !== T.lock_flags) fail.push(`lock ${T.line}: XML IMDrag flags ${flags.join('+')} differ from ${T.lock_flags}`);
  const vis = T.guard_codes.length ? visibleState(T.guard_codes, true) : {};
  if (vis === null) continue;
  for (const tv of T.lock_tests) {
    lt++;
    const L = { ...vis, ...tv.set }, O = {}, E = { 'E:SIMULATION TIME': 100, 'E:ABSOLUTE TIME': 100 };
    const hiddenNow = T.guard_codes.length && !T.guard_codes.every(g => run(g, makeEnv({ ...L }, {}, {}, {})));
    const expect = hiddenNow ? Object.fromEntries(Object.keys(tv.expect).map(k => [k, L[k] ?? 0])) : tv.expect;
    try {
      for (const [evn, rx, ry, dt, inputType] of tv.steps) {
        E['E:SIMULATION TIME'] += dt; E['E:ABSOLUTE TIME'] += dt;
        if (!flags.includes(evn)) {
          // only_flagged: MSFS does not deliver an event the rect's flags do not name (one-shot rects: no drag events)
          if (tv.only_flagged) { skipped++; continue; }
          throw new Error(`event ${evn} is not in the IMDrag mouse flags ${flags.join('+')}`);
        }
        run(code, makeEnv(L, O, { 'M:Event': evn, 'M:RelativeX': rx, 'M:RelativeY': ry, 'M:DragPercent': tv.drag ?? 0, 'M:InputType': inputType ?? 0 }, E));
      }
      const bad = Object.entries(expect).filter(([k, v]) => !near(L[k] ?? 0, v, tv.tol));
      if (bad.length) fail.push(`lock ${T.line} ${tv.steps.map(s => s[0] + (s[1] || s[2] ? `@${s[1] || s[2]}` : '')).join(',')} from ${JSON.stringify(tv.set)}: got ${bad.map(([k, v]) => `${k}=${L[k]} want ${v}`).join('; ')}`);
      else lok++;
    } catch (e) { fail.push(`lock ${T.line}: ${e.message.slice(0, 300)}`); }
  }
  // hidden hot spot: Lock, a drag and the wheel must not change anything
  if (T.guard_codes.length) {
    const hid = visibleState(T.guard_codes, false);
    if (hid) {
      lockGuard++;
      const tv = T.lock_tests[0];
      const L = { ...tv.set, ...hid }, before = JSON.stringify(L), O = {}, E = { 'E:SIMULATION TIME': 100, 'E:ABSOLUTE TIME': 100 };
      for (const [evn, rx, ry] of [['Lock', 0, 0], ['LeftDrag', 0.05, 0.05], ['WheelUp', 0, 0]]) {
        E['E:SIMULATION TIME'] += 0.2;
        if (flags.includes(evn)) run(code, makeEnv(L, O, { 'M:Event': evn, 'M:RelativeX': rx, 'M:RelativeY': ry, 'M:DragPercent': 0.5, 'M:InputType': 0 }, E));
      }
      if (JSON.stringify(L) !== before) fail.push(`lock ${T.line}: Lock on a hidden hot spot changed ${before} -> ${JSON.stringify(L)}`);
    }
  }
}
report.push(`Lock model: ${xmlLock.size} mouse rects with an IMDrag instance (${noLock.length} without); ${withLock} hot spots tested, ${lok}/${lt} event sequences as intended, ${lockGuard} hidden-state checks, ${lockMismatch} XML/generator code mismatches`);
for (const T of tests.mouse) for (const tv of T.lock_tests || []) if (tv.gate) kindCount.gate++;
report.push(`  of which: one-shot click-with-drag ${kindCount.oneshot} (${skipped} undelivered events skipped), drag-step gate ${kindCount.gate}, gamepad ${kindCount.pad}, right/middle push ${kindCount.push}`);
// against the generator's class table; one-shot rects must not take drag events
let rc = 0, rcok = 0;
const clsCount = {};
const rectByNode = new Map(tests.rects.map(r => [r.node, r]));
for (const [node, x] of xmlRect) {
  rc++;
  const r = rectByNode.get(node);
  if (!r) { fail.push(`rect ${node}: not in the generator's rect list`); continue; }
  const C = tests.rect_classes[r.cls];
  clsCount[r.cls] = (clsCount[r.cls] || 0) + 1;
  const bad = [];
  if (x.lock !== (C.lock ? 'True' : 'False')) bad.push(`Lock ${x.lock} want ${C.lock}`);
  if (Number(x.scalar) !== C.scalar) bad.push(`DragScalar ${x.scalar} want ${C.scalar}`);
  if (x.animLag !== (C.anim_lag ? 'True' : 'False')) bad.push(`DragUseAnimLag ${x.animLag} want ${C.anim_lag}`);
  const side = /<Cursor(Left|Right|Up|Down)>/.test(x.cursor), dyn = /<Cursor>Dynamic<\/Cursor>/.test(x.cursor);
  if (side !== dyn) bad.push(`side cursors ${side} but Dynamic ${dyn}`);
  const fl = xmlLockFlags.get(node) || [];
  if (!C.lock && fl.some(f => /Drag$/.test(f))) bad.push(`one-shot rect takes drag events (${fl.join('+')})`);
  if (r.push && !['RightSingle', 'RightRelease', 'MiddleSingle', 'MiddleRelease'].every(f => fl.includes(f))) bad.push('push rect without right/middle flags');
  if (bad.length) fail.push(`rect ${node} (${r.cls}): ${bad.join('; ')}`); else rcok++;
}
report.push(`rect classes: ${rcok}/${rc} rects with the class's Lock / DragScalar / DragUseAnimLag / cursor (${Object.entries(clsCount).map(([k, v]) => `${k} ${v}`).join(', ')}); ` +
  `Lock False ${[...xmlRect.values()].filter(x => x.lock === 'False').length}, Dynamic cursors ${[...xmlRect.values()].filter(x => /Dynamic/.test(x.cursor)).length}`);
// where the rects sit (visible parts)
const contract = JSON.parse(fs.readFileSync(path.join(OUT, 'cockpit_anim_table.json'), 'utf8'));
const cNodes = new Map(contract.nodes.map(n => [n.node, n]));
let pt0 = 0, pok0 = 0;
const seenNode = new Map();
for (const [id, node, hl] of rectNodeAttr) {
  if (id !== node) fail.push(`rect CKI_${id}: component id and Node ${node} differ`);
  if (seenNode.has(node)) fail.push(`node ${node} carries two rects`);
  seenNode.set(node, id);
}
const why = {};
for (const r of tests.rects) {
  pt0++;
  const bad = [];
  const n = cNodes.get(r.node), hl = rectNodeAttr.find(a => a[1] === r.node);
  if (!n) bad.push('node not in the contract (cockpit_anim_table.json)');
  else if (r.moved) {
    if (!['anim', 'vis', 'lit'].includes(n.role) || n.file === 'tu154_cockpit') bad.push(`not a visible part (${n.role}, ${n.file})`);
    if (!(n.tris > 0)) bad.push('no mesh of its own');
    if (!hl || hl[2] !== r.node) bad.push(`HighlightNodeId ${hl && hl[2]} is not the rect's node`);
    const allOn = (codes, L) => codes.every(c => run(c, makeEnv({ ...L }, {}, {}, {})));
    if (allOn(r.guard_codes, {}) && !allOn(r.vis_codes, {})) bad.push('hidden at rest while the hot spot shows');
    const vs = r.guard_codes.length ? visibleState(r.guard_codes, true) : {};
    if (vs && !allOn(r.vis_codes, vs)) bad.push('hidden while the hot spot shows');
    why['on the visible part'] = (why['on the visible part'] || 0) + 1;
  } else {
    if (!(n.role === 'hit' || (n.role === 'display' && n.file === 'tu154_cockpit'))) bad.push(`kept rect not on a hit mesh (${n.role})`);  // Tu: hot spots are ATTR_cockpit quads (display)
    if (!r.why) bad.push('kept on a hit mesh without a reason');
    const k = 'kept: ' + r.why.replace(/\d+/g, 'N');
    why[k] = (why[k] || 0) + 1;
  }
  if (bad.length) fail.push(`placement ${r.node} (line ${r.line}): ${bad.join('; ')}`); else pok0++;
}
// no rect part lies (75 % of its mesh box or more) inside a larger rect part (it could not be clicked); reported separately: the throttle reverse levers against their handles
const boxed = tests.rects.filter(r => r.moved && r.box);
const vol = (lo, hi) => lo.reduce((a, _, i) => a * Math.max(hi[i] - lo[i], 1e-4), 1);
let inside = 0;
const revRows = [];
const anc = (a, b) => { for (let p = cNodes.get(a)?.parent; p; p = cNodes.get(p)?.parent) if (p === b) return true; return false; };
for (const a of boxed) {
  const va = vol(...a.box);
  for (const b of boxed) {
    if (a === b) continue;
    const ov = a.box[0].reduce((p, _, i) => p * Math.max(Math.min(a.box[1][i], b.box[1][i]) - Math.max(a.box[0][i], b.box[0][i]), 0), 1);
    if (/throttles_animation_\d_b00(29|31|33|35)$/.test(a.node) && /throttles_animation/.test(b.node) && ov > 0) revRows.push(`${a.node.slice(-5)} in ${b.node.slice(-5)} ${(100 * ov / va).toFixed(0)} %`);
    if (ov / va > 0.75 && va < vol(...b.box) && (anc(a.node, b.node) || anc(b.node, a.node))) { inside++; fail.push(`placement ${a.node}: its mesh lies inside rect part ${b.node} (${(100 * ov / va).toFixed(0)} %)`); }
  }
}
report.push(`rect parts inside another rect part: ${inside}; throttle reverse levers vs handles (share of the reverse lever's box): ${revRows.join(', ') || 'no overlap'}`);
report.push(`rect placement: ${pok0}/${pt0} rects as intended, ${seenNode.size} distinct rect nodes for ${rectNodeAttr.length} rects (no node with two rects)`);
for (const [k, v] of Object.entries(why).sort((a, b) => b[1] - a[1])) report.push(`  ${String(v).padStart(4)}  ${k}`);
// visibility / animation / emissive
let vt = 0, vok = 0;
for (const T of tests.visibility) {
  const code = xmlVis.get(T.node);
  if (!code) { fail.push('vis: no CKV_' + T.node); continue; }
  for (const c of T.cases) { vt++; const r = run(code, makeEnv({ ...c.state }, {}, {}, {})); if (+!!r === c.expect) vok++; else fail.push(`vis ${T.node} ${JSON.stringify(c.state)}: got ${r} want ${c.expect}`); }
}
report.push(`visibility: ${tests.visibility.length} nodes, ${vok}/${vt} states as X-Plane's ANIM_hide/ANIM_show order gives`);
let at = 0, aok = 0;
for (const T of tests.anim) {
  const code = xmlAnim.get(T.track);
  if (!code) { fail.push('anim: no Animation ' + T.track); continue; }
  for (const c of T.cases) {
    at++;
    const r = run(code, makeEnv({ ...c.state }, {}, {}, {}));
    const ok = T.wrap ? Math.abs(((r - c.expect) % 360 + 540) % 360 - 180) < 1e-6 * Math.max(1, Math.abs(Object.values(c.state)[0]) * 360) : near(r, c.expect, 1e-6);
    if (ok) aok++; else fail.push(`anim ${T.track} ${JSON.stringify(c.state)}: frame ${r} want ${c.expect}`);
  }
}
report.push(`animations: ${tests.anim.length} tracks, ${aok}/${at} frames as the table's value -> frame rule gives`);
const contW = new Set();
const writes = (c) => [...c.matchAll(/\(>(L:1:[^,)]+)/g)].map(m => m[1]);
for (const r of tests.rects) {
  if (!['knob', 'lever', 'lever_detent', 'slider', 'yoke'].includes(r.cls)) continue;
  for (const c of [xmlMouse.get(r.node), xmlLock.get(r.node)]) if (c) writes(c).forEach(v => contW.add(v));
}
// a spring-hold update (gen_cockpit.py SPRING_HOLD: one step back to rest, O:CK_SPR) is a switch step, not continuous
for (const c of xmlUpdate.values()) writes(c.replace(/\(O:CK_SPR\) ! if\{ quit \}.*?0 \(>O:CK_SPR\) \}/g, '')).forEach(v => contW.add(v));
let lagT = 0, lagOk = 0, lagged = 0, laggedWrap = 0, laggedSeam = 0, exactT = 0, exactOk = 0;
const gaugeFiles = new Set(tests.gauge_files);
for (const T of tests.anim) {
  lagT++;
  const p = xmlAnimPar.get(T.track);
  if (!p) { fail.push(`lag ${T.track}: no <Lag>/<Wrap> in the XML`); continue; }
  const bad = [];
  if (Math.abs(p.lag - T.lag) > 1e-6 * Math.max(1, T.lag)) bad.push(`Lag ${p.lag} want ${T.lag}`);
  if (p.wrap !== (T.xml_wrap ? 'True' : 'False')) bad.push(`Wrap ${p.wrap} want ${T.xml_wrap}`);
  if (p.lag > 0) {
    lagged++;
    if (T.wrap && p.wrap === 'False') laggedWrap++;
    if (T.wrap && p.wrap === 'True') laggedSeam++;
    if (T.wrap && p.wrap === 'True' && !(tests.lag_wrap_seam && T.lag_seam)) bad.push('lag on a Wrap True track');
    if (!T.wrap && p.wrap === 'True') bad.push('range track with Wrap True');
    const g = (T.nodes || []).filter(([n, f]) => gaugeFiles.has(f));
    if (!T.nodes || g.length) bad.push(`lagged track with a gauge part ${g.map(x => x.join('@')).join(', ')}`);
    const lv = Object.keys(T.cases[0].state)[0];
    if (contW.has(lv)) bad.push(`lagged track ${lv} is written by a continuous control`);
    for (const c of T.exact || []) {
      exactT++;
      const r = run(xmlAnim.get(T.track), makeEnv({ ...c.state }, {}, {}, {}));
      if (r >= -1e-9 && r <= 360 + 1e-9 && Math.abs(r - c.expect) < 1e-6) exactOk++;
      else bad.push(`seam-free frame ${JSON.stringify(c.state)}: ${r} want ${c.expect}`);
    }
  }
  if (bad.length) fail.push(`lag ${T.track}: ${bad.join('; ')}`); else lagOk++;
}
report.push(`switch travel: ${lagOk}/${lagT} tracks with the intended Lag/Wrap; ${lagged} lagged (${laggedWrap} wrap tracks on a seam-free window, ` +
  `${laggedSeam} on Wrap True: LAG_WRAP_SEAM ${tests.lag_wrap_seam ? 'on' : 'off'}), ` +
  `${exactOk}/${exactT} seam-free frames exact; none on a gauge part or a continuously written var (${contW.size} such vars)`);
let et = 0, eok = 0;
for (const T of tests.emissive) {
  const code = xmlEmis.get(T.node);
  if (!code) { fail.push('emissive: no CKE_' + T.node); continue; }
  for (const c of T.cases) { et++; const r = run(code, makeEnv({ ...c.state }, {}, {}, {})); if (near(r, c.expect, 1e-9)) eok++; else fail.push(`emissive ${T.node}: got ${r} want ${c.expect}`); }
}
report.push(`emissive: ${tests.emissive.length} nodes, ${eok}/${et} brightness values as ATTR_light_level gives`);
// input event presets (tu154_cockpit_inputs.xml)
const ixml = fs.readFileSync(path.join(OUT, 'tu154_cockpit_inputs.xml'), 'utf8');
let pt = 0, pok = 0, np = 0;
for (const m of ixml.matchAll(/<Preset ID="([^"]+)">([\s\S]*?)<\/Preset>/g)) {
  np++;
  const get = (tag) => { const r = new RegExp(`<${tag}>[\\s\\S]*?<Code>([\\s\\S]*?)<\\/Code>`).exec(m[2]); return r ? unesc(r[1]) : null; };
  const inc = get('Inc'), dec = get('Dec'), set = get('Set'), val = get('Value');
  const holdVar = /\((L:1:TU_CMDH_[^,]+),/.exec(set)[1], onceVar = /\((L:1:TU_CMD_[^,]+),/.exec(inc)[1];
  const L = { [holdVar]: 0, [onceVar]: 7 };
  const steps = [['set', 1, 1], ['set', 1, 1], ['val', null, 1], ['set', 0, 2], ['dec', null, 2], ['val', null, 0], ['set', 1, 3], ['dec', null, 4], ['set', 5, 5], ['set', 0, 6]];
  for (const [what, p, want] of steps) {
    pt++;
    try {
      let got;
      if (what === 'set') { run(set, makeEnv(L, {}, {}, {}, [p])); got = L[holdVar]; }
      else if (what === 'dec') { run(dec, makeEnv(L, {}, {}, {})); got = L[holdVar]; }
      else got = run(val, makeEnv(L, {}, {}, {}));
      if (near(got, want, 1e-9)) pok++; else fail.push(`preset ${m[1]} ${what} ${p ?? ''}: got ${got} want ${want}`);
    } catch (e) { fail.push(`preset ${m[1]}: ${e.message.slice(0, 200)}`); }
  }
  pt++;
  run(inc, makeEnv(L, {}, {}, {}));
  if (L[onceVar] === 8) pok++; else fail.push(`preset ${m[1]} Inc: once counter ${L[onceVar]} want 8`);
}
report.push(`input presets: ${np} commands, ${pok}/${pt} steps`);
report.push(fail.length ? `FAILURES: ${fail.length}` : 'all checks passed');
const txt = report.join('\n') + (fail.length ? '\n\n' + fail.slice(0, 200).join('\n') : '') + '\n';
fs.writeFileSync(path.join(OUT, 'rpn_check.txt'), txt);
console.log(txt.slice(0, 6000));
process.exit(fail.length ? 1 : 0);
