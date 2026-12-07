-- Rotating needle: the image keeps its aspect ratio, is centred in the component and turned by `angle` degrees.
defineProperty("angle", 0)
defineProperty("image")
function draw(self)
  local img = get(image)
  local w, h = getTextureSize(img)
  local s = math.max(w, h)
  local rw, rh = size[1] * w / s, size[2] * h / s
  drawRotatedTexture(img, get(angle), (size[1] - rw) / 2, (size[2] - rh) / 2, rw, rh)
end
