-- this is logic of APU failures
-- there are few cases of failures
-- failures logic
defineProperty("failures_enabled", globalPropertyi("sim/custom/failures/failures_enabled"))
defineProperty("wear_enabled", globalPropertyi("sim/custom/port/wear_enabled"))
defineProperty("apu_runtime", globalPropertyf("sim/custom/failures/apu_runtime"))
defineProperty("frame_time", globalPropertyf("sim/custom/time/frame_time"))  -- flight time
-- Smart Copilot
defineProperty("ismaster", globalPropertyf("scp/api/ismaster"))  -- Master.
-- failures
defineProperty("apu_start_fail",globalPropertyi("sim/custom/failures/apu_start_fail"))  -- отказ стартера
defineProperty("apu_gen_fail",globalPropertyi("sim/custom/failures/apu_gen_fail"))  -- отказ генератора
defineProperty("apu_fail_oilt",globalPropertyi("sim/custom/failures/apu_fail_oilt"))  -- отказ по температуре масла
defineProperty("apu_fail_egt",globalPropertyi("sim/custom/failures/apu_fail_egt"))  -- отказ по ТВГ
defineProperty("apu_fail_fuel_left",globalPropertyi("sim/custom/failures/apu_fail_fuel_left"))  -- отказ пр остатку топлива в камере при запуске
defineProperty("apu_fail",globalPropertyi("sim/custom/failures/apu_fail"))  -- отказ по наработке
defineProperty("apu_press_fail", globalPropertyi("sim/custom/failures/apu_press_fail"))  -- отказ отбора воздуха от двигателя
local fail_counter = 0
local check_time = math.random(15, 30)
local wear_counter = 0
local wear_check_time = math.random(15, 30)
function update()
	local passed = get(frame_time)
if get(ismaster) ~= 1 then
	local FAIL = get(failures_enabled)
	FAIL = FAIL * 0.05 * 4 ^ (FAIL * 0.5)
	-- check failures
	if FAIL > 0 then
		fail_counter = fail_counter + passed
		if fail_counter > check_time then
			fail_counter = 0
			check_time = math.random(15, 30)
			-- random failures
			if get(apu_start_fail) ~= 1 then set(apu_start_fail, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(apu_gen_fail) ~= 1 then set(apu_gen_fail, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
			if get(apu_fail) ~= 1 then set(apu_fail, bool2int(math.random() < 0.00001 * FAIL * 0.3) * 1) end
		end
	else
		fail_counter = 0
	end
	-- Wear & Oil: runtime exhaustion failure
	if get(wear_enabled) > 0 then
		wear_counter = wear_counter + passed
		if wear_counter > wear_check_time then
			wear_counter = 0
			wear_check_time = math.random(15, 30)
			if get(apu_runtime) <= 0 and get(apu_fail) ~= 1 and math.random() < 0.01 then set(apu_fail, 1) end
		end
	else
		wear_counter = 0
	end
end
end
