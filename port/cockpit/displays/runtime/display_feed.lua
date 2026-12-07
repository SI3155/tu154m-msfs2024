-- Tu-154 display feed: what Felis' panel draw code would get, as L:1 numbers for the HTML panel gauge (html_ui\Pages\VCockpit\Instruments\TU154\PANEL).
local WINDOWS = {
  { id = 'VHF_1', comp = 'vhf', x = 13, y = 658 },
  { id = 'VHF_2', comp = 'vhf', x = 13, y = 556 },
  { id = 'CRS_1', comp = 'course_mp', x = 288, y = 914 },
  { id = 'CRS_2', comp = 'course_mp', x = 288, y = 797 },
  { id = 'DME_1', comp = 'dme', x = 1616, y = 1176 },
  { id = 'DME_2', comp = 'dme', x = 1616, y = 1102 },
  { id = 'XPDR', comp = 'so72_panel', x = 23, y = 1046 },
  { id = 'CLK', comp = 'msrp_clock', x = 12, y = 762, kind = 'digits', child = 'digitstapeLit' },
  { id = 'VBE_L', kind = 'gauge', parts = { { 'vbe_altimeter', 733, 839, 'children' } } },
  { id = 'VBE_R', kind = 'gauge', parts = { { 'vbe_altimeter', 1166, 839, 'children' } } },
  -- TCAS / VSI: the traffic layer is drawn before the gauge (tcas.lua: tcas_logic, then tcas_gau)
  { id = 'TCAS_L', kind = 'gauge', parts = { { 'tcas_draw', 11, 11, 'ops' }, { 'tcas_gau', 11, 11, 'children' } } },
  { id = 'TCAS_R', kind = 'gauge', parts = { { 'tcas_draw', 518, 11, 'ops' }, { 'tcas_gau', 518, 11, 'children' } } },
  { id = 'TCAS_CTL', kind = 'gauge', parts = { { 'tcas_panel', 0, 0, 'children', 'tcas' } } },
  -- weather radar: masks, scales, brightness over X-Plane's own weather map
  { id = 'RADAR', kind = 'gauge', parts = { { 'radar', 0, 0, 'children' } } },
  -- TAWS
  { id = 'TAWS', kind = 'gauge', parts = { { 'scr_welcome', 0, 0, 'children', 'taws' }, { 'scr_map_top', 0, 0, 'children', 'taws' },
    { 'scr_map_side', 0, 0, 'children', 'taws' }, { 'scr_clock', 0, 0, 'children', 'taws' }, { 'scr_test', 0, 0, 'children', 'taws' },
    { 'scr_game', 0, 0, 'ops', 'taws' }, { 'taws_msg', 0, 0, 'children', 'taws' } } },
}
local SKIP = { draw_map = true, side_draw = true }
local DRAWCALLS = { 'drawTexture', 'drawTexturePart', 'drawRotatedTexture', 'drawRotatedTexturePart', 'drawText',
  'drawRectangle', 'drawFrame', 'drawLine', 'drawTriangle', 'setRenderTarget', 'restoreRenderTarget', 'drawRenderTarget',
  'saveGraphicsContext', 'restoreGraphicsContext', 'setTranslation', 'setClipArea', 'resetClipArea' }
local STATECALLS = { saveGraphicsContext = true, restoreGraphicsContext = true }
local function utf8(cp)
  if cp < 128 then return string.char(cp) end
  return string.char(192 + math.floor(cp / 64), 128 + cp % 64)
