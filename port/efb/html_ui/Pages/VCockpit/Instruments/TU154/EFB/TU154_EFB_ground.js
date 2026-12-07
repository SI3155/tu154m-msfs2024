function tu154GroundApp(efb, host) {
  var LB_TO_KG = 0.45359237;
  var t = efb.t().ground;
  function makeToggle(id, label) {
    return (
      '<div class="w2k-row">' +
      '<div class="w2k-btn w2k-toggle-btn" id="' + id + '" data-input-group="TU154_EFB">' +
      '<div class="w2k-toggle-left"><span class="w2k-led" id="' + id + '_led"></span><span>' + label + '</span></div>' +
      '<span class="w2k-state-tag" id="' + id + '_tag">--</span>' +
      '</div></div>'
    );
  }
  host.innerHTML =
    '<div class="w2k-cols">' +
    // Left column: Protective Covers & Ground Vehicles
    '<div class="w2k-col" style="flex:1 1 0">' +
      '<div class="w2k-group">' +
        '<div class="w2k-group-title">' + t.grpProtect + '</div>' +
        '<div class="w2k-btn-pair">' +
          '<div class="w2k-btn" id="gRemAll" data-input-group="TU154_EFB">' + t.removeAll + '</div>' +
          '<div class="w2k-btn" id="gInsAll" data-input-group="TU154_EFB">' + t.installAll + '</div>' +
        '</div>' +
        makeToggle("gEngCaps", t.engCaps) +
        makeToggle("gSenCaps", t.senCaps) +
        makeToggle("gChocks", t.chocks) +
      '</div>' +
      '<div class="w2k-group">' +
        '<div class="w2k-group-title">' + t.grpVehicles + '</div>' +
        makeToggle("gGpu", t.gpu) +
        makeToggle("gLadder1", t.ladder1) +
        makeToggle("gLadder2", t.ladder2) +
        makeToggle("gCatering", t.catering) +
        makeToggle("gTanker", t.tanker) +
        '<div class="w2k-row"><div class="w2k-btn" style="flex:1 1 auto;height:38px" id="gJetway" data-input-group="TU154_EFB">' + t.jetway + '</div></div>' +
      '</div>' +
    '</div>' +
    // Right column: Doors & Windows + Telemetry Readout
    '<div class="w2k-col" style="flex:1 1 0">' +
      '<div class="w2k-group">' +
        '<div class="w2k-group-title">' + t.grpDoors + '</div>' +
        makeToggle("gPax1", t.pax1) +
        makeToggle("gPax2", t.pax2) +
        makeToggle("gKitchen", t.kitchen) +
        makeToggle("gCargo1", t.cargo1) +
        makeToggle("gCargo2", t.cargo2) +
        '<div class="w2k-btn-pair" style="margin-top:4px;margin-bottom:0">' +
          '<div class="w2k-btn" style="height:38px" id="gWinL" data-input-group="TU154_EFB">' + t.winL + ': <span id="gWinL_v" style="margin-left:6px">--</span></div>' +
          '<div class="w2k-btn" style="height:38px" id="gWinR" data-input-group="TU154_EFB">' + t.winR + ': <span id="gWinR_v" style="margin-left:6px">--</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="w2k-group" style="flex:1 1 auto">' +
        '<div class="w2k-group-title">' + t.grpTelemetry + '</div>' +
        '<div class="bevel-in w2k-readout">' +
          '<div class="w2k-kv"><span class="k">' + t.tGw + '</span><span class="v" id="gTelGw">-- kg</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.tFuel + '</span><span class="v" id="gTelFuel">-- kg</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.tApu + '</span><span class="v" id="gTelApu">-- %</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.tN2 + '</span><span class="v" id="gTelN2">--</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.tBrake + '</span><span class="v" id="gTelBrake">--</span></div>' +
          '<div class="w2k-kv"><span class="k">' + t.tDoors + '</span><span class="v" id="gTelDoors">--</span></div>' +
        '</div>' +
        '<div class="w2k-alert-box hidden" id="gWarnBox"></div>' +
        '<div class="w2k-row" style="margin-top:auto;padding-top:8px">' +
          '<div class="w2k-btn" style="flex:1 1 auto;height:38px" id="gColdDark" data-input-group="TU154_EFB">' + t.coldDark + '</div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  function setToggleVisual(id, ledCls, tagCls, text) {
    var led = q(id + "_led");
    var tag = q(id + "_tag");
    if (led) led.className = "w2k-led" + (ledCls ? " " + ledCls : "");
    if (tag) {
      tag.className = "w2k-state-tag" + (tagCls ? " " + tagCls : "");
      tag.textContent = text;
    }
  }
  function isPressurized() {
    var diff = efb.getL("TU_gauges_airbleed_cabin_diff");
    return diff > 0.05;
  }
  function toggleDoor(sliderIdx) {
    if (isPressurized()) {
      efb.toast(t.toastDoorLocked);
      return;
    }
    var lv = "XP_cockpit2_switches_custom_slider_on_" + sliderIdx;
    efb.setL(lv, efb.getL(lv) >= 0.5 ? 0 : 1);
    update();
  }
  efb.press(q("gRemAll"), function () {
    efb.setL("TU_anim_engine_caps", 0);
    efb.setL("TU_anim_sensors_caps", 0);
    efb.setL("TU_anim_gear_blocks", 0);
    update();
  });
  efb.press(q("gInsAll"), function () {
    efb.setL("TU_anim_engine_caps", 1);
    efb.setL("TU_anim_sensors_caps", 1);
    efb.setL("TU_anim_gear_blocks", 1);
    update();
  });
  function isGroundStopped(maxKt) {
    return efb.getA("SIM ON GROUND", "bool") >= 0.5 && efb.getA("GROUND VELOCITY", "knots") < (maxKt || 2.0);
  }
  function toggleVehicle(lv) {
    if (efb.getL(lv) < 0.5) {
      if (!isGroundStopped(1.5)) {
        efb.toast(t.warnPress || t.toastDoorLocked);
        return;
      }
      efb.setL("TU_anim_gear_blocks", 1);
      efb.setL(lv, 1);
    } else {
      efb.setL(lv, 0);
    }
    update();
  }
  efb.press(q("gEngCaps"), function () { efb.toggleL("TU_anim_engine_caps"); update(); });
  efb.press(q("gSenCaps"), function () { efb.toggleL("TU_anim_sensors_caps"); update(); });
  efb.press(q("gChocks"), function () { efb.toggleL("TU_anim_gear_blocks"); update(); });
  efb.press(q("gGpu"), function () { efb.toggleL("TU_anim_gpu_present"); update(); });
  efb.press(q("gLadder1"), function () { toggleVehicle("TU_anim_ladder_1_call"); });
  efb.press(q("gLadder2"), function () { toggleVehicle("TU_anim_ladder_2_call"); });
  efb.press(q("gCatering"), function () { toggleVehicle("TU_anim_catering_call"); });
  efb.press(q("gTanker"), function () { toggleVehicle("TU_anim_fuel_tanker_call"); });
  efb.press(q("gJetway"), function () {
    efb.triggerK("TOGGLE_JETWAY");
    efb.toast(t.toastJetway);
  });
  efb.press(q("gPax1"), function () { toggleDoor(4); });
  efb.press(q("gPax2"), function () { toggleDoor(5); });
  efb.press(q("gKitchen"), function () { toggleDoor(6); });
  efb.press(q("gCargo1"), function () { toggleDoor(2); });
  efb.press(q("gCargo2"), function () { toggleDoor(3); });
  efb.press(q("gWinL"), function () { efb.toggleL("XP_cockpit2_switches_custom_slider_on_0"); update(); });
  efb.press(q("gWinR"), function () { efb.toggleL("XP_cockpit2_switches_custom_slider_on_1"); update(); });
  efb.press(q("gColdDark"), function () {
    if (!isGroundStopped(2.0)) {
      efb.toast(efb.t().aircraft.toastNeedGnd);
      return;
    }
    efb.setL("TU_reset_state", 1);
    efb.toast(t.toastColdDark);
    update();
  });
  function update() {
    var engCaps = efb.getL("TU_anim_engine_caps") >= 0.5;
    var senCaps = efb.getL("TU_anim_sensors_caps") >= 0.5;
    var chocks = efb.getL("TU_anim_gear_blocks") >= 0.5;
    var gpuPres = efb.getL("TU_anim_gpu_present") >= 0.5;
    var gpuWork = efb.getL("TU_anim_gpu_work") >= 0.5;
    var lad1 = efb.getL("TU_anim_ladder_1_call") >= 0.5;
    var lad2 = efb.getL("TU_anim_ladder_2_call") >= 0.5;
    var cat = efb.getL("TU_anim_catering_call") >= 0.5;
    var tank = efb.getL("TU_anim_fuel_tanker_call") >= 0.5;
    var pressLock = isPressurized();
    var p1 = efb.getL("XP_cockpit2_switches_custom_slider_on_4") >= 0.5 || efb.getL("TU_anim_pax_door_1") > 0.05;
    var p2 = efb.getL("XP_cockpit2_switches_custom_slider_on_5") >= 0.5 || efb.getL("TU_anim_pax_door_2") > 0.05;
    var kit = efb.getL("XP_cockpit2_switches_custom_slider_on_6") >= 0.5 || efb.getL("TU_anim_pax_door_3") > 0.05;
    var c1 = efb.getL("XP_cockpit2_switches_custom_slider_on_2") >= 0.5 || efb.getL("TU_anim_cargo_1") > 0.05;
    var c2 = efb.getL("XP_cockpit2_switches_custom_slider_on_3") >= 0.5 || efb.getL("TU_anim_cargo_2") > 0.05;
    var wL = efb.getL("XP_cockpit2_switches_custom_slider_on_0") >= 0.5;
    var wR = efb.getL("XP_cockpit2_switches_custom_slider_on_1") >= 0.5;
    setToggleVisual("gEngCaps", engCaps ? "warn" : "ok", engCaps ? "warn" : "ok", engCaps ? t.stInstalled : t.stRemoved);
    setToggleVisual("gSenCaps", senCaps ? "warn" : "ok", senCaps ? "warn" : "ok", senCaps ? t.stInstalled : t.stRemoved);
    setToggleVisual("gChocks", chocks ? "warn" : "ok", chocks ? "warn" : "ok", chocks ? t.stChocked : t.stClear);
    if (gpuPres && gpuWork) {
      setToggleVisual("gGpu", "ok", "ok", t.stOn);
    } else if (gpuPres) {
      setToggleVisual("gGpu", "warn", "warn", t.stReq);
    } else {
      setToggleVisual("gGpu", "", "", t.stOff);
    }
    setToggleVisual("gLadder1", lad1 ? "ok" : "", lad1 ? "ok" : "", lad1 ? t.stReq : t.stOff);
    setToggleVisual("gLadder2", lad2 ? "ok" : "", lad2 ? "ok" : "", lad2 ? t.stReq : t.stOff);
    setToggleVisual("gCatering", cat ? "ok" : "", cat ? "ok" : "", cat ? t.stReq : t.stOff);
    setToggleVisual("gTanker", tank ? "ok" : "", tank ? "ok" : "", tank ? t.stReq : t.stOff);
    function doorVis(id, isOpen) {
      if (pressLock && !isOpen) setToggleVisual(id, "bad", "bad", t.stLocked);
      else setToggleVisual(id, isOpen ? "warn" : "ok", isOpen ? "warn" : "ok", isOpen ? t.stOpen : t.stClosed);
    }
    doorVis("gPax1", p1);
    doorVis("gPax2", p2);
    doorVis("gKitchen", kit);
    doorVis("gCargo1", c1);
    doorVis("gCargo2", c2);
    q("gWinL_v").textContent = wL ? t.stOpen : t.stClosed;
    q("gWinR_v").textContent = wR ? t.stOpen : t.stClosed;
    q("gWinL").classList.toggle("pushed", wL);
    q("gWinR").classList.toggle("pushed", wR);
    var gwKg = Math.round(efb.getA("TOTAL WEIGHT", "pounds") * LB_TO_KG);
    var fuelKg = Math.round(efb.getA("FUEL TOTAL QUANTITY WEIGHT", "pounds") * LB_TO_KG);
    var apu = Math.round(efb.getL("TU_gauges_eng_apu_rpm"));
    var n1 = Math.round(efb.getA("TURB ENG N2:1", "percent"));
    var n2 = Math.round(efb.getA("TURB ENG N2:2", "percent"));
    var n3 = Math.round(efb.getA("TURB ENG N2:3", "percent"));
    var pbrk = efb.getL("TU_controll_parking_brake") >= 0.5;
    var openList = [];
    if (p1) openList.push("P1");
    if (p2) openList.push("P2");
    if (kit) openList.push("SVC");
    if (c1) openList.push("C1");
    if (c2) openList.push("C2");
    q("gTelGw").textContent = efb.fmtNum(gwKg) + " kg";
    q("gTelFuel").textContent = efb.fmtNum(fuelKg) + " kg";
    q("gTelApu").textContent = apu + " %";
    q("gTelN2").textContent = n1 + " / " + n2 + " / " + n3 + " %";
    q("gTelBrake").textContent = pbrk ? t.brakeSet : t.brakeRel;
    q("gTelBrake").className = "v " + (pbrk ? "ok" : "warn");
    q("gTelDoors").textContent = openList.length ? openList.join(", ") : t.doorsNone;
    q("gTelDoors").className = "v " + (openList.length ? "warn" : "ok");
    var wb = q("gWarnBox");
    if (pressLock) {
      wb.textContent = t.warnPress;
      wb.classList.remove("hidden");
    } else if (engCaps || senCaps) {
      wb.textContent = t.warnCaps;
      wb.classList.remove("hidden");
    } else {
      wb.classList.add("hidden");
    }
    var covered = engCaps || senCaps || chocks;
    efb.setStatus(covered ? t.sbCovers : t.sbReady, covered);
  }
  update();
  return { update: update };
}
