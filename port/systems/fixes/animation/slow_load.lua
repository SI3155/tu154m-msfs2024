-- slow load animation time
defineProperty("frame_time", globalPropertyf("sim/custom/time/frame_time"))  -- flight time
defineProperty("tank_1_pr",globalPropertyi("sim/custom/payload/tank_1"))
defineProperty("tank_4_pr",globalPropertyi("sim/custom/payload/tank_4"))
defineProperty("tank_2L_pr",globalPropertyi("sim/custom/payload/tank_2L"))
defineProperty("tank_2R_pr",globalPropertyi("sim/custom/payload/tank_2R"))
defineProperty("tank_3L_pr",globalPropertyi("sim/custom/payload/tank_3L"))
defineProperty("tank_3R_pr",globalPropertyi("sim/custom/payload/tank_3R"))
-- ground stuff
defineProperty("fuel_tanker_call", globalPropertyi("sim/custom/anim/fuel_tanker_call"))
defineProperty("gear_blocks", globalPropertyi("sim/custom/anim/gear_blocks"))  -- установка блоков шасси
defineProperty("fuel_tanker", globalPropertyf("sim/custom/anim/fuel_tanker"))  -- скрыт. +50..0 - подъезжает, 0 - стоит возле замолета, 0..-50 - уезжает 100
defineProperty("slider_5", globalPropertyi("sim/cockpit2/switches/custom_slider_on[4]"))  -- pax door 1
-- sim load
defineProperty("payload", globalPropertyf("sim/flightmodel/weight/m_fixed"))  -- payload weight, kg
defineProperty("CG_load", globalPropertyf("sim/flightmodel/misc/cgz_ref_to_default"))  -- Center of Gravity reference to default, m
defineProperty("fuel_q_1", globalPropertyf("sim/flightmodel/weight/m_fuel[0]"))  -- fuel quantity for tank 1
defineProperty("fuel_q_4", globalPropertyf("sim/flightmodel/weight/m_fuel[1]"))  -- fuel quantity for tank 4
defineProperty("fuel_q_2R", globalPropertyf("sim/flightmodel/weight/m_fuel[2]"))  -- fuel quantity for tank 2R
defineProperty("fuel_q_2L", globalPropertyf("sim/flightmodel/weight/m_fuel[3]"))  -- fuel quantity for tank 2L
defineProperty("fuel_q_3R", globalPropertyf("sim/flightmodel/weight/m_fuel[4]"))  -- fuel quantity for tank 3R
defineProperty("fuel_q_3L", globalPropertyf("sim/flightmodel/weight/m_fuel[5]"))  -- fuel quantity for tank 3L
defineProperty("paylod_set", globalPropertyf("sim/custom/payload/paylod_set"))  -- Нужно загрузить
defineProperty("cg_set", globalPropertyf("sim/custom/payload/cg_set"))  -- Нужно загрузить
defineProperty("load_slow_btn",globalPropertyi("sim/custom/payload/load_slow_btn"))  -- кнопка загрузки
defineProperty("load_fast_btn",globalPropertyi("sim/custom/payload/load_fast_btn"))  -- tu154 fix
createGlobalPropertyi("sim/custom/port/slow_load_active", 0)
local port_slow_active = globalPropertyi("sim/custom/port/slow_load_active")
local fuel_acc = 0
local load_started = false
local fuel_load = true
local cg_read = false
local CG_old = get(CG_load)
local CG_need = get(cg_set)
local load_timer = 0
function update()
	local passed = get(frame_time)
	-- tu154 fix: allow chocks auto-set on ground, batch fuel steps >= 0.25 s, support both refuel/defuel and load/unload
	if get(load_fast_btn) == 1 then
		load_started = false
		set(fuel_tanker_call, 0)
		set(slider_5, 0)
		set(port_slow_active, 0)
		return
	end
	if get(load_slow_btn) == 1 and not load_started then
		load_started = true
		cg_read = false
		load_timer = 0
		fuel_acc = 0
		set(gear_blocks, 1)
		set(port_slow_active, 1)
		return
	end
	if load_started then
		set(gear_blocks, 1)
		set(port_slow_active, 1)
		local t1_t, t1_c = get(tank_1_pr), get(fuel_q_1)
		local t4_t, t4_c = get(tank_4_pr), get(fuel_q_4)
		local t2l_t, t2l_c = get(tank_2L_pr), get(fuel_q_2L)
		local t2r_t, t2r_c = get(tank_2R_pr), get(fuel_q_2R)
		local t3l_t, t3l_c = get(tank_3L_pr), get(fuel_q_3L)
		local t3r_t, t3r_c = get(tank_3R_pr), get(fuel_q_3R)
		local fuel_done = math.abs(t1_t - t1_c) <= 1 and math.abs(t4_t - t4_c) <= 1
			and math.abs(t2l_t - t2l_c) <= 1 and math.abs(t2r_t - t2r_c) <= 1
			and math.abs(t3l_t - t3l_c) <= 1 and math.abs(t3r_t - t3r_c) <= 1
		fuel_load = fuel_done
		if not fuel_load then
			if get(fuel_tanker) ~= 0 then set(fuel_tanker_call, 1) end
		else
			set(fuel_tanker_call, 0)
			if math.abs(t1_t - t1_c) > 0.01 then set(fuel_q_1, t1_t) end
			if math.abs(t4_t - t4_c) > 0.01 then set(fuel_q_4, t4_t) end
			if math.abs(t2l_t - t2l_c) > 0.01 then set(fuel_q_2L, t2l_t) end
			if math.abs(t2r_t - t2r_c) > 0.01 then set(fuel_q_2R, t2r_t) end
			if math.abs(t3l_t - t3l_c) > 0.01 then set(fuel_q_3L, t3l_t) end
			if math.abs(t3r_t - t3r_c) > 0.01 then set(fuel_q_3R, t3r_t) end
		end
		if get(fuel_tanker) == 0 and not fuel_load then
			fuel_acc = fuel_acc + passed
			if fuel_acc >= 0.25 then
				local sdt = fuel_acc
				fuel_acc = 0
				local tank1_load = t1_t > t1_c + 1 and t1_c < 3300
				local tank3_1_L_load = t3l_t > t3l_c + 1 and t3l_c < 1725 and not tank1_load
				local tank3_1_R_load = t3r_t > t3r_c + 1 and t3r_c < 1725 and not tank1_load
				local tank3_2_L_load = t3l_t > t3l_c + 1 and t3l_c < 5405 and not tank3_1_L_load and not tank1_load
				local tank3_2_R_load = t3r_t > t3r_c + 1 and t3r_c < 5405 and not tank3_1_R_load and not tank1_load
				local tank2_2_L_load = t2l_t > t2l_c + 1 and t2l_c < 3700 and not tank3_1_L_load and not tank1_load
				local tank2_2_R_load = t2r_t > t2r_c + 1 and t2r_c < 3700 and not tank3_1_R_load and not tank1_load
				local tank2_3_L_load = t2l_t > t2l_c + 1 and t2l_c < 9500 and not tank2_2_L_load and not tank1_load and not tank3_1_L_load
				local tank2_3_R_load = t2r_t > t2r_c + 1 and t2r_c < 9500 and not tank2_2_R_load and not tank1_load and not tank3_1_R_load
				local tank4_load = t4_t > t4_c + 1 and t4_c < 6598 and not tank2_3_L_load and not tank2_3_R_load and not tank1_load and not tank2_2_L_load and not tank2_2_R_load and not tank3_1_L_load and not tank3_1_R_load
				if tank1_load then set(fuel_q_1, math.min(t1_t, 3300, t1_c + sdt * 64)) end
				local n31 = bool2int(tank3_1_L_load) + bool2int(tank3_1_R_load)
				if n31 > 0 then
					if tank3_1_L_load then set(fuel_q_3L, math.min(t3l_t, t3l_c + sdt * 64 / n31)) end
					if tank3_1_R_load then set(fuel_q_3R, math.min(t3r_t, t3r_c + sdt * 64 / n31)) end
				end
				local n23 = bool2int(tank3_2_L_load) + bool2int(tank3_2_R_load) + bool2int(tank2_2_L_load) + bool2int(tank2_2_R_load)
				if n23 > 0 then
					if tank3_2_L_load then set(fuel_q_3L, math.min(t3l_t, 5405, t3l_c + sdt * 64 / n23)) end
					if tank3_2_R_load then set(fuel_q_3R, math.min(t3r_t, 5405, t3r_c + sdt * 64 / n23)) end
					if tank2_2_L_load then set(fuel_q_2L, math.min(t2l_t, 3700, t2l_c + sdt * 64 / n23)) end
					if tank2_2_R_load then set(fuel_q_2R, math.min(t2r_t, 3700, t2r_c + sdt * 64 / n23)) end
				end
				local n23s = bool2int(tank2_3_L_load) + bool2int(tank2_3_R_load)
				if n23s > 0 then
					if tank2_3_L_load then set(fuel_q_2L, math.min(t2l_t, 9500, t2l_c + sdt * 64 / n23s)) end
					if tank2_3_R_load then set(fuel_q_2R, math.min(t2r_t, 9500, t2r_c + sdt * 64 / n23s)) end
				end
				if tank4_load then set(fuel_q_4, math.min(t4_t, 6598, t4_c + sdt * 64)) end
				-- Defuel any over-target tanks smoothly
				local d1 = t1_c > t1_t + 1; local d4 = t4_c > t4_t + 1
				local d2l = t2l_c > t2l_t + 1; local d2r = t2r_c > t2r_t + 1
				local d3l = t3l_c > t3l_t + 1; local d3r = t3r_c > t3r_t + 1
				local nd = bool2int(d1) + bool2int(d4) + bool2int(d2l) + bool2int(d2r) + bool2int(d3l) + bool2int(d3r)
				if nd > 0 then
					local step = sdt * 64 / nd
					if d1 then set(fuel_q_1, math.max(t1_t, t1_c - step)) end
					if d4 then set(fuel_q_4, math.max(t4_t, t4_c - step)) end
					if d2l then set(fuel_q_2L, math.max(t2l_t, t2l_c - step)) end
					if d2r then set(fuel_q_2R, math.max(t2r_t, t2r_c - step)) end
					if d3l then set(fuel_q_3L, math.max(t3l_t, t3l_c - step)) end
					if d3r then set(fuel_q_3R, math.max(t3r_t, t3r_c - step)) end
				end
				-- Snap tiny <= 1 kg deltas cleanly
				if math.abs(t1_t - t1_c) <= 1 then set(fuel_q_1, t1_t) end
				if math.abs(t4_t - t4_c) <= 1 then set(fuel_q_4, t4_t) end
				if math.abs(t2l_t - t2l_c) <= 1 then set(fuel_q_2L, t2l_t) end
				if math.abs(t2r_t - t2r_c) <= 1 then set(fuel_q_2R, t2r_t) end
				if math.abs(t3l_t - t3l_c) <= 1 then set(fuel_q_3L, t3l_t) end
				if math.abs(t3r_t - t3r_c) <= 1 then set(fuel_q_3R, t3r_t) end
			end
		end
		-- Load or unload passengers & cargo
		if get(fuel_tanker_call) == 0 and fuel_load then
			local p_tgt = get(paylod_set)
			local p_cur = get(payload)
			local p_diff = p_tgt - p_cur
			if math.abs(p_diff) <= 1 then
				set(payload, p_tgt)
				set(CG_load, get(cg_set))
				set(slider_5, 0)
				load_started = false
				set(port_slow_active, 0)
			else
				set(slider_5, 1)
				if not cg_read then
					cg_read = true
					CG_old = get(CG_load)
					CG_need = get(cg_set)
				end
				local step = math.max(-passed * 33.333333, math.min(passed * 33.333333, p_diff))
				local next_p = p_cur + step
				set(payload, next_p)
				local frac = math.abs(step) / math.max(1, math.abs(p_diff))
				set(CG_load, get(CG_load) + (CG_need - get(CG_load)) * math.min(1, frac))
				if math.abs(p_tgt - next_p) <= 1 then
					set(payload, p_tgt)
					set(CG_load, CG_need)
					set(slider_5, 0)
					load_started = false
					set(port_slow_active, 0)
				end
			end
		end
	else
		set(port_slow_active, 0)
	end
end
