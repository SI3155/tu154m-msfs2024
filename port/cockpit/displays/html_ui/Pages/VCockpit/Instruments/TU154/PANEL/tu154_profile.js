const TU154_PROF = {
    R: 6378137,
    BATCH: 128,
    PERIOD_MS: 1000,
    RAYS: 30,
    SIDE: 60,
    RANGE_KM: [10, 20, 40, 80, 160, 320, 640],
    SPEED_TRACK: 11,
    LOOK_S: 60,
    OFFSET_M: 250,
    ANGLE_DEG: 3,
    N: 160,
    LISTENER: "JS_LISTENER_PROFILE_CUT",
    CALL: "GET_WORLD_ELEVATIONS_AT_POINTS",
};
class TU154Profile {
    // write: (name, value) => void sets L:1:<name>; listener: a function returning a promise of the sim's listener
    constructor(write, getListener) {
        this.write = write;
        this.getListener = getListener || TU154Profile.simListener;
        this.seq = 0;
        this.busy = false;
        this.last = -1e9;
        this.active = false;
    }
    static simListener() {
        if (TU154Profile.promise) return TU154Profile.promise;
        return TU154Profile.promise = new Promise((resolve) => {
            const l = RegisterViewListener(TU154_PROF.LISTENER, () => resolve(l));
        });
    }
    // local metres (x east, z south) to a point: the inverse of shim.lua worldToLocal
    static point(lat0, lon0, x, z) {
        const c = Math.max(Math.abs(Math.cos(lat0 * Math.PI / 180)), 1e-6);
        const lat = lat0 - (z / TU154_PROF.R) * 180 / Math.PI;
        const lon = lon0 + (x / (TU154_PROF.R * c)) * 180 / Math.PI;
        return typeof LatLong !== "undefined" ? new LatLong(lat, lon) : { lat, long: lon };
    }
    // the sample points and the header values, in the order of L:1:TU_taws_terr_10..159
    static plan(st, sideKm) {
        const P = TU154_PROF;
        const dirDeg = st.gs > P.SPEED_TRACK ? st.trk : st.hdg;
        const rw = Math.max(st.gs * P.LOOK_S, 0);
        const rs = sideKm * 1000;
        const pts = [];
        const ray = (extraDeg, sideSign) => {
            const a = (dirDeg + extraDeg) * Math.PI / 180;
            const dx = Math.sin(a), dz = -Math.cos(a), rx = Math.cos(a), rz = Math.sin(a);
            for (let k = 1; k <= P.RAYS; k++) {
                const d = rw * k / P.RAYS;
                pts.push(TU154Profile.point(st.lat, st.long, dx * d + sideSign * rx * P.OFFSET_M, dz * d + sideSign * rz * P.OFFSET_M));
            }
        };
        ray(-P.ANGLE_DEG, -1);
        ray(0, 0);
        ray(P.ANGLE_DEG, 1);
        const a = dirDeg * Math.PI / 180;
        for (let k = 1; k <= P.SIDE; k++) {
            const d = rs * k / P.SIDE;
            pts.push(TU154Profile.point(st.lat, st.long, Math.sin(a) * d, -Math.cos(a) * d));
        }
        return { pts, head: [st.lat, st.long, ((dirDeg % 360) + 360) % 360, rw, rs] };
    }
    // mode: TU_taws_mode_set (0 = TAWS off, 2 = side view), dist: TU_taws_distance_set, st: () => {lat, long, hdg, trk, gs (m/s)}, now: ms
    update(mode, dist, st, now) {
        const P = TU154_PROF;
        const on = Math.round(mode) !== 0;
        if (!on) {
            if (this.active) { this.active = false; this.write("TU_taws_terr_0", 0); }
            return;
        }
        if (this.busy || now - this.last < P.PERIOD_MS) return;
        this.busy = true;
        this.last = now;
        const side = Math.round(mode) === 2 ? P.RANGE_KM[Math.max(0, Math.min(6, Math.round(dist || 0)))] : 0;
        const plan = TU154Profile.plan(st(), side);
        this.sample(plan.pts).then((elev) => {
            if (elev && elev.length === plan.pts.length) {
                const v = plan.head.concat([0, 0, 0, 0], elev);  // values 6..9 are unused
                for (let i = 1; i < P.N; i++) this.write("TU_taws_terr_" + i, v[i - 1]);
                this.seq = this.seq % 1000000 + 1;
                this.write("TU_taws_terr_0", this.seq);  // last: the runtime takes the profile when this changes
                this.active = true;
            }
        }).catch(() => {}).then(() => { this.busy = false; });
    }
    async sample(pts) {
        const l = await this.getListener();
        const out = [];
        for (let i = 0; i < pts.length; i += TU154_PROF.BATCH) {
            const r = await l.call(TU154_PROF.CALL, pts.slice(i, i + TU154_PROF.BATCH));
            if (!r || r.length !== Math.min(TU154_PROF.BATCH, pts.length - i)) return null;
            for (const e of r) out.push(e);
        }
        return out;
    }
}
