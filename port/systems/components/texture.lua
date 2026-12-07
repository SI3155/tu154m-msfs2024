-- Draws one image over the whole component.
defineProperty("image")
function draw(self)
  drawTexture(get(image), 0, 0, size[1], size[2])
end
