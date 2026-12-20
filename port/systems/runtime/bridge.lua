-- MSFS runtime bridge for the Tu-154M systems module (loaded by tu154_systems.wasm or the offline bridge harness).
local PKG = TU154_PKG or '.'
local WORK = TU154_WORK or '/work/tu154'
local M, C = msfs, tu154store
local floor, abs, max, min = math.floor, math.abs, math.max, math.min
local sfmt = string.format
local PREFS_PATH = WORK .. '/efb_prefs.ini'
local saveAck = 0
local EFB_PREF_FELIS = {
  { 'hide_rus',    'sim/custom/lang/hide_rus_objects',            0 },
  { 'hide_eng',    'sim/custom/lang/hide_eng_objects',            0 },
  { 'show_gns',    'sim/custom/anim/show_gns',                    0 },
  { 'yokes_hide',  'sim/cockpit2/switches/custom_slider_on',      8 },
  { 'have_pedals', 'sim/custom/have_pedals',                      0 },
  { 'crew_vo',     'sim/custom/sounds/enable_crew_vo',            0 },
  { 'failures_en', 'sim/custom/failures/failures_enabled',        0 },
  { 'op_limits',   'sim/custom/port/op_limits_enabled',           0 },
  { 'wear_en',     'sim/custom/port/wear_enabled',                0 },
  { 'snd_master',  'sim/custom/sounds_voulme',                    0 },
  { 'apu_rt',      'sim/custom/failures/apu_runtime',             0 },
  { 'eng1_rt',     'sim/custom/failures/engine_runtime_1',        0 },
  { 'eng2_rt',     'sim/custom/failures/engine_runtime_2',        0 },
  { 'eng3_rt',     'sim/custom/failures/engine_runtime_3',        0 },
  { 'brk_l',       'sim/custom/failures/brake_runtime_left',      0 },
  { 'brk_r',       'sim/custom/failures/brake_runtime_right',     0 },
  { 'oil_1',       'sim/custom/failures/engn_oil_qty_1',          0 },
  { 'oil_2',       'sim/custom/failures/engn_oil_qty_2',          0 },
  { 'oil_3',       'sim/custom/failures/engn_oil_qty_3',          0 },
  { 'hyd_1',       'sim/custom/hydro/gs_qty_1',                   0 },
  { 'hyd_2',       'sim/custom/hydro/gs_qty_2',                   0 },
  { 'hyd_3',       'sim/custom/hydro/gs_qty_3',                   0 },
}
local EFB_PREF_LVARS = {
  { 'nav_uns',         'TU_nav_uns_enabled' },
  { 'mcp_en',          'TU_mcp_as140_enabled' },
  { 'autofe',          'TU_autofe_master' },
  { 'auto_ck_lts_off', 'TU_auto_cockpit_lights_off' },
  { 'snd_engines',     'TU_snd_gain_engines' },
  { 'snd_wind',        'TU_snd_gain_wind' },
  { 'snd_cockpit',     'TU_snd_gain_cockpit' },
  { 'snd_warn',        'TU_snd_gain_warnings' },
  { 'snd_crew',        'TU_snd_gain_crew' },
  { 'nvu_gps_off',     'TU_EFB_NVU_GPS_OFF' },
}
local PKGET = M.pkget
_G.tu154pk = PKGET
local function pkbytes(p)
  if PKGET then local s = PKGET(p); if s then return s end end
  return nil
