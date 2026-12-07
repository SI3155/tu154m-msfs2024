// Worker thread for parallel KTX2 texture encoding from staged .raw files.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { parentPort, workerData } = require("worker_threads");
const { ktx2, sidecar } = require("./ktx.cjs");
function encodeOne(item) {
  const { name, role, rawPath, cacheDir, outDir } = item;
  const buf = fs.readFileSync(rawPath);
  const nl = buf.indexOf(10);
  const [w, h, ch] = buf.subarray(0, nl).toString("ascii").trim().split(/\s+/).map(Number);
  const pix = buf.subarray(nl + 1);
  const hash = crypto.createHash("sha256").update(role).update("\0").update(buf).digest("hex").slice(0, 24);
  const cacheKtx = path.join(cacheDir, `${name}_${hash}.PNG.KTX2`);
  const cacheJson = path.join(cacheDir, `${name}_${hash}.PNG.KTX2.json`);
  const outKtx = path.join(outDir, `${name}.PNG.KTX2`);
  const outJson = path.join(outDir, `${name}.PNG.KTX2.json`);
  let cached = false;
  if (fs.existsSync(cacheKtx) && fs.existsSync(cacheJson)) {
    fs.copyFileSync(cacheKtx, outKtx);
    fs.copyFileSync(cacheJson, outJson);
    cached = true;
  } else {
    const isSigned = role === "normal";
    const data = new Float32Array(pix.length);
    if (isSigned) {
      for (let i = 0; i < pix.length; i++) data[i] = pix[i] > 127 ? pix[i] - 256 : pix[i];
    } else {
      for (let i = 0; i < pix.length; i++) data[i] = pix[i];
    }
    const ktxBuf = ktx2({ w, h, channels: ch, data }, role);
    const jsonStr = sidecar(role);
    fs.writeFileSync(cacheKtx, ktxBuf);
    fs.writeFileSync(cacheJson, jsonStr);
    fs.writeFileSync(outKtx, ktxBuf);
    fs.writeFileSync(outJson, jsonStr);
  }
  return { name, role, w, h, ch, cached, bytes: fs.statSync(outKtx).size };
}
const results = workerData.items.map(encodeOne);
parentPort.postMessage(results);
