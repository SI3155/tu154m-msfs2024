// Builds the tu154 runtime VM with the MSFS 2024 SDK's own clang/wasm-ld
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
// default -O3 -flto: 13 % less Lua time per frame than -O2 in the whole-aircraft test, identical results
const OPT = arg('--opt', '-O3 -flto').split(/\s+/).filter(Boolean);
const OUT = path.resolve(HERE, arg('--out', path.join('build', 'tu154rt.wasm')));
const SDK = 'C:/MSFS 2024 SDK', LLVM = `${SDK}/WASM/llvm/bin`, SYS = `${SDK}/WASM/wasi-sysroot`, LIB = `${SYS}/lib/wasm32-wasi`;
const SRC = path.join(HERE, 'lua51'), B = path.dirname(OUT), O = path.join(B, 'obj' + (OUT.endsWith(path.join('build', 'tu154rt.wasm')) ? '' : '_' + path.basename(OUT, '.wasm')));
fs.mkdirSync(O, { recursive: true });
const run = (exe, a) => { try { return execFileSync(exe, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { process.stderr.write((e.stdout || '') + (e.stderr || '')); process.exit(1); } };
const CFLAGS = ['--driver-mode=gcc', '--target=wasm32-unknown-wasi', `--sysroot=${SYS}`, ...OPT, '-std=gnu99', '-fvisibility=hidden',
  '-ffunction-sections', '-fdata-sections', '-Wall', '-Wno-unused-function', '-D_MSFS_WASM=1', '-D__wasi__', `-I${SRC}`];
const files = fs.readdirSync(SRC).filter(f => f.endsWith('.c')).map(f => path.join(SRC, f)).concat([path.join(HERE, 'tu154rt.c')]);
const objs = [];
let warn = '';
for (const f of files) {
  const o = path.join(O, path.basename(f, '.c') + '.o');
  const out = run(`${LLVM}/clang-cl.exe`, [...CFLAGS, '-c', f, '-o', o]);
  if (out && out.trim()) warn += out;
  objs.push(o);
}
const LTO = OPT.includes('-flto') ? ['--lto-O' + ((OPT.find(x => /^-O\d$/.test(x)) || '-O2').slice(2))] : [];
run(`${LLVM}/wasm-ld.exe`, ['--stack-guard-page', '--strip-debug', '-z', 'stack-size=1048576', ...LTO, `${LIB}/crt1-command.o`, ...objs,
  '--whole-archive', `${SDK}/WASM/WasmVersions/MSFS_WasmVersions.a`, '--no-whole-archive',
  `-L${LIB}`, '-lc', `${LIB}/libclang_rt.builtins-wasm32.a`, '-o', OUT]);
const wasm = fs.readFileSync(OUT);
const info = { built: new Date().toISOString(), bytes: wasm.length, sha256: crypto.createHash('sha256').update(wasm).digest('hex'), sources: files.length, cflags: OPT.join(' ') };
fs.writeFileSync(OUT.replace(/\.wasm$/, '') + (OUT.endsWith(path.join('build', 'tu154rt.wasm')) ? '' : '') + '.build.json', JSON.stringify(info, null, 1));
if (OUT.endsWith(path.join('build', 'tu154rt.wasm'))) fs.writeFileSync(path.join(B, 'build.json'), JSON.stringify(info, null, 1));
if (warn) process.stdout.write(warn);
console.log(`built ${OUT} (${wasm.length} bytes, ${files.length} C files, ${OPT.join(' ')})`);
