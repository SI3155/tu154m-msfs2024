-- Tu-154M Native Crew, Checklist & Warning Voice Bridge (GPL-3).
return function(R)
  local S = R.S
  local PKG = TU154_PKG or '.'
  local M = dofile(PKG .. '/lua/voice_manifest.lua')
  local BY_PATH = M.byPath or {}
  local CLICKS = M.cockpitClicks or {}
  local PULSE_ON = 0.14  -- hold L:1 ID active for >=140 ms so MSFS audio tick always catches the transition
  local PULSE_GAP = 0.18  -- hold L:1 ID at 0 for 180 ms (~12 frames) between items so back-to-back clips in same bucket re-trigger
  local MIN_CLICK_DT = 0.045  -- minimum ping-pong spacing (45 ms) so rapid rotary turns never outrun audio tick
  local MAX_CREW_Q = 48
  local MAX_WARN_Q = 20
  local function clamp(x, lo, hi)
    if x < lo then return lo elseif x > hi then return hi end
    return x
  end
  local function normPath(p)
    if type(p) ~= 'string' then return nil end
    return (p:lower():gsub('\\', '/'))
  end
  local crewCh = { q = {}, active = 0, activeBucket = nil, timer = 0, gap = 0, seq = 0, emitted = 0, dropped = 0, lastId = 0 }
  local warnCh = { q = {}, active = 0, activeBucket = nil, timer = 0, gap = 0, seq = 0, emitted = 0, dropped = 0, lastId = 0 }
  local recentCrewUntil = {}
  local clickSt = {}
  for _, spec in pairs(CLICKS) do
    local lv = spec[1]
    if not clickSt[lv] then
      clickSt[lv] = { val = 0, cooldown = 0, pending = false, count = 0 }
    end
  end
  local lastTestPulse = nil
  local started = false
  local bootTime = 0
  local clickTotal = 0
  local loopIds = { siren = {}, lights = {}, speaker = {}, rv5 = {} }
  for sid, smp in pairs(S.samples or {}) do
    local k = smp and smp.file and normPath(smp.file)
    if k == 'custom sounds/long_siren.wav' then
      loopIds.siren[#loopIds.siren + 1] = sid
    elseif k == 'custom sounds/lights_noise.wav' then
      loopIds.lights[#loopIds.lights + 1] = sid
    elseif k == 'custom sounds/long_speaker.wav' then
      loopIds.speaker[#loopIds.speaker + 1] = sid
    elseif k == 'custom sounds/rv5_tone.wav' then
      loopIds.rv5[#loopIds.rv5 + 1] = sid
    end
  end
  local function anyLoopPlaying(ids)
    for i = 1, #ids do
      local smp = S.samples[ids[i]]
      if smp and smp.playing then return smp end
    end
    return nil
  end
  local function fireClick(lv)
    local st = clickSt[lv]
    if not st then return end
    if not started or R.mode == 'prime' or (R.frame or 0) <= 3 or bootTime < 2.2 then
      return  -- suppress boot-frame and MSFS initial state sync chirps
    end
    if st.cooldown > 0 then
      st.pending = true
      return
    end
    st.val = (st.val == 1) and 2 or 1
    st.cooldown = MIN_CLICK_DT
    st.pending = false
    st.count = st.count + 1
    clickTotal = clickTotal + 1
    R.zout(lv, st.val)
  end
  local function stepClicks(dt)
    for lv, st in pairs(clickSt) do
      if st.cooldown > 0 then
        st.cooldown = st.cooldown - dt
        if st.cooldown <= 0 then
          st.cooldown = 0
          if st.pending then
            fireClick(lv)
          end
        end
      end
    end
  end
  local function pushQ(ch, maxLen, id, dur)
    if not id or id <= 0 then return false end
    if #ch.q >= maxLen then
      ch.dropped = ch.dropped + 1
      return false
    end
    ch.q[#ch.q + 1] = { id = id, dur = dur or 0.5 }
    return true
  end
  -- Intercept every Felis playSample(id, loop) call
  local prevHook = S.onPlaySample
  S.onPlaySample = function(sampleId, sample, loop)
    if prevHook then prevHook(sampleId, sample, loop) end
    if not sample or not sample.file then return end
    local key = normPath(sample.file)
    if not key then return end
    local clk = CLICKS[key]
    if clk then
      fireClick(clk[1])
      return
    end
    local entry = BY_PATH[key]
    if not entry then return end
    local kind, vid, dur = entry[1], entry[2], entry[3]
    if kind == 1 then
      -- Crew & checklist voices: respect Felis enable_crew_vo switch (0 = muted)
      if R.get('sim/custom/sounds/enable_crew_vo') >= 0.5 then
        local isCrewCallout = (key:sub(1, 19) == 'custom sounds/crew/')
        if isCrewCallout then
          if crewCh.active == vid or (recentCrewUntil[vid] or -10) > bootTime then return end
          for qi = 1, #crewCh.q do
            if crewCh.q[qi].id == vid then return end
          end
          recentCrewUntil[vid] = bootTime + 5.5
        end
        pushQ(crewCh, MAX_CREW_Q, vid, dur)
      end
    elseif kind == 2 then
      -- TAWS / GPWS & TCAS warning voices: independent safety channel (never muted by enable_crew_vo)
      pushQ(warnCh, MAX_WARN_Q, vid, dur)
    end
  end
  local function bucketVar(prefix, id)
    local b = math.floor((id - 1) / 25) + 1
    return string.format('%s%02d', prefix, b)
  end
  local function stepChannel(ch, dt, idVar, seqVar, bPrefix)
    if ch.active > 0 then
      ch.timer = ch.timer - dt
      if ch.timer <= 0 then
        ch.active = 0
        ch.gap = PULSE_GAP
        if ch.activeBucket then
          R.zout(ch.activeBucket, 0)
          ch.activeBucket = nil
        end
        R.zout(idVar, 0)
      end
      return
    end
    if ch.gap > 0 then
      ch.gap = ch.gap - dt
      if ch.gap > 0 then return end
      ch.gap = 0
    end
    if #ch.q > 0 then
      local item = table.remove(ch.q, 1)
      local bVar = bucketVar(bPrefix, item.id)
      ch.active = item.id
      ch.activeBucket = bVar
      ch.lastId = item.id
      ch.timer = math.max(0.32, (item.dur or 0.5) + 0.10)
      ch.seq = ch.seq + 1
      ch.emitted = ch.emitted + 1
      R.zout(bVar, item.id)
      R.zout(idVar, item.id)
      R.zout(seqVar, ch.seq)
    end
  end
  local function updateGains()
    local masterRaw = R.get('sim/custom/sounds_voulme')
    local master = clamp(masterRaw / 1000.0, 0, 1)
    local mixerInit = R.zin('TU_snd_mixer_init') >= 0.5
    local rawCrew = R.zin('TU_snd_gain_crew')
    local rawWarn = R.zin('TU_snd_gain_warnings')
    local rawCkpt = R.zin('TU_snd_gain_cockpit')
    local rawEng  = R.zin('TU_snd_gain_engines')
    local rawWind = R.zin('TU_snd_gain_wind')
    -- Guard against partial-frame init where TU_snd_mixer_init arrives before slider values
    if mixerInit and masterRaw > 10 and (rawCrew + rawWarn + rawCkpt + rawEng + rawWind) <= 0.001 then
      mixerInit = false
    end
    local crewSlider = mixerInit and clamp(rawCrew, 0, 1) or 0.95
    local warnSlider = mixerInit and clamp(rawWarn, 0, 1) or 1.0
    local ckptSlider = mixerInit and clamp(rawCkpt, 0, 1) or 0.90
    local engSlider = mixerInit and clamp(rawEng, 0, 1) or 1.0
    local windSlider = mixerInit and clamp(rawWind, 0, 1) or 0.85
    local crewEnable = (R.get('sim/custom/sounds/enable_crew_vo') >= 0.5) and 1 or 0
    R.zout('TU_EFB_VO_GAIN', master * crewSlider * crewEnable)
    R.zout('TU_EFB_WARN_VO_GAIN', master * warnSlider)
    R.zout('TU_EFB_CK_GAIN', master * ckptSlider)
    R.zout('TU_EFB_ENG_GAIN', master * engSlider)
    R.zout('TU_EFB_WIND_GAIN', master * windSlider)
    local bus27Powered = (R.get('sim/custom/elec/bus27_volt_left') >= 13) or (R.get('sim/custom/elec/bus27_volt_right') >= 13)
    local srcL = math.floor((R.get('sim/custom/elec/bus27_source_left') or 0) + 0.5)
    local srcR = math.floor((R.get('sim/custom/elec/bus27_source_right') or 0) + 0.5)
    local invOn = bus27Powered and (srcL == 1 or srcL == 2 or srcR == 1 or srcR == 2)
    R.zout('TU_EFB_INVERTER', invOn and (master * ckptSlider) or 0)
    local watchRunning = (R.get('sim/custom/gauges/acs1/flag_pos') >= 0.5)
    R.zout('TU_EFB_ACS_TICK', (bus27Powered or watchRunning) and (master * ckptSlider) or 0)
    local sSmp = anyLoopPlaying(loopIds.siren)
    R.zout('TU_EFB_SIREN', sSmp and (master * warnSlider) or 0)
    local spSmp = anyLoopPlaying(loopIds.speaker)
    R.zout('TU_EFB_SPEAKER', spSmp and (master * warnSlider) or 0)
    local rvSmp = anyLoopPlaying(loopIds.rv5)
    R.zout('TU_EFB_RV5_TONE', rvSmp and (master * warnSlider) or 0)
    local lSmp = anyLoopPlaying(loopIds.lights)
    local lGain = lSmp and clamp((lSmp.gain or 0) / 350.0, 0, 1) or 0
    R.zout('TU_EFB_LIGHTS_NOISE', master * windSlider * lGain)
  end
  local function pollTestTrigger()
    local cur = R.zin('TU_EFB_VO_TEST')
    if lastTestPulse == nil then
      lastTestPulse = cur
      return
    end
    if cur > lastTestPulse then
      lastTestPulse = cur
      local eng = R.get('sim/custom/lang/hide_rus_objects') >= 0.5
      local tid = eng and M.testEngId or M.testRusId
      if tid and tid > 0 then
        pushQ(crewCh, MAX_CREW_Q, tid, 1.5)
      end
    elseif cur < lastTestPulse then
      lastTestPulse = cur
    end
  end
  local api = {}
  function api.frame(dt)
    if not started then
      started = true
      R.zout('TU_EFB_VO_ID', 0)
      R.zout('TU_EFB_VO_SEQ', 0)
      R.zout('TU_EFB_WARN_VO_ID', 0)
      R.zout('TU_EFB_WARN_VO_SEQ', 0)
      local maxVoBucket = math.max(22, math.ceil((M.crewCount or 543) / 25))
      local maxWvBucket = math.max(3, math.ceil((M.warnCount or 61) / 25))
      for b = 1, maxVoBucket do R.zout(string.format('TU_EFB_VO_B%02d', b), 0) end
      for b = 1, maxWvBucket do R.zout(string.format('TU_EFB_WV_B%02d', b), 0) end
      R.zout('TU_EFB_SIREN', 0)
      R.zout('TU_EFB_SPEAKER', 0)
      R.zout('TU_EFB_RV5_TONE', 0)
      R.zout('TU_EFB_LIGHTS_NOISE', 0)
      R.zout('TU_EFB_INVERTER', 0)
      R.zout('TU_EFB_ACS_TICK', 0)
      for lv, _ in pairs(clickSt) do R.zout(lv, 0) end
    end
    bootTime = bootTime + dt
    updateGains()
    pollTestTrigger()
    stepClicks(dt)
    stepChannel(crewCh, dt, 'TU_EFB_VO_ID', 'TU_EFB_VO_SEQ', 'TU_EFB_VO_B')
    stepChannel(warnCh, dt, 'TU_EFB_WARN_VO_ID', 'TU_EFB_WARN_VO_SEQ', 'TU_EFB_WV_B')
  end
  function api.isCrewBusy()
    if crewCh.active > 0 or crewCh.gap > 0 or #crewCh.q > 0 then return true end
    local pt = _G.phrases_tbl
    if type(pt) == 'table' and type(pt[1]) == 'table' and (tonumber(pt[1][1]) or 0) ~= 0 then
      return true
    end
    return false
  end
  function api.hasCrewId(id, checkRecent)
    if crewCh.active == id then return true end
    if checkRecent and (recentCrewUntil[id] or -10) > bootTime then return true end
    for i = 1, #crewCh.q do
      if crewCh.q[i].id == id then return true end
    end
    local pt = _G.phrases_tbl
    if type(pt) == 'table' and S.samples then
      for i = 1, #pt do
        local sid = type(pt[i]) == 'table' and tonumber(pt[i][1]) or 0
        local smp = (sid and sid > 0) and S.samples[sid] or nil
        if smp and smp.file then
          local e = BY_PATH[normPath(smp.file)]
          if e and e[2] == id then return true end
        end
      end
    end
    return false
  end
  local ENG_IS_RUS = { ['crew/cpt/approcah'] = true, ['crew/cpt/checklist'] = true }
  function api.sayCrew(category, role, stem, allowRepeat)
    if R.get('sim/custom/sounds/enable_crew_vo') < 0.5 then return false end
    local langDir = (R.get('sim/custom/lang/hide_rus_objects') >= 0.5) and 'eng' or 'rus'
    if langDir == 'eng' and ENG_IS_RUS[category .. '/' .. role .. '/' .. stem] then return false end
    local rel = string.format('custom sounds/%s/%s/%s/%s.wav', category, langDir, role, stem)
    local entry = BY_PATH[normPath(rel)]
    if not entry or entry[1] ~= 1 then return false end
    local isCrew = (category == 'crew')
    if (not allowRepeat) and api.hasCrewId(entry[2], isCrew) then return true end
    if isCrew and (not allowRepeat) then
      recentCrewUntil[entry[2]] = bootTime + 5.5
    end
    return pushQ(crewCh, MAX_CREW_Q, entry[2], entry[3])
  end
  -- Speak remaining total fuel in integer tonnes using Flight Engineer checklist digit clips ("На борту X Y тонн").
  function api.sayFuelTonnes(tonnes)
    if R.get('sim/custom/sounds/enable_crew_vo') < 0.5 then return false end
    local t = clamp(math.floor((tonumber(tonnes) or 0) + 0.5), 0, 99)
    api.sayCrew('chklist', 'eng', 'on_board', false)
    if t >= 10 then
      api.sayCrew('chklist', 'eng', tostring(math.floor(t / 10)), true)
    end
    api.sayCrew('chklist', 'eng', tostring(t % 10), true)
    api.sayCrew('chklist', 'eng', 'tonns', false)
    return true
  end
  function api.enqueuePath(relPath)
    local key = normPath(relPath)
    local entry = key and BY_PATH[key]
    if not entry then return false end
    if entry[1] == 1 then return pushQ(crewCh, MAX_CREW_Q, entry[2], entry[3]) end
    if entry[1] == 2 then return pushQ(warnCh, MAX_WARN_Q, entry[2], entry[3]) end
    return false
  end
  function api.lookup(relPath)
    local key = normPath(relPath)
    return key and BY_PATH[key] or nil
  end
  -- a cockpit click that does not come from a Felis playSample (azs.lua: circuit breakers)
  function api.click(lv) fireClick(lv) end
  function api.clear()
    crewCh.q = {}
    warnCh.q = {}
    recentCrewUntil = {}
  end
  function api.stats()
    return {
      crewCount = M.crewCount,
      warnCount = M.warnCount,
      crewEmitted = crewCh.emitted,
      crewDropped = crewCh.dropped,
      crewQueued = #crewCh.q,
      crewLastId = crewCh.lastId,
      warnEmitted = warnCh.emitted,
      warnDropped = warnCh.dropped,
      warnQueued = #warnCh.q,
      warnLastId = warnCh.lastId,
      clickTotal = clickTotal,
    }
  end
  return api
end
