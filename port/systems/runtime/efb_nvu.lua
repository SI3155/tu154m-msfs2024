-- Tu-154M EFB NVU Dual-Channel Auto-Loader (GPL-3).
local abs = math.abs
local floor = math.floor
return function(R)
  local get, put, zout = R.get, R.put, R.zout
  local lget = R.zin or R.lget
  local D_ACTIVE = 'sim/custom/nvu/nvu_active'
  local D_S = { 'sim/custom/nvu/current_S1', 'sim/custom/nvu/current_S2' }
  local D_Z = { 'sim/custom/nvu/current_Z1', 'sim/custom/nvu/current_Z2' }
  local D_ZPU = { 'sim/custom/nvu/zpu1', 'sim/custom/nvu/zpu2' }
  local D_NS = { 'sim/custom/nvu/next_S1', 'sim/custom/nvu/next_S2' }
  local D_NZ = { 'sim/custom/nvu/next_Z1', 'sim/custom/nvu/next_Z2' }
  local D_SEL = 'sim/custom/switchers/console/nvu_turn_sel'
  local aget = R.aget
  local R_KM = 6371.0
  local RAD = math.pi / 180
  local sin, cos, asin, acos, atan2, sqrt = math.sin, math.cos, math.asin, math.acos, math.atan2, math.sqrt
  local gpsActive = false
  local legs = {}
  local loaded = false
  local autoAdv = false
  local override = false
  local curLeg = 0  -- 1-based index of currently flying leg
  local lastCh = 1
  local stbyCh = nil  -- channel holding preloaded next leg (curLeg + 1)
  local stbyExpS = nil  -- expected negative S on standby channel (pilot override watch)
  local stbyExpZpu = nil  -- expected ZPU on standby channel
  local lastSeq = 0
  local ackSeq = 0
  local function activeCh()
    local a = floor((get(D_ACTIVE, 0) or 1) + 0.5)
    return a == 2 and 2 or 1
  end
  local function normDeg(d)
    d = tonumber(d) or 0
    d = d % 360
    if d < 0 then d = d + 360 end
    return d
  end
  local function writeChannel(ch, leg)
    if not leg then return end
    local sNeg = -abs(leg.dist)
    put(D_S[ch], 0, sNeg)
    put(D_Z[ch], 0, 0)
    put(D_ZPU[ch], 0, leg.zpu)
  end
  local function preloadStandby(ch, leg)
    if leg then
      writeChannel(ch, leg)
      put(D_NS[ch], 0, -abs(leg.dist))
      put(D_NZ[ch], 0, 0)
      stbyCh = ch
      stbyExpS = -abs(leg.dist)
      stbyExpZpu = leg.zpu
    else
      put(D_NS[ch], 0, 0)
      put(D_NZ[ch], 0, 0)
      stbyCh = nil
      stbyExpS = nil
      stbyExpZpu = nil
    end
  end
  local function publish()
    zout('TU_EFB_NVU_ACK', ackSeq)
    zout('TU_EFB_NVU_COUNT', #legs)
    zout('TU_EFB_NVU_LEG', loaded and curLeg or 0)
    zout('TU_EFB_NVU_AUTO', (loaded and autoAdv and not override) and 1 or 0)
    zout('TU_EFB_NVU_OVERRIDE', override and 1 or 0)
    zout('TU_EFB_NVU_GPS', gpsActive and 1 or 0)
  end
  local function angleDiff(a, b)
    local d = (a - b) % 360
    if d > 180 then d = d - 360 end
    return abs(d)
  end
  -- great-circle distance (rad) and initial bearing (rad) from (a1, o1) to (a2, o2), all in radians
  local function gcDistBrg(a1, o1, a2, o2)
    local dA, dO = a2 - a1, o2 - o1
    local h = sin(dA / 2) ^ 2 + cos(a1) * cos(a2) * sin(dO / 2) ^ 2
    local d = 2 * asin(math.min(1, sqrt(h)))
    local b = atan2(sin(dO) * cos(a2), cos(a1) * sin(a2) - sin(a1) * cos(a2) * cos(dO))
    return d, b
  end
  -- S (km, negative = before the leg end) and Z (km, + right of track) of position (lat, lon) on a leg
  local function legSZ(leg, lat, lon)
    if not leg or not leg.la0 then return nil end
    local a1, o1 = leg.la0 * RAD, leg.lo0 * RAD
    local a2, o2 = leg.la1 * RAD, leg.lo1 * RAD
    local d12, b12 = gcDistBrg(a1, o1, a2, o2)
    if d12 < 1e-6 then return nil end
    local d13, b13 = gcDistBrg(a1, o1, lat * RAD, lon * RAD)
    local xt = asin(math.max(-1, math.min(1, sin(d13) * sin(b13 - b12))))
    local cx = cos(xt)
    local at = (cx > 1e-9) and acos(math.max(-1, math.min(1, cos(d13) / cx))) or 0
    if cos(b13 - b12) < 0 then at = -at end
    return (at - d12) * R_KM, xt * R_KM
  end
  local function handleRequest(seq)
    local op = floor((lget('TU_EFB_NVU_OP') or 0) + 0.5)
    local arg = lget('TU_EFB_NVU_ARG') or 0
    if op == 1 then  -- CLEAR
      legs = {}
      loaded = false
      autoAdv = false
      override = false
      curLeg = 0
      stbyCh = nil
      stbyExpS = nil
      stbyExpZpu = nil
      ackSeq = seq
      return
    end
    if op == 2 then  -- PUSH_LEG
      local dist = abs(lget('TU_EFB_NVU_DIST') or 0)
      local zpu = normDeg(lget('TU_EFB_NVU_ZPU') or 0)
      if dist < 0.1 or #legs >= 64 then
        ackSeq = -seq
        return
      end
      local la0, lo0 = lget('TU_EFB_NVU_LAT0') or 0, lget('TU_EFB_NVU_LON0') or 0
      local la1, lo1 = lget('TU_EFB_NVU_LAT1') or 0, lget('TU_EFB_NVU_LON1') or 0
      local hasPts = (abs(la0) + abs(lo0) > 1e-6) and (abs(la1) + abs(lo1) > 1e-6)
      legs[#legs + 1] = { zpu = zpu, dist = dist, la0 = hasPts and la0 or nil, lo0 = lo0, la1 = la1, lo1 = lo1 }
      ackSeq = seq
      return
    end
    if op == 3 then  -- START_AT (1-based leg index)
      local idx = floor(arg + 0.5)
      if idx < 1 or idx > #legs then
        ackSeq = -seq
        return
      end
      local ch = activeCh()
      local alt = (ch == 1) and 2 or 1
      curLeg = idx
      loaded = true
      autoAdv = true
      override = false
      lastCh = ch
      writeChannel(ch, legs[curLeg])
      put(D_NS[ch], 0, 0)
      put(D_NZ[ch], 0, 0)
      preloadStandby(alt, legs[curLeg + 1])
      ackSeq = seq
      return
    end
    if op == 4 then  -- SET_AUTO
      local want = arg >= 0.5
      autoAdv = want
      if want then
        override = false
        -- Re-sync standby expectation to whatever is currently in the standby channel
        if loaded and curLeg + 1 <= #legs then
          local ch = activeCh()
          local alt = (ch == 1) and 2 or 1
          lastCh = ch
          stbyCh = alt
          stbyExpS = get(D_NS[alt], 0)
          stbyExpZpu = get(D_ZPU[alt], 0)
        end
      end
      ackSeq = seq
      return
    end
    ackSeq = -seq
  end
  local function frame()
    local seq = floor((lget('TU_EFB_NVU_REQ') or 0) + 0.5)
    -- any change is a new request (also a lower number: the L:var restarts at 0 with a new flight while Lua runs on)
    if seq ~= lastSeq then
      lastSeq = seq
      if seq > 0 then handleRequest(seq) end
    end
    if loaded and autoAdv and not override then
      local ch = activeCh()
      if ch ~= lastCh then
        -- NVU channel flipped (nvu_logic.lua switched active channel at cur_S >= -dist_sel)
        local prevCh = lastCh
        lastCh = ch
        -- Clear standby -(leg length) from newly active channel's next_S / next_Z (used as RSBN Sm / Zm on active channel)
        put(D_NS[ch], 0, 0)
        put(D_NZ[ch], 0, 0)
        if curLeg < #legs then
          curLeg = curLeg + 1
          if curLeg + 1 <= #legs then
            preloadStandby(prevCh, legs[curLeg + 1])
          else
            -- Now flying final leg; no further standby leg to preload
            preloadStandby(prevCh, nil)
            autoAdv = false
          end
        else
          autoAdv = false
        end
      elseif stbyCh and stbyExpS ~= nil and stbyExpZpu ~= nil then
        local nS = get(D_NS[stbyCh], 0)
        local nZ = get(D_NZ[stbyCh], 0)
        local curZpu = get(D_ZPU[stbyCh], 0)
        if abs(nS - stbyExpS) > 0.5 or abs(nZ) > 0.5 or angleDiff(curZpu, stbyExpZpu) > 0.5 then
          autoAdv = false
          override = true
        end
      end
    end
    -- GPS position for the active leg
    gpsActive = false
    if loaded and not override and aget and (lget('TU_EFB_NVU_GPS_OFF') or 0) < 0.5 and curLeg >= 1 and activeCh() == lastCh then
      local lat, lon = aget('A:PLANE LATITUDE', 'degrees'), aget('A:PLANE LONGITUDE', 'degrees')
      local S, Z
      if lat and lon and (abs(lat) + abs(lon)) > 1e-6 then S, Z = legSZ(legs[curLeg], lat, lon) end
      if S then
        local ch = lastCh
        S = math.max(-950, math.min(950, S))
        Z = math.max(-500, math.min(500, Z))
        put(D_S[ch], 0, S)
        put(D_Z[ch], 0, Z)
        gpsActive = true
        -- turn selector at 0: Felis does not switch, so lead the turn here (radius v^2 / (g tan 25 deg), lead R tan(dZPU/2), max 20 km)
        if autoAdv and curLeg < #legs and stbyCh and (get(D_SEL, 0) or 0) <= 0 then
          local v = (aget('A:GROUND VELOCITY', 'knots') or 0) * 0.5144
          local turn = angleDiff(legs[curLeg + 1].zpu or 0, legs[curLeg].zpu or 0)
          local lead = 0
          if turn < 179 then lead = math.min(20, (v * v / (9.81 * 0.4663)) * math.tan(math.rad(turn) / 2) / 1000) end
          if S >= -lead then put(D_ACTIVE, 0, stbyCh) end
        end
      end
    end
    publish()
  end
  publish()
  return {
    frame = frame,
    state = function()
      return { loaded = loaded, auto = autoAdv, override = override, leg = curLeg, count = #legs, lastCh = lastCh }
    end
  }
end
