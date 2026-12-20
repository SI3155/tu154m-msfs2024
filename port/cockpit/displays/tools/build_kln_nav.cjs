// Bundles port/cockpit/displays/src/kln_nav.js (with tree-shaken @microsoft/msfs-sdk 2.1.1, MIT) into one classic IIFE script for Coherent GT: html_ui/Pages/VCockpit/Instruments/TU154/KLN/TU154_KLN.js.
const fs = require('fs');
const path = require('path');
const SDK_NODE_MODULES = process.env.MSFS_SDK_NODE_MODULES || path.join(__dirname, '..', 'node_modules');
const esbuild = require(path.join(SDK_NODE_MODULES, 'esbuild'));
const entry = path.join(__dirname, '..', 'src', 'kln_nav.js');
const out = path.join(__dirname, '..', 'html_ui', 'Pages', 'VCockpit', 'Instruments', 'TU154', 'KLN', 'TU154_KLN.js');
esbuild
  .build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    target: 'es2017',
    outfile: out,
    minifyWhitespace: true,
    minifyIdentifiers: true,
    minifySyntax: false,
    treeShaking: true,
    charset: 'ascii',
    nodePaths: [SDK_NODE_MODULES],
    logLevel: 'warning',
    banner: { js: '// Tu-154M KLN 90B navdata gauge: bundled by port/cockpit/displays/tools/build_kln_nav.cjs from src/kln_nav.js + @microsoft/msfs-sdk (MIT). Do not edit.' },
  })
  .then(() => {
    const code = fs.readFileSync(out, 'utf8');
    const badAwait = code.match(/[!+\-~]\s*await\b/);
    if (badAwait) throw new Error('Coherent GT JSC rejects unary-operator await: ' + badAwait[0]);
    const badArrowRx = code.match(/=>\s*\/[^/*]/);
    if (badArrowRx) throw new Error('Coherent GT JSC rejects arrow-followed-by-regex: ' + badArrowRx[0]);
    if (/[^\x00-\x7f]/.test(code)) throw new Error('Non-ASCII byte in bundled ' + out);
    console.log('wrote', out, (fs.statSync(out).size / 1024).toFixed(1), 'KB (JSC check PASS)');
  })
  .catch((e) => { console.error(e); process.exit(1); });
