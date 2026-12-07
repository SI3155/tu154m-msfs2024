-- Runtime configuration for the Tu-154M systems module (shipped read-only in tu154rt/lua/config.lua).
return {
  load = 'all',  -- 'all' loads all 25 top-level components of avionics.lua
  quietSeconds = 2.0,  -- suppress SimVar/event writes right after each RUN entry while state settles
  exportBurst = 250,  -- maximum newly initialized L:1 exports written per frame after a RUN entry
  dtmax = 0.1,  -- upper bound on per-frame dt seen by Felis scripts
  -- Control ownership ('felis' / 'events' = driven by Felis systems; 'msfs' = left to native sim)
  surfaces = 'events',  -- flight control surfaces driven from Felis deflections via axis events
  flaps = 'felis',  -- flap handle / percent driven from Felis hydraulic flap logic
  gear = 'felis',  -- landing gear position driven from Felis hydraulic gear logic while moving
  brakes = 'felis',  -- wheel brakes and parking brake driven from Felis brake_system.lua
  throttles = 'felis',  -- engine throttle / reverse driven from Felis rud_logic.lua
  engines = 'felis',  -- engine starter hold and fuel cutoff driven from Felis start_logic / fuel_engines
  devOverride = false,
  absu = 'native',  -- Felis ABSU outer loops give pitch / bank targets, MSFS autopilot pitch / bank hold flies them
  fuel = 'native',  -- MSFS [FUEL_SYSTEM] moves / burns fuel; Felis decides pumps; tanks read back each frame
  lights = 'felis',  -- exterior light potentiometers 60..75 driven from Felis ext_lights.lua
  autoCockpitLights = true,  -- cockpit instrument backlight & flood dimmer knobs follow A:GLASSCOCKPIT AUTOMATIC BRIGHTNESS; manual turn yields until next flight load
  efbMcp = true,  -- under-mounted compact airliner MCP-154 runtime controller
  radios = 'felis',  -- Felis' radios: NAV / ADF / COM / OBS / squawk sent to MSFS, receivers read back
  fuelDeadbandKg = 2.5,  -- minimum tank change (kg) for immediate write; smaller drift syncs at 1 Hz
  fuelPeriod = 1.0,
  minThrottleLimit = -0.51,  -- full reverse throttle lever ratio sent to MSFS (-51 %, = engines.cfg min_throttle_limit)
  thrMap = { v = { 0.1915, 0.4885, 0.6287, 0.7005, 0.8391, 0.906, 0.9794, 1 }, gnd = { 34.5, 67.72, 77.82, 83.2, 91.38, 94.74, 98.32, 99.75 }, hi = { 68.27, 77.08, 89.68, 94.22, 99.75, 101.77, 104.9, 105 },
             idle = 34.5, top = 105, revGain = 1.6, revFloor = -41.5, vmin = 0.175, hiBase = 0.525, hiSlope = 0.545, altTop = 11000 },
  -- END thrMap
  -- Persistent state & files
  saveState = 0,  -- 0 disables Felis saved_state.ini auto-restore/save so MSFS flight load is authoritative
  msrpFiles = false,  -- false suppresses per-flight MSRP recorder text dumps under /work
  rudderControlsTiller = true,
  -- HTML VCockpit display feed (port/cockpit/displays/runtime/display_feed.lua -> L:1:TU_DSP_*)
  displayFeed = true,
  displayPeriod = 0.05,  -- 20 Hz evaluation; TU154_PANEL.js polls TU_DSP_SEQ at 10 Hz
  -- Diagnostics & safety
  locator = 0,
  updateBudget = 20000000,  -- Lua instruction cap per component update to stop runaway loops
  errorLogMax = 50,
  diag = true,
  logLevel = 1,
}
