// Terrain picture of the TAWS height-map page (SASL panel box 1034,1270 1000x770, display id TAWS).
const TU154_TERR = {
    BING_ID: "TU154_TAWS",
    RANGE_KM: [10, 20, 40, 80, 160, 320, 640],
    // Felis colour ids: 1 black, 2 dark green, 3 green, 4 yellow, 5 dark yellow, 6 orange, 7 red
    COLORS: [null, [0.1, 0.1, 0.1], [0.2, 0.5, 0.2], [0.3, 1, 0.3], [1, 1, 0.3], [1, 0.8, 0.2], [1, 0.6, 0.2], [1, 0.3, 0.3]],
    STEP_FT: 500,  // elevation step of the sim's colour table
    ALT_STEP_M: 50,  // rebuild the colours when the aircraft altitude moved this much
    REBUILD_MS: 2000,
    PARAM_MS: 500,
    RADIUS_SCALE: 1,
    SPEED_TRACK: 11,  // m/s: above this the map turns with the ground track
    BG: "#1a1a1a",  // colour 1
};
class TU154Terrain {
    // box: [x, y, w, h] of the window in SASL panel pixels (y up); created before the window's canvas
    constructor(root, box, N) {
        this.on = false;
        this.range = -1;
        this.lastParams = 0;
        this.lastBuild = -1e9;
        this.builtAlt = null;
        this.slot = 0;
        this.bing = null;
        if (typeof customElements === "undefined" || !customElements.get("bing-map")) return;
        const [x, y, w, h] = box;
        this.box = box;
        this.clip = document.createElement("div");
        this.clip.style.cssText = "position:absolute;overflow:hidden;background:" + TU154_TERR.BG + ";left:" + x + "px;top:" + (N - (y + h)) +
            "px;width:" + w + "px;height:" + h + "px;display:none";
        // the window is 1000 px for 1.25 x range and 770 px for the range: stretch the picture sideways in the screen frame
        this.stretch = document.createElement("div");
        this.stretch.style.cssText = "position:absolute;left:" + (w / 2) + "px;top:" + h + "px;width:0;height:0;transform:scale(" + (w / 1.25 / h) + ",1)";
        this.side = 2 * h;  // square covering the range in every direction
        this.bing = document.createElement("bing-map");
        this.bing.style.cssText = "position:absolute;left:" + (-this.side / 2) + "px;top:" + (-this.side / 2) + "px;width:" + this.side + "px;height:" + this.side + "px";
        this.stretch.appendChild(this.bing);
        this.clip.appendChild(this.stretch);
        root.appendChild(this.clip);
        this.bing.setMode(EBingMode.PLANE);
        // The colour table below is indexed by elevation above SEA level (rebuilt from the aircraft altitude).
        this.bing.setReference(EBingReference.SEA);
        this.bing.setBingId(TU154_TERR.BING_ID);
        // two configs: the colours are written into the one that is not active, then it is switched to
        this.cfgs = [0, 1].map(() => {
            const c = new BingMapsConfig();
            c.resolution = 512;
            c.heightColors = TU154Terrain.colours(0);
            c.clearColor = TU154Terrain.pack(TU154_TERR.COLORS[1]);
            this.bing.addConfig(c);
            return c;
        });
        this.bing.setConfig(0);
        this.bing.setVisible(false);
    }
    static pack(c) { return Math.round(c[0] * 255) + 256 * Math.round(c[1] * 255) + 65536 * Math.round(c[2] * 255); }
    // Felis giveColor: terrain minus aircraft height in metres -> colour id
    static band(diffM) {
        if (diffM >= 600) return 7;
        if (diffM >= 300) return 6;
        if (diffM >= 0) return 5;
        if (diffM >= -150) return 4;
        if (diffM >= -300) return 3;
        if (diffM >= -600) return 2;
        return 1;
    }
    // 61 height colours for an aircraft at altM metres above sea level
    static colours(altM) {
        const out = [];
        for (let i = 0; i < 61; i++) {
            const elevM = Math.max(0, i - 1) * TU154_TERR.STEP_FT * 0.3048;
            out.push(TU154Terrain.pack(TU154_TERR.COLORS[TU154Terrain.band(elevM - altM)]));
        }
        return out;
    }
    update(mode, dist, st, now) {
        if (!this.bing) return;
        const want = Math.round(mode) === 1;
        if (want !== this.on) {
            this.on = want;
            this.bing.setVisible(want);
            this.clip.style.display = want ? "" : "none";
            this.lastParams = 0;
            this.lastBuild = -1e9;
            if (!want) { this.range = -1; return; }
        }
        if (!want) return;
        const s = st();
        const km = TU154_TERR.RANGE_KM[Math.max(0, Math.min(6, Math.round(dist || 0)))];
        const dir = s.gs > TU154_TERR.SPEED_TRACK ? s.trk : s.hdg;
        this.bing.style.transform = "rotate(" + (-dir) + "deg)";
        if (this.builtAlt === null || (Math.abs(s.altM - this.builtAlt) >= TU154_TERR.ALT_STEP_M && now - this.lastBuild >= TU154_TERR.REBUILD_MS)) {
            this.builtAlt = s.altM;
            this.lastBuild = now;
            this.slot = 1 - this.slot;
            this.cfgs[this.slot].heightColors = TU154Terrain.colours(s.altM);
            this.bing.setConfig(this.slot);
        }
        if (km !== this.range || now - this.lastParams >= TU154_TERR.PARAM_MS) {
            this.range = km;
            this.lastParams = now;
            const lla = typeof LatLongAlt !== "undefined" ? new LatLongAlt(s.lat, s.long, 0) : { lat: s.lat, long: s.long, alt: 0 };
            this.bing.setParams({ lla, radius: km * 1000 * TU154_TERR.RADIUS_SCALE });
        }
    }
}