end
local CHARSET = {}
do
  local function add(cp) CHARSET[#CHARSET + 1] = utf8(cp) end
  for cp = 48, 57 do add(cp) end
  for _, ch in ipairs({ ' ', '.', '-', ':', '?', '+', '/' }) do add(ch:byte()) end
  for cp = 65, 90 do add(cp) end
  for _, cp in ipairs({ 39, 34, 176, 126 }) do add(cp) end
  for cp = 0x410, 0x44F do add(cp) end
  add(0x401); add(0x451)
  for _, ch in ipairs({ '(', ')', ',', '%', '*', '=', '<', '>', '!', '#', '_', '[', ']', ';' }) do add(ch:byte()) end
end
local CODE = {}
for i, ch in ipairs(CHARSET) do CODE[ch] = i end
local DIGITS = { [0] = '0', '1', '2', '3', '4', '5', '6', '7', '8', '9' }
local COL_BLACK = { 0, 0, 0, 1 }
local COL_WHITE = { 1, 1, 1, 1 }
-- the characters of s (UTF-8: one entry per character) into a target array buf; returns character count
local function charsInto(s, buf)
  local n = 0
  for ch in tostring(s):gmatch('[%z\1-\127\192-\255][\128-\191]*') do
    n = n + 1
    buf[n] = ch
  end
  for k = n + 1, #buf do buf[k] = nil end
  return n
end
local function chars(s)
  local t = {}
  charsInto(s, t)
  return t
end
local function encRange(t, from, nt)
  from = from or 1
  local v, m = 0, 1
  local hi = math.min(nt, from + 6)
  for i = from, hi do
    local ch = t[i]
    v = v + (CODE[ch] or CODE[ch:upper()] or CODE['?']) * m; m = m * 128
  end
  return v
end
-- characters from .. from + 6 of s (a string or chars(s); from: 1 when not given): 7 bits each, first lowest; a character not in CHARSET is sent as '?'
local function enc(s, from)
  if type(s) == 'table' then return encRange(s, from, #s) end
  local t = chars(s)
  return encRange(t, from, #t)
end
local charBuf, keyNCache = {}, {}
local function keySuff(key, n)
  local row = keyNCache[key]
  if not row then row = {}; keyNCache[key] = row end
  local s = row[n]
  if not s then s = key .. n; row[n] = s end
  return s
end
-- a text under key, going on in key2, key3 ...
local function putText(put, key, s)
  local nt = charsInto(s, charBuf)
  put(key, encRange(charBuf, 1, nt))
  for n = 2, math.ceil(nt / 7) do put(keySuff(key, n), encRange(charBuf, 7 * (n - 1) + 1, nt)) end
  if nt > 0 and nt % 7 == 0 then put(keySuff(key, nt / 7 + 1), 0) end
end
local function byte(x) x = tonumber(x) or 0; return math.floor(math.max(0, math.min(1, x)) * 255 + 0.5) end
local function pack4(r, g, b, a) return ((byte(r) * 256 + byte(g)) * 256 + byte(b)) * 256 + byte(a == nil and 1 or a) end
local function pack(c) return pack4(c[1], c[2], c[3], c[4]) end
local function hash(s)
  local h = 0
  for i = 1, #s do h = (h * 31 + s:byte(i)) % 4294967291 end
  return h
end
local function base(p) return (tostring(p):gsub('\\', '/'):match('([^/]*)$')) end
local function q16(v) return math.floor((tonumber(v) or 0) * 16 + 0.5) end
return function(S, opts)
  opts = opts or {}
  local F = { period = opts.period or 0.05 }
  local wins, vals, seq, acc = nil, {}, 0, 1e9
  local bare, dirty, nDirty = {}, {}, 0
  local tapeBuf, maskBuf, resKeyCache = {}, {}, {}
  local function vis(c) return c and toboolean(get(c.visible)) end
  -- the slots digitstapeLit's draw fills (Felis' digitstapeLit.lua: rightmost slot first, the point slot `fractional` slots from the right, stops after the last non-zero digit unless showLeadingZeros)
  local function tape(c)
    local n, frac = get(c.digits) or 1, get(c.fractional) or 0
    local slots = n + ((frac > 0) and 1 or 0)
    for i = 1, slots do tapeBuf[i] = ' ' end
    for i = slots + 1, #tapeBuf do tapeBuf[i] = nil end
    local v = math.abs(get(c.value) or 0) * 10 ^ frac
    if get(c.allowNonRound) then v = math.floor(v + 0.5) end
    if frac > 0 then tapeBuf[slots - frac] = '.' end
    local pos = slots
    if get(c.valueEnabler) ~= false then
      local sign = get(c.showSign)
      local prev = 0
      for i = 1, n - (sign and 1 or 0) do
        local d = v % 10
        if prev > 9.5 then d = d + 1 end
        prev = d
        v = math.floor(v / 10)
        tapeBuf[pos] = (d == math.floor(d) and d <= 9) and DIGITS[d] or '?'
        pos = pos - 1
        if frac == i then pos = pos - 1 end
        if i > frac and not get(c.showLeadingZeros) and v == 0 then break end
      end
      if sign and (get(c.value) or 0) < 0 then tapeBuf[pos] = '-' end
    end
    return table.concat(tapeBuf, '', 1, slots)
  end
  -- a component's own draw(), with the drawing calls captured instead of drawn
  local function resKey(id, fonts)
    if id == nil then return '' end
    local ck = fonts and (-id - 1) or id
    local cached = resKeyCache[ck]
    if cached ~= nil then return cached end
    local r = ''
    if fonts then
      local f = S.fonts and S.fonts[id]
      if f then r = 'fnt:' .. base(f.path) end
    else
      local im = S.images and S.images[id]
      if im then
        if im.w then r = string.format('img:%s@%d,%d,%d,%d', base(im.path), im.x or 0, im.y or 0, im.w, im.h)
        else r = 'img:' .. base(im.path) end
      end
    end
    resKeyCache[ck] = r
    return r
  end
  local capOps, capNOps, capOther, capSaved, capComp = {}, 0, 0, {}, nil
  local function noop() end
  local function incOther() capOther = capOther + 1 end
  local capBackend = setmetatable({
    drawTexture = function(id, x, y, w, h, r, g, b, a)
      local n = capNOps + 1; capNOps = n
      local o = capOps[n]
      if not o then o = {}; capOps[n] = o end
      o.t = 1; o.h = hash(resKey(id)); o.x = x; o.y = y; o.w = w; o.h2 = h
      o.r = r == nil and 1 or r; o.g = g == nil and 1 or g; o.b = b == nil and 1 or b; o.a = a == nil and 1 or a
    end,
    drawText = function(f, x, y, s, r, g, b, a)
      if s == nil then return end
      local n = capNOps + 1; capNOps = n
      local o = capOps[n]
      if not o then o = {}; capOps[n] = o end
      o.t = 2; o.h = hash(resKey(f, true)); o.x = x; o.y = y; o.s = tostring(s)
      o.r = r == nil and 1 or r; o.g = g == nil and 1 or g; o.b = b == nil and 1 or b; o.a = a == nil and 1 or a
    end,
    drawRectangle = function(x, y, w, h, r, g, b, a)
      local n = capNOps + 1; capNOps = n
      local o = capOps[n]
      if not o then o = {}; capOps[n] = o end
      o.t = 3; o.h = 0; o.x = x; o.y = y; o.w = w; o.h2 = h
      o.r = r == nil and 1 or r; o.g = g == nil and 1 or g; o.b = b == nil and 1 or b; o.a = a == nil and 1 or a
    end,
  }, { __index = function(_, k) return STATECALLS[k] and noop or incOther end })
  local function callCapDraw() capComp:draw() end
  local function capture(c)
    capNOps, capOther, capComp = 0, 0, c
    for idx = 1, #DRAWCALLS do local dk = DRAWCALLS[idx]; capSaved[idx] = S.draw[dk] or false; S.draw[dk] = capBackend[dk] end
    local ok, e = pcall(callCapDraw)
    for idx = 1, #DRAWCALLS do S.draw[DRAWCALLS[idx]] = capSaved[idx] or nil end
    if not ok and S.log then S.log('display_feed: draw of ' .. tostring(c.name) .. ' failed: ' .. tostring(e)) end
    return capOps, capNOps, capOther
  end
  -- each window: its component(s) and the chain of parents above them
  local function find()
    wins = {}
    local function walk(c, chain)
      for _, v in ipairs(c.components or {}) do
        local pos = get(v.position) or {}
        local ch = {}; for i = 1, #chain do ch[i] = chain[i] end; ch[#ch + 1] = v
        for _, w in ipairs(WINDOWS) do
          if w.parts then
            for pi, p in ipairs(w.parts) do
              if v.name == p[1] and pos[1] == p[2] and pos[2] == p[3] and (not p[5] or (chain[#chain] and chain[#chain].name == p[5])) then
                w._found = w._found or {}
                w._found[pi] = { comp = v, chain = ch, mode = p[4] }
              end
            end
          elseif v.name == w.comp and pos[1] == w.x and pos[2] == w.y then
            local texts = {}
            for _, t in ipairs(v.components or {}) do if t.name == (w.child or 'text_draw') then texts[#texts + 1] = t end end
            wins[#wins + 1] = {
              id = w.id, chain = ch, texts = texts, kind = w.kind, comp = v,
              kT = 'L:1:TU_DSP_' .. w.id .. '_T',
              kC = 'L:1:TU_DSP_' .. w.id .. '_C',
            }
          end
        end
        chain[#chain + 1] = v; walk(v, chain); chain[#chain] = nil
      end
    end
    walk(S.root, {})
    for _, w in ipairs(WINDOWS) do
      if w.parts and w._found then
        local parts = {}
        for pi = 1, #w.parts do if w._found[pi] then parts[#parts + 1] = w._found[pi] end end
        if #parts == #w.parts then
          local pre = 'L:1:TU_DSP_' .. w.id .. '_'
          wins[#wins + 1] = {
            id = w.id, kind = 'gauge', parts = parts, pre = pre,
            ik = {}, kN = {}, kU = {}, kOp = {},
            kV = { pre .. 'V', pre .. 'V2', pre .. 'V3', pre .. 'V4' },
          }
        end
        w._found = nil
      end
    end
    if S.log then S.log('display_feed: ' .. #wins .. ' of ' .. #WINDOWS .. ' windows found') end
  end
  local changed = false
  local function put(k, v)
    if vals[k] ~= v then
      vals[k] = v
      changed = true
      if not bare[k] then bare[k] = (k:sub(1, 4) == 'L:1:') and k:sub(5) or k end
      nDirty = nDirty + 1
      dirty[nDirty] = k
    end
  end
  local function opKeys(w, k, j)
    local byItem = w.kOp[k]
    if not byItem then byItem = {}; w.kOp[k] = byItem end
    local r = byItem[j]
    if not r then
      local kj = k .. '_' .. j .. '_'
      r = { kj .. 'A', kj .. 'X', kj .. 'Y', kj .. 'B', kj .. 'C' }
      byItem[j] = r
    end
    return r
  end
  local function eval()
    changed, nDirty = false, 0
    for wi = 1, #wins do
      local w = wins[wi]
      if w.kind == 'gauge' then
        for n = 1, #maskBuf do maskBuf[n] = nil end
        local i, maxWord = 0, 0
        local pre, ik = w.pre, w.ik
        local function item(c, on)
          i = i + 1
          local word = math.floor((i - 1) / 24) + 1
          if word > maxWord then maxWord = word end
          maskBuf[word] = (maskBuf[word] or 0) + (on and 2 ^ ((i - 1) % 24) or 0)
          local cn = c.name
          if cn == 'texture' or cn == 'textureLit' or SKIP[cn] then return end
          local k = ik[i]
          if not k then k = pre .. i; ik[i] = k end
          if cn == 'needle' or cn == 'needleLit' then put(k, on and (tonumber(get(c.angle)) or 0) or 0)
          elseif cn == 'digitstape' or cn == 'digitstapeLit' then put(k, encRange(charBuf, 1, charsInto(on and tape(c) or '', charBuf)))
          elseif cn == 'rectangle_ctr' then put(k, on and pack4(get(c.R), get(c.G), get(c.B), get(c.A)) or 0)
          elseif cn == 'rectangle' then put(k, on and pack(get(c.color) or COL_BLACK) or 0)
          else
            local ops, nOps, other = capOps, 0, 0
            if on then ops, nOps, other = capture(c) end
            local kn = w.kN[i]; if not kn then kn = k .. '_N'; w.kN[i] = kn end
            local ku = w.kU[i]; if not ku then ku = k .. '_U'; w.kU[i] = ku end
            put(kn, nOps)
            put(ku, other)
            for j = 1, nOps do
              local o = ops[j]
              local ok = opKeys(w, k, j)
              put(ok[1], o.h * 4 + o.t)
              put(ok[2], q16(o.x)); put(ok[3], q16(o.y))
              if o.t == 2 then putText(put, ok[4], o.s) else put(ok[4], q16(o.w) * 65536 + q16(o.h2)) end
              put(ok[5], pack4(o.r, o.g, o.b, o.a))
            end
          end
        end
        local parts = w.parts
        for pi = 1, #parts do
          local p, shown = parts[pi], true
          local chain = p.chain
          for ci = 1, #chain do if not vis(chain[ci]) then shown = false break end end
          if p.mode == 'ops' then item(p.comp, shown)
          else
            local cc = p.comp.components
            if cc then for ci = 1, #cc do local ch = cc[ci]; item(ch, shown and vis(ch)) end end
          end
        end
        for n = 1, maxWord do
          local kv = w.kV[n]
          if not kv then kv = pre .. 'V' .. n; w.kV[n] = kv end
          put(kv, maskBuf[n] or 0)
        end
      else
        local shown, chain = true, w.chain
        for ci = 1, #chain do if not vis(chain[ci]) then shown = false break end end
        local t = w.texts[1]
        local s, col = '', COL_BLACK
        if shown and t and vis(t) then
          if w.kind == 'digits' then
            s, col = tape(t), COL_WHITE
          else
            local x = get(t.text); s = x == nil and '' or tostring(x)
            col = get(t.color) or col
          end
        end
        putText(put, w.kT, s)
        put(w.kC, pack(col))
      end
    end
    if changed then
      seq = seq + 1
      vals['L:1:TU_DSP_SEQ'] = seq
      bare['L:1:TU_DSP_SEQ'] = 'TU_DSP_SEQ'
    end
    F.nDirty = nDirty
  end
  function F.frame(dt)
    if not wins then find() end
    acc = acc + (dt or 0)
    if acc >= F.period then acc = 0; eval(); return true end
    return false
  end
  function F.values() if not wins then find() end; eval(); return vals end
  F.vals, F.bare, F.dirty, F.nDirty = vals, bare, dirty, 0
  F.enc, F.pack, F.hash, F.WINDOWS = enc, pack, hash, WINDOWS
  return F
end
