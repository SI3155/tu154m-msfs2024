// Bundles port/efb/src/efb_nav.js (with tree-shaken @microsoft/msfs-sdk 2.1.1, MIT) into a single classic IIFE script for Coherent GT: TU154_EFB_nav.js.
const fs = require('fs');
const path = require('path');
const SDK_NODE_MODULES = process.env.MSFS_SDK_NODE_MODULES || path.join(__dirname, '..', 'node_modules');
const esbuild = require(path.join(SDK_NODE_MODULES, 'esbuild'));
const entry = path.join(__dirname, '..', 'src', 'efb_nav.js');
const out = path.join(
  __dirname,
  '..',
  'html_ui',
  'Pages',
  'VCockpit',
  'Instruments',
  'TU154',
  'EFB',
  'TU154_EFB_nav.js'
);
esbuild
  .build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    target: 'es2017',
    outfile: out,
    minify: true,
    treeShaking: true,
    nodePaths: [SDK_NODE_MODULES],
    logLevel: 'info',
    banner: {
      js: '// Tu-154M EFB nav helper: bundled by port/efb/tools/build_nav.cjs from src/efb_nav.js + @microsoft/msfs-sdk (MIT). Do not edit.',
    },
  })
  .then(() => {
    const kb = (fs.statSync(out).size / 1024).toFixed(1);
    console.log('wrote', out, kb, 'KB');
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
