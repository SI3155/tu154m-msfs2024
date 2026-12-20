-- tu154 SASL shim, harness flavour (Lua 5.1).
local S = {}
_G.TU154SHIM = S
local floor, huge, frexp, ldexp, min = math.floor, math.huge, math.frexp, math.ldexp, math.min
local sfmt, ssub, sgsub, sfind, srep = string.format, string.sub, string.gsub, string.find, string.rep
local tinsert, tremove, tconcat = table.insert, table.remove, table.concat
local copen, clines, rawremove = io.open, io.lines, os.remove
local traceback = debug.traceback
-- Package prefetch (MSFS runtime 0.1.2, vm\tu154_msfs.cpp msfs.pkget, set by bridge.lua as tu154pk before this file loads)
local PK = rawget(_G, 'tu154pk')
local MF = {}
MF.__index = MF
local function memline(f)
  local s, p = f.s, f.p
  if p > #s then return nil end
  local e = sfind(s, '\n', p, true)
  if e then f.p = e + 1; return ssub(s, p, e - 1) end
  f.p = #s + 1
  return ssub(s, p)
end
function MF:read(...)
  local n = select('#', ...)
  if n == 0 then return memline(self) end
  local out = {}
  for i = 1, n do
    local fmt, v = (select(i, ...)), nil
    if type(fmt) == 'number' then
      if self.p <= #self.s or fmt == 0 then v = ssub(self.s, self.p, self.p + fmt - 1); self.p = self.p + #v; if fmt == 0 and self.p > #self.s then v = nil end end
    else
      local c = ssub(tostring(fmt), 2, 2)
      if c == 'a' then v = ssub(self.s, self.p); self.p = #self.s + 1
      elseif c == 'l' then v = memline(self)
      elseif c == 'n' then
        local _, e, num = sfind(self.s, '^%s*([%+%-]?%d*%.?%d+[eE]?[%+%-]?%d*)', self.p)
        if num and tonumber(num) then v = tonumber(num); self.p = e + 1 end
      else error("bad argument #" .. i .. " to 'read' (invalid format)", 2) end
    end
    out[i] = v
    if v == nil then return unpack(out, 1, i) end
  end
  return unpack(out, 1, n)
end
function MF:lines() return function() return memline(self) end end
function MF:close() return true end
function MF:flush() return true end
function MF:setvbuf() return true end
function MF:write() return nil, 'file not writable (package file)' end
function MF:seek(whence, off)
  whence, off = whence or 'cur', off or 0
  local base = whence == 'set' and 0 or whence == 'end' and #self.s or self.p - 1
  self.p = math.max(0, base + off) + 1
  return self.p - 1
end
local function rawopen(p, mode)
  if PK and type(p) == 'string' and (mode == nil or mode == 'r' or mode == 'rb') then
    local s = PK(p)
    if s then return setmetatable({ s = s, p = 1 }, MF) end
    if s == false then return nil, p .. ': No such file or directory', 2 end
  end
  return copen(p, mode)
end
local function rawlines(p, ...)
  if PK and type(p) == 'string' then
    local s = PK(p)
    if s then return MF.lines(setmetatable({ s = s, p = 1 }, MF)) end
    if s == false then error(p .. ': No such file or directory', 2) end
  end
  if p == nil then return clines() end
  return clines(p, ...)