end
local rawdofile = dofile
-- The C library's io, kept before shim.lua replaces io.open / io.lines with Felis' X-Plane file system.
local rawopen, rawlines = io.open, io.lines
-- Dev override: a file of the package's lua/ or fixes/ that also exists under DEV = WORK/dev (LocalState ...\work\tu154\dev) is loaded from there instead.
local DEV = nil  -- set once config.lua is read
local devUsed = {}
local function devFile(p)
  if not DEV or p:sub(1, #PKG + 1) ~= PKG .. '/' then return nil end
  local rel = p:sub(#PKG + 2)
  if rel:sub(1, 4) ~= 'lua/' and rel:sub(1, 6) ~= 'fixes/' then return nil end
  local d = DEV .. '/' .. rel
  local f = rawopen(d, 'rb')
  if not f then return nil end
  f:close()
  if not devUsed[rel] then devUsed[rel] = true; M.log('dev override: ' .. rel .. ' <- ' .. d) end
  return d
end
local function pdofile(p)
  local d = devFile(p)
  if d then return rawdofile(d) end
  local s = pkbytes(p)
  if s then return assert(loadstring(s, '@' .. p))() end
  return rawdofile(p)
end
if PKGET then _G.dofile = pdofile end
local function plines(p)
  local d = devFile(p)
  if d then return rawlines(d) end
  local s = pkbytes(p)
  if not s then return io.lines(p) end
  local i = 1
  return function()
    if i > #s then return nil end
    local e = s:find('\n', i, true)
    local l
    if e then l = s:sub(i, e - 1); i = e + 1 else l = s:sub(i); i = #s + 1 end
    return l
  end
end
local R = {
  t = 0, frame = 0, booted = false, failed = false, opt = {}, mode = 'normal',
  quietUntil = 0, resyncPending = false, dfTime = 0, nonFinite = 0,
  n = { keys = 0, cmds = 0, imports = 0, exports = 0, writes = 0, events = 0, suppressed = 0, resyncs = 0, bridgeErrors = 0, pollRuns = 0, pollSkips = 0 }
}
_G.TU154RT = R
R.rawopen = rawopen  -- for bindings files outside Felis' file system (ap_tune.txt)
-- KLN 90B navdata from the game's database: comm bus to the panel gauge's TU154_KLN.js
if rawget(_G, "msfs") and msfs.bus_send then _G.TU154_KLNBUS = { send = msfs.bus_send, poll = msfs.bus_poll } end
local cfg = pdofile(PKG .. '/lua/config.lua')
do
  local f = rawopen(WORK .. '/config.lua', 'rb')
  if f then
    local s = f:read('*a'); f:close()
    local fn, e = loadstring(s, '=work/tu154/config.lua')
    local ok, t = false, e
    if fn then ok, t = pcall(fn) end
    if ok and type(t) == 'table' then
      for k, v in pairs(t) do cfg[k] = v end
      M.log('config: /work/tu154/config.lua applied')
    else
      M.log('config: /work/tu154/config.lua ignored: ' .. tostring(t))
    end
  end
end
R.cfg = cfg
if cfg.devOverride then DEV = TU154_DEV or (WORK .. '/dev') end
R.opt.rudderTiller = cfg.rudderControlsTiller and true or false
local function log(level, ...)
  if level <= (cfg.logLevel or 1) then M.log(sfmt(...)) end
end
R.log = log
local LOC = tonumber(cfg.locator) or 2
if M.locator then M.locator(LOC) end
local mark = (LOC >= 1 and M.mark) or function() end
local function csvRows(path)
  local rows, first = {}, true
  for line in plines(path) do
    line = line:gsub('\r$', '')
    if first then first = false
    elseif line ~= '' then
      local t = {}
      for c in (line .. ','):gmatch('([^,]*),') do t[#t + 1] = c end
      rows[#rows + 1] = t
    end
  end
  return rows
end
local EXPORTS = csvRows(PKG .. '/lua/exports.csv')  -- lvar, felis, elem, dir, hold, source
local COMMANDS = csvRows(PKG .. '/lua/commands.csv')  -- command, once, hold
local KEY = pdofile(PKG .. '/lua/keyevents.lua')
if tu154fs then tu154fs.mkdirs(WORK) end
local zids = {}
for _, r in ipairs(EXPORTS) do zids[r[1]] = M.zvar(r[1]) end
local zDirty = M.zvar('TU_CK_DIRTY')
local lastDirty, dirtyCooldown, lastPollRan = nil, 0, false
local zout = {}
function R.zout(name, v)
  local o = zout[name]
  if not o then o = { z = M.zvar(name) }; zout[name] = o end
  if o.v ~= v then M.zset(o.z, v); o.v = v end
end
local zinCache = {}
function R.zoutReset() zout = {}; zinCache = {} end
function R.zin(name)
  local id = zinCache[name]
  if not id then id = M.zvar(name); zinCache[name] = id end
  return M.zget(id) or 0
end
-- read another add-on's L: variable (bare name, e.g. 'FSDT_VAR_Frozen'): fsVarsGetLVarId finds only a variable that exists, so a missing one is asked for again every 2 s; 0 while missing
local lin, lretry = {}, {}
function R.lget(name)
  if not M.lvar then return 0 end
  local id = lin[name]
  if not id then
    if (R.t or 0) < (lretry[name] or -1) then return 0 end
    id = M.lvar(name)
    if not id or id < 0 then lretry[name] = (R.t or 0) + 2; return 0 end
    lin[name] = id
  end
  return M.lget(id) or 0
end
local S = pdofile(PKG .. '/lua/shim.lua')
S.mark = LOC >= 2 and M.mark or nil
R.S = S
local hcache = {}
local function H(name)
  local h = hcache[name]
  if h == nil then h = C.find(name) or false; hcache[name] = h end
  return h or nil
end
R.handle = H
local missingPut = {}
function R.get(name, i)
  local h = H(name)
  if not h then return 0 end
  return C.get(h, (i or 0) + 1, 0) or 0
end
function R.put(name, i, v)
  local h = H(name)
  if not h then
    if not missingPut[name] then missingPut[name] = true; log(1, 'bridge: no property %s (write skipped)', name) end
    return
  end
  C.set(h, (i or 0) + 1, 0, v or 0)
end
local get, put = R.get, R.put
function R.cmd(name, phase)
  S.queueCommand(name, phase)
  R.n.cmds = R.n.cmds + 1
end
local units, avars, evars = {}, {}, {}
local function unit(u) local id = units[u]; if not id then id = M.unit(u); units[u] = id end return id end
local function avar(name)
  local id = avars[name]
  if not id then id = M.avar(name); avars[name] = id; if id < 0 then log(0, 'unknown SimVar %s', name) end end
  return id
end
local function evar(name)
  local id = evars[name]
  if not id then id = M.evar(name); evars[name] = id end
  return id
end
local lastFinite, badNF = {}, {}
local function finite(k, v)
  if v == v and v < 1e9 and v > -1e9 then lastFinite[k] = v; return v end
  R.nonFinite = R.nonFinite + 1
  if not badNF[k] then badNF[k] = true; log(0, 'non-finite SimVar read on %s (%s): replaced', k, tostring(v)) end
  return lastFinite[k] or 0
end
local varInfo = {}
local function getVarInfo(var)
  local vi = varInfo[var]
  if not vi then
    local isE = var:sub(1, 2) == 'E:'
    local raw = var:sub(3)
    vi = { e = isE, id = isE and evar(raw) or avar(raw), pk = {} }
    varInfo[var] = vi
  end
  return vi
end
function R.aget(var, u, p)
  local vi = getVarInfo(var)
  local pk = p == nil and '' or p
  local k = vi.pk[pk]
  if not k then k = var .. (p ~= nil and (':' .. tostring(p)) or ''); vi.pk[pk] = k end
  local v
  if vi.e then v = M.eget(vi.id, unit(u))
  else v = M.aget(vi.id, unit(u), p) end
  if v == nil then return 0 end
  return finite(k, v)
end
function R.setA(var, u, val, p)
  if R.mode ~= 'normal' then R.n.suppressed = R.n.suppressed + 1; return end
  local vi = getVarInfo(var)
  M.aset(vi.id, unit(u), p, val)
  R.n.writes = R.n.writes + 1
end
function R.key(name, p0, p1)
  if R.mode ~= 'normal' then R.n.suppressed = R.n.suppressed + 1; return end
  local id = KEY[name]
  if not id then return end
  M.key(id, p0 or 0, p1 or 0)
  R.n.events = R.n.events + 1
end
local lastOut = {}
function R.changed(k, v)
  if lastOut[k] == v or R.mode == 'quiet' then return false end
  lastOut[k] = v
  return R.mode == 'normal'
end
local TH_CK = 'sim/cockpit2/engine/actuators/throttle_ratio'
local TH_ALL = 'sim/cockpit2/engine/actuators/throttle_ratio_all'
local TH_XP = 'sim/flightmodel/engine/ENGN_thro'
local lv, pending, forced = { { v = 0 }, { v = 0 }, { v = 0 } }, {}, {}
local lastAll = nil
function R.lever(n, v, _hw, force)
  if n >= 1 and n <= 3 then pending[n] = v; forced[n] = force or nil end
end
function R.leverOf(n) return (lv[n] and lv[n].v) or 0 end
local function leverSync()
  local allCur = get(TH_ALL, 0)
  local allMoved = (lastAll ~= nil and abs(allCur - lastAll) > 1e-5)
  for n = 1, 3 do
    local i, L = n - 1, lv[n]
    local cCk = get(TH_CK, i)
    local cXp = get(TH_XP, i)
    local v = L.v
    if not L.hasW then v = cXp
    elseif allMoved then v = allCur
    elseif abs(cCk - L.w1) > 1e-5 then v = cCk
    elseif abs(cXp - L.w2) > 1e-5 then v = cXp
    end
    local p = pending[n]
    if p ~= nil then
      pending[n] = nil
      v = p
      forced[n] = nil
    end
    if v < 0 then v = 0 elseif v > 1 then v = 1 end
    L.v = v
    if abs(cCk - v) > 1e-6 then put(TH_CK, i, v) end
    if abs(cXp - v) > 1e-6 then put(TH_XP, i, v) end
    L.hasW = true
    L.w1 = get(TH_CK, i)
    L.w2 = get(TH_XP, i)
  end
  local mean = (lv[1].v + lv[2].v + lv[3].v) / 3
  if allMoved then lastAll = allCur
  else put(TH_ALL, 0, mean); lastAll = get(TH_ALL, 0) end
end
local B
local reads, zcmds, keyHandlers = {}, {}, {}
-- Random seed: Felis seeds math.random with os.time() (main.lua); the shim's default is a fixed 1, which gave every flight the same engine spread, battery capacity and random failures.
local function bootSeed()
  if type(cfg.seed) == 'number' then return cfg.seed end
  local t = M.eget(evar('ABSOLUTE TIME'), unit('seconds')) or 0
  if not (t == t) or t <= 0 then return 1 end
  return floor(((t % 86400) * 1000 + (M.clock() or 0) * 1e6) % 2147483646) + 1
end
local function boot()
  local t0 = M.clock()
  local nullFiles = {}
  if cfg.msrpFiles == false then nullFiles[#nullFiles + 1] = '%.bbox$' end
  local acfDir = TU154_ACF or (PKG .. '/acf')
  local xpRoot = TU154_XPROOT or (PKG .. '/xp_empty')
  local fixes = {}
  local klnFix = PKG .. '/fixes/KLN90/KLN90_3d.lua'
  if S.fileExists(klnFix) then fixes['KLN90/KLN90_3d.lua'] = devFile(klnFix) or klnFix end
  local fuelFix = PKG .. '/fixes/fuel_system/fuel_tanks.lua'
  if cfg.fuel == 'native' and S.fileExists(fuelFix) then fixes['fuel_system/fuel_tanks.lua'] = devFile(fuelFix) or fuelFix end
  -- native MSFS attitude hold: Felis' ABSU outer loops publish their pitch / bank targets
  local absuFix = PKG .. '/fixes/main_panel/absu/absu_controls.lua'
  if cfg.absu == 'native' and S.fileExists(absuFix) then fixes['main_panel/absu/absu_controls.lua'] = devFile(absuFix) or absuFix end
  local absuModeFix = PKG .. '/fixes/main_panel/absu/absu_mode.lua'
  if S.fileExists(absuModeFix) then fixes['main_panel/absu/absu_mode.lua'] = devFile(absuModeFix) or absuModeFix end
  local absuAtFix = PKG .. '/fixes/main_panel/absu/absu_at.lua'
  if S.fileExists(absuAtFix) then fixes['main_panel/absu/absu_at.lua'] = devFile(absuAtFix) or absuAtFix end
  local animFix = PKG .. '/fixes/animation/animation.lua'
  if S.fileExists(animFix) then fixes['animation/animation.lua'] = devFile(animFix) or animFix end
  local slowLoadFix = PKG .. '/fixes/animation/slow_load.lua'
  if S.fileExists(slowLoadFix) then fixes['animation/slow_load.lua'] = devFile(slowLoadFix) or slowLoadFix end
  local tawsTopFix = PKG .. '/fixes/main_panel/taws/scr_map_top.lua'
  if S.fileExists(tawsTopFix) then fixes['main_panel/taws/scr_map_top.lua'] = devFile(tawsTopFix) or tawsTopFix end
  local tawsSideFix = PKG .. '/fixes/main_panel/taws/scr_map_side.lua'
  if S.fileExists(tawsSideFix) then fixes['main_panel/taws/scr_map_side.lua'] = devFile(tawsSideFix) or tawsSideFix end
  -- UNS-1 on the NVU position of the PNP
  local pnpFix = PKG .. '/fixes/main_panel/pnp.lua'
  if S.fileExists(pnpFix) then fixes['main_panel/pnp.lua'] = devFile(pnpFix) or pnpFix end
  -- TAWS mode 1 on the barometric descent rate
  local tawsWarnFix = PKG .. '/fixes/main_panel/taws/taws_warn_logic.lua'
  if S.fileExists(tawsWarnFix) then fixes['main_panel/taws/taws_warn_logic.lua'] = devFile(tawsWarnFix) or tawsWarnFix end
  -- Decoupled operational limits, wear/oil, and random failures
  for _, rel in ipairs({
    'engines_system/eng_fails.lua',
    'engines_system/vibration_logic.lua',
    'controls/control_fails.lua',
    'electric_system/electric_fails.lua',
    'antiice/antiice_fails.lua',
    'apu_system/apu_logic.lua',
    'apu_system/apu_fails.lua',
    'brake_system/brake_system.lua',
    'main_panel/misc_fails.lua',
    'lights_system/light_fails.lua',
    'hydro_system/hydro_fails.lua',
    -- altimeters and SVS on the pressure altitude
    'main_panel/svs.lua',
    'main_panel/vbe_altimeter/vbe_altimeter.lua',
    'main_panel/uvid_15fk.lua',
    'main_panel/mech_aneroid.lua',
    -- RSBN signal dropout & PPDA-P autonomous memory
    'main_panel/rsbn/rsbn_logic.lua',
    'main_panel/rsbn/rsbn_panel.lua',
  }) do
    local p = PKG .. '/fixes/' .. rel
    if S.fileExists(p) then fixes[rel] = devFile(p) or p end
  end
  S.COMPDIR = TU154_COMPDIR or (PKG .. '/components')
  S.prepare({
    felis = acfDir,
    work = WORK,
    xproot = xpRoot,
    xpdefs = PKG .. '/lua/xp_datarefs.csv',
    defaults = PKG .. '/lua/xp_datarefs_defaults.csv',
    dtmax = cfg.dtmax or 0.1,
    load = cfg.load or 'all',
    nullFiles = nullFiles,
    updateBudget = cfg.updateBudget,
    logCap = 2000,
    fixes = fixes,
    seed = bootSeed(),
  })
  S.loadXpDefs(PKG .. '/lua/sim_extra.csv')
  -- ZULU clock is fed directly from MSFS E:ZULU TIME; shim advances running & flight clocks
  S.timeRefs = { 'sim/time/total_running_time_sec', 'sim/time/total_flight_time_sec' }
  B = pdofile(PKG .. '/lua/bindings_phase1.lua')(R)
  S.defaultAction = function(c, phase)
    local fn = B.defaults[c.name]
    if fn then fn(phase) end
  end
  local ok, e = xpcall(function() S.boot() end, debug.traceback)
  if not ok then S.err('boot', e) end
  if not S.root then
    R.failed = true
    M.rt(0, #S.errors, 3, 0)
    log(0, 'STOP: Tu-154M avionics did not load: %s', tostring(e))
    return
  end
  -- Prevent save_state.lua from writing a dirty saved_state.ini to /work when saveState == 0
  if cfg.saveState == 0 then
    S.cfg.nullFiles[#S.cfg.nullFiles + 1] = 'saved_state%.ini$'
  end
  R.loadEfbPrefs()
  -- Default Random Failures to OFF on fresh installs (Felis dataref_creator_3 defaults to 1)
  if not (R.prefsLoaded and R.prefsLoaded.failures_en) then
    put('sim/custom/failures/failures_enabled', 0, 0)
  end
  -- Initialize prop_mode & ENGN_propmode to forward (1)
  for i = 0, 2 do
    put('sim/flightmodel/engine/ENGN_propmode', i, 1)
    put('sim/cockpit2/engine/actuators/prop_mode', i, 1)
  end
  -- Register SimVar read table (linear reads batched in C when M.rd_add is present; fn reads remain in Lua)
  local nr, skipped = 0, {}
  local hasCRd = (M.rd_add ~= nil and M.rd_run ~= nil)
  for _, r in ipairs(B.reads) do
    local h = H(r[1])
    if h then
      local isE = r[3]:sub(1, 2) == 'E:'
      local raw = r[3]:sub(3)
      local vid = isE and evar(raw) or avar(raw)
      local uid = unit(r[4])
      local key = r[3] .. (r[5] ~= nil and (':' .. tostring(r[5])) or '')
      if hasCRd and r[8] == nil then
        M.rd_add(h, r[2] or 0, isE, vid, uid, r[5], r[6] or 1, r[7] or 0, key)
      else
        reads[#reads + 1] = {
          key = key, h = h, i = r[2] or 0, name = r[1], e = isE,
          id = vid, u = uid, p = r[5], sc = r[6] or 1, of = r[7] or 0, fn = r[8]
        }
      end
      nr = nr + 1
    else
      skipped[#skipped + 1] = r[1]
    end
  end
  -- Register C-loop L:1 exports (exports.csv) and watched command L:1 vars (commands.csv)
  local nx, nmiss = 0, 0
  for _, r in ipairs(EXPORTS) do
    local h = H(r[2])
    local elem = tonumber(r[3]) or -1
    local hold = tonumber(r[5]) or 0
    if h then
      M.exp_add(h, elem < 0 and 0 or elem, zids[r[1]], r[4] == 'inout', hold, r[1])
      nx = nx + 1
    else
      nmiss = nmiss + 1
      if nmiss <= 10 then log(0, 'export without property: %s (%s)', r[1], r[2]) end
    end
  end
  for _, r in ipairs(COMMANDS) do
    zcmds[M.zw_add(M.zvar(r[2]), r[2])] = { r[1], 'once' }
    zcmds[M.zw_add(M.zvar(r[3]), r[3])] = { r[1], 'hold' }
  end
  -- Watch MSFS key events
  local nk = 0
  for name, fn in pairs(B.keys) do
    local id = KEY[name]
    if id then keyHandlers[id] = fn; M.keywatch(id); nk = nk + 1
    else log(1, 'key event not in SDK table: %s', name) end
  end
  -- Load HTML display feed (port/cockpit/displays/runtime/display_feed.lua)
  if cfg.displayFeed ~= false then
    local okDf, df = pcall(pdofile, PKG .. '/lua/display_feed.lua')
    if okDf and type(df) == 'function' then
      R.DF = df(S, { period = cfg.displayPeriod or 0.05 })
    else
      log(0, 'display feed failed to load: %s', tostring(df))
    end
  end
  -- Load EFB NVU dual-channel auto-loader (port/systems/runtime/efb_nvu.lua)
  if cfg.efbNvu ~= false then
    local okNvu, fnNvu = pcall(pdofile, PKG .. '/lua/efb_nvu.lua')
    if okNvu and type(fnNvu) == 'function' then
      R.EFB_NVU = fnNvu(R)
    else
      log(0, 'efb_nvu failed to load: %s', tostring(fnNvu))
    end
  end
  -- Load EFB Virtual Flight Engineer (Auto FE) runtime (port/systems/runtime/efb_fe.lua)
  if cfg.efbFe ~= false then
    local okFe, fnFe = pcall(pdofile, PKG .. '/lua/efb_fe.lua')
    if okFe and type(fnFe) == 'function' then
      R.EFB_FE = fnFe(R)
    else
      log(0, 'efb_fe failed to load: %s', tostring(fnFe))
    end
  end
  -- Load native crew, checklist & TAWS/TCAS voice bridge (port/systems/runtime/efb_voice.lua)
  if cfg.efbVoice ~= false then
    local okVo, fnVo = pcall(pdofile, PKG .. '/lua/efb_voice.lua')
    if okVo and type(fnVo) == 'function' then
      R.EFB_VOICE = fnVo(R)
    else
      log(0, 'efb_voice failed to load: %s', tostring(fnVo))
    end
  end
  -- Load under-mounted compact airliner MCP-154 controller (port/systems/runtime/efb_mcp.lua)
  if cfg.efbMcp ~= false then
    local okMcp, fnMcp = pcall(pdofile, PKG .. '/lua/efb_mcp.lua')
    if okMcp and type(fnMcp) == 'function' then
      R.EFB_MCP = fnMcp(R)
    else
      log(0, 'efb_mcp failed to load: %s', tostring(fnMcp))
    end
  end
  -- Load the AZS circuit breakers (port/systems/runtime/azs.lua)
  if cfg.azs ~= false then
    local okAzs, fnAzs = pcall(pdofile, PKG .. '/lua/azs.lua')
    if okAzs and type(fnAzs) == 'function' then
      local okRun, azs = pcall(fnAzs, R)
      if okRun then R.AZS = azs else log(0, 'azs failed to start: %s', tostring(azs)) end
    else
      log(0, 'azs failed to load: %s', tostring(fnAzs))
    end
  end
  R.booted = true
  collectgarbage('collect')
  collectgarbage('setpause', 120)
  collectgarbage('setstepmul', 250)
  M.rt(0, #S.errors, 2, 2)
  log(1, 'Tu-154M loaded in %.2f s (Lua load %.2f s): %d top-level components, %d Lua errors; %d SimVar reads (%d skipped); %d L:1 exports (%d missing); %d commands; %d key events; heap %.1f MB',
    M.clock() - t0, S.loadSeconds or 0, S.root and #S.root.components or 0, #S.errors,
    nr, #skipped, nx, nmiss, #COMMANDS, nk, (tu154mem and tu154mem() or 0) / 1048576)
end
local function protected(fn, what, ...)
  local ok, e = pcall(fn, ...)
  if not ok then
    R.n.bridgeErrors = R.n.bridgeErrors + 1
    if R.n.bridgeErrors <= 20 then log(0, 'bridge error in %s: %s', what, tostring(e)) end
  end
end
local function flushDisplayFeed(forceEval)
  if not R.DF then return end
  local c0 = M.clock()
  local updated = false
  if forceEval then R.DF.values(); updated = true
  else
    local ok, res = pcall(R.DF.frame, R.lastDt or 0.033)
    if ok and res then updated = true
    elseif not ok then R.n.bridgeErrors = R.n.bridgeErrors + 1; log(0, 'display feed error: %s', tostring(res)) end
  end
  if updated and R.DF.vals then
    local vals = R.DF.vals
    if not forceEval and R.DF.dirty and R.DF.bare then
      local dirty, bare, nDirty = R.DF.dirty, R.DF.bare, R.DF.nDirty or 0
      for i = 1, nDirty do
        local k = dirty[i]
        local b = bare[k]
        if b and b ~= 'TU_DSP_SEQ' then R.zout(b, vals[k]) end
      end
      if vals['L:1:TU_DSP_SEQ'] ~= nil then R.zout('TU_DSP_SEQ', vals['L:1:TU_DSP_SEQ']) end
    else
      local seqVal = nil
      local bareMap = R.DF.bare
      for k, v in pairs(vals) do
        local bare = (bareMap and bareMap[k]) or ((k:sub(1, 4) == 'L:1:') and k:sub(5) or k)
        if bare == 'TU_DSP_SEQ' then seqVal = v else R.zout(bare, v) end
      end
      if seqVal ~= nil then R.zout('TU_DSP_SEQ', seqVal) end
    end
  end
  R.dfTime = R.dfTime + (M.clock() - c0)
end
local function inputs(dt)
  mark(111)
  if M.rd_run then
    local nf = M.rd_run()
    if nf and nf > R.nonFinite then R.nonFinite = nf end
  end
  for k = 1, #reads do
    local r = reads[k]
    local v
    if r.e then v = M.eget(r.id, r.u) else v = M.aget(r.id, r.u, r.p) end
    if v ~= nil then
      if v ~= v or v >= 1e9 or v <= -1e9 then v = finite(r.key, v) else lastFinite[r.key] = v end
      v = v * r.sc + r.of
      if r.fn then v = r.fn(v) end
      C.set(r.h, r.i + 1, 0, v)
    end
  end
  mark(112)
  protected(B.pre, 'pre', dt)
  mark(113)
  local ev = M.keys()
  for j = 1, #ev, 3 do
    local f = keyHandlers[ev[j]]
    R.n.keys = R.n.keys + 1
    if f then protected(f, 'key ' .. ev[j], ev[j + 1], ev[j + 2]) end
  end
  mark(114)
  local curDirty = M.zget(zDirty) or 0
  local dirtyChanged = (lastDirty == nil) or (curDirty ~= lastDirty)
  if dirtyChanged then
    lastDirty = curDirty
    dirtyCooldown = 3
  elseif dirtyCooldown > 0 then
    dirtyCooldown = dirtyCooldown - 1
  end
  local fallbackTick = (R.frame % 6 == 0)
  local doPoll = (R.frame <= 10) or dirtyChanged or (dirtyCooldown > 0) or fallbackTick
  lastPollRan = doPoll
  if doPoll then
    R.n.pollRuns = R.n.pollRuns + 1
    local ch = M.zw_poll()
    for j = 1, #ch, 3 do
      local c, x, old = zcmds[ch[j]], ch[j + 1], ch[j + 2]
      if c then
        if c[2] == 'once' then
          local cnt = floor(x - old + 0.5)
          if cnt < 1 or cnt > 5 then cnt = 1 end
          for _ = 1, cnt do R.cmd(c[1], 'once') end
        elseif x > 1 or old > 1 then
          for step = floor(old) + 1, min(floor(x), floor(old) + 8) do
            R.cmd(c[1], (step % 2 == 1) and 'begin' or 'end')
          end
        else
          R.cmd(c[1], x > 0.5 and 'begin' or 'end')
        end
      end
    end
    mark(115)
    local nImp = M.imp_run(false)
    R.n.imports = R.n.imports + nImp
  else
    R.n.pollSkips = R.n.pollSkips + 1
  end
  mark(116)
  leverSync()
end
function TU154_frame(dt, entered, moved)
  if R.failed then return end
  if not R.booted then
    R.mode = 'quiet'
    mark(100)
    boot()
    R.resyncPending = true
    R.loadN = (R.loadN or 0) + 1
    return
  end
  if entered then
    R.resyncPending = true
    if moved == 2 then R.loadN = (R.loadN or 0) + 1 end
  end
  local resync = R.resyncPending
  R.resyncPending = false
  R.lastDt = dt
  R.t = R.t + dt
  R.frame = R.frame + 1
  local prevMode = R.mode
  R.mode = resync and 'prime' or (R.t < R.quietUntil and 'quiet' or 'normal')
  mark(101)
  if resync then R.zoutReset(); lastOut = {}; lastDirty = nil; dirtyCooldown = 3 end
  -- First normal frame after a RUN entry: every on-change output is sent once.
  if R.mode == 'normal' and prevMode ~= 'normal' then lastOut = {} end
  inputs(dt)
  if entered and (moved or 0) > 0 then
    S.callAll('onAirportLoaded', 1)
  end
  if resync then protected(B.resync, 'resync', entered and (moved or 0) > 0) end
  local wantSave = (get('sim/custom/save_state') >= 0.5 or (lastPollRan and R.zin('TU_save_state') >= 0.5))
  mark(103)
  S.frame(dt)
  mark(104)
  if #S.errors > (R.errLogged or 0) then
    for k = (R.errLogged or 0) + 1, min(#S.errors, cfg.errorLogMax or 50) do
      log(0, 'Lua error %d (t %.1f s): %s: %s', k, R.t, tostring(S.errors[k].where), (tostring(S.errors[k].msg):gsub('\n.*', '')))
    end
    R.errLogged = #S.errors
  end
  leverSync()
  mark(105)
  protected(B.post, 'post', dt)
  if R.EFB_NVU then protected(R.EFB_NVU.frame, 'efb_nvu', dt) end
  if R.EFB_FE then protected(R.EFB_FE.frame, 'efb_fe', dt) end
  if R.EFB_VOICE then protected(R.EFB_VOICE.frame, 'efb_voice', dt) end
  if R.EFB_MCP then protected(R.EFB_MCP.frame, 'efb_mcp', dt) end
  if R.AZS then protected(R.AZS.frame, 'azs', dt) end
  if wantSave then
    put('sim/custom/save_state', 0, 0)
    if zids['TU_save_state'] then M.zset(zids['TU_save_state'], 0) end
    R.saveEfbPrefs()
  end
  if resync then
    R.quietUntil = R.t + (cfg.quietSeconds or 2.0)
    R.n.resyncs = R.n.resyncs + 1
    log(1, 'RUN entry %d at t %.1f s: MSFS state synced, quiet until t %.1f s', R.n.resyncs, R.t, R.quietUntil)
  end
  mark(106)
  R.n.exports = R.n.exports + M.exp_run(R.t, cfg.exportBurst or 250)
  flushDisplayFeed(resync)
  mark(107)
  M.rt(R.frame % 1000000, #S.errors + R.n.bridgeErrors, 2, 2)
end
function R.loadEfbPrefs()
  R.prefsLoaded = {}
  local f = rawopen(PREFS_PATH, 'rb')
  if not f then return false end
  local raw = f:read('*a')
  f:close()
  if not raw or raw == '' then return false end
  local vals = {}
  for line in (raw .. '\n'):gmatch('(.-)\n') do
    line = line:gsub('\r$', '')
    local k, v = line:match('^([%w_]+)=([%-%.%deE%+]+)$')
    if k and v then
      local num = tonumber(v)
      if num and num == num and abs(num) < 1e9 then vals[k] = num end
    end
  end
  local nApplied = 0
  for _, spec in ipairs(EFB_PREF_FELIS) do
    local k, prop, idx = spec[1], spec[2], spec[3]
    if vals[k] ~= nil and H(prop) then
      put(prop, idx, vals[k])
      R.prefsLoaded[k] = true
      nApplied = nApplied + 1
    end
  end
  for _, spec in ipairs(EFB_PREF_LVARS) do
    local k, lv = spec[1], spec[2]
    if vals[k] ~= nil then
      R.zout(lv, vals[k])
      R.prefsLoaded[k] = true
      if k:sub(1, 4) == 'snd_' then R.prefsLoaded.snd_any = true end
      nApplied = nApplied + 1
    end
  end
  if R.prefsLoaded.snd_any or R.prefsLoaded.snd_master then
    R.zout('TU_snd_mixer_init', 1)
  end
  R.zout('TU_prefs_loaded', 1)
  log(1, 'efb_prefs: loaded %d values from %s', nApplied, PREFS_PATH)
  return true
end
function R.saveEfbPrefs()
  if not R.booted then return false end
  if tu154fs then tu154fs.mkdirs(WORK) end
  local f = rawopen(PREFS_PATH, 'w')
  if not f then
    log(0, 'efb_prefs: failed to open %s for write', PREFS_PATH)
    return false
  end
  local nSaved = 0
  for _, spec in ipairs(EFB_PREF_FELIS) do
    local k, prop, idx = spec[1], spec[2], spec[3]
    if H(prop) then
      local v = get(prop, idx)
      if v == v and abs(v) < 1e9 then
        f:write(k, '=', sfmt('%.6g', v), '\n')
        nSaved = nSaved + 1
      end
    end
  end
  for _, spec in ipairs(EFB_PREF_LVARS) do
    local k, lv = spec[1], spec[2]
    local v = R.zin(lv)
    if v == v and abs(v) < 1e9 then
      f:write(k, '=', sfmt('%.6g', v), '\n')
      nSaved = nSaved + 1
    end
  end
  f:close()
  saveAck = saveAck + 1
  R.zout('TU_save_state_ack', saveAck)
  log(1, 'efb_prefs: saved %d values to %s (ack %d)', nSaved, PREFS_PATH, saveAck)
  return true
end
function TU154_shutdown(quick)
  if R.booted then
    if not quick and (R.t or 0) > 5 then R.saveEfbPrefs() end
    if not quick then S.shutdown() end
    log(1, 'shutdown after %d frames: %d key events, %d commands, %d imports, %d L:1 writes, %d SimVar writes, %d key events sent, %d suppressed, %d RUN entries; Lua errors %d (bridge %d)',
      R.frame, R.n.keys, R.n.cmds, R.n.imports, R.n.exports, R.n.writes, R.n.events, R.n.suppressed, R.n.resyncs, #S.errors, R.n.bridgeErrors)
    if R.DF then log(1, 'display feed: %.4f ms/frame mean', R.dfTime / max(1, R.frame) * 1000) end
  end
end
function TU154_dump(path)
  local f = S.rawopen(path, 'w')
  if not f then return end
  for _, r in ipairs(EXPORTS) do
    local h = H(r[2])
    if h then
      local idx = tonumber(r[3]) or -1
      f:write(r[1], '=', sfmt('%.17g', C.get(h, (idx < 0 and 0 or idx) + 1, 0) or 0), '\n')
    end
  end
  f:close()
end
