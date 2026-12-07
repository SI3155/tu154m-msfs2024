// Tu-154M Ground Service EFB panel controller (GPL-3).
(function () {
  "use strict";
  const LB_TO_KG = 0.45359237;
  function getL(name) {
    if (typeof SimVar === "undefined") return 0;
    return Number(SimVar.GetSimVarValue("L:1:" + name, "number")) || 0;
  }
  function setL(name, val) {
    if (typeof SimVar === "undefined") return;
    SimVar.SetSimVarValue("L:1:" + name, "number", val ? 1 : 0);
  }
  function getA(name, unit) {
    if (typeof SimVar === "undefined") return 0;
    return Number(SimVar.GetSimVarValue("A:" + name, unit || "number")) || 0;
  }
  function toggleL(name) {
    setL(name, getL(name) >= 0.5 ? 0 : 1);
  }
  function setCoversAll(state) {
    setL("TU_anim_engine_caps", state);
    setL("TU_anim_sensors_caps", state);
    setL("TU_anim_gear_blocks", state);
  }
  function toggleLang() {
    const rusHidden = getL("TU_lang_hide_rus_objects") >= 0.5;
    if (rusHidden) {
      setL("TU_lang_hide_rus_objects", 0);
      setL("TU_lang_hide_eng_objects", 1);
    } else {
      setL("TU_lang_hide_rus_objects", 1);
      setL("TU_lang_hide_eng_objects", 0);
    }
  }
  function byId(id) { return document.getElementById(id); }
  function setBtnState(btnId, valId, active, onText, offText, danger) {
    const b = byId(btnId);
    const v = byId(valId);
    if (!b || !v) return;
    b.classList.toggle("active", Boolean(active && !danger));
    b.classList.toggle("danger", Boolean(active && danger));
    v.textContent = active ? onText : offText;
  }
  function refresh() {
    const engCaps = getL("TU_anim_engine_caps") >= 0.5;
    const senCaps = getL("TU_anim_sensors_caps") >= 0.5;
    const blocks = getL("TU_anim_gear_blocks") >= 0.5;
    const gpuPres = getL("TU_anim_gpu_present") >= 0.5;
    const gpuWork = getL("TU_anim_gpu_work") >= 0.5;
    const winL = getL("XP_cockpit2_switches_custom_slider_on_0") >= 0.5;
    const winR = getL("XP_cockpit2_switches_custom_slider_on_1") >= 0.5;
    const isEng = getL("TU_lang_hide_rus_objects") >= 0.5;
    setBtnState("btn-eng-caps", "val-eng-caps", engCaps, "INSTALLED", "REMOVED", true);
    setBtnState("btn-sen-caps", "val-sen-caps", senCaps, "INSTALLED", "REMOVED", true);
    setBtnState("btn-gear-blocks", "val-gear-blocks", blocks, "CHOCKED", "CLEAR", true);
    setBtnState("btn-gpu", "val-gpu", gpuPres || gpuWork, gpuWork ? "ACTIVE" : "STARTING", "OFF", false);
    setBtnState("btn-win-l", "val-win-l", winL, "OPEN", "CLOSED", false);
    setBtnState("btn-win-r", "val-win-r", winR, "OPEN", "CLOSED", false);
    setBtnState("btn-lang", "val-lang", isEng, "ENG", "RUS", false);
    const warn = byId("eng-caps-warn");
    if (warn) warn.classList.toggle("hidden", !engCaps);
    const badge = byId("efb-status");
    if (badge) {
      const covered = engCaps || senCaps || blocks;
      badge.textContent = covered ? "COVERS ON" : "READY";
      badge.classList.toggle("warn", covered);
    }
    const n1 = Math.round(getA("TURB ENG N2:1", "percent"));
    const n2 = Math.round(getA("TURB ENG N2:2", "percent"));
    const n3 = Math.round(getA("TURB ENG N2:3", "percent"));
    const apu = Math.round(getL("TU_gauges_eng_apu_rpm"));
    const fuelKg = Math.round(getA("FUEL TOTAL QUANTITY WEIGHT", "pounds") * LB_TO_KG);
    const gwKg = Math.round(getA("TOTAL WEIGHT", "pounds") * LB_TO_KG);
    const pbrk = getL("TU_controll_parking_brake") >= 0.5;
    const p1 = getL("TU_anim_pax_door_1") > 0.05;
    const p2 = getL("TU_anim_pax_door_2") > 0.05;
    const c1 = getL("TU_anim_cargo_1") > 0.05;
    const c2 = getL("TU_anim_cargo_2") > 0.05;
    const openDoors = [];
    if (p1) openDoors.push("P1");
    if (p2) openDoors.push("P2");
    if (c1) openDoors.push("C1");
    if (c2) openDoors.push("C2");
    const telN2 = byId("tel-n2");
    if (telN2) telN2.textContent = n1 + " / " + n2 + " / " + n3 + " %";
    const telApu = byId("tel-apu");
    if (telApu) telApu.textContent = apu + " %";
    const telFuel = byId("tel-fuel");
    if (telFuel) telFuel.textContent = fuelKg.toLocaleString() + " kg";
    const telGw = byId("tel-gw");
    if (telGw) telGw.textContent = gwKg.toLocaleString() + " kg";
    const telPbrk = byId("tel-pbrk");
    if (telPbrk) telPbrk.textContent = pbrk ? "SET" : "RELEASED";
    const telDoors = byId("tel-doors");
    if (telDoors) telDoors.textContent = openDoors.length ? openDoors.join(", ") : "ALL CLOSED";
  }
  function bind() {
    byId("btn-remove-all").addEventListener("click", function () { setCoversAll(0); refresh(); });
    byId("btn-install-all").addEventListener("click", function () { setCoversAll(1); refresh(); });
    byId("btn-eng-caps").addEventListener("click", function () { toggleL("TU_anim_engine_caps"); refresh(); });
    byId("btn-sen-caps").addEventListener("click", function () { toggleL("TU_anim_sensors_caps"); refresh(); });
    byId("btn-gear-blocks").addEventListener("click", function () { toggleL("TU_anim_gear_blocks"); refresh(); });
    byId("btn-gpu").addEventListener("click", function () { toggleL("TU_anim_gpu_present"); refresh(); });
    byId("btn-win-l").addEventListener("click", function () { toggleL("XP_cockpit2_switches_custom_slider_on_0"); refresh(); });
    byId("btn-win-r").addEventListener("click", function () { toggleL("XP_cockpit2_switches_custom_slider_on_1"); refresh(); });
    byId("btn-lang").addEventListener("click", function () { toggleLang(); refresh(); });
  }
  window.addEventListener("load", function () {
    bind();
    refresh();
    setInterval(refresh, 400);
  });
})();
