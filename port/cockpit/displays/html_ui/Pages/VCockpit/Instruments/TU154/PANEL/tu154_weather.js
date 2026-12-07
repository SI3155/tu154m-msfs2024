// Weather radar picture of the Tu-154 radar window (SASL panel box 69,1532 485x347, display id RADAR).
const TU154_WX = {
    BING_ID: "TU154_RADAR",
    RANGE_KM: [0, 7, 14, 28, 56, 112, 224],
    CONE: Math.PI,  // scanned sector: the scale is engraved to +-100 deg; 180 deg is the
                                                          // widest arc supported by the sim weather radar API
    ORIGIN: [312 - 69, 1600 - 1532],  // sweep origin in the window: px from the left, px up from the bottom
    FULL_PX: 266,  // px from the origin to the full-scale range
    PARAM_MS: 500,
};
class TU154Weather {
    // root: the panel root; box: [x, y, w, h] of the window in SASL panel pixels (y up); must be created before the window's canvas so that the canvas (the overlays) is drawn over the picture
    constructor(root, box, N) {
        this.on = false;
        this.lastParams = 0;
        this.range = 0;
        this.bing = null;
        if (typeof customElements === "undefined" || !customElements.get("bing-map")) return;
        const [x, y, w, h] = box;
        this.box = box;
        this.clip = document.createElement("div");
        this.clip.style.cssText = "position:absolute;overflow:hidden;left:" + x + "px;top:" + (N - (y + h)) + "px;width:" + w + "px;height:" + h + "px";
        const [ox, oy] = TU154_WX.ORIGIN;
        this.half = Math.ceil(Math.hypot(Math.max(ox, w - ox), h - oy));  // half-side of the square, px
        this.bing = document.createElement("bing-map");
        this.bing.style.cssText = "position:absolute;left:" + (ox - this.half) + "px;top:" + (h - oy - this.half) + "px;width:" +
            (2 * this.half) + "px;height:" + (2 * this.half) + "px";
        this.clip.appendChild(this.bing);
        root.appendChild(this.clip);
        this.bing.setMode(EBingMode.PLANE);
        this.bing.setReference(EBingReference.PLANE);
        this.bing.setBingId(TU154_WX.BING_ID);
        // map colours are not wanted: black terrain, so that only the weather shows
        const cfg = new BingMapsConfig();
        cfg.resolution = 512;
        cfg.heightColors = new Array(61).fill(0);
        cfg.clearColor = 1;  // near black: NetBingMap.js sends the clear colour only when > 0 (0 kept the sim default)
        this.bing.addConfig(cfg);
        this.bing.setConfig(0);
        this.bing.setVisible(false);
        this.clip.style.display = "none";
    }
    update(lamp, dist, pos, now) {
        if (!this.bing) return;
        const want = lamp > 0.5;
        const km = TU154_WX.RANGE_KM[Math.max(1, Math.min(6, Math.round(dist || 0)))] || TU154_WX.RANGE_KM[4];
        if (want !== this.on) {
            this.on = want;
            if (want) {
                this.bing.showWeather(EWeatherRadar.HORIZONTAL, TU154_WX.CONE);
                this.bing.setVisible(true);
                this.clip.style.display = "";
            } else {
                this.bing.showWeather(EWeatherRadar.OFF, 0);
                this.bing.setVisible(false);
                this.clip.style.display = "none";
            }
            this.lastParams = 0;
        }
        if (!want) return;
        if (km !== this.range || now - this.lastParams >= TU154_WX.PARAM_MS) {
            this.range = km;
            this.lastParams = now;
            const p = pos();
            const lla = typeof LatLongAlt !== "undefined" ? new LatLongAlt(p.lat, p.long, 0) : { lat: p.lat, long: p.long, alt: 0 };
            this.bing.setParams({ lla, radius: km * 1000 * this.half / TU154_WX.FULL_PX });
        }
    }
}
