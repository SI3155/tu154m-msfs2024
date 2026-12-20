-- failures
defineProperty("engine_runtime_1", globalPropertyf("sim/custom/failures/engine_runtime_1"))
defineProperty("engine_runtime_2", globalPropertyf("sim/custom/failures/engine_runtime_2"))
defineProperty("engine_runtime_3", globalPropertyf("sim/custom/failures/engine_runtime_3"))
defineProperty("engn_oil_qty_1", globalPropertyf("sim/custom/failures/engn_oil_qty_1"))
defineProperty("engn_oil_qty_2", globalPropertyf("sim/custom/failures/engn_oil_qty_2"))
defineProperty("engn_oil_qty_3", globalPropertyf("sim/custom/failures/engn_oil_qty_3"))
defineProperty("engn_oil_leak_1", globalPropertyi("sim/custom/failures/engn_oil_leak_1"))
defineProperty("engn_oil_leak_2", globalPropertyi("sim/custom/failures/engn_oil_leak_2"))
defineProperty("engn_oil_leak_3", globalPropertyi("sim/custom/failures/engn_oil_leak_3"))
defineProperty("oil_pump_fail_1", globalPropertyi("sim/operation/failures/rel_oilpmp0"))
defineProperty("oil_pump_fail_2", globalPropertyi("sim/operation/failures/rel_oilpmp1"))
defineProperty("oil_pump_fail_3", globalPropertyi("sim/operation/failures/rel_oilpmp2"))
defineProperty("fuel_flowmeter_1_fail", globalPropertyi("sim/custom/failures/fuel_flowmeter_1_fail"))
defineProperty("fuel_flowmeter_2_fail", globalPropertyi("sim/custom/failures/fuel_flowmeter_2_fail"))
defineProperty("fuel_flowmeter_3_fail", globalPropertyi("sim/custom/failures/fuel_flowmeter_3_fail"))
defineProperty("eng_fail_1", globalPropertyi("sim/operation/failures/rel_engfai0"))
defineProperty("eng_fail_2", globalPropertyi("sim/operation/failures/rel_engfai1"))
defineProperty("eng_fail_3", globalPropertyi("sim/operation/failures/rel_engfai2"))
defineProperty("eng_fire_1", globalPropertyi("sim/operation/failures/rel_engfir0"))
defineProperty("eng_fire_2", globalPropertyi("sim/operation/failures/rel_engfir1"))
defineProperty("eng_fire_3", globalPropertyi("sim/operation/failures/rel_engfir2"))
defineProperty("eng_flame_1", globalPropertyi("sim/operation/failures/rel_engfla0"))
defineProperty("eng_flame_2", globalPropertyi("sim/operation/failures/rel_engfla1"))
defineProperty("eng_flame_3", globalPropertyi("sim/operation/failures/rel_engfla2"))
defineProperty("eng_stall_1", globalPropertyi("sim/operation/failures/rel_comsta0"))
defineProperty("eng_stall_2", globalPropertyi("sim/operation/failures/rel_comsta1"))
defineProperty("eng_stall_3", globalPropertyi("sim/operation/failures/rel_comsta2"))
defineProperty("eng_fuel_pmp_fail_1", globalPropertyi("sim/custom/failures/eng_fuel_pmp_fail_1"))
defineProperty("eng_fuel_pmp_fail_2", globalPropertyi("sim/custom/failures/eng_fuel_pmp_fail_2"))
defineProperty("eng_fuel_pmp_fail_3", globalPropertyi("sim/custom/failures/eng_fuel_pmp_fail_3"))
defineProperty("eng_filter_1", globalPropertyi("sim/operation/failures/rel_eng_lo0"))
defineProperty("eng_filter_2", globalPropertyi("sim/operation/failures/rel_eng_lo1"))
defineProperty("eng_filter_3", globalPropertyi("sim/operation/failures/rel_eng_lo2"))
defineProperty("eng_start_1", globalPropertyi("sim/operation/failures/rel_startr0"))
defineProperty("eng_start_2", globalPropertyi("sim/operation/failures/rel_startr1"))
defineProperty("eng_start_3", globalPropertyi("sim/operation/failures/rel_startr2"))
defineProperty("eng_ign_1", globalPropertyi("sim/operation/failures/rel_ignitr0"))
defineProperty("eng_ign_2", globalPropertyi("sim/operation/failures/rel_ignitr1"))
defineProperty("eng_ign_3", globalPropertyi("sim/operation/failures/rel_ignitr2"))
defineProperty("eng_revrs_1", globalPropertyi("sim/operation/failures/rel_revers0"))
defineProperty("eng_revrs_3", globalPropertyi("sim/operation/failures/rel_revers2"))
defineProperty("ENGN_oil_q_1", globalPropertyf("sim/flightmodel/engine/ENGN_oil_quan[0]"))
defineProperty("ENGN_oil_q_2", globalPropertyf("sim/flightmodel/engine/ENGN_oil_quan[1]"))
defineProperty("ENGN_oil_q_3", globalPropertyf("sim/flightmodel/engine/ENGN_oil_quan[2]"))
defineProperty("fuel_fluct_1", globalPropertyi("sim/operation/failures/rel_fuelfl0"))  -- Fuel Flow Fluctuation
defineProperty("fuel_fluct_2", globalPropertyi("sim/operation/failures/rel_fuelfl1"))  -- Fuel Flow Fluctuation
defineProperty("fuel_fluct_3", globalPropertyi("sim/operation/failures/rel_fuelfl2"))  -- Fuel Flow Fluctuation
defineProperty("sim_egt_1", globalPropertyf("sim/cockpit2/engine/indicators/EGT_deg_C[0]"))  -- EGT from sim
defineProperty("sim_egt_2", globalPropertyf("sim/cockpit2/engine/indicators/EGT_deg_C[1]"))  -- EGT from sim
defineProperty("sim_egt_3", globalPropertyf("sim/cockpit2/engine/indicators/EGT_deg_C[2]"))  -- EGT from sim
-- engines data
defineProperty("rpm_high_1", globalPropertyf("sim/custom/gauges/engine/rpm_high_1"))  -- обороты турбины высокого давления №1
defineProperty("rpm_high_2", globalPropertyf("sim/custom/gauges/engine/rpm_high_2"))  -- обороты турбины высокого давления №2
defineProperty("rpm_high_3", globalPropertyf("sim/custom/gauges/engine/rpm_high_3"))  -- обороты турбины высокого давления №3
defineProperty("eng_work_1", globalPropertyf("sim/flightmodel2/engines/engine_is_burning_fuel[0]"))
defineProperty("eng_work_2", globalPropertyf("sim/flightmodel2/engines/engine_is_burning_fuel[1]"))
defineProperty("eng_work_3", globalPropertyf("sim/flightmodel2/engines/engine_is_burning_fuel[2]"))
defineProperty("alpha", globalPropertyf("sim/flightmodel2/misc/AoA_angle_degrees"))  -- angle of attack
defineProperty("msl_alt", globalPropertyf("sim/flightmodel/position/elevation"))  -- phisical altitude MSL. meters
defineProperty("msl_press", globalPropertyf("sim/weather/barometer_sealevel_inhg"))  -- pressire at sea level in.Hg
defineProperty("pressure", globalPropertyf("sim/custom/gauges/alt/vbe_press_left"))  -- pressure in hPa
-- time
defineProperty("frame_time", globalPropertyf("sim/custom/time/frame_time"))  -- flight time
defineProperty("failures_enabled", globalPropertyi("sim/custom/failures/failures_enabled"))
defineProperty("op_limits_enabled", globalPropertyi("sim/custom/port/op_limits_enabled"))
defineProperty("wear_enabled", globalPropertyi("sim/custom/port/wear_enabled"))
defineProperty("thro_1", globalPropertyf("sim/flightmodel/engine/ENGN_thro[0]"))
defineProperty("thro_2", globalPropertyf("sim/flightmodel/engine/ENGN_thro[1]"))
defineProperty("thro_3", globalPropertyf("sim/flightmodel/engine/ENGN_thro[2]"))
defineProperty("anim_rud_1", globalPropertyf("sim/custom/controlls/throttle_1"))
defineProperty("anim_rud_2", globalPropertyf("sim/custom/controlls/throttle_2"))
defineProperty("anim_rud_3", globalPropertyf("sim/custom/controlls/throttle_3"))
defineProperty("ias", globalPropertyf("sim/flightmodel/position/indicated_airspeed"))
defineProperty("deflection_mtr_2", globalPropertyf("sim/flightmodel2/gear/tire_vertical_deflection_mtr[1]"))
defineProperty("deflection_mtr_3", globalPropertyf("sim/flightmodel2/gear/tire_vertical_deflection_mtr[2]"))
defineProperty("eng_modL", globalPropertyf("sim/flightmodel/engine/ENGN_propmode[0]"))
defineProperty("eng_modR", globalPropertyf("sim/flightmodel/engine/ENGN_propmode[2]"))
-- Smart Copilot
defineProperty("ismaster", globalPropertyf("scp/api/ismaster"))  -- Master.
-- put oil before every flight
set(engn_oil_qty_1, math.random() + 26)
set(engn_oil_qty_2, math.random() + 26)
set(engn_oil_qty_3, math.random() + 26)
set(engine_runtime_1, math.random(280,320) * 3600)
set(engine_runtime_2, math.random(280,320) * 3600)
set(engine_runtime_3, math.random(280,320) * 3600)
local engnRuntimeCoef = {
  {-1000, 0},
  {0, 0.5},
  {30, 1},
  {90, 1},
  {100, 2},
  {1000, 10}
  }
