local S = TU154SHIM
local sfind, sgsub, ssub = string.find, string.gsub, string.sub
-- properties
-- createProp(name, type, default [, notPublish, shared]); type "float" | "int" | "double" | "string" (string: createProp(name, "string", maxLen, default)).
local CREATE = { float = 'createGlobalPropertyf', int = 'createGlobalPropertyi', double = 'createGlobalPropertyd' }
function createProp(name, t, a, b)
  if t == 'string' then return createGlobalPropertys(name, b) end
  local f = CREATE[t]
  if not f then S.err('createProp', 'unknown type ' .. tostring(t) .. ' for ' .. tostring(name)); return nil end
  return _G[f](name, a)
end
local cgs = createGlobalPropertys
function createGlobalPropertys(name, a, b) if type(a) == 'number' and b ~= nil then return cgs(name, b) end return cgs(name, a) end
-- file lookup
S.missingAssets = {}
local function findAsset(fileName)
  if type(fileName) ~= 'string' then return nil end
  for _, v in ipairs(S.searchPath) do
    local p = (#v > 0) and (v .. '/' .. fileName) or fileName
    if S.fileExists(p) then return p end
  end
  if S.fileExists(fileName) then return fileName end
  local acf = S.ACF .. '/' .. fileName
  if S.fileExists(acf) then return acf end
  return nil
end
S.findAsset = findAsset
local function missing(kind, fileName)
  local key = kind .. ':' .. tostring(fileName)
  if not S.missingAssets[key] then S.missingAssets[key] = true; S.logc(nil, 'WARN', "can't find " .. kind .. ' ' .. tostring(fileName)) end
end
-- images, fonts
-- ids only in the harness; the MSFS panel gauge draws them (S.images / S.fonts tell it what each id is)
S.images, S.fonts = {}, {}
local nextId = 0
local function newId() nextId = nextId + 1; return nextId end
function loadImage(fileName, x, y, w, h)
  local p = findAsset(fileName)
  if not p then missing('image', fileName); return nil end
  local id = newId()
  S.images[id] = { path = p, x = x, y = y, w = w, h = h }
  return id
end
function loadFont(fileName)
  local p = findAsset(fileName)
  if not p then missing('font', fileName); return nil end
  local id = newId()
  S.fonts[id] = { path = p }
  return id
end
-- size of the loaded part: loadImage(file, x, y, w, h) -> w, h; loadImage(file, w, h) -> w, h (centre part); loadImage(file) -> the PNG's own size (from its header)
local function pngSize(p)
  local f = S.rawopen(p, 'rb'); if not f then return nil end
  local h = f:read(24) or ''; f:close()
  if ssub(h, 2, 4) ~= 'PNG' or #h < 24 then return nil end
  local function u32(i) local a, b, c, d = h:byte(i, i + 3); return ((a * 256 + b) * 256 + c) * 256 + d end
  return u32(17), u32(21)
end
function getTextureSize(id)
  local im = S.images[id]
  if not im then return 1, 1 end
  if im.w and im.h then return im.w, im.h end
  if im.x and im.y then return im.x, im.y end
  if not im.pw then im.pw, im.ph = pngSize(im.path); im.pw, im.ph = im.pw or 1, im.ph or 1 end
  return im.pw, im.ph
end
-- drawing
S.drawCalls = 0
S.draw = S.draw or {}
local function drawFn(name)
  return function(...) S.drawCalls = S.drawCalls + 1; local f = S.draw[name]; if f then return f(...) end end
end
for _, n in ipairs({ 'drawTexture', 'drawTexturePart', 'drawRotatedTexture', 'drawRotatedTexturePart', 'drawText',
  'drawRectangle', 'drawFrame', 'drawLine', 'drawTriangle', 'setRenderTarget', 'restoreRenderTarget', 'drawRenderTarget',
  'saveGraphicsContext', 'restoreGraphicsContext', 'setTranslation', 'setClipArea', 'resetClipArea' }) do
  _G[n] = drawFn(n)
end
function getNewRenderTargetID(w, h) return newId() end
showClickableAreas = false
-- sounds
-- Samples are played by Lua (no .snd files).
S.samples = {}
S.masterGain = 1000
S.soundEvents = 0
local function wavSeconds(p)
  local f = S.rawopen(p, 'rb'); if not f then return nil end
  local h = f:read(4096) or ''; f:close()
  if ssub(h, 1, 4) ~= 'RIFF' or ssub(h, 9, 12) ~= 'WAVE' then return nil end
  local function u32(i) local a, b, c, d = h:byte(i, i + 3); return a + b * 256 + c * 65536 + d * 16777216 end
  local i, rate, dataLen = 13, nil, nil
  while i + 8 <= #h do
    local id, len = ssub(h, i, i + 3), u32(i + 4)
    if id == 'fmt ' then rate = u32(i + 16)  -- byte rate
    elseif id == 'data' then dataLen = len; break end
    i = i + 8 + len + (len % 2)
  end
  if rate and rate > 0 and dataLen then return dataLen / rate end
  return nil
end
function loadSample(fileName, createTimer)
  local p = findAsset(fileName)
  if not p then missing('sound', fileName); return 0 end
  local id = newId()
  S.samples[id] = { path = p, file = fileName, gain = 1000, pitch = 1000, playing = false, loop = false, t0 = 0, starts = 0 }
  return id
end
loadSampleReversed = loadSample
function playSample(id, loop)
  local s = S.samples[id]; if not s then return end
  s.playing = true; s.loop = (loop == 1 or loop == true); s.t0 = S.t; s.starts = s.starts + 1
  if s.dur == nil then s.dur = wavSeconds(s.path) or false end
  S.soundEvents = S.soundEvents + 1
  if S.onPlaySample then S.onPlaySample(id, s, loop) end
end
function stopSample(id)
  local s = S.samples[id]
  if s and s.playing then
    s.playing = false
    S.soundEvents = S.soundEvents + 1
    if S.onStopSample then S.onStopSample(id, s) end
  end
end
function setSampleGain(id, g) local s = S.samples[id]; if s then s.gain = tonumber(g) or 0 end end
function setSamplePitch(id, p) local s = S.samples[id]; if s then s.pitch = tonumber(p) or 0 end end
function isSamplePlaying(id)
  local s = S.samples[id]; if not s or not s.playing then return false end
  if not s.loop and s.dur and S.t - s.t0 >= s.dur then s.playing = false; return false end
  return true
end
function unloadSample(id) S.samples[id] = nil end
function setMasterGain(g) S.masterGain = tonumber(g) or 0 end
SOUND_INTERNAL, SOUND_EXTERNAL, SOUND_EVERYWHERE = 1, 2, 3
-- terrain
-- probeTerrain(x, y, z) (OpenGL local metres) -> result (0 = hit), location x y z, normal x y z, velocity x y z, isWet.
local TERR, TNAME = {}, {}
for i = 0, 159 do TNAME[i] = 'sim/custom/taws/terr_' .. i end
local function pos(name) return S.rawget(name) or 0 end
local function terrFresh()
  local seq = S.rawget(TNAME[0])
  if not seq then return false end
  if seq ~= TERR.seq then
    TERR.seq, TERR.stamp, TERR.ok = seq, S.t, false
    if seq > 0 then
      TERR.lat, TERR.lon, TERR.dir, TERR.rw, TERR.rs = S.rawget(TNAME[1]), S.rawget(TNAME[2]), S.rawget(TNAME[3]), S.rawget(TNAME[4]), S.rawget(TNAME[5])
      for i = 10, 159 do TERR[i] = S.rawget(TNAME[i]) end
      TERR.ok = true
    end
  end
  return TERR.ok and S.t - TERR.stamp < 4
end
-- elevation at distance d along a profile of n samples starting at TNAME index i0, spacing step (sample 0 = under the aircraft)
local function profAt(i0, n, step, d, e0)
  local s = d / step
  if s >= n then return TERR[i0 + n - 1] end
  local k = math.floor(s)
  local a = k == 0 and e0 or TERR[i0 + k - 1]
  local b = TERR[i0 + k]
  return a + (b - a) * (s - k)
end
function probeTerrain(x, y, z)
  local ly = pos('sim/flightmodel/position/local_y')
  local gy = ly - pos('sim/flightmodel/position/y_agl')
  if terrFresh() then
    local lx, lz = pos('sim/flightmodel/position/local_x'), pos('sim/flightmodel/position/local_z')
    local dx, dz = x - lx, z - lz  -- east, south metres from the aircraft
    local lat0, lon0 = pos('sim/flightmodel/position/latitude'), pos('sim/flightmodel/position/longitude')
    local R = 6378137
    local north0 = -dz
    -- ray: the rays are told apart in the aircraft's current frame (left / centre / right of the direction Felis uses)
    local gs = pos('sim/flightmodel/position/groundspeed')
    local dc = math.rad(gs > 11 and pos('sim/flightmodel/position/hpath') or pos('sim/flightmodel/position/psi'))
    local side = dx * math.cos(dc) + dz * math.sin(dc)  -- right
    local along0 = dx * math.sin(dc) - dz * math.cos(dc)
    if along0 > 1 or along0 < -1 then
      -- position relative to the profile origin, along the profile direction
      local north = math.rad(lat0 - TERR.lat) * R + north0
      local east = math.rad(lon0 - TERR.lon) * R * math.cos(math.rad(TERR.lat)) + dx
      local dp = math.rad(TERR.dir)
      local d = east * math.sin(dp) + north * math.cos(dp)
      if d > 0 then
        local e0 = pos('sim/flightmodel/position/elevation') - pos('sim/flightmodel/position/y_agl')
        local ray = side < -125 and 0 or (side > 125 and 2 or 1)
        local e
        local fineW = TERR.rw > 0 and TERR.rw / 30 or nil
        local fineS = TERR.rs > 0 and TERR.rs / 60 or nil
        if ray == 1 and fineS and (not fineW or fineS <= fineW) and d <= TERR.rs * 1.001 then e = profAt(100, 60, fineS, d, e0)
        elseif fineW and d <= TERR.rw * 1.001 then e = profAt(10 + ray * 30, 30, fineW, d, e0)
        elseif ray == 1 and fineS and d <= TERR.rs * 1.001 then e = profAt(100, 60, fineS, d, e0) end
        if e then return 0, x, ly + (e - pos('sim/flightmodel/position/elevation')), z, 0, 1, 0, 0, 0, 0, 0 end
      end
    end
  end
  return 0, x, gy, z, 0, 1, 0, 0, 0, 0, 0
end
-- popup panels
function subpanel(tbl)
  local name = tbl.name or 'subpanel'
  local c = S.createComponent(name, S.popups)
  set(c.position, tbl.position or { 0, 0, 100, 100 })
  c.size = { (tbl.position or {})[3] or 100, (tbl.position or {})[4] or 100 }
  c.components = tbl.components or {}
  set(c.visible, false)
  c.noBackground, c.noClose = tbl.noBackground, tbl.noClose
  if tbl.command then
    local cmd = createCommand(get(tbl.command), get(tbl.description))
    registerCommandHandler(cmd, 0, function(phase)
      if phase == 0 then set(c.visible, not toboolean(get(c.visible))) end
      return 0
    end)
  end
  S.popups.component(c)
  return c
end
function popup(a, b) local c = b or a; S.popups.component(c); return c end
function savePopupsPositions() end
-- runs draw() of every visible component once, with the counting backend: finds Lua errors in drawing code.
function S.drawPass()
  local function walk(c)
    if not c or not toboolean(get(c.visible)) then return end
    local ok, e = xpcall(function() c:draw() end, debug.traceback)
    if not ok then S.err('draw ' .. tostring(c.name), e) end
  end
  for _, c in ipairs(S.root and S.root.components or {}) do walk(c) end
  for _, c in ipairs(S.popups and S.popups.components or {}) do walk(c) end
end
