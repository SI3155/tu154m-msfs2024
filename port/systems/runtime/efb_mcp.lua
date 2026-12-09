-- Tu-154M Under-Mounted Compact Airliner MCP (MCP-154) 60 Hz Runtime Controller (GPL-3).
local floor, abs, max, min, deg, asin = math.floor, math.abs, math.max, math.min, math.deg, math.asin
local function clamp(x, lo, hi)
  if x < lo then return lo elseif x > hi then return hi else return x end
end
local function wrap360(x)
  local v = x % 360
  if v < 0 then v = v + 360 end
  return v
end
local function isILS(freq)
  if freq < 10810 or freq > 11195 then return false end
  local tenths = floor(freq / 10 + 0.001) % 10
  return (tenths % 2) == 1
end
-- Exact Felis USI-1 airspeed needle angle (10..350 deg <-> 150..1000 km/h)
local function kmhToAng(kmh)
  if kmh <= 150 then return 0
  elseif kmh >= 1000 then return 350
  else return 10 + (kmh - 150) * 0.4 end
end
local function angToKmh(ang)
  if ang <= 10 then return 150
  else return 150 + (ang - 10) * 2.5 end
end
local function ktToAng(kt) return kmhToAng(kt * 1.852) end
local function angToKt(ang) return angToKmh(ang) / 1.852 end
return function(R)
  local get, put, aget, zin, zout = R.get, R.put, R.aget, R.zin, R.zout
  local M = {
    inited = false,
    lastLoadN = nil,
    alt_sel = 10000,
    spd_kt = 250,
    spd_mach = 0.78,
    is_mach = false,
    vs_fpm = 0,
    vs_active = false,
    vs_pitch_cmd = 0,
    vs_aoa = 0,
    vs_gamma_f = 0,
    vs_gamma_dot = 0,
    alt_arm = false,
    alt_cap = false,
    alt_prev_err = nil,
    cap_max_vs = 1500,
    gs_armed = false,
    lat_arm = 0,
    vert_arm = 0,
    at_arming = false,
    at_arm_t = 0,
    spd_driving = false,
    pitch_arm_until = 0,
    toast_code = 0,
    toast_seq = 0,
    pulses = {},
    sched = {},
    seenStep = {},
    seenBtn = {},
  }
  local STEP_VARS = { 'spd', 'hdg', 'alt', 'vs' }
  local BTN_VARS = { 'at', 'co', 'spd', 'hdg', 'sync', 'nav', 'apr', 'alt', 'vs', 'ap', 'rst' }
  local function toast(code)
    M.toast_code = code
    M.toast_seq = M.toast_seq + 1
  end
  local function pulse(prop, dur)
    put(prop, 0, 1)
    M.pulses[prop] = R.t + (dur or 0.18)
  end
  local function schedule(delay, fn, tag)
    if tag then
      local keep = {}
      for i = 1, #M.sched do
        if M.sched[i].tag ~= tag then keep[#keep + 1] = M.sched[i] end
      end
      M.sched = keep
    end
    M.sched[#M.sched + 1] = { at = R.t + delay, fn = fn, tag = tag }
  end
  local function cancelTag(tag)
    local keep = {}
    for i = 1, #M.sched do
      if M.sched[i].tag ~= tag then keep[#keep + 1] = M.sched[i] end
    end
    M.sched = keep
  end
  local function ensureSvs()
    if get('sim/custom/switchers/ovhd/svs_on') < 0.5 then
      put('sim/custom/switchers/ovhd/svs_on', 0, 1)
    end
  end
  local function activeHdgProp()
    return (get('sim/custom/switchers/ZK_select') >= 0.5)
      and 'sim/custom/gauges/compas/pkp_helper_course_R'
      or 'sim/custom/gauges/compas/pkp_helper_course_L'
  end
  local function activeGyroHdg()
    local prop = (get('sim/custom/switchers/ZK_select') >= 0.5)
      and 'sim/custom/gauges/compas/pkp_gyro_course_R'
      or 'sim/custom/gauges/compas/pkp_gyro_course_L'
    local v = get(prop)
    if abs(v) < 1e-4 then
      local mh = aget('A:PLANE HEADING DEGREES MAGNETIC', 'degrees')
      if mh ~= 0 then v = mh end
    end
    return wrap360(v)
  end
  local function activeAtMarkerProp()
    local useRight = (1 - get('sim/custom/switchers/console/absu_speed_us_right_left')) >= 0.5
    return useRight and 'sim/custom/gauges/speed/ias_yellow_right' or 'sim/custom/gauges/speed/ias_yellow_left'
  end
  local function activeIndAltFt()
    if get('sim/custom/anim/sensors_caps') < 0.5 then
      if get('sim/custom/switchers/ovhd/vbe_1_on') >= 0.5 and get('sim/custom/elec/bus27_volt_left') > 13 then
        return get('sim/custom/gauges/alt/vbe_alt_left') * 3.2808399
      end
      if get('sim/custom/switchers/ovhd/uvid_on') >= 0.5 and get('sim/custom/elec/bus27_volt_left') > 13 and get('sim/custom/elec/bus115_1_volt') > 110
        and not (R.AZS and R.AZS.open.L_r08_c11) then  -- UVID breaker open: its counter is frozen (azs.lua)
        return get('sim/custom/gauges/alt/uvid_feet_counter')
      end
      local vd = get('sim/custom/gauges/alt/vd15_alt_left')
      if abs(vd) > 0.01 then return vd * 3.2808399 end
    end
    return aget('A:INDICATED ALTITUDE', 'feet')
  end
  local function initFlightState()
    local onGnd = aget('A:SIM ON GROUND', 'bool') > 0.5
    local indAlt = activeIndAltFt()
    local iasKt = aget('A:AIRSPEED INDICATED', 'knots')
    if onGnd then
      M.alt_sel = 10000
      M.spd_kt = 250
    else
      M.alt_sel = clamp(floor(indAlt / 100 + 0.5) * 100, 0, 45000)
      M.spd_kt = clamp(floor(iasKt + 0.5), 130, 340)
    end
    M.spd_mach = 0.78
    M.is_mach = false
    M.vs_fpm = 0
    M.vs_active = false
    M.vs_pitch_cmd = 0
    M.vs_aoa = 0
    M.vs_gamma_f = 0
    M.vs_gamma_dot = 0
    M.alt_arm = false
    M.alt_cap = false
    M.alt_prev_err = nil
    M.gs_armed = false
    M.lat_arm = 0
    M.vert_arm = 0
    M.at_arming = false
    M.spd_driving = false
    M.pitch_arm_until = 0
    M.sched = {}
    put('sim/custom/port/mcp_pitch_on', 0, 0)
    put('sim/custom/port/mcp_h_stab_m', 0, -99999)
    put('sim/custom/port/at_mach_on', 0, 0)
  end
  local function engageNavNow()
    put('sim/custom/switchers/console/absu_landing_on', 0, 0)
    put('sim/custom/switchers/console/absu_nav_on', 0, 1)
    put('sim/custom/switchers/console/absu_needles_on', 0, 1)
    local navSel = get('sim/custom/switchers/nav_select')
    -- UNS-1 fitted: the NVU button follows the НВУ/СНС selector (UNS-1 or GNS430); the fixed absu_mode checks that source, so no NVU power-on here
    if get('sim/custom/port/uns_on') >= 0.5 then
      local ok
      if navSel >= 0.5 then
        ok = get('sim/custom/anim/show_gns') >= 0.5 and get('sim/custom/SC/GNS430_flag') < 0.5
          or get('sim/custom/anim/show_gns') < 0.5 and get('sim/custom/kln90/kln_flag') >= 0.5
      else
        ok = get('sim/custom/port/uns_valid') >= 0.5
      end
      if ok then pulse('sim/custom/buttons/console/absu_nvu'); return end
    elseif navSel >= 0.5 then
      if get('sim/custom/nvu/nvu_mode') < 1 then
        put('sim/custom/switchers/console/nvu_power_on', 0, 1)
        put('sim/custom/nvu/nvu_mode', 0, 1)
        schedule(0.05, function() pulse('sim/custom/buttons/console/absu_nvu') end, 'nav_btn')
      else
        pulse('sim/custom/buttons/console/absu_nvu')
      end
      return
    elseif get('sim/custom/nvu/nvu_mode') >= 1 then
      pulse('sim/custom/buttons/console/absu_nvu')
      return
    end
    local f1 = get('sim/cockpit2/radios/actuators/nav1_frequency_hz')
    local f2 = get('sim/cockpit2/radios/actuators/nav2_frequency_hz')
    if get('sim/custom/radio/nav1_cs_flag') == 0 and not isILS(f1) then
      pulse('sim/custom/buttons/console/absu_az1')
    elseif get('sim/custom/radio/nav2_cs_flag') == 0 and not isILS(f2) then
      pulse('sim/custom/buttons/console/absu_az2')
    else
      toast(3)
    end
  end
  local function ensurePitchStab(pitchM)
    if pitchM < 2 then
      put('sim/custom/switchers/console/absu_pitch_ch_on', 0, 1)
      put('sim/custom/switchers/console/absu_needles_on', 0, 1)
      pulse('sim/custom/buttons/console/absu_stab')
      M.pitch_arm_until = R.t + 0.55
      return true
    end
    return false
  end
  local function calcGamma(vsFpm, tasMps)
    return deg(asin(clamp((vsFpm * 0.00508) / tasMps, -0.30, 0.30)))
  end
  local function initVsLoop(livePitch, liveVs)
    local tasMps = max(55, aget('A:AIRSPEED TRUE', 'knots') * 0.514444)
    local gCur = calcGamma(liveVs, tasMps)
    M.vs_aoa = clamp(livePitch - gCur, -4.0, 14.0)
    M.vs_gamma_f = gCur
    M.vs_gamma_dot = 0
    M.vs_pitch_cmd = livePitch
  end
  local function roundVsTarget(fpm)
    local step = (abs(fpm) < 1000) and 50 or 100
    return clamp(floor(fpm / step + 0.5) * step, -6000, 6000)
  end
  local function engageVsNow(startFpm, indAlt, livePitch)
    M.alt_cap = false
    M.h_handoff_until = 0
    put('sim/custom/port/mcp_h_stab_m', 0, -99999)
    put('sim/custom/absu/pitch_sub_mode', 0, 1)
    M.vs_fpm = roundVsTarget(startFpm)
    M.vs_active = true
    initVsLoop(livePitch, aget('A:VERTICAL SPEED', 'feet per minute'))
    if abs(M.alt_sel - indAlt) > 60 then M.alt_arm = true end
  end
  local function applyPreselects(indAlt, liveVs, livePitch)
    local la, va = M.lat_arm, M.vert_arm
    M.lat_arm, M.vert_arm = 0, 0
    if la == 2 then
      pulse('sim/custom/buttons/console/absu_zk')
    elseif la == 3 then
      engageNavNow()
    elseif la == 7 then
      put('sim/custom/switchers/console/absu_landing_on', 0, 1)
      put('sim/custom/switchers/console/absu_nav_on', 0, 1)
      put('sim/custom/switchers/console/absu_needles_on', 0, 1)
      M.gs_armed = true
      schedule(0.05, function() pulse('sim/custom/buttons/console/absu_app') end, 'apr_btn')
    end
    if va == 2 then
      M.vs_active = false
      M.alt_cap = false
      put('sim/custom/port/mcp_pitch_on', 0, 0)
      put('sim/custom/port/mcp_h_stab_m', 0, -99999)
      ensureSvs()
      pulse(M.is_mach and 'sim/custom/buttons/console/absu_stab_m' or 'sim/custom/buttons/console/absu_stab_v')
      if abs(M.alt_sel - indAlt) > 60 then M.alt_arm = true end
    elseif va == 4 then
      M.vs_active = false
      M.alt_cap = false
      put('sim/custom/port/mcp_pitch_on', 0, 0)
      put('sim/custom/port/mcp_h_stab_m', 0, -99999)
      if abs(M.alt_sel - indAlt) > 100 then
        M.alt_arm = true
      else
        M.alt_arm = false
        ensureSvs()
        pulse('sim/custom/buttons/console/absu_stab_h')
      end
    elseif va == 5 then
      engageVsNow(liveVs, indAlt, livePitch)
    end
  end
  local function handleStep(id, delta, apEngaged, pitchSub, indAlt, liveVs, livePitch)
    -- Rotary step application
    if id == 'alt' then
      M.alt_sel = clamp(M.alt_sel + delta * 100, 0, 45000)
      if apEngaged and pitchSub ~= 4 and pitchSub ~= 5 and pitchSub ~= 6 then
        if M.alt_cap and abs(M.alt_sel - indAlt) > 300 then
          M.alt_cap = false
          M.alt_arm = true
          put('sim/custom/port/mcp_pitch_on', 0, 0)
        elseif abs(M.alt_sel - indAlt) > 50 then
          M.alt_arm = true
        end
      end
    elseif id == 'spd' then
      if M.is_mach then
        M.spd_mach = clamp(floor((M.spd_mach + delta * 0.01) * 100 + 0.5) / 100, 0.40, 0.88)
        M.spd_driving = true
      else
        M.spd_kt = clamp(M.spd_kt + delta, 110, 350)
        M.spd_driving = true
      end
    elseif id == 'hdg' then
      local prop = activeHdgProp()
      local cur = floor(get(prop) + 0.5)
      local nxt = wrap360(cur + delta)
      put(prop, 0, nxt)
      if prop == 'sim/custom/gauges/compas/pkp_helper_course_R' then
        put('sim/custom/gauges/compas/pkp_helper_course_L', 0, nxt)
      end
    elseif id == 'vs' then
      if apEngaged and not M.vs_active and (pitchSub == 1 or pitchSub == 2 or pitchSub == 3 or pitchSub == 4) then
        local base = (pitchSub == 4) and 0 or liveVs
        engageVsNow(base, indAlt, livePitch)
      end
      local dir = (delta > 0) and 1 or -1
      for _ = 1, abs(delta) do
        local a = abs(M.vs_fpm)
        local towardZero = (M.vs_fpm > 0 and dir < 0) or (M.vs_fpm < 0 and dir > 0)
        local unit = (a < 1000 or (a == 1000 and towardZero)) and 50 or 100
        M.vs_fpm = clamp(floor((M.vs_fpm + dir * unit) / 50 + 0.5) * 50, -6000, 6000)
      end
    end
  end
  local function handleBtn(id, rollM, pitchM, rollSub, pitchSub, stuM, indAlt, liveVs, livePitch, iasKt, mach)
    local apEngaged = (rollM == 2 or pitchM == 2)
    if id == 'at' then
      if stuM >= 3 then
        M.at_arming = false
        M.spd_driving = false
        put('sim/custom/switchers/console/absu_speed_change', 0, 0)
        pulse('sim/custom/buttons/console/absu_stab_speed')
      elseif M.at_arming then
        M.at_arming = false
        put('sim/custom/switchers/console/absu_speed_prepare', 0, 0)
      else
        if M.is_mach and mach > 0.32 and iasKt > 100 then
          M.spd_kt = clamp(floor(M.spd_mach * (iasKt / mach) + 0.5), 110, 350)
        end
        if M.spd_kt < 120 then M.spd_kt = clamp(floor(max(iasKt, 140) + 0.5), 130, 340) end
        put('sim/custom/switchers/console/absu_speed_off', 0, 0)
        put('sim/custom/switchers/console/absu_speed_prepare_cap', 0, 1)
        put('sim/custom/switchers/console/absu_speed_prepare', 0, 1)
        M.at_arming = true
        M.at_arm_t = R.t
      end
    elseif id == 'co' then
      M.is_mach = not M.is_mach
      if M.is_mach then
        if mach > 0.32 and iasKt > 100 then
          M.spd_mach = clamp(floor(M.spd_kt * (mach / iasKt) * 100 + 0.5) / 100, 0.40, 0.88)
        else
          M.spd_mach = clamp(floor((M.spd_kt / 320 * 0.78) * 100 + 0.5) / 100, 0.40, 0.88)
        end
      else
        if mach > 0.32 and iasKt > 100 then
          M.spd_kt = clamp(floor(M.spd_mach * (iasKt / mach) + 0.5), 110, 350)
        else
          M.spd_kt = clamp(floor(M.spd_mach / 0.78 * 320 + 0.5), 110, 350)
        end
      end
      if stuM == 3 then M.spd_driving = true end
      if apEngaged and (pitchSub == 2 or pitchSub == 3) then
        ensureSvs()
        pulse(M.is_mach and 'sim/custom/buttons/console/absu_stab_m' or 'sim/custom/buttons/console/absu_stab_v')
      end
    elseif id == 'sync' then
      local hdg = wrap360(floor(activeGyroHdg() + 0.5))
      local prop = activeHdgProp()
      put(prop, 0, hdg)
      if prop == 'sim/custom/gauges/compas/pkp_helper_course_R' then
        put('sim/custom/gauges/compas/pkp_helper_course_L', 0, hdg)
      end
      toast(2)
    elseif id == 'ap' then
      if apEngaged then
        cancelTag('ap_stab')
        cancelTag('ap_check')
        cancelTag('vert_btn')
        M.pitch_arm_until = 0
        if rollM == 2 then put('sim/custom/absu/roll_main_mode', 0, 1) end
        if pitchM == 2 then put('sim/custom/absu/pitch_main_mode', 0, 1) end
        M.vs_active = false
        M.alt_arm = false
        M.alt_cap = false
        M.gs_armed = false
        put('sim/custom/port/mcp_pitch_on', 0, 0)
        put('sim/custom/port/mcp_h_stab_m', 0, -99999)
      else
        if get('sim/custom/switchers/ovhd/sau_stu_on') < 0.5 then
          put('sim/custom/switchers/ovhd/sau_stu_cap', 0, 1)
          put('sim/custom/switchers/ovhd/sau_stu_on', 0, 1)
        end
        put('sim/custom/switchers/console/absu_roll_ch_on', 0, 1)
        put('sim/custom/switchers/console/absu_pitch_ch_on', 0, 1)
        put('sim/custom/switchers/console/absu_needles_on', 0, 1)
        schedule(0.06, function()
          pulse('sim/custom/buttons/console/absu_stab')
        end, 'ap_stab')
        schedule(0.28, function()
          local rm = get('sim/custom/absu/roll_main_mode')
          local pm = get('sim/custom/absu/pitch_main_mode')
          if rm < 2 and pm < 2 then
            local ahzFlags = (get('sim/custom/gauges/ahz/ahz_flag_L') or 0)
                           + (get('sim/custom/gauges/ahz/ahz_flag_R') or 0)
                           + (get('sim/custom/gyro/mgv_contr_flag') or 0)
            if ahzFlags >= 2 then
              toast(7)
            elseif abs(get('sim/custom/SC/yoke_roll_ratio') or 0) > 0.22 or abs(get('sim/custom/SC/yoke_pitch_ratio') or 0) > 0.22 then
              toast(8)
            else
              toast(1)
            end
          else
            applyPreselects(
              activeIndAltFt(),
              aget('A:VERTICAL SPEED', 'feet per minute'),
              -aget('A:PLANE PITCH DEGREES', 'degrees')
            )
          end
        end, 'ap_check')
      end
    elseif id == 'hdg' then
      if not apEngaged then
        M.lat_arm = (M.lat_arm == 2) and 0 or 2
        if M.lat_arm ~= 7 then M.gs_armed = false end
      elseif rollSub == 2 then
        put('sim/custom/absu/roll_sub_mode', 0, 1)
        M.gs_armed = false
      else
        M.gs_armed = false
        cancelTag('apr_btn')
        pulse('sim/custom/buttons/console/absu_zk')
      end
    elseif id == 'nav' then
      if not apEngaged then
        M.lat_arm = (M.lat_arm == 3) and 0 or 3
        M.gs_armed = false
        if M.lat_arm == 3 then
          put('sim/custom/switchers/console/absu_landing_on', 0, 0)
          put('sim/custom/switchers/console/absu_nav_on', 0, 1)
          put('sim/custom/switchers/console/absu_needles_on', 0, 1)
        end
      elseif rollSub == 3 or rollSub == 4 or rollSub == 5 then
        put('sim/custom/absu/roll_sub_mode', 0, 1)
      else
        M.gs_armed = false
        cancelTag('apr_btn')
        engageNavNow()
      end
    elseif id == 'apr' then
      if not apEngaged then
        M.lat_arm = (M.lat_arm == 7) and 0 or 7
        M.gs_armed = (M.lat_arm == 7)
        if M.gs_armed then
          put('sim/custom/switchers/console/absu_landing_on', 0, 1)
          put('sim/custom/switchers/console/absu_nav_on', 0, 1)
          put('sim/custom/switchers/console/absu_needles_on', 0, 1)
        end
      elseif rollSub == 6 or rollSub == 10 or pitchSub == 5 or pitchSub == 10 or M.gs_armed then
        M.gs_armed = false
        cancelTag('apr_btn')
        pulse('sim/custom/buttons/console/absu_reset')
      else
        put('sim/custom/switchers/console/absu_landing_on', 0, 1)
        put('sim/custom/switchers/console/absu_nav_on', 0, 1)
        put('sim/custom/switchers/console/absu_needles_on', 0, 1)
        M.gs_armed = true
        schedule(0.05, function() pulse('sim/custom/buttons/console/absu_app') end, 'apr_btn')
      end
    elseif id == 'spd' then
      if stuM >= 3 or M.at_arming then
        if apEngaged and (pitchSub == 2 or pitchSub == 3) then
          put('sim/custom/absu/pitch_sub_mode', 0, 1)
        end
        M.spd_driving = true
      elseif not apEngaged then
        M.vert_arm = (M.vert_arm == 2) and 0 or 2
      elseif pitchSub == 2 or pitchSub == 3 then
        put('sim/custom/absu/pitch_sub_mode', 0, 1)
      else
        M.vs_active = false
        M.alt_cap = false
        M.h_handoff_until = 0
        put('sim/custom/port/mcp_pitch_on', 0, 0)
        put('sim/custom/port/mcp_h_stab_m', 0, -99999)
        ensureSvs()
        local btnProp = M.is_mach and 'sim/custom/buttons/console/absu_stab_m' or 'sim/custom/buttons/console/absu_stab_v'
        if ensurePitchStab(pitchM) then
          schedule(0.12, function() pulse(btnProp) end, 'vert_btn')
        else
          pulse(btnProp)
        end
        if abs(M.alt_sel - indAlt) > 60 then M.alt_arm = true end
      end
    elseif id == 'vs' then
      if not apEngaged then
        M.vert_arm = (M.vert_arm == 5) and 0 or 5
      elseif M.vs_active then
        M.vs_active = false
        M.pitch_arm_until = 0
        M.h_handoff_until = 0
        put('sim/custom/port/mcp_pitch_on', 0, 0)
      else
        ensurePitchStab(pitchM)
        engageVsNow(liveVs, indAlt, livePitch)
      end
    elseif id == 'alt' then
      if not apEngaged then
        M.vert_arm = (M.vert_arm == 4) and 0 or 4
      elseif pitchSub == 4 then
        put('sim/custom/absu/pitch_sub_mode', 0, 1)
        put('sim/custom/port/mcp_h_stab_m', 0, -99999)
      else
        M.vs_active = false
        M.alt_arm = false
        M.alt_cap = false
        M.h_handoff_until = 0
        put('sim/custom/port/mcp_pitch_on', 0, 0)
        put('sim/custom/port/mcp_h_stab_m', 0, -99999)
        ensureSvs()
        if ensurePitchStab(pitchM) then
          schedule(0.12, function() pulse('sim/custom/buttons/console/absu_stab_h') end, 'vert_btn')
        else
          pulse('sim/custom/buttons/console/absu_stab_h')
        end
      end
    elseif id == 'rst' then
      M.lat_arm = 0
      M.vert_arm = 0
      M.gs_armed = false
      M.alt_arm = false
      M.alt_cap = false
      M.vs_active = false
      M.at_arming = false
      M.spd_driving = false
      M.pitch_arm_until = 0
      M.h_handoff_until = 0
      cancelTag('apr_btn')
      cancelTag('vert_btn')
      put('sim/custom/port/mcp_pitch_on', 0, 0)
      put('sim/custom/port/mcp_h_stab_m', 0, -99999)
      put('sim/custom/switchers/console/absu_speed_change', 0, 0)
      pulse('sim/custom/buttons/console/absu_reset')
      toast(6)
    end
  end
  local function frame(dt)
    dt = clamp(dt or 0.016, 0.001, 0.1)
    if not M.inited or M.lastLoadN ~= (R.loadN or 0) then
      M.lastLoadN = R.loadN or 0
      initFlightState()
      for i = 1, #STEP_VARS do
        local k = STEP_VARS[i]
        M.seenStep[k] = zin('TU_mcp_step_' .. k)
      end
      for i = 1, #BTN_VARS do
        local k = BTN_VARS[i]
        M.seenBtn[k] = zin('TU_mcp_btn_' .. k)
      end
      M.inited = true
    end
    for prop, endT in pairs(M.pulses) do
      if R.t >= endT then
        put(prop, 0, 0)
        M.pulses[prop] = nil
      end
    end
    -- When glareshield MCP is hidden in EFB settings, keep it completely inert so it never arms/captures 10000 ft
    local mcpEn = zin('TU_mcp_as140_enabled') >= 0.5
    if not mcpEn then
      if M.wasEnabled ~= false then
        M.wasEnabled = false
        M.sched = {}
        M.lat_arm = 0
        M.vert_arm = 0
        M.gs_armed = false
        M.alt_arm = false
        M.alt_cap = false
        M.alt_prev_err = nil
        M.vs_active = false
        M.pitch_arm_until = 0
        M.h_handoff_until = 0
        if M.at_arming then
          put('sim/custom/switchers/console/absu_speed_prepare', 0, 0)
        end
        M.at_arming = false
        if M.spd_driving then
          put('sim/custom/switchers/console/absu_speed_change', 0, 0)
        end
        M.spd_driving = false
        put('sim/custom/port/at_mach_on', 0, 0)
      end
      if get('sim/custom/port/mcp_pitch_on') ~= 0 then put('sim/custom/port/mcp_pitch_on', 0, 0) end
      if get('sim/custom/port/mcp_h_stab_m') > -90000 then put('sim/custom/port/mcp_h_stab_m', 0, -99999) end
      for i = 1, #STEP_VARS do
        local k = STEP_VARS[i]
        M.seenStep[k] = zin('TU_mcp_step_' .. k)
      end
      for i = 1, #BTN_VARS do
        local k = BTN_VARS[i]
        M.seenBtn[k] = zin('TU_mcp_btn_' .. k)
      end
      zout('TU_mcp_pwr', 0)
      zout('TU_mcp_at_state', 0)
      zout('TU_mcp_vs_mode', 0)
      zout('TU_mcp_ap_state', 0)
      zout('TU_mcp_lat_mode', 0)
      zout('TU_mcp_vert_mode', 0)
      zout('TU_mcp_alt_arm', 0)
      zout('TU_mcp_gs_arm', 0)
      zout('TU_mcp_led_at', 0)
      zout('TU_mcp_led_spd', 0)
      zout('TU_mcp_led_hdg', 0)
      zout('TU_mcp_led_nav', 0)
      zout('TU_mcp_led_apr', 0)
      zout('TU_mcp_led_alt', 0)
      zout('TU_mcp_led_vs', 0)
      zout('TU_mcp_led_ap', 0)
      return
    end
    M.wasEnabled = true
    if #M.sched > 0 then
      local keep, run = {}, {}
      for i = 1, #M.sched do
        if R.t >= M.sched[i].at then run[#run + 1] = M.sched[i]
        else keep[#keep + 1] = M.sched[i] end
      end
      M.sched = keep
      for i = 1, #run do run[i].fn() end
    end
    local pwr = (get('sim/custom/elec/bus27_volt_left') > 13.0) or (get('sim/custom/elec/bus27_volt_right') > 13.0)
    local rollM = get('sim/custom/absu/roll_main_mode')
    local pitchM = get('sim/custom/absu/pitch_main_mode')
    local rollSub = get('sim/custom/absu/roll_sub_mode')
    local pitchSub = get('sim/custom/absu/pitch_sub_mode')
    local stuM = get('sim/custom/absu/stu_mode')
    local apEngaged = (rollM == 2 or pitchM == 2)
    local indAlt = activeIndAltFt()
    local liveVs = aget('A:VERTICAL SPEED', 'feet per minute')
    local livePitch = -aget('A:PLANE PITCH DEGREES', 'degrees')
    local iasKt = aget('A:AIRSPEED INDICATED', 'knots')
    local mach = get('sim/custom/gauges/speed/mach_left')
    if mach < 0.1 then mach = aget('A:AIRSPEED MACH', 'mach') end
    for i = 1, #STEP_VARS do
      local k = STEP_VARS[i]
      local cur = zin('TU_mcp_step_' .. k)
      local prev = M.seenStep[k] or cur
      if cur ~= prev then
        M.seenStep[k] = cur
        if pwr then
          local delta = floor(cur - prev + 0.5)
          if delta ~= 0 then
            handleStep(k, delta, apEngaged, pitchSub, indAlt, liveVs, livePitch)
          end
        end
      end
    end
    for i = 1, #BTN_VARS do
      local k = BTN_VARS[i]
      local cur = zin('TU_mcp_btn_' .. k)
      local prev = M.seenBtn[k] or cur
      if cur ~= prev then
        M.seenBtn[k] = cur
        if pwr then
          handleBtn(k, rollM, pitchM, rollSub, pitchSub, stuM, indAlt, liveVs, livePitch, iasKt, mach)
        end
      end
    end
    -- Refresh modes after any immediate button mutations
    rollM = get('sim/custom/absu/roll_main_mode')
    pitchM = get('sim/custom/absu/pitch_main_mode')
    rollSub = get('sim/custom/absu/roll_sub_mode')
    pitchSub = get('sim/custom/absu/pitch_sub_mode')
    stuM = get('sim/custom/absu/stu_mode')
    apEngaged = (rollM == 2 or pitchM == 2)
    if not pwr then
      M.vs_active = false
      M.alt_arm = false
      M.alt_cap = false
      M.alt_prev_err = nil
      M.at_arming = false
      M.spd_driving = false
      M.gs_armed = false
      M.pitch_arm_until = 0
      put('sim/custom/port/mcp_pitch_on', 0, 0)
      put('sim/custom/port/mcp_h_stab_m', 0, -99999)
      put('sim/custom/port/at_mach_on', 0, 0)
    else
      if M.at_arming then
        if stuM >= 3 then
          M.at_arming = false
          M.spd_driving = true
        elseif stuM == 2 and (R.t - M.at_arm_t) >= 0.15 and not M.pulses['sim/custom/buttons/console/absu_stab_speed'] then
          pulse('sim/custom/buttons/console/absu_stab_speed')
          M.at_arming = false
          M.spd_driving = true
        elseif (R.t - M.at_arm_t) > 3.5 then
          M.at_arming = false
          toast(1)
        end
      end
      local markerProp = activeAtMarkerProp()
      if stuM == 3 then
        local tgtKt = M.spd_kt
        local stepAng = 30.0 * dt
        if M.is_mach and mach > 0.32 and iasKt > 100 then
          put('sim/custom/port/at_mach_on', 0, 1)
          put('sim/custom/port/at_mach_tgt', 0, M.spd_mach)
          tgtKt = clamp(M.spd_mach * (iasKt / mach), 110, 350)
          M.spd_kt = floor(tgtKt + 0.5)
          local tgtAng = ktToAng(tgtKt)
          local curAng = get(markerProp)
          local nextAng = abs(tgtAng - curAng) <= max(0.15, stepAng) and tgtAng or (curAng + clamp(tgtAng - curAng, -stepAng, stepAng))
          put('sim/custom/switchers/console/absu_speed_change', 0, 0)
          put('sim/custom/gauges/speed/ias_yellow_left', 0, nextAng)
          put('sim/custom/gauges/speed/ias_yellow_right', 0, nextAng)
          M.spd_driving = false
        else
          put('sim/custom/port/at_mach_on', 0, 0)
          if M.spd_driving then
            local tgtAng = ktToAng(tgtKt)
            local curAng = get(markerProp)
            local diffAng = tgtAng - curAng
            put('sim/custom/switchers/console/absu_speed_change', 0, 0)
            if abs(diffAng) <= max(0.15, stepAng) then
              put('sim/custom/gauges/speed/ias_yellow_left', 0, tgtAng)
              put('sim/custom/gauges/speed/ias_yellow_right', 0, tgtAng)
              M.spd_driving = false
            else
              local nextAng = curAng + clamp(diffAng, -stepAng, stepAng)
              put('sim/custom/gauges/speed/ias_yellow_left', 0, nextAng)
              put('sim/custom/gauges/speed/ias_yellow_right', 0, nextAng)
            end
          else
            -- Reflect manual console AT speed switch edits back to MCP
            if abs(get('sim/custom/switchers/console/absu_speed_change')) > 0.5 then
              M.spd_kt = clamp(floor(angToKt(get(markerProp)) + 0.5), 110, 350)
            end
          end
        end
      else
        put('sim/custom/port/at_mach_on', 0, 0)
        if M.spd_driving then
          put('sim/custom/switchers/console/absu_speed_change', 0, 0)
          M.spd_driving = false
        end
      end
      if M.gs_armed and apEngaged then
        if pitchSub == 5 then
          M.gs_armed = false
        elseif rollSub == 6 then
          local sec = get('sim/custom/absu_use_second_nav') >= 0.5
          local csFlag = get(sec and 'sim/custom/radio/nav2_cs_flag' or 'sim/custom/radio/nav1_cs_flag')
          local gsFlag = get(sec and 'sim/custom/radio/nav2_gs_flag' or 'sim/custom/radio/nav1_gs_flag')
          local cs = abs(get(sec and 'sim/custom/radio/nav2_cs' or 'sim/custom/radio/nav1_cs'))
          local gs = abs(get(sec and 'sim/custom/radio/nav2_gs' or 'sim/custom/radio/nav1_gs'))
          if csFlag == 0 and gsFlag == 0 and cs < 0.55 and gs < 0.14 then
            M.gs_armed = false
            M.vs_active = false
            M.alt_arm = false
            M.alt_cap = false
            M.h_handoff_until = 0
            put('sim/custom/port/mcp_pitch_on', 0, 0)
            put('sim/custom/port/mcp_h_stab_m', 0, -99999)
            pulse('sim/custom/buttons/console/absu_gs')
            toast(4)
          end
        end
      end
      local consoleH = get('sim/custom/buttons/console/absu_stab_h') > 0.5 and not M.pulses['sim/custom/buttons/console/absu_stab_h']
      local consoleV = get('sim/custom/buttons/console/absu_stab_v') > 0.5 and not M.pulses['sim/custom/buttons/console/absu_stab_v']
      local consoleM = get('sim/custom/buttons/console/absu_stab_m') > 0.5 and not M.pulses['sim/custom/buttons/console/absu_stab_m']
      local consoleG = get('sim/custom/buttons/console/absu_gs') > 0.5 and not M.pulses['sim/custom/buttons/console/absu_gs']
      if abs(get('sim/custom/switchers/console/absu_pitch_wheel_dir')) > 0.5 or consoleV or consoleM or consoleH or consoleG then
        M.vs_active = false
        M.alt_cap = false
        M.h_handoff_until = 0
        put('sim/custom/port/mcp_pitch_on', 0, 0)
        put('sim/custom/port/mcp_h_stab_m', 0, -99999)
      end
      if pitchSub ~= 4 and not M.pulses['sim/custom/buttons/console/absu_stab_h'] and R.t >= (M.h_handoff_until or 0) and get('sim/custom/port/mcp_h_stab_m') > -90000 then
        put('sim/custom/port/mcp_h_stab_m', 0, -99999)
      end
      if not apEngaged or (pitchM < 2 and R.t >= (M.pitch_arm_until or 0)) then
        M.vs_active = false
        M.alt_cap = false
        M.alt_arm = false
        M.alt_prev_err = nil
        M.pitch_arm_until = 0
        M.h_handoff_until = 0
        put('sim/custom/port/mcp_pitch_on', 0, 0)
      else
        local altErr = M.alt_sel - indAlt
        if pitchSub == 4 or pitchSub == 5 or pitchSub == 6 then
          M.vs_active = false
          M.alt_cap = false
          M.alt_prev_err = nil
          M.h_handoff_until = 0
          if pitchSub == 5 or pitchSub == 6 then M.alt_arm = false end
          put('sim/custom/port/mcp_pitch_on', 0, 0)
        else
          -- Auto-arm when climbing/descending toward alt_sel
          if not M.alt_cap and abs(altErr) > 50 then
            local toward = (M.vs_active and ((altErr > 0 and M.vs_fpm > 50) or (altErr < 0 and M.vs_fpm < -50)))
              or ((altErr > 0 and liveVs > 60) or (altErr < 0 and liveVs < -60))
            local away = not M.vs_active and ((altErr > 0 and liveVs < -250) or (altErr < 0 and liveVs > 250))
            if away and abs(altErr) > 300 then
              M.alt_arm = false
            elseif toward then
              M.alt_arm = true
            end
          end
          -- Trigger smooth capture flare
          if M.alt_arm and not M.alt_cap then
            local refVs = M.vs_active and M.vs_fpm or liveVs
            local lead = clamp(abs(refVs) * 0.18, 120, 700)
            local crossed = M.alt_prev_err ~= nil and ((M.alt_prev_err > 0 and altErr <= 0) or (M.alt_prev_err < 0 and altErr >= 0))
            if (abs(altErr) <= lead and ((altErr >= 0 and liveVs >= -100) or (altErr <= 0 and liveVs <= 100))) or crossed then
              M.alt_cap = true
              M.alt_arm = false
              M.vs_active = false
              M.cap_max_vs = clamp(max(500, abs(liveVs)), 500, 3000)
              put('sim/custom/absu/pitch_sub_mode', 0, 1)
              initVsLoop(livePitch, liveVs)
              toast(5)
            end
          end
          -- Closed-loop V/S or ALT CAP pitch target (trimmed AoA anchor + gamma_dot D avoids flight-path-lag hunting)
          if M.vs_active or M.alt_cap then
            if pitchSub ~= 1 then put('sim/custom/absu/pitch_sub_mode', 0, 1) end
            local tgtVs = M.vs_active and M.vs_fpm or clamp(altErr * 3.5, -M.cap_max_vs, M.cap_max_vs)
            local tasMps = max(55, aget('A:AIRSPEED TRUE', 'knots') * 0.514444)
            local gammaTgt = deg(asin(clamp((tgtVs * 0.00508) / tasMps, -0.25, 0.25)))
            local gammaCur = calcGamma(liveVs, tasMps)
            local eG = gammaTgt - gammaCur
            local prevGf = M.vs_gamma_f
            M.vs_gamma_f = M.vs_gamma_f + (gammaCur - M.vs_gamma_f) * min(1, dt / 0.30)
            local rawGd = clamp((M.vs_gamma_f - prevGf) / dt, -5.0, 5.0)
            M.vs_gamma_dot = M.vs_gamma_dot + (rawGd - M.vs_gamma_dot) * min(1, dt / 0.25)
            local rawUnsat = M.vs_aoa + gammaTgt + 0.35 * eG - 1.30 * M.vs_gamma_dot
            local rawCmd = clamp(rawUnsat, -10.0, 15.0)
            local qRate = get('sim/flightmodel/position/Q')
            local pErr = rawCmd - livePitch
            local steady = 1.0 / (1.0 + (M.vs_gamma_dot / 0.15) ^ 2 + (qRate / 0.45) ^ 2 + (pErr / 0.8) ^ 2)
            if rawCmd == rawUnsat or (rawUnsat > rawCmd and eG < 0) or (rawUnsat < rawCmd and eG > 0) then
              M.vs_aoa = clamp(M.vs_aoa + eG * 0.20 * steady * dt, -4.0, 14.0)
            end
            local maxStep = 1.5 * dt
            M.vs_pitch_cmd = M.vs_pitch_cmd + clamp(rawCmd - M.vs_pitch_cmd, -maxStep, maxStep)
            put('sim/custom/port/mcp_pitch_cmd', 0, M.vs_pitch_cmd)
            put('sim/custom/port/mcp_pitch_on', 0, 1)
            if M.alt_cap and abs(altErr) <= 40 and abs(liveVs) <= 300 then
              M.alt_cap = false
              put('sim/custom/port/mcp_pitch_on', 0, 0)
              ensureSvs()
              local svsAltM = get('sim/custom/svs/altitude')
              put('sim/custom/port/mcp_h_stab_m', 0, svsAltM + altErr * 0.3048)
              M.h_handoff_until = R.t + 1.0
              pulse('sim/custom/buttons/console/absu_stab_h')
            end
          else
            put('sim/custom/port/mcp_pitch_on', 0, 0)
          end
          M.alt_prev_err = altErr
        end
      end
    end
    local absuWork = get('sim/custom/lights/absu_work') > 0.05
    local apState = apEngaged and 2 or ((absuWork or rollM == 1 or pitchM == 1) and 1 or 0)
    local atState = (stuM >= 3) and 2 or (M.at_arming and 1 or 0)
    local latMode = 0
    if apEngaged then
      if rollSub == 6 then latMode = 8
      elseif rollSub == 10 then latMode = 7
      elseif rollSub == 3 then latMode = (get('sim/custom/switchers/nav_select') >= 0.5) and 4 or 3
      elseif rollSub == 4 then latMode = 5
      elseif rollSub == 5 then latMode = 6
      elseif rollSub == 2 then latMode = 2
      elseif rollM == 2 then latMode = 1 end
    else
      if M.lat_arm == 2 then latMode = 12
      elseif M.lat_arm == 3 then latMode = 13
      elseif M.lat_arm == 7 then latMode = 7 end
    end
    local vertMode = 0
    if apEngaged then
      if pitchSub == 5 then vertMode = 7
      elseif pitchSub == 6 then vertMode = 8
      elseif M.alt_cap then vertMode = 6
      elseif pitchSub == 4 then vertMode = 4
      elseif M.vs_active then vertMode = 5
      elseif pitchSub == 3 then vertMode = 3
      elseif pitchSub == 2 then vertMode = 2
      elseif pitchM == 2 then vertMode = 1 end
    else
      if M.vert_arm == 2 then vertMode = 12
      elseif M.vert_arm == 4 then vertMode = 14
      elseif M.vert_arm == 5 then vertMode = 15 end
    end
    local altArmCode = M.alt_cap and 2 or (M.alt_arm and 1 or 0)
    local gsArmCode = (pitchSub == 5) and 2 or ((M.gs_armed or pitchSub == 10) and 1 or 0)
    local hdgDisp = wrap360(floor(get(activeHdgProp()) + 0.5))
    local spdDisp = M.is_mach and floor(M.spd_mach * 100 + 0.5) or floor(M.spd_kt + 0.5)
    local vsMode = M.vs_active and 1 or 0
    local vsDisp = M.vs_active and M.vs_fpm or roundVsTarget(liveVs)
    zout('TU_mcp_pwr', pwr and 1 or 0)
    zout('TU_mcp_at_state', pwr and atState or 0)
    zout('TU_mcp_is_mach', M.is_mach and 1 or 0)
    zout('TU_mcp_spd_disp', spdDisp)
    zout('TU_mcp_hdg_disp', hdgDisp)
    zout('TU_mcp_alt_disp', M.alt_sel)
    zout('TU_mcp_vs_mode', pwr and vsMode or 0)
    zout('TU_mcp_vs_disp', vsDisp)
    zout('TU_mcp_ap_state', pwr and apState or 0)
    zout('TU_mcp_lat_mode', pwr and latMode or 0)
    zout('TU_mcp_vert_mode', pwr and vertMode or 0)
    zout('TU_mcp_alt_arm', pwr and altArmCode or 0)
    zout('TU_mcp_gs_arm', pwr and gsArmCode or 0)
    zout('TU_mcp_toast_code', M.toast_code)
    zout('TU_mcp_toast_seq', M.toast_seq)
    -- 8 physical button emerald-green LED bars
    zout('TU_mcp_led_at', (pwr and (atState >= 1)) and 1 or 0)
    zout('TU_mcp_led_spd', (pwr and (vertMode == 2 or vertMode == 3 or vertMode == 12)) and 1 or 0)
    zout('TU_mcp_led_hdg', (pwr and (latMode == 2 or latMode == 12)) and 1 or 0)
    zout('TU_mcp_led_nav', (pwr and (latMode == 3 or latMode == 4 or latMode == 5 or latMode == 6 or latMode == 13)) and 1 or 0)
    zout('TU_mcp_led_apr', (pwr and (latMode == 7 or latMode == 8 or gsArmCode >= 1)) and 1 or 0)
    zout('TU_mcp_led_alt', (pwr and (vertMode == 4 or vertMode == 6 or vertMode == 14)) and 1 or 0)
    zout('TU_mcp_led_vs', (pwr and (vertMode == 5 or vertMode == 15)) and 1 or 0)
    zout('TU_mcp_led_ap', (pwr and apState == 2) and 1 or 0)
  end
  local function clearAp()
    cancelTag('ap_stab')
    cancelTag('ap_check')
    cancelTag('vert_btn')
    cancelTag('apr_btn')
    M.pitch_arm_until = 0
    M.vs_active = false
    M.alt_arm = false
    M.alt_cap = false
    M.gs_armed = false
    put('sim/custom/port/mcp_pitch_on', 0, 0)
    put('sim/custom/port/mcp_h_stab_m', 0, -99999)
  end
  local function clearAt(cancelPrepare)
    local wasArming = M.at_arming
    M.at_arming = false
    M.spd_driving = false
    put('sim/custom/switchers/console/absu_speed_change', 0, 0)
    put('sim/custom/port/at_mach_on', 0, 0)
    if cancelPrepare and wasArming then
      put('sim/custom/switchers/console/absu_speed_prepare', 0, 0)
    end
  end
  R.mcpClearAp = clearAp
  R.mcpClearAt = clearAt
  return { frame = frame, state = M }
end