local oilLeak1 = math.random(20, 100)
local oilLeak2 = math.random(20, 100)
local oilLeak3 = math.random(20, 100)
local minusTimer1 = 0
local minusTimer2 = 0
local minusTimer3 = 0
local fail_counter = 0
local stall_counter = 0
local check_time = math.random(15, 30)
local stall_time = math.random()
local engToCounter1 = 0
local engToCounter2 = 0
local engToCounter3 = 0
local op_check_counter = 0
local op_check_time = math.random(15, 30)
local wear_check_counter = 0
local wear_check_time = math.random(15, 30)
local surge_rec_1 = 0
local surge_rec_2 = 0
local surge_rec_3 = 0
local rev_ing_1 = 0
local rev_ing_3 = 0
function update()
	local passed = get(frame_time)
if get(ismaster) ~= 1 then
	local FAIL = get(failures_enabled)
	FAIL = FAIL * 0.05 * 4 ^ (FAIL * 0.5)
	local OP = get(op_limits_enabled) > 0
	local WEAR = get(wear_enabled) > 0
	local on_gnd = (get(deflection_mtr_2) + get(deflection_mtr_3)) >= 0.02
	local ias_kmh = get(ias) * 1.852
	if OP then
		stall_counter = stall_counter + passed
		if stall_counter > stall_time then
			stall_counter = 0
			stall_time = math.random()
			local aoa = get(alpha) - 2
			local AOA_coef = 0
			if aoa > -80 and aoa < 80 then
				aoa = math.max(0, (math.abs(aoa) - 10))
				AOA_coef = math.tan(math.rad(aoa)) / 5.671
			else AOA_coef = 1 end
			local msl = get(msl_alt) * 3.28083
			local altitude_ft = msl + (get(pressure) * 0.0295300586467 - get(msl_press)) * 1000
			local alt_mtr = altitude_ft * 0.3048
			local ALT_coef = math.max(0, alt_mtr - 8000) / 10000
			local RPM_coef_1 = math.max(0, get(rpm_high_1) * 0.01 - 0.7) * 3
			local RPM_coef_2 = math.max(0, get(rpm_high_2) * 0.01 - 0.7) * 3
			local RPM_coef_3 = math.max(0, get(rpm_high_3) * 0.01 - 0.7) * 3
			if get(eng_stall_1) ~= 6 then set(eng_stall_1, bool2int(math.random() < AOA_coef * ALT_coef * RPM_coef_1) * 6) end
			if get(eng_stall_2) ~= 6 then set(eng_stall_2, bool2int(math.random() < AOA_coef * ALT_coef * RPM_coef_2) * 6) end
			if get(eng_stall_3) ~= 6 then set(eng_stall_3, bool2int(math.random() < AOA_coef * ALT_coef * RPM_coef_3) * 6) end
		end
		-- Low-speed thrust-reverser exhaust re-ingestion surge (RLE: reduce reverse <= 120 km/h, stow <= 100 km/h)
		if on_gnd and ias_kmh < 110 and get(eng_modL) == 3 and get(thro_1) > 0.25 and get(eng_work_1) == 1 then
			rev_ing_1 = rev_ing_1 + passed
			if rev_ing_1 > 3.0 and get(eng_stall_1) ~= 6 and math.random() < 0.25 * passed then set(eng_stall_1, 6) end
		else
			rev_ing_1 = math.max(0, rev_ing_1 - passed * 2)
		end
		if on_gnd and ias_kmh < 110 and get(eng_modR) == 3 and get(thro_3) > 0.25 and get(eng_work_3) == 1 then
			rev_ing_3 = rev_ing_3 + passed
			if rev_ing_3 > 3.0 and get(eng_stall_3) ~= 6 and math.random() < 0.25 * passed then set(eng_stall_3, 6) end
		else
			rev_ing_3 = math.max(0, rev_ing_3 - passed * 2)
		end
		-- Takeoff mode time limit (> 95% N2 for > 300 s) and low-oil stress
		if get(rpm_high_1) > 95 or (WEAR and get(engn_oil_qty_1) < 4) then engToCounter1 = engToCounter1 + passed
		else engToCounter1 = math.max(0, engToCounter1 - passed) end
		if get(rpm_high_2) > 95 or (WEAR and get(engn_oil_qty_2) < 4) then engToCounter2 = engToCounter2 + passed
		else engToCounter2 = math.max(0, engToCounter2 - passed) end
		if get(rpm_high_3) > 95 or (WEAR and get(engn_oil_qty_3) < 4) then engToCounter3 = engToCounter3 + passed
		else engToCounter3 = math.max(0, engToCounter3 - passed) end
		op_check_counter = op_check_counter + passed
		if op_check_counter > op_check_time then
			op_check_counter = 0
			op_check_time = math.random(15, 30)
			if engToCounter1 > 300 and get(eng_fail_1) ~= 6 and math.random() < 0.02 then set(eng_fail_1, 6) end
			if engToCounter2 > 300 and get(eng_fail_2) ~= 6 and math.random() < 0.02 then set(eng_fail_2, 6) end
			if engToCounter3 > 300 and get(eng_fail_3) ~= 6 and math.random() < 0.02 then set(eng_fail_3, 6) end
			if get(eng_work_1) == 1 and get(sim_egt_1) > 600 and get(eng_fire_1) ~= 6 and math.random() < 0.05 then set(eng_fire_1, 6) end
			if get(eng_work_2) == 1 and get(sim_egt_2) > 600 and get(eng_fire_2) ~= 6 and math.random() < 0.05 then set(eng_fire_2, 6) end
			if get(eng_work_3) == 1 and get(sim_egt_3) > 600 and get(eng_fire_3) ~= 6 and math.random() < 0.05 then set(eng_fire_3, 6) end
		end
	else
		stall_counter = 0
		op_check_counter = 0
		engToCounter1 = 0
		engToCounter2 = 0
		engToCounter3 = 0
		rev_ing_1 = 0
		rev_ing_3 = 0
	end
	local safe_aoa = on_gnd or ias_kmh < 150 or math.abs(get(alpha) - 2) <= 10
	if get(eng_work_1) == 0 then
		if get(eng_stall_1) ~= 0 then set(eng_stall_1, 0) end
		surge_rec_1 = 0
	elseif get(eng_stall_1) == 6 then
		if safe_aoa and get(eng_modL) ~= 3 and get(thro_1) <= 0.08 and get(anim_rud_1) <= 0.08 then
			surge_rec_1 = surge_rec_1 + passed
			if surge_rec_1 >= 5.0 then set(eng_stall_1, 0); surge_rec_1 = 0 end
		else surge_rec_1 = 0 end
	else surge_rec_1 = 0 end
	if get(eng_work_2) == 0 then
		if get(eng_stall_2) ~= 0 then set(eng_stall_2, 0) end
		surge_rec_2 = 0
	elseif get(eng_stall_2) == 6 then
		if safe_aoa and get(thro_2) <= 0.08 and get(anim_rud_2) <= 0.08 then
			surge_rec_2 = surge_rec_2 + passed
			if surge_rec_2 >= 5.0 then set(eng_stall_2, 0); surge_rec_2 = 0 end
		else surge_rec_2 = 0 end
	else surge_rec_2 = 0 end
	if get(eng_work_3) == 0 then
		if get(eng_stall_3) ~= 0 then set(eng_stall_3, 0) end
		surge_rec_3 = 0
	elseif get(eng_stall_3) == 6 then
		if safe_aoa and get(eng_modR) ~= 3 and get(thro_3) <= 0.08 and get(anim_rud_3) <= 0.08 then
			surge_rec_3 = surge_rec_3 + passed
			if surge_rec_3 >= 5.0 then set(eng_stall_3, 0); surge_rec_3 = 0 end
		else surge_rec_3 = 0 end
	else surge_rec_3 = 0 end
	if FAIL > 0 then
		fail_counter = fail_counter + passed
		if fail_counter > check_time then
			fail_counter = 0
			check_time = math.random(15, 30)
			if get(engn_oil_leak_1) ~= 1 then set(engn_oil_leak_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(engn_oil_leak_2) ~= 1 then set(engn_oil_leak_2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(engn_oil_leak_3) ~= 1 then set(engn_oil_leak_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(oil_pump_fail_1) ~= 6 then set(oil_pump_fail_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(oil_pump_fail_2) ~= 6 then set(oil_pump_fail_2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(oil_pump_fail_3) ~= 6 then set(oil_pump_fail_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(fuel_flowmeter_1_fail) ~= 1 then set(fuel_flowmeter_1_fail, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(fuel_flowmeter_2_fail) ~= 1 then set(fuel_flowmeter_2_fail, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(fuel_flowmeter_3_fail) ~= 1 then set(fuel_flowmeter_3_fail, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(eng_fail_1) ~= 6 then set(eng_fail_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_fail_2) ~= 6 then set(eng_fail_2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_fail_3) ~= 6 then set(eng_fail_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_work_1) == 1 and get(eng_fire_1) ~= 6 then set(eng_fire_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_work_2) == 1 and get(eng_fire_2) ~= 6 then set(eng_fire_2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_work_3) == 1 and get(eng_fire_3) ~= 6 then set(eng_fire_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_fuel_pmp_fail_1) ~= 1 then set(eng_fuel_pmp_fail_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(eng_fuel_pmp_fail_2) ~= 1 then set(eng_fuel_pmp_fail_2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(eng_fuel_pmp_fail_3) ~= 1 then set(eng_fuel_pmp_fail_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(eng_filter_1) ~= 6 then set(eng_filter_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_filter_2) ~= 6 then set(eng_filter_2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_filter_3) ~= 6 then set(eng_filter_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_start_1) ~= 6 then set(eng_start_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_start_2) ~= 6 then set(eng_start_2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_start_3) ~= 6 then set(eng_start_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_ign_1) ~= 6 then set(eng_ign_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_ign_2) ~= 6 then set(eng_ign_2, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_ign_3) ~= 6 then set(eng_ign_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_revrs_1) ~= 6 then set(eng_revrs_1, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
			if get(eng_revrs_3) ~= 6 then set(eng_revrs_3, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 6) end
		end
	else
		fail_counter = 0
	end
	if WEAR then
		set(engn_oil_qty_1, math.max(0, get(engn_oil_qty_1) - get(rpm_high_1) * 0.01 * passed / 3600 - get(engn_oil_leak_1) * passed / 3600 * oilLeak1))
		set(engn_oil_qty_2, math.max(0, get(engn_oil_qty_2) - get(rpm_high_2) * 0.01 * passed / 3600 - get(engn_oil_leak_2) * passed / 3600 * oilLeak2))
		set(engn_oil_qty_3, math.max(0, get(engn_oil_qty_3) - get(rpm_high_3) * 0.01 * passed / 3600 - get(engn_oil_leak_3) * passed / 3600 * oilLeak3))
		if get(engn_oil_qty_1) < 4 and get(rpm_high_1) > 20 then set(oil_pump_fail_1, 6) end
		if get(engn_oil_qty_2) < 4 and get(rpm_high_2) > 20 then set(oil_pump_fail_2, 6) end
		if get(engn_oil_qty_3) < 4 and get(rpm_high_3) > 20 then set(oil_pump_fail_3, 6) end
		set(ENGN_oil_q_1, math.max(0, (get(engn_oil_qty_1) - 4) / 23))
		set(ENGN_oil_q_2, math.max(0, (get(engn_oil_qty_2) - 4) / 23))
		set(ENGN_oil_q_3, math.max(0, (get(engn_oil_qty_3) - 4) / 23))
		minusTimer1 = minusTimer1 + interpolate(engnRuntimeCoef, get(rpm_high_1)) * passed
		minusTimer2 = minusTimer2 + interpolate(engnRuntimeCoef, get(rpm_high_2)) * passed
		minusTimer3 = minusTimer3 + interpolate(engnRuntimeCoef, get(rpm_high_3)) * passed
		if minusTimer1 >= 1 then minusTimer1 = 0; set(engine_runtime_1, math.max(0, get(engine_runtime_1) - 1)) end
		if minusTimer2 >= 1 then minusTimer2 = 0; set(engine_runtime_2, math.max(0, get(engine_runtime_2) - 1)) end
		if minusTimer3 >= 1 then minusTimer3 = 0; set(engine_runtime_3, math.max(0, get(engine_runtime_3) - 1)) end
		wear_check_counter = wear_check_counter + passed
		if wear_check_counter > wear_check_time then
			wear_check_counter = 0
			wear_check_time = math.random(15, 30)
			if get(engine_runtime_1) <= 0 and get(eng_work_1) == 1 and get(eng_fail_1) ~= 6 and math.random() < 0.01 then set(eng_fail_1, 6) end
			if get(engine_runtime_2) <= 0 and get(eng_work_2) == 1 and get(eng_fail_2) ~= 6 and math.random() < 0.01 then set(eng_fail_2, 6) end
			if get(engine_runtime_3) <= 0 and get(eng_work_3) == 1 and get(eng_fail_3) ~= 6 and math.random() < 0.01 then set(eng_fail_3, 6) end
		end
	else
		wear_check_counter = 0
		minusTimer1 = 0; minusTimer2 = 0; minusTimer3 = 0
		if get(engn_oil_leak_1) == 1 then
			set(engn_oil_qty_1, math.max(0, get(engn_oil_qty_1) - passed / 3600 * oilLeak1))
			if get(engn_oil_qty_1) < 4 and get(rpm_high_1) > 20 then set(oil_pump_fail_1, 6) end
			set(ENGN_oil_q_1, math.max(0, (get(engn_oil_qty_1) - 4) / 23))
		else set(engn_oil_qty_1, 26.5); set(ENGN_oil_q_1, 0.85) end
		if get(engn_oil_leak_2) == 1 then
			set(engn_oil_qty_2, math.max(0, get(engn_oil_qty_2) - passed / 3600 * oilLeak2))
			if get(engn_oil_qty_2) < 4 and get(rpm_high_2) > 20 then set(oil_pump_fail_2, 6) end
			set(ENGN_oil_q_2, math.max(0, (get(engn_oil_qty_2) - 4) / 23))
		else set(engn_oil_qty_2, 26.5); set(ENGN_oil_q_2, 0.85) end
		if get(engn_oil_leak_3) == 1 then
			set(engn_oil_qty_3, math.max(0, get(engn_oil_qty_3) - passed / 3600 * oilLeak3))
			if get(engn_oil_qty_3) < 4 and get(rpm_high_3) > 20 then set(oil_pump_fail_3, 6) end
			set(ENGN_oil_q_3, math.max(0, (get(engn_oil_qty_3) - 4) / 23))
		else set(engn_oil_qty_3, 26.5); set(ENGN_oil_q_3, 0.85) end
		set(engine_runtime_1, 300 * 3600)
		set(engine_runtime_2, 300 * 3600)
		set(engine_runtime_3, 300 * 3600)
	end
	-- Always propagate dependent engine fault indicators
	set(fuel_fluct_1, get(eng_filter_1))
	set(fuel_fluct_2, get(eng_filter_2))
	set(fuel_fluct_3, get(eng_filter_3))
	if get(eng_fire_1) == 6 then set(eng_flame_1, 6) end
	if get(eng_fire_2) == 6 then set(eng_flame_2, 6) end
	if get(eng_fire_3) == 6 then set(eng_flame_3, 6) end
end
end