end
S.cget, S.cset = rawget(_G, 'get'), rawget(_G, 'set')  -- C get/set of the tu154rt runtime (nil on the DLL host)
-- %g pattern class
-- LuaJIT (Felis' VM) supports the Lua 5.2 pattern class %g (printable except space); PUC Lua 5.1 reads "%g" as a literal "g".
if string.find('a', '%g') ~= 1 then  -- no native %g (plain 5.1): install the rewrite
  local ofind, omatch, ogmatch, ogsub = string.find, string.match, string.gmatch, string.gsub
  local cache, ncache = {}, 0
  local function rewrite(p)
    local out, i, inset, n = {}, 1, false, #p
    while i <= n do
      local ch = ssub(p, i, i)
      if ch == '%' then
        local nx = ssub(p, i + 1, i + 1)
        if nx == 'g' then out[#out + 1] = inset and '%w%p' or '[%w%p]'
        elseif nx == 'G' then out[#out + 1] = inset and '%c%s' or '[^%w%p]'
        else out[#out + 1] = ch .. nx end
        i = i + 2
      elseif ch == '[' and not inset then
        inset = true; out[#out + 1] = ch; i = i + 1
        if ssub(p, i, i) == '^' then out[#out + 1] = '^'; i = i + 1 end
        if ssub(p, i, i) == ']' then out[#out + 1] = ']'; i = i + 1 end
      elseif ch == ']' and inset then inset = false; out[#out + 1] = ch; i = i + 1
      else out[#out + 1] = ch; i = i + 1 end
    end
    return tconcat(out)
  end
  local function pat(p)
    if type(p) ~= 'string' then return p end
    local c = cache[p]
    if c then return c end
    if ofind(p, '%', 1, true) and (ofind(p, '%g', 1, true) or ofind(p, '%G', 1, true)) then c = rewrite(p) else c = p end
    if ncache > 20000 then cache, ncache = {}, 0 end
    cache[p] = c; ncache = ncache + 1
    return c
  end
  string.find = function(s, p, init, plain) if plain then return ofind(s, p, init, plain) end return ofind(s, pat(p), init) end
  string.match = function(s, p, init) return omatch(s, pat(p), init) end
  string.gmatch = function(s, p) return ogmatch(s, pat(p)) end
  string.gsub = function(s, p, r, n) return ogsub(s, pat(p), r, n) end
  S.patternRewrite = rewrite
end
-- config / logging
S.cfg = { felis = 'felis_ce', work = nil, xproot = nil, xpdefs = nil, seed = 1, load = nil, verbose = false }
S.logLines = {}  -- every log line (for expect_log)
S.errors = {}
S.missingNames = {}  -- component names that could not be loaded
S.unknownRefs = {}  -- datarefs bound without a definition: name -> binder
local function joinArgs(...)
  local n = select('#', ...)
  local t = {}
  for i = 1, n do local v = select(i, ...); t[i] = tostring(v) end
  return tconcat(t, '\t')
end
local logIdx, cmdLogIdx = 0, 0
function S.logc(comp, level, ...)
  local line = (comp and ('"' .. comp .. '"\t') or '') .. joinArgs(...)
  local cap = S.cfg.logCap
  if cap then
    logIdx = (logIdx % cap) + 1
    S.logLines[logIdx] = line
  else
    S.logLines[#S.logLines + 1] = line
  end
  if S.cfg.verbose then io.stdout:write('[' .. level .. '] ' .. line .. '\n') end
end
function S.err(where, msg)
  S.errors[#S.errors + 1] = { where = where, msg = tostring(msg) }
  S.logc(nil, 'ERROR', where .. ': ' .. tostring(msg))
end
-- JSON (plans, results, readConfig)
S.json = {}
do
  local function esc(s) return (sgsub(s, '[%c"\\]', function(c) local m = { ['"'] = '\\"', ['\\'] = '\\\\', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }; return m[c] or sfmt('\\u%04x', c:byte()) end)) end
  local function enc(v, out)
    local tv = type(v)
    if tv == 'nil' then out[#out + 1] = 'null'
    elseif tv == 'boolean' then out[#out + 1] = v and 'true' or 'false'
    elseif tv == 'number' then
      if v ~= v or v == huge or v == -huge then out[#out + 1] = 'null'
      elseif v == floor(v) and v > -1e15 and v < 1e15 then out[#out + 1] = sfmt('%d', v) else out[#out + 1] = sfmt('%.10g', v) end
    elseif tv == 'string' then out[#out + 1] = '"' .. esc(v) .. '"'
    elseif tv == 'table' then
      local n = #v
      local isArr = n > 0 or next(v) == nil
      if isArr then for k in pairs(v) do if type(k) ~= 'number' or k < 1 or k > n or k ~= floor(k) then isArr = false break end end end
      if isArr then
        out[#out + 1] = '['
        for i = 1, n do if i > 1 then out[#out + 1] = ',' end enc(v[i], out) end
        out[#out + 1] = ']'
      else
        out[#out + 1] = '{'
        local first = true
        local keys = {}
        for k in pairs(v) do keys[#keys + 1] = tostring(k) end
        table.sort(keys)
        for _, k in ipairs(keys) do
          if not first then out[#out + 1] = ',' end
          first = false
          out[#out + 1] = '"' .. esc(k) .. '":'
          local val = v[k]; if val == nil then val = v[tonumber(k)] end
          enc(val, out)
        end
        out[#out + 1] = '}'
      end
    else out[#out + 1] = '"' .. tostring(v) .. '"' end
  end
  function S.json.encode(v) local out = {}; enc(v, out); return tconcat(out) end
  function S.json.decode(s)
    local pos = 1
    local function ws() pos = sfind(s, '[^ \t\r\n]', pos) or #s + 1 end
    local val
    local function str()
      local out, i = {}, pos + 1
      while true do
        local c = ssub(s, i, i)
        if c == '"' then pos = i + 1; return tconcat(out) end
        if c == '\\' then
          local d = ssub(s, i + 1, i + 1)
          local m = { b = '\b', f = '\f', n = '\n', r = '\r', t = '\t', ['"'] = '"', ['\\'] = '\\', ['/'] = '/' }
          if d == 'u' then local cp = tonumber(ssub(s, i + 2, i + 5), 16) or 63; out[#out + 1] = cp < 128 and string.char(cp) or '?'; i = i + 6
          else out[#out + 1] = m[d] or d; i = i + 2 end
        elseif c == '' then error('unterminated JSON string') else out[#out + 1] = c; i = i + 1 end
      end
    end
    val = function()
      ws()
      local c = ssub(s, pos, pos)
      if c == '{' then
        local t = {}; pos = pos + 1; ws()
        if ssub(s, pos, pos) == '}' then pos = pos + 1; return t end
        while true do
          ws(); local k = str(); ws(); pos = pos + 1
          t[k] = val(); ws()
          local d = ssub(s, pos, pos); pos = pos + 1
          if d == '}' then return t end
        end
      elseif c == '[' then
        local t = {}; pos = pos + 1; ws()
        if ssub(s, pos, pos) == ']' then pos = pos + 1; return t end
        while true do
          t[#t + 1] = val(); ws()
          local d = ssub(s, pos, pos); pos = pos + 1
          if d == ']' then return t end
        end
      elseif c == '"' then return str()
      elseif ssub(s, pos, pos + 3) == 'true' then pos = pos + 4; return true
      elseif ssub(s, pos, pos + 4) == 'false' then pos = pos + 5; return false
      elseif ssub(s, pos, pos + 3) == 'null' then pos = pos + 4; return nil
      else
        local num = string.match(s, '^-?%d+%.?%d*[eE]?[-+]?%d*', pos)
        if not num or num == '' then error('bad JSON at ' .. pos) end
        pos = pos + #num; return tonumber(num)
      end
    end
    return val()
  end
end
-- virtual file system (HOST)
local function norm(p) return (sgsub(p, '\\', '/')) end
local function isAbs(p) return sfind(p, '^%a:/') or sfind(p, '^/') end
local function fileExists(p) local f = rawopen(p, 'rb'); if f then f:close(); return true end return false end
S.fileExists = fileExists
S.rawopen = rawopen  -- io.open without Felis' virtual file system (runtime checks, logs)
local function mkdirs(p)  -- create the folder that will hold file p
  local dir = string.match(p, '^(.*)/[^/]*$')
  if not dir then return end
  if tu154fs then tu154fs.mkdirs(dir) return end
  if not fileExists(dir .. '/.') then os.execute('mkdir "' .. sgsub(dir, '/', '\\') .. '" 2>nul') end
end
-- folders that make up the merged view of a Felis directory: the work copy first, then the package/fixture (read-only)
function S.vfsDirs(p)
  p = sgsub(norm(p), '/+$', '')
  local acf, dirs = S.ACF, {}
  if isAbs(p) then
    if S.cfg.work and ssub(p, 1, #acf) == acf then dirs[#dirs + 1] = S.cfg.work .. '/acf' .. ssub(p, #acf + 1) end
    dirs[#dirs + 1] = p
  else
    if S.cfg.work then dirs[#dirs + 1] = S.cfg.work .. '/xp/' .. p end
    if S.cfg.xproot then dirs[#dirs + 1] = S.cfg.xproot .. '/' .. p end
  end
  return dirs
end
local function listDir(real)
  if tu154fs then return tu154fs.list(real) end
  if not io.popen then return nil end
  local out = {}
  for _, kind in ipairs({ { '/ad', 'directory' }, { '/a-d', 'file' } }) do
    local p = io.popen('dir /b ' .. kind[1] .. ' "' .. sgsub(real, '/', '\\') .. '" 2>nul')
    if p then for line in p:lines() do if line ~= '' then out[#out + 1] = { name = line, type = kind[2] } end end p:close() end
  end
  return out
end
S.listDir = listDir
-- Felis paths: absolute under the aircraft folder -> work copy first, then the Felis folder (read-only); relative paths are X-Plane-root-relative (navdata, FMS plans) -> cfg.xproot (fixture) / work/xp.
function S.vfsRead(p)
  p = norm(p)
  local acf = S.ACF
  if isAbs(p) then
    if S.cfg.work and ssub(p, 1, #acf) == acf then
      local w = S.cfg.work .. '/acf' .. ssub(p, #acf + 1)
      if fileExists(w) then return w end
    end
    return p
  end
  if S.cfg.work then local w = S.cfg.work .. '/xp/' .. p; if fileExists(w) then return w end end
  if S.cfg.xproot then return S.cfg.xproot .. '/' .. p end
  return nil
end
function S.vfsWrite(p)
  p = norm(p)
  local acf = S.ACF
  if not S.cfg.work then return nil end
  if isAbs(p) then
    if ssub(p, 1, #acf) == acf then return S.cfg.work .. '/acf' .. ssub(p, #acf + 1) end
    return S.cfg.work .. '/abs/' .. sgsub(p, ':', '')
  end
  return S.cfg.work .. '/xp/' .. p
end
-- S.cfg.nullFiles: Lua patterns of Felis paths that read as absent and whose writes go nowhere, without a file call (used in MSFS runtime for flight recorder .bbox files).
local NULLF = { write = function(self) return self end, close = function() return true end, flush = function() return true end,
  seek = function() return 0 end, setvbuf = function() return true end, read = function() return nil end, lines = function() return function() return nil end end }
local NULLMT = { __index = NULLF }
S.nullWrites = 0
local function isNull(p)
  local n = S.cfg.nullFiles
  if not n then return false end
  for _, pat in ipairs(n) do if sfind(p, pat) then return true end end
  return false
end
local function vopen(path, mode)
  mode = mode or 'r'
  local writing = sfind(mode, '[wa+]') ~= nil
  if type(path) == 'string' and isNull(norm(path)) then
    if writing then S.nullWrites = S.nullWrites + 1; return setmetatable({}, NULLMT) end
    return nil, path .. ': No such file or directory', 2
  end
  local real = writing and S.vfsWrite(path) or S.vfsRead(path)
  if not real then return nil, tostring(path) .. ': No such file or directory', 2 end
  if writing and sfind(mode, 'a') and not fileExists(real) then
    local src = S.vfsRead(path); if src and fileExists(src) then local a = rawopen(src, 'rb'); local b = rawopen(real, 'wb'); if not b then mkdirs(real); b = rawopen(real, 'wb') end; if a and b then b:write(a:read('*a')) end; if a then a:close() end; if b then b:close() end end
  end
  local f, e, c = rawopen(real, mode)
  if not f and writing then mkdirs(real); f, e, c = rawopen(real, mode) end
  return f, e, c
end
io.open = vopen
io.lines = function(path, ...) if path == nil then return rawlines() end local real = S.vfsRead(path); if not real or not fileExists(real) then error(tostring(path) .. ': No such file or directory', 2) end return rawlines(real, ...) end
os.remove = function(path) local w = S.vfsWrite(path); if w and fileExists(w) then return rawremove(w) end return nil, tostring(path) .. ': No such file or directory' end
-- float32 + type conversion
local function f32(x)
  if x ~= x or x == 0 or x == huge or x == -huge then return x end
  local m, e = frexp(x)
  m = floor(m * 16777216 + 0.5) / 16777216
  local r = ldexp(m, e)
  if r > 3.4028234663852886e38 then return huge elseif r < -3.4028234663852886e38 then return -huge end
  return r
end
S.f32 = f32
local ARR = { fa = true, ia = true }
local INT = { i = true, ia = true }
local FLT = { f = true, fa = true }
local function num(x)
  local tx = type(x)
  if tx == 'number' then return x end
  if tx == 'boolean' then return x and 1 or 0 end
  return tonumber(x) or 0
end
local function conv(t, x)  -- value as stored in an X-Plane dataref of type t (assumption: C cast for int = truncation)
  x = num(x)
  if INT[t] then if x >= 0 then return floor(x) else return -floor(-x) end end
  if FLT[t] then if S.cfg.fast then return x end return f32(x) end
  return x
end
S.conv = conv
-- property store
S.store = {}
S.resizes = {}
local function resize(e, n)
  if n == e.size then return end
  local r = S.resizes[e.name]
  if not r then r = { 0, n, n, n }; S.resizes[e.name] = r end
  r[1] = r[1] + 1; if n < r[2] then r[2] = n end; if n > r[3] then r[3] = n end; r[4] = n
  local v = e.v
  for i = e.size + 1, n do v[i] = 0 end
  for i = n + 1, e.size do v[i] = nil end
  e.size = n
end
function S.newEntry(name, t, size, default, grow)
  local e = { name = name, t = t, size = size or 1, grow = (ARR[t] and grow) and true or nil }
  if ARR[t] then
    local v = {}
    for i = 1, e.size do v[i] = 0 end
    if type(default) == 'table' then for i = 1, min(#default, e.size) do v[i] = conv(t, default[i]) end end
    e.v = v
  elseif t == 's' then e.v = type(default) == 'string' and default or (default ~= nil and tostring(default) or '')
  else e.v = conv(t, default or 0) end
  S.store[name] = e
  return e
end
S.nGets, S.nSets = 0, 0
local function mkProp(e, binder, elem)
  local p = { __p = 1, name = e.name }
  local t = e.t
  local castInt = INT[binder] and not INT[t] and t ~= 's'  -- e.g. globalPropertyi on a float dataref: SASL floors
  if elem then
    p.get = function()
      local v = e.v
      local x
      if type(v) == 'table' then x = v[elem] or 0 elseif elem == 1 then x = v else x = 0 end
      if castInt then return floor(x) end
      return x
    end
    p.set = function(_, x)
      if castInt then x = floor(num(x)) end
      local v = e.v
      if type(v) == 'table' then
        if elem >= 1 and elem <= e.size then v[elem] = conv(t, x)
        elseif e.grow and elem > e.size and elem <= 1048576 then resize(e, elem); v[elem] = conv(t, x) end
      elseif elem == 1 then e.v = conv(t, x) end
    end
  elseif ARR[t] then
    p.get = function()
      local v, r = e.v, {}
      if castInt then for i = 1, e.size do r[i] = floor(v[i]) end else for i = 1, e.size do r[i] = v[i] end end
      return r
    end
    p.set = function(_, x)
      local v = e.v
      if type(x) == 'table' then
        local n = #x
        if e.grow and n ~= e.size then resize(e, n) end
        for i = 1, min(n, e.size) do local xi = x[i]; if castInt then xi = floor(num(xi)) end v[i] = conv(t, xi) end
      elseif e.size > 0 then v[1] = conv(t, x) end
    end
  elseif t == 's' then
    p.get = function() return e.v end
    p.set = function(_, x) e.v = x == nil and '' or tostring(x) end
  else
    p.get = function() local x = e.v; if type(x) == 'table' then x = x[1] or 0 end if castInt then return floor(x) end return x end
    p.set = function(_, x) if castInt then x = floor(num(x)) end if type(e.v) == 'table' then e.v[1] = conv(t, x) else e.v = conv(t, x) end end
  end
  p.size = function() return e.size end
  p.free = function() end
  p.raw = function() return nil end
  return p
end
local ELEM = { f = 'fa', i = 'ia', fa = 'fa', ia = 'ia' }
local function bind(name, binder, elem)
  local e = S.store[name]
  if not e and not elem and ELEM[binder] then
    local base, idx = string.match(name, '^(.+)%[(%d+)%]$')
    if base then
      local b = S.store[base]
      if not b then S.unknownRefs[base] = ELEM[binder]; b = S.newEntry(base, ELEM[binder], 16) end
      if b.t == 'fa' or b.t == 'ia' then return mkProp(b, binder, tonumber(idx) + 1) end
    end
  end
  if not e then
    S.unknownRefs[name] = binder
    e = S.newEntry(name, binder, ARR[binder] and 16 or 1)
  end
  return mkProp(e, binder, elem)
end
S.bind = bind
-- SASL property API (globals)
local localPropMT = { __index = {
  get = function(self) local x = self.v; if type(x) == 'function' then return x() end return x end,
  set = function(self, x) self.v = x; self.value = x end,
  raw = function(self) return self.v end } }
function isProperty(v) return type(v) == 'table' and v.__p end
function createProperty(value)
  if isProperty(value) then return value end
  return setmetatable({ __p = 1, v = value, value = value }, localPropMT)
end
function get(p)
  if type(p) == 'table' and p.__p then
    local inner = p.v
    if type(inner) == 'table' and inner.__p then return get(inner) end
    if p.name then S.nGets = S.nGets + 1 end
    return p:get()
  end
  if type(p) == 'function' then return p() end
  return p
end
function set(p, value)
  if type(p) == 'table' and p.__p then
    local inner = p.v
    if type(inner) == 'table' and inner.__p then return set(inner, value) end
    if p.name then S.nSets = S.nSets + 1 end
    p:set(value)
  end
end
function globalPropertyf(n) return bind(n, 'f') end
function globalPropertyi(n) return bind(n, 'i') end
function globalPropertyd(n) return bind(n, 'd') end
function globalPropertys(n) return bind(n, 's') end
function globalPropertyfa(n) return bind(n, 'fa') end
function globalPropertyia(n) return bind(n, 'ia') end
function globalPropertyfae(n, i) return bind(n, 'fa', i) end
function globalPropertyiae(n, i) return bind(n, 'ia', i) end
function globalProperty(n)
  if S.store[n] then return mkProp(S.store[n], S.store[n].t) end
  local base, idx = string.match(n, '^(.+)%[(%d+)%]$')
  if base and S.store[base] then return mkProp(S.store[base], S.store[base].t, tonumber(idx) + 1) end
  S.logc(nil, 'ERROR', "can't find dataref " .. n)
  return nil
end
local function create(name, t, default)
  local e = S.store[name]
  if not e then
    local size = 1
    if ARR[t] then
      if type(default) == 'number' then size = default; default = nil elseif type(default) == 'table' then size = #default else size = 1 end
    end
    e = S.newEntry(name, t, size, default, true)  -- SASL-created: arrays size by what is written
    e.created = true
  else
    S.logc(nil, 'WARN', 'dataref created twice: ' .. name)
  end
  return mkProp(e, t)
end
function createGlobalPropertyf(n, d) return create(n, 'f', d) end
function createGlobalPropertyi(n, d) return create(n, 'i', d) end
function createGlobalPropertyd(n, d) return create(n, 'd', d) end
function createGlobalPropertys(n, d) return create(n, 's', d) end
function createGlobalPropertyfa(n, d) return create(n, 'fa', d) end
function createGlobalPropertyia(n, d) return create(n, 'ia', d) end
-- harness access by X-Plane name ("name" or "name[i]" with 0-based i)
function S.hget(name)
  local base, idx = string.match(name, '^(.+)%[(%d+)%]$')
  local e = S.store[base or name]
  if not e then error('unknown property ' .. name, 2) end
  if base then return type(e.v) == 'table' and e.v[tonumber(idx) + 1] or (tonumber(idx) == 0 and e.v or 0) end
  if type(e.v) == 'table' then local r = {}; for i = 1, e.size do r[i] = e.v[i] end; return r end
  return e.v
end
function S.hset(name, value)
  local base, idx = string.match(name, '^(.+)%[(%d+)%]$')
  local e = S.store[base or name]
  if not e then error('unknown property ' .. name, 2) end
  if base then mkProp(e, e.t, tonumber(idx) + 1):set(value) else mkProp(e, e.t):set(value) end
end
-- backend-neutral accessors used by the rest of the shim
S.backend = 'lua'
function S.exists(name) return S.store[name] ~= nil end
function S.rawget(name) local e = S.store[name]; if not e then return nil end local v = e.v; if type(v) == 'table' then return v[1] end return v end
function S.rawset(name, x) local e = S.store[name]; if e then mkProp(e, e.t):set(x) end end
function S.rawadd(name, dx) local e = S.store[name]; if e then local v = e.v; if type(v) == 'table' then v[1] = conv(e.t, v[1] + dx) else e.v = conv(e.t, v + dx) end end end
function S.entryFill(e, x) if type(e.v) == 'table' then for i = 1, e.size do e.v[i] = conv(e.t, x) end else mkProp(e, e.t):set(x) end end
function S.entrySet(e, x) mkProp(e, e.t):set(x) end
function S.counts() return S.nGets, S.nSets end
function S.resetCounts() S.nGets, S.nSets = 0, 0 end
function S.resizeReport() return S.resizes end
-- C property store (tu154rt: the runtime VM): the same API on C arrays (float32/int32/double/strings); get()/set() are the runtime's C functions; property objects are {__p = 1, handle, element, cast}.
if tu154store then
  local C = tu154store
  local storeMT = { __index = { get = function(self) return get(self) end, set = function(self, v) set(self, v) end,
    size = function(self) local _, n = C.info(self[1]); return n end, free = function() end, raw = function() return nil end } }
  if C.bindmt then C.bindmt(storeMT, localPropMT) end
  S.backend = 'c'
  S.store = {}
  function S.newEntry(name, t, size, default, grow)
    local h = C.new(name, t, size or 1, default, (ARR[t] and grow) and true or false)
    local _, n = C.info(h)
    local e = { h = h, t = t, size = n, name = name }
    S.store[name] = e
    return e
  end
  function S.resizeReport() return C.resizes() end
  mkProp = function(e, binder, elem)
    local castInt = INT[binder] and not INT[e.t] and e.t ~= 's'
    local el = elem or 0
    local ci = castInt and 1 or 0
    local pk = (e.h >= 0 and e.h < 32768 and el >= 0 and el < 32768) and (e.h + ci * 32768 + el * 65536) or nil
    return setmetatable({ __p = 1, e.h, el, ci, pk, name = e.name }, storeMT)
  end
  get, set = S.cget, S.cset
  function S.hget(name)
    local base, idx = string.match(name, '^(.+)%[(%d+)%]$')
    local e = S.store[base or name]
    if not e then error('unknown property ' .. name, 2) end
    return C.get(e.h, base and (tonumber(idx) + 1) or 0, 0)
  end
  function S.hset(name, value)
    local base, idx = string.match(name, '^(.+)%[(%d+)%]$')
    local e = S.store[base or name]
    if not e then error('unknown property ' .. name, 2) end
    C.set(e.h, base and (tonumber(idx) + 1) or 0, 0, value)
  end
  function S.rawget(name) local e = S.store[name]; if not e then return nil end if e.t == 'fa' or e.t == 'ia' then return C.get(e.h, 1, 0) end return C.get(e.h, 0, 0) end
  function S.rawset(name, x) local e = S.store[name]; if e then C.set(e.h, 0, 0, x) end end
  function S.rawadd(name, dx) local e = S.store[name]; if e then C.add(e.h, dx) end end
  function S.entryFill(e, x) if e.t == 'fa' or e.t == 'ia' then local _, n = C.info(e.h); for i = 1, n do C.set(e.h, i, 0, x) end else C.set(e.h, 0, 0, x) end end
  function S.entrySet(e, x) C.set(e.h, 0, 0, x) end
  function S.counts() return C.stats() end
  function S.resetCounts() C.resetstats() end
end
-- commands
S.commands = {}
S.cmdLog = {}
S.heldByLua = {}  -- commands begun by Felis code (CONTINUE each frame)
S.frameNo = 0
local PHASE_NAME = { [0] = 'begin', [1] = 'continue', [2] = 'end' }
local function getCmd(name, desc)
  local c = S.commands[name]
  if not c then c = { name = name, desc = desc or '', handlers = {} }; S.commands[name] = c end
  return c
end
S.defaultAction = nil
local curCmdFn, curCmdPhase
local function callCmdFn() return curCmdFn(curCmdPhase) end
function S.runCommand(c, phase, by)
  if phase ~= 1 then
    local entry = { name = c.name, phase = PHASE_NAME[phase], frame = S.frameNo, by = by }
    local cap = S.cfg.logCap
    if cap then
      cmdLogIdx = (cmdLogIdx % cap) + 1
      S.cmdLog[cmdLogIdx] = entry
    else
      S.cmdLog[#S.cmdLog + 1] = entry
    end
  end
  local default = true
  for pass = 1, 2 do
    local handlers = c.handlers
    for i = 1, #handlers do
      local h = handlers[i]
      if (pass == 1) == h.before then
        curCmdFn, curCmdPhase = h.fn, phase
        local ok, r = xpcall(callCmdFn, traceback)
        -- `true` counts as 1: Felis' flap sound handler returns true (sounds/levers_souds.lua
        if not ok then S.err('command ' .. c.name, r) elseif pass == 1 and r ~= 1 and r ~= true then default = false end
      end
    end
    if pass == 1 and default then
      c.defaults = (c.defaults or 0) + 1
      if S.defaultAction then S.defaultAction(c, phase, by) end
    end
  end
end
S.axisHoldOff = { [15] = 2.0 }
S.axes = {}
function S.axisInput(i, v)
  v = tonumber(v) or 0
  local a = S.axes[i]
  if not a then a = { ref = v, tMove = S.axisHoldOff[i] and -1e9 or S.t }; S.axes[i] = a
  elseif math.abs(v - a.ref) > 0.01 then a.ref = v; a.tMove = S.t end
  a.v = v
end
function S.applyAxes()
  for i, a in pairs(S.axes) do
    local hold = S.axisHoldOff[i]
    local avail = (not hold or S.t - a.tMove <= hold) and 1 or 0
    S.hset('sim/joystick/joy_mapped_axis_value[' .. (i - 1) .. ']', a.v)
    S.hset('sim/joystick/joy_mapped_axis_avail[' .. (i - 1) .. ']', avail)
  end
end
S.searchPath = {}
S.chunkCache = {}
S.creating = {}
S.requested = {}
S.missing = {}
local function extractFileName(fp)
  for i = #fp, 1, -1 do
    local ch = ssub(fp, i, i)
    if ch == '.' then return ssub(fp, 1, i - 1), ssub(fp, i) elseif ch == '/' then return fp, nil end
  end
  return fp, nil
end
local function appendDefaultFileExtension(fp) local p, ext = extractFileName(fp); if ext == nil then return p .. '.lua' end return fp end
S.fixes = {}
S.fixesApplied = {}
local function loadChunk(path)
  local relp = path
  if ssub(path, 1, #S.MODDIR) == S.MODDIR then relp = ssub(path, #S.MODDIR + 2) end
  local fixed = S.fixes[relp]
  if fixed then S.fixesApplied[#S.fixesApplied + 1] = relp; S.logc(nil, 'INFO', 'fix applied: ' .. relp .. ' <- ' .. fixed); path = fixed end
  local fh = rawopen(path, 'rb')
  if not fh then return nil, 'cannot open ' .. path end
  local src = fh:read('*a'); fh:close()
  if ssub(src, 1, 3) == '\239\187\191' then src = ssub(src, 4) end
  if sfind(src, '\\x', 1, true) then
    src = sgsub(src, '(\\+)x(%x%x)', function(bs, hh) if #bs % 2 == 1 then return ssub(bs, 1, -2) .. sfmt('\\%03d', tonumber(hh, 16)) end end)
  end
  return loadstring(src, '@' .. relp .. (fixed and ' (fixed)' or ''))
end
function S.openFile(fileName)
  local name = extractFileName(fileName)
  for _, v in ipairs(S.searchPath) do
    local full, sub
    if #v > 0 then full = v .. '/' .. fileName; sub = v .. '/' .. name else full = fileName; sub = name end
    local ch = S.chunkCache[full]
    if ch then return ch[1], ch[2] end
    if fileExists(full) then
      local f, e = loadChunk(full)
      if f then S.chunkCache[full] = { f, nil }; return f else S.err('load ' .. full, e) end
    end
    local subFull = sub .. '/' .. fileName
    ch = S.chunkCache[subFull]
    if ch then return ch[1], ch[2] end
    if fileExists(subFull) then
      local f, e = loadChunk(subFull)
      if f then S.chunkCache[subFull] = { f, sub }; return f, sub else S.err('load ' .. subFull, e) end
    end
  end
  return nil
end
function addSearchPath(p) tinsert(S.searchPath, 1, (sgsub(p, '/$', ''))) end
function popSearchPath(p)
  if p then for k, v in ipairs(S.searchPath) do if v == p then tremove(S.searchPath, k) return end end return end
  tremove(S.searchPath, 1)
end
function addSearchResourcesPath(p) end
function isFileExists(fileName) local f = io.open(fileName); if f == nil then return false end f:close(); return true end
function toboolean(v) if v == 0 then return false end return v end
function isInRect(rect, x, y) return rect[1] <= x and rect[1] + rect[3] > x and rect[2] <= y and rect[2] + rect[4] > y end
function drawAll(components) for _, v in ipairs(components) do if v and toboolean(get(v.visible)) then v:draw() end end end
function drawAll3D(components) end
function drawAllObjects(components) end
local function noopUpdate() end
function updateAll(components)
  local top = S.deepTop  -- crash locator: direct children of a deep-marked top-level component (S.frame)
  if top then S.deepTop = nil; for k = 1, #components do S.mark(top + k); components[k]:update() end; S.deepTop = top; return end
  local u = rawget(components, '_u') or components
  for i = 1, #u do u[i]:update() end
end
local function defaultCompUpdate(comp) updateAll(comp.components) end
local function defaultMouse() return false end
local function createComponent(name, parent)
  local c = {
    components = {}, fbo = createProperty(false), fboAA = createProperty(0), renderTarget = -1, fpsLimit = createProperty(-1),
    frames = 0, noRenderSignal = createProperty(false), clip = createProperty(false), clipSize = createProperty({ 0, 0, 0, 0 }),
    draw = function(comp) drawAll(comp.components) end, drawObjects = function() end, draw3D = function() end,
    update = defaultCompUpdate,
    name = name, visible = createProperty(true), movable = createProperty(false), resizable = createProperty(false),
    focused = createProperty(false), resizeProportional = createProperty(true),
    onMouseDown = defaultMouse, onMouseUp = defaultMouse, onMouseHold = defaultMouse, onMouseMove = defaultMouse,
    onMouseWheel = defaultMouse, onKeyDown = defaultMouse, onKeyUp = defaultMouse,
    logInfo = function(...) S.logc(name, 'INFO', ...) end, logError = function(...) S.logc(name, 'ERROR', ...) end,
    logDebug = function(...) S.logc(name, 'DEBUG', ...) end, logWarning = function(...) S.logc(name, 'WARN', ...) end,
    print = function(...) S.logc(name, 'INFO', ...) end,
  }
  c._C = c
  c._defaultDraw = c.draw  -- the MSFS panel drawing (runtime\gl.lua) tells a component's own draw() from this one
  if parent then
    c._P = parent
    if parent.position then local pp = get(parent.position); c.size = { pp[3], pp[4] }
    elseif parent.size then c.size = parent.size end
    if c.size then c.position = createProperty({ 0, 0, c.size[1], c.size[2] }) end
  end
  c.componentsByName = {}
  c.component = function(a, b)
    local child = b or a
    tinsert(c.components, child)
    rawset(c.components, '_u', nil)
    if rawget(c, 'update') == noopUpdate then c.update = defaultCompUpdate end
    if b ~= nil and type(a) == 'string' then c.componentsByName[a] = child end
    return child
  end
  return c
end
S.createComponent = createComponent
local function compIndex(t, key)
  local comp = t
  while comp ~= nil do
    local v = rawget(comp, key)
    if v ~= nil then return v end
    comp = rawget(comp, '_P')
  end
  local v = _G[key]
  if v == nil then return S.loadComponent(key) end
  return v
end
local function argumentsToProperties(a)
  local r = {}
  for k, v in pairs(a) do
    if type(v) == 'function' then r[k] = v elseif isProperty(v) then r[k] = v else r[k] = createProperty(v) end
  end
  return r
end
local function mergeComponentTables(dest, src)
  for k, v in pairs(src) do
    if type(v) == 'table' then
      if not dest[k] then dest[k] = v
      elseif isProperty(dest[k]) and isProperty(v) then dest[k] = v
      else mergeComponentTables(dest[k], v) end
    else dest[k] = v end
  end
end
local function setupComponent(c, args)
  mergeComponentTables(c, argumentsToProperties(args))
  setmetatable(c, { __index = compIndex })
  c.defineProperty = function(n, d) if not rawget(c, n) then c[n] = createProperty(d) end end
  c.include = function(n) S.include(c, n) end
end
function S.include(c, name)
  S.logc(nil, 'INFO', 'including', name)
  name = appendDefaultFileExtension(name)
  local f, subdir = S.openFile(name)
  if not f then S.err('include', "Can't include script " .. name); return end
  if subdir then addSearchPath(subdir) end
  setfenv(f, c)
  local ok, e = xpcall(f, traceback)
  if not ok then S.err('include ' .. name, e) end
  if subdir then popSearchPath(subdir) end
end
function include(component, name) return S.include(component, name) end
function S.loadComponent(name, source, isRoot)
  if S.missing[name] then return nil end
  local f, subdir, fileName
  if type(source) == 'function' then f = source
  else
    if not isRoot then S.logc(nil, 'INFO', 'loading', name) end
    fileName = source or (name .. '.lua')
    if S.blocked and S.blocked[name] then f = function() end  -- harness: top-level component not selected by "load"
    else
      f, subdir = S.openFile(fileName)
      if not f then S.missing[name] = true; S.missingNames[#S.missingNames + 1] = name; S.logc(nil, 'ERROR', "can't load component", name); return nil end
    end
  end
  local constr = function(args)
    args = args or {}
    local parent = S.creating[#S.creating]
    if parent then
      if parent.name == 'module' and parent.size then parent.position = createProperty({ 0, 0, parent.size[1], parent.size[2] }) end
    elseif args.parent then parent = args.parent end
    if subdir then addSearchPath(subdir) end
    local t = createComponent(name, parent)
    args.parent = nil
    t.componentFileName = fileName
    t._posDefault = args.position == nil or nil
    setupComponent(t, args)
    if isProperty(t.position) or type(t.position) == 'function' then local cp = get(t.position); t.size = { cp[3], cp[4] }
    elseif parent then
      t.size = { 0, 0 }
      if isProperty(parent.position) or type(parent.position) == 'function' then local pp = get(parent.position); t.size = { pp[3], pp[4] }
      elseif parent.size then t.size = parent.size end
      t.position = createProperty({ 0, 0, t.size[1], t.size[2] })
    end
    t._sizeSet = t.size  -- draw recorder (drawrec.lua): a file that assigns `size` replaces this table
    S.creating[#S.creating + 1] = t
    -- harness "load AP/EPRL": a partly selected top-level component builds only the listed direct children
    local skip = S.only and parent and S.only[parent.name] and not S.only[parent.name][name]
    if not skip then
      setfenv(f, t)
      local ok, e = xpcall(function() f(t) end, traceback)
      if not ok then S.err('component ' .. name, e) end
    end
    S.creating[#S.creating] = nil
    if get(t.fpsLimit) ~= -1 then set(t.fbo, true) end
    if toboolean(get(t.fbo)) then t.renderTarget = sasl.gl.createRenderTarget(t.size[1] or 0, t.size[2] or 0, get(t.fboAA)) end
    if subdir then popSearchPath(subdir) end
    return t
  end
  _G[name] = constr
  return constr
end
function loadComponent(name, source, isRoot) return S.loadComponent(name, source, isRoot) end
function registerComponent(name, constructor) return S.loadComponent(name, constructor, false) end
function request(name, forceInstance)
  S.logc(nil, 'INFO', 'requesting', name)
  name = appendDefaultFileExtension(name)
  if S.requested[name] ~= nil and not forceInstance then return S.requested[name] end
  local f, subdir = S.openFile(name)
  if not f then S.err('request', "Can't request script " .. name); return nil end
  if subdir then addSearchPath(subdir) end
  local ok, r = xpcall(f, traceback)
  if subdir then popSearchPath(subdir) end
  if not ok then S.err('request ' .. name, r); return nil end
  if r == nil then r = true end
  S.requested[name] = r
  return r
end
-- context windows (10 in panels2d): components attached to the contextWindows root; window object methods used
function contextWindow(params)
  local name = params.name or 'cWindow'
  local c = createComponent(name)
  local pos = params.position or { 0, 0, 100, 100 }
  c.position = createProperty({ 0, 0, pos[3], pos[4] })
  c.size = { pos[3], pos[4] }
  set(c.visible, params.visible ~= nil and params.visible or false)
  c.components = params.components or {}
  if not get(params.noBackground) then
    local rect = _G.rectangle or S.loadComponent('rectangle')
    if rect then S.creating[#S.creating + 1] = c; tinsert(c.components, 1, rect({ position = { 0, 0, c.size[1], c.size[2] } })); S.creating[#S.creating] = nil end
  end
  local w = { c = c, visible = get(c.visible) and true or false, mode = 0 }
  function w:setIsVisible(v) self.visible = v and true or false; set(c.visible, self.visible) end
  function w:isVisible() return self.visible end
  function w:setMode(m) self.mode = m end
  function w:setPosition(x, y, ww, hh) end
  function w:getPosition() return 0, 0, c.size[1], c.size[2] end
  function w:setTitle() end
  function w:destroy() end
  tinsert(S.cwRoot.components, c)
  return w
end
-- sasl namespace
local idc = 0
local function newId() idc = idc + 1; return idc end
sasl = {}
local function logfn(level) return function(...) S.logc(nil, level, ...) end end
logInfo, logError, logWarning, logDebug = logfn('INFO'), logfn('ERROR'), logfn('WARN'), logfn('DEBUG')
sasl.logInfo, sasl.logError, sasl.logWarning, sasl.logDebug, sasl.logTrace = logInfo, logError, logWarning, logDebug, logfn('TRACE')
sasl.print = logInfo
print = logInfo  -- requested scripts run in _G: keep stdout for the driver protocol
sasl.getOS = function() return 'Windows' end
sasl.getXPVersion = function() return 12 end
sasl.getAircraftPath = function() return S.ACF end
sasl.getProjectPath = function() return S.MODDIR end
getProjectPath = sasl.getProjectPath
sasl.createCommand = function(name, desc) return getCmd(name, desc) end
sasl.findCommand = function(name) return getCmd(name) end
sasl.registerCommandHandler = function(cmd, before, fn)
  if type(cmd) ~= 'table' then S.err('registerCommandHandler', 'command is ' .. tostring(cmd)); return end
  cmd.handlers[#cmd.handlers + 1] = { before = before == 1 or before == true, fn = fn }
end
sasl.unregisterCommandHandler = function(cmd, before, fn) if type(cmd) ~= 'table' then return end for i = #cmd.handlers, 1, -1 do if cmd.handlers[i].fn == fn then tremove(cmd.handlers, i) end end end
sasl.commandOnce = function(cmd) if type(cmd) == 'table' then S.runCommand(cmd, 0, 'felis'); S.runCommand(cmd, 2, 'felis') end end
sasl.commandBegin = function(cmd)
  if type(cmd) ~= 'table' or S.heldByLua[cmd.name] then return end
  S.runCommand(cmd, 0, 'felis'); S.heldByLua[cmd.name] = cmd
end
sasl.commandEnd = function(cmd)
  if type(cmd) ~= 'table' or not S.heldByLua[cmd.name] then return end
  S.heldByLua[cmd.name] = nil; S.runCommand(cmd, 2, 'felis')
end
findCommand, createCommand, registerCommandHandler = sasl.findCommand, sasl.createCommand, sasl.registerCommandHandler
commandOnce, commandBegin, commandEnd = sasl.commandOnce, sasl.commandBegin, sasl.commandEnd
sasl.findPluginBySignature = function() return -1 end
findPluginBySignature = sasl.findPluginBySignature
sasl.isPluginEnabled = function() return 0 end
sasl.disablePlugin = function() end
sasl.appendMenuItemWithCommand = function(menu, title, fn) return newId() end
sasl.registerGlobalKeyHandler = function(fn) S.keyHandler = fn; return newId() end
sasl.getClipboardText = function() return '' end
-- merged view: entries of the work copy, then package/fixture entries not shadowed by the work copy (names sorted per folder, as SASL's own order is unknown; Felis sorts or scans the result itself)
sasl.listFiles = function(path)
  local out, seen = {}, {}
  if type(path) ~= 'string' then return out end
  for _, dir in ipairs(S.vfsDirs(path)) do
    local list = listDir(dir)
    if list then
      table.sort(list, function(a, b) return a.name < b.name end)
      for _, e in ipairs(list) do if not seen[e.name] then seen[e.name] = true; out[#out + 1] = e end end
    end
  end
  return out
end
-- SASL config files store every value as a string with a sibling "<key>__type__" (number/boolean/string), as seen in Felis' failures.json; readConfig converts back, writeConfig produces the same layout.
local function untype(t)
  local out = {}
  for k, v in pairs(t) do
    if type(k) == 'string' and sfind(k, '__type__$') then
    elseif type(v) == 'table' then out[k] = untype(v)
    else
      local ty = t[tostring(k) .. '__type__']
      if ty == 'number' then out[k] = tonumber(v) elseif ty == 'boolean' then out[k] = (v == 'true' or v == true) else out[k] = v end
    end
  end
  return out
end
local function retype(t)
  local out = {}
  for k, v in pairs(t) do
    if type(v) == 'table' then out[k] = retype(v)
    else
      if type(v) == 'number' then out[k] = sfmt('%.17g', v) else out[k] = tostring(v) end
      out[tostring(k) .. '__type__'] = type(v)
    end
  end
  return out
end
sasl.readConfig = function(path, fmt)
  local f = io.open(path, 'r'); if not f then return nil end
  local s = f:read('*a'); f:close()
  local ok, t = pcall(S.json.decode, s)
  if ok and type(t) == 'table' then return untype(t) end
  return nil
end
sasl.writeConfig = function(path, fmt, tbl)
  local f = io.open(path, 'w'); if not f then return false end
  f:write(S.json.encode(retype(tbl))); f:close(); return true
end
sasl.options = setmetatable({}, { __index = function() return function() end end })
sasl.net = { setDownloadTimeout = function() end, downloadFileContentsAsync = function(url, cb) S.logc(nil, 'INFO', 'net request (not run in harness): ' .. url) end,
  downloadFileContentsSync = function() return false, 'offline' end }
sasl.aircraft = { placeUserAtLocation = function(...) S.lastPlaceUser = { ... } end }
-- X-Plane FMS (ND navdata / save_load): empty FMS in the harness
sasl.countFMSEntries = function() return 0 end
sasl.getDisplayedFMSEntry = function() return 0 end
sasl.getDestinationFMSEntry = function() return 0 end
sasl.getFMSEntryInfo = function() return 0, '', 0, 0, 0, 0 end
sasl.setFMSEntryInfo, sasl.setFMSEntryLatLon, sasl.setDisplayedFMSEntry, sasl.setDestinationFMSEntry, sasl.clearFMSEntry = function() end, function() end, function() end, function() end, function() end
local function w2l(lat, lon, alt)
  local lat0 = S.rawget('sim/flightmodel/position/latitude') or 0
  local lon0 = S.rawget('sim/flightmodel/position/longitude') or 0
  local R = 6378137
  local x = math.rad(lon - lon0) * R * math.cos(math.rad(lat0))
  local z = -math.rad(lat - lat0) * R
  return x, alt or 0, z
end
worldToLocal, sasl.worldToLocal = w2l, w2l
local function l2w(x, y, z)
  local lat0 = S.rawget('sim/flightmodel/position/latitude') or 0
  local lon0 = S.rawget('sim/flightmodel/position/longitude') or 0
  local R = 6378137
  local c = math.cos(math.rad(lat0)); if math.abs(c) < 1e-6 then c = 1e-6 end
  return lat0 - math.deg((z or 0) / R), lon0 + math.deg((x or 0) / (R * c)), y or 0
end
localToWorld, sasl.localToWorld = l2w, l2w
-- graphics: ids only (draw callbacks are not run by the harness)
sasl.gl = setmetatable({
  createTexture = function() return newId() end, createRenderTarget = function() return newId() end,
  loadImage = function() return newId() end, loadFont = function() return newId() end, loadBitmapFont = function() return newId() end,
  loadShader = function() return newId() end, createShaderProgram = function() return newId() end,
  importXPTexture = function() return newId(), 724, 512 end, getTextureSize = function() return 1, 1 end,
  measureText = function(font, text, size) return #tostring(text) * (size or 10) * 0.6, size or 10 end,
}, { __index = function() return function() end end })
sasl.al = { loadSample = function(path) return newId() end, playSample = function(id) S.samplesPlayed = (S.samplesPlayed or 0) + 1 end,
  stopSample = function() end, setSampleGain = function() end, isSamplePlaying = function() return false end,
  unloadSample = function() end }
sasl.windows = setmetatable({}, { __index = function() return function() end end })
-- constants used by Felis (values: SASL/XPLM conventions; only identity matters to Felis)
TEXT_ALIGN_LEFT, TEXT_ALIGN_RIGHT, TEXT_ALIGN_CENTER = 0, 1, 2
SASL_COMMAND_BEGIN, SASL_COMMAND_CONTINUE, SASL_COMMAND_END = 0, 1, 2
TYPE_UNKNOWN, TYPE_INT, TYPE_FLOAT, TYPE_DOUBLE, TYPE_STRING, TYPE_INT_ARRAY, TYPE_FLOAT_ARRAY, TYPE_SAMPLER = 0, 1, 2, 4, 32, 16, 8, 64
SHADER_TYPE_VERTEX, SHADER_TYPE_FRAGMENT, SHADER_TYPE_GEOMETRY = 0, 1, 2
AIRCRAFT_MENU_ID, PLUGINS_MENU_ID, NO_PLUGIN_ID = 1, 0, -1
SASL_CW_LAYER_FLIGHT_OVERLAY, SASL_CW_LAYER_FLOATING_WINDOWS, SASL_CW_MODE_FREE, SASL_CW_MONITOR_MAIN = 0, 1, 0, 0
AIRCRAFT_WXR_PILOT_TEX, AIRCRAFT_WXR_COPILOT_TEX = 1, 2
TEXT_RENDER_DEFAULT, TEXT_RENDER_FORCED_MONO = 0, 1
SASL_RENDER_2D_DEFAULT, SASL_RENDER_PANEL_DEFAULT = 0, 0
SASL_TIMEOUT_CONNECTION = 0
MB_LEFT, MB_RIGHT, MB_MIDDLE = 1, 2, 3
-- LuaJIT compatibility
jit = { off = function() end, on = function() end, flush = function() end, status = function() return false end, version = 'LuaJIT 2.1 (tu154 shim on ' .. _VERSION .. ')', os = 'Windows', arch = 'x86' }
package.preload['ffi'] = function()
  return { os = 'Windows', arch = 'x86', cdef = function() end,
    load = function() return { XPLMGetMagneticVariation = function(lat, lon) return S.magvar(lat, lon) end } end }
end
function S.magvar(lat, lon) return S.rawget('harness/magvar') or 0 end
if not bit then error('bit library missing (host must provide it)') end
-- X-Plane dataref defaults
function S.loadXpDefs(csvPath)
  local f = rawopen(csvPath, 'rb'); if not f then error('cannot open ' .. csvPath) end
  local first = true
  local TYPEMAP = { float = 'f', int = 'i', double = 'd', string = 's', ['float[]'] = 'fa', ['int[]'] = 'ia' }
  for line in f:lines() do
    line = sgsub(line, '\r$', '')
    if first then first = false
    elseif line ~= '' then
      local name, t, size, def = string.match(line, '^([^,]*),([^,]*),([^,]*),([^,]*)')
      local tt = TYPEMAP[t]
      if name and tt and not S.store[name] then
        local d = tonumber(def)
        if tt == 's' then d = def end
        S.newEntry(name, tt, tonumber(size) or 1, d)
      end
    end
  end
  f:close()
  S.newEntry('harness/magvar', 'f', 1, 0)
end
-- boot + frame
-- top-level components of avionics.lua, in its order
S.TOP = { 'dataref_creator_1', 'dataref_creator_2', 'dataref_creator_3', 'save_state', 'time_logic', 'flap_aero', 'KLN90',
  'main_panel', 'overhead', 'animation', 'electric_system', 'lights_system', 'apu_system', 'engines_system', 'fuel_system',
  'hydro_system', 'kskv', 'start_system', 'controls', 'fire_system', 'antiice', 'msrp', 'brake_system', 'sounds', 'panels_2d' }
-- always loaded: the property creators and the flight clock (frame_time is read everywhere)
S.BASE = { 'dataref_creator_1', 'dataref_creator_2', 'dataref_creator_3', 'time_logic' }
-- shared default values (port/systems/xp_datarefs_defaults.csv: name,value,owner,note); value = number, "text" or "{a,b,...}" (array); a single number for an array fills every element.
local function csvSplit(line)
  local out, cur, q, i = {}, {}, false, 1
  while i <= #line do
    local c = ssub(line, i, i)
    if q then
      if c == '"' and ssub(line, i + 1, i + 1) == '"' then cur[#cur + 1] = '"'; i = i + 1
      elseif c == '"' then q = false else cur[#cur + 1] = c end
    elseif c == '"' then q = true
    elseif c == ',' then out[#out + 1] = tconcat(cur); cur = {}
    else cur[#cur + 1] = c end
    i = i + 1
  end
  out[#out + 1] = tconcat(cur)
  return out
end
local function parseDefault(v)
  v = sgsub(sgsub(v or '', '^%s+', ''), '%s+$', '')
  if ssub(v, 1, 1) == '{' then
    local t = {}
    for x in string.gmatch(ssub(v, 2, -2), '[^,]+') do t[#t + 1] = tonumber(x) or 0 end
    return t
  end
  return tonumber(v) or v
end
function S.applyDefault(name, value)
  local e = S.store[name]
  if not e then return false end
  if (e.t == 'fa' or e.t == 'ia') and type(value) ~= 'table' then S.entryFill(e, value)
  elseif e.t == 's' then S.entrySet(e, tostring(value))
  elseif type(value) == 'table' and not (e.t == 'fa' or e.t == 'ia') then S.entrySet(e, value[1])
  else S.entrySet(e, value) end
  return true
end
S.lateDefaults = {}
S.lateSets = {}
function S.loadDefaults(csvPath)
  local f = rawopen(csvPath, 'rb'); if not f then return end
  local first = true
  for line in f:lines() do
    line = sgsub(line, '\r$', '')
    if first then first = false
    elseif line ~= '' and ssub(line, 1, 1) ~= '#' then
      local c = csvSplit(line)
      local name, value = c[1], parseDefault(c[2])
      -- TU154/* and other names Felis creates while loading (scp/api/*, SharedFlight/*...) are applied after the load
      if ssub(name, 1, 5) == 'TU154/' or not S.applyDefault(name, value) then S.lateDefaults[#S.lateDefaults + 1] = { name, value } end
    end
  end
  f:close()
end
-- prepare: store with X-Plane types/sizes and shared defaults; nothing of Felis has run yet (pre-boot inputs go here)
function S.prepare(cfg)
  for k, v in pairs(cfg or {}) do S.cfg[k] = v end
  S.ACF = norm(S.cfg.felis)
  -- Tu-154 layout: components under Custom Avionics, entry avionics.lua in the aircraft folder; panelDir = aircraft folder.
  S.MODDIR = S.ACF .. '/Custom Avionics'
  panelDir = S.ACF
  S.searchPath = { S.MODDIR, S.ACF, S.COMPDIR }
  if S.cfg.xpdefs then S.loadXpDefs(S.cfg.xpdefs) end
  if S.cfg.defaults then S.loadDefaults(S.cfg.defaults) end
  if S.cfg.dtmax == nil then S.cfg.dtmax = 0.1 end
  S.fixes = S.cfg.fixes or {}
  S.prepared = true
end
-- Random numbers: Lua 5.1's math.random draws from the C library's rand(), which differs between the stop-gap DLL (MSVC), the WASM VM (wasi-libc) and LuaJIT.
local rstate = 1
local function toint(x) x = tonumber(x) or 0; if x >= 0 then return floor(x) end return -floor(-x) end
function S.randomseed(s) s = toint(s) % 2147483646; rstate = s + 1 end
function S.random(m, n)
  local r
  if S.randomFixed then
    r = S.randomFixed
    if m == nil then return r end
    if r >= 1 then r = 1 - 2 ^ -52 end  -- integer forms stay inside their interval
  else
    rstate = (rstate * 48271) % 2147483647
    r = (rstate - 1) / 2147483646
  end
  if m == nil then return r end
  if n == nil then
    local u = toint(m)
    if u < 1 then error("bad argument #1 to 'random' (interval is empty)", 2) end
    return floor(r * u) + 1
  end
  local l, u = toint(m), toint(n)
  if l > u then error("bad argument #2 to 'random' (interval is empty)", 2) end
  return floor(r * (u - l + 1)) + l
end
function S.boot(cfg)
  if not S.prepared then S.prepare(cfg) end
  -- deterministic randomness: main.lua seeds with os.time(); the test's seed is used instead
  local seed = S.cfg.seed or 1
  S.randomseed(seed)
  math.random = S.random
  math.randomseed = function() S.randomseed(seed) end
  S.randomFixed = tonumber(S.cfg.randomAtLoad)  -- nil unless the test pins the load-time draws
  -- top-level selection; "AP/EPRL" selects AP but builds only its child EPRL
  if S.cfg.load and S.cfg.load ~= 'all' then
    local want = {}
    for _, n in ipairs(S.cfg.load) do
      local top, child = string.match(n, '^([^/]+)/(.+)$')
      if top then
        want[top] = true
        S.only = S.only or {}
        S.only[top] = S.only[top] or {}
        S.only[top][child] = true
      else want[n] = true end
    end
    for _, n in ipairs(S.BASE) do want[n] = true end
    S.blocked = {}
    for _, n in ipairs(S.TOP) do if not want[n] then S.blocked[n] = true end end
    -- a top-level component listed both alone and with children is loaded whole
    for _, n in ipairs(S.cfg.load) do if S.only and S.only[n] then S.only[n] = nil end end
  end
  S.popups = createComponent('popups'); S.popups.position = createProperty({ 0, 0, 2048, 2048 }); S.popups.size = { 2048, 2048 }
  S.cwRoot = createComponent('contextWindows')
  S.avRoot = createComponent('avionicsDevices')
  local t0 = hrtime and hrtime() or os.clock()
  popups = S.popups
  local c = S.loadComponent('module', 'avionics.lua', true)
  if not c then error('avionics.lua not found under ' .. S.ACF) end
  S.root = c({ position = { 0, 0, 2048, 2048 } })
  S.cwRoot._P = S.root; S.popups._P = S.root; S.avRoot._P = S.root
  S.loadSeconds = (hrtime and hrtime() or os.clock()) - t0
  for _, d in ipairs(S.lateDefaults) do if not S.applyDefault(d[1], d[2]) then S.logc(nil, 'WARN', 'default for unknown property ignored: ' .. d[1]) end end
  -- harness v1.2: TU154 set/hold lines placed before `boot` (the properties exist only now), before the callbacks
  for _, d in ipairs(S.lateSets) do local ok, e = pcall(S.hset, d[1], d[2]); if not ok then S.err('set before boot', e) end end
  S.callAll('onAirportLoaded', 1)
  S.callAll('onSceneryLoaded')
  S.randomFixed = nil
  S.optimizeTree()
end
local HOT_GLOBALS = {
  'get', 'set', 'math', 'table', 'string', 'bit', 'sasl', 'tonumber', 'tostring', 'type',
  'pairs', 'ipairs', 'next', 'select', 'unpack', 'pcall', 'xpcall', 'assert', 'error',
  'toboolean', 'isInRect', 'updateAll', 'drawAll', 'include',
  'playSample', 'stopSample', 'setSampleGain', 'setSamplePitch', 'isSamplePlaying', 'setMasterGain',
  'probeTerrain', 'localToWorld', 'worldToLocal', 'commandOnce', 'commandBegin', 'commandEnd',
  'findCommand', 'createCommand', 'registerCommandHandler', 'interpolate', 'line',
}
local SKIP_INHERIT = {
  _P = true, _C = true, _defaultDraw = true, _posDefault = true, _sizeSet = true,
  components = true, componentsByName = true, component = true, componentFileName = true,
  name = true, position = true, size = true, visible = true, movable = true, resizable = true,
  focused = true, resizeProportional = true, fbo = true, fboAA = true, renderTarget = true,
  fpsLimit = true, frames = true, noRenderSignal = true, clip = true, clipSize = true,
  update = true, draw = true, drawObjects = true, draw3D = true,
  onMouseDown = true, onMouseUp = true, onMouseHold = true, onMouseMove = true, onMouseWheel = true,
  onKeyDown = true, onKeyUp = true, logInfo = true, logError = true, logDebug = true, logWarning = true,
  print = true, defineProperty = true, include = true,
}
function S.optimizeTree()
  local visited = {}
  local function opt(c)
    if not c or visited[c] then return rawget(c, 'update') ~= noopUpdate end
    visited[c] = true
    local p = rawget(c, '_P')
    while p ~= nil do
      for k, v in pairs(p) do
        if not SKIP_INHERIT[k] and type(v) == 'table' and rawget(v, '__p') ~= nil and rawget(c, k) == nil then
          rawset(c, k, v)
        end
      end
      p = rawget(p, '_P')
    end
    for i = 1, #HOT_GLOBALS do
      local gk = HOT_GLOBALS[i]
      local gv = _G[gk]
      if gv ~= nil and rawget(c, gk) == nil then rawset(c, gk, gv) end
    end
    local cs = rawget(c, 'components')
    local u = {}
    if cs then
      for i = 1, #cs do
        local ch = cs[i]
        if ch and opt(ch) then u[#u + 1] = ch end
      end
      rawset(cs, '_u', u)
    end
    if rawget(c, 'update') ~= defaultCompUpdate or #u > 0 then return true end
    c.update = noopUpdate
    return false
  end
  opt(S.root)
  opt(S.popups)
  opt(S.cwRoot)
  opt(S.avRoot)
end
local function callCallback(name, comp, arg)
  local h = rawget(comp, name)
  if h then local ok, e = xpcall(function() h(arg) end, traceback); if not ok then S.err(name .. ' ' .. tostring(comp.name), e) end end
  for i = 1, #comp.components do callCallback(name, comp.components[i], arg) end
end
function S.callAll(name, arg)
  callCallback(name, S.popups, arg); callCallback(name, S.root, arg); callCallback(name, S.cwRoot, arg); callCallback(name, S.avRoot, arg)
end
S.t = 0
S.compTime = {}
S.heldCmds = {}  -- commands held by the test (begin without end)
S.pendingCmds = {}
-- clocks the shim advances by dt each frame; the MSFS bridge removes the ones it feeds from the sim (zulu/local time)
S.timeRefs = { 'sim/time/total_running_time_sec', 'sim/time/total_flight_time_sec', 'sim/time/zulu_time_sec', 'sim/time/local_time_sec' }
local curComp, curBudget = nil, 0
local function callCompUpdate() curComp:update() end
local function budgetHook()
  S.hookCount = S.hookCount + 1
  if S.hookCount * 100000 > curBudget then
    S.hookCount = -1e12
    error('runaway: more than ' .. curBudget .. ' Lua instructions in one update (endless loop?)', 2)
  end
end
function S.frame(dt)
  local TIME_REFS = S.timeRefs
  S.frameNo = S.frameNo + 1
  if S.beforeFrame then S.beforeFrame(dt) end
  if next(S.axes) then S.applyAxes() end
  -- command phases (test): BEGIN/END queued since the last frame, CONTINUE for held ones
  if #S.pendingCmds > 0 then
    local pend = S.pendingCmds; S.pendingCmds = {}
    local justBegun = nil
    for i = 1, #pend do
      local pc = pend[i]
      if pc.phase == 'once' then S.runCommand(pc.cmd, 0, 'test'); S.runCommand(pc.cmd, 2, 'test')
      elseif pc.phase == 'begin' then S.runCommand(pc.cmd, 0, 'test'); S.heldCmds[pc.cmd.name] = pc.cmd; justBegun = justBegun or {}; justBegun[pc.cmd.name] = true
      elseif pc.phase == 'end' then S.heldCmds[pc.cmd.name] = nil; S.runCommand(pc.cmd, 2, 'test') end
    end
    if next(S.heldCmds) then
      for n, c in pairs(S.heldCmds) do if not (justBegun and justBegun[n]) then S.runCommand(c, 1, 'test') end end
    end
  elseif next(S.heldCmds) then
    for _, c in pairs(S.heldCmds) do S.runCommand(c, 1, 'test') end
  end
  if next(S.heldByLua) then
    for _, c in pairs(S.heldByLua) do S.runCommand(c, 1, 'felis') end
  end
  -- time
  S.t = S.t + dt
  -- frame time seen by Felis is clamped (default 0.1 s, like Felis' own MIN(dt, 0.1)); sim clocks advance by the real dt
  local fdt = dt
  if S.cfg.dtmax and fdt > S.cfg.dtmax then fdt = S.cfg.dtmax end
  S.rawset('sim/operation/misc/frame_rate_period', fdt)
  S.rawset('sim/time/framerate_period', fdt)
  if dt > 0 then S.rawset('sim/flightmodel/position/M', (S.frameNo % 2 == 0) and 1e-3 or -1e-3) end
  for i = 1, #TIME_REFS do S.rawadd(TIME_REFS[i], dt) end
  -- update: one protected call per top-level component
  local clock = hrtime or os.clock
  local mark = S.mark
  local budget, hooked = S.cfg.updateBudget, false
  if budget and debug and debug.sethook then
    curBudget = budget
    debug.sethook(budgetHook, '', 100000)
    hooked = true
  end
  local disabled = S.disabled
  if not disabled then disabled = {}; S.disabled = disabled end
  local rootComps = S.root.components
  local deepMarks = mark and S.cfg.deepMarks or nil
  for i = 1, #rootComps do
    local c = rootComps[i]
    if not disabled[c] then
      if mark then mark(1000 + i) end
      S.deepTop = deepMarks and deepMarks[i] and (1000 + i) * 1000 or nil
      S.hookCount = 0
      local t0 = clock()
      curComp = c
      local ok, e = xpcall(callCompUpdate, traceback)
      S.deepTop = nil
      if not ok then
        S.err('update ' .. tostring(c.name) .. ' (frame ' .. S.frameNo .. ')', e)
        if sfind(tostring(e), 'runaway:', 1, true) then disabled[c] = true; S.logc(nil, 'ERROR', 'component ' .. tostring(c.name) .. ' stopped: ' .. tostring(e)) end
      end
      S.compTime[c.name] = (S.compTime[c.name] or 0) + (clock() - t0)
    end
  end
  local popupComps = S.popups.components
  for i = 1, #popupComps do
    local c = popupComps[i]
    if not disabled[c] then
      if mark then mark(3000 + i) end
      S.hookCount = 0
      curComp = c
      local ok, e = xpcall(callCompUpdate, traceback)
      if not ok then S.err('update popup ' .. tostring(c.name) .. ' (frame ' .. S.frameNo .. ')', e) end
    end
  end
  local cwComps = S.cwRoot.components
  for i = 1, #cwComps do
    local c = cwComps[i]
    if not disabled[c] then
      if mark then mark(2000 + i) end
      S.hookCount = 0
      curComp = c
      local ok, e = xpcall(callCompUpdate, traceback)
      if not ok then
        S.err('update window ' .. tostring(c.name), e)
        if sfind(tostring(e), 'runaway:', 1, true) then disabled[c] = true; S.logc(nil, 'ERROR', 'window ' .. tostring(c.name) .. ' stopped: ' .. tostring(e)) end
      end
    end
  end
  if hooked then debug.sethook() end
  if S.afterFrame then S.afterFrame(dt) end
end
function S.queueCommand(name, phase)
  local c = S.commands[name]
  if not c then c = getCmd(name) end
  S.pendingCmds[#S.pendingCmds + 1] = { cmd = c, phase = phase }
end
function S.shutdown() S.callAll('onAvionicsDone') end
local here = string.match(debug.getinfo(1, 'S').source, '^@(.*)[/\\][^/\\]*$') or '.'
here = sgsub(here, '\\', '/')
S.HERE = here
S.COMPDIR = S.COMPDIR or (here .. '/../../components')
dofile(here .. '/oldsasl.lua')
return S
