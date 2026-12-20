const TU154P = {
    BASE: (typeof window !== "undefined" && window.TU154_PANEL_BASE) || "/Pages/VCockpit/Instruments/TU154/PANEL/",
    POLL_MS: 100,
    FULL_MS: 1000,
    N: 2048,
};
const TU154_CHARS = (() => {
    const a = [""], cp = (n) => a.push(String.fromCharCode(n));
    for (let n = 48; n <= 57; n++) cp(n);
    a.push(" ", ".", "-", ":", "?", "+", "/");
    for (let n = 65; n <= 90; n++) cp(n);
    [39, 34, 176, 126].forEach(cp);  // ' " degree
    for (let n = 0x410; n <= 0x44F; n++) cp(n);  // Cyrillic capital A .. small ya
    cp(0x401); cp(0x451);  // Cyrillic Yo, yo
    a.push("(", ")", ",", "%", "*", "=", "<", ">", "!", "#", "_", "[", "]", ";");
    return a;
})();
function tu154Decode(v) {
    let s = "";
    v = Math.floor(v || 0);
    while (v > 0) {
        const c = v % 128;
        if (c === 0) break;
        s += TU154_CHARS[c] || "?";
        v = Math.floor(v / 128);
    }
    return s;
}
// 8-bit feed text (window option text8, display_feed.lua putText8: the KLN fonts' symbols): code point per character, 6 per value, first lowest, 0 = end
function tu154Decode8(v) {
    let s = "";
    v = Math.floor(v || 0);
    while (v > 0) {
        const c = v % 256;
        if (c === 0) break;
        s += String.fromCharCode(c);
        v = Math.floor(v / 256);
    }
    return s;
}
// the images of the digit and gauge windows, loaded once (page path -> Image)
const TU154_IMAGES = {};
// Felis' colour multiplies white glyphs / images (drawText and drawTexture r, g, b, a).
function tu154Split(col) {
    const r = (col >>> 24) & 255, g = (col >>> 16) & 255, b = (col >>> 8) & 255, a = (col & 255) / 255;
    const m = Math.max(r, g, b);
    if (m <= 0) return { key: "ffffff", k: 0 };
    const h = [r * 255 / m, g * 255 / m, b * 255 / m];
    let key = "ffffff", bd = 1e9;
    const tints = typeof TU154_TINTS !== "undefined" ? TU154_TINTS : { ffffff: [255, 255, 255] };
    for (const t in tints) {
        const c = tints[t], d = (c[0] - h[0]) ** 2 + (c[1] - h[1]) ** 2 + (c[2] - h[2]) ** 2;
        if (d < bd) { bd = d; key = t; }
    }
    return { key, k: (m / 255) * a };
}
// the font page copy of one hue, loaded on first use (repaints every window when it arrives)
let tu154OnImage = null;
function tu154FontPage(f, key) {
    f.tints = f.tints || {};
    let im = f.tints[key];
    if (!im) {
        im = new Image();
        im.onload = () => { if (tu154OnImage) tu154OnImage(); };
        im.src = TU154P.BASE + f.page.replace(/\.png$/i, "_" + key + ".png");
        f.tints[key] = im;
    }
    return im;
}
// drawText (SASL, y up) in a component's units through its transform T, onto ctx (canvas of panel box `box`): the glyph's top is base - yoffset above the origin y, its left pen + xoffset
function tu154Text(ctx, box, f, T, x, y, s, col) {
    if (!s || !f) return;
    const { key, k } = tu154Split(col);
    if (k <= 0) return;
    const img = tu154FontPage(f, key);
    if (!img.complete) return;
    const [sx, sy, tx, ty] = T;
    const top0 = box[1] + box[3];
    ctx.globalAlpha = Math.min(1, k);
    let pen = x;
    for (const ch of s) {
        const g = f.chars[ch.charCodeAt(0)];
        if (!g) continue;
        const [gx, gy, gw, gh, xo, yo, xa] = g;
        if (gw > 0 && gh > 0) {
            const left = tx + sx * (pen + xo) - box[0];
            const top = top0 - (ty + sy * (y + f.base - yo));
            ctx.drawImage(img, gx, gy, gw, gh, left, top, sx * gw, sy * gh);
        }
        pen += xa;
    }
    ctx.globalAlpha = 1;
}
class TU154Window {
    constructor(root, w) {
        this.w = w;
        this.font = w.font ? TU154_FONTS[w.font] : null;
        const [bx, by, bw, bh] = w.box;
        this.cv = document.createElement("canvas");
        this.cv.width = bw;
        this.cv.height = bh;
        this.cv.style.left = bx + "px";
        this.cv.style.top = (TU154P.N - (by + bh)) + "px";
        root.appendChild(this.cv);
        this.ctx = this.cv.getContext("2d");
        this.text = null;
        this.col = null;
    }
    set(text, col) {
        if (text === this.text && col === this.col) return;
        this.text = text;
        this.col = col;
        this.paint();
    }
    paint() {
        const ctx = this.ctx, w = this.w;
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, this.cv.width, this.cv.height);
        if (w.kind === "digits") this.paintDigits();
        else if (w.kind === "gauge") this.paintGauge();
        else tu154Text(ctx, w.box, this.font, w.T, w.x, w.y, this.text, this.col);
        // the sim puts a canvas on the screen again only when its element changes: touch the element after every repaint, with an identity transform
        this.flip = !this.flip;
        this.cv.style.transform = this.flip ? "translate(0px, 0px)" : "none";
    }
    paintDigits() {
        const ctx = this.ctx, w = this.w, img = TU154_IMAGES[w.img];
        if (!this.text || !img || !img.complete) return;
        const [sx, sy, tx, ty] = w.T;
        const [cx, cy, cw, ch] = w.crop;
        const cellH = ch / w.cells;
        const top0 = w.box[1] + w.box[3];
        for (let i = 0; i < this.text.length && i < w.n; i++) {
            const c = this.text[i];
            const cell = c >= "0" && c <= "9" ? 11 - (+c) : c === "." ? 13 : c === "-" ? 14 : -1;
            const srcTop = cy + cell * cellH;
            if (cell < 0 || srcTop + cellH > w.imgH) continue;
            const left = tx + sx * (i * w.slot[0]) - w.box[0];
            const top = top0 - (ty + sy * w.slot[1]);
            ctx.drawImage(img, cx, srcTop, cw, cellH, left, top, sx * w.slot[0], sy * w.slot[1]);
        }
    }
    // gauge window (Felis instruments, tu154_layout.js items in draw order): this.g = { mask, vals } from the feed; item i (0-based) is drawn when bit i % 24 of mask[floor(i / 24)] is set.
    paintGauge() {
        const ctx = this.ctx, w = this.w, g = this.g;
        if (!g || !g.mask.some(m => m)) return;
        const box = w.box, top0 = box[1] + box[3];
        const rect = (T, x, y, rw, rh) => [T[2] + T[0] * x - box[0], top0 - (T[3] + T[1] * (y + rh)), T[0] * rw, T[1] * rh];
        w.items.forEach((it, i) => {
            if (Math.floor((g.mask[Math.floor(i / 24)] || 0) / Math.pow(2, i % 24)) % 2 !== 1) return;
            const img = it.img ? TU154_IMAGES[it.img] : null;
            if (it.img && (!img || !img.complete)) return;
            if (it.k === "tex") {
                const [l, t, dw, dh] = rect(it.T, ...it.r);
                ctx.drawImage(img, it.crop[0], it.crop[1], it.crop[2], it.crop[3], l, t, dw, dh);
            } else if (it.k === "needle") {
                const [l, t, dw, dh] = rect(it.T, ...it.r);
                ctx.save();
                ctx.translate(l + dw / 2, t + dh / 2);
                ctx.rotate((g.vals[i] || 0) * Math.PI / 180);
                ctx.drawImage(img, it.crop[0], it.crop[1], it.crop[2], it.crop[3], -dw / 2, -dh / 2, dw, dh);
                ctx.restore();
            } else if (it.k === "digits") {
                const s = tu154Decode(g.vals[i]);
                const cellH = it.crop[3] / it.cells;
                for (let j = 0; j < s.length && j < it.n; j++) {
                    const c = s[j];
                    const cell = c >= "0" && c <= "9" ? 11 - (+c) : c === "." ? 13 : c === "-" ? 14 : -1;
                    const srcTop = it.crop[1] + cell * cellH;
                    if (cell < 0 || srcTop + cellH > it.imgH) continue;
                    const [l, t, dw, dh] = rect(it.T, j * it.slot[0], 0, it.slot[0], it.slot[1]);
                    ctx.drawImage(img, it.crop[0], srcTop, it.crop[2], cellH, l, t, dw, dh);
                }
            } else if (it.k === "rect") {
                const c = (g.vals[i] || 0) >>> 0;
                const [l, t, dw, dh] = rect(it.T, ...it.r);
                ctx.fillStyle = "rgba(" + ((c >>> 24) & 255) + "," + ((c >>> 16) & 255) + "," + ((c >>> 8) & 255) + "," + ((c & 255) / 255) + ")";
                ctx.fillRect(l, t, dw, dh);
            } else if (it.k === "ops") {
                for (const o of g.vals[i] || []) {
                    if (o.type === 4) {
                        const im = TU154_IMAGES["images/" + w.tiles];
                        if (!im || !im.complete) continue;
                        ctx.globalAlpha = Math.min(1, tu154Split(o.col).k);
                        for (let v of o.tiles) {
                            const x = v % 512; v = Math.floor(v / 512);
                            const y = v % 256; v = Math.floor(v / 256);
                            const cx = v % 256; v = Math.floor(v / 256);
                            const cy = v % 256; v = Math.floor(v / 256);
                            const cw = v % 8, ch = Math.floor(v / 8);
                            const [l, t, dw, dh] = rect(it.T, x, y, cw, ch);
                            ctx.drawImage(im, cx, cy, cw, ch, l, t, dw, dh);
                        }
                        ctx.globalAlpha = 1;
                        continue;
                    }
                    if (o.type === 3) {
                        const [l, t, dw, dh] = rect(it.T, o.x, o.y, o.w, o.h);
                        const c = o.col;
                        ctx.fillStyle = "rgba(" + ((c >>> 24) & 255) + "," + ((c >>> 16) & 255) + "," + ((c >>> 8) & 255) + "," + ((c & 255) / 255) + ")";
                        ctx.fillRect(l, t, dw, dh);
                        continue;
                    }
                    const r = it.res[String(o.hash)];
                    if (!r) continue;
                    if (o.type === 1 && r.img) {
                        const im = TU154_IMAGES[r.img];
                        if (!im || !im.complete) continue;
                        const [l, t, dw, dh] = rect(it.T, o.x, o.y, o.w, o.h);
                        // Felis' textures are drawn white or grey (drawTexture a, a, a): the intensity as globalAlpha
                        ctx.globalAlpha = Math.min(1, tu154Split(o.col).k);
                        ctx.drawImage(im, r.crop[0], r.crop[1], r.crop[2], r.crop[3], l, t, dw, dh);
                        ctx.globalAlpha = 1;
                    } else if (o.type === 2 && r.font) {
                        tu154Text(ctx, box, TU154_FONTS[r.font], it.T, o.x, o.y, o.s, o.col);
                    }
                }
            }
        });
    }
}
class TU154Panel extends BaseInstrument {
    get templateID() { return "TU154_PANEL"; }
    connectedCallback() {
        super.connectedCallback();
        this.root = this.querySelector("#TU154Root");
        // font pages: one copy per hue, loaded on first use (tu154FontPage)
        tu154OnImage = () => { for (const w of this.windows) w.paint(); };
        const paths = [];
        for (const w of TU154_WINDOWS) {
            if (w.img) paths.push(w.img);
            if (w.tiles) paths.push("images/" + w.tiles);
            for (const it of w.items || []) {
                if (it.img) paths.push(it.img);
                for (const k in it.res || {}) if (it.res[k].img) paths.push(it.res[k].img);
            }
        }
        for (const p of paths) {
            if (TU154_IMAGES[p]) continue;
            const im = new Image();
            im.onload = () => { for (const x of this.windows) x.paint(); };
            im.src = TU154P.BASE + p;
            TU154_IMAGES[p] = im;
        }
        // weather radar picture under the radar window (tu154_weather.js); before the windows, so their canvases draw over it
        const radar = TU154_WINDOWS.find(w => w.id === "RADAR");
        this.weather = radar && typeof TU154Weather !== "undefined" ? new TU154Weather(this.root, radar.box, TU154P.N) : null;
        // terrain picture under the TAWS window (tu154_terrain.js)
        const taws = TU154_WINDOWS.find(w => w.id === "TAWS");
        this.terrain = taws && typeof TU154Terrain !== "undefined" ? new TU154Terrain(this.root, taws.box, TU154P.N) : null;
        this.profile = typeof TU154Profile !== "undefined" ? new TU154Profile((n, v) => SimVar.SetSimVarValue("L:1:" + n, "number", v)) : null;
        this.windows = TU154_WINDOWS.map(w => new TU154Window(this.root, w));
        this.seq = -1;
        this.lastPoll = 0;
        this.lastFull = 0;
    }
    lvar(name) { return SimVar.GetSimVarValue("L:1:" + name, "number"); }
    // a feed text: key, going on in key2, key3 ... while the value before holds 7 characters
    text(key) {
        let s = tu154Decode(this.lvar(key));
        for (let n = 2; s.length === 7 * (n - 1); n++) s += tu154Decode(this.lvar(key + n));
        return s;
    }
    // an 8-bit feed text (text8 windows): key, going on in key2, key3 ... while the value before holds 6 characters
    text8(key) {
        let s = tu154Decode8(this.lvar(key));
        for (let n = 2; s.length === 6 * (n - 1); n++) s += tu154Decode8(this.lvar(key + n));
        return s;
    }
    ops(pre, t8, tiles) {
        const n = this.lvar(pre + "_N"), out = [];
        for (let j = 1; j <= n; j++) {
            const a = this.lvar(pre + "_" + j + "_A"), b = this.lvar(pre + "_" + j + "_B");
            const o = { type: a % 4, hash: Math.floor(a / 4), x: this.lvar(pre + "_" + j + "_X") / 16,
                y: this.lvar(pre + "_" + j + "_Y") / 16, col: this.lvar(pre + "_" + j + "_C") >>> 0 };
            if (o.type === 2) o.s = t8 ? this.text8(pre + "_" + j + "_B") : this.text(pre + "_" + j + "_B");
            else { o.w = Math.floor(b / 65536) / 16; o.h = (b % 65536) / 16; }
            out.push(o);
        }
        const nt = tiles ? this.lvar(pre + "_MN") : 0;
        if (nt > 0) {
            const tl = [];
            for (let k = 1; k <= nt; k++) tl.push(this.lvar(pre + "_M" + k));
            out.splice(Math.min(out.length, this.lvar(pre + "_MJ")), 0, { type: 4, col: this.lvar(pre + "_MC") >>> 0, tiles: tl });
        }
        return out;
    }
    Update() {
        super.Update();
        const now = Date.now();
        if (now - this.lastPoll < TU154P.POLL_MS) return;
        this.lastPoll = now;
        if (this.weather) this.weather.update(this.lvar("TU_lights_small_rls_weather"), this.lvar("TU_switchers_console_rls_distance"),
            () => ({ lat: SimVar.GetSimVarValue("PLANE LATITUDE", "degrees"), long: SimVar.GetSimVarValue("PLANE LONGITUDE", "degrees") }), now);
        if (this.terrain) this.terrain.update(this.lvar("TU_taws_mode_set"), this.lvar("TU_taws_distance_set"), () => ({
            lat: SimVar.GetSimVarValue("PLANE LATITUDE", "degrees"), long: SimVar.GetSimVarValue("PLANE LONGITUDE", "degrees"),
            altM: SimVar.GetSimVarValue("PLANE ALTITUDE", "meters"), hdg: SimVar.GetSimVarValue("PLANE HEADING DEGREES TRUE", "degrees"),
            trk: SimVar.GetSimVarValue("GPS GROUND TRUE TRACK", "degrees"), gs: SimVar.GetSimVarValue("GPS GROUND SPEED", "meters per second") }), now);
        if (this.profile) this.profile.update(this.lvar("TU_taws_mode_set"), this.lvar("TU_taws_distance_set"), () => ({
            lat: SimVar.GetSimVarValue("PLANE LATITUDE", "degrees"), long: SimVar.GetSimVarValue("PLANE LONGITUDE", "degrees"),
            hdg: SimVar.GetSimVarValue("PLANE HEADING DEGREES TRUE", "degrees"), trk: SimVar.GetSimVarValue("GPS GROUND TRUE TRACK", "degrees"),
            gs: SimVar.GetSimVarValue("GPS GROUND SPEED", "meters per second") }), now);
        const seq = this.lvar("TU_DSP_SEQ");
        const full = now - this.lastFull >= TU154P.FULL_MS;
        if (seq === this.seq && !full) return;
        this.seq = seq;
        if (full) this.lastFull = now;
        for (const w of this.windows) {
            const id = w.w.id;
            if (w.w.kind === "gauge") {
                const mask = [];
                for (let n = 1; n <= Math.ceil(w.w.items.length / 24); n++) mask.push(this.lvar("TU_DSP_" + id + "_V" + (n > 1 ? n : "")));
                const vals = w.w.items.map((it, i) => it.k === "tex" ? 0
                    : it.k === "skip" ? 0 : it.k === "ops" ? this.ops("TU_DSP_" + id + "_" + (i + 1), w.w.text8, w.w.tiles) : this.lvar("TU_DSP_" + id + "_" + (i + 1)));
                const key = mask + "|" + JSON.stringify(vals);
                if (key !== w.gkey) { w.gkey = key; w.g = { mask, vals }; w.paint(); }
                continue;
            }
            // a packed colour above 2^31: keep it as an unsigned 32-bit value for the bit shifts
            w.set(this.text("TU_DSP_" + id + "_T"), this.lvar("TU_DSP_" + id + "_C") >>> 0);
        }
    }
}
registerInstrument("tu154-panel", TU154Panel);
