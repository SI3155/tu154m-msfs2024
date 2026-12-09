-- AZS circuit breakers that work.
local RULES = {
  -- Batch 1: radio and navigation
  L_r08_c01 = { { 'ark15', 1, 2, 'bus27_volt', 'bus36_volt' } },  -- ARK N1
  R_r08_c13 = { { 'ark15', 2, 2, 'bus27_volt', 'bus36_volt' } },  -- ARK N2
  L_r08_c02 = { { 'rv5', 1, 2, 'bus27_volt', 'bus115_volt' } },  -- RV N1
  R_r08_c15 = { { 'rv5', 2, 2, 'bus27_volt', 'bus115_volt' } },  -- RV N2
  L_r08_c03 = { { 'diss_logic', 1, 1, 'bus27_volt_left', 'bus36_volt_left', 'bus115_1_volt' } },  -- DISS
  L_r08_c04 = { { 'so72_panel', 1, 1, 'bus27_volt_left', 'bus27_volt_right' },  -- SO-72M
                { 'tcas_logic', 1, 1, 'ovhd_mode' } },
  L_r08_c05 = { { 'gns430', 1, 1, 'bus27_volt_left', 'bus27_volt_right' } },  -- GPS
  -- Kurs-MP: course_mp.lua also shows the DME distance from the same buses, so its own switch input is cut instead
  L_r08_c08 = { { 'course_mp', 1, 2, 'curs_np_on' } },  -- KURS-MP N1
  R_r08_c17 = { { 'course_mp', 2, 2, 'curs_np_on' } },  -- KURS-MP N2
  L_r08_c10 = { { 'rmi', 1, 2, 'bus36_volt' } },  -- RMI N1
  R_r08_c14 = { { 'rmi', 2, 2, 'bus36_volt' } },  -- RMI N2
  L_r08_c11 = { { 'uvid_15fk', 1, 1, 'bus27_volt', 'bus115_volt' } },  -- UVID-15F power
  L_r07_c10 = { { 'dme', 1, 2, 'sd75_on' }, { 'course_mp', 1, 2, 'sd75_on' } },  -- SD-75 N1
  R_r07_c11 = { { 'dme', 2, 2, 'sd75_on' }, { 'course_mp', 2, 2, 'sd75_on' } },  -- SD-75 N2
  L_r07_c11 = { { 'spu', 1, 1, 'bus27_L', 'bus27_R' } },  -- SPU
  L_r07_c12 = { { 'vhf', 1, 2, 'bus27_volt' } },  -- UKV N1
  R_r08_c10 = { { 'vhf', 2, 2, 'bus27_volt' } },  -- UKV N2
  L_r06_c02 = { { 'svs', 1, 1, 'bus27_volt', 'bus36_volt', 'bus115_volt' },  -- SVS power
                { 'absu_mode', 1, 1, 'svs_on' } },
  L_r06_c10 = { { 'taws_logic', 1, 1, 'bus27_volt', 'bus115_1_volt', 'bus115_3_volt' } },  -- SRPBZ
  L_r06_c15 = { { 'nvu_logic', 1, 1, 'bus27_volt_left', 'bus36_volt_left', 'bus115_1_volt' } },  -- NVU power
  L_r09_c01 = { { 'tcas_logic', 1, 1, 'bus115_1_volt', 'bus115_2_volt', 'bus115_3_volt' },  -- TCAS computer BP-46
                { 'tcas_panel', 1, 1, 'bus115_1_volt', 'bus115_2_volt', 'bus115_3_volt' },
                { 'tcas_gau', 1, 2, 'bus115_volt' }, { 'tcas_gau', 2, 2, 'bus115_volt' } },  -- TCAS symbols on both VSIs
  R_r08_c11 = { { 'radar', 1, 1, 'bus27_volt_right', 'bus36_volt_pts250_1', 'bus115_3_volt' } },  -- GROZA
  -- Batch 2: fuel pumps.
  L_r03_c08 = { { 'fuel_pumps', 1, 1, 'pump_tank1_1' } },  -- tank 1 pump N1
  L_r03_c09 = { { 'fuel_pumps', 1, 1, 'pump_tank1_3' } },  -- tank 1 pump N3
  R_r04_c11 = { { 'fuel_pumps', 1, 1, 'pump_tank1_2' } },  -- tank 1 pump N2
  R_r04_c12 = { { 'fuel_pumps', 1, 1, 'pump_tank1_4' } },  -- tank 1 pump N4
  L_r03_c10 = { { 'fuel_pumps', 1, 1, { 'fuel_pump_2l_fail', 'add', 1 }, { 'fuel_pump_2r_fail', 'add', 1 } } },  -- tank 2 N5
  R_r04_c13 = { { 'fuel_pumps', 1, 1, { 'fuel_pump_2l_fail', 'add', 1 }, { 'fuel_pump_2r_fail', 'add', 1 } } },  -- tank 2 N6
  L_r03_c11 = { { 'fuel_pumps', 1, 1, { 'fuel_pump_3l_fail', 'add', 1 }, { 'fuel_pump_3r_fail', 'add', 1 } } },  -- tank 3 N7
  L_r03_c12 = { { 'fuel_pumps', 1, 1, { 'fuel_pump_3l_fail', 'add', 1 }, { 'fuel_pump_3r_fail', 'add', 1 } } },  -- tank 3 N8
  R_r04_c14 = { { 'fuel_pumps', 1, 1, { 'fuel_pump_3l_fail', 'add', 1 }, { 'fuel_pump_3r_fail', 'add', 1 } } },  -- tank 3 N9
  L_r03_c13 = { { 'fuel_pumps', 1, 1, { 'fuel_pump_4_fail', 'add', 1 } } },  -- tank 4 N10
  R_r04_c15 = { { 'fuel_pumps', 1, 1, { 'fuel_pump_4_fail', 'add', 1 } } },  -- tank 4 N11
  R_r04_c09 = { { 'fuel_pumps', 1, 1, 'fuel_flow_on', 'fuel_level' },  -- fuel automatics
                -- the levelling lamp; not fuel_panel's fuel_level: that would play the switch sound (:420-441)
                { 'fuel_panel', 1, 1, { 'fuel_level_fail', 'set', 1 } } },
  -- Batch 2: lights.
  L_r05_c04 = { { 'ext_lights', 1, 1, { 'lan_lamp_fail_WL', 'set', 1 } } },  -- left wing landing lamp
  L_r05_c06 = { { 'ext_lights', 1, 1, { 'lan_lamp_fail_FL', 'set', 1 } } },  -- left fuselage landing lamp
  R_r09_c06 = { { 'ext_lights', 1, 1, { 'lan_lamp_fail_FR', 'set', 1 } } },  -- right fuselage landing lamp
  R_r09_c08 = { { 'ext_lights', 1, 1, { 'lan_lamp_fail_WR', 'set', 1 } } },  -- right wing landing lamp
  L_r05_c07 = { { 'ext_lights', 1, 1, { 'sim_NW_L', 'out' } } },  -- left taxi lamp
  R_r10_c04 = { { 'ext_lights', 1, 1, { 'sim_NW_R', 'out' } } },  -- right taxi lamp
  R_r09_c05 = { { 'ext_lights', 1, 1, 'nav_lights_set' } },  -- ANO navigation lights
  R_r09_c12 = { { 'ext_lights', 1, 1, 'strobe_set' } },  -- red beacons
  R_r09_c04 = { { 'ext_lights', 1, 1, 'tail_light_set' } },  -- emblem light
  R_r09_c11 = { { 'ext_lights', 1, 1, 'wing_light_left_set', 'wing_light_right_set' } },  -- sill and stair lights
  R_r09_c10 = { { 'cockpit_lights', 1, 1, 'sign_exit' } },  -- EXIT signs
  -- Cockpit floods: Felis feeds them from (left 27 V + right 27 V) / 58.
  L_r05_c10 = { { 'cockpit_lights', 1, 1, { 'left_panel_flood_set', 'share', 'bus27_volt_left' } } },  -- lighting, captain
  R_r09_c02 = { { 'cockpit_lights', 1, 1, { 'left_panel_flood_set', 'share', 'bus27_volt_right' } } },
  L_r05_c09 = { { 'cockpit_lights', 1, 1, { 'right_panel_flood_set', 'share', 'bus27_volt_left' } } },  -- lighting, first officer
  R_r09_c01 = { { 'cockpit_lights', 1, 1, { 'right_panel_flood_set', 'share', 'bus27_volt_right' } } },
  L_r05_c11 = { { 'cockpit_lights', 1, 1, { 'eng_panel_flood_set', 'share', 'bus27_volt_left' } } },  -- lighting, flight engineer
  R_r10_c02 = { { 'cockpit_lights', 1, 1, { 'eng_panel_flood_set', 'share', 'bus27_volt_right' },
                  'mid_panel_flood_set' } },  -- lighting, FE & center pedestal
  L_r01_c01 = { { 'flaps', 1, 1, { 'flap_inn_L', 'rate', 0.5, 1, 'flaps_sel' }, { 'flap_inn_R', 'rate', 0.5, 1, 'flaps_sel' } } },  -- flaps I
  R_r02_c05 = { { 'flaps', 1, 1, { 'flap_inn_L', 'rate', 0.5, 1, 'flaps_sel' }, { 'flap_inn_R', 'rate', 0.5, 1, 'flaps_sel' } } },  -- flaps II
  -- Slats and stabilizer: Felis counts working drives as 2 - failed
  L_r01_c02 = { { 'flaps', 1, 1, { 'slats_fail', 'add', 1 } } },  -- slats I channel
  R_r02_c06 = { { 'flaps', 1, 1, { 'slats_fail', 'add', 1 } } },  -- slats II channel
  L_r01_c04 = { { 'flaps', 1, 1, { 'stab_eng_fail', 'add', 1 } } },  -- stabilizer motor N1
  R_r02_c07 = { { 'flaps', 1, 1, { 'stab_eng_fail', 'add', 1 } } },  -- stabilizer motor N2
  L_r01_c11 = { { 'controls_panel', 1, 1, 'stab_pos' } },  -- stabilizer position indicator (to 0, as without power)
  L_r01_c05 = { { 'trimmers', 1, 1, { 'rel_trim_ail', 'set', 6 } } },  -- aileron trim
  R_r02_c04 = { { 'trimmers', 1, 1, { 'rel_trim_rud', 'set', 6 } } },  -- rudder trim
  L_r01_c06 = { { 'trimmers', 1, 1, { 'trim_emerg_elv_fail', 'set', 1 } } },  -- elevator emergency trim
  L_r02_c05 = { { 'trimmers', 1, 1, { 'elev_trimm_sw', 'scale', 0.5 }, { 'absu_pitch_trimm', 'scale', 0.5 } } },  -- elevator trim I
  R_r01_c10 = { { 'trimmers', 1, 1, { 'elev_trimm_sw', 'scale', 0.5 }, { 'absu_pitch_trimm', 'scale', 0.5 } } },  -- elevator trim II
  -- Spoilers: their control
  L_r01_c08 = { { 'flight_controls', 1, 1, { 'fail_spoil_mid_left', 'set', 1 }, { 'fail_spoil_mid_right', 'set', 1 },
                  { 'fail_spoil_inn_left', 'set', 1 }, { 'fail_spoil_inn_right', 'set', 1 } } },
  -- Feel (loader) mechanisms: electric screw drives, they stay where they are
  L_r01_c10 = { { 'flight_controls', 1, 1, { 'control_force_pos_rud', 'hold' } } },  -- rudder loader
  R_r02_c03 = { { 'flight_controls', 1, 1, { 'control_force_pos', 'hold' } } },  -- elevator loader
  -- Attitude (RLE 8.17): MGV 1 is the control MGV, MGV 2 feeds the first officer's PKP, MGV 3 the captain's
  R_r02_c02 = { { 'mgv', 1, 1, { 'mgv_fail', 'set', 1 } } },  -- MGV I
  R_r01_c06 = { { 'pkp', 2, 2, { 'fail', 'set', 6 } } },  -- MGV II
  L_r02_c06 = { { 'pkp', 1, 2, { 'fail', 'set', 6 } } },  -- MGV III
  R_r01_c11 = { { 'agr', 1, 1, { 'agr_fail', 'set', 1 } } },  -- AGR standby horizon
  -- BKK: Felis needs both 27 V feeds and also drives its warning lamps from them (:185-187), so gating bkk_fail keeps the "no AG control" lamp lit when both breakers are pulled
  L_r02_c04 = { { 'bkk', 1, 1, { 'bkk_fail', 'set', 1 } } },
  R_r01_c12 = { { 'bkk', 1, 1, { 'bkk_fail', 'set', 1 } } },
  R_r02_c01 = { { 'uap14', 1, 1, 'bus115_3_volt' } },  -- AUASP
  -- ABSU
  L_r02_c01 = { { 'absu_mode', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'I' },
                { 'absu_controls', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'I' },
                { 'absu_panel', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'I' } },  -- ABSU I sub-set
  L_r02_c02 = { { 'absu_mode', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'II' },
                { 'absu_controls', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'II' },
                { 'absu_panel', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'II' } },  -- ABSU II sub-set (left panel)
  R_r01_c05 = { { 'absu_mode', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'II' },
                { 'absu_controls', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'II' },
                { 'absu_panel', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'II' } },  -- ABSU II sub-set (right panel)
  R_r01_c04 = { { 'absu_mode', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'III' },
                { 'absu_controls', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'III' },
                { 'absu_panel', 1, 1, { 'absu_damp_roll_fail', 'set', 1, 2 }, { 'absu_damp_pitch_fail', 'set', 1, 2 },
                  { 'absu_damp_yaw_fail', 'set', 1, 2 }, ch = 'III' } },  -- ABSU III sub-set
  L_r02_c07 = { { 'absu_mode', 1, 1, { 'absu_contr_roll_fail', 'set', 1, 2 }, { 'absu_contr_pitch_fail', 'set', 1, 2 } },
                { 'absu_controls', 1, 1, { 'absu_contr_roll_fail', 'set', 1, 2 }, { 'absu_contr_pitch_fail', 'set', 1, 2 } },
                { 'absu_panel', 1, 1, { 'absu_contr_roll_fail', 'set', 1, 2 }, { 'absu_contr_pitch_fail', 'set', 1, 2 } } },  -- SAU I
  L_r02_c08 = { { 'absu_mode', 1, 1, { 'absu_contr_roll_fail', 'set', 1, 2 }, { 'absu_contr_pitch_fail', 'set', 1, 2 } },
                { 'absu_controls', 1, 1, { 'absu_contr_roll_fail', 'set', 1, 2 }, { 'absu_contr_pitch_fail', 'set', 1, 2 } },
                { 'absu_panel', 1, 1, { 'absu_contr_roll_fail', 'set', 1, 2 }, { 'absu_contr_pitch_fail', 'set', 1, 2 } } },  -- SAU II
  R_r01_c01 = { { 'absu_mode', 1, 1, { 'absu_contr_roll_fail', 'set', 1, 2 }, { 'absu_contr_pitch_fail', 'set', 1, 2 } },
                { 'absu_controls', 1, 1, { 'absu_contr_roll_fail', 'set', 1, 2 }, { 'absu_contr_pitch_fail', 'set', 1, 2 } },
                { 'absu_panel', 1, 1, { 'absu_contr_roll_fail', 'set', 1, 2 }, { 'absu_contr_pitch_fail', 'set', 1, 2 } } },  -- SAU III
  L_r02_c10 = { { 'absu_mode', 1, 1, { 'absu_calc_roll_fail', 'set', 1, 2 }, { 'absu_calc_pitch_fail', 'set', 1, 2 } },
                { 'absu_controls', 1, 1, { 'absu_calc_roll_fail', 'set', 1, 2 }, { 'absu_calc_pitch_fail', 'set', 1, 2 } },
                { 'absu_panel', 1, 1, { 'absu_calc_roll_fail', 'set', 1, 2 }, { 'absu_calc_pitch_fail', 'set', 1, 2 } } },  -- STU I
  L_r02_c11 = { { 'absu_mode', 1, 1, { 'absu_calc_roll_fail', 'set', 1, 2 }, { 'absu_calc_pitch_fail', 'set', 1, 2 } },
                { 'absu_controls', 1, 1, { 'absu_calc_roll_fail', 'set', 1, 2 }, { 'absu_calc_pitch_fail', 'set', 1, 2 } },
                { 'absu_panel', 1, 1, { 'absu_calc_roll_fail', 'set', 1, 2 }, { 'absu_calc_pitch_fail', 'set', 1, 2 } } },  -- STU II
  R_r01_c02 = { { 'absu_mode', 1, 1, { 'absu_calc_roll_fail', 'set', 1, 2 }, { 'absu_calc_pitch_fail', 'set', 1, 2 } },
                { 'absu_controls', 1, 1, { 'absu_calc_roll_fail', 'set', 1, 2 }, { 'absu_calc_pitch_fail', 'set', 1, 2 } },
                { 'absu_panel', 1, 1, { 'absu_calc_roll_fail', 'set', 1, 2 }, { 'absu_calc_pitch_fail', 'set', 1, 2 } } },  -- STU III
  -- Go-around computer: channel I / II on each panel; lost with both channels
  L_r02_c12 = { { 'absu_mode', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'I' },
                { 'absu_controls', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'I' },
                { 'absu_panel', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'I' } },
  R_r01_c07 = { { 'absu_mode', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'I' },
                { 'absu_controls', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'I' },
                { 'absu_panel', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'I' } },
  L_r02_c13 = { { 'absu_mode', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'II' },
                { 'absu_controls', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'II' },
                { 'absu_panel', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'II' } },
  R_r01_c08 = { { 'absu_mode', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'II' },
                { 'absu_controls', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'II' },
                { 'absu_panel', 1, 1, { 'absu_calc_toga_fail', 'set', 1, 2 }, ch = 'II' } },
  -- Autothrottle: Felis has one failure per channel
  L_r02_c14 = { { 'absu_at', 1, 1, { 'absu_at1_fail', 'set', 1 } },
                { 'absu_panel', 1, 1, { 'absu_at1_fail', 'set', 1 } } },  -- autothrottle I
  R_r01_c09 = { { 'absu_at', 1, 1, { 'absu_at2_fail', 'set', 1 } },
                { 'absu_panel', 1, 1, { 'absu_at2_fail', 'set', 1 } } },  -- autothrottle II
  -- Batch 4a: engines, start, APU, remaining fuel and fire protection Start system (start_logic.lua, apu_logic.lua); panel components are not gated to avoid switch click sounds
  R_r03_c02 = { { 'start_logic', 1, 1, 'starter_switch' } },  -- engine ground start
  L_r03_c01 = { { 'start_logic', 1, 1, 'flight_start_1' } },  -- engine 1 in-flight start
  R_r03_c03 = { { 'start_logic', 1, 1, 'flight_start_2' } },  -- engine 2 in-flight start
  R_r04_c03 = { { 'start_logic', 1, 1, 'flight_start_3' } },  -- engine 3 in-flight start
  R_r04_c02 = { { 'apu_logic', 1, 1, 'apu_start_bus' } },  -- APU start
  -- Engine monitoring instruments: two redundant channels per engine (tachometers remain self-powered)
  L_r03_c02 = { { 'engine_gauges', 1, 1, { 'gauges_on_1', 'set', 0, 2 }, { 'sim_egt_1', 'set', 0, 2 } } },  -- eng 1 instr I
  L_r03_c03 = { { 'engine_gauges', 1, 1, { 'gauges_on_1', 'set', 0, 2 }, { 'sim_egt_1', 'set', 0, 2 } } },  -- eng 1 instr II
  R_r03_c06 = { { 'engine_gauges', 1, 1, { 'gauges_on_2', 'set', 0, 2 }, { 'sim_egt_2', 'set', 0, 2 } } },  -- eng 2 instr I
  R_r03_c07 = { { 'engine_gauges', 1, 1, { 'gauges_on_2', 'set', 0, 2 }, { 'sim_egt_2', 'set', 0, 2 } } },  -- eng 2 instr II
  R_r04_c06 = { { 'engine_gauges', 1, 1, { 'gauges_on_3', 'set', 0, 2 }, { 'sim_egt_3', 'set', 0, 2 } } },  -- eng 3 instr I
  R_r04_c07 = { { 'engine_gauges', 1, 1, { 'gauges_on_3', 'set', 0, 2 }, { 'sim_egt_3', 'set', 0, 2 } } },  -- eng 3 instr II
  -- EMI-3 fuel/oil pressure and oil temperature indicators
  L_r03_c04 = { { 'engine_gauges', 1, 1, 'fuel_p_1', 'oil_p_1', { 'oil_t_1', 'set', -50 } } },  -- EMI-3 eng 1
  R_r03_c05 = { { 'engine_gauges', 1, 1, 'fuel_p_2', 'oil_p_2', { 'oil_t_2', 'set', -50 } } },  -- EMI-3 eng 2
  R_r04_c05 = { { 'engine_gauges', 1, 1, 'fuel_p_3', 'oil_p_3', { 'oil_t_3', 'set', -50 } } },  -- EMI-3 eng 3
  -- Oil chip detectors and engine fault warning annunciators
  L_r03_c05 = { { 'engines_panel', 1, 1, 'chip_detect1' } },  -- oil chips eng 1
  R_r03_c04 = { { 'engines_panel', 1, 1, 'chip_detect2' } },  -- oil chips eng 2
  R_r04_c04 = { { 'engines_panel', 1, 1, 'chip_detect3' } },  -- oil chips eng 3
  L_r03_c06 = { { 'engines_panel', 1, 1, { 'fp_eng_fail_1', 'out' } } },  -- eng 1 fault warning
  R_r10_c06 = { { 'engines_panel', 1, 1, { 'fp_eng_fail_2', 'out' } } },  -- eng 2 fault warning
  R_r10_c07 = { { 'engines_panel', 1, 1, { 'fp_eng_fail_3', 'out' } } },  -- eng 3 fault warning
  L_r03_c07 = { { 'fuel_engines', 1, 1, { 'fire_valve_1', 'set', 0.5 } } },  -- fire shutoff valve eng 1
  R_r03_c09 = { { 'fuel_engines', 1, 1, { 'fire_valve_2', 'set', 0.5 } } },  -- fire shutoff valve eng 2
  R_r03_c10 = { { 'fuel_engines', 1, 1, { 'fire_valve_3', 'set', 0.5 } } },  -- fire shutoff valve eng 3
  -- Remaining fuel quantity meters, flowmeter SIRT-1, levelling, transfer and annunciators
  R_r02_c16 = { { 'fuel_panel', 1, 1, { 'fuel_meter_4_fail', 'set', 1 }, { 'fuel_meter_2l_fail', 'set', 1 },
                  { 'fuel_meter_3l_fail', 'set', 1 } } },  -- fuel meter aux tanks 4, 2L, 3L
  R_r02_c17 = { { 'fuel_panel', 1, 1, { 'fuel_meter_1_fail', 'set', 1 }, { 'fuel_meter_2r_fail', 'set', 1 },
                  { 'fuel_meter_3r_fail', 'set', 1 }, { 'fuel_meter_summ_fail', 'set', 1 } } },  -- fuel meter main 1, 2R, 3R, sum
  R_r03_c14 = { { 'engine_gauges', 1, 1, { 'fuel_flowmeter_1_fail', 'set', 1 }, { 'fuel_flowmeter_2_fail', 'set', 1 },
                  { 'fuel_flowmeter_3_fail', 'set', 1 } },
                { 'fuel_panel', 1, 1, { 'fuel_flowmeter_1_fail', 'set', 1 }, { 'fuel_flowmeter_2_fail', 'set', 1 },
                  { 'fuel_flowmeter_3_fail', 'set', 1 } } },  -- fuel flowmeter SIRT-1
  R_r03_c08 = { { 'fuel_pumps', 1, 1, 'fuel_level' },
                { 'fuel_panel', 1, 1, { 'fuel_level_fail', 'set', 1 } } },  -- fuel levelling automat
  R_r04_c10 = { { 'fuel_pumps', 1, 1, 'fuel_flow_mode' } },  -- fuel auto / manual mode
  R_r03_c13 = { { 'fuel_tanks', 1, 1, { 'fuel_porc_fail', 'set', 1 }, 'fuel_porc', 'fuel_trans' } },  -- tank 1 transfer valves
  R_r03_c11 = { { 'engines_panel', 1, 1, { 'fuel_tank1_used', 'out' } } },  -- tank 1 consumption lamp
  R_r10_c03 = { { 'engines_panel', 1, 1, { 'fuel_2500', 'out' }, { 'speaker_fuel', 'out' } },
                { 'misc_lamps', 1, 1, { 'fuel_less_2500', 'out' } } },  -- 2500 kg low fuel warning
  L_r03_c14 = { { 'fuel_panel', 1, 1, { 'fuel_pump_1', 'out' }, { 'fuel_pump_3', 'out' }, { 'fuel_pump_left_5', 'out' },
                  { 'fuel_pump_left_6', 'out' }, { 'fuel_pump_left_7', 'out' }, { 'fuel_pump_left_8', 'out' },
                  { 'fuel_pump_left_9', 'out' }, { 'fuel_pump_10', 'out' } } },  -- fuel pump annunciators left
  R_r04_c16 = { { 'fuel_panel', 1, 1, { 'fuel_pump_2', 'out' }, { 'fuel_pump_4', 'out' }, { 'fuel_pump_right_5', 'out' },
                  { 'fuel_pump_right_6', 'out' }, { 'fuel_pump_right_7', 'out' }, { 'fuel_pump_right_8', 'out' },
                  { 'fuel_pump_right_9', 'out' }, { 'fuel_pump_11', 'out' } } },  -- fuel pump annunciators right
  L_r09_c04 = { { 'fire_logic', 1, 1, { 'fire_main_switch', 'set', 0, 2 } } },  -- fire control ch 1
  R_r02_c10 = { { 'fire_logic', 1, 1, { 'fire_main_switch', 'set', 0, 2 } } },  -- fire control ch 2
  L_r09_c05 = { { 'fire_logic', 1, 1, { 'ext_used_1', 'set', 1, 2 } } },  -- fire shot 1 ch 1
  R_r02_c13 = { { 'fire_logic', 1, 1, { 'ext_used_1', 'set', 1, 2 } } },  -- fire shot 1 ch 2
  L_r09_c06 = { { 'fire_logic', 1, 1, 'fire_ext_2' } },  -- fire shot 2
  R_r02_c14 = { { 'fire_logic', 1, 1, 'fire_ext_3' } },  -- fire shot 3
  R_r04_c08 = { { 'fire_logic', 1, 1, 'neutral_gas' } },  -- neutral gas
  R_r02_c11 = { { 'fire_panel', 1, 1, 'ext_test' } },  -- fire squib circuit test
  R_r02_c12 = { { 'fire_logic', 1, 1, { 'fire_detected', 'out' }, { 'fire_siren', 'out' } } },  -- fire activation alarm
  R_r02_c15 = { { 'fire_logic', 1, 1, 'smoke_test' },
                { 'fire_panel', 1, 1, { 'smoke_1', 'out' }, { 'smoke_2', 'out' }, { 'smoke_zone2_left', 'out' },
                  { 'smoke_zone2_right', 'out' }, { 'smoke_zone3', 'out' }, { 'smoke_zone4', 'out' },
                  { 'smoke_zone5_left', 'out' }, { 'smoke_zone5_right', 'out' }, { 'smoke_zone6', 'out' } } },  -- smoke detectors
  -- Batch 4b: anti-ice, air-conditioning / pressurization, landing gear, controls lamps and leaf systems Anti-ice and heating (antiice_logic.lua, antiice_panel.lua, svs.lua)
  L_r05_c02 = { { 'antiice_logic', 1, 1, { 'window_heat_fail_1', 'set', 1 } } },  -- windshield heat left
  L_r05_c03 = { { 'antiice_logic', 1, 1, { 'window_heat_fail_2', 'set', 1 } } },  -- windshield heat front
  R_r06_c04 = { { 'antiice_logic', 1, 1, { 'window_heat_fail_3', 'set', 1 } } },  -- windshield heat right
  L_r06_c12 = { { 'antiice_logic', 1, 1, { 'rel_ice_pitot_heat1', 'set', 6 } },
                { 'antiice_panel', 1, 1, { 'rel_ice_pitot_heat1', 'set', 6 } } },  -- PPD pitot heat captain
  R_r06_c06 = { { 'antiice_logic', 1, 1, { 'rel_ice_pitot_heat2', 'set', 6 } },
                { 'antiice_panel', 1, 1, { 'rel_ice_pitot_heat2', 'set', 6 } } },  -- PPD pitot heat FO / FE
  L_r06_c13 = { { 'antiice_logic', 1, 1, { 'ppd_3_heat_fail', 'set', 1 } },
                { 'antiice_panel', 1, 1, { 'ppd_3_heat_fail', 'set', 1 } } },  -- PPD pitot heat ABSU
  L_r07_c04 = { { 'antiice_logic', 1, 1, { 'rel_ice_inlet_heat1', 'set', 6 } } },  -- VNA inlet heat eng 1
  R_r03_c01 = { { 'antiice_logic', 1, 1, { 'rel_ice_inlet_heat2', 'set', 6 } } },  -- VNA inlet heat eng 2
  R_r04_c01 = { { 'antiice_logic', 1, 1, { 'rel_ice_inlet_heat3', 'set', 6 } } },  -- VNA inlet heat eng 3
  L_r07_c05 = { { 'antiice_logic', 1, 1, { 'rel_ice_surf_heat', 'set', 6, 2 }, { 'antiice_wing', 'set', 0, 2 } } },  -- wing/stab anti-ice L
  R_r06_c03 = { { 'antiice_logic', 1, 1, { 'rel_ice_surf_heat', 'set', 6, 2 }, { 'antiice_wing', 'set', 0, 2 } } },  -- wing/stab anti-ice R
  R_r06_c02 = { { 'antiice_logic', 1, 1, { 'rel_ice_surf_heat2', 'set', 6 } } },  -- slats anti-ice
  R_r05_c09 = { { 'antiice_logic', 1, 1, 'soi21_on' } },  -- SO-121 ice detector power
  R_r06_c01 = { { 'antiice_panel', 1, 1, { 'soi_work', 'out' }, { 'soi_ice_detected', 'out' } } },  -- SO-121 ice detector lamps
  L_r06_c01 = { { 'svs', 1, 1, 'svs_heat' } },  -- SVS heater
  -- Air-conditioning and pressurization (kskv_bleed.lua, kskv_cond.lua, kskv_sard.lua, kskv_panel.lua)
  L_r07_c01 = { { 'kskv_bleed', 1, 1, 'air_valve_left' } },  -- left duct pressurization valve
  R_r06_c09 = { { 'kskv_bleed', 1, 1, 'air_valve_right' } },  -- right duct pressurization valve
  L_r07_c02 = { { 'kskv_bleed', 1, 1, { 'eng_valve_1', 'set', 0.5 } } },  -- bleed valve eng 1 (hold pos)
  L_r07_c03 = { { 'kskv_bleed', 1, 1, { 'eng_valve_2', 'set', 0.5 } } },  -- bleed valve eng 2 (hold pos)
  R_r06_c08 = { { 'kskv_bleed', 1, 1, { 'eng_valve_3', 'set', 0.5 } } },  -- bleed valve eng 3 (hold pos)
  L_r07_c06 = { { 'kskv_bleed', 1, 1, { 'psvp_fail_left', 'set', 1 } } },  -- PSVP left
  R_r07_c02 = { { 'kskv_bleed', 1, 1, { 'psvp_fail_right', 'set', 1 } } },  -- PSVP right
  L_r07_c08 = { { 'kskv_cond', 1, 1, 'cockpit_mode_set' } },  -- RTA cockpit temp regulator
  L_r07_c09 = { { 'kskv_cond', 1, 1, 'left_sys_mode_set' } },  -- RTA left duct temp regulator
  R_r06_c12 = { { 'kskv_cond', 1, 1, 'right_sys_mode_set' } },  -- RTA right duct temp regulator
  R_r06_c13 = { { 'kskv_cond', 1, 1, 'cabin1_mode_set' } },  -- cabin 1 temp regulator
  R_r06_c14 = { { 'kskv_cond', 1, 1, 'cabin2_mode_set' } },  -- cabin 2 temp regulator
  R_r06_c11 = { { 'kskv_cond', 1, 1, 'skv_faster_work' } },  -- accelerated heating / cooling
  R_r07_c08 = { { 'kskv_cond', 1, 1, 'door_heat' } },  -- door heating
  R_r06_c10 = { { 'kskv_panel', 1, 1, { 'skv_overheat', 'out' } } },  -- air-cond overheat lamp
  R_r06_c15 = { { 'kskv_sard', 1, 1, { 'sard_valve_fail', 'set', 1 } } },  -- SARD pressure regulation
  R_r06_c16 = { { 'kskv_sard', 1, 1, 'emerg_decompress' } },  -- emergency depressurization
  R_r07_c03 = { { 'kskv_sard', 1, 1, 'sard_disable' } },  -- outflow valve shutoff
  R_r08_c07 = { { 'kskv_panel', 1, 1, { 'srd_low_press', 'out' }, { 'srd_overpress', 'out' },
                  { 'cockpit_p_low', 'out' }, { 'main_pressure', 'out' } } },  -- cabin pressure drop warning
  R_r07_c05 = { { 'kskv_panel', 1, 1, { 'cockpit_temp', 'set', -65 }, { 'cabin_1_temp', 'set', -65 },
                  { 'cabin_2_temp', 'set', -65 }, { 'door_heat_tube_t', 'set', -75 }, { 'cockpit_tube_t', 'set', -75 },
                  { 'cabin1_tube_t', 'set', -75 }, { 'cabin2_tube_t', 'set', -75 }, { 'cold_tube1_t', 'set', -75 },
                  { 'cold_tube2_t', 'set', -75 } } },  -- TUE-48 cabin/duct thermometers
  -- Landing gear, steering, brake cooling fans, squat switches and flight-control warning lamps
  L_r06_c07 = { { 'landing_gears', 1, 1, 'bus27_volt_left' } },  -- landing gear normal (1HS)
  R_r08_c01 = { { 'landing_gears', 1, 1, 'bus27_volt_right' } },  -- landing gear emergency (3HS)
  R_r08_c02 = { { 'controls_panel', 1, 1, { 'gears_red_left', 'out' }, { 'gears_red_front', 'out' },
                  { 'gears_red_right', 'out' }, { 'gears_green_left', 'out' }, { 'gears_green_front', 'out' },
                  { 'gears_green_right', 'out' }, { 'gears_not_ext', 'out' }, { 'main_gear_flaps', 'out' } } },  -- gear lamps main
  L_r07_c07 = { { 'controls_panel', 1, 1, { 'gears_red_left_eng', 'out' }, { 'gears_red_front_eng', 'out' },
                  { 'gears_red_right_eng', 'out' }, { 'gears_green_left_eng', 'out' }, { 'gears_green_front_eng', 'out' },
                  { 'gears_green_right_eng', 'out' } } },  -- gear lamps auxiliary
  L_r06_c08 = { { 'nosewheel', 1, 1, 'gs_press_2' },
                { 'door_panel', 1, 1, 'nosewheel_turn_enable' } },  -- nosewheel steering control
  L_r05_c12 = { { 'brake_system', 1, 1, { 'gear_vent_set', 'scale', 0.5 } },
                { 'apu_panel', 1, 1, { 'gear_vent_set', 'set', 0, 2 } } },  -- landing gear brake fan L
  R_r08_c03 = { { 'brake_system', 1, 1, { 'gear_vent_set', 'scale', 0.5 } },
                { 'apu_panel', 1, 1, { 'gear_vent_set', 'set', 0, 2 } } },  -- landing gear brake fan R
  L_r08_c13 = { { 'misc_lamps', 1, 1, 'gear2_deflect' },
                { 'antiice_logic', 1, 1, 'deflection_mtr_2' } },  -- left main gear squat switch
  R_r10_c10 = { { 'misc_lamps', 1, 1, 'gear3_deflect' },
                { 'antiice_logic', 1, 1, 'deflection_mtr_3' } },  -- right main gear squat switch
  L_r01_c03 = { { 'controls_panel', 1, 1, { 'slats_extended', 'out' }, { 'slats_unsync', 'out' } } },  -- slats warning lamps
  L_r01_c07 = { { 'controls_panel', 1, 1, { 'spoilers_inn_left', 'out' }, { 'spoilers_inn_right', 'out' } } },  -- inner spoilers lamps
  L_r01_c09 = { { 'controls_panel', 1, 1, { 'spoilers_mid_left', 'out' }, { 'spoilers_mid_right', 'out' } } },  -- mid spoilers lamps
  -- Leaf systems, lighting controls, warnings, water panel and lamp-test circuits
  L_r05_c01 = { { 'ext_anim', 1, 1, 'bus27_volt_left', 'bus115_1_volt' } },  -- captain windshield wiper
  R_r06_c05 = { { 'ext_anim', 1, 1, 'bus27_volt_right', 'bus115_3_volt' } },  -- FO windshield wiper
  L_r05_c05 = { { 'ext_lights', 1, 1, 'landing_ext_set_L' } },  -- left landing light control
  R_r09_c07 = { { 'ext_lights', 1, 1, 'landing_ext_set_R' } },  -- right landing light control
  R_r09_c17 = { { 'cockpit_lights', 1, 1, 'sign_belts', 'sign_nosmoke' } },  -- cabin seatbelt / no-smoke signs
  L_r06_c11 = { { 'eup53', 1, 1, 'bus27_volt' } },  -- EUP-53 turn indicator
  L_r06_c14 = { { 'misc_lamps', 1, 1, { 'speaker_speed', 'out' }, { 'speed_high', 'out' } } },  -- overspeed warning
  L_r06_c09 = { { 'taws_panel', 1, 1, { 'pull_up_lamp', 'out' }, { 'check_alt_left_lamp', 'out' },
                  { 'check_alt_right_lamp', 'out' }, { 'warning_terrain_lamp', 'out' },
                  { 'gs_low_lamp', 'out' }, { 'srpbz_fail_lamp', 'out' } } },  -- TAWS danger annunciators
  L_r06_c16 = { { 'nvu_panel', 1, 1, { 'nvu_fail_lit', 'out' }, { 'nvu_vor_automat', 'out' },
                  { 'correct_on_lit', 'out' }, { 'change_ch_o', 'out' } } },  -- NVU warning annunciators
  R_r07_c01 = { { 'vent', 1, 1, 'bus27_volt_left', 'bus27_volt_right' } },  -- cockpit fans
  R_r07_c04 = { { 'water_panel', 1, 1, { 'tail_temp_high', 'out' } } },  -- tail compartment overheat lamp
  R_r07_c06 = { { 'termo', 1, 1, 'bus27_volt_right' }, { 'engine_gauges', 1, 1, 'thermo' } },  -- TV-1 fuel / TNV-1 OAT thermo
  R_r07_c16 = { { 'msrp_logic', 1, 1, 'msrp_main_switch' } },  -- MSRP flight recorder control
  R_r08_c06 = { { 'cabin_sounds', 1, 1, { 'main_alarm_fail', 'set', 1 }, { 'speaker_alarm_fail', 'set', 1 } } },  -- audio warnings
  R_r08_c12 = { { 'rsbn_logic', 1, 1, 'bus27_volt_left', 'bus115_1_volt' },
                { 'rsbn_panel', 1, 1, 'bus27_volt_left', 'bus27_volt_right' } },  -- RSBN N2
  L_r08_c09 = { { 'course_mp', 1, 2, { 'nav_to_lit', 'out' }, { 'nav_from_lit', 'out' } },
                { 'mrp', 1, 1, 'bus27_volt_left' },
                { 'misc_lamps', 1, 1, { 'no_reserve_c', 'out', 0, 2 }, { 'no_reserve_g', 'out', 0, 2 } } },  -- Kurs-MP / MRP signal L
  R_r08_c16 = { { 'course_mp', 2, 2, { 'nav_to_lit', 'out' }, { 'nav_from_lit', 'out' } },
                { 'misc_lamps', 1, 1, { 'no_reserve_c', 'out', 0, 2 }, { 'no_reserve_g', 'out', 0, 2 } } },  -- Kurs-MP signal N2
  R_r09_c09 = { { 'door_panel', 1, 1, { 'other_hatches', 'out' }, { 'left_front_pax_door', 'out' },
                  { 'left_mid_pax_door', 'out' }, { 'right_mid_pax_door', 'out' },
                  { 'cargo_front_door', 'out' }, { 'cargo_back_door', 'out' } } },  -- door & hatch lock lamps
  R_r09_c15 = { { 'water_panel', 1, 1, { 'water_level_1', 'out' }, { 'water_level_12', 'out' },
                  { 'water_level_14', 'out' }, { 'water_level_0', 'out' } } },  -- SUZ-2 water level indicator
  R_r09_c16 = { { 'water_panel', 1, 1, { 'water_pressure', 'out' } } },  -- ETsN-89 water pump pressure
  R_r10_c09 = { { 'water_panel', 1, 1, { 'lavatory_heat_lamp', 'out' }, { 'galley_heat_lamp', 'out' } } },  -- drain mast heaters
  R_r10_c01 = { { 'vbe_altimeter', 2, 2, 'bus27_volt', 'bus115_volt' } },  -- VBE N2 altimeter
  R_r09_c13 = { { 'controls_panel', 1, 1, 'lamp_test' }, { 'misc_lamps', 1, 1, 'lamp_test' },
                { 'absu_panel', 1, 1, 'lamp_test' }, { 'bkk', 1, 1, 'test_lamps' },
                { 'diss_panel', 1, 1, 'test_lamps' }, { 'nvu_panel', 1, 1, 'test_lamps' },
                { 'course_mp', 1, 2, 'test_lamps' }, { 'course_mp', 2, 2, 'test_lamps' },
                { 'mrp', 1, 1, 'lamp_test' }, { 'rsbn_panel', 1, 1, 'test_lamps' },
                { 'taws_panel', 1, 1, 'test_lamps' }, { 'tks_panel', 1, 1, 'lamp_test' },
                { 'uap14', 1, 1, 'lamp_test' }, { 'fire_panel', 1, 1, 'lamp_test_front' },
                { 'hydro_panel', 1, 1, 'lamp_test_front' }, { 'kskv_panel', 1, 1, 'lamp_test_front' },
                { 'engines_panel', 1, 1, 'lamp_test_fwd' }, { 'door_panel', 1, 1, 'test_lamps' } },  -- pilot lamp test circuit
  R_r09_c14 = { { 'apu_panel', 1, 1, 'test_lamps' }, { 'electric_panel', 1, 1, 'test_lamps' },
                { 'engines_panel', 1, 1, 'test_lamps' }, { 'fire_panel', 1, 1, 'lamp_test', 'lamp_test_2' },
                { 'fuel_panel', 1, 1, 'test_lamps' }, { 'hydro_panel', 1, 1, 'lamp_test_hydro' },
                { 'kskv_panel', 1, 1, 'lamp_test_srd' }, { 'water_panel', 1, 1, 'lamp_test_eng_up_1', 'lamp_test_eng_up_2' },
                { 'controls_panel', 1, 1, 'lamp_test_eng' }, { 'absu_panel', 1, 1, 'lamp_test_eng' },
                { 'msrp_panel', 1, 1, 'lamp_test_msrp' } },  -- FE lamp test circuit
  -- Batch 4c: hydraulics and TKS compass system Hydraulics (hydro_logic.lua, hydro_panel.lua, flight_controls.lua) Boosters hold their last state when 27V control power is lost
  L_r01_c12 = { { 'flight_controls', 1, 1, { 'buster_on_1', 'latch' } },
                { 'hydro_logic', 1, 1, { 'buster_on_1', 'latch' } } },  -- HS1 booster control
  L_r01_c13 = { { 'flight_controls', 1, 1, { 'buster_on_2', 'latch' } },
                { 'hydro_logic', 1, 1, { 'buster_on_2', 'latch' } } },  -- HS2 booster control
  R_r01_c15 = { { 'flight_controls', 1, 1, { 'buster_on_3', 'latch' } },
                { 'hydro_logic', 1, 1, { 'buster_on_3', 'latch' } } },  -- HS3 booster control
  L_r01_c14 = { { 'hydro_logic', 1, 1, { 'hydro_elec_fail_2', 'set', 1 } } },  -- HS2 electric pump station
  R_r01_c14 = { { 'hydro_logic', 1, 1, { 'hydro_elec_fail_3', 'set', 1 } } },  -- HS3 electric pump station
  L_r01_c15 = { { 'hydro_logic', 1, 1, 'connect2to1' } },  -- HS2 to HS1 cross-feed
  L_r01_c16 = { { 'hydro_logic', 1, 1, 'accum_fill' } },  -- emergency brake accumulator charge
  L_r01_c17 = { { 'hydro_panel', 1, 1, 'gs_qty_12_show' } },  -- HS1/HS2 fluid level gauge
  R_r01_c16 = { { 'hydro_panel', 1, 1, 'gs_qty_3_show' } },  -- HS3 fluid level gauge
  -- TKS compass system (gyro.lua, km5.lua, bgmk.lua, ush3.lua, tks_panel.lua, pnp.lua)
  L_r06_c04 = { { 'gyro', 1, 1, 'tks_on_1' }, { 'km5', 1, 2, 'bus27_volt', 'bus36_volt' },
                { 'bgmk', 1, 1, { 'fail1', 'set', 1 } }, { 'pnp', 1, 2, 'tks_on' } },  -- TKS power ch 1 (left)
  R_r07_c09 = { { 'gyro', 1, 1, 'tks_on_2' }, { 'km5', 2, 2, 'bus27_volt', 'bus36_volt' },
                { 'bgmk', 1, 1, { 'fail2', 'set', 1 } }, { 'pnp', 2, 2, 'tks_on' } },  -- TKS power ch 2 (right)
  L_r06_c05 = { { 'tks_panel', 1, 1, { 'tks_main_fail', 'out' }, { 'tks_contr_fail', 'out' },
                  { 'ga_main_fail', 'out' }, { 'ga_reserve_fail', 'out' } } },  -- TKS warning lamps
  L_r06_c06 = { { 'gyro', 1, 1, 'tks_heat' } },  -- TKS gyro heater
  R_r07_c10 = { { 'ush3', 1, 1, 'bus27_volt_right' }, { 'gyro', 1, 1, 'tks_corrr_button' },
                { 'bgmk', 1, 1, 'tks_corrr_button' } },  -- TKS scheme / USH-3 & alignment
  -- Batch 4d: electrical system (generators_logic.lua, gpu_logic.lua, bus27_logic.lua, bus36_logic.lua, electric_panel.lua) Generators and GPU
  L_r04_c11 = { { 'generators_logic', 1, 1, { 'sim_gen1_fail', 'set', 6 } } },  -- generator N1
  R_r05_c10 = { { 'generators_logic', 1, 1, { 'sim_gen2_fail', 'set', 6 } } },  -- generator N2
  R_r05_c11 = { { 'generators_logic', 1, 1, { 'sim_gen3_fail', 'set', 6 } } },  -- generator N3
  R_r07_c15 = { { 'generators_logic', 1, 1, { 'apu_gen_fail', 'set', 1 } } },  -- APU generator
  R_r07_c14 = { { 'gpu_logic', 1, 1, 'gpu_on' } },  -- GPU external power
  L_r04_c07 = { { 'bus27_logic', 1, 1, { 'vu1_fail', 'set', 1 } } },
  R_r05_c04 = { { 'bus27_logic', 1, 1, { 'vu1_fail', 'set', 1 } } },
  L_r04_c10 = { { 'bus27_logic', 1, 1, { 'vu2_fail', 'set', 1 } } },
  R_r05_c03 = { { 'bus27_logic', 1, 1, { 'vu2_fail', 'set', 1 } } },
  L_r04_c08 = { { 'bus27_logic', 1, 1, { 'vu3_fail', 'set', 1 } } },
  R_r05_c01 = { { 'bus27_logic', 1, 1, { 'vu3_fail', 'set', 1 } } },  -- reserve VU to right bus
  L_r04_c09 = { { 'electric_panel', 1, 1, { 'vu_on_1', 'out' } } },  -- reserve VU left lamp
  R_r05_c02 = { { 'electric_panel', 1, 1, { 'vu_on_2', 'out' } } },  -- reserve VU right lamp
  -- PTS-250 36V inverters
  L_r04_c02 = { { 'bus36_logic', 1, 1, { 'pts250_2_fail', 'set', 1 } } },  -- PTS-250 N2 control
  L_r04_c03 = { { 'bus36_logic', 1, 1, { 'pts250_2_fail', 'set', 1 } } },  -- PTS-250 N2 power
  R_r05_c07 = { { 'bus36_logic', 1, 1, { 'pts250_1_fail', 'set', 1 } } },
  R_r05_c08 = { { 'bus36_logic', 1, 1, { 'pts250_1_fail', 'set', 1 } } },
  R_r05_c13 = { { 'bus36_logic', 1, 1, 'pts250_mode' } },  -- manual PTS-250 N2 engage
  -- POS-125 emergency 115V inverter
  L_r04_c05 = { { 'engine_gauges', 1, 1, 'emerg_inv115' },
                { 'electric_panel', 1, 1, { 'inv115_fail', 'set', 1 } } },  -- POS-125 control
  L_r04_c06 = { { 'engine_gauges', 1, 1, 'emerg_inv115' },
                { 'electric_panel', 1, 1, { 'inv115_fail', 'set', 1 } } },  -- POS-125 power
  -- Bus ties, 36V transfer and BKN-115 warning annunciators
  L_r04_c15 = { { 'bus27_logic', 1, 1, 'bus27_connect' } },
  R_r05_c06 = { { 'bus27_logic', 1, 1, 'bus27_connect' } },
  R_r05_c14 = { { 'bus36_logic', 1, 1, 'bus36_tr_left_to_right', 'bus36_tr_right_to_left' } },  -- manual 36V transfer
  R_r07_c13 = { { 'electric_panel', 1, 1, { 'bus_npk_1', 'out' }, { 'bus_npk_2', 'out' },
                  { 'gen_fail_1', 'out' }, { 'gen_fail_2', 'out' }, { 'gen_fail_3', 'out' } } },  -- BKN-115 voltage warning lamps
  L_azr_c01 = { { 'bus27_logic', 1, 1, 'bat1_on' }, { 'battery_logic', 1, 4, 'bat_on_bus' } },  -- RK-27V left: bat 1
  L_azr_c02 = { { 'bus27_logic', 1, 1, 'bat3_on' }, { 'battery_logic', 3, 4, 'bat_on_bus' } },  -- RK-27V left: bat 3
  L_azr_c03 = { { 'bus27_logic', 1, 1, { 'bus27_volt_left', 'out', 0, 2 },
                  { 'bus27_source_left', 'out', 0, 2 } } },  -- RK-27V left: 27V feeder I
  L_azr_c04 = { { 'bus27_logic', 1, 1, { 'bus27_volt_left', 'out', 0, 2 },
                  { 'bus27_source_left', 'out', 0, 2 } } },  -- RK-27V left: 27V feeder II
  -- RK-27V aft-right (AZR-60 x4): batteries 2 & 4 (right bus) + dual parallel 60A right 27V main distribution feeders
  R_azr_c01 = { { 'bus27_logic', 1, 1, 'bat2_on' }, { 'battery_logic', 2, 4, 'bat_on_bus' } },  -- RK-27V aft-right: bat 2
  R_azr_c02 = { { 'bus27_logic', 1, 1, 'bat4_on' }, { 'battery_logic', 4, 4, 'bat_on_bus' } },  -- RK-27V aft-right: bat 4
  R_azr_c03 = { { 'bus27_logic', 1, 1, { 'bus27_volt_right', 'out', 0, 2 },
                  { 'bus27_source_right', 'out', 0, 2 } } },  -- RK-27V aft-right: 27V feeder I
  R_azr_c04 = { { 'bus27_logic', 1, 1, { 'bus27_volt_right', 'out', 0, 2 },
                  { 'bus27_source_right', 'out', 0, 2 } } },  -- RK-27V aft-right: 27V feeder II
  -- Lighting electrical panel (ELEKTROSHCHITOK OSVESHCHENIYA x4): remaining cockpit/overhead/AZS/cabin circuits
  R_lgt_c01 = { { 'cockpit_lights', 1, 1, 'mid_left_panel_int_set', 'left_panel_int_set',
                  'right_panel_int_set', 'mid_right_panel_int_set' } },  -- instrument integral backlights
  R_lgt_c02 = { { 'cockpit_lights', 1, 1, 'front_panel_flood_set', 'ovhd_front_panel_flood_set',
                  'ovhd_back_panel_flood_set', 'ovhd_panel_int_set' } },  -- front & overhead floods + ovhd int
  R_lgt_c03 = { { 'cockpit_lights', 1, 1, 'cabinl_flood_set', 'azs_panel_flood_set' } },  -- cockpit dome & AZS panel flood
  R_lgt_c04 = { { 'cockpit_lights', 1, 1, 'percent_lights_on',
                  { 'seats_leters_lamp', 'out' }, { 'toilet_busy_lamp', 'out' } } },  -- cabin lights & seat/lav signs
  -- Remaining safe auxiliaries: TCAS Mode-S transponder output/mode & right landing light control
  L_r09_c02 = { { 'tcas_logic', 1, 1, { 'xpdr_mode', 'out' }, { 'mode_set', 'out' } } },  -- TCAS transponder
  R_r08_c08 = { { 'ext_lights', 1, 1, 'landing_ext_set_R' } },  -- right landing light control
}
local POLL = 0.2  -- seconds between reads of the breaker variables
local SHARE = { 'bus27_volt_left', 'bus27_volt_right' }  -- the buses a 'share' property is fed from
local CLICK = 'TU_EFB_SW_METAL'  -- voice_manifest.lua cockpitClicks: Felis' metal switch sound
return function(R)
  local S = R.S
  local open, ids, skipped = {}, {}, {}
  local nProps = 0
  -- every component by name, in tree order (a parent's `components` list is in source order)
  local byName, seen = {}, {}
  local function walk(c)
    if type(c) ~= 'table' or seen[c] then return end
    seen[c] = true
    local name = rawget(c, 'name')
    if type(name) == 'string' then
      local l = byName[name]
      if not l then l = {}; byName[name] = l end
      l[#l + 1] = c
    end
    local kids = rawget(c, 'components')
    if type(kids) == 'table' then for i = 1, #kids do walk(kids[i]) end end
  end
  walk(S.root)
  -- one target per gated property: the component, the property name, Felis' own property object and the stand-in.
  local targets, byKey = {}, {}
  local function spec(p) if type(p) == 'table' then return p[1], p[2], p[3], p[4] or 1, p[5] end return p, 'set', 0, 1 end
  local function addTarget(c, comp, n, p, id, ch)
    local prop, mode, k, need, by = spec(p)
    local t = byKey[c] and byKey[c][prop]
    if not t then
      local orig = rawget(c, prop)
      t = { c = c, comp = comp, n = n, prop = prop, orig = orig, mode = mode, k = k, need = need, by = by, ids = {}, nOpen = 0,
            busOf = {}, chOf = {}, active = false }
      local rd
      if mode == 'set' then rd = function() return k end
      elseif mode == 'share' then
        rd = function()
          local v, total, cut = get(orig), 0, 0
          for i = 1, #SHARE do total = total + get(rawget(c, SHARE[i])) end
          if total <= 0 then return v end
          for i = 1, #t.ids do
            if open[t.ids[i]] then cut = cut + get(rawget(c, t.busOf[t.ids[i]])) end
          end
          local f = (total - cut) / total
          if f < 0 then f = 0 end
          return v * f
        end
      elseif mode == 'add' then rd = function() return get(orig) + k * t.nOpen end
      elseif mode == 'scale' then rd = function() local f = 1 - k * t.nOpen; if f < 0 then f = 0 end return get(orig) * f end
      elseif mode == 'latch' then rd = function() return t.latched end
      else rd = function() return get(orig) end end
      local wr
      if mode == 'out' then wr = function() set(orig, 0) end
      elseif mode == 'hold' then wr = function() end
      elseif mode == 'rate' then
        local free = by and rawget(c, by)
        wr = function(_, x)
          local f = 1 - k * t.nOpen
          if f < 0 or x ~= x then f = 0 end
          if free and get(free) == 1 then f = 1 end
          local cur = get(orig)
          set(orig, cur + (x - cur) * f)
        end
      else wr = function(_, x) set(orig, x) end end
      t.standIn = { __p = 1, azs = true, ref = orig.name, get = rd, set = wr }
      byKey[c] = byKey[c] or {}
      byKey[c][prop] = t
      targets[#targets + 1] = t
    end
    t.ids[#t.ids + 1] = id
    t.chOf[id] = ch or id
    if mode == 'share' then t.busOf[id] = k end
  end
  local MODES = { set = true, add = true, scale = true, out = true, share = true, hold = true, rate = true, latch = true }
  local function shareBus(c, k)
    for i = 1, #SHARE do if SHARE[i] == k then return isProperty(rawget(c, k)) end end
    return false
  end
  for id, rule in pairs(RULES) do
    local ok = true
    for _, t in ipairs(rule) do
      local list = byName[t[1]] or {}
      if #list ~= t[3] or not list[t[2]] then ok = false; skipped[#skipped + 1] = id .. ': ' .. t[1] .. ' x' .. #list; break end
      for i = 4, #t do
        local prop, mode, k, need, by = spec(t[i])
        local c = list[t[2]]
        local known = byKey[c] and byKey[c][prop]
        if not isProperty(rawget(c, prop)) or not MODES[mode] or (mode == 'share' and not shareBus(c, k))
          or (by ~= nil and not isProperty(rawget(c, by)))
          or (known and (known.mode ~= mode or known.need ~= need or known.by ~= by or (mode ~= 'share' and known.k ~= k))) then
          ok = false; skipped[#skipped + 1] = id .. ': ' .. t[1] .. '.' .. tostring(prop); break
        end
      end
      if not ok then break end
    end
    if ok then
      for _, t in ipairs(rule) do
        for i = 4, #t do addTarget(byName[t[1]][t[2]], t[1], t[2], t[i], id, t.ch); nProps = nProps + 1 end
      end
      ids[#ids + 1] = id
    end
  end
  table.sort(ids)
  table.sort(skipped)
  if R.log then
    R.log(0, 'azs: %d breakers wired (%d properties)%s', #ids, nProps,
      #skipped > 0 and (', skipped ' .. table.concat(skipped, '; ')) or '')
  end
  local acc = POLL
  local clicks
  local function frame(dt)
    -- every breaker click, wired or not, adds 1 to this counter in the cockpit model: play Felis' switch sound
    local n = R.zin('TU_azs_clicks') or 0
    if n ~= clicks then
      if clicks and R.EFB_VOICE and R.EFB_VOICE.click then R.EFB_VOICE.click(CLICK) end
      clicks = n
    end
    acc = acc + (dt or 0)
    if acc < POLL then return end
    acc = 0
    for i = 1, #ids do
      local id = ids[i]
      open[id] = (R.zin('TU_azs_off_' .. id) or 0) > 0.5 or nil
    end
    for i = 1, #targets do
      local t = targets[i]
      local nch, seenCh = 0, nil
      for k = 1, #t.ids do
        local id = t.ids[k]
        if open[id] then
          local ch = t.chOf[id]
          seenCh = seenCh or {}
          if not seenCh[ch] then seenCh[ch] = true; nch = nch + 1 end
        end
      end
      t.nOpen = nch
      local act = nch >= t.need
      if act ~= t.active then
        if act and t.mode == 'latch' then t.latched = get(t.orig) end
        t.active = act
        rawset(t.c, t.prop, act and t.standIn or t.orig)
      end
    end
  end
  return { frame = frame, ids = ids, skipped = skipped, open = open, targets = targets, props = nProps }
end
