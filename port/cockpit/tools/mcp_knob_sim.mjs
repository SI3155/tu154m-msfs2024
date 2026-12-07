// Offline verification of the MCP-154 rotary knobs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(HERE, 'check_rpn.mjs'), 'utf8').replace(/\r\n/g, '\n');
const start = src.indexOf('// ---------------------------------------------------------------- RPN');
const end = src.indexOf('\n}\n', src.indexOf('function makeEnv(L, O, M, E, params = [])')) + 3;
const pre = 'const unesc = (s) => s.replace(/&lt;/g, \'<\').replace(/&gt;/g, \'>\').replace(/&quot;/g, \'"\').replace(/&apos;/g, "\'").replace(/&amp;/g, \'&\');';
const F = new Function(pre + '\n' + src.slice(start, end) + '\nreturn { run, makeEnv };')();
const un = (x) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const xml = fs.readFileSync(
  path.join(HERE, '..', '..', 'msfs', 'package', 'SimObjects', 'Airplanes', 'Tu154M', 'common', 'model', 'TU154_INTERIOR.xml'),
  'utf8'
);
function comp(id) {
  const re = new RegExp(`<Component ID="${id}"[^>]*>([\\s\\S]*?)</Component>`);
  const m = xml.match(re);
  if (!m) throw new Error('component not found: ' + id);
  const body = m[1];
  const cb = /<IMCodeInstances><IMDefault>([\s\S]*?)<\/IMDefault>(?:<IMDrag>([\s\S]*?)<\/IMDrag>)?<\/IMCodeInstances>/.exec(body);
  const up = /<Update [^>]*>([\s\S]*?)<\/Update>/.exec(body);
  return {
    def: cb ? un(cb[1]) : '',
    drag: cb && cb[2] !== undefined ? un(cb[2]) : '',
    update: up ? un(up[1]) : '',
    body,
  };
}
let fails = 0;
const close = (a, b) => Math.abs(a - b) < 1e-6;
function check(label, got, want) {
  const ok = Array.isArray(got) && Array.isArray(want) && got.length === want.length && got.every((g, i) => close(g, want[i]));
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}\n      got  ${got.map((x) => +x.toFixed(4)).join(' ')}${ok ? '' : '\n      want ' + want.join(' ')}`);
}
function sim(id, varName) {
  const c = comp(id);
  const L = { [varName]: 0 }, O = {}, E = { 'E:SIMULATION TIME': 100, 'E:ABSOLUTE TIME': 100 };
  const evDef = (name, rx = 0.3, ry = 0.3, inputType = 0) =>
    F.run(c.def, F.makeEnv(L, O, { 'M:Event': name, 'M:RelativeX': rx, 'M:RelativeY': ry, 'M:InputType': inputType }, E));
  const evDrag = (name, rx = 0.3, ry = 0.3, inputType = 0) =>
    F.run(c.drag, F.makeEnv(L, O, { 'M:Event': name, 'M:RelativeX': rx, 'M:RelativeY': ry, 'M:InputType': inputType }, E));
  const adv = (dt) => {
    const n = Math.round(dt * 30);
    for (let i = 0; i < n; i++) {
      E['E:SIMULATION TIME'] += 1 / 30;
      E['E:ABSOLUTE TIME'] += 1 / 30;
      if (c.update) F.run(c.update, F.makeEnv(L, O, {}, E));
    }
  };
  return { c, L, O, evDef, evDrag, adv, get: () => L[varName] };
}
const WHEEL = [0.5, 0.5, 0.5, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 1.0];
const WANT_ACCEL = [1, 1, 1, 2, 3, 4, 4, 4, 4, 4, 1];
const WANT_LINEAR = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
function wheelTest(id, ctrl) {
  const s = sim(id, `L:1:TU_mcp_step_${ctrl}`);
  const steps = [];
  let prev = s.get();
  for (const dt of WHEEL) {
    s.adv(dt);
    s.evDef('WheelUp');
    steps.push(s.get() - prev);
    prev = s.get();
  }
  return steps;
}
function holdTest(id, ctrl) {
  const s = sim(id, `L:1:TU_mcp_step_${ctrl}`);
  const out = [];
  s.evDef('LeftSingle', 0.3, 0.3);
  for (let i = 0; i < 6; i++) {
    s.adv(0.5);
    out.push(s.get());
  }
  s.evDef('LeftRelease', 0.3, 0.3);
  s.adv(0.5);
  out.push(s.get());
  return out;
}
function holdWant(allowAccel) {
  const out = [];
  let t = 0;
  let nextT = 0.35;
  let v = 1;
  for (let k = 1; k <= 6; k++) {
    for (let f = 0; f < 15; f++) {
      t += 1 / 30;
      if (t >= nextT - 1e-9) {
        nextT += 0.12;
        v += allowAccel ? Math.min(4, Math.max(1, Math.floor(t * 1.4))) : 1;
      }
    }
    out.push(v);
  }
  out.push(out[5]);
  return out;
}
const hwAccel = holdWant(true);
const hwLinear = holdWant(false);
const KNOBS = [
  ['MCPI_KNOB_SPD', 'spd', 'SPD', true],
  ['MCPI_KNOB_HDG', 'hdg', 'HDG', true],
  ['MCPI_KNOB_ALT', 'alt', 'ALT', true],
  ['MCPI_WHEEL_VS', 'vs', 'V/S', false],
];
for (const [id, ctrl, name, accel] of KNOBS) {
  check(`${name} wheel streak [3 slow, 7 fast <0.2s, pause, 1 slow]`, wheelTest(id, ctrl), accel ? WANT_ACCEL : WANT_LINEAR);
  check(`${name} held click 0.5..3.0 s + release`, holdTest(id, ctrl), accel ? hwAccel : hwLinear);
  // Direction reversal inside 0.2 s resets streak count to 1
  const r = sim(id, `L:1:TU_mcp_step_${ctrl}`);
  const rev = [];
  for (const [dt, ev] of [[0.5, 'WheelUp'], [0.15, 'WheelUp'], [0.15, 'WheelUp'], [0.15, 'WheelDown'], [0.15, 'WheelDown']]) {
    const p = r.get();
    r.adv(dt);
    r.evDef(ev);
    rev.push(r.get() - p);
  }
  check(`${name} direction reversal resets accel`, rev, accel ? [1, 2, 3, -1, -2] : [1, 1, 1, -1, -1]);
  const sh = sim(id, `L:1:TU_mcp_step_${ctrl}`);
  sh.evDef('LeftSingle', 0.3, 0.3);
  sh.adv(0.25);
  sh.evDef('LeftRelease', 0.3, 0.3);
  sh.adv(0.5);
  check(`${name} short click < 0.35 s`, [sh.get()], [1]);
  // Lock IMDrag mouse (0.012 thr) & gamepad/VR (0.0003 thr)
  const dg = sim(id, `L:1:TU_mcp_step_${ctrl}`);
  const isV = ctrl === 'vs';
  dg.evDrag('Lock', 0.0, 0.0, 0);
  dg.evDrag('LeftDrag', isV ? 0.0 : 0.013, isV ? 0.013 : 0.0, 0);
  dg.evDrag('LeftDrag', isV ? 0.0 : 0.026, isV ? 0.026 : 0.0, 0);
  dg.evDrag('Unlock', 0.026, 0.026, 0);
  check(`${name} Lock IMDrag 2 mouse thresholds`, [dg.get()], [2]);
  const gp = sim(id, `L:1:TU_mcp_step_${ctrl}`);
  gp.evDrag('Lock', 0.0, 0.0, 1);
  gp.evDrag('LeftDrag', isV ? 0.0 : 0.00035, isV ? 0.00035 : 0.0, 1);
  gp.evDrag('Unlock', 0.0, 0.0, 1);
  check(`${name} Lock IMDrag gamepad/VR threshold`, [gp.get()], [1]);
  const isLock = /<Lock>True<\/Lock>/.test(dg.c.body);
  check(`${name} Lock=True in XML`, [isLock ? 1 : 0], [1]);
}
// Right-click push on SPD (co) & HDG (sync)
for (const [id, ctrl, btn] of [['MCPI_KNOB_SPD', 'spd', 'co'], ['MCPI_KNOB_HDG', 'hdg', 'sync']]) {
  const s = sim(id, `L:1:TU_mcp_btn_${btn}`);
  s.evDef('RightSingle');
  s.evDef('RightSingle');  // bounce while held should ignore until RightRelease
  s.evDef('RightRelease');
  s.evDef('RightSingle');
  check(`${ctrl.toUpperCase()} RightSingle push (${btn})`, [s.get()], [2]);
}
// Wheel forwarding on center push caps (MCPI_BTN_CO -> spd, MCPI_BTN_SYNC -> hdg)
check('MCPI_BTN_CO wheel forwards SPD accel', wheelTest('MCPI_BTN_CO', 'spd'), WANT_ACCEL);
check('MCPI_BTN_SYNC wheel forwards HDG accel', wheelTest('MCPI_BTN_SYNC', 'hdg'), WANT_ACCEL);
console.log(fails ? `\n${fails} FAILED` : '\nall Tu-154 MCP knob checks passed');
process.exit(fails ? 1 : 0);
