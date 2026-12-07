-- MSFS port fix for main_panel/taws/scr_map_side.lua
size = { 1000, 770 }
defineProperty("mode_set", globalPropertyi("sim/custom/taws/mode_set"))
defineProperty("distance_set", globalPropertyi("sim/custom/taws/distance_set"))
defineProperty("brt_handle", globalPropertyf("sim/custom/rotary/srpbz/brightness"))
defineProperty("scale_side_img", loadImage("taws_scale_2.png", 0, 0, 1000, 770))
local rows = 60
local heightTable = {}
for i = 1, rows do heightTable[i] = -5000 end
local text_font = loadFont('taws_scr.fnt')
local range_text = "20км"
local brightness = 0.8
local screen_work = get(mode_set) == 2
local distance = 20
local vvi = 0
local GS = 0
local DISTANCES = { [0] = 10, [1] = 20, [2] = 40, [3] = 80, [4] = 160, [5] = 320, [6] = 640 }
local RANGES = { [0] = "10км", [1] = "20км", [2] = "40км", [3] = "80км", [4] = "160км", [5] = "320км", [6] = "640км" }
function update()
  screen_work = get(mode_set) == 2
  if not screen_work then
    brightness = 0
  else
    brightness = get(brt_handle)
  end
  local dist = get(distance_set)
  distance = DISTANCES[dist] or 20
  range_text = RANGES[dist] or "20км"
end
components = {
  rectangle_ctr {
    R = 0.1,
    G = 0.1,
    B = 0.1,
    A = 1,
    position_x = 0,
    position_y = 0,
    width = size[1],
    height = size[2],
    visible = function() return screen_work end,
  },
  side_draw {
    position = { 197, 167, 800, 600 },
    columns = rows,
    image_table = function() return heightTable end,
    visible = function() return screen_work end,
    range = function() return distance end,
    v_spd = function() return vvi end,
    g_spd = function() return GS end,
  },
  textureLit {
    position = { 0, 0, size[1], size[2] },
    image = get(scale_side_img),
    visible = function() return screen_work end,
  },
  text_draw {
    position = { 800, 100, 160, 160 },
    text = function() return range_text end,
    font = text_font,
    color = { 1, 1, 1, 1 },
    visible = function() return screen_work end,
  },
}
