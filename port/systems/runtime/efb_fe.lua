local abs = math.abs
local floor = math.floor
return function(R)
  local get, put, zout = R.get, R.put, R.zout
  local zin = R.zin or R.lget
  local GYRO_READY_S       = 180
  local WARN_OK            = 0
  local WARN_LOW_BAT       = 1
  local WARN_DOORS_OPEN    = 2
  local WARN_CAPS_ON       = 3
  local WARN_LOW_OIL       = 4
  local WARN_LOW_HYDRO_QTY = 5
  local WARN_THROTTLE_IDLE = 6
  local WARN_START_TIMEOUT = 7
  local WARN_PILOT_OVRD    = 8
  local WARN_APU_FAIL      = 9
  local WARN_LOW_FUEL      = 10
  local WARN_CABIN_PRESS   = 11
  local WARN_GEAR_NOT_GRN  = 12
  local WARN_NOT_PARKED    = 13
  -- Human cadence constants (seconds)
  local SW_FULL     = 0.42
  local SW_QUICK    = 0.18
  local CAP_FULL    = 0.34
  local CAP_QUICK   = 0.14
  local SEL_FULL    = 0.52
  local SEL_QUICK   = 0.20
  local SCAN_FULL   = 0.05
  local SCAN_QUICK  = 0.01
  local PAUSE_FULL  = 0.85
  local PAUSE_QUICK = 0.15
  local HGAP_FULL   = 0.45
  local HGAP_QUICK  = 0.12
  -- State
  local lastSeq = 0
  local ackSeq = 0
  local activePhase = 0
  local chainQueue = {}  -- optional chained phase IDs (e.g. OP = 100 -> {2,3,4})
  local steps = nil  -- list of step tables for activePhase
  local stepIdx = 0
  local stepTimer = 0
  local stepEntered = false
  local stepReleased = false
  local stepLateDone = false
  local stepCapPhase = 0  -- 0 = normal/done, 1 = waiting for auto-opened guard cap before flipping switch, 2 = waiting before auto-closing cap
  local curStepDur = 0
  local doneMask = 0
  local warnCode = WARN_OK
  local overrideFlag = false
  local testsDone = 0
  local heldBtns = {}
  local watched = {}
  local watchIdx = {}  -- key -> index in watched
  local lastStepName = ''
  local lastOverrideDref = ''
  local engOrder = { 2, 3, 1 }
  -- Continuous background subsystem state
  local bgFuelDone5000 = false
  local bgIceOn = false
  local bgIceClearT = 0
  local bgIceUserOvrd = false
  local bgIceExp = nil  -- { e1, e2, e3, w, s } last written by auto anti-ice
  local bgRolloutDone = false
  local wasAirborne = false
  local bgLowFuelSpoken = false
  local bgCabPressSpoken = false
  local gyroAge = 0  -- seconds PKP L/R + MGV + BKK have had 36 V (RLE 8.17.9.1(1): ready 3 min after power)
  local bgAltStd = false  -- altimeters on 1013 hPa / 760 mmHg (set above TA, reset below TL / on the ground)
  local bgLt = { retracted = false, apprExt = false, apprLand = false, taxiIn = false }
  -- Authoritative map of guarded switch -> { cap = guard cover dataref, closeAt = switch value where guard closes }.
  local SWITCH_CAPS = {
    ['sim/custom/switchers/eng/emerg_inv115']           = { cap = 'sim/custom/switchers/eng/emerg_inv115_cap',           closeAt = 0 },
    ['sim/custom/switchers/eng/bus27_connect']          = { cap = 'sim/custom/switchers/eng/bus27_connect_cap',          closeAt = 0 },
    ['sim/custom/switchers/eng/pts250_mode']            = { cap = 'sim/custom/switchers/eng/pts250_mode_cap',            closeAt = 0 },
    ['sim/custom/switchers/eng/pts250_on']              = { cap = 'sim/custom/switchers/eng/pts250_on_cap',              closeAt = 0 },
    ['sim/custom/switchers/hydro/connect2to1']          = { cap = 'sim/custom/switchers/hydro/connect2to1_cap',          closeAt = 0 },
    ['sim/custom/switchers/fuel/fuel_porc']             = { cap = 'sim/custom/switchers/fuel/fuel_porc_cap',             closeAt = 0 },
    ['sim/custom/switchers/fuel/fuel_trans']            = { cap = 'sim/custom/switchers/fuel/fuel_trans_cap',            closeAt = 0 },
    ['sim/custom/switchers/eng/sard_disable']           = { cap = 'sim/custom/switchers/eng/sard_disable_cap',           closeAt = 0 },
    ['sim/custom/switchers/ovhd/bkk_contr']             = { cap = 'sim/custom/switchers/ovhd/bkk_contr_cap',             closeAt = 0 },
    ['sim/custom/switchers/eng/fire_buzzer']            = { cap = 'sim/custom/switchers/eng/fire_buzzer_cap',            closeAt = 1 },
    ['sim/custom/switchers/eng/fuel_buzzer']            = { cap = 'sim/custom/switchers/eng/fuel_buzzer_cap',            closeAt = 1 },
    ['sim/custom/switchers/eng/srd_buzzer']             = { cap = 'sim/custom/switchers/eng/srd_buzzer_cap',             closeAt = 1 },
    ['sim/custom/switchers/eng/gauges_on_1']            = { cap = 'sim/custom/switchers/eng/gauges_on_1_cap',            closeAt = 1 },
    ['sim/custom/switchers/eng/gauges_on_2']            = { cap = 'sim/custom/switchers/eng/gauges_on_2_cap',            closeAt = 1 },
    ['sim/custom/switchers/eng/gauges_on_3']            = { cap = 'sim/custom/switchers/eng/gauges_on_3_cap',            closeAt = 1 },
    ['sim/custom/switchers/fuel/fire_valve_1']          = { cap = 'sim/custom/switchers/fuel/fire_valve_1_cap',          closeAt = 1 },
    ['sim/custom/switchers/fuel/fire_valve_2']          = { cap = 'sim/custom/switchers/fuel/fire_valve_2_cap',          closeAt = 1 },
    ['sim/custom/switchers/fuel/fire_valve_3']          = { cap = 'sim/custom/switchers/fuel/fire_valve_3_cap',          closeAt = 1 },
    ['sim/custom/switchers/fuel/fuel_flow_on']          = { cap = 'sim/custom/switchers/fuel/fuel_flow_on_cap',          closeAt = 1 },
    ['sim/custom/switchers/airbleed/psvp_left_on']      = { cap = 'sim/custom/switchers/airbleed/psvp_left_on_cap',      closeAt = 1 },
    ['sim/custom/switchers/airbleed/psvp_right_on']     = { cap = 'sim/custom/switchers/airbleed/psvp_right_on_cap',     closeAt = 1 },
    ['sim/custom/switchers/console/absu_speed_prepare'] = { cap = 'sim/custom/switchers/console/absu_speed_prepare_cap', closeAt = 1 },
    ['sim/custom/switchers/ovhd/pkp_left_on']           = { cap = 'sim/custom/switchers/ovhd/pkp_left_cap',              closeAt = 1 },
    ['sim/custom/switchers/ovhd/pkp_right_on']          = { cap = 'sim/custom/switchers/ovhd/pkp_right_cap',             closeAt = 1 },
    ['sim/custom/switchers/ovhd/mgv_contr']             = { cap = 'sim/custom/switchers/ovhd/mgv_contr_cap',             closeAt = 1 },
    ['sim/custom/switchers/ovhd/bkk_on']                = { cap = 'sim/custom/switchers/ovhd/bkk_on_cap',                closeAt = 1 },
    ['sim/custom/switchers/ovhd/sau_stu_on']            = { cap = 'sim/custom/switchers/ovhd/sau_stu_cap',               closeAt = 1 },
    -- Multi-switch shared guard covers (safety fallback if a single switch is moved while cover is shut)
    ['sim/custom/switchers/console/buster_on_1']        = { cap = 'sim/custom/switchers/console/busters_cap',            closeAt = 1, shared = true },
    ['sim/custom/switchers/console/buster_on_2']        = { cap = 'sim/custom/switchers/console/busters_cap',            closeAt = 1, shared = true },
    ['sim/custom/switchers/console/buster_on_3']        = { cap = 'sim/custom/switchers/console/busters_cap',            closeAt = 1, shared = true },
    ['sim/custom/switchers/eng/starter_switch']         = { cap = 'sim/custom/switchers/eng/starter_cap',                closeAt = 0, shared = true },
    ['sim/custom/switchers/eng/starter_mode']           = { cap = 'sim/custom/switchers/eng/starter_cap',                closeAt = 0, shared = true },
    ['sim/custom/switchers/eng/starter_eng_select']     = { cap = 'sim/custom/switchers/eng/starter_cap',                closeAt = 0, shared = true },
  }
  local function bitSet(mask, p)
    local b = 2 ^ p
    if floor(mask / b) % 2 == 0 then return mask + b end
    return mask
  end
  local function skipTests()
    return (zin('TU_EFB_FE_SKIP_TESTS') or 0) >= 0.5
  end
  local function voEnabled()
    return (get('sim/custom/sounds/enable_crew_vo', 0) or 0) >= 0.5
  end
  local function sayCrew(category, role, stem, allowRepeat)
    local vo = R.EFB_VOICE
    if vo and vo.sayCrew then
      return vo.sayCrew(category, role, stem, allowRepeat)
    end
    return false
  end
  local function sayFuelTonnes(tonnes)
    local vo = R.EFB_VOICE
    if vo and vo.sayFuelTonnes then
      return vo.sayFuelTonnes(tonnes)
    end
    return false
  end
  local function isCrewBusy()
    local vo = R.EFB_VOICE
    if vo and vo.isCrewBusy then
      return vo.isCrewBusy()
    end
    return false
  end
  local function holdControl(dref, val, elem, releaseVal)
    elem = elem or 0
    releaseVal = releaseVal or 0
    put(dref, elem, val)
    for i = 1, #heldBtns do
      if heldBtns[i].dref == dref and heldBtns[i].elem == elem then
        heldBtns[i].releaseVal = releaseVal
        return
      end
    end
    heldBtns[#heldBtns + 1] = { dref = dref, elem = elem, releaseVal = releaseVal }
  end
  local function releaseOne(dref, elem)
    elem = elem or 0
    for i = #heldBtns, 1, -1 do
      local h = heldBtns[i]
      if h.dref == dref and h.elem == elem then
        put(h.dref, h.elem, h.releaseVal)
        table.remove(heldBtns, i)
      end
    end
  end
  local function isHeld(dref)
    for i = 1, #heldBtns do
      if heldBtns[i].dref == dref then return true end
    end
    return false
  end
  local function releaseHeld()
    for i = #heldBtns, 1, -1 do
      local h = heldBtns[i]
      put(h.dref, h.elem or 0, h.releaseVal or 0)
    end
    heldBtns = {}
  end
  local function clearWatch()
    watched = {}
    watchIdx = {}
  end
  local function watchSwitch(dref, elem, val)
    elem = elem or 0
    local k = dref .. ':' .. tostring(elem)
    local idx = watchIdx[k]
    if idx then
      watched[idx].val = val
      watched[idx].disabled = false
    else
      idx = #watched + 1
      watched[idx] = { dref = dref, elem = elem, val = val, disabled = false }
      watchIdx[k] = idx
    end
  end
  local function unwatchSwitch(dref, elem)
    elem = elem or 0
    local k = dref .. ':' .. tostring(elem)
    local idx = watchIdx[k]
    if idx then
      watched[idx].disabled = true
    end
  end
  local function setSw(dref, val, elem, track)
    elem = elem or 0
    put(dref, elem, val)
    if track ~= false then watchSwitch(dref, elem, val)
    else unwatchSwitch(dref, elem) end
  end
  local function checkPilotOverride()
    for i = 1, #watched do
      local w = watched[i]
      if not w.disabled then
        local cur = get(w.dref, w.elem) or 0
        if abs(cur - w.val) > 0.25 then
          return w.dref
        end
      end
    end
    return nil
  end
  local function publish()
    zout('TU_EFB_FE_ACK', ackSeq)
    zout('TU_EFB_FE_ACTIVE', activePhase)
    zout('TU_EFB_FE_STEP', (steps and stepIdx > 0) and stepIdx or 0)
    zout('TU_EFB_FE_STEP_TOTAL', steps and #steps or 0)
    zout('TU_EFB_FE_DONE_MASK', doneMask)
    zout('TU_EFB_FE_WARN', warnCode)
    zout('TU_EFB_FE_OVERRIDE', overrideFlag and 1 or 0)
    zout('TU_EFB_FE_TESTS_DONE', testsDone)
  end
  -- Step constructors (human switch-by-switch cadence + crew speech sync)
  local function stAct(name, dur, fn, quickDur)
    return { kind = 'act', name = name, dur = dur or 0.42, quickDur = quickDur, fn = fn }
  end
  -- Single switch / cap / selector action: takes full human move time when the control physically changes state, and a brief visual scan beat when already in target position.
  local function stSw(name, dref, val, opts)
    opts = opts or {}
    return {
      kind = 'sw',
      name = name,
      dref = dref,
      val = val,
      elem = opts.elem or 0,
      track = opts.track,
      dur = opts.dur or SW_FULL,
      quickDur = opts.quickDur or SW_QUICK,
      scanDur = opts.scanDur or SCAN_FULL,
      after = opts.after,
      cond = opts.cond,
    }
  end
  -- Momentary test button hold (press=val for dur seconds, release=0, then settle for gapDur seconds)
  local function stHold(name, dref, dur, val, countTest, onEnter, onExit, gapDur)
    return {
      kind = 'hold', name = name, dref = dref, dur = dur or 1.35,
      gapDur = gapDur, val = val or 1, releaseVal = 0, countTest = countTest ~= false,
      onEnter = onEnter, onExit = onExit
    }
  end
  -- Wait until cond() returns true, with optional timeout and warning code
  local function stWait(name, timeout, warnOnTimeout, cond, onEnter, onTick, onDone)
    return {
      kind = 'wait', name = name, timeout = timeout or 30,
      warnOnTimeout = warnOnTimeout or WARN_START_TIMEOUT,
      cond = cond, onEnter = onEnter, onTick = onTick, onDone = onDone
    }
  end
  -- Crew speech synchronization step: lets Felis voice_talk fire first (~0.22s), triggers fallback localized callouts via lateFn() without duplication, and waits until crew speech finishes.
  local function stSpeech(name, minWait, maxWait, onEnter, lateFn, skipCond)
    return {
      kind = 'speech',
      name = name,
      minWait = minWait or 0.6,
      maxWait = maxWait or 9.0,
      onEnter = onEnter,
      lateFn = lateFn,
      skipCond = skipCond,
    }
  end
  local function makeQueue()
    local q = {}
    local function add(s) q[#q + 1] = s end
    local function addSw(name, dref, val, opts)
      q[#q + 1] = stSw(name, dref, val, opts)
    end
    local function addCap(name, dref, val, opts)
      opts = opts or {}
      opts.dur = opts.dur or CAP_FULL
      opts.quickDur = opts.quickDur or CAP_QUICK
      q[#q + 1] = stSw(name, dref, val, opts)
    end
    local function addSel(name, dref, val, after)
      q[#q + 1] = stSw(name, dref, val, { track = false, dur = SEL_FULL, quickDur = SEL_QUICK, after = after })
    end
    local function addPause(name, dur)
      q[#q + 1] = stAct(name, dur or PAUSE_FULL, nil, PAUSE_QUICK)
    end
    return q, add, addSw, addCap, addSel, addPause
  end
  local function gyrosUnaligned()
    local pC = get('sim/custom/gauges/ahz/pitch_C', 0) or 0
    local rC = get('sim/custom/gauges/ahz/roll_C', 0) or 0
    local pL = get('sim/custom/gauges/ahz/pitch_L', 0) or 0
    local pR = get('sim/custom/gauges/ahz/pitch_R', 0) or 0
    local rL = get('sim/custom/gauges/ahz/roll_L', 0) or 0
    local rR = get('sim/custom/gauges/ahz/roll_R', 0) or 0
    return abs(pL - pC) > 1.5 or abs(pR - pC) > 1.5 or abs(rL - rC) > 1.5 or abs(rR - rC) > 1.5
  end
  local function anyAhzOrBkkFlag()
    return (get('sim/custom/gauges/ahz/ahz_flag_L', 0) or 0) >= 0.5
        or (get('sim/custom/gauges/ahz/ahz_flag_R', 0) or 0) >= 0.5
        or (get('sim/custom/gyro/mgv_contr_flag', 0) or 0) >= 0.5
        or (get('sim/custom/bkk/pkp_fail_left', 0) or 0) >= 0.5
        or (get('sim/custom/bkk/pkp_fail_right', 0) or 0) >= 0.5
        or (get('sim/custom/bkk/mgv_contr_fail', 0) or 0) >= 0.5
  end
  -- Align PKP L/R + MGV KONTR with ARREST and reset BKK (bkk_contr) so latched comparator flags clear.
  local function addGyroAlignAndBkkReset(add, addCap, prefix, opts)
    opts = opts or {}
    local conditional = opts.conditional == true
    local needArrest, needBkk = not conditional, not conditional
    add(stAct(prefix .. '_chk', 0, function()
      needArrest = (not conditional) or gyrosUnaligned() or (get('sim/custom/gyro/mgv_contr_flag', 0) or 0) >= 0.5
    end, 0))
    addCap(prefix .. '_arrest_cap_open', 'sim/custom/buttons/console/absu_arrest_cap', 1, {
      track = false,
      cond = function() return needArrest end,
    })
    add(stWait(prefix .. '_arrest', 10.0, WARN_OK,
      function()
        return (not needArrest) or (stepTimer >= 6.0 and not gyrosUnaligned())
      end,
      function()
        if needArrest then holdControl('sim/custom/buttons/console/absu_arrest', 1, 0, 0) end
      end,
      nil,
      function() releaseHeld() end
    ))
    addCap(prefix .. '_arrest_cap_close', 'sim/custom/buttons/console/absu_arrest_cap', 0, {
      track = false,
      cond = function() return needArrest end,
    })
    add(stAct(prefix .. '_bkk_chk', 0, function()
      needBkk = (not conditional) or anyAhzOrBkkFlag()
    end, 0))
    addCap(prefix .. '_bkk_cap_open', 'sim/custom/switchers/ovhd/bkk_contr_cap', 1, {
      track = false,
      cond = function() return needBkk end,
    })
    add(stWait(prefix .. '_bkk_reset', 2.0, WARN_OK,
      function()
        return (not needBkk) or stepTimer >= 0.65
      end,
      function()
        if needBkk then holdControl('sim/custom/switchers/ovhd/bkk_contr', 1, 0, 0) end
      end,
      nil,
      function() releaseHeld() end
    ))
    addCap(prefix .. '_bkk_cap_close', 'sim/custom/switchers/ovhd/bkk_contr_cap', 0, {
      track = false,
      cond = function() return needBkk end,
    })
  end
  -- Crew setup the player would otherwise do (with Auto FE the player only loads the route and flies).
  local function setAltimeters(hpa)
    hpa = floor(hpa + 0.5)
    if hpa < 850 or hpa > 1080 then return end
    put('sim/custom/gauges/alt/uvid_pressure_knob', 0, hpa)
    put('sim/custom/gauges/alt/vbe_std_left', 0, 0)
    put('sim/custom/gauges/alt/vbe_std_right', 0, 0)
    put('sim/custom/gauges/alt/vbe_press_left', 0, hpa)
    put('sim/custom/gauges/alt/vbe_press_right', 0, hpa)
    local mm = (hpa == 1013) and 760 or hpa * 0.750062
    put('sim/custom/gauges/alt/vd15_pressure_left', 0, mm)
    put('sim/custom/gauges/alt/vd15_pressure_right', 0, mm)
    put('sim/custom/gauges/alt/vd15_pressure_eng', 0, mm)
  end
  local function localQnhHpa()
    return (get('sim/weather/barometer_sealevel_inhg', 0) or 29.92) * 33.8639
  end
  local function destQnhHpa()
    local q = zin('TU_EFB_FE_DEST_QNH') or 0
    if q >= 850 and q <= 1080 then return q end
    return localQnhHpa()
  end
  -- STAB SETTING selector from CG.
  local function stabSettingFor(cg)
    if not cg or cg < 10 or cg > 50 then return nil end
    if cg > 32 then return 0 elseif cg >= 24 then return 1 end
    return 2
  end
  local function cgFrom(lvar)
    local cg = zin(lvar) or 0
    if cg <= 0 then cg = R.aget('A:CG PERCENT', 'percent') or 0 end
    return cg
  end
  local DH_ANGLE_60M = 96
  local function dhNeedsSet(angle) return angle < 15 or angle > 237 end
  local function addCrewSetup(add, addSw, addSel, tag, cgVar)
    addSel(tag .. '_ark1_komp', 'sim/custom/switchers/ovhd/ark_1_mode', 1)
    addSel(tag .. '_ark2_komp', 'sim/custom/switchers/ovhd/ark_2_mode', 1)
    add(stAct(tag .. '_rv_dh', SEL_FULL, function()
      for _, side in ipairs({ 'left', 'right' }) do
        local d = 'sim/custom/gauges/alt/radioalt_dh_' .. side
        if dhNeedsSet(get(d, 0) or 0) then put(d, 0, DH_ANGLE_60M) end
      end
    end, SEL_QUICK))
    add(stAct(tag .. '_stab_setting', SEL_FULL, function()
      local s = stabSettingFor(cgFrom(cgVar))
      if s then put('sim/custom/controll/stab_setting', 0, s) end
    end, SEL_QUICK))
  end
  -- Felis' own trim-centre commands
  local function addTrimsZero(add, tag)
    add(stAct(tag .. '_trims_zero', SEL_FULL, function()
      if abs(get('sim/custom/trimmers/int_pitch_trim', 0) or 0) >= 0.004 then R.cmd('sim/flight_controls/pitch_trim_takeoff', 'once') end
      if abs(get('sim/custom/trimmers/int_roll_trim', 0) or 0) >= 0.002 then R.cmd('sim/flight_controls/aileron_trim_center', 'once') end
      if abs(get('sim/custom/trimmers/int_yaw_trim', 0) or 0) >= 0.002 then R.cmd('sim/flight_controls/rudder_trim_center', 'once') end
    end, SEL_QUICK))
  end
  local function setLandingLights(ext, mode)
    put('sim/custom/lights/landing_ext_set_L', 0, ext)
    put('sim/custom/lights/landing_ext_set_R', 0, ext)
    put('sim/custom/lights/landing_mode_set_L', 0, mode)
    put('sim/custom/lights/landing_mode_set_R', 0, mode)
  end
  local function buildPhase1()
    local q, add, addSw, addCap, addSel, addPause = makeQueue()
    local full = not skipTests()
    -- 1.1 Initial safety state verification — switch by switch (RLE 8.6.2(1)(a)) Note: gen_1_on is checked first at t = 0.0s so pilot override on gen_1_on is caught immediately.
    addSw('init_gen_1_off', 'sim/custom/switchers/eng/gen_1_on', 0)
    addSw('init_gen_2_off', 'sim/custom/switchers/eng/gen_2_on', 0)
    addSw('init_gen_3_off', 'sim/custom/switchers/eng/gen_3_on', 0)
    addSw('init_apu_gen_off', 'sim/custom/switchers/eng/apu_gen_on', 0)
    addSw('init_gpu_off', 'sim/custom/switchers/eng/gpu_on', 0)
    addSw('init_emerg_inv_off', 'sim/custom/switchers/eng/emerg_inv115', 0)
    addCap('init_emerg_inv_cap', 'sim/custom/switchers/eng/emerg_inv115_cap', 0)
    addSw('init_bus27_conn_off', 'sim/custom/switchers/eng/bus27_connect', 0)
    addCap('init_bus27_conn_cap', 'sim/custom/switchers/eng/bus27_connect_cap', 0)
    addSw('init_tr36_lr_off', 'sim/custom/switchers/eng/bus36_tr_left_to_right', 0)
    addSw('init_tr36_rl_off', 'sim/custom/switchers/eng/bus36_tr_right_to_left', 0)
    addSw('init_pts250_mode', 'sim/custom/switchers/eng/pts250_mode', 0)
    addCap('init_pts250_mode_cap', 'sim/custom/switchers/eng/pts250_mode_cap', 0)
    addSw('init_pts250_off', 'sim/custom/switchers/eng/pts250_on', 0)
    addCap('init_pts250_cap', 'sim/custom/switchers/eng/pts250_on_cap', 0)
    addSw('init_ns46_2_off', 'sim/custom/switchers/hydro/pump_2', 0)
    addSw('init_ns46_3_off', 'sim/custom/switchers/hydro/pump_3', 0)
    addSw('init_conn2to1_off', 'sim/custom/switchers/hydro/connect2to1', 0)
    addCap('init_conn2to1_cap', 'sim/custom/switchers/hydro/connect2to1_cap', 0)
    -- 1.2 Battery voltage check via 27V voltmeter selector: BAT 1 -> BAT 3 -> BAT 2 -> BAT 4 (RLE 8.6.2(1)(b))
    if full then
      addPause('pause_before_bat_chk', 0.65)
      local batSel = {
        { 0, 'bat_volt_1', 'bat1_chk' },
        { 1, 'bat_volt_3', 'bat3_chk' },
        { 4, 'bat_volt_2', 'bat2_chk' },
        { 5, 'bat_volt_4', 'bat4_chk' },
      }
      for _, b in ipairs(batSel) do
        add(stAct(b[3], 0.65, function()
          setSw('sim/custom/switchers/eng/bus27_volt_sel', b[1], 0, false)
          local v = get('sim/custom/elec/' .. b[2], 0) or 0
          if v > 1 and v < 24 then warnCode = WARN_LOW_BAT end
          testsDone = testsDone + 1
        end))
      end
    end
    -- 1.3 Batteries 1..4 ON one by one & voltmeter to Left 27V bus (2)
    addSw('bat_1_on', 'sim/custom/switchers/eng/bat1_on', 1)
    addSw('bat_2_on', 'sim/custom/switchers/eng/bat2_on', 1)
    addSw('bat_3_on', 'sim/custom/switchers/eng/bat3_on', 1)
    addSw('bat_4_on', 'sim/custom/switchers/eng/bat4_on', 1)
    addSel('volt27_sel_left', 'sim/custom/switchers/eng/bus27_volt_sel', 2)
    if full then
      add(stSpeech('fe_report_bats_on', 0.6, 3.8, function()
        sayCrew('crew', 'engineer', 'fe_bat_on', false)
      end))
    end
    -- 1.4 Connect GPU (RAP) if available + VU1/VU2 rectifiers one by one (RLE 8.6.2(1)(g))
    local function gpuAvail()
      return (get('sim/custom/anim/gpu_present', 0) or 0) >= 0.5
          or (get('sim/custom/elec/gpu_volt', 0) or 0) > 100
    end
    addSw('volt115_sel_gpu', 'sim/custom/switchers/eng/bus115_volt_sel', 4, {
      track = false, dur = SEL_FULL, quickDur = SEL_QUICK, cond = gpuAvail
    })
    addSw('gpu_rap_on', 'sim/custom/switchers/eng/gpu_on', 1, { cond = gpuAvail })
    addSw('vu1_on', 'sim/custom/switchers/eng/bus27_vu1', 1)
    addSw('vu2_on', 'sim/custom/switchers/eng/bus27_vu2', 1)
    if full then
      add(stSpeech('fe_report_gpu_on', 0.6, 3.8, function()
        sayCrew('crew', 'engineer', 'fe_gpu_on', false)
      end, nil, function() return not gpuAvail() end))
    end
    if full then
      addPause('pause_before_pts250', 0.65)
      addCap('pts250_cap_open', 'sim/custom/switchers/eng/pts250_on_cap', 1, { track = false })
      add(stAct('pts250_test_on', 1.25, function()
        setSw('sim/custom/switchers/eng/pts250_on', 1, 0, false)
        setSw('sim/custom/switchers/eng/pts250_sel', 0, 0, false)
        testsDone = testsDone + 1
      end))
      addSw('pts250_test_off', 'sim/custom/switchers/eng/pts250_on', 0)
      addCap('pts250_cap_close', 'sim/custom/switchers/eng/pts250_on_cap', 0)
      addSw('pts250_mode_norm', 'sim/custom/switchers/eng/pts250_mode', 0)
      add(stSpeech('fe_report_pts250_ok', 0.6, 4.0, function()
        sayCrew('crew', 'engineer', 'fe_pts250_ok', false)
      end))
    end
    -- 1.6 Wait for 27V bus stability & FE electrical report ("Проверены, включены" / "Checked, turned on")
    add(stWait('wait_bus27', 8.0, WARN_LOW_BAT, function()
      return (get('sim/custom/elec/bus27_volt_left', 0) or 0) > 22
         and (get('sim/custom/elec/bus27_volt_right', 0) or 0) > 22
    end))
    if full then
      add(stSpeech('fe_report_elec_on', 1.2, 5.5, function()
        sayCrew('chklist', 'nav', 'elektro_system', false)
        sayCrew('chklist', 'eng', 'chk_on', false)
      end))
    else
      add(stAct('fe_report_elec_quick', 0.05, function()
        sayCrew('chklist', 'eng', 'chk_on', false)
      end, 0.02))
    end
    return q
  end
  local function buildPhase2()
    local q, add, addSw, addCap, addSel, addPause = makeQueue()
    local full = not skipTests()
    if full then
      add(stHold('lamp_test_apu', 'sim/custom/buttons/lamp_test_apu', 1.35, 1, true, nil, nil, HGAP_FULL))
      add(stHold('lamp_test_fire_panel', 'sim/custom/buttons/lamp_test_fire_panel', 1.35, 1, true, nil, nil, HGAP_FULL))
    end
    addSw('spz_main_on', 'sim/custom/switchers/eng/fire_main_switch', 1)
    addSw('spz_buzzer_on', 'sim/custom/switchers/eng/fire_buzzer', 1)
    addCap('spz_buzzer_cap', 'sim/custom/switchers/eng/fire_buzzer_cap', 0)
    if full then
      add(stHold('spz_ext_test', 'sim/custom/buttons/eng/ext_test', 1.45, 1, true, nil, nil, 0.50))
      add(stHold('spz_smoke_siren_test', 'sim/custom/buttons/eng/smoke_test', 1.60, 1, true, nil, nil, 0.55))
      add(stSpeech('fe_report_spz_ok', 0.6, 4.2, function()
        sayCrew('crew', 'engineer', 'fe_spz_ok', false)
      end))
    end
    addPause('pause_to_apu_panel', 0.80)
    addSw('apu_main_on', 'sim/custom/switchers/eng/apu_main_switch', 1)
    addSw('apu_mode_start', 'sim/custom/switchers/eng/apu_start_mode', 1)
    addSw('apu_bleed_neutral', 'sim/custom/switchers/eng/apu_air_bleed', 0, { track = false })
    add(stWait('apu_wait_doors_fuel', 14.0, WARN_APU_FAIL, function()
      if (get('sim/custom/eng/apu_n1', 0) or 0) >= 90 then return true end
      return (get('sim/custom/anim/apu_doors', 0) or 0) > 0.92
         and (get('sim/custom/eng/apu_fuel_p', 0) or 0) > 0.82
    end))
    -- Wait for FE <-> Ground Crew APU start clearance speech before pressing apu_start
    add(stSpeech('apu_ground_clearance', full and 1.2 or 0.5, full and 10.0 or 6.5, nil, function()
      if (get('sim/custom/eng/apu_n1', 0) or 0) < 20 then
        sayCrew('crew', 'engineer', 'start_apu', false)
        sayCrew('crew', 'ground', 'apu_start_ready', false)
      end
    end, function()
      return (get('sim/custom/eng/apu_n1', 0) or 0) >= 90
    end))
    add(stHold('apu_start_btn', 'sim/custom/buttons/eng/apu_start', 2.2, 1, false, function()
      if (get('sim/custom/eng/apu_n1', 0) or 0) >= 90 then
        stepTimer = 10
      end
    end, nil, 0.35))
    add(stWait('apu_wait_rpm', 60.0, WARN_APU_FAIL, function()
      return (get('sim/custom/eng/apu_n1', 0) or 0) >= 92
    end))
    addPause('apu_stabilize', 1.0)
    -- Transfer 115V AC bus from GPU to APU generator one control at a time
    addSw('apu_xfer_gpu_off', 'sim/custom/switchers/eng/gpu_on', 0)
    addSel('volt115_sel_apu', 'sim/custom/switchers/eng/bus115_volt_sel', 3)
    addSw('apu_gen_on', 'sim/custom/switchers/eng/apu_gen_on', 1, {
      after = function(moved)
        if moved then sayCrew('crew', 'engineer', 'fe_apu_on_bus', false) end
      end
    })
    addSw('apu_vu1_chk', 'sim/custom/switchers/eng/bus27_vu1', 1)
    addSw('apu_vu2_chk', 'sim/custom/switchers/eng/bus27_vu2', 1)
    addPause('pause_to_ovhd_avionics', 0.45)
    local ov = { dur = 0.14, quickDur = 0.05 }
    local ovC = { track = false, dur = 0.14, quickDur = 0.05 }
    for _, item in ipairs({
      { 'ovhd_kln_on',        'sim/custom/switchers/ovhd/kln_on',           1 },
      { 'kln_pwr_knob',       'sim/custom/switchers/kln_power_knob',        1, {
        track = false, dur = 0.12, quickDur = 0.04,
        cond = function() return (get('sim/custom/anim/show_gns', 0) or 1) < 0.5 end
      } },
      { 'ovhd_vbe_1_on',      'sim/custom/switchers/ovhd/vbe_1_on',         1 },
      { 'ovhd_vbe_2_on',      'sim/custom/switchers/ovhd/vbe_2_on',         1 },
      { 'ovhd_uvid_on',       'sim/custom/switchers/ovhd/uvid_on',          1 },
      { 'ovhd_pkp_l_on',      'sim/custom/switchers/ovhd/pkp_left_on',      1 },
      { 'ovhd_pkp_l_cap',     'sim/custom/switchers/ovhd/pkp_left_cap',     0, ovC },
      { 'ovhd_pkp_r_on',      'sim/custom/switchers/ovhd/pkp_right_on',     1 },
      { 'ovhd_pkp_r_cap',     'sim/custom/switchers/ovhd/pkp_right_cap',    0, ovC },
      { 'ovhd_mgv_on',        'sim/custom/switchers/ovhd/mgv_contr',        1 },
      { 'ovhd_mgv_cap',       'sim/custom/switchers/ovhd/mgv_contr_cap',    0, ovC },
      { 'ovhd_agr_on',        'sim/custom/switchers/ovhd/agr_on',           1 },
      { 'ovhd_eup_on',        'sim/custom/switchers/ovhd/eup_on',           1 },
      { 'ovhd_bkk_on',        'sim/custom/switchers/ovhd/bkk_on',           1 },
      { 'ovhd_bkk_cap',       'sim/custom/switchers/ovhd/bkk_on_cap',       0, ovC },
      { 'ovhd_bkk_ccap',      'sim/custom/switchers/ovhd/bkk_contr_cap',    0, ovC },
      { 'ovhd_vhf_1_on',      'sim/custom/switchers/ovhd/vhf_1_on',         1 },
      { 'ovhd_vhf_2_on',      'sim/custom/switchers/ovhd/vhf_2_on',         1 },
      { 'ovhd_spu_on',        'sim/custom/switchers/ovhd/spu_on',           1 },
      { 'ovhd_sgs_on',        'sim/custom/switchers/ovhd/sgs_on',           1 },
      { 'ovhd_mars_on',       'sim/custom/switchers/ovhd/mars_on',          1 },
      { 'ovhd_arm406',        'sim/custom/switchers/ovhd/arm406',           1 },
      { 'ovhd_sign_nosmoke',  'sim/custom/switchers/ovhd/sign_nosmoke',     1 },
      { 'ext_nav_lights_on',  'sim/custom/lights/nav_lights_set',           1 },
    }) do
      addSw(item[1], item[2], item[3], item[4] or ov)
    end
    if full then
      addPause('pause_to_lamp_tests', 0.80)
      local lampBtns = {
        { 'lamp_test_engines',    'sim/custom/buttons/lamp_test_engines' },
        { 'lamp_test_hydro',      'sim/custom/buttons/lamp_test_hydro' },
        { 'lamp_test_srd',        'sim/custom/buttons/lamp_test_srd' },
        { 'lamp_test_msrp',       'sim/custom/buttons/lamp_test_msrp' },
        { 'lamp_test_doors',      'sim/custom/buttons/lamp_test_doors' },
        { 'lamp_test_pa56',       'sim/custom/buttons/lamp_test_pa56' },
        { 'lamp_test_upper_gear', 'sim/custom/buttons/lamp_test_upper_gear' },
        { 'lamp_test_eng_up_1',   'sim/custom/buttons/lamp_test_eng_up_1' },
        { 'lamp_test_eng_up_2',   'sim/custom/buttons/lamp_test_eng_up_2' },
      }
      for _, lb in ipairs(lampBtns) do
        add(stHold(lb[1], lb[2], 1.15, 1, true, nil, nil, 0.40))
      end
    end
    addSw('tail_temp_on', 'sim/custom/switchers/eng/tail_temp_signal', 1)
    if full then
      add(stHold('tail_temp_ctrl_1', 'sim/custom/buttons/eng/tail_temp_signal_control_1', 1.20, 1, true, nil, nil, 0.40))
      add(stHold('tail_temp_ctrl_2', 'sim/custom/buttons/eng/tail_temp_signal_control_2', 1.20, 1, true, nil, nil, 0.40))
      add(stSpeech('fe_report_lamps_ok', 0.6, 4.5, function()
        sayCrew('crew', 'engineer', 'fe_lamps_ok', false)
      end))
    end
    if full then
      addPause('pause_to_soi21', 0.65)
      addSw('soi21_arm_test', 'sim/custom/switchers/eng/soi21_on', 1, { track = false })
      add(stHold('soi21_test_btn', 'sim/custom/buttons/eng/soi21_test', 1.45, 1, true, nil, nil, 0.35))
      addSw('soi21_off_after_test', 'sim/custom/switchers/eng/soi21_on', 0)
      add(stSpeech('fe_report_soi21_ok', 0.6, 4.2, function()
        sayCrew('crew', 'engineer', 'fe_soi21_ok', false)
      end))
    end
    addPause('pause_to_eng_gauges', 0.80)
    addSw('eng_gauges_1_on', 'sim/custom/switchers/eng/gauges_on_1', 1)
    addCap('eng_gauges_1_cap', 'sim/custom/switchers/eng/gauges_on_1_cap', 0)
    addSw('eng_gauges_2_on', 'sim/custom/switchers/eng/gauges_on_2', 1)
    addCap('eng_gauges_2_cap', 'sim/custom/switchers/eng/gauges_on_2_cap', 0)
    addSw('eng_gauges_3_on', 'sim/custom/switchers/eng/gauges_on_3', 1, {
      after = function()
        local o1 = get('sim/custom/failures/engn_oil_qty_1', 0) or 30
        local o2 = get('sim/custom/failures/engn_oil_qty_2', 0) or 30
        local o3 = get('sim/custom/failures/engn_oil_qty_3', 0) or 30
        if (o1 > 0 and o1 < 17) or (o2 > 0 and o2 < 17) or (o3 > 0 and o3 < 17) then
          warnCode = WARN_LOW_OIL
        end
      end
    })
    addCap('eng_gauges_3_cap', 'sim/custom/switchers/eng/gauges_on_3_cap', 0)
    if full then
      add(stHold('ut7a_egt_test', 'sim/custom/buttons/eng/control_ut', 1.75, 1, true, nil, nil, 0.55))
      for n = 1, 3 do
        local selDref = 'sim/custom/switchers/eng/vibro_sel_' .. n
        local btnDref = 'sim/custom/buttons/eng/control_vibro_' .. n
        addSw('vibro_sel_on_' .. n, selDref, 1, { track = false, dur = 0.36 })
        add(stHold('vibro_test_' .. n, btnDref, 1.45, 1, true, nil, nil, 0.35))
        addSw('vibro_sel_off_' .. n, selDref, 0, { track = false, dur = 0.34 })
      end
      add(stSpeech('fe_report_vibro_ok', 0.6, 4.5, function()
        sayCrew('crew', 'engineer', 'fe_vibro_ok', false)
      end))
    end
    addPause('pause_to_fuel_panel', 0.85)
    addSw('fuel_buzzer_on', 'sim/custom/switchers/eng/fuel_buzzer', 1)
    addCap('fuel_buzzer_cap', 'sim/custom/switchers/eng/fuel_buzzer_cap', 0)
    addSw('fuel_meter_on', 'sim/custom/switchers/fuel/fuel_meter_on', 1)
    addSw('fuel_meter_mech_on', 'sim/custom/switchers/fuel/fuel_meter_mech_on', 1)
    addSw('fuel_porc_off', 'sim/custom/switchers/fuel/fuel_porc', 0)
    addCap('fuel_porc_cap', 'sim/custom/switchers/fuel/fuel_porc_cap', 0)
    if full then
      -- Strict RLE rule: NEVER press ZERO (Н) and MAX (Р) simultaneously!
      local fuelBtns = {
        { 'fuel_summ_zero',  'sim/custom/buttons/fuel/fuel_meter_summ_zero' },
        { 'fuel_summ_max',   'sim/custom/buttons/fuel/fuel_meter_summ_max' },
        { 'fuel_tank2_zero', 'sim/custom/buttons/fuel/fuel_meter_tank2_zero' },
        { 'fuel_tank2_max',  'sim/custom/buttons/fuel/fuel_meter_tank2_max' },
        { 'fuel_tank3_zero', 'sim/custom/buttons/fuel/fuel_meter_tank3_zero' },
        { 'fuel_tank3_max',  'sim/custom/buttons/fuel/fuel_meter_tank3_max' },
        { 'fuel_tank4_zero', 'sim/custom/buttons/fuel/fuel_meter_tank4_zero' },
        { 'fuel_tank4_max',  'sim/custom/buttons/fuel/fuel_meter_tank4_max' },
      }
      for _, fb in ipairs(fuelBtns) do
        add(stHold(fb[1], fb[2], 1.10, 1, true, nil, nil, 0.48))
      end
      -- Reserve transfer valve test: lift cap -> open valve -> observe lamps -> close valve -> close cap
      addCap('fuel_trans_cap_open', 'sim/custom/switchers/fuel/fuel_trans_cap', 1, { track = false })
      add(stAct('fuel_reserv_trans_open', 1.15, function()
        setSw('sim/custom/switchers/fuel/fuel_trans', 1, 0, false)
        testsDone = testsDone + 1
      end))
      addSw('fuel_reserv_trans_close', 'sim/custom/switchers/fuel/fuel_trans', 0)
      addCap('fuel_trans_cap_close', 'sim/custom/switchers/fuel/fuel_trans_cap', 0)
    end
    -- Fuel AUTO & Tank 1 booster pumps 1..4 ON one switch at a time
    addSw('fuel_flow_on', 'sim/custom/switchers/fuel/fuel_flow_on', 1)
    addCap('fuel_flow_on_cap', 'sim/custom/switchers/fuel/fuel_flow_on_cap', 0)
    addSw('fuel_level_on', 'sim/custom/switchers/fuel/fuel_level', 1)
    addSw('fuel_flow_mode_auto', 'sim/custom/switchers/fuel/fuel_flow_mode', 1)
    addSw('pump_tank1_1_on', 'sim/custom/switchers/fuel/pump_tank1_1', 1)
    addSw('pump_tank1_2_on', 'sim/custom/switchers/fuel/pump_tank1_2', 1)
    addSw('pump_tank1_3_on', 'sim/custom/switchers/fuel/pump_tank1_3', 1)
    addSw('pump_tank1_4_on', 'sim/custom/switchers/fuel/pump_tank1_4', 1)
    if full then
      add(stHold('fuel_reserv_pump_test', 'sim/custom/buttons/eng/reserv_pump_test', 1.35, 1, true, nil, nil, 0.45))
      add(stSpeech('fe_report_fuel_test_ok', 0.6, 4.5, function()
        sayCrew('crew', 'engineer', 'fe_fuel_test_ok', false)
      end))
    end
    addPause('pause_to_srd_panel', 0.80)
    addSw('bleed_eng1_off', 'sim/custom/switchers/airbleed/eng_valve_1', 0)
    addSw('bleed_eng2_off', 'sim/custom/switchers/airbleed/eng_valve_2', 0)
    addSw('bleed_eng3_off', 'sim/custom/switchers/airbleed/eng_valve_3', 0)
    addSw('sard_disable_off', 'sim/custom/switchers/eng/sard_disable', 0)
    addCap('sard_disable_cap', 'sim/custom/switchers/eng/sard_disable_cap', 0)
    addSw('srd_buzzer_on', 'sim/custom/switchers/eng/srd_buzzer', 1)
    addCap('srd_buzzer_cap', 'sim/custom/switchers/eng/srd_buzzer_cap', 0)
    addSel('srd_cabin_650', 'sim/custom/switchers/sard/sard_cabin_press_set', 650)
    addSel('srd_diff_059', 'sim/custom/switchers/sard/sard_diff_set', 0.59)
    if full then
      add(stHold('srd_siren_test', 'sim/custom/buttons/eng/srd_buzzer_test', 1.65, 1, true, nil, nil, 0.50))
      add(stSpeech('fe_report_srd_ok', 0.6, 4.2, function()
        sayCrew('crew', 'engineer', 'fe_srd_ok', false)
      end))
    end
    addPause('pause_to_msrp_water', 0.75)
    addSw('msrp_main_on', 'sim/custom/switchers/eng/msrp_main_switch', 1)
    addSw('msrp_mlp1_on', 'sim/custom/switchers/eng/msrp_mlp_1', 1)
    addSw('msrp_mlp2_on', 'sim/custom/switchers/eng/msrp_mlp_2', 1)
    addSw('water_meter_on', 'sim/custom/switchers/eng/water_meter', 1)
    addSw('water_comp1_on', 'sim/custom/switchers/eng/water_compressor_1', 1)
    addSw('water_comp2_on', 'sim/custom/switchers/eng/water_compressor_2', 1, {
      after = function()
        if full then
          sayCrew('chklist', 'nav', 'msrp_ssos_rv1', false)
          sayCrew('chklist', 'eng', 'on_data_set', false)
        end
      end
    })
    addPause('pause_to_hydro_panel', 0.85)
    addSw('hydro_pump2_on', 'sim/custom/switchers/hydro/pump_2', 1, { track = false })
    addCap('hydro_conn2to1_cap_open', 'sim/custom/switchers/hydro/connect2to1_cap', 1, { track = false })
    addSw('hydro_conn2to1_open', 'sim/custom/switchers/hydro/connect2to1', 1, { track = false })
    add(stWait('hydro_charge_2_1_accum', 55.0, WARN_LOW_HYDRO_QTY,
      function()
        local p1 = get('sim/custom/hydro/gs_press_1', 0) or 0
        local p2 = get('sim/custom/hydro/gs_press_2', 0) or 0
        local p4 = get('sim/custom/hydro/gs_press_4', 0) or 0
        return p2 >= 195 and p1 >= 195 and p4 >= 190
      end,
      function()
        holdControl('sim/custom/buttons/hydro/accum_fill', 1, 0, 0)
      end,
      nil,
      function()
        releaseHeld()
      end
    ))
    addSw('hydro_conn2to1_close', 'sim/custom/switchers/hydro/connect2to1', 0)
    addCap('hydro_conn2to1_cap_close', 'sim/custom/switchers/hydro/connect2to1_cap', 0)
    addSw('hydro_pump2_off', 'sim/custom/switchers/hydro/pump_2', 0)
    addSw('hydro_pump3_on', 'sim/custom/switchers/hydro/pump_3', 1, { track = false })
    add(stWait('hydro_charge_3', 16.0, WARN_LOW_HYDRO_QTY, function()
      return (get('sim/custom/hydro/gs_press_3', 0) or 0) >= 200
    end))
    addSw('hydro_pump3_off', 'sim/custom/switchers/hydro/pump_3', 0)
    if full then
      add(stHold('hydro_qty_test_12', 'sim/custom/buttons/hydro/qty_test_12', 1.35, 1, true, nil, function()
        local q1 = get('sim/custom/hydro/gs_qty_1', 0) or 55
        if q1 > 0 and q1 < 30 then warnCode = WARN_LOW_HYDRO_QTY end
      end, 0.45))
      add(stHold('hydro_qty_test_3', 'sim/custom/buttons/hydro/qty_test_3', 1.35, 1, true, nil, function()
        local q3 = get('sim/custom/hydro/gs_qty_3', 0) or 49
        if q3 > 0 and q3 < 17 then warnCode = WARN_LOW_HYDRO_QTY end
      end, 0.45))
    end
    local ov2j = { dur = 0.12, quickDur = 0.04 }
    local ov2jC = { track = false, dur = 0.10, quickDur = 0.03 }
    for _, item in ipairs({
      { 'p2j_svs_on',        'sim/custom/switchers/ovhd/svs_on',           1 },
      { 'p2j_sau_stu_on',    'sim/custom/switchers/ovhd/sau_stu_on',       1 },
      { 'p2j_sau_stu_cap',   'sim/custom/switchers/ovhd/sau_stu_cap',      0, ov2jC },
      { 'p2j_var_l',         'sim/custom/switchers/ovhd/var_left',         1 },
      { 'p2j_var_r',         'sim/custom/switchers/ovhd/var_right',        1 },
      { 'p2j_auasp_on',      'sim/custom/switchers/ovhd/auasp_on',         1 },
      { 'p2j_tks_1_on',      'sim/custom/switchers/ovhd/tks_on_1',         1 },
      { 'p2j_tks_2_on',      'sim/custom/switchers/ovhd/tks_on_2',         1 },
      { 'p2j_tks_corr_1',    'sim/custom/switchers/ovhd/tks_corr_1',       1 },
      { 'p2j_tks_corr_2',    'sim/custom/switchers/ovhd/tks_corr_2',       1 },
      { 'p2j_ga_main',       'sim/custom/switchers/ovhd/stabil_ga_main',   1 },
      { 'p2j_ga_res',        'sim/custom/switchers/ovhd/stabil_ga_reserv', 1 },
      { 'p2j_curs_np_1',     'sim/custom/switchers/ovhd/curs_np_on_1',     1 },
      { 'p2j_curs_np_2',     'sim/custom/switchers/ovhd/curs_np_on_2',     1 },
      { 'p2j_rsbn_on',       'sim/custom/switchers/ovhd/rsbn_on',          1 },
      { 'p2j_rsbn_recon',    'sim/custom/switchers/ovhd/rsbn_recon',       1 },
      { 'p2j_rv5_1_on',      'sim/custom/switchers/ovhd/rv5_1_on',         1 },
      { 'p2j_rv5_2_on',      'sim/custom/switchers/ovhd/rv5_2_on',         1 },
      { 'p2j_sd75_1_on',     'sim/custom/switchers/ovhd/sd75_1_on',        1 },
      { 'p2j_sd75_2_on',     'sim/custom/switchers/ovhd/sd75_2_on',        1 },
      { 'p2j_diss_on',       'sim/custom/switchers/ovhd/diss_on',          1 },
      { 'p2j_diss_land',     'sim/custom/switchers/ovhd/diss_mode',        1 },
      { 'p2j_nvu_calc',      'sim/custom/switchers/ovhd/nvu_calc_set',     1 },
      { 'p2j_nvu_pwr',       'sim/custom/switchers/console/nvu_power_on',  1 },
    }) do
      addSw(item[1], item[2], item[3], item[4] or ov2j)
    end
    add(stSpeech('fe_report_ph2_ready', full and 1.5 or 0.3, 8.5, function()
      if full then
        sayCrew('chklist', 'nav', 'pressure_hydraulic_systems', false)
        sayCrew('chklist', 'eng', '210', true)
        sayCrew('chklist', 'cop', '120', false)
      end
      sayCrew('chklist', 'eng', 'ready', false)
    end))
    return q
  end
  local function buildPhase3()
    local q, add, addSw, addCap, _, addPause = makeQueue()
    local full = not skipTests()
    -- 3.1 Command ground crew to remove covers (and chocks if parking brake is set) + verify doors closed
    add(stSpeech('ground_covers_and_doors_chk', 0.8, 4.5, function()
      put('sim/custom/anim/engine_caps', 0, 0)
      put('sim/custom/anim/sensors_caps', 0, 0)
      if (get('sim/custom/controll/parking_brake', 0) or 0) >= 0.5 then
        put('sim/custom/anim/gear_blocks', 0, 0)
      end
      local dOpen = (get('sim/custom/anim/pax_door_1', 0) or 0)
                  + (get('sim/custom/anim/pax_door_2', 0) or 0)
                  + (get('sim/custom/anim/pax_door_3', 0) or 0)
                  + (get('sim/custom/anim/cargo_1', 0) or 0)
                  + (get('sim/custom/anim/cargo_2', 0) or 0)
      if dOpen > 0.05 then
        warnCode = WARN_DOORS_OPEN
        sayCrew('crew', 'ground', 'doors_open', false)
      else
        sayCrew('chklist', 'eng', 'closed_tablo_off', false)
      end
    end))
    -- 3.2 Enable flight control hydraulic boosters (BUSTER 1..3), 9 RA-56 servos, seatbelts & beacon (RLE 3.2.4.3)
    addPause('pause_to_ra56', 0.70)
    addCap('busters_cap_open', 'sim/custom/switchers/console/busters_cap', 1, { track = false, dur = 0.25 })
    for b = 1, 3 do
      addSw('buster_on_' .. b, 'sim/custom/switchers/console/buster_on_' .. b, 1, { dur = 0.30, quickDur = 0.12 })
    end
    addCap('busters_cap_close', 'sim/custom/switchers/console/busters_cap', 0, { track = false, dur = 0.25 })
    for _, axis in ipairs({ 'rud', 'ail', 'elev' }) do
      for i = 1, 3 do
        addSw('ra56_' .. axis .. '_' .. i, 'sim/custom/switchers/eng/hydro_ra56_' .. axis .. '_' .. i, 1, {
          dur = 0.36, quickDur = 0.14
        })
      end
    end
    addSw('prestart_sign_belts', 'sim/custom/switchers/ovhd/sign_belts', 1, { dur = 0.25, quickDur = 0.10 })
    addSw('prestart_beacon_on', 'sim/custom/lights/strobe_set', 1, { dur = 0.25, quickDur = 0.10 })
    if full then
      add(stSpeech('fe_report_ra56_on', 0.8, 4.5, function()
        sayCrew('chklist', 'nav', 'booster', false)
        sayCrew('chklist', 'eng', 'turned_on_2', true)
      end))
    end
    -- 3.3 Fuel fire valves 1..3 open & Tank 1..4 fuel pumps ON one switch at a time
    addPause('pause_to_fuel_pumps', 0.85)
    for v = 1, 3 do
      addSw('fire_valve_' .. v .. '_open', 'sim/custom/switchers/fuel/fire_valve_' .. v, 1)
      addCap('fire_valve_' .. v .. '_cap', 'sim/custom/switchers/fuel/fire_valve_' .. v .. '_cap', 0)
    end
    for p = 1, 4 do
      addSw('prestart_pump_t1_' .. p, 'sim/custom/switchers/fuel/pump_tank1_' .. p, 1, { dur = 0.36 })
    end
    addSw('prestart_pump_t2_l', 'sim/custom/switchers/fuel/pump_tank2_left', 1, { dur = 0.38 })
    addSw('prestart_pump_t2_r', 'sim/custom/switchers/fuel/pump_tank2_right', 1, { dur = 0.38 })
    addSw('prestart_pump_t3_l', 'sim/custom/switchers/fuel/pump_tank3_left', 1, { dur = 0.38 })
    addSw('prestart_pump_t3_r', 'sim/custom/switchers/fuel/pump_tank3_right', 1, { dur = 0.38 })
    addSw('prestart_pump_t4', 'sim/custom/switchers/fuel/pump_tank4', 1, {
      dur = 0.38,
      cond = function() return (get('sim/flightmodel/weight/m_fuel', 1) or 0) > 100 end
    })
    if full then
      add(stAct('fuel_pumps_manual_chk', 1.15, function()
        setSw('sim/custom/switchers/fuel/fuel_flow_mode', 0, 0, false)
        testsDone = testsDone + 1
      end))
    end
    addSw('prestart_fuel_flow_on', 'sim/custom/switchers/fuel/fuel_flow_on', 1)
    addSw('prestart_fuel_level_on', 'sim/custom/switchers/fuel/fuel_level', 1)
    addSw('prestart_fuel_mode_auto', 'sim/custom/switchers/fuel/fuel_flow_mode', 1)
    -- FE calls out fuel pumps ON, AUTO, and total fuel on board in tonnes ("На борту X Y тонн")
    add(stSpeech('fe_report_fuel_on_board', full and 1.2 or 0.3, 6.5, function()
      sayCrew('chklist', 'eng', 'pumps_on', false)
      sayCrew('chklist', 'eng', 'auto', false)
      if full then
        local fuelKg = get('sim/flightmodel/weight/m_fuel_total', 0) or 0
        if fuelKg > 100 then
          sayFuelTonnes(fuelKg / 1000.0)
        end
      end
    end))
    -- 3.4 Pre-start scan of gauges, MSRP, SPZ, generators OFF, bleeds OFF & throttles at idle
    addSw('chk_gauges_1', 'sim/custom/switchers/eng/gauges_on_1', 1)
    addSw('chk_gauges_2', 'sim/custom/switchers/eng/gauges_on_2', 1)
    addSw('chk_gauges_3', 'sim/custom/switchers/eng/gauges_on_3', 1)
    addSw('chk_msrp_main', 'sim/custom/switchers/eng/msrp_main_switch', 1)
    addSw('chk_msrp_mlp1', 'sim/custom/switchers/eng/msrp_mlp_1', 1)
    addSw('chk_msrp_mlp2', 'sim/custom/switchers/eng/msrp_mlp_2', 1)
    addSw('chk_fire_main', 'sim/custom/switchers/eng/fire_main_switch', 1)
    addSw('chk_gen_1_off', 'sim/custom/switchers/eng/gen_1_on', 0)
    addSw('chk_gen_2_off', 'sim/custom/switchers/eng/gen_2_on', 0)
    addSw('chk_gen_3_off', 'sim/custom/switchers/eng/gen_3_on', 0)
    addSw('chk_bleed_1_off', 'sim/custom/switchers/airbleed/eng_valve_1', 0)
    addSw('chk_bleed_2_off', 'sim/custom/switchers/airbleed/eng_valve_2', 0)
    addSw('chk_bleed_3_off', 'sim/custom/switchers/airbleed/eng_valve_3', 0, {
      after = function()
        local t1 = get('sim/custom/SC/engine/ENGN_thro_0', 0) or 0
        local t2 = get('sim/custom/SC/engine/ENGN_thro_1', 0) or 0
        local t3 = get('sim/custom/SC/engine/ENGN_thro_2', 0) or 0
        if t1 > 0.1 or t2 > 0.1 or t3 > 0.1 then warnCode = WARN_THROTTLE_IDLE end
      end
    })
    addPause('pause_to_gyros', 0.45)
    for _, item in ipairs({
      { 'gy_pkp_l_on', 'sim/custom/switchers/ovhd/pkp_left_on' },
      { 'gy_pkp_r_on', 'sim/custom/switchers/ovhd/pkp_right_on' },
      { 'gy_mgv_on',   'sim/custom/switchers/ovhd/mgv_contr' },
      { 'gy_agr_on',   'sim/custom/switchers/ovhd/agr_on' },
      { 'gy_eup_on',   'sim/custom/switchers/ovhd/eup_on' },
      { 'gy_bkk_on',   'sim/custom/switchers/ovhd/bkk_on' },
    }) do
      addSw(item[1], item[2], 1)
    end
    add(stWait('gyro_ready_3min', 200.0, WARN_OK, function() return skipTests() or gyroAge >= GYRO_READY_S end))
    addGyroAlignAndBkkReset(add, addCap, 'gyro', { conditional = false })
    -- 3.4c Heading system TKS-P2 (gyro.lua / bgmk.lua): GA1/GA2 and both BGMK start at random headings.
    local tksSel = { track = false, dur = SEL_FULL, quickDur = SEL_QUICK }
    local function hdgDiff(a, b)
      local d = (a - b) % 360
      if d > 180 then d = d - 360 end
      return abs(d)
    end
    local function mk1() return get('sim/custom/tks/course_mk_1', 0) or 0 end
    local function mk2() return get('sim/custom/tks/course_mk_2', 0) or 0 end
    local function tksHold(name, cond)
      add(stWait(name, 40.0, WARN_OK, cond,
        function() if not cond() then holdControl('sim/custom/buttons/ovhd/tks_corrr_button', 1, 0, 0) end end,
        nil,
        function() releaseHeld() end))
    end
    addPause('pause_to_tks', 0.45)
    add(stAct('tks_lat_set', SEL_FULL, function()
      local lat = get('sim/flightmodel/position/latitude', 45) or 45
      lat = math.floor(lat + 0.5)
      if lat > 90 then lat = 90 elseif lat < -90 then lat = -90 end
      put('sim/custom/rotary/ovhd/tks_lat_set', 0, lat)
    end, SEL_QUICK))
    addSw('tks_mode_mk',   'sim/custom/switchers/ovhd/tks_mode',       0, tksSel)
    addSw('tks_users_osn', 'sim/custom/switchers/ovhd/tks_mode_left',  1, tksSel)
    addSw('tks_corr_osn',  'sim/custom/switchers/ovhd/tks_mode_right', 1, tksSel)
    add(stWait('tks_km5_settle', 30.0, WARN_OK, function()
      return stepTimer >= 2.0 and hdgDiff(mk1(), mk2()) < 1.0
    end))
    tksHold('tks_adjust_ga1', function() return hdgDiff(get('sim/custom/tks/course_ga_1', 0) or 0, mk1()) < 0.3 end)
    addSw('tks_corr_kontr', 'sim/custom/switchers/ovhd/tks_mode_right', 0, tksSel)
    tksHold('tks_adjust_ga2', function() return hdgDiff(get('sim/custom/tks/course_ga_2', 0) or 0, mk1()) < 0.3 end)
    addSw('tks_corr_osn2', 'sim/custom/switchers/ovhd/tks_mode_right', 1, tksSel)
    addSw('tks_mode_gpk', 'sim/custom/switchers/ovhd/tks_mode', 1, tksSel)
    tksHold('tks_adjust_bgmk', function()
      return hdgDiff(get('sim/custom/tks/course_bgmk_1', 0) or 0, mk1()) < 0.3
         and hdgDiff(get('sim/custom/tks/course_bgmk_2', 0) or 0, mk2()) < 0.3
    end)
    addSw('tks_mode_mk2', 'sim/custom/switchers/ovhd/tks_mode', 0, tksSel)
    add(stSpeech('tks_aligned_call', 0.3, 4.0, function() sayCrew('chklist', 'nav', 'tks_aligned', false) end))
    -- 3.4d Crew setup: ARK-15 1/2 to KOMP, RV-5 DH, STAB SETTING from take-off CG, trims to zero (CL #1 item 7), all altimeters to the field QNH
    addPause('pause_to_crew_setup', 0.45)
    addCrewSetup(add, addSw, function(n, d, v) addSw(n, d, v, tksSel) end, 'p3', 'TU_EFB_FE_TO_CG')
    addTrimsZero(add, 'p3')
    add(stAct('p3_altimeters_qnh', SEL_FULL, function()
      setAltimeters(localQnhHpa())
      bgAltStd = false
    end, SEL_QUICK))
    -- 3.5 Open APU air bleed valve for engine starting & announce ready for start
    addPause('pause_before_apu_bleed', 0.70)
    add(stWait('apu_bleed_open', 10.0, WARN_APU_FAIL,
      function()
        return (get('sim/custom/eng/apu_air_doors', 0) or 0) >= 0.95
      end,
      function()
        if (get('sim/custom/eng/apu_n1', 0) or 0) < 90 then
          warnCode = WARN_APU_FAIL
          return
        end
        holdControl('sim/custom/switchers/eng/apu_air_bleed', 1, 0, 0)
      end,
      nil,
      function()
        releaseHeld()
      end
    ))
    add(stSpeech('fe_report_ready_for_start', full and 2.0 or 0.4, full and 20.0 or 5.0, function()
      sayCrew('crew', 'engineer', 'fe_apu_bleed_open', false)
      if full and (zin('TU_EFB_FE_OFF_CL') or 0) < 0.5 then
        put('sim/custom/checklist/side', 0, 0)
        sayCrew('crew', 'cpt', 'checklist', true)
        sayCrew('chklist', 'nav', 'befor_eng_run', false)
        sayCrew('chklist', 'nav', 'plugs_keys_rod', false)
        sayCrew('chklist', 'eng', 'on_board', true)
        sayCrew('chklist', 'nav', 'checklist_completed', true)
        for fk = 2, 6 do put('sim/custom/checklist/fishka_' .. fk, 0, 0) end
      end
      sayCrew('chklist', 'eng', 'ready', true)
    end))
    return q
  end
  local function buildPhase4()
    local q, add, addSw, addCap, addSel, addPause = makeQueue()
    local full = not skipTests()
    -- 4.1 Ensure covers/chocks clear & open engine start panel ONE CONTROL AT A TIME
    add(stAct('start_clear_caps', 0.20, function()
      put('sim/custom/anim/engine_caps', 0, 0)
      put('sim/custom/anim/sensors_caps', 0, 0)
      if (get('sim/custom/controll/parking_brake', 0) or 0) >= 0.5 then
        put('sim/custom/anim/gear_blocks', 0, 0)
      end
    end, 0.08))
    addCap('starter_cap_open', 'sim/custom/switchers/eng/starter_cap', 1, { track = false, dur = 0.42 })
    addSw('starter_master_on', 'sim/custom/switchers/eng/starter_switch', 1, { track = false, dur = 0.45 })
    addSw('starter_mode_start', 'sim/custom/switchers/eng/starter_mode', 1, { track = false, dur = 0.45 })
    -- Wait for FE <-> Ground Crew pre-start clearance ("Проверить перед запуском" -> "От винтов!
    add(stSpeech('start_ground_clearance', full and 1.6 or 0.6, full and 12.0 or 7.5, nil, function()
      local allStopped = (get('sim/flightmodel/engine/ENGN_N2_', 0) or 0) < 10
                     and (get('sim/flightmodel/engine/ENGN_N2_', 1) or 0) < 10
                     and (get('sim/flightmodel/engine/ENGN_N2_', 2) or 0) < 10
      if allStopped then
        sayCrew('crew', 'engineer', 'check_before_start', false)
        local dOpen = (get('sim/custom/anim/pax_door_1', 0) or 0)
                    + (get('sim/custom/anim/pax_door_2', 0) or 0)
                    + (get('sim/custom/anim/pax_door_3', 0) or 0)
                    + (get('sim/custom/anim/cargo_1', 0) or 0)
                    + (get('sim/custom/anim/cargo_2', 0) or 0)
        if dOpen <= 0.05 then
          sayCrew('crew', 'ground', 'eng_start_ready', false)
        end
      end
    end, function()
      return (get('sim/flightmodel/engine/ENGN_N2_', 0) or 0) >= 50
         and (get('sim/flightmodel/engine/ENGN_N2_', 1) or 0) >= 50
         and (get('sim/flightmodel/engine/ENGN_N2_', 2) or 0) >= 50
    end))
    add(stWait('wait_starter_air_press', 40.0, WARN_START_TIMEOUT,
      function()
        local sp = get('sim/custom/start/starter_pressure', 0) or 0
        local at = get('sim/custom/fuel/auto_tanks_turn', 0) or 0
        local p1 = (get('sim/custom/fuel/pump_tank1_1_work', 0) or 0)
                 + (get('sim/custom/fuel/pump_tank1_2_work', 0) or 0)
                 + (get('sim/custom/fuel/pump_tank1_3_work', 0) or 0)
                 + (get('sim/custom/fuel/pump_tank1_4_work', 0) or 0)
        return sp > 3.1 and at > 0 and p1 >= 4
      end,
      function()
        if (get('sim/custom/eng/apu_air_doors', 0) or 0) < 0.95 and (get('sim/custom/eng/apu_n1', 0) or 0) >= 92 then
          holdControl('sim/custom/switchers/eng/apu_air_bleed', 1, 0, 0)
        end
      end,
      function()
        if isHeld('sim/custom/switchers/eng/apu_air_bleed')
           and (get('sim/custom/eng/apu_air_doors', 0) or 0) >= 0.98 then
          releaseOne('sim/custom/switchers/eng/apu_air_bleed', 0)
        end
      end,
      function()
        releaseOne('sim/custom/switchers/eng/apu_air_bleed', 0)
      end
    ))
    -- 4.2 Sequential start: Engine 2 -> Engine 3 -> Engine 1
    for ordIdx, eng in ipairs(engOrder) do
      local idx = eng - 1  -- 0-based X-Plane array index
      -- Wait for starter duct air pressure > 3.1, previous APD cycle clear, and previous callout finished
      add(stWait('wait_air_eng_' .. eng, 35.0, WARN_START_TIMEOUT, function()
        if (get('sim/flightmodel/engine/ENGN_N2_', idx) or 0) >= 50 then return true end
        local sp = get('sim/custom/start/starter_pressure', 0) or 0
        local busy = (get('sim/custom/start/apd_working_1', 0) or 0)
                   + (get('sim/custom/start/apd_working_2', 0) or 0)
                   + (get('sim/custom/start/apd_working_3', 0) or 0)
        return sp > 3.1 and busy == 0 and ((not isCrewBusy()) or stepTimer > 8.0)
      end))
      -- Select engine on start selector & verify cutoff lever closed
      add(stAct('select_eng_' .. eng, 0.55, function()
        if (get('sim/flightmodel/engine/ENGN_N2_', idx) or 0) >= 50 then return end
        setSw('sim/custom/switchers/eng/starter_eng_select', eng, 0, false)
        put('sim/cockpit2/engine/actuators/mixture_ratio', idx, 0)
      end, 0.25))
      -- Press START button for 1.5 s (triggers apd_working_N = 1 -> Felis voice_talk start_N + Ground reply)
      add(stHold('start_btn_eng_' .. eng, 'sim/custom/buttons/eng/starter_start', 1.5, 1, false, function()
        if (get('sim/flightmodel/engine/ENGN_N2_', idx) or 0) >= 50 then
          stepTimer = 10
        end
      end, nil, 0.25))
      -- Monitor spool-up: ensure crew start callout fires, open fuel cutoff lever at N2 >= 20%, wait for stable idle N2 >= 56% & combustion
      local calloutChecked = false
      add(stWait('spool_eng_' .. eng, 70.0, WARN_START_TIMEOUT,
        function()
          local n2 = get('sim/flightmodel/engine/ENGN_N2_', idx) or 0
          local burn = get('sim/flightmodel2/engines/engine_is_burning_fuel', idx) or 0
          return n2 >= 56 and burn > 0.5
        end,
        function()
          calloutChecked = false
        end,
        function()
          if not calloutChecked and stepTimer >= 0.30 then
            calloutChecked = true
            if ordIdx == 1 then
              sayCrew('crew', 'engineer', 'clear_engines', false)
            end
            sayCrew('crew', 'engineer', 'start_' .. eng, false)
            sayCrew('crew', 'ground', 'start_' .. eng, false)
          end
          local n2 = get('sim/flightmodel/engine/ENGN_N2_', idx) or 0
          if n2 >= 20 and (get('sim/cockpit2/engine/actuators/mixture_ratio', idx) or 0) < 0.5 then
            put('sim/cockpit2/engine/actuators/mixture_ratio', idx, 1)
          end
        end,
        function()
          local oat = get('sim/cockpit2/temperature/outside_air_temp_degc', 0) or 15
          local precip = get('sim/weather/precipitation_on_aircraft_ratio', 0) or 0
          if oat <= 5 and precip > 0.05 then
            setSw('sim/custom/switchers/eng/antiice_eng_' .. eng, 1)
          end
        end
      ))
      -- Post-idle parameter stabilization pause before starting the next engine
      add(stAct('stabilize_idle_eng_' .. eng, 2.2, nil, 0.6))
    end
    -- 4.3 All 3 engines running callout ("Двигатели запущены" / "Engines running")
    add(stSpeech('crew_engines_running', full and 1.2 or 0.4, full and 8.0 or 4.5, nil, function()
      sayCrew('crew', 'engineer', 'engines_run', false)
      sayCrew('crew', 'ground', 'engines_run', false)
    end))
    -- 4.4 Close start panel one switch at a time (RLE 8.1.2(5))
    addSw('starter_master_off', 'sim/custom/switchers/eng/starter_switch', 0, { dur = 0.45 })
    addCap('starter_cap_close', 'sim/custom/switchers/eng/starter_cap', 0, { dur = 0.40 })
    addPause('pause_to_generators', 0.80)
    -- 4.5 Check each main generator (-1 ПРОВЕРКА) then connect (+1 ВКЛ) ONE BY ONE (RLE 8.6.2(2)(a))
    for g = 1, 3 do
      local gDref = 'sim/custom/switchers/eng/gen_' .. g .. '_on'
      if full then
        addSel('volt115_sel_gen_' .. g, 'sim/custom/switchers/eng/bus115_volt_sel', g - 1)
        add(stAct('gen_' .. g .. '_check', 1.05, function()
          setSw(gDref, -1, 0, false)
          testsDone = testsDone + 1
        end))
      end
      addSw('gen_' .. g .. '_online', gDref, 1, { dur = 0.50, quickDur = 0.24 })
    end
    -- 4.6 Generators online callout ("Генераторы на сети" -> "Включайте потребителей!") + Full Consumers Power-Up
    add(stSpeech('crew_generators_online', full and 1.5 or 0.4, full and 14.0 or 5.5, nil, function()
      sayCrew('crew', 'engineer', 'generators_on', false)
      sayCrew('crew', 'cpt', 'turn_on_users', false)
      sayCrew('crew', 'cpt', 'engies_go_goodbye', false)
      sayCrew('crew', 'ground', 'good_bye', false)
    end))
    local ov4 = { dur = 0.12, quickDur = 0.04 }
    local ov4C = { track = false, dur = 0.10, quickDur = 0.03 }
    for _, item in ipairs({
      { 'p4_svs_on',        'sim/custom/switchers/ovhd/svs_on',           1 },
      { 'p4_svs_heat',      'sim/custom/switchers/ovhd/svs_heat',         1 },
      { 'p4_pkp_l_on',      'sim/custom/switchers/ovhd/pkp_left_on',      1 },
      { 'p4_pkp_l_cap',     'sim/custom/switchers/ovhd/pkp_left_cap',     0, ov4C },
      { 'p4_pkp_r_on',      'sim/custom/switchers/ovhd/pkp_right_on',     1 },
      { 'p4_pkp_r_cap',     'sim/custom/switchers/ovhd/pkp_right_cap',    0, ov4C },
      { 'p4_mgv_on',        'sim/custom/switchers/ovhd/mgv_contr',        1 },
      { 'p4_mgv_cap',       'sim/custom/switchers/ovhd/mgv_contr_cap',    0, ov4C },
      { 'p4_agr_on',        'sim/custom/switchers/ovhd/agr_on',           1 },
      { 'p4_eup_on',        'sim/custom/switchers/ovhd/eup_on',           1 },
      { 'p4_bkk_on',        'sim/custom/switchers/ovhd/bkk_on',           1 },
      { 'p4_bkk_cap',       'sim/custom/switchers/ovhd/bkk_on_cap',       0, ov4C },
      { 'p4_bkk_ccap',      'sim/custom/switchers/ovhd/bkk_contr_cap',    0, ov4C },
      { 'p4_sau_stu_on',    'sim/custom/switchers/ovhd/sau_stu_on',       1 },
      { 'p4_sau_stu_cap',   'sim/custom/switchers/ovhd/sau_stu_cap',      0, ov4C },
      { 'p4_var_l',         'sim/custom/switchers/ovhd/var_left',         1 },
      { 'p4_var_r',         'sim/custom/switchers/ovhd/var_right',        1 },
      { 'p4_uvid_on',       'sim/custom/switchers/ovhd/uvid_on',          1 },
      { 'p4_auasp_on',      'sim/custom/switchers/ovhd/auasp_on',         1 },
      { 'p4_tks_1_on',      'sim/custom/switchers/ovhd/tks_on_1',         1 },
      { 'p4_tks_2_on',      'sim/custom/switchers/ovhd/tks_on_2',         1 },
      { 'p4_tks_corr_1',    'sim/custom/switchers/ovhd/tks_corr_1',       1 },
      { 'p4_tks_corr_2',    'sim/custom/switchers/ovhd/tks_corr_2',       1 },
      { 'p4_ga_main',       'sim/custom/switchers/ovhd/stabil_ga_main',   1 },
      { 'p4_ga_res',        'sim/custom/switchers/ovhd/stabil_ga_reserv', 1 },
      { 'p4_tcas_on',       'sim/custom/switchers/ovhd/tcas_on',          1 },
      { 'p4_tcas_stby',     'sim/custom/switchers/tcas/tcas_mode',        1, ov4C },
      { 'p4_xpdr_stby',     'sim/custom/switchers/ovhd/transponder_mode', 1, ov4C },
      { 'p4_tra67_on',      'sim/custom/switchers/ovhd/tra_67_on',        1 },
      { 'p4_curs_np_1',     'sim/custom/switchers/ovhd/curs_np_on_1',     1 },
      { 'p4_curs_np_2',     'sim/custom/switchers/ovhd/curs_np_on_2',     1 },
      { 'p4_rsbn_on',       'sim/custom/switchers/ovhd/rsbn_on',          1 },
      { 'p4_rsbn_recon',    'sim/custom/switchers/ovhd/rsbn_recon',       1 },
      { 'p4_rv5_1_on',      'sim/custom/switchers/ovhd/rv5_1_on',         1 },
      { 'p4_rv5_2_on',      'sim/custom/switchers/ovhd/rv5_2_on',         1 },
      { 'p4_micron_1',      'sim/custom/switchers/ovhd/micron_1_on',      1 },
      { 'p4_micron_2',      'sim/custom/switchers/ovhd/micron_2_on',      1 },
      { 'p4_sd75_1_on',     'sim/custom/switchers/ovhd/sd75_1_on',        1 },
      { 'p4_sd75_2_on',     'sim/custom/switchers/ovhd/sd75_2_on',        1 },
      { 'p4_diss_on',       'sim/custom/switchers/ovhd/diss_on',          1 },
      { 'p4_diss_land',     'sim/custom/switchers/ovhd/diss_mode',        1 },
      { 'p4_nvu_calc',      'sim/custom/switchers/ovhd/nvu_calc_set',     1 },
      { 'p4_nvu_pwr',       'sim/custom/switchers/console/nvu_power_on',  1 },
      { 'p4_rls_on',        'sim/custom/switchers/console/rls_on',        1 },
    }) do
      addSw(item[1], item[2], item[3], item[4] or ov4)
    end
    -- 4.7 Disconnect APU generator & close APU bleed valve
    addSw('apu_gen_off_after_start', 'sim/custom/switchers/eng/apu_gen_on', 0)
    addSel('volt115_sel_bus', 'sim/custom/switchers/eng/bus115_volt_sel', 7)
    add(stWait('apu_bleed_close', 10.0, WARN_OK,
      function()
        return (get('sim/custom/eng/apu_air_doors', 0) or 0) <= 0.03
      end,
      function()
        if (get('sim/custom/eng/apu_air_doors', 0) or 0) > 0.03 then
          holdControl('sim/custom/switchers/eng/apu_air_bleed', -1, 0, 0)
        end
      end,
      nil,
      function()
        releaseHeld()
      end
    ))
    -- Top off emergency brake accumulator if < 195 kgf/cm2 using engine-driven GS1
    add(stWait('accum_recheck', 8.0, WARN_OK,
      function()
        return (get('sim/custom/hydro/gs_press_4', 0) or 0) >= 195
      end,
      function()
        if (get('sim/custom/hydro/gs_press_4', 0) or 0) < 195 then
          holdControl('sim/custom/buttons/hydro/accum_fill', 1, 0, 0)
        end
      end,
      nil,
      function()
        releaseHeld()
      end
    ))
    add(stSpeech('fe_bleed_valves_closed', full and 0.8 or 0.2, full and 6.0 or 2.5, function()
      sayCrew('crew', 'engineer', 'valves_closed', false)
    end))
    return q
  end
  local function buildPhase5()
    local q, add, addSw, addCap, _, addPause = makeQueue()
    local full = not skipTests()
    -- 5.1 Verify electrical system online (CL #2 Item 1) — switch by switch
    for b = 1, 4 do addSw('taxi_bat_' .. b, 'sim/custom/switchers/eng/bat' .. b .. '_on', 1) end
    for g = 1, 3 do addSw('taxi_gen_' .. g, 'sim/custom/switchers/eng/gen_' .. g .. '_on', 1) end
    addSw('taxi_vu1', 'sim/custom/switchers/eng/bus27_vu1', 1)
    addSw('taxi_vu2', 'sim/custom/switchers/eng/bus27_vu2', 1)
    addSw('taxi_apu_gen_off', 'sim/custom/switchers/eng/apu_gen_on', 0)
    addSw('taxi_tr36_lr_off', 'sim/custom/switchers/eng/bus36_tr_left_to_right', 0)
    addSw('taxi_tr36_rl_off', 'sim/custom/switchers/eng/bus36_tr_right_to_left', 0)
    -- 5.2 Open engine bleed valves 1..3, PSVP L/R & SKV auto temperature regulators one by one
    addPause('pause_to_skv_bleed', 0.75)
    addSw('taxi_eng_bleed_1', 'sim/custom/switchers/airbleed/eng_valve_1', 1, { dur = 0.45 })
    addSw('taxi_eng_bleed_2', 'sim/custom/switchers/airbleed/eng_valve_2', 1, { dur = 0.45 })
    addSw('taxi_eng_bleed_3', 'sim/custom/switchers/airbleed/eng_valve_3', 1, { dur = 0.45 })
    addSw('taxi_psvp_l_on', 'sim/custom/switchers/airbleed/psvp_left_on', 1)
    addCap('taxi_psvp_l_cap', 'sim/custom/switchers/airbleed/psvp_left_on_cap', 0)
    addSw('taxi_psvp_r_on', 'sim/custom/switchers/airbleed/psvp_right_on', 1)
    addCap('taxi_psvp_r_cap', 'sim/custom/switchers/airbleed/psvp_right_on_cap', 0)
    for _, m in ipairs({ 'cockpit', 'cabin1', 'cabin2', 'left_sys', 'right_sys' }) do
      addSw('skv_mode_' .. m, 'sim/custom/switchers/airbleed/' .. m .. '_mode_set', 1, { dur = 0.30 })
      addSw('skv_temp_' .. m, 'sim/custom/switchers/airbleed/' .. m .. '_temp_set', 20, { track = false, dur = 0.25 })
    end
    -- 5.3 SRD cabin pressure 650 mmHg (or field pressure if < 650), diff 0.59 (CL #2 Item 2)
    add(stAct('taxi_srd_set_650', 0.65, function()
      local fieldMmHg = (get('sim/weather/barometer_sealevel_inhg', 0) or 29.92) * 25.4
      local elevM = get('sim/flightmodel/position/elevation', 0) or 0
      local localMmHg = fieldMmHg - elevM * 0.088
      local srdTarget = localMmHg < 650 and floor(localMmHg + 0.5) or 650
      if srdTarget < 550 then srdTarget = 550 end
      setSw('sim/custom/switchers/sard/sard_cabin_press_set', srdTarget, 0, false)
      setSw('sim/custom/switchers/sard/sard_diff_set', 0.59, 0, false)
    end, 0.25))
    addSw('taxi_sard_disable_off', 'sim/custom/switchers/eng/sard_disable', 0)
    addCap('taxi_sard_disable_cap', 'sim/custom/switchers/eng/sard_disable_cap', 0)
    addSw('taxi_srd_buzzer_on', 'sim/custom/switchers/eng/srd_buzzer', 1)
    addCap('taxi_srd_buzzer_cap', 'sim/custom/switchers/eng/srd_buzzer_cap', 0)
    -- 5.4 Smoothly open left & right SKV pack supply valves (main_valve_L/R ramps at 0.1/s)
    add(stWait('skv_open_packs', 12.0, WARN_OK,
      function()
        local v1 = get('sim/custom/bleed/eng_airvalve_1', 0) or 0
        local v2 = get('sim/custom/bleed/eng_airvalve_2', 0) or 0
        local v3 = get('sim/custom/bleed/eng_airvalve_3', 0) or 0
        local fl = get('sim/custom/bleed/air_usage_L', 0) or 0
        local fr = get('sim/custom/bleed/air_usage_R', 0) or 0
        return v1 > 0.85 and v2 > 0.85 and v3 > 0.85 and ((fl >= 350 and fr >= 350) or (stepTimer >= 10.5 and fl >= 220 and fr >= 220))
      end,
      function()
        holdControl('sim/custom/switchers/airbleed/air_valve_left', 1, 0, 0)
        holdControl('sim/custom/switchers/airbleed/air_valve_right', 1, 0, 0)
      end,
      function()
        if stepTimer >= 10.2 or (get('sim/custom/bleed/air_usage_L', 0) or 0) >= 420 then
          releaseOne('sim/custom/switchers/airbleed/air_valve_left', 0)
        end
        if stepTimer >= 10.2 or (get('sim/custom/bleed/air_usage_R', 0) or 0) >= 420 then
          releaseOne('sim/custom/switchers/airbleed/air_valve_right', 0)
        end
      end,
      function()
        releaseOne('sim/custom/switchers/airbleed/air_valve_left', 0)
        releaseOne('sim/custom/switchers/airbleed/air_valve_right', 0)
      end
    ))
    add(stSpeech('fe_report_press_650', full and 1.0 or 0.3, 6.5, function()
      sayCrew('crew', 'engineer', 'fe_skv_air_on', false)
      sayCrew('chklist', 'eng', 'press_650_set', false)
    end))
    -- 5.4b Lights before taxi (RLE 8.20.2(3)-(4)): logo + EXIT sign on, landing lights switch to TAXI
    addSw('taxi_logo_on', 'sim/custom/lights/tail_light_set', 1, { track = false })
    addSw('taxi_sign_exit', 'sim/custom/switchers/ovhd/sign_exit', 1, { track = false })
    add(stAct('taxi_lights_taxi', SEL_FULL, function()
      setLandingLights(get('sim/custom/lights/landing_ext_set_L', 0) or 0, -1)
      bgLt.retracted, bgLt.apprExt, bgLt.apprLand, bgLt.taxiIn = false, false, false, false
    end, SEL_QUICK))
    -- 5.5 SOI-21 ON, wing/slat anti-ice OFF, galley/lavatory drain heat ON, conditional door/eng anti-ice, RA-56 verify
    addPause('pause_to_antiice_drains', 0.65)
    addSw('taxi_soi21_on', 'sim/custom/switchers/eng/soi21_on', 1)
    addSw('taxi_wing_ice_off', 'sim/custom/switchers/eng/antiice_wing', 0)
    addSw('taxi_slat_ice_off', 'sim/custom/switchers/eng/antiice_slats', 0)
    addSw('taxi_galley_heat', 'sim/custom/switchers/eng/galley_heat', -1)
    addSw('taxi_lav_heat', 'sim/custom/switchers/eng/lavatory_heat', -1)
    addSw('taxi_door_heat_cold', 'sim/custom/switchers/eng/door_heat', 1, {
      cond = function() return (get('sim/cockpit2/temperature/outside_air_temp_degc', 0) or 15) < 0 end
    })
    local function gndIcing()
      local oat = get('sim/cockpit2/temperature/outside_air_temp_degc', 0) or 15
      local precip = get('sim/weather/precipitation_on_aircraft_ratio', 0) or 0
      return oat <= 5 and precip > 0.05
    end
    for e = 1, 3 do
      addSw('taxi_eng_ice_' .. e, 'sim/custom/switchers/eng/antiice_eng_' .. e, 1, {
        cond = gndIcing,
        after = (e == 3) and function(moved)
          if moved then sayCrew('crew', 'engineer', 'fe_antiice_on', false) end
        end or nil,
      })
    end
    for _, axis in ipairs({ 'rud', 'ail', 'elev' }) do
      for i = 1, 3 do
        addSw('taxi_ra56_' .. axis .. '_' .. i, 'sim/custom/switchers/eng/hydro_ra56_' .. axis .. '_' .. i, 1)
      end
    end
    -- Prepare ABSU roll/pitch channels, flight director needles, AT prepare & windshield low heat
    addSw('taxi_absu_roll_ch', 'sim/custom/switchers/console/absu_roll_ch_on', 1, { dur = 0.24, quickDur = 0.08 })
    addSw('taxi_absu_pitch_ch', 'sim/custom/switchers/console/absu_pitch_ch_on', 1, { dur = 0.24, quickDur = 0.08 })
    addSw('taxi_absu_needles', 'sim/custom/switchers/console/absu_needles_on', 1, { dur = 0.24, quickDur = 0.08 })
    -- ABSU director needles NAV
    addSw('taxi_absu_nav', 'sim/custom/switchers/console/absu_nav_on', 1, { dur = 0.24, quickDur = 0.08 })
    addSw('taxi_absu_spd_prep', 'sim/custom/switchers/console/absu_speed_prepare', 1, { dur = 0.24, quickDur = 0.08 })
    addCap('taxi_absu_spd_cap', 'sim/custom/switchers/console/absu_speed_prepare_cap', 0, { track = false, dur = 0.18 })
    addGyroAlignAndBkkReset(add, addCap, 'taxi_gyro', { conditional = true })
    for w = 1, 3 do
      addSw('taxi_win_heat_' .. w, 'sim/custom/switchers/ovhd/window_heat_' .. w, -1, { dur = 0.20, quickDur = 0.08 })
    end
    -- 5.6 Hydro level recheck before taxi (RLE 8.4.2(4))
    if full then
      add(stHold('taxi_hydro_qty_12', 'sim/custom/buttons/hydro/qty_test_12', 1.15, 1, true, nil, nil, 0.40))
      add(stHold('taxi_hydro_qty_3', 'sim/custom/buttons/hydro/qty_test_3', 1.15, 1, true, nil, nil, 0.40))
    end
    add(stSpeech('fe_report_taxi_ready', full and 1.2 or 0.3, 12.0, function()
      if (zin('TU_EFB_FE_OFF_CL') or 0) < 0.5 then
        sayCrew('crew', 'cpt', 'checklist', true)
        sayCrew('chklist', 'nav', 'before_taxiing', false)
        sayCrew('chklist', 'nav', 'srd', false)
        sayCrew('chklist', 'eng', 'press_650_set', true)
        sayCrew('chklist', 'nav', 'deicing', false)
        sayCrew('chklist', 'eng', 'on', true)
        sayCrew('chklist', 'nav', 'checklist_completed', true)
      end
      sayCrew('crew', 'copilot', 'ready_to_taxi', false)
    end))
    return q
  end
  local function buildPhase6()
    local q, add, addSw, addCap, _, addPause = makeQueue()
    -- 6.0 Take-off lights (RLE 8.20.2(4)-(5)): lamps EXTEND, light switch LANDING; retracted at 50 m by the monitor
    add(stAct('to_landing_lights', SEL_FULL, function() setLandingLights(1, 1) end, SEL_QUICK))
    -- Nose-wheel steering 10 deg for take-off
    addCap('to_nw_cap_open', 'sim/custom/switchers/nosewheel_turn_cap', 1, { track = false, dur = 0.20 })
    addSw('to_nw_10deg', 'sim/custom/switchers/nosewheel_turn_sel', 0, { track = false, dur = 0.24, quickDur = 0.08 })
    addCap('to_nw_cap_close', 'sim/custom/switchers/nosewheel_turn_cap', 0, { track = false, dur = 0.20 })
    -- 6.1 Verify wing/slat anti-ice OFF on ground (CL #3-2) & disconnect APU gen/bleed
    addSw('to_wing_ice_off', 'sim/custom/switchers/eng/antiice_wing', 0)
    addSw('to_slat_ice_off', 'sim/custom/switchers/eng/antiice_slats', 0)
    addSw('to_apu_gen_off', 'sim/custom/switchers/eng/apu_gen_on', 0)
    add(stWait('to_apu_bleed_off', 10.0, WARN_OK,
      function()
        return (get('sim/custom/eng/apu_air_doors', 0) or 0) <= 0.03
      end,
      function()
        if (get('sim/custom/eng/apu_air_doors', 0) or 0) > 0.03 then
          holdControl('sim/custom/switchers/eng/apu_air_bleed', -1, 0, 0)
        end
      end,
      nil,
      function()
        releaseOne('sim/custom/switchers/eng/apu_air_bleed', 0)
      end
    ))
    -- 6.2 Press APU STOP & set start_mode = 0 (ХОЛ ПРОКР) if APU is running (RLE 8.2.2(9))
    add(stHold('to_apu_stop_btn', 'sim/custom/buttons/eng/apu_stop', 2.2, 1, false, function()
      if (get('sim/custom/eng/apu_n1', 0) or 0) < 5 then
        stepTimer = 10
      else
        sayCrew('crew', 'engineer', 'fe_apu_stop', false)
      end
    end, nil, 0.30))
    addSw('to_apu_mode_cold', 'sim/custom/switchers/eng/apu_start_mode', 0)
    -- 6.3 CRITICAL RLE 8.2.2(9) WARNING: NEVER switch apu_main_switch OFF until rotor fully stops (RPM < 2%)!
    add(stWait('to_apu_wait_rotor_stop', 75.0, WARN_APU_FAIL, function()
      return (get('sim/custom/eng/apu_n1', 0) or 0) < 2.0
    end))
    -- 6.4 Close APU doors (apu_main_switch = 0) & verify fuel AUTO + pumps one by one (CL #4-9 & CL #5)
    addSw('to_apu_main_off', 'sim/custom/switchers/eng/apu_main_switch', 0, {
      after = function() sayCrew('crew', 'engineer', 'fe_apu_closed', false) end
    })
    addPause('pause_to_fuel_verify', 0.60)
    for p = 1, 4 do addSw('to_pump_t1_' .. p, 'sim/custom/switchers/fuel/pump_tank1_' .. p, 1) end
    addSw('to_pump_t2_l', 'sim/custom/switchers/fuel/pump_tank2_left', 1)
    addSw('to_pump_t2_r', 'sim/custom/switchers/fuel/pump_tank2_right', 1)
    addSw('to_pump_t3_l', 'sim/custom/switchers/fuel/pump_tank3_left', 1)
    addSw('to_pump_t3_r', 'sim/custom/switchers/fuel/pump_tank3_right', 1)
    addSw('to_pump_t4', 'sim/custom/switchers/fuel/pump_tank4', 1, {
      cond = function() return (get('sim/flightmodel/weight/m_fuel', 1) or 0) > 100 end
    })
    addSw('to_fuel_flow_on', 'sim/custom/switchers/fuel/fuel_flow_on', 1)
    addSw('to_fuel_level_on', 'sim/custom/switchers/fuel/fuel_level', 1)
    addSw('to_fuel_mode_auto', 'sim/custom/switchers/fuel/fuel_flow_mode', 1)
    addSw('to_soi21_on', 'sim/custom/switchers/eng/soi21_on', 1)
    for p = 1, 3 do
      addSw('to_pitot_heat_' .. p, 'sim/custom/switchers/ovhd/pitot_heat_' .. p, 1, { dur = 0.20, quickDur = 0.08 })
    end
    addSw('to_tcas_tara', 'sim/custom/switchers/tcas/tcas_mode', 4, { track = false, dur = 0.25, quickDur = 0.10 })
    addSw('to_xpdr_on', 'sim/custom/switchers/ovhd/transponder_mode', 2, { track = false, dur = 0.20, quickDur = 0.08 })
    addGyroAlignAndBkkReset(add, addCap, 'to_gyro', { conditional = true })
    add(stSpeech('fe_report_to_auto', 0.8, 12.0, function()
      sayCrew('crew', 'engineer', 'fe_pitot_on', false)
      if (zin('TU_EFB_FE_OFF_CL') or 0) < 0.5 then
        sayCrew('chklist', 'nav', 'vsu_fuel_sis', false)
      end
      sayCrew('chklist', 'eng', 'auto', true)
      if (zin('TU_EFB_FE_OFF_CL') or 0) < 0.5 then
        sayCrew('chklist', 'nav', 'ready_takeoff', false)
        sayCrew('chklist', 'cpt', 'ready_to_takeoff', false)
        sayCrew('chklist', 'nav', 'checklist_completed', true)
      end
    end))
    return q
  end
  local function buildPhase7()
    local q, add, addSw, _, addSel = makeQueue()
    for p = 1, 4 do addSw('crz_pump_t1_' .. p, 'sim/custom/switchers/fuel/pump_tank1_' .. p, 1) end
    addSw('crz_fuel_flow_on', 'sim/custom/switchers/fuel/fuel_flow_on', 1)
    addSw('crz_fuel_level_on', 'sim/custom/switchers/fuel/fuel_level', 1)
    addSw('crz_fuel_mode_auto', 'sim/custom/switchers/fuel/fuel_flow_mode', 1)
    for e = 1, 3 do addSw('crz_bleed_' .. e, 'sim/custom/switchers/airbleed/eng_valve_' .. e, 1) end
    addSel('crz_srd_diff_059', 'sim/custom/switchers/sard/sard_diff_set', 0.59)
    addSw('crz_soi21_on', 'sim/custom/switchers/eng/soi21_on', 1)
    addSw('crz_apu_main_off', 'sim/custom/switchers/eng/apu_main_switch', 0, {
      cond = function() return (get('sim/custom/eng/apu_n1', 0) or 0) < 2 end
    })
    add(stSpeech('crz_arm_monitors_and_report', 0.6, 6.5, function()
      bgFuelDone5000 = false
      bgIceUserOvrd = false
      bgLowFuelSpoken = false
      bgCabPressSpoken = false
      sayCrew('crew', 'engineer', 'fe_cruise_norm', false)
      local fuelTot = get('sim/flightmodel/weight/m_fuel_total', 0) or 0
      if fuelTot > 100 then
        sayFuelTonnes(fuelTot / 1000.0)
      end
    end))
    return q
  end
  local function buildPhase8()
    local q, add, addSw = makeQueue()
    -- 8.1 Set destination airfield pressure (mmHg) into SRD command instrument (RLE 4.4.7.3, 8.12.2(4))
    add(stAct('descent_srd_press_set', 0.65, function()
      local qnhHpa = zin('TU_EFB_FE_DEST_QNH') or 0
      local destMmHg
      if qnhHpa >= 850 and qnhHpa <= 1080 then
        destMmHg = qnhHpa * 0.750062
      else
        destMmHg = (get('sim/weather/barometer_sealevel_inhg', 0) or 29.92) * 25.4
      end
      if destMmHg < 600 then destMmHg = 600 elseif destMmHg > 800 then destMmHg = 800 end
      setSw('sim/custom/switchers/sard/sard_cabin_press_set', floor(destMmHg + 0.5), 0, false)
    end, 0.25))
    for e = 1, 3 do addSw('desc_bleed_' .. e, 'sim/custom/switchers/airbleed/eng_valve_' .. e, 1) end
    for p = 1, 4 do addSw('desc_pump_t1_' .. p, 'sim/custom/switchers/fuel/pump_tank1_' .. p, 1) end
    -- RLE 8.11.2(2): enable door heating on descent in cold temperatures (OAT <= 5 C)
    addSw('desc_door_heat', 'sim/custom/switchers/eng/door_heat', 1, {
      cond = function() return (get('sim/cockpit2/temperature/outside_air_temp_degc', 0) or 15) <= 5 end
    })
    -- Fuel quantity check & spoken descent checklist report (CL #6)
    add(stSpeech('desc_fuel_report', 0.8, 10.0, function()
      sayCrew('crew', 'cpt', 'approcah', false)
      sayCrew('chklist', 'nav', 'tod', false)
      sayCrew('chklist', 'nav', 'pressure_of_the_airfield', false)
      sayCrew('chklist', 'eng', 'on_data_set', true)
      local fuelTot = get('sim/flightmodel/weight/m_fuel_total', 0) or 0
      if fuelTot > 0 and fuelTot < 2500 then
        warnCode = WARN_LOW_FUEL
        sayCrew('crew', 'engineer', 'fe_low_fuel', false)
      end
      if fuelTot > 100 then
        sayCrew('chklist', 'nav', 'fuel_quantity', true)
        sayFuelTonnes(fuelTot / 1000.0)
      end
    end))
    -- 8.1b Approach setup: STAB SETTING from the landing CG (EFB ZFW CG), RV-5 DH, ARK on
    addCrewSetup(add, addSw, function(n, d, v) addSw(n, d, v, { track = false }) end, 'appr', 'TU_EFB_FE_ZFW_CG')
    -- 8.2 Approach gear & hydro verification (CL #9 Item 3 — only warns if gear handle/legs lowered)
    add(stSpeech('approach_gear_hydro_chk', 0.5, 4.2, function()
      local g1 = get('sim/custom/hydro/gs_press_1', 0) or 0
      local g2 = get('sim/custom/hydro/gs_press_2', 0) or 0
      local g3 = get('sim/custom/hydro/gs_press_3', 0) or 0
      if g1 < 180 or g2 < 180 or g3 < 180 then warnCode = WARN_LOW_HYDRO_QTY end
      local d0 = get('sim/flightmodel2/gear/deploy_ratio', 0) or 0
      local d1 = get('sim/flightmodel2/gear/deploy_ratio', 1) or 0
      local d2 = get('sim/flightmodel2/gear/deploy_ratio', 2) or 0
      if d0 > 0.1 or d1 > 0.1 or d2 > 0.1 then
        local lG = get('sim/custom/lights/gears_green_left_eng', 0) or 0
        local fG = get('sim/custom/lights/gears_green_front_eng', 0) or 0
        local rG = get('sim/custom/lights/gears_green_right_eng', 0) or 0
        if lG < 0.2 or fG < 0.2 or rG < 0.2 then
          warnCode = WARN_GEAR_NOT_GRN
        else
          sayCrew('crew', 'engineer', 'gear_down', false)
        end
      elseif warnCode == WARN_OK then
        sayCrew('crew', 'engineer', 'fe_hydro_norm', false)
      end
    end))
    return q
  end
  local function buildPhase9()
    local q, add, addSw, addCap, _, addPause = makeQueue()
    -- 9.1 Vacate runway cleanup — one switch at a time
    addSw('taxiin_wing_ice_off', 'sim/custom/switchers/eng/antiice_wing', 0)
    addSw('taxiin_slat_ice_off', 'sim/custom/switchers/eng/antiice_slats', 0)
    addSw('taxiin_soi21_off', 'sim/custom/switchers/eng/soi21_on', 0)
    addSw('taxiin_gear_fan_on', 'sim/custom/switchers/eng/gear_fan', 1)
    add(stSpeech('taxiin_cleanup_call', 0.5, 4.0, function()
      sayCrew('crew', 'engineer', 'fe_after_land', false)
    end))
    -- 9.2 Start APU during taxi-in so it is ready on arrival (unless GPU already live)
    local function needApu()
      local gpuOk = (get('sim/custom/anim/gpu_present', 0) or 0) >= 0.5
                and (get('sim/custom/elec/gpu_volt', 0) or 0) > 100
      return (not gpuOk) and (get('sim/custom/eng/apu_n1', 0) or 0) < 90
    end
    addPause('pause_taxiin_apu', 0.65)
    addSw('taxiin_apu_main_on', 'sim/custom/switchers/eng/apu_main_switch', 1, { cond = needApu })
    addSw('taxiin_apu_mode_start', 'sim/custom/switchers/eng/apu_start_mode', 1, { cond = needApu })
    add(stWait('taxi_in_apu_doors', 14.0, WARN_APU_FAIL, function()
      if not needApu() then return true end
      return (get('sim/custom/anim/apu_doors', 0) or 0) > 0.92
         and (get('sim/custom/eng/apu_fuel_p', 0) or 0) > 0.82
    end))
    add(stSpeech('taxi_in_apu_call', 0.5, 4.0, function()
      if needApu() then
        sayCrew('crew', 'engineer', 'start_apu', false)
      end
    end, nil, function() return not needApu() end))
    add(stHold('taxi_in_apu_start', 'sim/custom/buttons/eng/apu_start', 2.2, 1, false, function()
      if not needApu() then stepTimer = 10 end
    end, nil, 0.30))
    add(stWait('taxi_in_apu_rpm', 60.0, WARN_APU_FAIL, function()
      local gpuOk = (get('sim/custom/anim/gpu_present', 0) or 0) >= 0.5
                and (get('sim/custom/elec/gpu_volt', 0) or 0) > 100
      return gpuOk or (get('sim/custom/eng/apu_n1', 0) or 0) >= 92
    end))
    add(stSpeech('taxi_in_apu_ready', 0.5, 4.2, function()
      if (get('sim/custom/eng/apu_n1', 0) or 0) >= 90 then
        sayCrew('crew', 'engineer', 'fe_apu_on_bus', false)
      else
        sayCrew('chklist', 'eng', 'ready', false)
      end
    end))
    return q
  end
  local function buildPhase10()
    local q, add, addSw, addCap, _, addPause = makeQueue()
    -- 10.1 Ensure APU or GPU is live before cutting main generators
    addSw('gate_wing_ice_off', 'sim/custom/switchers/eng/antiice_wing', 0)
    addSw('gate_slat_ice_off', 'sim/custom/switchers/eng/antiice_slats', 0)
    addSw('gate_soi21_off', 'sim/custom/switchers/eng/soi21_on', 0)
    local function needGateApu()
      local gpuOk = (get('sim/custom/anim/gpu_present', 0) or 0) >= 0.5
                and (get('sim/custom/elec/gpu_volt', 0) or 0) > 100
      return (not gpuOk) and (get('sim/custom/eng/apu_n1', 0) or 0) < 90
    end
    addSw('gate_apu_main_on', 'sim/custom/switchers/eng/apu_main_switch', 1, { cond = needGateApu })
    addSw('gate_apu_mode_start', 'sim/custom/switchers/eng/apu_start_mode', 1, { cond = needGateApu })
    add(stWait('gate_apu_doors', 14.0, WARN_APU_FAIL, function()
      if not needGateApu() then return true end
      return (get('sim/custom/anim/apu_doors', 0) or 0) > 0.92
         and (get('sim/custom/eng/apu_fuel_p', 0) or 0) > 0.82
    end))
    add(stHold('gate_apu_start', 'sim/custom/buttons/eng/apu_start', 2.2, 1, false, function()
      if not needGateApu() then stepTimer = 10 end
    end, nil, 0.30))
    add(stWait('gate_apu_rpm', 60.0, WARN_APU_FAIL, function()
      local gpuOk = (get('sim/custom/anim/gpu_present', 0) or 0) >= 0.5
                and (get('sim/custom/elec/gpu_volt', 0) or 0) > 100
      return gpuOk or (get('sim/custom/eng/apu_n1', 0) or 0) >= 92
    end))
    -- 10.2 Engine anti-ice, door/galley/lavatory heats OFF & SKV bleeds/packs OFF — one by one
    addPause('pause_gate_skv_off', 0.65)
    for e = 1, 3 do addSw('gate_eng_ice_off_' .. e, 'sim/custom/switchers/eng/antiice_eng_' .. e, 0) end
    addSw('gate_door_heat_off', 'sim/custom/switchers/eng/door_heat', 0)
    addSw('gate_galley_heat_off', 'sim/custom/switchers/eng/galley_heat', 0)
    addSw('gate_lav_heat_off', 'sim/custom/switchers/eng/lavatory_heat', 0)
    for e = 1, 3 do addSw('gate_bleed_off_' .. e, 'sim/custom/switchers/airbleed/eng_valve_' .. e, 0) end
    addCap('gate_psvp_l_cap_open', 'sim/custom/switchers/airbleed/psvp_left_on_cap', 1, { track = false })
    addSw('gate_psvp_l_off', 'sim/custom/switchers/airbleed/psvp_left_on', 0)
    addCap('gate_psvp_r_cap_open', 'sim/custom/switchers/airbleed/psvp_right_on_cap', 1, { track = false })
    addSw('gate_psvp_r_off', 'sim/custom/switchers/airbleed/psvp_right_on', 0)
    add(stWait('shutdown_skv_packs_off', 11.0, WARN_OK,
      function()
        return (get('sim/custom/bleed/air_usage_L', 0) or 0) < 15
           and (get('sim/custom/bleed/air_usage_R', 0) or 0) < 15
      end,
      function()
        holdControl('sim/custom/switchers/airbleed/air_valve_left', -1, 0, 0)
        holdControl('sim/custom/switchers/airbleed/air_valve_right', -1, 0, 0)
      end,
      nil,
      function()
        releaseOne('sim/custom/switchers/airbleed/air_valve_left', 0)
        releaseOne('sim/custom/switchers/airbleed/air_valve_right', 0)
      end
    ))
    -- 10.3 Transfer AC bus to APU/GPU, disconnect main gens 1..3 one by one & pull fuel cutoff levers 1..3 sequentially
    addPause('pause_gate_elec_xfer', 0.70)
    add(stAct('gate_connect_stby_ac', 0.50, function()
      local gpuOk = (get('sim/custom/anim/gpu_present', 0) or 0) >= 0.5
                and (get('sim/custom/elec/gpu_volt', 0) or 0) > 100
      if gpuOk then
        setSw('sim/custom/switchers/eng/gpu_on', 1)
      elseif (get('sim/custom/eng/apu_n1', 0) or 0) >= 90 then
        setSw('sim/custom/switchers/eng/apu_gen_on', 1)
      end
    end, 0.25))
    for g = 1, 3 do
      addSw('gate_gen_' .. g .. '_off', 'sim/custom/switchers/eng/gen_' .. g .. '_on', 0, { dur = 0.44 })
    end
    add(stSpeech('fe_say_ac_standby', 0.5, 4.2, function()
      sayCrew('crew', 'engineer', 'fe_ac_standby', false)
    end))
    -- Pull stop levers (РОД) for Engines 1, 2, 3 one by one with human spacing
    for e = 1, 3 do
      local idx = e - 1
      add(stAct('cutoff_eng_' .. e, 0.80, function()
        if e == 1 then
          sayCrew('crew', 'engineer', 'fe_eng_cutoff', false)
        end
        put('sim/cockpit2/engine/actuators/mixture_ratio', idx, 0)
      end, 0.35))
    end
    -- 10.4 Wait for spools < 25% N2 before closing fire valves & fuel pumps
    add(stWait('shutdown_wait_spools', 30.0, WARN_OK, function()
      return (get('sim/flightmodel/engine/ENGN_N2_', 0) or 0) < 25
         and (get('sim/flightmodel/engine/ENGN_N2_', 1) or 0) < 25
         and (get('sim/flightmodel/engine/ENGN_N2_', 2) or 0) < 25
    end))
    -- 10.4b Exterior lights at the gate: landing lights OFF/retracted, logo OFF
    add(stAct('gate_landing_lights_off', SEL_FULL, function() setLandingLights(0, 0) end, SEL_QUICK))
    addSw('gate_logo_off', 'sim/custom/lights/tail_light_set', 0, { track = false })
    -- 10.5 Close fire valves, fuel pumps/meters, engine gauges (lift caps first!), RA-56, water, tail temp & MSRP — one by one
    for v = 1, 3 do
      addCap('gate_fire_vlv_cap_' .. v, 'sim/custom/switchers/fuel/fire_valve_' .. v .. '_cap', 1)
      addSw('gate_fire_vlv_off_' .. v, 'sim/custom/switchers/fuel/fire_valve_' .. v, 0, { dur = 0.40 })
    end
    add(stAct('fe_say_valves_closed', 0.20, function()
      sayCrew('crew', 'engineer', 'valves_closed', false)
    end, 0.10))
    for p = 1, 4 do addSw('gate_pump_t1_off_' .. p, 'sim/custom/switchers/fuel/pump_tank1_' .. p, 0, { dur = 0.30 }) end
    addSw('gate_pump_t2l_off', 'sim/custom/switchers/fuel/pump_tank2_left', 0, { dur = 0.30 })
    addSw('gate_pump_t2r_off', 'sim/custom/switchers/fuel/pump_tank2_right', 0, { dur = 0.30 })
    addSw('gate_pump_t3l_off', 'sim/custom/switchers/fuel/pump_tank3_left', 0, { dur = 0.30 })
    addSw('gate_pump_t3r_off', 'sim/custom/switchers/fuel/pump_tank3_right', 0, { dur = 0.30 })
    addSw('gate_pump_t4_off', 'sim/custom/switchers/fuel/pump_tank4', 0, { dur = 0.30 })
    addCap('gate_fuel_flow_cap', 'sim/custom/switchers/fuel/fuel_flow_on_cap', 1)
    addSw('gate_fuel_flow_off', 'sim/custom/switchers/fuel/fuel_flow_on', 0, { dur = 0.34 })
    addSw('gate_fuel_level_off', 'sim/custom/switchers/fuel/fuel_level', 0, { dur = 0.34 })
    addSw('gate_fuel_meter_off', 'sim/custom/switchers/fuel/fuel_meter_on', 0, { dur = 0.34 })
    addSw('gate_fuel_mech_off', 'sim/custom/switchers/fuel/fuel_meter_mech_on', 0, { dur = 0.34 })
    for g = 1, 3 do
      addCap('gate_gauges_cap_' .. g, 'sim/custom/switchers/eng/gauges_on_' .. g .. '_cap', 1, { dur = 0.30 })
      addSw('gate_gauges_off_' .. g, 'sim/custom/switchers/eng/gauges_on_' .. g, 0, { dur = 0.36 })
    end
    for _, axis in ipairs({ 'rud', 'ail', 'elev' }) do
      for i = 1, 3 do
        addSw('gate_ra56_off_' .. axis .. '_' .. i, 'sim/custom/switchers/eng/hydro_ra56_' .. axis .. '_' .. i, 0, { dur = 0.26 })
      end
    end
    addSw('gate_tcas_off', 'sim/custom/switchers/tcas/tcas_mode', 0, { track = false, dur = 0.20 })
    addSw('gate_xpdr_stby', 'sim/custom/switchers/ovhd/transponder_mode', 1, { track = false, dur = 0.18 })
    addSw('gate_rls_off', 'sim/custom/switchers/console/rls_on', 0, { dur = 0.20 })
    for p = 1, 3 do addSw('gate_pitot_off_' .. p, 'sim/custom/switchers/ovhd/pitot_heat_' .. p, 0, { dur = 0.16 }) end
    for w = 1, 3 do addSw('gate_winheat_off_' .. w, 'sim/custom/switchers/ovhd/window_heat_' .. w, 0, { dur = 0.16 }) end
    addSw('gate_absu_roll_off', 'sim/custom/switchers/console/absu_roll_ch_on', 0, { dur = 0.18 })
    addSw('gate_absu_pitch_off', 'sim/custom/switchers/console/absu_pitch_ch_on', 0, { dur = 0.18 })
    addSw('gate_absu_needles_off', 'sim/custom/switchers/console/absu_needles_on', 0, { dur = 0.18 })
    addSw('gate_absu_nav_off', 'sim/custom/switchers/console/absu_nav_on', 0, { dur = 0.18 })
    addCap('gate_absu_spd_cap', 'sim/custom/switchers/console/absu_speed_prepare_cap', 1, { track = false, dur = 0.16 })
    addSw('gate_absu_spd_off', 'sim/custom/switchers/console/absu_speed_prepare', 0, { dur = 0.18 })
    addCap('gate_busters_cap', 'sim/custom/switchers/console/busters_cap', 1, { track = false, dur = 0.18 })
    for b = 1, 3 do addSw('gate_buster_off_' .. b, 'sim/custom/switchers/console/buster_on_' .. b, 0, { dur = 0.18 }) end
    addSw('gate_beacon_off', 'sim/custom/lights/strobe_set', 0, { dur = 0.18 })
    addSw('gate_belts_off', 'sim/custom/switchers/ovhd/sign_belts', 0, { dur = 0.18 })
    addSw('gate_water_c1_off', 'sim/custom/switchers/eng/water_compressor_1', 0, { dur = 0.32 })
    addSw('gate_water_c2_off', 'sim/custom/switchers/eng/water_compressor_2', 0, { dur = 0.32 })
    addSw('gate_water_meter_off', 'sim/custom/switchers/eng/water_meter', 0, { dur = 0.32 })
    addSw('gate_tail_temp_off', 'sim/custom/switchers/eng/tail_temp_signal', 0, { dur = 0.32 })
    addSw('gate_msrp_mlp1_off', 'sim/custom/switchers/eng/msrp_mlp_1', 0, { dur = 0.34 })
    addSw('gate_msrp_mlp2_off', 'sim/custom/switchers/eng/msrp_mlp_2', 0, { dur = 0.34 })
    addSw('gate_msrp_main_off', 'sim/custom/switchers/eng/msrp_main_switch', 0, { dur = 0.38 })
    add(stSpeech('fe_report_gate_off', 0.6, 4.5, function()
      sayCrew('crew', 'engineer', 'fe_eng_stopped', false)
    end))
    return q
  end
  local function buildPhase11()
    local q, add, addSw, addCap, _, addPause = makeQueue()
    -- 11.1 Disconnect APU generator & close APU bleed if open
    addSw('cd_apu_gen_off', 'sim/custom/switchers/eng/apu_gen_on', 0)
    add(stWait('cold_dark_apu_bleed_off', 10.0, WARN_OK,
      function()
        return (get('sim/custom/eng/apu_air_doors', 0) or 0) <= 0.03
      end,
      function()
        if (get('sim/custom/eng/apu_air_doors', 0) or 0) > 0.03 then
          holdControl('sim/custom/switchers/eng/apu_air_bleed', -1, 0, 0)
        end
      end,
      nil,
      function()
        releaseOne('sim/custom/switchers/eng/apu_air_bleed', 0)
      end
    ))
    -- 11.2 Stop APU & strictly wait until rotor stops (RPM < 2%) per RLE 8.2.2(9)
    add(stHold('cold_dark_apu_stop', 'sim/custom/buttons/eng/apu_stop', 2.2, 1, false, function()
      if (get('sim/custom/eng/apu_n1', 0) or 0) < 5 then
        stepTimer = 10
      else
        sayCrew('crew', 'engineer', 'fe_apu_stop', false)
      end
    end, nil, 0.30))
    addSw('cd_apu_mode_cold', 'sim/custom/switchers/eng/apu_start_mode', 0)
    add(stWait('cold_dark_wait_apu_stop', 75.0, WARN_APU_FAIL, function()
      return (get('sim/custom/eng/apu_n1', 0) or 0) < 2.0
    end))
    -- 11.3 Close APU doors, call out APU closed & electrical OFF while intercom still powered, then switch off SPZ, fan, GPU, VUs & BAT 4..1 one by one
    addSw('cd_apu_main_off', 'sim/custom/switchers/eng/apu_main_switch', 0, {
      after = function(moved)
        if moved then sayCrew('crew', 'engineer', 'fe_apu_closed', false) end
      end
    })
    add(stSpeech('fe_report_securing_off', 0.8, 6.5, function()
      sayCrew('chklist', 'nav', 'elektro_system', true)
      sayCrew('chklist', 'eng', 'off', false)
    end))
    addPause('pause_cd_final_bats', 0.50)
    local cdO = { dur = 0.10, quickDur = 0.04 }
    local cdC = { track = false, dur = 0.08, quickDur = 0.03 }
    for _, item in ipairs({
      { 'cd_kln_knob_off', 'sim/custom/switchers/kln_power_knob',        0, cdC },
      { 'cd_kln_off',      'sim/custom/switchers/ovhd/kln_on',           0 },
      { 'cd_tcas_off',     'sim/custom/switchers/ovhd/tcas_on',          0 },
      { 'cd_xpdr_off',     'sim/custom/switchers/ovhd/transponder_mode', 0, cdC },
      { 'cd_tra67_off',    'sim/custom/switchers/ovhd/tra_67_on',        0 },
      { 'cd_vbe_1_off',    'sim/custom/switchers/ovhd/vbe_1_on',         0 },
      { 'cd_vbe_2_off',    'sim/custom/switchers/ovhd/vbe_2_on',         0 },
      { 'cd_rls_off',      'sim/custom/switchers/console/rls_on',        0 },
      { 'cd_nvu_pwr_off',  'sim/custom/switchers/console/nvu_power_on',  0 },
      { 'cd_nvu_calc_off', 'sim/custom/switchers/ovhd/nvu_calc_set',     0 },
      { 'cd_diss_off',     'sim/custom/switchers/ovhd/diss_on',          0 },
      { 'cd_curs_np_1',    'sim/custom/switchers/ovhd/curs_np_on_1',     0 },
      { 'cd_curs_np_2',    'sim/custom/switchers/ovhd/curs_np_on_2',     0 },
      { 'cd_rsbn_off',     'sim/custom/switchers/ovhd/rsbn_on',          0 },
      { 'cd_rsbn_rec_off', 'sim/custom/switchers/ovhd/rsbn_recon',       0 },
      { 'cd_rv5_1_off',    'sim/custom/switchers/ovhd/rv5_1_on',         0 },
      { 'cd_rv5_2_off',    'sim/custom/switchers/ovhd/rv5_2_on',         0 },
      { 'cd_vhf_1_off',    'sim/custom/switchers/ovhd/vhf_1_on',         0 },
      { 'cd_vhf_2_off',    'sim/custom/switchers/ovhd/vhf_2_on',         0 },
      { 'cd_micron_1_off', 'sim/custom/switchers/ovhd/micron_1_on',      0 },
      { 'cd_micron_2_off', 'sim/custom/switchers/ovhd/micron_2_on',      0 },
      { 'cd_spu_off',      'sim/custom/switchers/ovhd/spu_on',           0 },
      { 'cd_sgs_off',      'sim/custom/switchers/ovhd/sgs_on',           0 },
      { 'cd_sd75_1_off',   'sim/custom/switchers/ovhd/sd75_1_on',        0 },
      { 'cd_sd75_2_off',   'sim/custom/switchers/ovhd/sd75_2_on',        0 },
      { 'cd_mars_off',     'sim/custom/switchers/ovhd/mars_on',          0 },
      { 'cd_tks_1_off',    'sim/custom/switchers/ovhd/tks_on_1',         0 },
      { 'cd_tks_2_off',    'sim/custom/switchers/ovhd/tks_on_2',         0 },
      { 'cd_tks_c1_off',   'sim/custom/switchers/ovhd/tks_corr_1',       0 },
      { 'cd_tks_c2_off',   'sim/custom/switchers/ovhd/tks_corr_2',       0 },
      { 'cd_ga_main_off',  'sim/custom/switchers/ovhd/stabil_ga_main',   0 },
      { 'cd_ga_res_off',   'sim/custom/switchers/ovhd/stabil_ga_reserv', 0 },
      { 'cd_pkp_l_cap',    'sim/custom/switchers/ovhd/pkp_left_cap',     1, cdC },
      { 'cd_pkp_l_off',    'sim/custom/switchers/ovhd/pkp_left_on',      0 },
      { 'cd_pkp_r_cap',    'sim/custom/switchers/ovhd/pkp_right_cap',    1, cdC },
      { 'cd_pkp_r_off',    'sim/custom/switchers/ovhd/pkp_right_on',     0 },
      { 'cd_mgv_cap',      'sim/custom/switchers/ovhd/mgv_contr_cap',    1, cdC },
      { 'cd_mgv_off',      'sim/custom/switchers/ovhd/mgv_contr',        0 },
      { 'cd_bkk_cap',      'sim/custom/switchers/ovhd/bkk_on_cap',       1, cdC },
      { 'cd_bkk_off',      'sim/custom/switchers/ovhd/bkk_on',           0 },
      { 'cd_sau_cap',      'sim/custom/switchers/ovhd/sau_stu_cap',      1, cdC },
      { 'cd_sau_off',      'sim/custom/switchers/ovhd/sau_stu_on',       0 },
      { 'cd_agr_off',      'sim/custom/switchers/ovhd/agr_on',           0 },
      { 'cd_eup_off',      'sim/custom/switchers/ovhd/eup_on',           0 },
      { 'cd_var_l_off',    'sim/custom/switchers/ovhd/var_left',         0 },
      { 'cd_var_r_off',    'sim/custom/switchers/ovhd/var_right',        0 },
      { 'cd_uvid_off',     'sim/custom/switchers/ovhd/uvid_on',          0 },
      { 'cd_auasp_off',    'sim/custom/switchers/ovhd/auasp_on',         0 },
      { 'cd_svs_heat_off', 'sim/custom/switchers/ovhd/svs_heat',         0 },
      { 'cd_svs_off',      'sim/custom/switchers/ovhd/svs_on',           0 },
      { 'cd_arm406_off',   'sim/custom/switchers/ovhd/arm406',           0 },
      { 'cd_nosmoke_off',  'sim/custom/switchers/ovhd/sign_nosmoke',     0 },
      { 'cd_nav_lt_off',   'sim/custom/lights/nav_lights_set',           0 },
    }) do
      addSw(item[1], item[2], item[3], item[4] or cdO)
    end
    addSw('cd_fire_main_off', 'sim/custom/switchers/eng/fire_main_switch', 0)
    addSw('cd_gear_fan_off', 'sim/custom/switchers/eng/gear_fan', 0)
    addSw('cd_gpu_off', 'sim/custom/switchers/eng/gpu_on', 0)
    addSw('cd_vu1_off', 'sim/custom/switchers/eng/bus27_vu1', 0)
    addSw('cd_vu2_off', 'sim/custom/switchers/eng/bus27_vu2', 0)
    addSw('cd_bat4_off', 'sim/custom/switchers/eng/bat4_on', 0)
    addSw('cd_bat3_off', 'sim/custom/switchers/eng/bat3_on', 0)
    addSw('cd_bat2_off', 'sim/custom/switchers/eng/bat2_on', 0)
    addSw('cd_bat1_off', 'sim/custom/switchers/eng/bat1_on', 0)
    return q
  end
  local BUILDERS = {
    [1]  = buildPhase1,
    [2]  = buildPhase2,
    [3]  = buildPhase3,
    [4]  = buildPhase4,
    [5]  = buildPhase5,
    [6]  = buildPhase6,
    [7]  = buildPhase7,
    [8]  = buildPhase8,
    [9]  = buildPhase9,
    [10] = buildPhase10,
    [11] = buildPhase11,
  }
  local function isSafelyParked()
    local gs = abs(get('sim/flightmodel/position/groundspeed', 0) or 0)
    local pb = get('sim/custom/controll/parking_brake', 0) or 0
    return gs <= 1.0 and pb >= 0.5
  end
  local function startPhase(pid, customBuilder)
    local b = customBuilder or BUILDERS[pid]
    if not b then return false end
    releaseHeld()
    clearWatch()
    activePhase = pid
    steps = b()
    stepIdx = 1
    stepTimer = 0
    stepEntered = false
    stepReleased = false
    stepLateDone = false
    stepCapPhase = 0
    curStepDur = 0
    warnCode = WARN_OK
    overrideFlag = false
    lastStepName = steps[1] and steps[1].name or ''
    return true
  end
  local function abortActive(keepWarn)
    releaseHeld()
    clearWatch()
    activePhase = 0
    chainQueue = {}
    steps = nil
    stepIdx = 0
    stepTimer = 0
    stepEntered = false
    stepReleased = false
    stepLateDone = false
    stepCapPhase = 0
    curStepDur = 0
    lastStepName = ''
    if not keepWarn then warnCode = WARN_OK end
  end
  local function handleRequest(seq)
    local op = floor((zin('TU_EFB_FE_OP') or 0) + 0.5)
    if op == 0 then
      abortActive(false)
      overrideFlag = false
      ackSeq = seq
      return
    end
    if (zin('TU_autofe_master') or 0) < 0.5 then
      ackSeq = -seq
      return
    end
    if op == 100 then
      chainQueue = { 2, 3, 4 }
      if startPhase(1) then ackSeq = seq else ackSeq = -seq end
      return
    end
    if op == 10 or op == 11 then
      if not isSafelyParked() then
        warnCode = WARN_NOT_PARKED
        ackSeq = -seq
        return
      end
      if op == 11 then
        local engRunning = (get('sim/flightmodel/engine/ENGN_N2_', 0) or 0) > 25
                        or (get('sim/flightmodel/engine/ENGN_N2_', 1) or 0) > 25
                        or (get('sim/flightmodel/engine/ENGN_N2_', 2) or 0) > 25
        if engRunning then
          warnCode = WARN_NOT_PARKED
          ackSeq = -seq
          return
        end
      end
    end
    if BUILDERS[op] then
      chainQueue = {}
      if startPhase(op) then ackSeq = seq else ackSeq = -seq end
      return
    end
    ackSeq = -seq
  end
  -- Continuous Background FE Monitors
  local function tickBackground(dt)
    local n2_1 = get('sim/flightmodel/engine/ENGN_N2_', 0) or 0
    local n2_2 = get('sim/flightmodel/engine/ENGN_N2_', 1) or 0
    local n2_3 = get('sim/flightmodel/engine/ENGN_N2_', 2) or 0
    local anyEng = (n2_1 > 40 or n2_2 > 40 or n2_3 > 40)
    if not anyEng then return end
    local agl = get('sim/flightmodel/position/y_agl', 0) or 0
    local elev = get('sim/flightmodel/position/elevation', 0) or 0
    local iasKt = get('sim/flightmodel/position/indicated_airspeed', 0) or 0
    local gsMs = get('sim/flightmodel/position/groundspeed', 0) or 0
    local airborne = (agl > 15 and gsMs > 25)
    if airborne then
      wasAirborne = true
      bgRolloutDone = false
    end
    if (zin('TU_EFB_FE_OFF_FUEL') or 0) < 0.5 then
      if airborne and elev >= 5000 and not bgFuelDone5000 then
        bgFuelDone5000 = true
        put('sim/custom/switchers/fuel/pump_tank1_1', 0, 1)
        put('sim/custom/switchers/fuel/pump_tank1_2', 0, 1)
        put('sim/custom/switchers/fuel/pump_tank1_3', 0, 1)
        put('sim/custom/switchers/fuel/pump_tank1_4', 0, 1)
        sayCrew('crew', 'engineer', 'fe_tank1_pumps', false)
      end
      local fuelTot = get('sim/flightmodel/weight/m_fuel_total', 0) or 0
      local t1Used = get('sim/custom/lights/small/fuel_tank1_used', 0) or 0
      if (fuelTot > 0 and fuelTot < 2500) or t1Used > 0.5 then
        if warnCode == WARN_OK then warnCode = WARN_LOW_FUEL end
        if not bgLowFuelSpoken then
          bgLowFuelSpoken = true
          sayCrew('crew', 'engineer', 'fe_low_fuel', false)
          if fuelTot > 100 then sayFuelTonnes(fuelTot / 1000.0) end
        end
      else
        bgLowFuelSpoken = false
        if warnCode == WARN_LOW_FUEL then
          warnCode = WARN_OK
        end
      end
    end
    if (zin('TU_EFB_FE_OFF_PRESS') or 0) < 0.5 then
      local cabAltM = (get('sim/cockpit2/pressurization/indicators/cabin_altitude_ft', 0) or 0) * 0.3048
      local diffKg = (get('sim/cockpit2/pressurization/indicators/pressure_diffential_psi', 0) or 0) * 0.0778
      if airborne and (cabAltM > 3300 or diffKg > 0.68) then
        if warnCode == WARN_OK then warnCode = WARN_CABIN_PRESS end
        if not bgCabPressSpoken then
          bgCabPressSpoken = true
          sayCrew('crew', 'engineer', 'fe_cabin_press_warn', false)
        end
      elseif cabAltM < 3100 and diffKg < 0.64 then
        bgCabPressSpoken = false
        if warnCode == WARN_CABIN_PRESS then
          warnCode = WARN_OK
        end
      end
    end
    if (zin('TU_EFB_FE_OFF_ICE') or 0) < 0.5 then
      if bgIceOn and bgIceExp then
        local c1 = get('sim/custom/switchers/eng/antiice_eng_1', 0) or 0
        local cw = get('sim/custom/switchers/eng/antiice_wing', 0) or 0
        local cs = get('sim/custom/switchers/eng/antiice_slats', 0) or 0
        if abs(c1 - bgIceExp.e1) > 0.25 or abs(cw - bgIceExp.w) > 0.25 or abs(cs - bgIceExp.s) > 0.25 then
          bgIceUserOvrd = true
          bgIceOn = false
          bgIceExp = nil
        end
      end
      if airborne and not bgIceUserOvrd then
        local iceDet = (get('sim/custom/antiice/ice_detected', 0) or 0) > 0.5
        local oat = get('sim/cockpit2/temperature/outside_air_temp_degc', 0) or 15
        local precip = get('sim/weather/precipitation_on_aircraft_ratio', 0) or 0
        local icingCond = iceDet or (oat <= 5 and precip > 0.05)
        if icingCond then
          bgIceClearT = 0
          if not bgIceOn then
            put('sim/custom/switchers/eng/antiice_eng_1', 0, 1)
            put('sim/custom/switchers/eng/antiice_eng_2', 0, 1)
            put('sim/custom/switchers/eng/antiice_eng_3', 0, 1)
            put('sim/custom/switchers/eng/antiice_wing', 0, 1)
            put('sim/custom/switchers/eng/antiice_slats', 0, 1)
            bgIceOn = true
            bgIceExp = { e1 = 1, w = 1, s = 1 }
            sayCrew('crew', 'engineer', 'fe_antiice_on', false)
          end
        elseif bgIceOn then
          bgIceClearT = bgIceClearT + dt
          if bgIceClearT >= 20.0 then
            put('sim/custom/switchers/eng/antiice_eng_1', 0, 0)
            put('sim/custom/switchers/eng/antiice_eng_2', 0, 0)
            put('sim/custom/switchers/eng/antiice_eng_3', 0, 0)
            put('sim/custom/switchers/eng/antiice_wing', 0, 0)
            put('sim/custom/switchers/eng/antiice_slats', 0, 0)
            bgIceOn = false
            bgIceExp = nil
            bgIceClearT = 0
            sayCrew('crew', 'engineer', 'fe_antiice_off', false)
          end
        end
      elseif wasAirborne and agl < 2 and iasKt < 97 and not bgRolloutDone then
        local hadIce = (get('sim/custom/switchers/eng/antiice_wing', 0) or 0) > 0.5
                    or (get('sim/custom/switchers/eng/antiice_slats', 0) or 0) > 0.5
        bgRolloutDone = true
        bgIceOn = false
        bgIceExp = nil
        bgIceUserOvrd = false
        put('sim/custom/switchers/eng/antiice_wing', 0, 0)
        put('sim/custom/switchers/eng/antiice_slats', 0, 0)
        put('sim/custom/switchers/eng/soi21_on', 0, 0)
        if hadIce then
          sayCrew('crew', 'engineer', 'fe_antiice_off', false)
        end
      end
    end
    local qnhNow = localQnhHpa()
    local elevFt = elev * 3.28084
    local stdFt = elevFt + (1013.25 - qnhNow) * 27.3
    local vviFpm = get('sim/flightmodel/position/vh_ind_fpm', 0) or 0
    local taFt = zin('TU_EFB_FE_TA_FT') or 0
    local tlFt = zin('TU_EFB_FE_TL_FT') or 0
    if taFt < 1000 then taFt = 6000 end
    if tlFt < 1000 then tlFt = 7000 end
    if airborne and not bgAltStd and vviFpm > 300 and elevFt > taFt then
      setAltimeters(1013.25)
      bgAltStd = true
    elseif airborne and bgAltStd and vviFpm < -300 and stdFt < tlFt then
      setAltimeters(destQnhHpa())
      bgAltStd = false
    elseif not airborne and agl < 2 then
      bgAltStd = false
    end
    local extL = get('sim/custom/lights/landing_ext_set_L', 0) or 0
    local gearDown = (get('sim/flightmodel2/gear/deploy_ratio', 0) or 0) > 0.95
    local flapsL = get('sim/custom/gauges/misc/flap_left_ind', 0) or 0
    if airborne then
      bgLt.taxiIn = false
      bgLt.taxiT = 0
      if not bgLt.retracted and (agl > 50 or iasKt > 216) then
        setLandingLights(0, 0)
        bgLt.retracted = true
      elseif bgLt.retracted and not bgLt.apprExt then
        if gearDown and flapsL > 27 and iasKt < 162 and agl < 3000 then
          bgLt.extT = (bgLt.extT or 0) + dt
          if bgLt.extT >= 2.0 then
            setLandingLights(1, 0)
            bgLt.apprExt = true
          end
        else
          bgLt.extT = 0
        end
      elseif bgLt.apprExt and not bgLt.apprLand and agl < 150 then
        setLandingLights(1, 1)
        bgLt.apprLand = true
      end
      if extL > 0.5 and iasKt > 216 then setLandingLights(0, 0) end
    elseif wasAirborne and agl < 2 and gsMs < 10 and not bgLt.taxiIn then
      bgLt.taxiT = (bgLt.taxiT or 0) + dt
      if bgLt.taxiT >= 2.0 then
        setLandingLights(0, -1)
        -- RLE 8.9.16: end of the landing roll (<= 30 km/h) nose-wheel steering to 63 deg
        put('sim/custom/switchers/nosewheel_turn_cap', 0, 1)
        put('sim/custom/switchers/nosewheel_turn_sel', 0, 1)
        bgLt.taxiIn = true
        bgLt.retracted, bgLt.apprExt, bgLt.apprLand, bgLt.extT = false, false, false, 0
      end
    end
  end
  -- Checklist FE assist (TU_EFB_FE_OFF_CL = 0): answers FE-panel items when Felis' voice checklists (sounds/chk_*.lua) run interactively.
  local clSel, clDone = -1, {}
  local function engRunning(i) return (get('sim/flightmodel/engine/ENGN_N2_', i - 1) or 0) > 50 end
  local function clOn(dref)
    if (get(dref, 0) or 0) < 0.5 then put(dref, 0, 1) end
  end
  local CL_ITEMS = {
    [1] = { [5] = function()
      for k = 1, 4 do clOn('sim/custom/switchers/fuel/pump_tank1_' .. k) end
      clOn('sim/custom/switchers/fuel/pump_tank2_left'); clOn('sim/custom/switchers/fuel/pump_tank2_right')
      clOn('sim/custom/switchers/fuel/pump_tank3_left'); clOn('sim/custom/switchers/fuel/pump_tank3_right')
    end },
    [2] = {
      [1] = function()
        for k = 1, 4 do clOn('sim/custom/switchers/eng/bat' .. k .. '_on') end
        for k = 1, 3 do
          local d = 'sim/custom/switchers/eng/gen_' .. k .. '_on'
          if engRunning(k) and (get(d, 0) or 0) == 0 then put(d, 0, 1) end
        end
      end,
      [2] = function()
        local d = 'sim/custom/switchers/sard/sard_cabin_press_set'
        if abs((get(d, 0) or 0) - 650) > 10 then put(d, 0, 650) end
        for k = 1, 3 do
          if engRunning(k) then clOn('sim/custom/switchers/airbleed/eng_valve_' .. k) end
        end
      end,
    },
    [4] = { [9] = function()
      clOn('sim/custom/switchers/fuel/fuel_level')
      clOn('sim/custom/switchers/fuel/fuel_flow_on')
      clOn('sim/custom/switchers/fuel/fuel_flow_mode')
    end },
  }
  local CL_CARDS = { [1] = { 1, 9, 1 }, [2] = { 11, 10, 1 }, [4] = { 4, 9, 0 } }
  local function tickChecklist()
    local sel = floor((get('sim/custom/checklist/checklist_selected', 0) or 0) + 0.5)
    if sel ~= clSel then clSel = sel; clDone = {} end
    if (zin('TU_EFB_FE_OFF_CL') or 0) >= 0.5 then return end
    local items, cards = CL_ITEMS[sel], CL_CARDS[sel]
    if not items or not cards then return end
    local stage = 0
    for k = 1, cards[2] do
      local v = floor((get('sim/custom/checklist/fishka_' .. (cards[1] + k - 1), 0) or 0) + 0.5)
      if v == cards[3] then stage = k; break end
    end
    local fn = items[stage]
    if fn and not clDone[stage] then
      clDone[stage] = true
      fn()
    end
  end
  local function advanceStep()
    stepIdx = stepIdx + 1
    stepTimer = 0
    stepEntered = false
    stepReleased = false
    stepLateDone = false
    stepCapPhase = 0
    curStepDur = 0
    if not steps or stepIdx > #steps then
      doneMask = bitSet(doneMask, activePhase)
      local finished = activePhase
      releaseHeld()
      clearWatch()
      if #chainQueue > 0 then
        local nextPid = table.remove(chainQueue, 1)
        startPhase(nextPid)
      else
        activePhase = 0
        steps = nil
        stepIdx = 0
        lastStepName = 'done_' .. tostring(finished)
      end
    else
      lastStepName = steps[stepIdx].name or ''
    end
  end
  local function frame(dt)
    dt = tonumber(dt) or (1 / 30)
    if dt <= 0 or dt > 1 then dt = 1 / 30 end
    -- Gyro power age runs whatever Auto FE is doing (the pilot may have switched them on by hand)
    if (get('sim/custom/switchers/ovhd/pkp_left_on', 0) or 0) > 0.5
       and (get('sim/custom/switchers/ovhd/pkp_right_on', 0) or 0) > 0.5
       and (get('sim/custom/switchers/ovhd/mgv_contr', 0) or 0) > 0.5
       and (get('sim/custom/switchers/ovhd/bkk_on', 0) or 0) > 0.5
       and (get('sim/custom/elec/bus36_volt_left', 0) or 0) > 30 then
      gyroAge = gyroAge + dt
    else
      gyroAge = 0
    end
    local seq = floor((zin('TU_EFB_FE_REQ') or 0) + 0.5)
    -- any change is a new request (also a lower number: the L:var restarts at 0 with a new flight while Lua runs on)
    if seq ~= lastSeq then
      lastSeq = seq
      if seq > 0 then handleRequest(seq) end
    end
    local master = (zin('TU_autofe_master') or 0) >= 0.5
    local paused = (zin('TU_autofe_pause') or 0) >= 0.5
    if not master then
      if activePhase > 0 then abortActive(false) end
      publish()
      return
    end
    if paused then
      -- Never leave a momentary button held while paused
      releaseHeld()
      publish()
      return
    end
    if activePhase > 0 and steps and stepIdx >= 1 and stepIdx <= #steps then
      -- Pilot-always-wins check before executing next action
      local ov = checkPilotOverride()
      if ov then
        lastOverrideDref = ov
        overrideFlag = true
        warnCode = WARN_PILOT_OVRD
        abortActive(true)
        publish()
        return
      end
      local s = steps[stepIdx]
      lastStepName = s.name or ''
      if s.kind == 'sw' then
        local capInfo = SWITCH_CAPS[s.dref]
        local nextStep = steps[stepIdx + 1]
        local nextHandlesCap = capInfo and nextStep and nextStep.kind == 'sw' and nextStep.dref == capInfo.cap
        if not stepEntered then
          stepEntered = true
          stepCapPhase = 0
          if s.cond and not s.cond() then
            curStepDur = 0
          else
            local cur = get(s.dref, s.elem) or 0
            local moved = abs(cur - s.val) > 0.02
            if moved and capInfo and (get(capInfo.cap, 0) or 0) < 0.5 then
              -- Lift guard cover first so the toggle never clips through a closed cap
              setSw(capInfo.cap, 1, 0, false)
              stepCapPhase = 1
              curStepDur = skipTests() and CAP_QUICK or CAP_FULL
            else
              setSw(s.dref, s.val, s.elem, s.track)
              if s.after then s.after(moved) end
              if moved then
                curStepDur = skipTests() and (s.quickDur or SW_QUICK) or (s.dur or SW_FULL)
                if capInfo and (not capInfo.shared) and (not nextHandlesCap) and capInfo.closeAt == s.val then
                  stepCapPhase = 2
                end
              else
                curStepDur = skipTests() and SCAN_QUICK or (s.scanDur or SCAN_FULL)
              end
            end
          end
        end
        stepTimer = stepTimer + dt
        if stepTimer >= curStepDur then
          if stepCapPhase == 1 then
            -- Guard cover is now open: flip the switch
            setSw(s.dref, s.val, s.elem, s.track)
            if s.after then s.after(true) end
            stepTimer = 0
            curStepDur = skipTests() and (s.quickDur or SW_QUICK) or (s.dur or SW_FULL)
            if capInfo and (not capInfo.shared) and (not nextHandlesCap) and capInfo.closeAt == s.val then
              stepCapPhase = 2
            else
              stepCapPhase = 0
            end
          elseif stepCapPhase == 2 then
            -- Standalone guarded switch finished flipping to its guarded state: close cover
            setSw(capInfo.cap, 0, 0, s.track)
            stepTimer = 0
            curStepDur = skipTests() and CAP_QUICK or CAP_FULL
            stepCapPhase = 0
          else
            advanceStep()
          end
        end
      elseif s.kind == 'act' then
        if not stepEntered then
          stepEntered = true
          curStepDur = (skipTests() and s.quickDur) and s.quickDur or s.dur
          if s.fn then s.fn() end
        end
        stepTimer = stepTimer + dt
        if stepTimer >= curStepDur then
          advanceStep()
        end
      elseif s.kind == 'hold' then
        if not stepEntered then
          stepEntered = true
          stepReleased = false
          local gap = skipTests() and HGAP_QUICK or (s.gapDur or HGAP_FULL)
          curStepDur = s.dur + gap
          if s.onEnter then s.onEnter() end
          if stepTimer < s.dur then
            holdControl(s.dref, s.val, 0, s.releaseVal)
          else
            stepReleased = true
            curStepDur = stepTimer
          end
        end
        stepTimer = stepTimer + dt
        if (not stepReleased) and stepTimer >= s.dur then
          stepReleased = true
          releaseHeld()
          if s.countTest then testsDone = testsDone + 1 end
          if s.onExit then s.onExit() end
        end
        if stepTimer >= curStepDur then
          if not stepReleased then
            releaseHeld()
            if s.countTest then testsDone = testsDone + 1 end
            if s.onExit then s.onExit() end
          end
          advanceStep()
        end
      elseif s.kind == 'speech' then
        if not stepEntered then
          stepEntered = true
          stepLateDone = false
          if s.skipCond and s.skipCond() then
            advanceStep()
            publish()
            return
          end
          if s.onEnter then s.onEnter() end
          if not s.lateFn then stepLateDone = true end
        end
        stepTimer = stepTimer + dt
        if (not stepLateDone) and stepTimer >= 0.22 then
          stepLateDone = true
          if s.lateFn then s.lateFn() end
        end
        local minW = voEnabled() and s.minWait or 0.12
        local maxW = voEnabled() and s.maxWait or 0.18
        if stepLateDone and stepTimer >= minW and ((not voEnabled()) or (not isCrewBusy()) or stepTimer >= maxW) then
          advanceStep()
        end
      elseif s.kind == 'wait' then
        if not stepEntered then
          stepEntered = true
          if s.onEnter then s.onEnter() end
        end
        if s.onTick then s.onTick(dt) end
        stepTimer = stepTimer + dt
        if s.cond and s.cond() then
          if s.onDone then s.onDone() end
          advanceStep()
        elseif stepTimer >= s.timeout then
          releaseHeld()
          if s.onDone then s.onDone() end
          if s.warnOnTimeout and s.warnOnTimeout ~= WARN_OK then
            warnCode = s.warnOnTimeout
          end
          advanceStep()
        end
      end
    else
      tickBackground(dt)
      tickChecklist()
    end
    publish()
  end
  publish()
  return {
    frame = frame,
    state = function()
      return {
        active = activePhase,
        step = stepIdx,
        stepTotal = steps and #steps or 0,
        stepName = lastStepName,
        doneMask = doneMask,
        warn = warnCode,
        override = overrideFlag,
        overrideDref = lastOverrideDref,
        testsDone = testsDone,
      }
    end
  }
end
