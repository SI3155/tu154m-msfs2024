-- Clickable area: no drawing of its own (mouse handlers come from the constructor arguments).
function draw(self)
  if showClickableAreas then drawFrame(0, 0, size[1], size[2]) end
end
