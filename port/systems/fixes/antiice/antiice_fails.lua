-- failures logic
defineProperty("failures_enabled", globalPropertyi("sim/custom/failures/failures_enabled"))
defineProperty("op_limits_enabled", globalPropertyi("sim/custom/port/op_limits_enabled"))
defineProperty("pitot_heat_1", globalPropertyi("sim/custom/switchers/ovhd/pitot_heat_1"))
defineProperty("pitot_heat_2", globalPropertyi("sim/custom/switchers/ovhd/pitot_heat_2"))
defineProperty("pitot_heat_3", globalPropertyi("sim/custom/switchers/ovhd/pitot_heat_3"))
defineProperty("antiice_wing", globalPropertyi("sim/custom/switchers/eng/antiice_wing"))
defineProperty("antiice_slats", globalPropertyi("sim/custom/switchers/eng/antiice_slats"))
defineProperty("frame_time", globalPropertyf("sim/custom/time/frame_time"))  -- flight time
-- Smart Copilot
defineProperty("ismaster", globalPropertyf("scp/api/ismaster"))  -- Master.
-- failures
defineProperty("ppd_3_heat_fail", globalPropertyi("sim/custom/antiice/ppd_3_heat_fail"))
defineProperty("rel_ice_inlet_heat1", globalPropertyi("sim/operation/failures/rel_ice_inlet_heat"))
defineProperty("rel_ice_inlet_heat2", globalPropertyi("sim/operation/failures/rel_ice_inlet_heat2"))
defineProperty("rel_ice_inlet_heat3", globalPropertyi("sim/operation/failures/rel_ice_inlet_heat3"))
defineProperty("rel_ice_pitot_heat1", globalPropertyi("sim/operation/failures/rel_ice_pitot_heat1"))
defineProperty("rel_ice_pitot_heat2", globalPropertyi("sim/operation/failures/rel_ice_pitot_heat2"))
defineProperty("rel_ice_surf_heat", globalPropertyi("sim/operation/failures/rel_ice_surf_heat"))
defineProperty("rel_ice_surf_heat2", globalPropertyi("sim/operation/failures/rel_ice_surf_heat2"))
defineProperty("rio_fail", globalPropertyi("sim/custom/failures/rio_fail"))
defineProperty("window_heat_fail_1", globalPropertyi("sim/custom/failures/window_heat_fail_1"))
defineProperty("window_heat_fail_2", globalPropertyi("sim/custom/failures/window_heat_fail_2"))
defineProperty("window_heat_fail_3", globalPropertyi("sim/custom/failures/window_heat_fail_3"))
-- sources
defineProperty("deflection_mtr_2", globalPropertyf("sim/flightmodel2/gear/tire_vertical_deflection_mtr[1]"))
defineProperty("deflection_mtr_3", globalPropertyf("sim/flightmodel2/gear/tire_vertical_deflection_mtr[2]"))
local fail_counter = 0
local check_time = math.random(15, 30)
-- aux vars
local ppd1_counter = 0
local ppd2_counter = 0
local ppd3_counter = 0
local wing_counter = 0
local stab_counter = 0
function update()
	local passed = get(frame_time)
if get(ismaster) ~= 1 then
	local FAIL = get(failures_enabled)
	FAIL = FAIL * 0.05 * 4 ^ (FAIL * 0.5)
	if FAIL > 0 then
		fail_counter = fail_counter + passed
		if fail_counter > check_time then
			fail_counter = 0
			check_time = math.random(15, 30)
			if get(rel_ice_inlet_heat1) ~= 6 then set(rel_ice_inlet_heat1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(rel_ice_inlet_heat2) ~= 6 then set(rel_ice_inlet_heat2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(rel_ice_inlet_heat3) ~= 6 then set(rel_ice_inlet_heat3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(rel_ice_pitot_heat1) ~= 6 then set(rel_ice_pitot_heat1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(rel_ice_pitot_heat2) ~= 6 then set(rel_ice_pitot_heat2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(ppd_3_heat_fail) ~= 1 then set(ppd_3_heat_fail, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(rel_ice_surf_heat) ~= 6 then set(rel_ice_surf_heat, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(rel_ice_surf_heat2) ~= 6 then set(rel_ice_surf_heat2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(rio_fail) ~= 1 then set(rio_fail, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(window_heat_fail_1) ~= 1 then set(window_heat_fail_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(window_heat_fail_2) ~= 1 then set(window_heat_fail_2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(window_heat_fail_3) ~= 1 then set(window_heat_fail_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
		end
	else
		fail_counter = 0
	end
	-- Operational limits: ground anti-ice overheat burnout (only on ground AND heater switch ON)
	if get(op_limits_enabled) > 0 then
		local on_ground = (get(deflection_mtr_2) + get(deflection_mtr_3)) >= 0.02
		if on_ground and get(pitot_heat_1) == 1 then ppd1_counter = ppd1_counter + passed else ppd1_counter = 0 end
		if on_ground and get(pitot_heat_2) == 1 then ppd2_counter = ppd2_counter + passed else ppd2_counter = 0 end
		if on_ground and get(pitot_heat_3) == 1 then ppd3_counter = ppd3_counter + passed else ppd3_counter = 0 end
		if on_ground and get(antiice_wing) == 1 then wing_counter = wing_counter + passed else wing_counter = 0 end
		if on_ground and get(antiice_slats) == 1 then stab_counter = stab_counter + passed else stab_counter = 0 end
		if ppd1_counter > 1200 and get(rel_ice_pitot_heat1) ~= 6 and math.random() < 0.05 * passed then set(rel_ice_pitot_heat1, 6) end
		if ppd2_counter > 1200 and get(rel_ice_pitot_heat2) ~= 6 and math.random() < 0.05 * passed then set(rel_ice_pitot_heat2, 6) end
		if ppd3_counter > 1200 and get(ppd_3_heat_fail) ~= 1 and math.random() < 0.05 * passed then set(ppd_3_heat_fail, 1) end
		if wing_counter > 90 and get(rel_ice_surf_heat) ~= 6 and math.random() < 0.15 * passed then set(rel_ice_surf_heat, 6) end
		if stab_counter > 90 and get(rel_ice_surf_heat2) ~= 6 and math.random() < 0.15 * passed then set(rel_ice_surf_heat2, 6) end
	else
		ppd1_counter = 0
		ppd2_counter = 0
		ppd3_counter = 0
		wing_counter = 0
		stab_counter = 0
	end
end
end
