# Tupolev Tu-154M for Microsoft Flight Simulator 2024

Community-maintained native MSFS 2024 port of the Felis Tupolev Tu-154M (Community Edition).

## Highlights

- **Virtual Flight Engineer**: 11-phase automated flight engineer handling Cold & Dark power-up, RLE tests, APU and 3-engine start, pressurization, fuel, anti-ice, and shutdown, while always yielding to manual pilot input.
- **NVU Auto-Calculator & Route Import**: Imports SimBrief and MSFS flight plans, automatically computes orthodromic ZPU courses and leg distances, loads NVU Channels 1 and 2, and advances waypoints—with switchable Classic NVU, UNS-1 FMS, and GNS430 in the EFB.

## License

This project is licensed under the GNU General Public License v3.0 (see `LICENSE`), in accordance with the upstream Felis Tu-154M Community Edition GPL-3 release.

## Installation (Pre-built Package)

1. Extract `tu154m-port` into your MSFS 2024 `Community` folder.
2. Launch MSFS 2024 and select **Tupolev Tu-154M**.

## Building from Source

Prerequisites:
- Upstream Felis Tu-154M Community Edition aircraft package placed under `felis_ce/` at repository root
- EFB tablet assets of Tu-154B2 Community Edition (`ipad.obj`, `Ipad.png`, `Ipad_NML.png` from
  https://github.com/Unicode4all/Tu-154B2-CE) placed under `_b2ce_efb/` at repository root
- `@microsoft/msfs-sdk` 2.1.1 installed with npm; set `MSFS_SDK_NODE_MODULES` to its `node_modules` folder if it is not
  under `port/efb/node_modules`
- Node.js (20+), Python 3.10+, Microsoft Flight Simulator 2024 SDK (WASM toolchain, default path `C:/MSFS 2024 SDK`), Blender (for 3D glTF export)

Build sequence from repository root:
1. Build the Lua 5.1 WebAssembly runtime and stage `tu154rt` with the scripts under `port/systems/vm/`.
2. Export exterior and cockpit glTF geometry with `port/msfs/tools/tu154_export.py`.
3. Stage cockpit PBR/textures, Wwise sound banks, and 3D instrument shells with the generators in `port/msfs/tools/`.
4. Run `node port/msfs/build.cjs` to assemble the MSFS 2024 package in `port/msfs/package/`.
5. Run `py port/msfs/tools/check_gltf.py` and `py port/msfs/tools/check_package.py --release` to validate the output.

## Credits

Based on the Tu-154M by Felis and the Tu-154 Community Edition (https://github.com/Unicode4all/Tu-154); the EFB
tablet comes from Tu-154B2 by Masterskaya and Felis (continued as Tu-154B2 Community Edition). The files under `port/systems/fixes/` are modified upstream Lua files. See `THIRD_PARTY_NOTICES.md`.
