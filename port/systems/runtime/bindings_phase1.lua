-- Phase-1 MSFS SimVar/event bindings for the Tu-154M runtime bridge.
return function(R)
  local cfg, get, put = R.cfg, R.get, R.put
  local aget, setA, key, changed = R.aget, R.setA, R.key, R.changed
  local floor, abs, max, min = math.floor, math.abs, math.max, math.min
  local KT, KG_TO_LB = 0.514444, 2.20462262
  local B = { reads = {}, keys = {}, defaults = {} }
  -- interactive point index (flight_model.cfg), Felis' custom_slider_on element, GSX's door flag (gsx.cfg code = index + 1)
  B.DOORS = {
    { 0, 4, 'FSDT_GSX_AIRCRAFT_EXIT_1_TOGGLE' },  -- pax door 1, front left
    { 1, 5, 'FSDT_GSX_AIRCRAFT_EXIT_2_TOGGLE' },  -- pax door 2, left over the wing root
    { 2, 6, 'FSDT_GSX_AIRCRAFT_SERVICE_1_TOGGLE' },  -- service door, right
    { 3, 2, 'FSDT_GSX_AIRCRAFT_CARGO_1_TOGGLE' },  -- forward hold, right
    { 4, 3, 'FSDT_GSX_AIRCRAFT_CARGO_2_TOGGLE' },  -- aft hold, right
  }
  B.GPU_IP = 5
  B.TRIM_HOLD = 0.5
  R.zin('WT_Garmin_External_GPS_Steer_Command_Is_Valid_2')
  R.zin('WT_Garmin_External_GPS_Steer_Command_Dtk_2')
  R.zin('WT_Garmin_External_GPS_Steer_Command_Xtk_2')
  local function clamp(x, a, b)
    if x < a then return a elseif x > b then return b end
    return x
  end
  local function rd(felis, elem, var, unit, param, scale, offset, fn)
    B.reads[#B.reads + 1] = { felis, elem, var, unit, param, scale or 1, offset or 0, fn }
  end
  -- Felis commands held by a repeating key (trim switches, brakes): 'begin' on the first event, 'end' dur after the last one.
  local HOLD_S = 0.5
  local held = {}
  local function holdCmd(name, dur) if not held[name] then R.cmd(name, 'begin') end held[name] = (R.t or 0) + (dur or HOLD_S) end
  local function holdBrake(name)
    local isRepeat = held[name] ~= nil
    if not isRepeat then R.cmd(name, 'begin') end
    held[name] = (R.t or 0) + (isRepeat and 0.25 or 0.65)
  end
  local function releaseCmd(name) if held[name] then held[name] = nil; R.cmd(name, 'end') end end
  local function holdTick() for k, t in pairs(held) do if (R.t or 0) >= t then held[k] = nil; R.cmd(k, 'end') end end end
  -- Radios
  -- Receivers MSFS -> Felis before Felis' frame (B.radioIn); tuning Felis <-> MSFS after it (B.radioOut).
  local function norm180(a) a = (a + 180) % 360; if a < 0 then a = a + 360 end return a - 180 end
  -- MSFS refreshes NAV CDI / GSI about 3 times a second.
  local HOLD_QUIET, HOLD_EXTRAP = 1.0, 0.5
  function B.hold(h, raw, dt)
    if raw == nil then h.v = nil; h.r = 0; h.t = 0; return 0, 0 end
    dt = (dt and dt > 0) and dt or 0
    if h.v == nil then h.v = raw; h.r = 0; h.t = 0
    elseif raw ~= h.v then
      local span = h.t + dt
      h.r = span > 1e-4 and (raw - h.v) / span or 0
      h.v = raw; h.t = 0
    else
      h.t = h.t + dt
      if h.t > HOLD_QUIET then h.r = 0 end
    end
    return h.v + h.r * min(h.t, HOLD_EXTRAP), h.r
  end
  -- MSFS refreshes NAV DME only every 2.0 s.
  local DME_PERIOD0, DME_JUMP = 2.0, 3.0
  function B.holdDme(h, raw, dt)
    if raw == nil then h.v = nil; h.o = nil; h.cr = 0; h.t = 0; h.p = DME_PERIOD0; return 0 end
    dt = (dt and dt > 0) and dt or 0
    if h.v == nil or abs(raw - h.o) > DME_JUMP then h.v = raw; h.o = raw; h.cr = 0; h.t = 0; h.p = DME_PERIOD0; h.n = 0; return raw end
    if raw ~= h.v then
      local span = h.t + dt
      h.n = (h.n or 0) + 1
      if h.n >= 2 and span > 0.2 and span < 6 then h.p = span end
      local r = h.n >= 2 and (raw - h.v) / span or 0
      h.v = raw; h.t = 0
      h.cr = (raw + r * h.p - h.o) / h.p
    else
      h.t = h.t + dt
      if h.t > 1.5 * h.p then h.cr = 0 end
    end
    h.o = h.o + h.cr * dt
    return h.o
  end
  function B.adfBcd32(hz)  -- Asobo fs-base-ui Avionics.Utils.make_adf_bcd32
    local i = floor(hz / 100)
    local d = function(k) return floor(i / 10 ^ k) % 10 end
    return (d(0) + d(1) * 16 + d(2) * 256 + d(3) * 4096 + d(4) * 65536) * 4096
  end
  local RX = 'sim/cockpit2/radios/'
  B.rst = {}
  -- Felis reads a relative bearing of exactly 90 as "no station": the RMI needle wanders, as X-Plane reports with nothing received.
  local NO_BRG = 90
  function B.radioIn(dt)
    local hdg = aget('A:PLANE HEADING DEGREES MAGNETIC', 'degrees')
    for n = 1, 2 do
      local s = B.rst[n] or { hd = {}, hg = {}, hm = {} }; B.rst[n] = s
      local hasNav = aget('A:NAV HAS NAV', 'bool', n) > 0.5
      local hasLoc = hasNav and aget('A:NAV HAS LOCALIZER', 'bool', n) > 0.5
      local hasGs = hasNav and aget('A:NAV HAS GLIDE SLOPE', 'bool', n) > 0.5
      local kind = hasLoc and 2 or (hasNav and 1 or 0)
      if s.kind ~= kind then B.hold(s.hd, nil); s.kind = kind end
      -- CDI +-127 = 2.5 dots, GSI +-119 = 2 dots (the scales and signs this binding had before)
      local cdi = B.hold(s.hd, hasNav and aget('A:NAV CDI', 'number', n) or nil, dt)
      local gsi = B.hold(s.hg, hasGs and aget('A:NAV GSI', 'number', n) or nil, dt)
      put(RX .. 'indicators/nav' .. n .. '_hdef_dots_pilot', 0, hasNav and cdi / 50.8 or 0)
      put(RX .. 'indicators/nav' .. n .. '_vdef_dots_pilot', 0, hasGs and gsi / 59.5 or 0)
      -- DME: a DME-only station reads NAV HAS NAV 0 with a distance; untuned / lost reads -0.001
      local dme = aget('A:NAV DME', 'nautical miles', n)
      local dmeOk = aget('A:NAV HAS DME', 'bool', n) > 0.5 and dme > 0
      local d = B.holdDme(s.hm, dmeOk and dme or nil, dt)
      put(RX .. 'indicators/nav' .. n .. '_dme_distance_nm', 0, (dmeOk and d > 0) and d or 0)
      -- VOR bearing for the RMI needles: bearing to the station (NAV RADIAL is the radial FROM it) minus the heading
      local brg = NO_BRG
      if hasNav then
        brg = norm180(aget('A:NAV RADIAL', 'degrees', n) + 180 - hdg)
        if abs(brg - NO_BRG) < 0.02 then brg = NO_BRG + 0.02 end
      end
      put(RX .. 'indicators/nav' .. n .. '_relative_bearing_deg', 0, brg)
      local adfSig = aget('A:ADF SIGNAL', 'number', n) > 0
      local ab = adfSig and aget('A:ADF RADIAL', 'degrees', n) or NO_BRG
      if adfSig and abs(ab - NO_BRG) < 0.02 then ab = NO_BRG + 0.02 end
      put(RX .. 'indicators/adf' .. n .. '_relative_bearing_deg', 0, ab)
    end
  end
  -- keep-in-step: f = Felis value, m = MSFS value in Felis units; a Felis change is sent, an MSFS change (ATC window, sim UI) is copied into Felis when take is given.
  B.rlast = {}
  local function rstep(k, f, m, send, take)
    local l = B.rlast[k]
    if not l then B.rlast[k] = { f = f, m = m }; send(f); return end
    if f ~= l.f then send(f); l.f = f
    elseif m ~= nil and m ~= l.m and m ~= f and take then take(m); l.f = m end
    l.m = m
  end
  local A833, S833 = RX .. 'actuators/com1_frequency_hz_833', RX .. 'actuators/com1_standby_frequency_hz_833'
  function B.radioOut()
    if R.mode ~= 'normal' then B.rlast = {}; B.comRight = nil; return end
    for n = 1, 2 do
      local fN = RX .. 'actuators/nav' .. n .. '_frequency_hz'
      local f = floor(get(fN) + 0.5)
      local m = floor(aget('A:NAV ACTIVE FREQUENCY', 'MHz', n) * 100 + 0.5)
      rstep('nav' .. n, f, m,
        function(v) if v >= 10800 and v <= 11795 then key('NAV' .. n .. '_RADIO_SET_HZ', v * 10000) end end,
        function(v) if v >= 10800 and v <= 11795 then put(fN, 0, v) end end)
      -- OBS n: Felis' course selector owns it; sent only
      local o = floor(get(RX .. 'actuators/nav' .. n .. '_obs_deg_mag_pilot') + 0.5) % 360
      rstep('obs' .. n, o, nil, function(v) key('VOR' .. n .. '_SET', v) end)
      -- ADF n: ARK-15 active channel, sent only
      local a = RX .. 'actuators/adf' .. n
      local right = get(a .. '_right_is_selected') > 0.5
      local fa = floor(get(a .. (right and '_right' or '_left') .. '_frequency_hz') + 0.5)
      rstep('adf' .. n, fa, nil, function(v) if v >= 100 then key(n == 1 and 'ADF_ACTIVE_SET' or 'ADF2_ACTIVE_SET', B.adfBcd32(v * 1000)) end end)
    end
    local rsel = floor(get(RX .. 'actuators/com1_right_is_selected') + 0.5)
    if B.comRight ~= nil and rsel ~= B.comRight then
      local a0, s0 = get(A833), get(S833)
      put(A833, 0, s0); put(S833, 0, a0)
    end
    B.comRight = rsel
    if not B.comSpacing then
      if aget('A:COM SPACING MODE', 'enum', 1) < 0.5 then key('COM_1_SPACING_MODE_SWITCH') end
      B.comSpacing = true
    end
    rstep('com1', floor(get(A833) + 0.5), floor(aget('A:COM ACTIVE FREQUENCY', 'kHz', 1) + 0.5),
      function(v) if v >= 118000 then key('COM_RADIO_SET_HZ', v * 1000) end end,
      function(v) if v >= 118000 and v <= 136995 then put(A833, 0, v) end end)
    rstep('com1s', floor(get(S833) + 0.5), floor(aget('A:COM STANDBY FREQUENCY', 'kHz', 1) + 0.5),
      function(v) if v >= 118000 then key('COM_STBY_RADIO_SET_HZ', v * 1000) end end,
      function(v) if v >= 118000 and v <= 136995 then put(S833, 0, v) end end)
  end
  -- TCAS traffic
  -- Felis' TCAS reads X-Plane's multiplayer slots plane1..20_x/y/z in the local frame, which here is centred on the aircraft (x east, y = altitude MSL m, z south; local_x / z = 0).
  local MP = 'sim/multiplayer/position/plane'
  local TR_SLOTS, TR_GONE = 20, 3.0
  B.tr = { slotOf = {}, obj = {}, seq = -1, nextReq = 0 }
  function B.trafficIn()
    local M = rawget(_G, 'msfs')
    if not (M and M.traffic_req and M.traffic) then return end
    local T, t = B.tr, R.t or 0
    if t >= T.nextReq then T.nextReq = t + 1; M.traffic_req(74080) end
    local lat0 = aget('A:PLANE LATITUDE', 'degrees')
    local lon0 = aget('A:PLANE LONGITUDE', 'degrees')
    local alt0 = aget('A:PLANE ALTITUDE', 'meters')
    local Re, c0 = 6378137, math.cos(math.rad(lat0))
    local seq, list = M.traffic()
    if seq ~= T.seq and type(list) == 'table' then
      T.seq = seq
      for _, e in ipairs(list) do
        local id, la, lo, al, gnd = e[1], e[2], e[3], e[4], e[5]
        local ex = math.rad(lo - lon0) * Re * c0
        local nz = math.rad(la - lat0) * Re
        local own = ex * ex + nz * nz < 900 and abs(al - alt0) < 15
        if own or gnd > 0.5 then
          T.obj[id] = nil
        else
          local o = T.obj[id]
          if o and t > o.t then
            local span = t - o.t
            o.vla, o.vlo, o.val = (la - o.la) / span, (lo - o.lo) / span, (al - o.al) / span
          elseif not o then
            o = { vla = 0, vlo = 0, val = 0 }; T.obj[id] = o
          end
          o.la, o.lo, o.al, o.t = la, lo, al, t
        end
      end
    end
    -- nearest TR_SLOTS live targets; a target already in a slot keeps it
    local cand = {}
    for id, o in pairs(T.obj) do
      if t - o.t > TR_GONE then T.obj[id] = nil
      else
        local k = min(t - o.t, 2.0)
        local la, lo, al = o.la + o.vla * k, o.lo + o.vlo * k, o.al + o.val * k
        local x, z = math.rad(lo - lon0) * Re * c0, -math.rad(la - lat0) * Re
        cand[#cand + 1] = { id = id, x = x, y = al, z = z, d = x * x + z * z }
      end
    end
    table.sort(cand, function(a, b) return a.d < b.d end)
    local keep, used = {}, {}
    for i = 1, min(#cand, TR_SLOTS) do keep[cand[i].id] = cand[i] end
    for id, s in pairs(T.slotOf) do
      if keep[id] then used[s] = keep[id] else T.slotOf[id] = nil end
    end
    for id, c in pairs(keep) do
      if not T.slotOf[id] then
        for s = 1, TR_SLOTS do if not used[s] then used[s] = c; T.slotOf[id] = s; break end end
      end
    end
    for s = 1, TR_SLOTS do
      local c = used[s]
      -- Felis shows a slot only when x, y and z are all non-zero
      local x, y, z = 0, 0, 0
      if c then x, y, z = c.x ~= 0 and c.x or 0.01, c.y ~= 0 and c.y or 0.01, c.z ~= 0 and c.z or 0.01 end
      put(MP .. s .. '_x', 0, x); put(MP .. s .. '_y', 0, y); put(MP .. s .. '_z', 0, z)
    end
  end
  for _, r in ipairs({
    -- Position & air data
    { 'sim/flightmodel/position/latitude', 'A:PLANE LATITUDE', 'degrees' },
    { 'sim/flightmodel/position/longitude', 'A:PLANE LONGITUDE', 'degrees' },
    { 'sim/flightmodel/position/elevation', 'A:PLANE ALTITUDE', 'meters' },
    -- wheel height, as Felis reads it; PLANE ALT ABOVE GROUND is the reference point's height (~4 m parked).
    { 'sim/flightmodel/position/y_agl', 'A:PLANE ALT ABOVE GROUND MINUS CG', 'meters', 1, nil, function(v)
      if aget('A:SIM ON GROUND', 'bool') > 0.5 then return 0 end
      return max(v, 0)
    end },
    { 'sim/flightmodel2/position/pressure_altitude', 'A:PRESSURE ALTITUDE', 'feet' },
    -- Altitude source of Felis' altimeters and SVS.
    { 'sim/custom/port/baro_elev_m', 'A:PRESSURE ALTITUDE', 'feet', 1, nil, function(pa)
      local qnh = aget('A:SEA LEVEL PRESSURE', 'inHg')
      if qnh < 20 or qnh > 35 then qnh = 29.92 end
      local lo = pa - 145366.45 * (1 - (qnh / 29.92) ^ 0.190284)
      local hi = pa + (qnh - 29.92) * 1000
      return (lo + (hi - lo) * clamp((pa - 5000) / 10000, 0, 1)) / 3.28083
    end },
    { 'sim/flightmodel/position/indicated_airspeed', 'A:AIRSPEED INDICATED', 'knots' },
    { 'sim/cockpit2/gauges/indicators/airspeed_kts_pilot', 'A:AIRSPEED INDICATED', 'knots' },
    { 'sim/cockpit2/gauges/indicators/airspeed_kts_copilot', 'A:AIRSPEED INDICATED', 'knots' },
    { 'sim/flightmodel/position/true_airspeed', 'A:AIRSPEED TRUE', 'knots', KT },
    { 'sim/flightmodel/misc/machno', 'A:AIRSPEED MACH', 'mach' },
    { 'sim/flightmodel/position/groundspeed', 'A:GROUND VELOCITY', 'meters per second' },
    { 'sim/flightmodel/position/vh_ind', 'A:VERTICAL SPEED', 'meters per second' },
    { 'sim/flightmodel/position/vh_ind_fpm', 'A:VERTICAL SPEED', 'feet per minute' },
    { 'sim/cockpit2/gauges/indicators/vvi_fpm_pilot', 'A:VERTICAL SPEED', 'feet per minute' },
    { 'sim/cockpit2/gauges/indicators/vvi_fpm_copilot', 'A:VERTICAL SPEED', 'feet per minute' },
    { 'sim/cockpit2/gauges/indicators/radio_altimeter_height_ft_pilot', 'A:RADIO HEIGHT', 'feet' },
    { 'sim/cockpit2/gauges/indicators/radio_altimeter_height_ft_copilot', 'A:RADIO HEIGHT', 'feet' },
    -- Attitude, body rates & load factors (MSFS pitch/bank are negated relative to X-Plane sign convention)
    { 'sim/flightmodel/position/theta', 'A:PLANE PITCH DEGREES', 'degrees', -1 },
    { 'sim/flightmodel/position/true_theta', 'A:PLANE PITCH DEGREES', 'degrees', -1 },
    { 'sim/cockpit2/gauges/indicators/pitch_electric_deg_pilot', 'A:PLANE PITCH DEGREES', 'degrees', -1 },
    { 'sim/flightmodel/position/phi', 'A:PLANE BANK DEGREES', 'degrees', -1 },
    { 'sim/flightmodel/position/true_phi', 'A:PLANE BANK DEGREES', 'degrees', -1 },
    { 'sim/cockpit2/gauges/indicators/roll_electric_deg_pilot', 'A:PLANE BANK DEGREES', 'degrees', -1 },
    { 'sim/flightmodel/position/psi', 'A:PLANE HEADING DEGREES TRUE', 'degrees' },
    { 'sim/flightmodel/position/true_psi', 'A:PLANE HEADING DEGREES TRUE', 'degrees' },
    { 'sim/flightmodel/position/mag_psi', 'A:PLANE HEADING DEGREES MAGNETIC', 'degrees' },
    { 'sim/flightmodel/position/magpsi', 'A:PLANE HEADING DEGREES MAGNETIC', 'degrees' },
    -- KI-13 whiskey compass is circular-damped (~0.25 s) in B.pre(dt) across 360/0 wrap
    { 'sim/flightmodel/position/hpath', 'A:GPS GROUND TRUE TRACK', 'degrees' },
    { 'sim/flightmodel/position/magnetic_variation', 'A:MAGVAR', 'degrees' },
    { 'sim/flightmodel/position/P', 'A:ROTATION VELOCITY BODY Z', 'degrees per second', -1 },
    { 'sim/flightmodel/position/Q', 'A:ROTATION VELOCITY BODY X', 'degrees per second', -1 },
    { 'sim/flightmodel/position/R', 'A:ROTATION VELOCITY BODY Y', 'degrees per second' },
    { 'sim/flightmodel2/misc/AoA_angle_degrees', 'A:INCIDENCE ALPHA', 'degrees' },
    -- misc/slip only drives the EUP-53 ball.
    { 'sim/flightmodel/misc/slip', 'A:TURN COORDINATOR BALL', 'position', -8 },
    { 'sim/cockpit2/gauges/indicators/sideslip_degrees', 'A:INCIDENCE BETA', 'degrees', -1, nil, function(v)
      v = (v + 180) % 360 - 180
      if aget('A:AIRSPEED TRUE', 'knots') < 40 then return 0 end
      return v
    end },
    { 'sim/cockpit2/gauges/indicators/slip_deg', 'A:TURN COORDINATOR BALL', 'position', 8 },
    -- X-Plane's unit is needle deflection, 20 deg = standard rate 3 deg/s; EUP-53 shows it x 1.5.
    { 'sim/cockpit2/gauges/indicators/turn_rate_heading_deg_pilot', 'A:TURN INDICATOR RATE', 'degrees per second', 20 / 3, nil,
      function(v) return clamp(v, -40, 40) end },
    { 'sim/flightmodel2/misc/gforce_normal', 'A:G FORCE', 'gforce' },
    { 'sim/flightmodel2/misc/gforce_axil', 'A:ACCELERATION BODY Z', 'feet per second squared', -1 / 32.174 },
    { 'sim/flightmodel2/misc/gforce_side', 'A:ACCELERATION BODY X', 'feet per second squared', 1 / 32.174 },
    -- Weather & environment
    { 'sim/weather/barometer_sealevel_inhg', 'A:SEA LEVEL PRESSURE', 'inHg' },
    { 'sim/weather/temperature_ambient_c', 'A:AMBIENT TEMPERATURE', 'celsius' },
    { 'sim/cockpit2/temperature/outside_air_temp_degc', 'A:AMBIENT TEMPERATURE', 'celsius' },
    { 'sim/cockpit2/temperature/outside_air_LE_temp_degc', 'A:TOTAL AIR TEMPERATURE', 'celsius' },
    { 'sim/weather/wind_direction_degt', 'A:AMBIENT WIND DIRECTION', 'degrees' },
    { 'sim/weather/wind_speed_kt', 'A:AMBIENT WIND VELOCITY', 'knots' },
    { 'sim/cockpit2/gauges/indicators/wind_speed_kts', 'A:AMBIENT WIND VELOCITY', 'knots' },
    { 'sim/weather/precipitation_on_aircraft_ratio', 'A:AMBIENT PRECIP RATE', 'millimeters of water', 0.1, 0, function(v) return clamp(v, 0, 1) end },
    -- Clocks & calendar
    { 'sim/time/zulu_time_sec', 'E:ZULU TIME', 'seconds' },
    { 'sim/cockpit2/clock_timer/current_day', 'E:ZULU DAY OF MONTH', 'number', 1, 0, function(v) v = floor(v + 0.5); return v >= 1 and v or 15 end },
    { 'sim/cockpit2/clock_timer/current_month', 'E:ZULU MONTH OF YEAR', 'number', 1, 0, function(v) v = floor(v + 0.5); return (v >= 1 and v <= 12) and v or 6 end },
    -- Weight
    { 'sim/flightmodel/weight/m_total', 'A:TOTAL WEIGHT', 'kilograms' },
    -- m_fixed (total payload, kg) is summed over all payload stations in B.pre
    -- Radio navigation & marker beacons DME, CDI / GSI, VOR and ADF bearings: B.radioIn (held samples, no-signal values)
    { 'sim/cockpit2/radios/indicators/nav1_flag_from_to_pilot', 'A:NAV TOFROM', 'enum', 1, 1 },
    { 'sim/cockpit2/radios/indicators/nav2_flag_from_to_pilot', 'A:NAV TOFROM', 'enum', 1, 2 },
    { 'sim/cockpit/radios/nav1_CDI', 'A:NAV HAS GLIDE SLOPE', 'bool', 1, 1 },
    { 'sim/cockpit/radios/nav2_CDI', 'A:NAV HAS GLIDE SLOPE', 'bool', 1, 2 },
    -- GPS course for Felis' NVU/GPS switch: written in B.pre from the GNS430 only; the UNS-1 goes to the НВУ channel.
    { 'sim/cockpit/misc/outer_marker_lit', 'A:OUTER MARKER', 'bool' },
    { 'sim/cockpit/misc/middle_marker_lit', 'A:MIDDLE MARKER', 'bool' },
    { 'sim/cockpit/misc/inner_marker_lit', 'A:INNER MARKER', 'bool' },
    { 'sim/graphics/view/view_is_external', 'A:CAMERA STATE', 'enum', 1, 0, function(v) return v == 3 and 1 or 0 end },
  }) do
    rd(r[1], 0, r[2], r[3], r[5], r[4], 0, r[6])
  end
  -- N2 for Felis: X-Plane's N1 -> N2 curve at MSFS' actual N1.
  local N1_TO_N2 = {
    { 0, 0 }, { 34.5, 73.78 }, { 67.72, 89.46 }, { 68.27, 89.67 }, { 77.82, 93.1 }, { 83.2, 94.88 }, { 89.68, 96.94 },
    { 94.74, 98.47 }, { 98.32, 99.52 }, { 99.75, 99.95 }, { 101.77, 100.5 }, { 119.38, 105 },
  }
  R.N1_TO_N2 = N1_TO_N2  -- R.* for the harness
  function B.n2FromN1(n1, n2)
    local t = N1_TO_N2
    local x = n1
    local k = 2
    while k < #t and x > t[k][1] do k = k + 1 end
    local a, b = t[k - 1], t[k]
    local curve = a[2] + (b[2] - a[2]) * (x - a[1]) / (b[1] - a[1])
    local w = clamp((n1 - 30) / 4.5, 0, 1)
    return n2 + (curve - n2) * w
  end
  R.n2FromN1 = B.n2FromN1
  -- 3 engines: MSFS indices 1..3 -> Felis 0..2
  for n = 1, 3 do
    local i = n - 1
    rd('sim/flightmodel/engine/ENGN_N1_', i, 'A:TURB ENG N1', 'percent', n)
    rd('sim/flightmodel/engine/ENGN_N2_', i, 'A:TURB ENG N2', 'percent', n, 1, 0,
      function(v) return B.n2FromN1(aget('A:TURB ENG N1', 'percent', n), v) end)
    rd('sim/flightmodel2/engines/engine_is_burning_fuel', i, 'A:GENERAL ENG COMBUSTION', 'bool', n)
    rd('sim/flightmodel2/engines/starter_making_torque', i, 'A:GENERAL ENG STARTER ACTIVE', 'bool', n)
    rd('sim/cockpit2/engine/indicators/EGT_deg_C', i, 'A:GENERAL ENG EXHAUST GAS TEMPERATURE', 'celsius', n)
    rd('sim/cockpit2/engine/indicators/fuel_flow_kg_sec', i, 'A:TURB ENG FUEL FLOW PPH', 'pounds per hour', n, 1 / (KG_TO_LB * 3600))
    rd('sim/flightmodel/engine/ENGN_FF_', i, 'A:TURB ENG FUEL FLOW PPH', 'pounds per hour', n, 1 / (KG_TO_LB * 3600))
    rd('sim/cockpit2/engine/indicators/oil_pressure_psi', i, 'A:GENERAL ENG OIL PRESSURE', 'psi', n)
    rd('sim/flightmodel/engine/ENGN_oil_press_psi', i, 'A:GENERAL ENG OIL PRESSURE', 'psi', n)
    rd('sim/cockpit2/engine/indicators/oil_temperature_deg_C', i, 'A:GENERAL ENG OIL TEMPERATURE', 'celsius', n)
    rd('sim/flightmodel2/engines/thrust_reverser_deploy_ratio', i, 'A:TURB ENG REVERSE NOZZLE PERCENT', 'percent over 100', n)
  end
  -- Gear strut compression per gear (Felis 0 nose, 1 left main, 2 right main = flight_model.cfg point.0..2).
  rd('sim/flightmodel2/gear/tire_vertical_deflection_mtr', 0, 'A:CONTACT POINT COMPRESSION', 'percent over 100', 0, 0.300)
  rd('sim/flightmodel2/gear/tire_vertical_deflection_mtr', 1, 'A:CONTACT POINT COMPRESSION', 'percent over 100', 1, 0.400)
  rd('sim/flightmodel2/gear/tire_vertical_deflection_mtr', 2, 'A:CONTACT POINT COMPRESSION', 'percent over 100', 2, 0.400)
  -- Payload
  B.NST = 11
  -- kg share of a load with no Felis split (MSFS spawn defaults, stations 4-11)
  B.PL_DEFAULT = { 0, 0, 0, 1525, 825, 2025, 2175, 1875, 600, 741, 809 }
  R.PL_NST, R.PL_DEFAULT = B.NST, B.PL_DEFAULT
  function B.payloadSplit()
    local p = function(n) return max(0, get('sim/custom/payload/' .. n)) end
    local crew = p('crew_num')
    local s = {}
    for i = 1, B.NST do s[i] = 0 end
    s[1] = min(crew, 1) * 80
    s[2] = clamp(crew - 1, 0, 1) * 80
    s[3] = max(crew - 2, 0) * 80
    s[4] = p('cabin_num') * 75 + p('kitchens') + p('various')
    s[5] = p('zone_1') * 75
    s[6] = p('zone_2') * 75
    s[7] = p('zone_4') * 75
    s[8] = p('zone_5') * 75
    s[9] = p('zone_6') * 75
    s[10] = p('cargo_1')
    s[11] = p('cargo_2')
    return s
  end
  B.PL_TOL = 2.0  -- kg: MSFS keeps station weights in pounds
  B.PL_PERIOD = 1.0  -- s between station writes while Felis' gradual loading ramps m_fixed
  function B.payloadSync(force)
    local simSum = 0
    for st = 1, B.NST do simSum = simSum + (aget('A:PAYLOAD STATION WEIGHT', 'kilograms', st) or 0) end
    local fel = get('sim/flightmodel/weight/m_fixed')
    local pl = B.pl
    if not pl then
      -- first frame: MSFS' spawn load wins
      put('sim/flightmodel/weight/m_fixed', 0, simSum)
      B.pl = { f = simSum, s = simSum, t = -1e9 }
      return
    end
    if force or abs(fel - pl.f) > B.PL_TOL then
      -- Felis loaded or unloaded: wait for the period while it ramps, or push immediately when forced (fast load)
      if R.mode == 'normal' and (force or (R.t - pl.t) >= B.PL_PERIOD) then
        local s = B.payloadSplit()
        local sum = 0
        for i = 1, B.NST do sum = sum + s[i] end
        local k = sum > 0 and fel / sum or 0
        local dsum = 0
        for i = 1, B.NST do dsum = dsum + B.PL_DEFAULT[i] end
        local tot = 0
        for i = 1, B.NST do
          local w = sum > 0 and s[i] * k or fel * B.PL_DEFAULT[i] / dsum
          setA('A:PAYLOAD STATION WEIGHT', 'kilograms', w, i)
          tot = tot + w
        end
        pl.f, pl.s, pl.t = fel, tot, R.t
        R.log(1, 'payload: Felis %.0f kg -> MSFS stations', fel)
      end
    elseif abs(simSum - pl.s) > B.PL_TOL and (R.t - pl.t) >= B.PL_PERIOD then
      -- MSFS' weight menu changed (and not just our own write still arriving)
      put('sim/flightmodel/weight/m_fixed', 0, simSum)
      pl.f, pl.s = simSum, simSum
    end
  end
  local pi = math.pi
  local fanDeg = { 0, 0, 0 }
  local rateLast, rateDot = nil, { 0, 0, 0 }
  local RATE_REF = { 'P', 'Q', 'R' }
  -- Main-gear 6-wheel bogie tilt dynamics (front wheels droop to -11 deg in flight, level to runway on touchdown/rotation).
  local TRUCK_MAIN = {
    cmin = -11, air = -11, y0 = -5.8942, dy = 0.3960, dz = -0.2582,
    dF = { -0.2014, -0.1835, -0.1654, -0.1470, -0.1285, -0.1099, -0.0916, -0.0742, -0.0566, -0.0388, -0.0209, -0.0029 },
    dR = {  0.2013,  0.1836,  0.1659,  0.1483,  0.1309,  0.1135,  0.0955,  0.0768,  0.0581,  0.0396,  0.0212,  0.0030 },
    zF = { -0.8566, -0.8451, -0.8340, -0.8536, -0.8430, -0.8480, -0.8381, -0.8437, -0.8345, -0.8559, -0.8473, -0.8390 },
    zR = { -2.8973, -2.8925, -2.8875, -2.9125, -2.9069, -2.9160, -2.9097, -2.9183, -2.9113, -2.9345, -2.9269, -2.9190 },
  }
  -- Main gear contact points from flight_model.cfg (point.1 left, point.2 right; m, lat + = right)
  local TK = {
    [1] = { cp = 1, lat = -5.7516, cpy = -5.8948, cpz = -1.9721, stroke = 0.3940, smoke = 'TU_TYRE_SMOKE_L' },
    [2] = { cp = 2, lat =  5.7516, cpy = -5.8948, cpz = -1.9721, stroke = 0.3940, smoke = 'TU_TYRE_SMOKE_R' },
  }
  local TRK = { RET = 45, DAMP = -0.35, INERT = 360, VMAX = 180, REB = -0.8, PEN = 5 }
  local claw = { -11, -11 }
  local truckV = { 0, 0 }
  local truckTouch = { false, false }
  local truckBias = 0
  local WHEEL_R = 1.54 * 0.3048  -- flight_model.cfg main wheel radius (ft -> m)
  local wheelAng = { 0, 0 }
  local wheelPrev = {}
  local wheelSign = 1
  local function truckTyreMin(tk, H, ny, nz, nl, comp, c)
    local t = TRUCK_MAIN
    local n = #t.dF
    local x = clamp(c - t.cmin, 0, n - 1)
    local i = min(n - 1, floor(x) + 1)
    local u = x - (i - 1)
    local function at(a) return a[i] + u * (a[i + 1] - a[i]) end
    local dm, dz = comp * t.dy, comp * t.dz
    local base = H + ny * (t.y0 + dm) + nl * tk.lat
    return min(base + ny * at(t.dF) + nz * (at(t.zF) + dz), base + ny * at(t.dR) + nz * (at(t.zR) + dz))
  end
  -- Bogie angle range [lo, hi] where neither front nor rear axle penetrates the runway plane.
  local function truckLimits(tk, H, ny, nz, nl, comp)
    local t = TRUCK_MAIN
    local n, c0 = #t.dF, t.cmin
    local dm, dz = comp * t.dy, comp * t.dz
    local base = H + ny * (t.y0 + dm) + nl * tk.lat
    local function hF(i) return base + ny * t.dF[i] + nz * (t.zF[i] + dz) end
    local function hR(i) return base + ny * t.dR[i] + nz * (t.zR[i] + dz) end
    local hi, lo
    if hR(1) < 0 then hi = c0 else
      hi = c0 + n - 1
      for i = 1, n - 1 do
        local a, b = hR(i), hR(i + 1)
        if b < 0 then hi = c0 + i - 1 + a / (a - b); break end
      end
    end
    if hF(n) < 0 then lo = c0 + n - 1 else
      lo = c0
      for i = n, 2, -1 do
        local a, b = hF(i - 1), hF(i)
        if a < 0 then lo = c0 + i - 2 + (0 - a) / (b - a); break end
      end
    end
    if lo > hi then
      local c = c0 + n - 1
      for i = 1, n - 1 do
        local a, b = hF(i) - hR(i), hF(i + 1) - hR(i + 1)
        if a <= 0 and b >= 0 then c = c0 + i - 1 + (b > a and -a / (b - a) or 0); break end
      end
      if hF(1) - hR(1) > 0 then c = c0 end
      lo, hi = c, c
    end
    local loGround = lo > t.air
    local hiGround = hi < c0 + n - 1
    lo = max(lo, t.air)
    if hi < lo then hi = lo end
    return lo, hi, hiGround, loGround
  end
  -- Native fuel plant
  local NF = { pend = {}, inKg = {}, pumpT = -10, gndT = nil }
  local NF_PUMP = {  -- MSFS pump index -> Felis count of working pumps for that tank
    { 3, 'sim/custom/fuel/pump_tank4_work', 1 }, { 4, 'sim/custom/fuel/pump_tank2_right_work', 2 },
    { 5, 'sim/custom/fuel/pump_tank2_left_work', 3 }, { 6, 'sim/custom/fuel/pump_tank3_right_work', 4 },
    { 7, 'sim/custom/fuel/pump_tank3_left_work', 5 },
  }
  local NF_HOLD_S = 0.5  -- after a push, Felis keeps its own value this long so a not-yet-applied MSFS write is not read back
  function NF.pre()
    local tot = 0
    for i = 0, 5 do
      local p = NF.pend[i]
      local kg
      if p and (not p.sent or R.t - p.t < NF_HOLD_S) then kg = p.v
      else
        NF.pend[i] = nil
        kg = max(0, aget('A:FUELSYSTEM TANK WEIGHT', 'kilograms', i + 1))
      end
      NF.inKg[i] = kg; tot = tot + kg
      put('sim/flightmodel/weight/m_fuel', i, kg)
    end
    put('sim/flightmodel/weight/m_fuel_total', 0, tot)
  end
  local function nfPush(i, kg)
    local p = NF.pend[i] or {}
    p.v, p.sent, p.t = kg, false, R.t
    if R.mode == 'normal' then setA('A:FUELSYSTEM TANK WEIGHT', 'kilograms', kg, i + 1); p.sent = true end
    NF.pend[i] = p
  end
  function NF.post(dt)
    -- tanks Felis changed this frame (or pushes held back outside normal mode)
    local tol = (get('sim/custom/port/slow_load_active') >= 0.5 or get('sim/custom/payload/load_fast_btn') >= 0.5) and 0.1 or 1.0
    for i = 0, 5 do
      local kg = max(0, get('sim/flightmodel/weight/m_fuel', i))
      local p = NF.pend[i]
      if abs(kg - (NF.inKg[i] or kg)) > tol then nfPush(i, kg)
      elseif p and not p.sent and R.mode == 'normal' then setA('A:FUELSYSTEM TANK WEIGHT', 'kilograms', p.v, i + 1); p.sent = true; p.t = R.t end
    end
    if R.mode ~= 'normal' then return end
    -- transfer pumps into tank 1 follow Felis' porcioner / reserve transfer and its working pumps (1 Hz)
    local toT1 = get('sim/custom/port/fuel_xfer_t1') > 0.5
    if R.t - NF.pumpT >= 1.0 then
      NF.pumpT = R.t
      for _, e in ipairs(NF_PUMP) do
        local want = toT1 and get(e[2]) > 0.5
        local have = aget('A:FUELSYSTEM PUMP SWITCH', 'bool', e[1]) > 0.5
        if want ~= have then key(want and 'FUELSYSTEM_PUMP_ON' or 'FUELSYSTEM_PUMP_OFF', e[1]) end
      end
    end
    -- ground transfer from tanks 3 / 4 into tanks 2: moved here, once a second, at Felis' rate (working pumps x kg/s)
    if get('sim/custom/port/fuel_xfer_gnd') > 0.5 then
      NF.gndT = NF.gndT or R.t
      local el = R.t - NF.gndT
      if el >= 1.0 then
        NF.gndT = R.t
        local spd = max(0, get('sim/custom/port/fuel_pump_spd'))
        local kg = {}
        for i = 0, 5 do kg[i] = NF.inKg[i] or 0 end
        local moved = 0
        for _, e in ipairs({ NF_PUMP[1], NF_PUMP[4], NF_PUMP[5] }) do  -- tanks 4, 3R, 3L
          local i = e[3]
          local take = min(kg[i], max(0, get(e[2])) * spd * el)
          kg[i] = kg[i] - take; moved = moved + take
        end
        local takeL, takeR = kg[3] < 9500, kg[2] < 9500
        local n = (takeL and 1 or 0) + (takeR and 1 or 0)
        if n > 0 and moved > 0 then
          if takeL then kg[3] = kg[3] + moved / n end
          if takeR then kg[2] = kg[2] + moved / n end
          for _, i in ipairs({ 1, 4, 5, 2, 3 }) do if abs(kg[i] - (NF.inKg[i] or 0)) > 1e-3 then nfPush(i, kg[i]) end end
        end
      end
    else
      NF.gndT = nil
    end
  end
  -- Native MSFS attitude hold.
  local AN = { natP = false, natR = false, keyT = -10, modeT = -10, pitchEvt = false, refBadT = nil, diagT = -10, diagN = 0 }
  AN.MAX_PITCH = 20
  local AN_OTHER = {
    { 'A:AUTOPILOT HEADING LOCK', 'AP_HDG_HOLD_OFF' }, { 'A:AUTOPILOT ALTITUDE LOCK', 'AP_ALT_HOLD_OFF' },
    { 'A:AUTOPILOT NAV1 LOCK', 'AP_NAV1_HOLD_OFF' }, { 'A:AUTOPILOT APPROACH HOLD', 'AP_APR_HOLD_OFF' },
    { 'A:AUTOPILOT BACKCOURSE HOLD', 'AP_BC_HOLD_OFF' }, { 'A:AUTOPILOT VERTICAL HOLD', 'AP_PANEL_VS_OFF' },
    { 'A:AUTOPILOT FLIGHT LEVEL CHANGE', 'AP_FLIGHT_LEVEL_CHANGE_OFF' }, { 'A:AUTOPILOT WING LEVELER', 'AP_WING_LEVELER_OFF' },
    { 'A:AUTOPILOT AIRSPEED HOLD', 'AP_PANEL_SPEED_OFF' }, { 'A:AUTOPILOT MACH HOLD', 'AP_PANEL_MACH_OFF' },
  }
  B.AN = AN
  -- Live tuning.
  AN.WORK = TU154_WORK or '/work/tu154'
  AN.TUNE_FILE = AN.WORK .. '/ap_tune.txt'
  AN.TUNE_DEF = {
    mode = 'bridge',
    pitch_p = 0.078, pitch_i = 0.008, pitch_d = 0.117, pitch_lag = 0.10, pitch_rate = 0.5, pitch_lim = 0.31, pitch_roll = 0.0022,
    roll_p = 0.10, roll_i = 0.0, roll_d = 0.06, roll_lag = 0.10, roll_rate = 1.0, roll_lim = 0.40,
    i_lim = 0.10,
  }
  AN.TUNE_ORDER = { 'mode', 'pitch_p', 'pitch_i', 'pitch_d', 'pitch_lag', 'pitch_rate', 'pitch_lim', 'pitch_roll',
    'roll_p', 'roll_i', 'roll_d', 'roll_lag', 'roll_rate', 'roll_lim', 'i_lim' }
  AN.TUNE_NOTE = {
    mode = 'native = MSFS autopilot pitch / bank hold (gains fixed by MSFS); bridge = the PID below',
    pitch_p = 'elevator per deg of pitch error', pitch_i = 'elevator per deg*s (0: Felis trim does it)',
    pitch_d = 'elevator per deg/s of pitch rate (damping)', pitch_lag = 'servo lag, s', pitch_rate = 'max elevator change per s',
    pitch_lim = 'max elevator (yoke ratio)', pitch_roll = 'extra nose-up elevator per deg of bank (turns)',
    roll_p = 'ailerons per deg of bank error', roll_i = 'ailerons per deg*s', roll_d = 'ailerons per deg/s of roll rate',
    roll_lag = 'servo lag, s', roll_rate = 'max aileron change per s', roll_lim = 'max ailerons (yoke ratio)',
    i_lim = 'integrator limit (yoke ratio), both axes',
  }
  AN.tune, AN.tuneSrc, AN.tuneT = {}, nil, -10
  for k, v in pairs(AN.TUNE_DEF) do AN.tune[k] = v end
  function AN.tuneText(t)
    local L = { '# Tu-154M ABSU attitude holder tuning, read every second while flying.',
      '# key = value; a missing key keeps its default; # starts a comment. Delete the file to get the defaults back.' }
    for _, k in ipairs(AN.TUNE_ORDER) do L[#L + 1] = string.format('%s = %s   # %s', k, tostring(t[k]), AN.TUNE_NOTE[k]) end
    return table.concat(L, '\n') .. '\n'
  end
  function AN.parseTune(src)
    local t, bad = {}, {}
    for k, v in pairs(AN.TUNE_DEF) do t[k] = v end
    for line in (src .. '\n'):gmatch('([^\n]*)\n') do
      line = line:gsub('#.*', ''):gsub('\r', '')
      local k, v = line:match('^%s*([%w_]+)%s*=%s*(%S+)%s*$')
      if k then
        if AN.TUNE_DEF[k] == nil then bad[#bad + 1] = k
        elseif k == 'mode' then if v == 'native' or v == 'bridge' then t.mode = v else bad[#bad + 1] = k end
        else local n = tonumber(v); if n and n == n then t[k] = n else bad[#bad + 1] = k end end
      elseif line:match('%S') then bad[#bad + 1] = line end
    end
    return t, bad
  end
  function AN.loadTune(force)
    if not force and R.t - AN.tuneT < 1.0 then return end
    AN.tuneT = R.t
    local f = (R.rawopen or io.open)(AN.TUNE_FILE, 'rb')
    if not f then
      if AN.tuneSrc == nil then
        AN.tuneSrc = false
        local w = (R.rawopen or io.open)(AN.TUNE_FILE, 'wb')
        if w then w:write(AN.tuneText(AN.TUNE_DEF)); w:close(); R.log(1, 'ap_tune: wrote defaults to %s', AN.TUNE_FILE)
        else R.log(1, 'ap_tune: %s not writable, defaults in use', AN.TUNE_FILE) end
      end
      return
    end
    local src = f:read('*a') or ''; f:close()
    if src == AN.tuneSrc then return end
    AN.tuneSrc = src
    local t, bad = AN.parseTune(src)
    AN.tune = t
    local parts = {}
    for _, k in ipairs(AN.TUNE_ORDER) do parts[#parts + 1] = k .. '=' .. tostring(t[k]) end
    R.log(1, 'ap_tune: loaded %s%s', table.concat(parts, ' '), #bad > 0 and ('; ignored: ' .. table.concat(bad, ', ')) or '')
    AN.diagN = 0
  end
  -- one axis of the bridge holder: PID on (target - actual) and the body rate, first-order servo lag, rate and travel limit
  local function bpAxis(st, err, rate, ff, kp, ki, kd, lag, rmax, lim, ilim, dt)
    st.i = clamp((st.i or 0) + err * ki * dt, -ilim, ilim)
    local cmd = clamp(kp * err + st.i - kd * rate + ff, -lim, lim)
    local k = lag > 0 and min(1, dt / lag) or 1
    local want = st.out + (cmd - st.out) * k
    st.out = clamp(st.out + clamp(want - st.out, -rmax * dt, rmax * dt), -lim, lim)
    return st.out
  end
  AN.bpSt = { p = { out = 0 }, r = { out = 0 } }
  AN.bpP, AN.bpR = false, false
  function AN.resetHold(moved)
    -- a plain pause keeps the servo (a reset would step the surfaces to 0 in a turn); a pause whose attitude jumped anyway (> 3 deg, e.g. a map reposition without a teleport event) is treated as a move
    if not moved and AN.bpAtt then
      local th, ph = -aget('A:PLANE PITCH DEGREES', 'degrees'), -aget('A:PLANE BANK DEGREES', 'degrees')
      if abs(th - AN.bpAtt[1]) <= 3 and abs(ph - AN.bpAtt[2]) <= 3 then return end
    end
    if AN.bpP or AN.bpR then R.log(1, 'absu bridge holder reset (RUN entry): servo %.3f / %.3f -> 0', AN.bpSt.p.out, AN.bpSt.r.out) end
    AN.bpSt = { p = { out = 0, i = 0 }, r = { out = 0, i = 0 } }
    AN.bpP, AN.bpR, AN.bpFresh = false, false, true
  end
  function AN.bridgeHold(wantP, wantR, dt)
    local T = AN.tune
    local th, ph = -aget('A:PLANE PITCH DEGREES', 'degrees'), -aget('A:PLANE BANK DEGREES', 'degrees')
    local q, p = get('sim/flightmodel/position/Q'), get('sim/flightmodel/position/P')
    local iasKt = max(150, aget('A:AIRSPEED INDICATED', 'knots'))
    local qScale = clamp((220 / iasKt) ^ 1.3, 0.45, 1.35)
    AN.bpAtt = { th, ph }
    -- bumpless start.
    if wantP and not AN.bpP then
      local man = get('sim/custom/trimmers/int_pitch_trim') * (25 / 32) * (AN.hyd or 1)
      local curEl = AN.natP and aget('A:ELEVATOR POSITION', 'position') or (B.manSurf and B.manSurf.active and B.manSurf.p or man)
      AN.bpSt.p = { out = clamp(curEl - man, -1, 1), i = 0 }
    end
    if wantR and not AN.bpR then
      AN.bpSt.r = { out = clamp(AN.bpFresh and 0 or AN.natR and aget('A:AILERON POSITION', 'position') or B.sentStick.roll or 0, -1, 1), i = 0 }
    end
    if wantP or wantR then AN.bpFresh = false end
    if wantP then
      local err = get('sim/custom/port/absu_pitch_tgt') - th
      bpAxis(AN.bpSt.p, err, q, T.pitch_roll * abs(ph), T.pitch_p * qScale, T.pitch_i, T.pitch_d * qScale, T.pitch_lag, T.pitch_rate,
        T.pitch_lim, min(T.i_lim, 0.08), dt)
    end
    if wantR then
      local err = get('sim/custom/port/absu_roll_tgt') - ph
      bpAxis(AN.bpSt.r, err, p, 0, T.roll_p * qScale, T.roll_i, T.roll_d * qScale, T.roll_lag, T.roll_rate, T.roll_lim, T.i_lim, dt)
    end
    AN.bpP, AN.bpR = wantP, wantR
  end
  -- Series servo (Tu-154 RA-56 in series with the trim-effect mechanism): Felis' holder is given only the part of the MSFS elevator beyond what the yoke + its trim would give (elevMan, below).
  function AN.pre()
    local pilot = get('sim/custom/trimmers/int_pitch_trim') * (25 / 32) * (AN.hyd or 1)
    put('sim/custom/port/ap_elev', 0, clamp(aget('A:ELEVATOR POSITION', 'position') - pilot, -1, 1))
    put('sim/custom/port/ap_ail', 0, clamp(aget('A:AILERON POSITION', 'position'), -1, 1))
  end
  function AN.post(hyd, dt)
    AN.hyd = hyd
    AN.loadTune()
    local master = aget('A:AUTOPILOT MASTER', 'bool') > 0.5
    local air = aget('A:SIM ON GROUND', 'bool') < 0.5 and hyd > 0.5
    local wantP = air and get('sim/custom/absu/pitch_main_mode') == 2 and get('sim/custom/port/absu_pitch_ok') > 0.5
    local wantR = air and get('sim/custom/absu/roll_main_mode') == 2 and get('sim/custom/port/absu_roll_ok') > 0.5
    -- bridge mode: this holder flies, the MSFS autopilot is kept off
    local bridge = AN.tune.mode == 'bridge'
    if bridge then AN.bridgeHold(wantP, wantR, dt or 0.016) else AN.bpP, AN.bpR = false, false end
    local bpP, bpR = AN.bpP, AN.bpR
    if bridge then wantP, wantR = false, false end
    local want = wantP or wantR
    put('sim/custom/port/absu_native_cfg', 0, 1)
    -- read-only diagnostics for the SimConnect test script: Felis modes and trim command
    R.zout('TU_port_absu_pitch_mode', get('sim/custom/absu/pitch_main_mode'))
    R.zout('TU_port_absu_roll_mode', get('sim/custom/absu/roll_main_mode'))
    R.zout('TU_port_absu_trim_cmd', get('sim/custom/absu/absu_pitch_trimm'))
    R.zout('TU_port_absu_native', (AN.natP and 1 or 0) + (AN.natR and 2 or 0) + (AN.bpP and 4 or 0) + (AN.bpR and 8 or 0))
    R.zout('TU_port_absu_pitch_tgt', floor(get('sim/custom/port/absu_pitch_tgt') * 100 + 0.5) / 100)
    R.zout('TU_port_absu_roll_tgt', floor(get('sim/custom/port/absu_roll_tgt') * 100 + 0.5) / 100)
    -- MSFS refuses AUTOPILOT_ON without a powered CIRCUIT_AUTOPILOT (systems.cfg circuit.22): say so once per engage
    if want and not master then
      AN.waitT = AN.waitT or R.t
      if not AN.waitLogged and R.t - AN.waitT > 3.0 then
        AN.waitLogged = true
        R.log(1, 'absu native: AP master still off 3 s after STAB (available %d, circuit 22 on %d); Felis holds, trim held',
          aget('A:AUTOPILOT AVAILABLE', 'bool') > 0.5 and 1 or 0, aget('A:CIRCUIT ON', 'bool', 22) > 0.5 and 1 or 0)
      end
    else AN.waitT, AN.waitLogged = nil, false end
    if R.mode == 'normal' and R.t - AN.keyT >= 0.5 then
      if want and not master then B.selfApKeyT = R.t; key('AUTOPILOT_ON'); AN.keyT = R.t
      elseif not want and master then B.selfApKeyT = R.t; key('AUTOPILOT_OFF'); AN.keyT = R.t end
    end
    local natP, natR = wantP and master, wantR and master
    if natP ~= AN.natP or natR ~= AN.natR or bpP ~= AN.lastBpP or bpR ~= AN.lastBpR then
      R.log(1, 'absu native: pitch %d bank %d (master %d), bridge holder pitch %d bank %d', natP and 1 or 0,
        natR and 1 or 0, master and 1 or 0, bpP and 1 or 0, bpR and 1 or 0)
    end
    AN.natP, AN.natR, AN.lastBpP, AN.lastBpR = natP, natR, bpP, bpR
    -- Felis' holder shows MSFS' surface (and trims from it) whenever MSFS or the bridge holder flies the axis
    put('sim/custom/port/absu_native_p', 0, (natP or bpP) and 1 or 0)
    put('sim/custom/port/absu_native_r', 0, (natR or bpR) and 1 or 0)
    if bpP or bpR then AN.diag(nil, nil) end
    if not (want and master) then AN.refBadT = nil; return end
    if (aget('A:AUTOPILOT PITCH HOLD', 'bool') > 0.5) ~= wantP then setA('A:AUTOPILOT PITCH HOLD', 'bool', wantP and 1 or 0) end
    if (aget('A:AUTOPILOT BANK HOLD', 'bool') > 0.5) ~= wantR then setA('A:AUTOPILOT BANK HOLD', 'bool', wantR and 1 or 0) end
    local refP = -clamp(get('sim/custom/port/absu_pitch_tgt'), -AN.MAX_PITCH, AN.MAX_PITCH)
    local refR = -get('sim/custom/port/absu_roll_tgt')
    if wantP then
      -- the SimVar write first (as WT); if MSFS does not keep it for 1 s, AP_PITCH_REF_SET (value / 16384 x max_pitch)
      local back = aget('A:AUTOPILOT PITCH HOLD REF', 'degrees')
      if abs(back - (AN.lastRefP or refP)) > 0.5 then AN.refBadT = AN.refBadT or R.t else AN.refBadT = nil end
      if not AN.pitchEvt and AN.refBadT and R.t - AN.refBadT > 1.0 then
        AN.pitchEvt = true; R.log(1, 'absu native: pitch ref SimVar not kept (%.1f vs %.1f), using AP_PITCH_REF_SET', back, AN.lastRefP or refP)
      end
      if AN.pitchEvt then key('AP_PITCH_REF_SET', floor(refP / AN.MAX_PITCH * 16384 + 0.5))
      else setA('A:AUTOPILOT PITCH HOLD REF', 'degrees', refP) end
      AN.lastRefP = refP
    end
    if wantR then setA('A:AUTOPILOT BANK HOLD REF', 'degrees', refR) end
    if R.t - AN.modeT >= 1.0 then
      AN.modeT = R.t
      for _, m in ipairs(AN_OTHER) do
        if aget(m[1], 'bool') > 0.5 then key(m[2]); R.log(1, 'absu native: %s was on, sent %s', m[1], m[2]) end
      end
    end
    AN.diag(refP, refR)
  end
  function AN.diag(refP, refR)
    if AN.diagN >= 90 or R.t - AN.diagT < 2.0 then return end
    AN.diagT = R.t; AN.diagN = AN.diagN + 1
    R.log(1, 'absu nat [%s]: tgtP=%.1f pitch=%.1f refP=%s elev=%.3f q=%.2f | tgtR=%.1f bank=%.1f refR=%s ail=%.3f p=%.2f | trim=%.3f ias=%.0f',
      AN.tune.mode, get('sim/custom/port/absu_pitch_tgt'), -aget('A:PLANE PITCH DEGREES', 'degrees'),
      refP and string.format('%.1f/%.1f', refP, aget('A:AUTOPILOT PITCH HOLD REF', 'degrees')) or '-',
      aget('A:ELEVATOR POSITION', 'position'), get('sim/flightmodel/position/Q'),
      get('sim/custom/port/absu_roll_tgt'), -aget('A:PLANE BANK DEGREES', 'degrees'),
      refR and string.format('%.1f/%.1f', refR, aget('A:AUTOPILOT BANK HOLD REF', 'degrees')) or '-',
      aget('A:AILERON POSITION', 'position'), get('sim/flightmodel/position/P'),
      aget('A:ELEVATOR TRIM PCT', 'percent over 100'), aget('A:AIRSPEED INDICATED', 'knots'))
  end
  local trimSet = { seen = nil, seq = nil }
  local function trimCanMove()
    return get('sim/custom/elec/bus27_volt_left') > 13 and get('sim/custom/elec/bus27_volt_right') > 13
      and (get('sim/custom/elec/bus36_volt_left') > 30 or get('sim/custom/elec/bus36_volt_right') > 30)
      and get('sim/operation/failures/rel_trim_elv') ~= 6 and get('sim/custom/absu/pitch_main_mode') ~= 2
      and not (R.AZS and R.AZS.open.L_r02_c05 and R.AZS.open.R_r01_c10)  -- both main trim breakers open (azs.lua)
  end
  function B.trimIn()
    local v, n = R.zin('TU_port_pitch_trim_set'), R.zin('TU_port_pitch_trim_seq')
    if trimSet.seen ~= nil and (v ~= trimSet.seen or n ~= trimSet.seq) and v == v and trimCanMove() then
      put('sim/custom/trimmers/int_pitch_trim', 0, clamp(v, -0.6, 0.6))
    end
    trimSet.seen, trimSet.seq = v, n
  end
  function B.trimOut()
    R.zout('TU_port_trim_api', 1)  -- tells outside tools this interface exists
    R.zout('TU_port_pitch_trim',floor(get('sim/custom/trimmers/int_pitch_trim') * 10000 + 0.5) / 10000)
  end
  local ALL_FAILURE_REFS = {
    -- Engines
    'sim/custom/failures/engn_oil_leak_1', 'sim/custom/failures/engn_oil_leak_2', 'sim/custom/failures/engn_oil_leak_3',
    'sim/operation/failures/rel_oilpmp0', 'sim/operation/failures/rel_oilpmp1', 'sim/operation/failures/rel_oilpmp2',
    'sim/custom/failures/fuel_flowmeter_1_fail', 'sim/custom/failures/fuel_flowmeter_2_fail', 'sim/custom/failures/fuel_flowmeter_3_fail',
    'sim/operation/failures/rel_engfai0', 'sim/operation/failures/rel_engfai1', 'sim/operation/failures/rel_engfai2',
    'sim/operation/failures/rel_engfir0', 'sim/operation/failures/rel_engfir1', 'sim/operation/failures/rel_engfir2',
    'sim/operation/failures/rel_engfla0', 'sim/operation/failures/rel_engfla1', 'sim/operation/failures/rel_engfla2',
    'sim/operation/failures/rel_comsta0', 'sim/operation/failures/rel_comsta1', 'sim/operation/failures/rel_comsta2',
    'sim/custom/failures/eng_fuel_pmp_fail_1', 'sim/custom/failures/eng_fuel_pmp_fail_2', 'sim/custom/failures/eng_fuel_pmp_fail_3',
    'sim/operation/failures/rel_eng_lo0', 'sim/operation/failures/rel_eng_lo1', 'sim/operation/failures/rel_eng_lo2',
    'sim/operation/failures/rel_fuelfl0', 'sim/operation/failures/rel_fuelfl1', 'sim/operation/failures/rel_fuelfl2',
    'sim/operation/failures/rel_startr0', 'sim/operation/failures/rel_startr1', 'sim/operation/failures/rel_startr2',
    'sim/operation/failures/rel_ignitr0', 'sim/operation/failures/rel_ignitr1', 'sim/operation/failures/rel_ignitr2',
    'sim/operation/failures/rel_revers0', 'sim/operation/failures/rel_revers2',
    -- APU
    'sim/custom/failures/apu_start_fail', 'sim/custom/failures/apu_gen_fail', 'sim/custom/failures/apu_fail_oilt',
    'sim/custom/failures/apu_fail_egt', 'sim/custom/failures/apu_fail_fuel_left', 'sim/custom/failures/apu_fail',
    'sim/custom/failures/apu_press_fail',
    -- Electrics
    'sim/custom/failures/bat_1_fail', 'sim/custom/failures/bat_2_fail', 'sim/custom/failures/bat_3_fail', 'sim/custom/failures/bat_4_fail',
    'sim/custom/failures/bat_1_kz', 'sim/custom/failures/bat_2_kz', 'sim/custom/failures/bat_3_kz', 'sim/custom/failures/bat_4_kz',
    'sim/custom/failures/vu1_fail', 'sim/custom/failures/vu2_fail', 'sim/custom/failures/vu3_fail',
    'sim/custom/failures/tr1_fail', 'sim/custom/failures/tr2_fail',
    'sim/custom/failures/pts250_1_fail', 'sim/custom/failures/pts250_2_fail', 'sim/custom/failures/inv115_fail',
    'sim/operation/failures/rel_genera0', 'sim/operation/failures/rel_genera1', 'sim/operation/failures/rel_genera2',
    -- Controls & brakes
    'sim/custom/failures/flap_fail_left', 'sim/custom/failures/flap_fail_right',
    'sim/custom/failures/stab_eng_fail', 'sim/custom/failures/stab_automatic_fail', 'sim/custom/failures/slats_fail',
    'sim/custom/failures/ail_fail_left', 'sim/custom/failures/ail_fail_right',
    'sim/custom/failures/fail_spoil_inn_left', 'sim/custom/failures/fail_spoil_inn_right',
    'sim/custom/failures/fail_spoil_mid_left', 'sim/custom/failures/fail_spoil_mid_right',
    'sim/custom/failures/fail_spoil_out_left', 'sim/custom/failures/fail_spoil_out_right',
    'sim/custom/failures/rudder_fail', 'sim/custom/failures/elev_fail_left', 'sim/custom/failures/elev_fail_right',
    'sim/operation/failures/rel_lagear1', 'sim/operation/failures/rel_lagear2', 'sim/operation/failures/rel_lagear3',
    'sim/operation/failures/rel_gear_act', 'sim/operation/failures/rel_collapse1', 'sim/operation/failures/rel_collapse2', 'sim/operation/failures/rel_collapse3',
    'sim/operation/failures/rel_trim_rud', 'sim/operation/failures/rel_trim_ail', 'sim/operation/failures/rel_trim_elv',
    'sim/custom/failures/trim_emerg_elv_fail',
    'sim/operation/failures/rel_lbrakes', 'sim/operation/failures/rel_rbrakes',
    -- Anti-ice
    'sim/custom/antiice/ppd_3_heat_fail',
    'sim/operation/failures/rel_ice_inlet_heat', 'sim/operation/failures/rel_ice_inlet_heat2', 'sim/operation/failures/rel_ice_inlet_heat3',
    'sim/operation/failures/rel_ice_pitot_heat1', 'sim/operation/failures/rel_ice_pitot_heat2',
    'sim/operation/failures/rel_ice_surf_heat', 'sim/operation/failures/rel_ice_surf_heat2',
    'sim/custom/failures/rio_fail',
    'sim/custom/failures/window_heat_fail_1', 'sim/custom/failures/window_heat_fail_2', 'sim/custom/failures/window_heat_fail_3',
    -- Lights & hydro
    'sim/custom/failures/lan_lamp_fail_FL', 'sim/custom/failures/lan_lamp_fail_FR',
    'sim/custom/failures/lan_lamp_fail_WL', 'sim/custom/failures/lan_lamp_fail_WR',
    'sim/operation/failures/rel_lites_nav', 'sim/operation/failures/rel_lites_beac',
    'sim/custom/failures/hydro_leak_1', 'sim/custom/failures/hydro_leak_2', 'sim/custom/failures/hydro_leak_3', 'sim/custom/failures/hydro_leak_4',
    'sim/custom/failures/hydro_pump_fail_11', 'sim/custom/failures/hydro_pump_fail_12',
    'sim/custom/failures/hydro_pump_fail_2', 'sim/custom/failures/hydro_pump_fail_3',
    'sim/custom/failures/hydro_elec_fail_2', 'sim/custom/failures/hydro_elec_fail_3',
    -- Misc / avionics / fuel / KSKV / ABSU / radio / TKS
    'sim/custom/failures/diss_fail', 'sim/custom/failures/nvu_fail', 'sim/custom/failures/radar_fail',
    'sim/custom/failures/rsbn_fail', 'sim/custom/failures/taws_fail',
    'sim/custom/failures/acs1_fail', 'sim/custom/failures/acs2_fail', 'sim/custom/failures/acs3_fail',
    'sim/custom/failures/agr_fail', 'sim/custom/failures/bkk_fail',
    'sim/custom/failures/pitot1', 'sim/custom/failures/pitot2', 'sim/custom/failures/static1', 'sim/custom/failures/static2',
    'sim/custom/failures/mgv_fail', 'sim/custom/failures/rv1_fail', 'sim/custom/failures/rv2_fail',
    'sim/custom/failures/AOA', 'sim/custom/failures/uvid15_fail',
    'sim/operation/failures/rel_ss_alt', 'sim/operation/failures/rel_cop_alt', 'sim/operation/failures/rel_ss_tsi',
    'sim/operation/failures/rel_adc_comp', 'sim/operation/failures/rel_ss_ahz', 'sim/operation/failures/rel_cop_ahz',
    'sim/operation/failures/rel_stall_warn', 'sim/operation/failures/rel_ss_vvi', 'sim/operation/failures/rel_cop_vvi',
    'sim/custom/failures/fuel_porc_fail', 'sim/custom/failures/fuel_auto_fail', 'sim/custom/failures/fuel_level_fail',
    'sim/custom/failures/fuel_pump_2l_fail', 'sim/custom/failures/fuel_pump_2r_fail',
    'sim/custom/failures/fuel_pump_3l_fail', 'sim/custom/failures/fuel_pump_3r_fail',
    'sim/custom/failures/fuel_pump_1_fail', 'sim/custom/failures/fuel_pump_4_fail',
    'sim/custom/failures/fuel_meter_2l_fail', 'sim/custom/failures/fuel_meter_2r_fail',
    'sim/custom/failures/fuel_meter_3l_fail', 'sim/custom/failures/fuel_meter_3r_fail',
    'sim/custom/failures/fuel_meter_1_fail', 'sim/custom/failures/fuel_meter_4_fail', 'sim/custom/failures/fuel_meter_summ_fail',
    'sim/custom/failures/airbleed_1', 'sim/custom/failures/airbleed_2', 'sim/custom/failures/airbleed_3',
    'sim/custom/failures/psvp_fail_left', 'sim/custom/failures/psvp_fail_right',
    'sim/custom/failures/tth_left_fail', 'sim/custom/failures/tth_right_fail', 'sim/custom/failures/sard_valve_fail',
    'sim/custom/failures/absu_ra56_roll_fail', 'sim/custom/failures/absu_ra56_pitch_fail', 'sim/custom/failures/absu_ra56_yaw_fail',
    'sim/custom/failures/absu_at1_fail', 'sim/custom/failures/absu_at2_fail',
    'sim/custom/failures/absu_damp_roll_fail', 'sim/custom/failures/absu_damp_pitch_fail', 'sim/custom/failures/absu_damp_yaw_fail',
    'sim/custom/failures/absu_contr_roll_fail', 'sim/custom/failures/absu_contr_pitch_fail',
    'sim/custom/failures/absu_calc_toga_fail', 'sim/custom/failures/absu_calc_roll_fail', 'sim/custom/failures/absu_calc_pitch_fail',
    'sim/operation/failures/rel_adf1', 'sim/operation/failures/rel_adf2',
    'sim/custom/failures/nav1_fail', 'sim/custom/failures/nav2_fail',
    'sim/custom/failures/dme1_fail', 'sim/custom/failures/dme2_fail', 'sim/custom/failures/mrp_fail',
    'sim/operation/failures/rel_ss_dgy', 'sim/operation/failures/rel_cop_dgy',
    'sim/custom/failures/tks_km1_fail', 'sim/custom/failures/tks_km2_fail',
    'sim/custom/failures/tks_bgmk1_fail', 'sim/custom/failures/tks_bgmk2_fail',
  }
  function B.repairAll()
    put('sim/custom/port/repair_all', 0, 0)
    for _, ref in ipairs(ALL_FAILURE_REFS) do
      if R.handle(ref) then put(ref, 0, 0) end
    end
    if R.handle('sim/custom/eng/apu_oil_q') then put('sim/custom/eng/apu_oil_q', 0, 1) end
    R.log(1, 'repair_all: cleared all system failures')
  end
  function B.pre(dt)
    if get('sim/custom/port/repair_all') >= 0.5 then B.repairAll() end
    holdTick()
    B.trimIn()
    if cfg.absu == 'native' then AN.pre() end
    if cfg.surfaces ~= 'msfs' then B.stickIn() end
    if cfg.radios ~= 'msfs' then B.radioIn(dt) end
    if cfg.tcasTraffic ~= false then B.trafficIn() end
    -- Body angular accelerations (deg/s2) for the ABSU damping terms
    local r = { get('sim/flightmodel/position/P'), get('sim/flightmodel/position/Q'), get('sim/flightmodel/position/R') }
    if rateLast and dt > 0 then
      local k = min(1, dt / 0.1)
      for j = 1, 3 do
        rateDot[j] = rateDot[j] + ((r[j] - rateLast[j]) / dt - rateDot[j]) * k
        put('sim/flightmodel/position/' .. RATE_REF[j] .. '_dot', 0, rateDot[j])
      end
    end
    rateLast = r
    -- Circular low-pass filter (~0.25 s fluid damping) on KI-13 magnetic compass against frame jitter across 360/0
    local wcRaw = (aget('A:WISKEY COMPASS INDICATION DEGREES', 'degrees') or 0) % 360
    if B.ki13Hdg == nil or not (dt and dt > 0) then
      B.ki13Hdg = wcRaw
    else
      local dH = ((wcRaw - B.ki13Hdg + 540) % 360) - 180
      if abs(dH) > 45 then B.ki13Hdg = wcRaw
      else B.ki13Hdg = (B.ki13Hdg + dH * min(1, dt / 0.25)) % 360 end
    end
    put('sim/cockpit2/gauges/indicators/compass_heading_deg_mag', 0, B.ki13Hdg)
    -- Own position in the shim's local frame.
    local elev = get('sim/flightmodel/position/elevation')
    put('sim/flightmodel/position/local_x', 0, 0)
    put('sim/flightmodel/position/local_y', 0, elev)
    put('sim/flightmodel/position/local_z', 0, 0)
    put('sim/graphics/view/view_x', 0, 0)
    put('sim/graphics/view/view_y', 0, elev)
    put('sim/graphics/view/view_z', 0, 0)
    -- Main-gear 6-wheel bogie tilt + zero-delay touchdown wheel spin & front-tyre smoke
    do
      local d2r = pi / 180
      local th = -aget('A:PLANE PITCH DEGREES', 'degrees') * d2r  -- nose up
      local ph = -aget('A:PLANE BANK DEGREES', 'degrees') * d2r  -- right wing down
      local qd = -aget('A:ROTATION ACCELERATION BODY X', 'radians per second squared')
      local agl = aget('A:PLANE ALT ABOVE GROUND', 'meters')
      local ny, nz, nl = math.cos(th) * math.cos(ph), math.sin(th), -math.cos(th) * math.sin(ph)
      local comp, Hs, nOn = {}, 0, 0
      for g = 1, 2 do
        local tk = TK[g]
        comp[g] = clamp(aget('A:CONTACT POINT COMPRESSION', 'percent over 100', tk.cp), 0, 1)
        if comp[g] > 0 then
          Hs = Hs + (-comp[g] * tk.stroke - (ny * tk.cpy + nz * tk.cpz + nl * tk.lat))
          nOn = nOn + 1
        end
      end
      local Hgnd = nOn > 0 and (Hs / nOn) or nil
      if Hgnd and dt > 0 then
        truckBias = truckBias + (Hgnd - agl - truckBias) * min(1, dt)
      end
      for g = 1, 2 do
        local tk = TK[g]
        local H = Hgnd or (agl + truckBias)
        if comp[g] > 0 then
          H = -comp[g] * tk.stroke - (ny * tk.cpy + nz * tk.cpz + nl * tk.lat)
        end
        local lo, hi, hiG, loG = truckLimits(tk, H, ny, nz, nl, comp[g])
        if dt > 0 then
          local c, v = claw[g], truckV[g]
          local fpen, apen = max(0, c - hi) / dt, max(0, lo - c) / dt
          -- Apply pitch-acceleration inertia only when ground-limited; in free air hold fixed at -11 deg stop.
          local inert = (hiG or loG) and (qd * TRK.INERT) or 0
          v = v + (-TRK.RET + TRK.DAMP * v - inert) * dt
          v = clamp(v, -TRK.VMAX, TRK.VMAX)
          c = c + v * dt
          if c < lo then
            v = loG and (v * TRK.REB + apen * TRK.PEN) or max(v, 0)
            c = lo
          elseif c > hi then
            v = hiG and (v * TRK.REB - fpen * TRK.PEN) or min(v, 0)
            c = hi
          end
          claw[g], truckV[g] = c, v
        else
          claw[g] = clamp(claw[g], lo, hi)
        end
        truckTouch[g] = truckTyreMin(tk, H, ny, nz, nl, comp[g], claw[g]) <= 0.02
        put('sim/flightmodel2/gear/eagle_claw_angle_deg', g, claw[g])
      end
      -- Zero-delay wheel rotation & front-tyre touchdown smoke
      local gs = aget('A:GROUND VELOCITY', 'meters per second')
      local roll = gs / WHEEL_R * 180 / pi
      local rpmSide = { aget('A:LEFT WHEEL RPM', 'rpm'), aget('A:RIGHT WHEEL RPM', 'rpm') }
      put('sim/flightmodel2/gear/tire_rotation_angle_deg', 0, aget('A:WHEEL ROTATION ANGLE', 'degrees', 0) % 360)
      for g = 1, 2 do
        local a = aget('A:WHEEL ROTATION ANGLE', 'degrees', g) % 360
        local d = wheelPrev[g] and ((a - wheelPrev[g] + 540) % 360 - 180) or 0
        wheelPrev[g] = a
        if comp[g] > 0 and gs > 1 and abs(d) > 0.2 and abs(d) < 90 then
          wheelSign = d > 0 and 1 or -1
        end
        local spunUp = roll > 0.1 and (abs(rpmSide[g]) * 6 >= 0.5 * roll)
        if truckTouch[g] and not spunUp and dt > 0 then
          wheelAng[g] = (wheelAng[g] + wheelSign * roll * dt) % 360
        else
          wheelAng[g] = a
        end
        put('sim/flightmodel2/gear/tire_rotation_angle_deg', g, wheelAng[g])
        R.zout(TK[g].smoke, (truckTouch[g] and comp[g] <= 0 and gs > 20 and not spunUp) and 1 or 0)
      end
      local onGnd = aget('A:SIM ON GROUND', 'bool') > 0.5
      local g = aget('A:G FORCE', 'gforce')
      if g == 0 and onGnd then g = 1.0 end
      g = clamp(g, -1.0, 3.5)
      local iasKt = max(0, aget('A:AIRSPEED INDICATED', 'knots'))
      local wtKg = aget('A:TOTAL WEIGHT', 'kilograms')
      local wtFac = (wtKg > 1000) and clamp(wtKg / 78000, 0.78, 1.25) or 1.0
      local spo = clamp(max(get('sim/flightmodel/controls/wing1l_spo1def'), get('sim/flightmodel/controls/wing2l_spo2def')) / 45, 0, 1)
      local compM = 0.5 * (comp[1] + comp[2])
      local qFrac = clamp((iasKt / 138) ^ 2, 0, 1)
      local gearUnload = (compM > 0.001) and clamp(1 - compM / 0.34, 0, 1) or 0
      local liftFrac = onGnd and clamp(qFrac * max(0.22, gearUnload), 0, 0.92) or 1.0
      -- On the ground, upward G spikes come from wheel/runway impact rather than wing lift, so ground aerodynamic lift stays at 1 G while impact G throws the wingtips downward by inertia.
      local liftG = onGnd and 1.0 or g
      local gndInert = onGnd and (-0.25 * (g - 1.0)) or 0
      local deflTarget = -1.30 - 0.22 * g + gndInert + 0.92 * liftFrac * liftG * wtFac * (1 - 0.16 * spo)
      local wf = B.wf
      if not wf then
        wf = { x = deflTarget, v = 0, prevGnd = onGnd, lastAirVs = 0, ph1 = 0, ph2 = 0 }
        B.wf = wf
      end
      local dtw = (dt and dt > 0) and min(dt, 0.1) or 0
      if dtw > 0 then
        local vsMs = aget('A:VERTICAL SPEED', 'meters per second')
        if not onGnd then
          wf.lastAirVs = wf.lastAirVs + (min(0, vsMs) - wf.lastAirVs) * min(1, dtw * 8)
        elseif not wf.prevGnd and iasKt > 40 then
          -- Touchdown wing whip impulse scaled by sink rate at main-gear contact
          wf.v = wf.v - clamp(-wf.lastAirVs, 0.3, 4.0) * 3.0
          wf.lastAirVs = 0
        else
          wf.lastAirVs = 0
        end
        wf.prevGnd = onGnd
        -- Semi-implicit Euler (2 substeps when dt > 25 ms) for 2.35 Hz, zeta 0.28 first bending mode
        local wn, zeta = 14.77, 0.28
        local nSub = (dtw > 0.025) and 2 or 1
        local h = dtw / nSub
        for _ = 1, nSub do
          local acc = wn * wn * (deflTarget - wf.x) - 2 * zeta * wn * wf.v
          wf.v = wf.v + acc * h
          wf.x = wf.x + wf.v * h
        end
        wf.ph1 = (wf.ph1 + dtw * (22 + gs * 0.68)) % (2 * pi)
        wf.ph2 = (wf.ph2 + dtw * (37 + gs * 1.07)) % (2 * pi)
      end
      local shake = 0
      if onGnd and gs > 1.5 then
        local rollAmp = 0.032 * clamp((gs - 1.5) / 30, 0, 1) * (1 - 0.5 * liftFrac)
        shake = rollAmp * (0.65 * math.sin(wf.ph1) + 0.35 * math.sin(wf.ph2))
      elseif (not onGnd) and spo > 0.05 and iasKt > 100 then
        local bufAmp = 0.028 * spo * clamp((iasKt - 100) / 140, 0, 1)
        shake = bufAmp * (0.60 * math.sin(wf.ph1) + 0.40 * math.sin(wf.ph2))
      end
      put('sim/flightmodel2/wing/wing_tip_deflection_deg', 0, clamp(wf.x + shake, -2.3, 0.2))
    end
    -- Break down UTC seconds into hours / minutes / seconds for Felis clocks & KLN90
    local z = get('sim/time/zulu_time_sec')
    put('sim/cockpit2/clock_timer/zulu_time_hours', 0, floor(z / 3600) % 24)
    put('sim/cockpit2/clock_timer/zulu_time_minutes', 0, floor(z / 60) % 60)
    put('sim/cockpit2/clock_timer/zulu_time_seconds', 0, z % 60)
    put('harness/magvar', 0, get('sim/flightmodel/position/magnetic_variation'))
    -- Navigation sources.
    do
      local unsFitted = R.zin('TU_nav_uns_enabled') >= 0.5
      local unsPowered = unsFitted and aget('A:CIRCUIT ON', 'bool', 11) > 0.5
      local unsActive = unsPowered and aget('A:GPS IS ACTIVE WAY POINT', 'bool') > 0.5
      local unsValid = false
      if unsActive then
        local dtk = aget('A:GPS WP DESIRED TRACK', 'degrees') or 0
        local xtk = aget('A:GPS WP CROSS TRK', 'nautical miles') or 0
        local wpDist = aget('A:GPS WP DISTANCE', 'nautical miles') or 0
        local wpBrg = aget('A:GPS WP BEARING', 'degrees') or 0
        local cts = aget('A:GPS COURSE TO STEER', 'degrees') or 0
        local allZero = (dtk == 0 and xtk == 0 and wpDist == 0 and wpBrg == 0 and cts == 0)
        if not allZero then
          B.unsHadTrack = true
          B.unsZeroT = 0
          unsValid = true
          put('sim/custom/port/uns_dtk', 0, dtk)
          put('sim/custom/port/uns_xtk', 0, xtk)
        elseif B.unsHadTrack then
          B.unsZeroT = (B.unsZeroT or 0) + (dt and dt > 0 and min(dt, 0.25) or 0)
          if B.unsZeroT < 1.0 then
            unsValid = true
          else
            B.unsHadTrack = false
            put('sim/custom/port/uns_xtk', 0, 0)
          end
        else
          put('sim/custom/port/uns_xtk', 0, 0)
        end
      else
        B.unsHadTrack = false
        B.unsZeroT = 0
        put('sim/custom/port/uns_xtk', 0, 0)
      end
      put('sim/custom/port/uns_on', 0, unsFitted and 1 or 0)
      put('sim/custom/port/uns_valid', 0, unsValid and 1 or 0)
    end
    do
      local gnsOn = get('sim/custom/anim/show_gns') >= 0.5
        and aget('A:CIRCUIT ON', 'bool', 31) > 0.5
        and aget('A:CIRCUIT ON', 'bool', 1) > 0.5
      -- The GNS430 sets Dtk in degrees and Xtk in nautical miles (WT430B.js GNSExternalGuidancePublisher); the sim stores L: vars in base units and zget / lget return them raw: radians and metres.
      local gnsValid, dtkTrue, xtkNm = false, 0, 0
      if gnsOn then
        if R.zin('WT_Garmin_External_GPS_Steer_Command_Is_Valid_2') > 0.5 then
          gnsValid = true
          dtkTrue = math.deg(R.zin('WT_Garmin_External_GPS_Steer_Command_Dtk_2'))
          xtkNm = R.zin('WT_Garmin_External_GPS_Steer_Command_Xtk_2') / 1852
        elseif (R.lget('WT_Garmin_External_GPS_Steer_Command_Is_Valid:2') or 0) > 0.5 then
          gnsValid = true
          dtkTrue = math.deg(R.lget('WT_Garmin_External_GPS_Steer_Command_Dtk:2') or 0)
          xtkNm = (R.lget('WT_Garmin_External_GPS_Steer_Command_Xtk:2') or 0) / 1852
        end
      end
      if gnsValid then
        local magvar = get('sim/flightmodel/position/magnetic_variation')
        put('sim/cockpit/radios/gps_course_degtm', 0, (dtkTrue - magvar) % 360)
        put('sim/cockpit/radios/gps_hdef_dot', 0, -xtkNm / 0.8)
        put('sim/cockpit/radios/gps_fromto', 0, 1)
      else
        put('sim/cockpit/radios/gps_fromto', 0, 0)
        put('sim/cockpit/radios/gps_hdef_dot', 0, 0)
      end
    end
    local gcab = aget('A:GLASSCOCKPIT AUTOMATIC BRIGHTNESS', 'percent over 100') or 1
    put('sim/graphics/scenery/percent_lights_on', 0, max(0.25, clamp((0.8 - gcab) / 0.6, 0, 1)))
    if cfg.payload ~= 'msfs' then B.payloadSync()
    else  -- MSFS -> Felis only
      local payload = 0
      for st = 1, B.NST do payload = payload + (aget('A:PAYLOAD STATION WEIGHT', 'kilograms', st) or 0) end
      put('sim/flightmodel/weight/m_fixed', 0, payload)
    end
    -- Keep prop_mode[0..2] (cockpit reverser visibility) synced with ENGN_propmode[0..2] (1 forward, 3 reverse)
    for i = 0, 2 do
      local pm = get('sim/flightmodel/engine/ENGN_propmode', i)
      if pm ~= 1 and pm ~= 3 then pm = 1; put('sim/flightmodel/engine/ENGN_propmode', i, 1) end
      if i == 1 and pm ~= 1 then pm = 1; put('sim/flightmodel/engine/ENGN_propmode', 1, 1) end
      put('sim/cockpit2/engine/actuators/prop_mode', i, pm)
    end
    -- Engine fan rotation angle dataref (225 deg/s per % N1, 0..360; exterior 3D blades driven at 60 Hz in TU154.xml)
    for i = 0, 2 do
      local n1 = max(0, get('sim/flightmodel/engine/ENGN_N1_', i))
      fanDeg[i + 1] = (fanDeg[i + 1] + n1 * dt * 225) % 360
      put('sim/flightmodel2/engines/engine_rotation_angle_deg', i, fanDeg[i + 1])
    end
    if cfg.fuel == 'native' then NF.pre() end
  end
  local function toggleRev(idx)
    if get('sim/custom/controlls/throttle_lock') >= 0.2 then return end
    local cur = get('sim/flightmodel/engine/ENGN_propmode', idx)
    local nxt = (cur == 3) and 1 or 3
    put('sim/flightmodel/engine/ENGN_propmode', idx, nxt)
    put('sim/cockpit2/engine/actuators/prop_mode', idx, nxt)
    R.lever(idx + 1, 0, false, true)
  end
  B.defaults['sim/engines/thrust_reverse_toggle_1'] = function(phase) if phase == 0 then toggleRev(0) end end
  B.defaults['sim/engines/thrust_reverse_toggle_3'] = function(phase) if phase == 0 then toggleRev(2) end end
  B.defaults['sim/engines/thrust_reverse_toggle'] = function(phase)
    if phase == 0 then
      if get('sim/custom/controlls/throttle_lock') >= 0.2 then return end
      local anyRev = (get('sim/flightmodel/engine/ENGN_propmode', 0) == 3) or (get('sim/flightmodel/engine/ENGN_propmode', 2) == 3)
      local nxt = anyRev and 1 or 3
      put('sim/flightmodel/engine/ENGN_propmode', 0, nxt); put('sim/cockpit2/engine/actuators/prop_mode', 0, nxt)
      put('sim/flightmodel/engine/ENGN_propmode', 2, nxt); put('sim/cockpit2/engine/actuators/prop_mode', 2, nxt)
      R.lever(1, 0, false, true); R.lever(2, 0, false, true); R.lever(3, 0, false, true)
    end
  end
  B.defaults['sim/engines/throttle_up'] = function(phase)
    if phase == 0 or phase == 1 then for n = 1, 3 do R.lever(n, clamp(R.leverOf(n) + 0.02, 0, 1), false, true) end end
  end
  B.defaults['sim/engines/throttle_down'] = function(phase)
    if phase == 0 or phase == 1 then for n = 1, 3 do R.lever(n, clamp(R.leverOf(n) - 0.02, 0, 1), false, true) end end
  end
  -- Hardware axis & button handlers
  local function normAxis(v) return clamp((tonumber(v) or 0) / 16384, -1, 1) end
  local function normThrottle(v) return clamp(((tonumber(v) or -16384) + 16384) / 32768, 0, 1) end
  -- EX1 throttle axis: -16384..16384 linear to 0..1, as the SDK input templates (@S16KTo01 = (v + 16384) / 2 / 16384).
  local function normThrottleEx1(v) return clamp(((tonumber(v) or -16384) + 16384) / 32768, 0, 1) end
  -- MSFS axis events run opposite to the yoke / pedal SimVars and to X-Plane's ratios (+ = pulled back / right)
  local stickEv = { pitch = false, roll = false }
  B.keys.AXIS_ELEVATOR_SET = function(p0) stickEv.pitch = true; put('sim/cockpit2/controls/yoke_pitch_ratio', 0, -normAxis(p0)) end
  B.keys.AXIS_AILERONS_SET = function(p0) stickEv.roll = true; put('sim/cockpit2/controls/yoke_roll_ratio', 0, -normAxis(p0)) end
  B.keys.AXIS_RUDDER_SET = function(p0) put('sim/cockpit2/controls/yoke_heading_ratio', 0, -normAxis(p0)) end
  -- MSFS 2024 may handle the stick binding itself and send no axis event, only moving A:YOKE Y / X POSITION.
  B.sentStick = {}
  -- MSFS' autopilot moves A:YOKE Y / X itself: not read while it is on.
  function B.stickIn()
    local apOn = aget('A:AUTOPILOT MASTER', 'bool') > 0.5
    -- MSFS' yoke follows the elevator / ailerons we set: not pilot input while an ABSU hold (native or bridge) flies the axis
    if not stickEv.pitch then
      if apOn or (B.AN and (B.AN.natP or B.AN.bpP)) then
        put('sim/cockpit2/controls/yoke_pitch_ratio', 0, 0)
      else
        local y = clamp(aget('A:YOKE Y POSITION', 'position'), -1, 1)
        if not (B.sentStick.pitch and abs(y - B.sentStick.pitch) < 0.01) then put('sim/cockpit2/controls/yoke_pitch_ratio', 0, y) end
      end
    end
    if not stickEv.roll then
      if apOn or (B.AN and (B.AN.natR or B.AN.bpR)) then
        put('sim/cockpit2/controls/yoke_roll_ratio', 0, 0)
      else
        local x = clamp(aget('A:YOKE X POSITION', 'position'), -1, 1)
        if not (B.sentStick.roll and abs(x - B.sentStick.roll) < 0.01) then put('sim/cockpit2/controls/yoke_roll_ratio', 0, x) end
      end
    end
  end
  B.keys.ELEV_TRIM_UP = function() holdCmd('sim/flight_controls/pitch_trim_up') end
  B.keys.ELEV_TRIM_DN = function() holdCmd('sim/flight_controls/pitch_trim_down') end
  B.keys.AXIS_ELEV_TRIM_SET = function(p0) put('sim/custom/trimmers/int_pitch_trim', 0, normAxis(p0) * 0.5) end
  B.keys.AXIS_THROTTLE_SET = function(p0) local t = normThrottle(p0); for n = 1, 3 do R.lever(n, t, true) end end
  B.keys.AXIS_THROTTLE1_SET = function(p0) R.lever(1, normThrottle(p0), true) end
  B.keys.AXIS_THROTTLE2_SET = function(p0) R.lever(2, normThrottle(p0), true) end
  B.keys.AXIS_THROTTLE3_SET = function(p0) R.lever(3, normThrottle(p0), true) end
  B.keys.THROTTLE_AXIS_SET_EX1 = function(p0) local t = normThrottleEx1(p0); for n = 1, 3 do R.lever(n, t, true) end end
  B.keys.THROTTLE1_AXIS_SET_EX1 = function(p0) R.lever(1, normThrottleEx1(p0), true) end
  B.keys.THROTTLE2_AXIS_SET_EX1 = function(p0) R.lever(2, normThrottleEx1(p0), true) end
  B.keys.THROTTLE3_AXIS_SET_EX1 = function(p0) R.lever(3, normThrottleEx1(p0), true) end
  B.keys.THROTTLE_CUT = function()
    put('sim/flightmodel/engine/ENGN_propmode', 0, 1); put('sim/cockpit2/engine/actuators/prop_mode', 0, 1)
    put('sim/flightmodel/engine/ENGN_propmode', 2, 1); put('sim/cockpit2/engine/actuators/prop_mode', 2, 1)
    for n = 1, 3 do R.lever(n, 0, true, true) end
  end
  local function stepEngine(n, d, revAny)
    local i = n - 1
    if revAny == nil then revAny = (get('sim/flightmodel/engine/ENGN_propmode', 0) == 3 or get('sim/flightmodel/engine/ENGN_propmode', 2) == 3) end
    if n == 2 and revAny then
      R.lever(2, 0, true, true)
      return
    end
    local inRev = (n ~= 2) and (get('sim/flightmodel/engine/ENGN_propmode', i) == 3)
    local cur = R.leverOf(n)
    if inRev then
      -- In reverse mode, DECR (d < 0, e.g. F2) pulls further into reverse (lever 0 -> 1); INCR (d > 0, e.g. F3) reduces and stows at 0.
      local nxt = cur - d
      if nxt <= 0.0001 then
        put('sim/flightmodel/engine/ENGN_propmode', i, 1)
        put('sim/cockpit2/engine/actuators/prop_mode', i, 1)
        R.lever(n, 0, true, true)
      else
        R.lever(n, clamp(nxt, 0, 1), true, true)
      end
    elseif d < 0 and cur <= 0.001 and n ~= 2 and get('sim/custom/controlls/throttle_lock') < 0.2
        and aget('A:SIM ON GROUND', 'bool') > 0.5 then
      -- Pressing DECR (F2) past idle engages reverse on engines 1 & 3 and steps reverse thrust up; on the ground only, so holding F2 down to idle in flight cannot deploy the reversers.
      put('sim/flightmodel/engine/ENGN_propmode', i, 3)
      put('sim/cockpit2/engine/actuators/prop_mode', i, 3)
      R.lever(n, clamp(-d, 0, 1), true, true)
    else
      R.lever(n, clamp(cur + d, 0, 1), true, true)
    end
  end
  local function stepAll(d)
    local revAny = (get('sim/flightmodel/engine/ENGN_propmode', 0) == 3 or get('sim/flightmodel/engine/ENGN_propmode', 2) == 3)
    for n = 1, 3 do stepEngine(n, d, revAny) end
  end
  B.keys.THROTTLE_INCR = function() stepAll(0.03) end
  B.keys.THROTTLE_DECR = function() stepAll(-0.03) end
  B.keys.THROTTLE_REVERSE_THRUST_TOGGLE = function() R.cmd('sim/engines/thrust_reverse_toggle', 'once') end
  B.keys.THROTTLE_REVERSE_THRUST_HOLD = function(p0)
    local rev = (tonumber(p0) or 0) > 0 and 3 or 1
    if get('sim/custom/controlls/throttle_lock') < 0.2 then
      put('sim/flightmodel/engine/ENGN_propmode', 0, rev); put('sim/cockpit2/engine/actuators/prop_mode', 0, rev)
      put('sim/flightmodel/engine/ENGN_propmode', 2, rev); put('sim/cockpit2/engine/actuators/prop_mode', 2, rev)
    end
  end
  local spAxis
  B.keys.AXIS_SPOILER_SET = function(p0)
    local v = normThrottle(p0)
    if spAxis and abs(v - spAxis) < 0.02 then return end
    spAxis = v
    put('sim/cockpit2/controls/speedbrake_ratio', 0, v)
  end
  B.keys.SPOILERS_SET = function(p0) put('sim/cockpit2/controls/speedbrake_ratio', 0, clamp((tonumber(p0) or 0) / 16384, 0, 1)) end
  local FLAP_DETENTS = { 0, 0.25, 0.50, 0.75, 1.0 }
  local function stepFlap(dir)
    local cur = get('sim/cockpit2/controls/flap_ratio')
    local best = 1
    for i = 1, #FLAP_DETENTS do if abs(FLAP_DETENTS[i] - cur) < abs(FLAP_DETENTS[best] - cur) then best = i end end
    local nxt = clamp(best + dir, 1, #FLAP_DETENTS)
    put('sim/cockpit2/controls/flap_ratio', 0, FLAP_DETENTS[nxt])
    R.cmd(dir > 0 and 'sim/flight_controls/flaps_down' or 'sim/flight_controls/flaps_up', 'once')
  end
  B.keys.FLAPS_UP = function() put('sim/cockpit2/controls/flap_ratio', 0, 0) end
  B.keys.FLAPS_DOWN = function() put('sim/cockpit2/controls/flap_ratio', 0, 1) end
  B.keys.FLAPS_INCR = function() stepFlap(1) end
  B.keys.FLAPS_DECR = function() stepFlap(-1) end
  B.keys.AXIS_FLAPS_SET = function(p0) put('sim/cockpit2/controls/flap_ratio', 0, normThrottle(p0)) end
  B.keys.GEAR_TOGGLE = function() R.cmd('sim/flight_controls/landing_gear_toggle', 'once') end
  B.keys.GEAR_UP = function() R.cmd('sim/flight_controls/landing_gear_up', 'once') end
  B.keys.GEAR_DOWN = function() R.cmd('sim/flight_controls/landing_gear_down', 'once') end
  B.keys.AXIS_LEFT_BRAKE_SET = function(p0) put('sim/joystick/joy_mapped_axis_value', 6, normThrottle(p0)) end
  B.keys.AXIS_RIGHT_BRAKE_SET = function(p0) put('sim/joystick/joy_mapped_axis_value', 7, normThrottle(p0)) end
  B.keys.BRAKES = function() holdBrake('sim/flight_controls/brakes_regular') end
  B.keys.BRAKES_LEFT = function() holdBrake('sim/flight_controls/left_brake') end
  B.keys.BRAKES_RIGHT = function() holdBrake('sim/flight_controls/right_brake') end
  -- Felis toggles its lever; the parking-brake read-back in B.post waits 1.5 s so MSFS' own native toggle of the same key is not taken as a second toggle
  B.keys.PARKING_BRAKES = function() B.parkSentT = R.t; R.cmd('sim/flight_controls/brakes_toggle_max', 'once') end
  -- Autopilot / Autothrottle / TOGA hardware bindings
  local function disconnectAp()
    releaseCmd('sim/autopilot/fdir_on')
    put('sim/custom/buttons/console/absu_stab', 0, 0)
    releaseCmd('sim/autopilot/fdir_toggle')
    holdCmd('sim/autopilot/fdir_toggle', 0.12)
    if R.mcpClearAp then R.mcpClearAp() end
  end
  local function engageAp()
    releaseCmd('sim/autopilot/fdir_toggle')
    holdCmd('sim/autopilot/fdir_on', 0.12)
  end
  local function disconnectAt()
    releaseCmd('sim/autopilot/autothrottle_toggle')
    put('sim/custom/buttons/console/absu_stab_speed', 0, 0)
    if get('sim/custom/absu/stu_mode') > 2 then
      put('sim/custom/absu/stu_mode', 0, 2)
    end
    put('sim/custom/switchers/console/absu_speed_change', 0, 0)
    put('sim/custom/port/at_mach_on', 0, 0)
    if R.mcpClearAt then R.mcpClearAt(true) end
  end
  B.keys.AP_MASTER = function()
    local engaged = get('sim/custom/absu/roll_main_mode') == 2 or get('sim/custom/absu/pitch_main_mode') == 2
    local alarm = get('sim/custom/absu/absu_fail_signal') > 0.5
    if engaged or alarm then disconnectAp() else engageAp() end
  end
  B.keys.AUTOPILOT_ON = function()
    if R.t - (B.selfApKeyT or -99) < 0.15 then return end
    engageAp()
  end
  B.keys.AUTOPILOT_OFF = function()
    if R.t - (B.selfApKeyT or -99) < 0.15 then return end
    disconnectAp()
  end
  B.keys.AUTOPILOT_DISENGAGE_TOGGLE = disconnectAp
  B.keys.AUTOPILOT_DISENGAGE_SET = function(p0)
    if (tonumber(p0) or 1) ~= 0 then disconnectAp() end
  end
  B.keys.AUTO_THROTTLE_DISCONNECT = disconnectAt
  B.keys.AUTO_THROTTLE_ARM = function()
    local stu = get('sim/custom/absu/stu_mode')
    if stu >= 3 then
      holdCmd('sim/autopilot/autothrottle_toggle', 0.12)
      if R.mcpClearAt then R.mcpClearAt(false) end
    elseif stu == 2 then
      holdCmd('sim/autopilot/autothrottle_toggle', 0.12)
    else
      put('sim/custom/switchers/console/absu_speed_off', 0, 0)
      put('sim/custom/switchers/console/absu_speed_prepare_cap', 0, 1)
      put('sim/custom/switchers/console/absu_speed_prepare', 0, 1)
    end
  end
  B.keys.AUTO_THROTTLE_TO_GA = function() holdCmd('sim/engines/TOGA_power', 0.15) end
  -- The rest of MSFS's control events.
  local K = B.keys
  local function none() end
  local function u01(v) return clamp((tonumber(v) or 0) / 16383, 0, 1) end
  local function eng(e, n) e = tonumber(e) or 0; return e == 0 or e == n end
  local function setRev(idx, on)
    if get('sim/custom/controlls/throttle_lock') >= 0.2 then return end
    local m = on and 3 or 1
    put('sim/flightmodel/engine/ENGN_propmode', idx, m); put('sim/cockpit2/engine/actuators/prop_mode', idx, m)
    if on then R.lever(idx + 1, 0, true, true) end
  end
  local function step(n, d) stepEngine(n, d) end
  local function stepE(d) return function(e) for n = 1, 3 do if eng(e, n) then step(n, d) end end end end
  local function full(n) R.lever(n, 1, true, true) end
  local function cut(n) if n ~= 2 then setRev(n - 1, false) end R.lever(n, 0, true, true) end
  K.THROTTLE_SET = function(v) local t = u01(v); for n = 1, 3 do R.lever(n, t, true) end end
  K.THROTTLE_FULL = function() for n = 1, 3 do full(n) end end
  K.INCREASE_THROTTLE, K.DECREASE_THROTTLE = K.THROTTLE_INCR, K.THROTTLE_DECR
  K.THROTTLE_INCR_SMALL, K.THROTTLE_DECR_SMALL = stepE(0.01), stepE(-0.01)
  K.THROTTLE_INCREASE_EX1, K.THROTTLE_DECREASE_EX1 = stepE(0.03), stepE(-0.03)
  K.THROTTLE_INCREASE_SMALL_EX1, K.THROTTLE_DECREASE_SMALL_EX1 = stepE(0.01), stepE(-0.01)
  K.THROTTLE_FULL_EX1 = function(e) for n = 1, 3 do if eng(e, n) then full(n) end end end
  K.THROTTLE_CUT_EX1 = function(e) for n = 1, 3 do if eng(e, n) then cut(n) end end end
  -- SDK names (keyevents.lua); the reversers are on engines 1 and 3
  K.SET_THROTTLE_REVERSE_THRUST_ON = function() setRev(0, true); setRev(2, true) end
  K.SET_THROTTLE_REVERSE_THRUST_OFF = function() setRev(0, false); setRev(2, false) end
  for n = 1, 3 do
    K['THROTTLE' .. n .. '_SET'] = function(v) R.lever(n, u01(v), true) end
    K['THROTTLE' .. n .. '_FULL'], K['THROTTLE' .. n .. '_CUT'] = function() full(n) end, function() cut(n) end
    K['THROTTLE' .. n .. '_FULL_EX1'], K['THROTTLE' .. n .. '_CUT_EX1'] = K['THROTTLE' .. n .. '_FULL'], K['THROTTLE' .. n .. '_CUT']
    K['THROTTLE' .. n .. '_INCR'], K['THROTTLE' .. n .. '_DECR'] = function() step(n, 0.03) end, function() step(n, -0.03) end
    K['THROTTLE' .. n .. '_INCR_SMALL'], K['THROTTLE' .. n .. '_DECR_SMALL'] = function() step(n, 0.01) end, function() step(n, -0.01) end
    K['THROTTLE' .. n .. '_INCREASE_EX1'], K['THROTTLE' .. n .. '_DECREASE_EX1'] = K['THROTTLE' .. n .. '_INCR'], K['THROTTLE' .. n .. '_DECR']
    K['THROTTLE' .. n .. '_INCREASE_SMALL_EX1'], K['THROTTLE' .. n .. '_DECREASE_SMALL_EX1'] = K['THROTTLE' .. n .. '_INCR_SMALL'], K['THROTTLE' .. n .. '_DECR_SMALL']
    if n == 2 then  -- no reverser on the centre engine
      K.TOGGLE_THROTTLE2_REVERSE_THRUST, K.THROTTLE2_REVERSE_THRUST_HOLD = none, none
      K.SET_THROTTLE2_REVERSE_THRUST_ON, K.SET_THROTTLE2_REVERSE_THRUST_OFF = none, none
    else
      K['TOGGLE_THROTTLE' .. n .. '_REVERSE_THRUST'] = function() R.cmd('sim/engines/thrust_reverse_toggle_' .. n, 'once') end
      K['THROTTLE' .. n .. '_REVERSE_THRUST_HOLD'] = function(v) setRev(n - 1, (tonumber(v) or 1) ~= 0) end
      K['SET_THROTTLE' .. n .. '_REVERSE_THRUST_ON'] = function() setRev(n - 1, true) end
      K['SET_THROTTLE' .. n .. '_REVERSE_THRUST_OFF'] = function() setRev(n - 1, false) end
    end
  end
  -- Stick, pedals (X-Plane yoke ratios: + = pulled back / right)
  local function yoke(name, v) put('sim/cockpit2/controls/yoke_' .. name .. '_ratio', 0, clamp(v, -1, 1)) end
  local function nudge(name, d) return function() yoke(name, get('sim/cockpit2/controls/yoke_' .. name .. '_ratio') + d) end end
  K.ELEVATOR_SET, K.AILERON_SET, K.RUDDER_SET = K.AXIS_ELEVATOR_SET, K.AXIS_AILERONS_SET, K.AXIS_RUDDER_SET
  K.ELEV_UP, K.ELEV_DOWN = nudge('pitch', 0.02), nudge('pitch', -0.02)
  K.ELEVATOR_UP, K.ELEVATOR_DOWN = K.ELEV_UP, K.ELEV_DOWN
  K.AILERONS_LEFT, K.AILERONS_RIGHT = nudge('roll', -0.02), nudge('roll', 0.02)
  K.AILERON_LEFT, K.AILERON_RIGHT = K.AILERONS_LEFT, K.AILERONS_RIGHT
  K.RUDDER_LEFT, K.RUDDER_RIGHT = nudge('heading', -0.02), nudge('heading', 0.02)
  K.RUDDER_CENTER = function() yoke('heading', 0) end
  K.CENTER_AILER_RUDDER = function() yoke('roll', 0); yoke('heading', 0) end
  -- gamepad triggers: one analog value per trigger, pedal = right - left, centred when both are released
  local trig = { plus = 0, minus = 0, full = false }
  local function trigVal(v)
    v = tonumber(v) or 0
    if v < -8192 then trig.full = true end
    return trig.full and clamp((v + 16383) / 32766, 0, 1) or u01(v)
  end
  K.RUDDER_AXIS_PLUS = function(v) trig.plus = trigVal(v); yoke('heading', trig.plus - trig.minus) end
  K.RUDDER_AXIS_MINUS = function(v) trig.minus = trigVal(v); yoke('heading', trig.plus - trig.minus) end
  -- Trims: Felis' trim switches run while the command is held
  K.AILERON_TRIM_LEFT = function() holdCmd('sim/flight_controls/aileron_trim_left') end
  K.AILERON_TRIM_RIGHT = function() holdCmd('sim/flight_controls/aileron_trim_right') end
  K.RUDDER_TRIM_LEFT = function() holdCmd('sim/flight_controls/rudder_trim_left') end
  K.RUDDER_TRIM_RIGHT = function() holdCmd('sim/flight_controls/rudder_trim_right') end
  K.RUDDER_TRIM_RESET = function() R.cmd('sim/flight_controls/rudder_trim_center', 'once') end
  K.AILERON_TRIM_SET, K.RUDDER_TRIM_SET = none, none  -- Felis' trims are motor driven: no absolute position input
  -- Speedbrake, flaps, gear, brakes
  local SB = 'sim/cockpit2/controls/speedbrake_ratio'
  K.SPOILERS_ON, K.SPOILERS_OFF = function() put(SB, 0, 1) end, function() put(SB, 0, 0) end
  K.SPOILERS_TOGGLE = function() put(SB, 0, get(SB) > 0.05 and 0 or 1) end
  K.SPOILERS_INC, K.SPOILERS_DEC = function() put(SB, 0, clamp(get(SB) + 0.1, 0, 1)) end, function() put(SB, 0, clamp(get(SB) - 0.1, 0, 1)) end
  K.FLAPS_SET = function(v) put('sim/cockpit2/controls/flap_ratio', 0, u01(v)) end
  K.GEAR_SET = function(v)
    local d = (tonumber(v) or 0) > 0 and 1 or 0
    local e = B.gearEcho
    if e and e.v == d and (R.t or 0) - e.t < 1.0 then B.gearEcho = nil; return end
    R.cmd(d == 1 and 'sim/flight_controls/landing_gear_down' or 'sim/flight_controls/landing_gear_up', 'once')
  end
  -- BRAKE PARKING POSITION is not settable per the SDK simvar table (the write works on some sims only), so the PARKING_BRAKE_SET key event is the main path and the simvar write stays as a second one.
  function B.parkSet(on)
    key('PARKING_BRAKE_SET', on)
    setA('A:BRAKE PARKING POSITION', 'bool', on)
  end
  K.PARKING_BRAKE_SET = function(v) put('sim/custom/controll/parking_brake', 0, (tonumber(v) or 0) > 0 and 1 or 0) end
  -- Nose wheel tiller -> Felis' tiller axis; MSFS axis + = left, X-Plane + = right
  K.AXIS_STEERING_SET = function(v) R.S.axisInput(38, clamp(-(tonumber(v) or 0) / 16383, -1, 1)) end
  K.STEERING_INC, K.STEERING_DEC = none, none
  -- Barometric altimeter hotkeys (MSFS 2024 default ',' / MSFS 2020 'B' = BAROMETRIC, plus STD / KOHLSMAN)
  local function syncAltimetersHpa(hpa)
    hpa = floor(hpa + 0.5)
    local mmhg = clamp(floor(hpa * 0.75006168 + 0.5), 600, 800)
    put('sim/custom/gauges/alt/uvid_pressure_knob', 0, clamp(hpa, 787, 1075))
    put('sim/custom/gauges/alt/vbe_press_left', 0, clamp(hpa, 700, 1080))
    put('sim/custom/gauges/alt/vbe_press_right', 0, clamp(hpa, 700, 1080))
    put('sim/custom/gauges/alt/vd15_pressure_left', 0, mmhg)
    put('sim/custom/gauges/alt/vd15_pressure_right', 0, mmhg)
    put('sim/custom/gauges/alt/vd15_pressure_eng', 0, mmhg)
  end
  K.BAROMETRIC = function()
    local inhg = aget('A:SEA LEVEL PRESSURE', 'inHg')
    if inhg < 20 or inhg > 35 then inhg = get('sim/weather/barometer_sealevel_inhg') or 29.92 end
    if inhg < 20 or inhg > 35 then inhg = 29.92 end
    syncAltimetersHpa(inhg * 33.8638866667)
  end
  K.BAROMETRIC_STD_PRESSURE = function() syncAltimetersHpa(1013) end
  K.KOHLSMAN_SET = function(v)
    local mb = (tonumber(v) or 0) / 16
    if mb >= 700 and mb <= 1100 then syncAltimetersHpa(mb) end
  end
  K.KOHLSMAN_INC = function() syncAltimetersHpa((get('sim/custom/gauges/alt/uvid_pressure_knob') or 1013) + 1) end
  K.KOHLSMAN_DEC = function() syncAltimetersHpa((get('sim/custom/gauges/alt/uvid_pressure_knob') or 1013) - 1) end
  -- Swallowed: MSFS's mixture / propeller / condition axes would cut or change the native engines' fuel past Felis' stop cocks; THROTTLE4 has no engine
  for _, nm in ipairs({ 'AXIS_MIXTURE_SET', 'AXIS_PROPELLER_SET', 'AXIS_CONDITION_LEVER_SET', 'AXIS_THROTTLE4_SET', 'THROTTLE4_AXIS_SET_EX1' }) do K[nm] = none end
  for n = 1, 4 do K['AXIS_MIXTURE' .. n .. '_SET'], K['AXIS_PROPELLER' .. n .. '_SET'], K['AXIS_CONDITION_LEVER_' .. n .. '_SET'] = none, none, none end
  -- Exterior light potentiometers 60..75
  local LIGHT_POTS = {
    { 60, 'sim/cockpit2/switches/navigation_lights_on', 0, 1.0 },
    { 61, 'sim/custom/lights/white_light_left', 0, 1.0 },
    { 62, 'sim/custom/lights/white_light_right', 0, 1.0 },
    { 63, 'sim/cockpit2/switches/beacon_on', 0, 1.0 },
    { 64, 'sim/cockpit2/switches/landing_lights_switch', 6, 1.5 },
    { 65, 'sim/cockpit2/switches/landing_lights_switch', 7, 1.5 },
    { 66, 'sim/cockpit2/switches/landing_lights_switch', 8, 1.0 },
    { 67, 'sim/cockpit2/switches/landing_lights_switch', 9, 1.0 },
    { 68, 'sim/cockpit2/switches/landing_lights_switch', 4, 1.5 },
    { 69, 'sim/cockpit2/switches/landing_lights_switch', 5, 1.5 },
    { 70, 'sim/cockpit2/switches/spot_light_on', 0, 1.0 },
    { 71, 'sim/cockpit2/switches/generic_lights_switch', 0, 1.0 },
    { 72, 'sim/cockpit2/switches/generic_lights_switch', 1, 1.0 },
    { 73, 'sim/cockpit2/switches/generic_lights_switch', 2, 1.0 },
    { 74, 'sim/cockpit2/switches/generic_lights_switch', 3, 1.0 },
    { 75, 'sim/cockpit2/switches/generic_lights_switch', 4, 1.0 },
    { 76, 'sim/weapons/vx', 3, 1.5 },
    { 77, 'sim/weapons/vy', 3, 1.5 },
    { 78, 'sim/weapons/vz', 3, 1.5 },
    { 79, 'sim/weapons/x', 3, 1.5 },
    { 80, 'sim/weapons/y', 3, 1.5 },
    { 81, 'sim/weapons/z', 3, 1.5 },
    { 82, 'sim/weapons/L', 3, 1.5 },
    { 83, 'sim/weapons/Prad', 3, 1.0 },
  }
  local STARTER_EVT = { 'SET_STARTER1_HELD', 'SET_STARTER2_HELD', 'SET_STARTER3_HELD' }
  local STARTER_SET_EVT = { 'STARTER1_SET', 'STARTER2_SET', 'STARTER3_SET' }
  local IGN_EVT = { 'TURBINE_IGNITION_SWITCH_SET1', 'TURBINE_IGNITION_SWITCH_SET2', 'TURBINE_IGNITION_SWITCH_SET3' }
  local FUEL_VALVE_EVT = { 'SET_FUEL_VALVE_ENG1', 'SET_FUEL_VALVE_ENG2', 'SET_FUEL_VALVE_ENG3' }
  local MIX_RICH = { 'MIXTURE1_RICH', 'MIXTURE2_RICH', 'MIXTURE3_RICH' }
  local MIX_LEAN = { 'MIXTURE1_LEAN', 'MIXTURE2_LEAN', 'MIXTURE3_LEAN' }
  local lastFuelSync = 0
  local lastPumpSync = -10
  local lastStartDiag = -10
  local prevFuelKg = {}
  local lastGpsPower = -10
  -- Felis throttle -> MSFS throttle in percent, so that the commanded N1 is the one Felis' regime tables give for that lever and altitude (cfg.thrMap).
  local function interp(xs, ys, x)
    if x <= xs[1] then return ys[1] end
    for k = 2, #xs do
      if x <= xs[k] then return ys[k - 1] + (ys[k] - ys[k - 1]) * (x - xs[k - 1]) / (xs[k] - xs[k - 1]) end
    end
    return ys[#ys]
  end
  local AIR_IDLE_N1, AIR_IDLE_S = 41.8, 2.5
  local airIdle = { w = 0, t = nil }
  local function airIdleW()
    local now = R.t or 0
    if airIdle.t ~= now then
      local dt = airIdle.t and clamp(now - airIdle.t, 0, 0.2) or 0
      airIdle.t = now
      local tgt = aget('A:SIM ON GROUND', 'bool') > 0.5 and 0 or 1
      airIdle.w = clamp(airIdle.w + clamp(tgt - airIdle.w, -dt / AIR_IDLE_S, dt / AIR_IDLE_S), 0, 1)
    end
    return airIdle.w
  end
  function B.thrMapPct(use)
    local m = cfg.thrMap
    if not m then return clamp(use, 0, 1) * 100 end
    local a = clamp((get('sim/flightmodel/position/elevation') or 0) / m.altTop, 0, 1)
    local v = (use - m.hiBase * a) / (1 - (1 - m.hiSlope) * a)
    local taper = 1 - clamp((v - m.v[1]) / (m.v[2] - m.v[1]), 0, 1)
    local gnd = interp(m.v, m.gnd, v) + (AIR_IDLE_N1 - m.gnd[1]) * taper * airIdleW()
    local n1 = (1 - a) * gnd + a * interp(m.v, m.hi, v)
    return clamp((n1 - m.idle) / ((m.top or 100) - m.idle), 0, 1) * 100
  end
  R.thrMapPct = B.thrMapPct  -- for the harness
  -- Engine acceleration schedule.
  local FCU_RATE = { v = { 34.5, 45, 55, 65 }, r = { 2.8, 4.5, 8, 11 } }  -- %/s by S
  local FCU_TC = { v = { 34.5, 60, 85 }, s = { 1.5, 1.2, 1.0 } }
  local FCU_AIR, FCU_KC, FCU_LEAD = 1.4, 1.0, 1.0
  B.fcuS = {}
  function B.fcuPct(n, pct, dt)
    local m = cfg.thrMap
    if cfg.fcu == false or not m then return pct end
    local idle, top = m.idle, m.top or 100
    local want = idle + clamp(pct, 0, 100) / 100 * (top - idle)
    local n1 = aget('A:TURB ENG N1', 'percent', n)
    local S = B.fcuS[n]
    if not S or dt <= 0 or dt > 1 or aget('A:TURB ENG N2', 'percent', n) < 50 then B.fcuS[n] = n1; return pct end
    if want > S and S < n1 then S = n1 end
    if want > S then
      local k = 1 + (FCU_AIR - 1) * airIdleW()
      S = min(want, S + min(interp(FCU_RATE.v, FCU_RATE.r, S) * k, (want - S) * k / interp(FCU_TC.v, FCU_TC.s, S) + 0.05) * dt)
    else
      S = want
    end
    B.fcuS[n] = S
    if S >= want then return pct end
    local cmd = clamp(S + FCU_KC * (S - n1), idle, want + FCU_LEAD)
    return clamp((cmd - idle) / (top - idle), 0, 1) * 100
  end
  function B.thrMapRevPct(use, minLim)
    local m = cfg.thrMap
    if not m then return minLim * 100 * clamp(use, 0, 1) end
    local n1 = interp(m.v, m.gnd, clamp(use, 0, 1.1))
    local eff = clamp((n1 - m.idle) / ((m.top or 100) - m.idle), 0, 1)
    local pct = -eff / (m.revGain or 1.6) * 100
    if m.revFloor and pct > m.revFloor then pct = m.revFloor end
    return max(minLim * 100, pct)
  end
  local lastToDiag, toDiagN = -1e9, 0
  local absuW = { p = 0, r = 0 }
  B.manSurf = { p = 0, r = 0, y = 0, spIn = 0, srIn = 0, gnd = 1, active = false }
  local function stickExpo(x) return 0.70 * x + 0.30 * x * x * x end
  local function pitchStick(x)
    local ax = abs(x)
    return x * (0.64 + 0.56 * ax - 0.25 * ax * ax)
  end
  local function slew1(cur, tgt, k, rmax, dt)
    if not dt or dt <= 0 then return cur end
    local want = cur + (tgt - cur) * min(1, k * dt)
    local lim = rmax * dt
    return cur + clamp(want - cur, -lim, lim)
  end
  -- Yoke follow: one speed over the whole travel. slew1's proportional part made the last 0.32 of a full pull crawl.
  local function slewRate(cur, tgt, rmax, dt)
    if not dt or dt <= 0 then return cur end
    local lim = rmax * dt
    return cur + clamp(tgt - cur, -lim, lim)
  end
  local LP = 'sim/custom/lights/'
  local INT_KNOB_NAMES = {
    'mid_left_panel_int_set', 'left_panel_int_set', 'right_panel_int_set',
    'mid_right_panel_int_set', 'ovhd_panel_int_set',
  }
  local INT_KNOBS = {}
  for i = 1, #INT_KNOB_NAMES do INT_KNOBS[i] = { INT_KNOB_NAMES[i], LP .. INT_KNOB_NAMES[i] } end
  local FLOOD_KNOB_NAMES = {
    'left_panel_flood_set', 'right_panel_flood_set', 'front_panel_flood_set',
    'mid_panel_flood_set', 'ovhd_front_panel_flood_set', 'ovhd_back_panel_flood_set',
    'eng_panel_flood_set',
  }
  local FLOOD_KNOBS = {}
  for i = 1, #FLOOD_KNOB_NAMES do FLOOD_KNOBS[i] = { FLOOD_KNOB_NAMES[i], LP .. FLOOD_KNOB_NAMES[i] } end
  local STUB_CIRCUITS = { 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 22, 23, 24, 25, 26, 27, 28, 29, 30 }
  local POT_KEYS = {}
  for i = 1, #LIGHT_POTS do POT_KEYS[i] = 'pot_' .. LIGHT_POTS[i][1] end
  -- One-click Cold & Dark reset driven by EFB button (TU_reset_state -> sim/custom/reset_state)
  local COLD_DARK_OFF = {
    'switchers/eng/apu_gen_on', 'switchers/eng/apu_main_switch', 'switchers/eng/apu_start_mode',
    'switchers/eng/gpu_on', 'switchers/eng/bus27_vu1', 'switchers/eng/bus27_vu2',
    'switchers/eng/bus27_connect', 'switchers/eng/bus36_tr_left_to_right',
    'switchers/eng/gen_1_on', 'switchers/eng/gen_2_on', 'switchers/eng/gen_3_on',
    'switchers/eng/bat1_on', 'switchers/eng/bat2_on', 'switchers/eng/bat3_on', 'switchers/eng/bat4_on',
    'switchers/eng/hydro_el_pump_2', 'switchers/eng/hydro_el_pump_3',
    'switchers/eng/antiice_wing', 'switchers/eng/antiice_slats',
    'switchers/eng/antiice_eng_1', 'switchers/eng/antiice_eng_2', 'switchers/eng/antiice_eng_3',
    'switchers/eng/door_heat', 'switchers/eng/galley_heat', 'switchers/eng/lavatory_heat', 'switchers/eng/soi21_on',
    'switchers/eng/fire_main_switch', 'switchers/eng/gear_fan',
    'switchers/eng/msrp_main_switch', 'switchers/eng/msrp_mlp_1', 'switchers/eng/msrp_mlp_2',
    'switchers/eng/water_compressor_1', 'switchers/eng/water_compressor_2', 'switchers/eng/water_meter', 'switchers/eng/tail_temp_signal',
    'switchers/fuel/pump_tank1_1', 'switchers/fuel/pump_tank1_2', 'switchers/fuel/pump_tank1_3', 'switchers/fuel/pump_tank1_4',
    'switchers/fuel/pump_tank2_left', 'switchers/fuel/pump_tank2_right',
    'switchers/fuel/pump_tank3_left', 'switchers/fuel/pump_tank3_right', 'switchers/fuel/pump_tank4',
    'switchers/fuel/fuel_flow_on', 'switchers/fuel/fuel_flow_mode', 'switchers/fuel/fuel_level',
    'switchers/fuel/fuel_meter_on', 'switchers/fuel/fuel_meter_mech_on',
    'switchers/fuel/fire_valve_1', 'switchers/fuel/fire_valve_2', 'switchers/fuel/fire_valve_3',
    'switchers/fuel/fire_valve_1_cap', 'switchers/fuel/fire_valve_2_cap', 'switchers/fuel/fire_valve_3_cap',
    'switchers/airbleed/eng_valve_1', 'switchers/airbleed/eng_valve_2', 'switchers/airbleed/eng_valve_3',
    'switchers/airbleed/psvp_left_on', 'switchers/airbleed/psvp_right_on',
    'switchers/console/buster_on_1', 'switchers/console/buster_on_2', 'switchers/console/buster_on_3',
    'switchers/console/absu_roll_ch_on', 'switchers/console/absu_pitch_ch_on',
    'switchers/console/absu_needles_on', 'switchers/console/absu_speed_prepare',
    'switchers/console/nvu_power_on', 'switchers/console/rls_on',
    'switchers/ovhd/sau_stu_on', 'switchers/ovhd/pitot_heat_1', 'switchers/ovhd/pitot_heat_2', 'switchers/ovhd/pitot_heat_3',
    'switchers/ovhd/window_heat_1', 'switchers/ovhd/window_heat_2', 'switchers/ovhd/window_heat_3',
    'switchers/ovhd/pkp_left_on', 'switchers/ovhd/pkp_right_on', 'switchers/ovhd/mgv_contr', 'switchers/ovhd/bkk_on',
    'switchers/ovhd/svs_on', 'switchers/ovhd/svs_heat', 'switchers/ovhd/tks_on_1', 'switchers/ovhd/tks_on_2',
    'switchers/ovhd/tks_corr_1', 'switchers/ovhd/tks_corr_2', 'switchers/ovhd/stabil_ga_main', 'switchers/ovhd/stabil_ga_reserv',
    'switchers/ovhd/agr_on', 'switchers/ovhd/eup_on', 'switchers/ovhd/var_left', 'switchers/ovhd/var_right',
    'switchers/ovhd/uvid_on', 'switchers/ovhd/auasp_on', 'switchers/ovhd/vbe_1_on', 'switchers/ovhd/vbe_2_on',
    'switchers/ovhd/rv5_1_on', 'switchers/ovhd/rv5_2_on', 'switchers/ovhd/vhf_1_on', 'switchers/ovhd/vhf_2_on',
    'switchers/ovhd/micron_1_on', 'switchers/ovhd/micron_2_on', 'switchers/ovhd/spu_on', 'switchers/ovhd/sgs_on',
    'switchers/ovhd/sd75_1_on', 'switchers/ovhd/sd75_2_on', 'switchers/ovhd/mars_on',
    'switchers/ovhd/curs_np_on_1', 'switchers/ovhd/curs_np_on_2', 'switchers/ovhd/rsbn_on', 'switchers/ovhd/rsbn_recon',
    'switchers/ovhd/diss_on', 'switchers/ovhd/nvu_calc_set', 'switchers/ovhd/kln_on', 'switchers/kln_power_knob',
    'switchers/ovhd/tcas_on', 'switchers/tcas/tcas_mode', 'switchers/ovhd/transponder_mode', 'switchers/ovhd/tra_67_on',
    'switchers/ovhd/arm406', 'switchers/ovhd/sign_belts', 'switchers/ovhd/sign_nosmoke', 'switchers/ovhd/sign_exit',
    'lights/nav_lights_set', 'lights/strobe_set', 'lights/landing_ext_set_L', 'lights/landing_ext_set_R',
    'lights/landing_mode_set_L', 'lights/landing_mode_set_R', 'lights/wing_light_set', 'lights/tail_light_set',
  }
  function B.applyColdDark()
    put('sim/custom/reset_state', 0, 0)
    local onGnd = aget('A:SIM ON GROUND', 'bool') > 0.5
    local gsKt = aget('A:GROUND VELOCITY', 'knots')
    if (not onGnd) or gsKt > 2.0 then
      R.log(1, 'cold & dark reset refused (onGnd=%d gs=%.1f kt)', onGnd and 1 or 0, gsKt)
      return
    end
    if aget('A:AUTOPILOT MASTER', 'bool') > 0.5 then B.selfApKeyT = R.t; key('AUTOPILOT_OFF') end
    for n = 1, 3 do
      local i = n - 1
      R.lever(n, 0, true, true)
      put('sim/flightmodel/engine/ENGN_thro', i, 0)
      put('sim/flightmodel/engine/ENGN_propmode', i, 1)
      put('sim/cockpit2/engine/actuators/prop_mode', i, 1)
      put('sim/cockpit2/engine/actuators/mixture_ratio', i, 0)
      put('sim/cockpit2/engine/actuators/igniter_on', i, 0)
      put('sim/custom/start/fuel_in_' .. n, 0, 0)
      put('sim/flightmodel2/engines/engine_is_burning_fuel', i, 0)
      put('sim/flightmodel/engine/ENGN_N1_', i, 0)
      put('sim/flightmodel/engine/ENGN_N2_', i, 0)
      put('sim/custom/switchers/eng/gauges_on_' .. n .. '_cap', 0, 1)
      put('sim/custom/switchers/eng/gauges_on_' .. n, 0, 0)
      setA('A:GENERAL ENG THROTTLE LEVER POSITION', 'percent', 0, n)
      for _, axis in ipairs({ 'rud', 'ail', 'elev' }) do
        put('sim/custom/switchers/eng/hydro_ra56_' .. axis .. '_' .. n, 0, 0)
      end
    end
    put('sim/custom/eng/apu_n1', 0, 0)
    put('sim/custom/anim/apu_doors', 0, 0)
    put('sim/custom/eng/apu_air_doors', 0, 0)
    put('sim/custom/anim/gpu_present', 0, 0)
    put('sim/custom/anim/gpu_work', 0, 0)
    for _, rel in ipairs(COLD_DARK_OFF) do put('sim/custom/' .. rel, 0, 0) end
    put('sim/custom/absu/roll_main_mode', 0, 0)
    put('sim/custom/absu/pitch_main_mode', 0, 0)
    put('sim/custom/absu/roll_sub_mode', 0, 0)
    put('sim/custom/absu/pitch_sub_mode', 0, 0)
    put('sim/custom/port/mcp_pitch_on', 0, 0)
    put('sim/cockpit2/controls/speedbrake_ratio', 0, 0)
    put('sim/cockpit2/controls/flap_ratio', 0, 0)
    put('sim/custom/controll/parking_brake', 0, 1)
    B.parkSet(1)
    put('sim/custom/anim/gear_blocks', 0, 1)
    put('sim/custom/anim/engine_caps', 0, 1)
    put('sim/custom/anim/sensors_caps', 0, 1)
    put('sim/custom/anim/ladder_1_call', 0, 0)
    put('sim/custom/anim/ladder_2_call', 0, 0)
    put('sim/custom/anim/catering_call', 0, 0)
    put('sim/custom/anim/fuel_tanker_call', 0, 0)
    R.log(1, 'cold & dark reset applied')
  end
  function B.post(dt)
    local S = R.S
    if get('sim/custom/reset_state') > 0.5 then B.applyColdDark() end
    B.trimOut()
    -- Engines 1..3: starter hold/set, turbine igniter, MSFS FUEL_SYSTEM pumps/valves + mixture cutoff, throttle & reverse
    if cfg.engines ~= 'msfs' then
      local anyFeed, activeStart = false, 0
      for n = 1, 3 do
        local i = n - 1
        local held = S.heldByLua['sim/starters/engage_starter_' .. n] and 1 or 0
        if held == 1 then activeStart = n end
        if changed('starter_' .. n, held) then
          key(STARTER_EVT[n], held)
          if held == 0 then key(STARTER_SET_EVT[n], 0) end
        end
        local ign = (get('sim/cockpit2/engine/actuators/igniter_on', i) > 0.5) and 1 or 0
        if changed('ign_' .. n, ign) then
          key(IGN_EVT[n], ign > 0 and 2 or 0)
        end
        local noCut = (get('sim/operation/failures/rel_fuepmp' .. i) == 0)
          and (get('sim/operation/failures/rel_engfai' .. i) ~= 6)
        local fuelIn = (get('sim/custom/start/fuel_in_' .. n) > 0.5)
        local litOrIgn = (ign == 1) or (get('sim/flightmodel2/engines/engine_is_burning_fuel', i) > 0.5)
        local allowFuel = (noCut and (fuelIn or litOrIgn)) and 1 or 0
        if allowFuel == 1 or held == 1 then anyFeed = true end
        if changed('eng_fuel_' .. n, allowFuel) then
          key(allowFuel == 1 and 'FUELSYSTEM_VALVE_OPEN' or 'FUELSYSTEM_VALVE_CLOSE', n)
          key(FUEL_VALVE_EVT[n], allowFuel)
          key(allowFuel == 1 and MIX_RICH[n] or MIX_LEAN[n], 0)
          setA('A:GENERAL ENG MIXTURE LEVER POSITION', 'percent', allowFuel * 100, n)
        end
      end
      -- Ensure MSFS Tank 1 collector boost pumps (Pump.1 & Pump.2) run whenever starting or feeding engines (rate-limited 1 Hz)
      if anyFeed and R.mode == 'normal' and (R.t - lastPumpSync) >= 1.0 then
        lastPumpSync = R.t
        if aget('A:FUELSYSTEM PUMP SWITCH', 'bool', 1) < 0.5 then key('FUELSYSTEM_PUMP_ON', 1) end
        if aget('A:FUELSYSTEM PUMP SWITCH', 'bool', 2) < 0.5 then key('FUELSYSTEM_PUMP_ON', 2) end
      end
      -- Compact start diagnostic (every 5 s ONLY while a starter is held) for live MSFS verification
      if activeStart > 0 and R.mode == 'normal' and (R.t - lastStartDiag) >= 5.0 then
        lastStartDiag = R.t
        local n = activeStart
        R.log(1, 'eng start diag #%d: bat=%d busV=%.1f cSt=%d cFp=%d stSw=%d stAct=%d ign=%d ignSw=%d vSw=%d vOp=%.2f fVlv=%d pAct=%d engP=%.1f engFP=%.1f fAv=%d ff=%.0f mix=%.0f cond=%.2f n2=%.1f cN2=%.1f n1=%.1f egt=%.0f comb=%d',
          n,
          aget('A:ELECTRICAL MASTER BATTERY', 'bool', 1) > 0.5 and 1 or 0,
          aget('A:ELECTRICAL MAIN BUS VOLTAGE', 'volts', 1),
          aget('A:CIRCUIT ON', 'bool', 11 + n) > 0.5 and 1 or 0,
          aget('A:CIRCUIT ON', 'bool', 15) > 0.5 and 1 or 0,
          aget('A:GENERAL ENG STARTER', 'bool', n) > 0.5 and 1 or 0,
          aget('A:GENERAL ENG STARTER ACTIVE', 'bool', n) > 0.5 and 1 or 0,
          aget('A:TURB ENG IS IGNITING', 'bool', n) > 0.5 and 1 or 0,
          aget('A:TURB ENG IGNITION SWITCH EX1', 'number', n),
          aget('A:FUELSYSTEM VALVE SWITCH', 'bool', n) > 0.5 and 1 or 0,
          aget('A:FUELSYSTEM VALVE OPEN', 'percent over 100', n),
          aget('A:GENERAL ENG FUEL VALVE', 'bool', n) > 0.5 and 1 or 0,
          aget('A:FUELSYSTEM PUMP ACTIVE', 'bool', 1) > 0.5 and 1 or 0,
          aget('A:FUELSYSTEM ENGINE PRESSURE', 'psi', n),
          aget('A:GENERAL ENG FUEL PRESSURE', 'psi', n),
          aget('A:TURB ENG FUEL AVAILABLE', 'bool', n) > 0.5 and 1 or 0,
          aget('A:TURB ENG FUEL FLOW PPH', 'pounds per hour', n),
          aget('A:GENERAL ENG MIXTURE LEVER POSITION', 'percent', n),
          aget('A:TURB ENG CONDITION LEVER POSITION', 'number', n),
          aget('A:TURB ENG N2', 'percent', n),
          aget('A:TURB ENG CORRECTED N2', 'percent', n),
          aget('A:TURB ENG N1', 'percent', n),
          aget('A:GENERAL ENG EXHAUST GAS TEMPERATURE', 'celsius', n),
          aget('A:GENERAL ENG COMBUSTION', 'bool', n) > 0.5 and 1 or 0)
      end
    end
    if cfg.throttles ~= 'msfs' then
      local minLim = cfg.minThrottleLimit or -0.45
      local revAny = (get('sim/flightmodel/engine/ENGN_propmode', 0) == 3) or (get('sim/flightmodel/engine/ENGN_propmode', 2) == 3)
      airIdleW()  -- keep the ground / air idle blend running while the levers are in reverse
      for n = 1, 3 do
        local i = n - 1
        local use = clamp(get('sim/flightmodel/engine/ENGN_thro_use', i), 0, 1.1)
        local rev = (get('sim/flightmodel/engine/ENGN_propmode', i) == 3)
        local pct
        -- An engine that is not burning gets no reverse: MSFS opened the reverse nozzle on the lever alone, so a cold aircraft moved its buckets and played the reverse sound.
        if rev and aget('A:GENERAL ENG COMBUSTION', 'bool', n) <= 0.5 then pct = 0; B.fcuS[n] = nil
        elseif rev then pct = B.thrMapRevPct(use, minLim); B.fcuS[n] = nil
        elseif n == 2 and revAny then pct = 0; B.fcuS[n] = nil
        else pct = B.fcuPct(n, B.thrMapPct(use), dt) end
        pct = floor(pct * 10 + 0.5) / 10
        if changed('thro_pct_' .. n, pct) then
          setA('A:GENERAL ENG THROTTLE LEVER POSITION', 'percent', pct, n)
        end
      end
    end
    -- Flight control surfaces
    if cfg.surfaces ~= 'msfs' then
      -- Blend ABSU pitch/roll servo authority in only when STAB (mode 2) is engaged (2/s ramp, no engage bump).
      local pm = get('sim/custom/absu/pitch_main_mode')
      local rm = get('sim/custom/absu/roll_main_mode')
      local step = 2.0 * (dt or 0.016)
      local b1 = get('sim/custom/switchers/console/buster_on_1') > 0.5 and clamp(get('sim/custom/hydro/gs_press_1') / 63, 0, 1) or 0
      local b2 = get('sim/custom/switchers/console/buster_on_2') > 0.5 and clamp(get('sim/custom/hydro/gs_press_2') / 63, 0, 1) or 0
      local b3 = get('sim/custom/switchers/console/buster_on_3') > 0.5 and clamp(get('sim/custom/hydro/gs_press_3') / 63, 0, 1) or 0
      local hyd = max(b1, max(b2, b3))
      -- native attitude hold: an axis MSFS' autopilot holds is not written; on release the yoke blends from the last MSFS surface to the manual one at the same 2/s
      local natP, natR = false, false
      if cfg.absu == 'native' then AN.post(hyd, dt); natP, natR = AN.natP, AN.natR end
      if AN.bpP then absuW.p = 1; absuW.pNat = AN.bpSt.p.out
      elseif natP then absuW.p = 1; absuW.pNat = aget('A:ELEVATOR POSITION', 'position')
      else
        if pm == 2 then absuW.pNat = nil end
        absuW.p = clamp(absuW.p + clamp((pm == 2 and 1 or 0) - absuW.p, -step, step), 0, 1)
        if absuW.p == 0 then absuW.pNat = nil end
      end
      if AN.bpR then absuW.r = 1; absuW.rNat = AN.bpSt.r.out
      elseif natR then absuW.r = 1; absuW.rNat = aget('A:AILERON POSITION', 'position')
      else
        if rm == 2 then absuW.rNat = nil end
        absuW.r = clamp(absuW.r + clamp((rm == 2 and 1 or 0) - absuW.r, -step, step), 0, 1)
        if absuW.r == 0 then absuW.rNat = nil end
      end
      local mach = max(0, get('sim/flightmodel/misc/machno'))
      local edef = get('sim/flightmodel/controls/hstab1_elv1def')
      local onGnd = aget('A:SIM ON GROUND', 'bool') > 0.5
      local iasKt = max(0, aget('A:AIRSPEED INDICATED', 'knots'))
      local iasKmh = iasKt * 1.852
      local flDeg = clamp(get('sim/flightmodel/controls/wing1l_fla1def'), 0, 45)
      local dts = (dt and dt > 0) and min(dt, 0.1) or 0.016
      local ms = B.manSurf
      local gRate = onGnd and 0.60 or 0.18
      ms.gnd = clamp(ms.gnd + clamp((onGnd and 1 or 0) - ms.gnd, -gRate * dts, gRate * dts), 0, 1)
      local yokeP = get('sim/custom/controlls/yoke_pitch')
      local yokeR = get('sim/custom/controlls/yoke_roll')
      local trimP = get('sim/custom/trimmers/int_pitch_trim')
      local trimR = get('sim/custom/trimmers/int_roll_trim')
      local frcP = clamp(get('sim/custom/controls/control_force_pos'), 0, 1) * (1 - ms.gnd)
      local rawStickP = clamp(yokeP - trimP, -(1 - frcP * 0.40), 1 - frcP * 0.48)
      local rawStickR = clamp(yokeR - trimR, -1, 1)
      ms.spIn = rawStickP
      ms.srIn = rawStickR
      local spdFade = clamp((iasKt - 65) / 35, 0, 1)
      local iasScaleP = clamp(1 - max(0, iasKt - 155) * 0.0014, 0.76, 1)
      local airGainP = 0.86 * (1 - 0.08 * clamp(flDeg / 28, 0, 1)) * iasScaleP * clamp(1 - max(0, mach - 0.55) * 0.55, 0.76, 1)
      local gainP = ms.gnd + (1 - ms.gnd) * airGainP
      local dampP = clamp(-0.022 * get('sim/flightmodel/position/Q'), -0.18, 0.18) * spdFade * (1 - ms.gnd)
      local elevCmd = clamp((trimP + pitchStick(ms.spIn) * gainP) * (25 / 32) * hyd + dampP * hyd, -1, 1)
      local rateP = (onGnd and iasKt > 55) and 4.20 or 4.80
      ms.p = slewRate(ms.p, elevCmd, rateP, dts)
      local machGainR = clamp(1 - 0.625 * mach, 0.45, 1)
      local fltGainR = (0.90 - 0.18 * clamp((iasKt - 170) / 140, 0, 1)) * machGainR
      local chkFade = clamp((iasKt - 35) / 20, 0, 1)
      local gainR = (1 - chkFade) + chkFade * fltGainR
      local dampR = clamp(-0.010 * get('sim/flightmodel/position/P'), -0.22, 0.22) * spdFade
      local ailCmd = clamp((trimR + stickExpo(ms.srIn) * gainR) * hyd + dampR * hyd, -1, 1)
      ms.r = slewRate(ms.r, ailCmd, 6.0, dts)
      ms.active = true
      local elevTrimBase = clamp(trimP * (25 / 32) * hyd, -1, 1)
      local elevMan = ms.p
      if AN.bpP then absuW.pNat = clamp(elevTrimBase + AN.bpSt.p.out, -1, 1) end
      local elevAp = absuW.pNat or clamp(-edef / 32, -1, 1)
      local elev = clamp(elevMan * (1 - absuW.p) + elevAp * absuW.p, -1, 1)
      if natP then ms.p = aget('A:ELEVATOR POSITION', 'position') elseif absuW.p > 0.99 then ms.p = elev end
      local ailAp = absuW.rNat or clamp(get('sim/flightmodel/controls/wing3l_ail1def') / 20, -1, 1)
      local ailMan = ms.r
      local ail = clamp(ailMan * (1 - absuW.r) + ailAp * absuW.r, -1, 1)
      if natR then ms.r = aget('A:AILERON POSITION', 'position') elseif absuW.r > 0.99 then ms.r = ail end
      local rudTgt = clamp(-get('sim/flightmodel/controls/vstab2_rud1def') / 25, -1, 1)
      ms.y = slewRate(ms.y, rudTgt, 5.0, dts)
      local rud = ms.y
      -- Spoiler handle: MSFS deflects handle x spoiler_limit (50) on the ground and x air_spoiler_limit (45) in the air (flight_model.cfg [SPOILERS]).
      local spDeg = max(get('sim/flightmodel/controls/wing1l_spo1def'), get('sim/flightmodel/controls/wing2l_spo2def'))
      local sp = clamp(spDeg / (onGnd and 50 or 45), 0, 1)
      local trim = clamp(get('sim/cockpit2/controls/elevator_trim'), -1, 1)
      -- X-Plane copies the trim to flightmodel2; Felis' stabilizer indicator reads that one
      put('sim/flightmodel2/controls/elevator_trim', 0, trim)
      local tv = floor(trim * 16383 + 0.5)
      -- AXIS_ELEVATOR_SET / AXIS_AILERONS_SET / SPOILERS_SET are masked in our own input group (input_events.csv), and the module's own sends of masked events are swallowed.
      local sentOk = R.mode == 'normal'
      if not natP then setA('A:YOKE Y POSITION', 'position', elev); if sentOk then B.sentStick.pitch = elev end end
      if not natR then setA('A:YOKE X POSITION', 'position', ail); if sentOk then B.sentStick.roll = ail end end
      if R.mode == 'normal' and onGnd and toDiagN < 8 and (R.t - lastToDiag) >= 2.0 then
        local iasKt = aget('A:AIRSPEED INDICATED', 'knots')
        local yp = get('sim/cockpit2/controls/yoke_pitch_ratio')
        if iasKt > 70 and abs(yp) > 0.2 then
          lastToDiag = R.t; toDiagN = toDiagN + 1
          R.log(1, 'takeoff diag: ias=%.0f mach=%.3f pitch=%.1f yp=%.2f elvDef=%.1f elvCmd=%.2f msYoke=%.2f msElv=%.2f msDefl=%.1f trim=%.2f msTrim=%.2f flap=%.0f spo=%.0f frc=%.2f bst=%d%d%d',
            iasKt, mach, -aget('A:PLANE PITCH DEGREES', 'degrees'), yp, edef, elev,
            aget('A:YOKE Y POSITION', 'position'), aget('A:ELEVATOR POSITION', 'position'),
            aget('A:ELEVATOR DEFLECTION PCT', 'percent'), trim, aget('A:ELEVATOR TRIM PCT', 'percent over 100'),
            get('sim/flightmodel/controls/wing1l_fla1def'), spDeg,
            get('sim/custom/controls/control_force_pos'),
            get('sim/custom/switchers/console/buster_on_1') > 0.5 and 1 or 0,
            get('sim/custom/switchers/console/buster_on_2') > 0.5 and 1 or 0,
            get('sim/custom/switchers/console/buster_on_3') > 0.5 and 1 or 0)
        end
      end
      if changed('surf_rud', floor(rud * 1000 + 0.5)) then setA('A:RUDDER POSITION', 'position', rud) end
      local spPct = floor(sp * 1000 + 0.5) / 10
      if changed('surf_sp', spPct) then setA('A:SPOILERS HANDLE POSITION', 'percent', spPct) end
      if changed('surf_trim', tv) then key('ELEVATOR_TRIM_SET', tv); B.trimOffT = nil end
      -- Felis owns the trim: if MSFS' trim stays off Felis' value, it is sent again after TRIM_HOLD s, at most once a second.
      local mt = aget('A:ELEVATOR TRIM PCT', 'percent over 100')
      local t = R.t or 0
      if abs(mt - tv / 16383) > 0.01 then
        B.trimOffT = B.trimOffT or t
        if t - B.trimOffT >= B.TRIM_HOLD and t >= (B.trimResendT or -1) + 1 then
          key('ELEVATOR_TRIM_SET', tv); B.trimResendT = t; B.trimResends = (B.trimResends or 0) + 1
        end
      else
        B.trimOffT = nil
      end
    end
    -- Flaps & slats
    if cfg.flaps ~= 'msfs' then
      local flDegL = get('sim/flightmodel/controls/wing1l_fla1def')
      local flDegR = get('sim/flightmodel/controls/wing1r_fla1def')
      local flDegMax = max(flDegL, flDegR)
      local flIdx = flDegMax < 7.5 and 0 or (flDegMax < 21.5 and 1 or (flDegMax < 32 and 2 or (flDegMax < 40.5 and 3 or 4)))
      if changed('flap_idx', flIdx) then setA('A:FLAPS HANDLE INDEX', 'number', flIdx) end
      local flPctL = floor(clamp(flDegL / 45, 0, 1) * 1000 + 0.5) / 10
      local flPctR = floor(clamp(flDegR / 45, 0, 1) * 1000 + 0.5) / 10
      -- Re-assert whenever MSFS' native flap actuator pulls a jammed/asymmetric surface back toward FLAPS HANDLE INDEX.
      if changed('flap_pct_l', flPctL) or abs(aget('A:TRAILING EDGE FLAPS LEFT PERCENT', 'percent') - flPctL) > 0.3 then
        setA('A:TRAILING EDGE FLAPS LEFT PERCENT', 'percent', flPctL)
      end
      if changed('flap_pct_r', flPctR) or abs(aget('A:TRAILING EDGE FLAPS RIGHT PERCENT', 'percent') - flPctR) > 0.3 then
        setA('A:TRAILING EDGE FLAPS RIGHT PERCENT', 'percent', flPctR)
      end
      local slPct = floor(clamp(get('sim/flightmodel2/controls/slat1_deploy_ratio'), 0, 1) * 1000 + 0.5) / 10
      if changed('slat_pct', slPct) or abs(aget('A:LEADING EDGE FLAPS LEFT PERCENT', 'percent') - slPct) > 0.3 then
        setA('A:LEADING EDGE FLAPS LEFT PERCENT', 'percent', slPct)
        setA('A:LEADING EDGE FLAPS RIGHT PERCENT', 'percent', slPct)
      end
    end
    -- Landing gear & nosewheel steering
    if cfg.gear ~= 'msfs' then
      local g0 = floor(clamp(get('sim/aircraft/parts/acf_gear_deploy', 0), 0, 1) * 1000 + 0.5) / 1000
      local gR = floor(clamp(get('sim/aircraft/parts/acf_gear_deploy', 1), 0, 1) * 1000 + 0.5) / 1000
      local gL = floor(clamp(get('sim/aircraft/parts/acf_gear_deploy', 2), 0, 1) * 1000 + 0.5) / 1000
      local gLev = get('sim/custom/controll/gear_lever')
      local gHnd = (gLev > 0.5) and 1 or ((gLev < -0.5) and 0 or (((g0 + gL + gR) > 1.5) and 1 or 0))
      put('sim/flightmodel2/gear/deploy_ratio', 0, g0)
      put('sim/flightmodel2/gear/deploy_ratio', 1, gL)
      put('sim/flightmodel2/gear/deploy_ratio', 2, gR)
      if R.mode == 'normal' then
        local simHnd = aget('A:GEAR HANDLE POSITION', 'bool') > 0.5 and 1 or 0
        local nowT = R.t or 0
        if changed('gear_hnd', gHnd) or (simHnd ~= gHnd and nowT - (B.gearSentT or -1e9) >= 0.5) then
          B.gearEcho = { v = gHnd, t = nowT }
          B.gearSentT = nowT
          key('GEAR_SET', gHnd)
        end
      end
    end
    -- Nose wheel.
    local steerDeg = clamp(get('sim/flightmodel2/gear/tire_steer_command_deg', 0), -65, 65)
    put('sim/flightmodel2/gear/tire_steer_actual_deg', 0, steerDeg)
    local pushing = aget('A:PUSHBACK STATE', 'enum') ~= 3
    put('bp/connected', 0, pushing and 1 or 0)
    local gsxPush = (R.lget('FSDT_VAR_Frozen') or 0) ~= 0
    if pushing or gsxPush then
      changed('nw_steer', nil)
    else
      local pedalMs = aget('A:RUDDER PEDAL POSITION', 'position')
      local steerEvt = floor(clamp(pedalMs - steerDeg / 63, -1, 1) * 16383 + 0.5)
      if changed('nw_steer', floor(steerEvt / 23 + 0.5)) then key('STEERING_SET', steerEvt) end
    end
    -- Brakes & parking brake
    if cfg.brakes ~= 'msfs' then
      local pb = get('sim/custom/controll/parking_brake') > 0.5 and 1 or 0
      if changed('park_brk', pb) then B.parkSet(pb); B.parkSentT = R.t; B.parkTry = 0; B.parkOk = false end
      -- MSFS' own parking brake (PARKING_BRAKES is not masked, the EFB, ATC / GSX) moved without Felis: Felis' lever follows, 1.5 s after our own last write so a write still settling is not read back.
      if R.mode == 'normal' and R.t - (B.parkSentT or -1e9) > 1.5 then
        local mp = aget('A:BRAKE PARKING POSITION', 'bool') > 0.5 and 1 or 0
        if mp == pb then
          B.parkOk = true
        elseif not B.parkOk and (B.parkTry or 3) < 3 then
          B.parkTry = B.parkTry + 1; B.parkSet(pb); B.parkSentT = R.t
        else
          put('sim/custom/controll/parking_brake', 0, mp)
          changed('park_brk', mp)  -- recorded, no echo back to MSFS
          B.parkOk = true
        end
      end
      if pb == 1 then
        -- MSFS parking brake (PARKING_BRAKE_SET 1) already holds the aircraft; do not send toe-brake axis events while set so MSFS never releases its native parking brake latch.
        B.brkFiltL, B.brkFiltR = 0, 0
        B.brkKeepL, B.brkKeepR = nil, nil
        if R.mode == 'normal' then
          changed('brk_l', nil)
          changed('brk_r', nil)
        end
      else
        -- Recover continuous sub-7% analog brake travel bypassed by Felis' 0.07 deadband, keeping a 1.5% resting-jitter floor and preserving GS-1 hydraulic pressure & brake failure gating.
        local mainP = clamp(get('sim/custom/hydro/gs_press_1') / 120, 0, 1)
        local emerP = clamp(get('sim/custom/hydro/gs_press_4') / 120, 0, 1)
        local rawAxL = clamp(get('sim/joystick/joy_mapped_axis_value', 6), 0, 1)
        local rawAxR = clamp(get('sim/joystick/joy_mapped_axis_value', 7), 0, 1)
        local axL = get('sim/operation/failures/rel_lbrakes') ~= 6 and (rawAxL > 0.015 and clamp((rawAxL - 0.015) / 0.985, 0, 1) * mainP or 0) or 0
        local axR = get('sim/operation/failures/rel_rbrakes') ~= 6 and (rawAxR > 0.015 and clamp((rawAxR - 0.015) / 0.985, 0, 1) * mainP or 0) or 0
        local addL = clamp(get('sim/flightmodel/controls/l_brake_add'), 0, 1)
        local addR = clamp(get('sim/flightmodel/controls/r_brake_add'), 0, 1)
        local cmdL = addL > rawAxL * mainP + 1e-4 and addL or 0
        local cmdR = addR > rawAxR * mainP + 1e-4 and addR or 0
        local toeL = max(axL, cmdL)
        local toeR = max(axR, cmdR)
        local emerg = clamp(get('sim/custom/controlls/brake_emerg'), 0, 1) * emerP
        local chocks = get('sim/custom/anim/gear_blocks') > 0.5
        -- Soft progressive toe-brake curve + hydraulic pressure lag (tau_up 0.14 s, tau_dn 0.06 s); chocks & emerg instant
        local tgtL = 0.15 * toeL + 0.85 * toeL * toeL
        local tgtR = 0.15 * toeR + 0.85 * toeR * toeR
        local fL, fR = B.brkFiltL or 0, B.brkFiltR or 0
        if dt and dt > 0 then
          local kL = min(1, dt / (tgtL >= fL and 0.14 or 0.06))
          local kR = min(1, dt / (tgtR >= fR and 0.14 or 0.06))
          fL = fL + (tgtL - fL) * kL
          fR = fR + (tgtR - fR) * kR
        else
          fL, fR = tgtL, tgtR
        end
        if tgtL == 0 and fL < 0.002 then fL = 0 end
        if tgtR == 0 and fR < 0.002 then fR = 0 end
        if tgtL >= 0.995 and fL > 0.992 then fL = 1 end
        if tgtR >= 0.995 and fR > 0.992 then fR = 1 end
        B.brkFiltL, B.brkFiltR = fL, fR
        local bL = chocks and 1 or max(emerg, fL)
        local bR = chocks and 1 or max(emerg, fR)
        local ivL = floor((clamp(bL, 0, 1) * 2 - 1) * 16383 + 0.5)
        local ivR = floor((clamp(bR, 0, 1) * 2 - 1) * 16383 + 0.5)
        if R.mode == 'normal' then
          local cL, cR = changed('brk_l', ivL), changed('brk_r', ivR)
          local nowT = R.t or 0
          if cL or (bL > 0 and nowT - (B.brkKeepL or -1e9) >= 0.10) then
            key('AXIS_LEFT_BRAKE_LINEAR_SET', ivL)
            B.brkKeepL = nowT
          end
          if cR or (bR > 0 and nowT - (B.brkKeepR or -1e9) >= 0.10) then
            key('AXIS_RIGHT_BRAKE_LINEAR_SET', ivR)
            B.brkKeepR = nowT
          end
        end
      end
    end
    -- Fuel tanks Gate on R.mode == 'normal' so suppressed prime/quiet writes do not stamp prevFuelKg before MSFS receives them.
    if cfg.fuel == 'native' then NF.post(dt) end
    if cfg.fuel == 'felis' and R.mode == 'normal' then
      local due = (R.t - lastFuelSync) >= (cfg.fuelPeriod or 1.0)
      local db = cfg.fuelDeadbandKg or 2.5
      for i = 0, 5 do
        local kg = max(0, get('sim/flightmodel/weight/m_fuel', i))
        local prev = prevFuelKg[i]
        if not prev or abs(kg - prev) >= db or (due and abs(kg - prev) >= 0.05) then
          prevFuelKg[i] = kg
          setA('A:FUELSYSTEM TANK WEIGHT', 'kilograms', kg, i + 1)
        end
      end
      if due then lastFuelSync = R.t end
    end
    -- Auto-reset one-shot EFB payload/fuel action buttons after S.frame has processed them, and publish gradual-load status
    if R.mode == 'normal' then
      if get('sim/custom/payload/load_fast_btn') >= 0.5 then
        if cfg.payload ~= 'msfs' then B.payloadSync(true) end
        put('sim/custom/payload/load_fast_btn', 0, 0)
      end
      if get('sim/custom/payload/load_slow_btn') >= 0.5 then
        put('sim/custom/payload/load_slow_btn', 0, 0)
      end
      if get('sim/custom/payload/load_fuel_btn') >= 0.5 then
        put('sim/custom/payload/load_fuel_btn', 0, 0)
      end
    end
    R.zout('TU_slow_load_active', get('sim/custom/port/slow_load_active') >= 0.5 and 1 or 0)
    -- Auto cockpit instrument backlights & panel floods (dimmers only; switches untouched).
    local alOff = R.zin('TU_auto_cockpit_lights_off') >= 0.5
    if cfg.autoCockpitLights and R.mode == 'normal' and not alOff then
      local rstSeq = floor(R.zin('TU_auto_cockpit_lights_rst') + 0.5)
      local explicitReset = (B.alRstSeq ~= nil and rstSeq ~= B.alRstSeq) or B.alWasOff
      if B.alLoad ~= R.loadN or explicitReset then
        B.alLoad = R.loadN
        B.alRstSeq = rstSeq
        B.alWasOff = false
        B.alManual = {}
        B.alLast = {}
        B.alIntD = nil
        B.alIntStep = nil
        B.alT0 = explicitReset and (R.t - 9.0) or R.t
      end
      local a = aget('A:GLASSCOCKPIT AUTOMATIC BRIGHTNESS', 'percent over 100') or 1
      local d = clamp((0.8 - a) / 0.6, 0, 1)
      if B.alIntD == nil or abs(d - B.alIntD) >= 0.04 then
        B.alIntD = d
        B.alIntStep = floor(1 + 5 * d + 0.5)
      end
      local intStep = B.alIntStep
      local flood = d > 0.2 and floor(0.08 * d * 100 + 0.5) / 100 or 0
      local feFlood = d > 0.2 and floor(0.35 * d * 100 + 0.5) / 100 or 0
      local settle = (R.t - B.alT0) < 10
      for i = 1, #INT_KNOBS do
        local k, prop = INT_KNOBS[i][1], INT_KNOBS[i][2]
        if not B.alManual[k] then
          local cur, last = get(prop), B.alLast[k]
          if not settle and last ~= nil and abs(cur - last) > 0.4 then
            B.alManual[k] = true
            R.log(1, 'auto cockpit lights: %s turned by hand (%.0f), manual until next flight load', k, cur)
          elseif last == nil or intStep ~= last or abs(cur - intStep) > 0.4 then
            put(prop, 0, intStep)
            B.alLast[k] = intStep
          end
        end
      end
      for i = 1, #FLOOD_KNOBS do
        local k, prop = FLOOD_KNOBS[i][1], FLOOD_KNOBS[i][2]
        local tgt = (k == 'eng_panel_flood_set') and feFlood or flood
        if not B.alManual[k] then
          local cur, last = get(prop), B.alLast[k]
          if not settle and last ~= nil and abs(cur - last) > 0.02 then
            B.alManual[k] = true
            R.log(1, 'auto cockpit lights: %s turned by hand (%.2f), manual until next flight load', k, cur)
          elseif last == nil or abs(tgt - last) >= 0.01 or abs(cur - tgt) >= 0.01 then
            put(prop, 0, tgt)
            B.alLast[k] = tgt
          end
        end
      end
    elseif alOff then
      B.alWasOff = true
    end
    -- Exterior & cockpit light potentiometers 60..83 + MSFS light circuit switches (re-sync at 1 Hz on drift)
    if cfg.lights ~= 'msfs' then
      local potDue = R.mode == 'normal' and (R.t - (B.potNext or -1e9)) >= 0
      local potPct = {}
      local LDG_DEPLOY_IDX = { [64] = 4, [65] = 3, [68] = 6, [69] = 5 }
      for k = 1, #LIGHT_POTS do
        local p = LIGHT_POTS[k]
        local raw = get(p[2], p[3])
        local norm = clamp(raw / p[4], 0, 1)
        local pct = floor(norm * 100 + 0.5)
        local depIdx = LDG_DEPLOY_IDX[p[1]]
        if depIdx and pct > 0 then
          local dep = clamp((get('sim/aircraft/parts/acf_gear_deploy', depIdx) - 0.5) / 0.5, 0, 1)
          pct = max(1, floor(norm * dep * 100 + 0.5))
        elseif (p[1] == 66 or p[1] == 67) and pct > 0 then
          local dep = clamp((get('sim/flightmodel2/gear/deploy_ratio', 0) - 0.5) / 0.5, 0, 1)
          pct = max(1, floor(norm * dep * 100 + 0.5))
        end
        potPct[p[1]] = pct
        if changed(POT_KEYS[k], pct) or (potDue and abs((aget('A:LIGHT POTENTIOMETER', 'percent', p[1]) or -1) - pct) > 0.5) then
          key('LIGHT_POTENTIOMETER_SET', p[1], pct)
        end
      end
      local LIGHT_SWS = {
        { 'LIGHT NAV',         'NAV_LIGHTS_SET',         (potPct[60] or 0) > 0 or (potPct[61] or 0) > 0 or (potPct[62] or 0) > 0 },
        { 'LIGHT BEACON',      'BEACON_LIGHTS_SET',      (potPct[63] or 0) > 0 },
        { 'LIGHT LANDING',     'LANDING_LIGHTS_SET',     (potPct[64] or 0) > 0 or (potPct[65] or 0) > 0 or (potPct[68] or 0) > 0 or (potPct[69] or 0) > 0 },
        { 'LIGHT TAXI',        'TAXI_LIGHTS_SET',        (potPct[66] or 0) > 0 or (potPct[67] or 0) > 0 },
        { 'LIGHT RECOGNITION', 'RECOGNITION_LIGHTS_SET', (potPct[70] or 0) > 0 },
        { 'LIGHT WING',        'WING_LIGHTS_SET',        (potPct[72] or 0) > 0 or (potPct[73] or 0) > 0 },
        { 'LIGHT LOGO',        'LOGO_LIGHTS_SET',        (potPct[71] or 0) > 0 },
        { 'LIGHT CABIN',       'CABIN_LIGHTS_SET',       (potPct[74] or 0) > 0 or (potPct[75] or 0) > 0 or (potPct[83] or 0) > 0 },
      }
      for k = 1, #LIGHT_SWS do
        local sw = LIGHT_SWS[k]
        local want = sw[3] and 1 or 0
        local have = (aget('A:' .. sw[1], 'bool', 1) or 0) > 0.5 and 1 or 0
        if changed('ltsw_' .. k, want) or (potDue and have ~= want) then
          setA('A:' .. sw[1], 'bool', want, 1)
          key(sw[2], want)
        end
      end
      if potDue then B.potNext = R.t + 1.0 end
    end
    if cfg.radios ~= 'msfs' then
      local xpdr = floor(clamp(get('sim/cockpit/radios/transponder_code'), 0, 7777) + 0.5)
      if changed('xpdr_code', xpdr) then
        local d0 = xpdr % 10
        local d1 = floor(xpdr / 10) % 10
        local d2 = floor(xpdr / 100) % 10
        local d3 = floor(xpdr / 1000) % 10
        local bcd = d3 * 4096 + d2 * 256 + d1 * 16 + d0
        key('XPNDR_SET', bcd)
      end
      B.radioOut()
    end
    -- Doors <-> MSFS interactive points (flight_model.cfg [INTERACTIVE POINTS] 0-4).
    if cfg.doors ~= 'msfs' then
      local slider = 'sim/cockpit2/switches/custom_slider_on'
      B.doorSeen = B.doorSeen or {}
      B.gsxSeen = B.gsxSeen or {}
      for _, d in ipairs(B.DOORS) do
        local ip, si = d[1], d[2]
        local goal = aget('A:INTERACTIVE POINT GOAL', 'percent over 100', ip) > 0.5 and 1 or 0
        local sl = get(slider, si) >= 0.5 and 1 or 0
        local st = B.doorSeen[ip]
        if not st then st = { g = goal, s = -1 }; B.doorSeen[ip] = st end
        if R.mode == 'normal' then
          local gv = R.lget(d[3]) or 0
          if gv ~= 0 and not B.gsxSeen[ip] then sl = 1 - sl; put(slider, si, sl); R.log(1, 'GSX: waiting for door %d -> %d', ip, sl) end
          B.gsxSeen[ip] = gv ~= 0
          if goal ~= st.g then
            st.g = goal
            if sl ~= goal then put(slider, si, goal); sl = goal end
            st.s = sl
          elseif sl ~= st.s then
            st.s = sl
            if sl ~= goal then setA('A:INTERACTIVE POINT GOAL', 'percent over 100', sl, ip); st.g = sl end
          end
        end
      end
      if R.mode == 'normal' then
        local src = (aget('A:INTERACTIVE POINT OPEN', 'percent over 100', B.GPU_IP) >= 0.99 or (R.lget('FSDT_GSX_GPU_STATE') or 0) == 5) and 1 or 0
        if src ~= (B.gpuSrc or 0) then put('sim/custom/anim/gpu_present', 0, src); R.log(1, 'ground power from MSFS / GSX: %d', src) end
        B.gpuSrc = src
      end
    end
    if cfg.gpsPower ~= 'msfs' and (R.t - lastGpsPower) >= 1.0 then
      lastGpsPower = R.t
      if aget('A:ELECTRICAL MASTER BATTERY', 'bool', 1) < 0.5 then key('TOGGLE_MASTER_BATTERY', 1) end
      -- Keep stub radio, starter (12..14) and Tank-1 fuel pump (15..16) circuits switched ON on Cold & Dark apron spawns and 22, CIRCUIT_AUTOPILOT
      for i = 1, #STUB_CIRCUITS do
        local cid = STUB_CIRCUITS[i]
        if aget('A:CIRCUIT SWITCH ON', 'bool', cid) < 0.5 then
          key('ELECTRICAL_CIRCUIT_TOGGLE', cid)
        end
      end
      local want = (get('sim/cockpit2/radios/actuators/gps_power') > 0.5) and 1 or 0
      local have = aget('A:CIRCUIT SWITCH ON', 'bool', 2) > 0.5 and 1 or 0
      if want ~= have then key('ELECTRICAL_CIRCUIT_TOGGLE', 2) end
      -- UNS-1 on its own circuit 11: GPS power and the tablet's Settings "Navigation suite" = UNS-1 (L:1:TU_nav_uns_enabled, 1 = UNS-1, 0 = classic NVU only; set to 1 once at load, the unit being fitted)
      if not B.unsDefault then B.unsDefault = true; if not (R.prefsLoaded and R.prefsLoaded.nav_uns) then R.zout('TU_nav_uns_enabled', 1) end end
      if not B.mcpDefault then B.mcpDefault = true; if not (R.prefsLoaded and R.prefsLoaded.mcp_en) then R.zout('TU_mcp_as140_enabled', 1) end end
      local wantU = (want == 1 and R.zin('TU_nav_uns_enabled') >= 0.5) and 1 or 0
      local haveU = aget('A:CIRCUIT SWITCH ON', 'bool', 11) > 0.5 and 1 or 0
      if wantU ~= haveU then key('ELECTRICAL_CIRCUIT_TOGGLE', 11) end
      local wantG = (want == 1 and get('sim/custom/anim/show_gns') >= 0.5) and 1 or 0
      local haveG = aget('A:CIRCUIT SWITCH ON', 'bool', 31) > 0.5 and 1 or 0
      if wantG ~= haveG then key('ELECTRICAL_CIRCUIT_TOGGLE', 31) end
    end
  end
  function B.resync(moved)
    B.fcuS = {}  -- engine schedule restarts from N1 after a reposition or load
    -- ABSU bridge holder: after a reposition or load MSFS' attitude may have jumped.
    if B.AN then B.AN.resetHold(moved) end
    if moved then
      B.unsHadTrack = false
      B.unsZeroT = 0
      B.brkFiltL = 0
      B.brkFiltR = 0
      B.brkKeepL = nil
      B.brkKeepR = nil
      B.gearEcho = nil
      B.gearSentT = nil
      B.wf = nil
    end
    if moved and B.manSurf then
      B.manSurf.p, B.manSurf.r, B.manSurf.y, B.manSurf.spIn, B.manSurf.srIn = 0, 0, 0, 0, 0
      B.manSurf.gnd = aget('A:SIM ON GROUND', 'bool') > 0.5 and 1 or 0
      B.manSurf.active = false
    end
    -- Default pedestal navigation suite to UNS-1 immediately on RUN entry
    if not B.unsDefault then B.unsDefault = true; if not (R.prefsLoaded and R.prefsLoaded.nav_uns) then R.zout('TU_nav_uns_enabled', 1) end end
    if not B.mcpDefault then B.mcpDefault = true; if not (R.prefsLoaded and R.prefsLoaded.mcp_en) then R.zout('TU_mcp_as140_enabled', 1) end end
    -- Adopt MSFS fuel weights if the aircraft spawned with non-zero tank weights
    local simFuelSum = 0
    local simTanks = {}
    for i = 0, 5 do
      local w = aget('A:FUELSYSTEM TANK WEIGHT', 'kilograms', i + 1)
      simTanks[i] = w
      simFuelSum = simFuelSum + (w > 0 and w or 0)
    end
    if simFuelSum > 100 then
      -- Tu-154M collector Tank 1 (m_fuel[0], 3,300 kg) feeds APU and all 3 engines and triggers the 2,500 kg low-fuel horn if underfilled.
      local wantT1 = min(3300, simFuelSum)
      local need = wantT1 - max(0, simTanks[0])
      local rebalanced = false
      if need > 50 then
        rebalanced = true
        for _, grp in ipairs({ { 1 }, { 4, 5 }, { 2, 3 } }) do
          if need <= 0.1 then break end
          if #grp == 1 then
            local s = grp[1]
            local avail = max(0, simTanks[s])
            local take = min(avail, need)
            simTanks[s] = avail - take
            simTanks[0] = max(0, simTanks[0]) + take
            need = need - take
          else
            local a, b = grp[1], grp[2]
            local wa, wb = max(0, simTanks[a]), max(0, simTanks[b])
            local each = min(wa, wb, need * 0.5)
            wa, wb = wa - each, wb - each
            simTanks[0] = max(0, simTanks[0]) + each * 2
            need = need - each * 2
            if need > 0.1 and wa > 0 then
              local t = min(wa, need); wa = wa - t; simTanks[0] = simTanks[0] + t; need = need - t
            end
            if need > 0.1 and wb > 0 then
              local t = min(wb, need); wb = wb - t; simTanks[0] = simTanks[0] + t; need = need - t
            end
            simTanks[a], simTanks[b] = wa, wb
          end
        end
      end
      for i = 0, 5 do
        local v = max(0, simTanks[i])
        put('sim/flightmodel/weight/m_fuel', i, v)
        if rebalanced then prevFuelKg[i] = nil else prevFuelKg[i] = v end
      end
      put('sim/flightmodel/weight/m_fuel_total', 0, simFuelSum)
    end
    -- Adopt parking brake & airborne gear state
    local onGnd = aget('A:SIM ON GROUND', 'bool') > 0.5
    local pb = aget('A:BRAKE PARKING POSITION', 'bool') > 0.5 and 1 or 0
    put('sim/custom/controll/parking_brake', 0, pb)
    local gPos = onGnd and 1 or (aget('A:GEAR HANDLE POSITION', 'bool') > 0.5 and 1 or 0)
    for i = 0, 2 do
      put('sim/aircraft/parts/acf_gear_deploy', i, gPos)
      put('sim/flightmodel2/gear/deploy_ratio', i, gPos)
    end
    put('sim/cockpit/switches/gear_handle_status', 0, gPos)
    put('sim/cockpit2/controls/gear_handle_down', 0, gPos)
    -- Airborne or running-engine spawn: clear Felis' 2D ground-panel covers/chocks
    local anyRunning = false
    for n = 1, 3 do if aget('A:GENERAL ENG COMBUSTION', 'bool', n) > 0.5 then anyRunning = true end end
    if (not onGnd) or anyRunning then
      put('sim/custom/anim/engine_caps', 0, 0)
      put('sim/custom/anim/sensors_caps', 0, 0)
      put('sim/custom/anim/gear_blocks', 0, 0)
    end
    if anyRunning then
      for b = 1, 4 do put('sim/custom/switchers/eng/bat' .. b .. '_on', 0, 1) end
      put('sim/custom/switchers/eng/bus27_vu1', 0, 1)
      put('sim/custom/switchers/eng/bus27_vu2', 0, 1)
      for p = 1, 4 do put('sim/custom/switchers/fuel/pump_tank1_' .. p, 0, 1) end
      put('sim/custom/switchers/fuel/pump_tank2_left', 0, 1)
      put('sim/custom/switchers/fuel/pump_tank2_right', 0, 1)
      put('sim/custom/switchers/fuel/fuel_flow_mode', 0, 1)
      put('sim/custom/switchers/fuel/fuel_flow_on', 0, 1)
      put('sim/custom/switchers/console/busters_cap', 0, 0)
      for b = 1, 3 do put('sim/custom/switchers/console/buster_on_' .. b, 0, 1) end
      for h = 1, 3 do if get('sim/custom/hydro/gs_press_' .. h) < 150 then put('sim/custom/hydro/gs_press_' .. h, 0, 210) end end
      put('sim/custom/controls/control_force_pos', 0, 0)
      put('sim/custom/controls/control_force_pos_rud', 0, 0)
      for n = 1, 3 do
        local i = n - 1
        if aget('A:GENERAL ENG COMBUSTION', 'bool', n) > 0.5 then
          put('sim/custom/switchers/eng/gen_' .. n .. '_on', 0, 1)
          put('sim/custom/switchers/fuel/fire_valve_' .. n, 0, 1)
          put('sim/cockpit2/engine/actuators/mixture_ratio', i, 1)
          put('sim/custom/start/fuel_in_' .. n, 0, 1)
          put('sim/cockpit2/engine/actuators/igniter_on', i, 1)
          put('sim/operation/failures/rel_fuepmp' .. i, 0, 0)
        end
      end
    end
  end
  return B
end
