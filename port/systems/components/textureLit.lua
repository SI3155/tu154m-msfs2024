-- Draws one image over the whole component at full brightness (not dimmed by cockpit lighting).
defineProperty("image")
function draw(self)
  drawTexture(get(image), 0, 0, size[1], size[2], 1, 1, 1)
end
