defineProperty("image")
defineProperty("overlayImage")  -- drawn over the digits (glass effect)
defineProperty("value", 0)
defineProperty("digits", 1)  -- number of digit positions
defineProperty("fractional", 0)  -- digits after the decimal point
defineProperty("allowNonRound", false)
defineProperty("valueEnabler", true)
defineProperty("showLeadingZeros", false)
defineProperty("showSign", false)  -- first position shows "-" for negative values
local CELL = 1 / 14
local function cellOfDigit(d) return 11 - d end
function draw(self)
  local img = get(image)
  local nDig, frac = get(digits), get(fractional)
  local slots = nDig + ((frac > 0) and 1 or 0)
  local w = size[1] / slots
  local x = size[1] - w
  local v = math.abs(get(value)) * 10 ^ frac
  if get(allowNonRound) then v = math.floor(v + 0.5) end
  if frac > 0 then  -- decimal point slot
    drawTexturePart(img, x - w * frac, 0, w, size[2], 0, 13 * CELL, 1, CELL)
  end
  if get(valueEnabler) then
    local shown = nDig - (get(showSign) and 1 or 0)
    local carry = 0
    for i = 1, shown do
      local d = v % 10
      if carry > 9.5 then d = d + 1 end  -- a lower digit rolling past 9 pushes this one along
      carry = d
      v = math.floor(v / 10)
      drawTexturePart(img, x, 0, w, size[2], 0, cellOfDigit(d) * CELL, 1, CELL)
      x = x - w
      if i == frac then x = x - w end  -- skip the decimal point slot
      if i > frac and not get(showLeadingZeros) and v == 0 then break end
    end
    if get(showSign) and get(value) < 0 then
      drawTexturePart(img, x, 0, w, size[2], 0, 14 * CELL, 1, CELL)
    end
  end
  local ov = get(overlayImage)
  if ov then drawTexture(ov, 0, 0, size[1], size[2]) end
end
