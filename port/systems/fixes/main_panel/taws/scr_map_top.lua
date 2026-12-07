-- MSFS port fix for main_panel/taws/scr_map_top.lua
size = { 1000, 770 }
defineProperty("mode_set", globalPropertyi("sim/custom/taws/mode_set"))
defineProperty("distance_set", globalPropertyi("sim/custom/taws/distance_set"))
defineProperty("brt_handle", globalPropertyf("sim/custom/rotary/srpbz/brightness"))
defineProperty("scale_top_img", loadImage("taws_scale_1.png", 0, 0, 1000, 770))
local rows = 60
local cols = 80
local colorTable = {
  [1] = { 0.1, 0.1, 0.1 }, [2] = { 0.2, 0.5, 0.2 }, [3] = { 0.3, 1, 0.3 },
  [4] = { 1, 1, 0.3 }, [5] = { 1, 0.8, 0.2 }, [6] = { 1, 0.6, 0.2 },
  [7] = { 1, 0.3, 0.3 }, [8] = { 0.1, 0.1, 1 }, [9] = { 1, 0.1, 1 },
}
local heightTable = {}
local text_font = loadFont('taws_scr.fnt')
local range_text = " 20"
local brightness = 0.8
local screen_work = get(mode_set) == 1
local RANGES = { [0] = " 10", [1] = " 20", [2] = " 40", [3] = " 80", [4] = "160", [5] = "320", [6] = "640" }
function update()
  screen_work = get(mode_set) == 1
  if not screen_work then
    brightness = 0
  else
    brightness = get(brt_handle)
  end
  range_text = RANGES[get(distance_set)] or " 20"
end
components = {
  draw_map {
    position = { 0, 0, size[1], size[2] },
    size_x = cols,
    size_y = rows,
    image_table = function() return heightTable end,
    colors = function() return colorTable end,
    visible = function() return screen_work end,
  },
  texture {
    position = { 0, 0, size[1], size[2] },
    image = get(scale_top_img),
    visible = function() return screen_work end,
  },
  rectangle {
    position = { 0, 600, 120, 120 },
    color = { 0.1, 0.1, 0.1, 1 },
    visible = function() return screen_work end,
  },
  text_draw {
    position = { 0, 660, 160, 160 },
    text = function() return range_text end,
    font = text_font,
    color = { 1, 1, 1, 1 },
    visible = function() return screen_work end,
  },
  text_draw {
    position = { 20, 610, 160, 160 },
    text = "км",
    font = text_font,
    color = { 1, 1, 1, 1 },
    visible = function() return screen_work end,
  },
}
