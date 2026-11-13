# Hand-fix list for the worst vanilla meshes (OT3-214)

Produced from a read-only scan of the retail Morrowind, Tribunal and Bloodmoon BSAs with
`server/tools/scan-meshes.py` (no game data is copied, modified or committed; the tool reads
`play/mwdata/*.bsa` and prints findings). Re-run it after any data change:

    python3 -I server/tools/scan-meshes.py play/mwdata /tmp/mesh-scan.json

Scan coverage: 7319 `.nif` files, 6997 walked block by block to the exact end of file
(no parse errors), 322 stopped early at a block type the tool does not read
(particles, texture effects, cameras, path controllers); their earlier shapes are still checked.

## How the fixes are applied

The ticket asks for a table keyed by mesh path, applied at load, never replacement NIFs. That
loader is on branch `ot3-meshes` (commit 4c224fa4, `Nif::MeshFixList`, `meshfixes/meshfixes.yaml`
shipped empty). It is not on this branch yet; when it merges, the rows below become entries.
Per-vertex and per-triangle entries exist there; a **texture remap** (replace a NiSourceTexture
file name) is the entry kind the findings below need, and is not in that loader: add it (small,
the same hash-keyed lookup) or do it in the mod VFS as a name alias. Until then, nothing ships.

## What the scan found (counts)

| check | meshes | verdict |
|---|---|---|
| missing texture (external texture in no BSA) | 58 | the real list; the table below |
| NaN/inf in positions, normals or UVs | 2 (`greatbonewalker`, `xgreatbonewalker`, shape `Bonewalker00 13`) | listed below |
| degenerate triangles (repeated/out-of-range index, zero area) | 60 | already dropped at load by the OT3-210 cleanup pass; no entry needed |
| zero or non-unit normals | 0 | clean |
| normals against the winding for most faces | 0 | clean |
| shapes with no triangles/vertices | 0 | clean |
| UVs outside +-32 | 286 (500 shapes) | tiling water, sky and wall strips; intentional, no entry |

So the "worst vanilla meshes" are almost all one kind: **missing textures** (the engine shows its
checker texture). Seams and bad vertex normals did not show up in the data at all; those MOP fixes
need an in-game look and a player report, as the ticket says.

## Texture fixes (mesh path, problem, proposed fix, priority)

Priority: high = a vanilla record (STAT/ACTI/CLOT/ARMO...) places this model, so a player can
meet it; medium = an architecture, light, container or flora model likely placed in a cell
(the ESM match is by file name and misses some references); low = editor leftovers, UI/sky models
the engine replaces, or models no record names. Replacement textures are the nearest names in
the BSAs, a starting point for a visual check, not a verified match.

| mesh | problem | proposed fix | priority |
|---|---|---|---|
| `meshes/c/c_m_shirt_c_common03.nif` | texture `TX_C_C_shirtcom03.bmp` is in no BSA | remap to `textures\tx_c_c_shirtcom04.dds` (nearest by name; check it visually) | high |
| `meshes/c/c_m_shirt_ua_common03.nif` | texture `TX_C_UA_shirtcom03.bmp` is in no BSA | remap to `textures\tx_c_ua_shirtcom04.dds` (nearest by name; check it visually) | high |
| `meshes/f/terrain_rock_ma_01.nif` | texture `Tx_MA_rock01.tga` is in no BSA | remap to `textures\tx_ma_rock04.dds` (nearest by name; check it visually) | high |
| `meshes/x/ex_cave_ash00.nif` | texture `Tx_ashlands_01.tga` is in no BSA | remap to `textures\tx_ashlands_08.dds` (nearest by name; check it visually) | high |
| `meshes/f/active_gong_01.nif` | texture `Tx_metal_circles_01.tga` is in no BSA | remap to `textures\tx_metal_brass_01.dds` (nearest by name; check it visually) | medium |
| `meshes/f/flora_muckspunge_07.nif` | texture `Tx_cropmuck_base_01.tga` is in no BSA | remap to `textures\tx_rock_glass_01.dds` (nearest by name; check it visually) | medium |
| `meshes/f/flora_muckspunge_07.nif` | texture `Tx_cropmuck_rim_01.tga` is in no BSA | remap to `textures\tx_crock_01.dds` (nearest by name; check it visually) | medium |
| `meshes/f/furn_banner_temple_04.nif` | texture `Tx_banner_temple_04.tga` is in no BSA | remap to `textures\tx_banner_temple_03.dds` (nearest by name; check it visually) | medium |
| `meshes/f/furn_rug_03.nif` | texture `Tx_Misc_banner_red_01.tga` is in no BSA | remap to `textures\tx_banner_redoran_01.dds` (nearest by name; check it visually) | medium |
| `meshes/f/furn_skull_01.nif` | texture `test skull.psd` is in no BSA | drop the slot (untextured fallback); no close substitute | medium |
| `meshes/f/terrain_rock_bm_55.nif` | texture `Tx_BM_snowrock_01.dds` is in no BSA | remap to `textures\tx_bm_snow_rock_01.dds` (nearest by name; check it visually) | medium |
| `meshes/f/terrain_rock_bm_58.nif` | texture `Tx_BM_snowrock_01.dds` is in no BSA | remap to `textures\tx_bm_snow_rock_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_arch_02.nif` | texture `Tx_border_adobe_blue_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_arch_02.nif` | texture `Tx_adobe_LTblue_01.tga` is in no BSA | remap to `textures\tx_plate_blue_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_bridge_03.nif` | texture `Tx_border_adobe_blue_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_ledge_01.nif` | texture `Tx_border_adobe_blue_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_ledge_02.nif` | texture `Tx_column_blue_01.tga` is in no BSA | remap to `textures\tx_redoran_blue_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_ledge_02.nif` | texture `Tx_border_adobe_blue_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_ledge_03.nif` | texture `Tx_column_blue_01.tga` is in no BSA | remap to `textures\tx_redoran_blue_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_ledge_03.nif` | texture `Tx_border_adobe_blue_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_stairs_04.nif` | texture `Tx_column_blue_01.tga` is in no BSA | remap to `textures\tx_redoran_blue_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_stairs_04.nif` | texture `Tx_tile_blue_squares_01.tga` is in no BSA | remap to `textures\tx_metal_square_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_stairs_04.nif` | texture `Tx_border_adobe_blue_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_stairs_04.nif` | texture `Tx_border_adobe_blue_02.tga` is in no BSA | remap to `textures\tx_border_adobe_brown_02.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_stairs_04.nif` | texture `Tx_border_adobe_brown_05.tga` is in no BSA | remap to `textures\tx_border_adobe_brown_04.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_stairs_04.nif` | texture `Tx_adobe_LTblue_01.tga` is in no BSA | remap to `textures\tx_plate_blue_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_stairs_04.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_steps_01.nif` | texture `Tx_border_adobe_brown_05.tga` is in no BSA | remap to `textures\tx_border_adobe_brown_04.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_steps_01.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_steps_02.nif` | texture `Tx_border_adobe_brown_05.tga` is in no BSA | remap to `textures\tx_border_adobe_brown_04.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_steps_02.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_steps_03.nif` | texture `Tx_border_adobe_brown_05.tga` is in no BSA | remap to `textures\tx_border_adobe_brown_04.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_r_s_int_steps_03.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_redoran_staircase_02.nif` | texture `Tx_border_adobe_brown_05.tga` is in no BSA | remap to `textures\tx_border_adobe_brown_04.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_redoran_staircase_02.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_redoran_staircase_03.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_redoran_staircase_04.nif` | texture `Tx_block_marble_white_01.tga` is in no BSA | remap to `textures\tx_block_adobe_white_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_redoran_staircase_04.nif` | texture `Tx_border_adobe_brown_05.tga` is in no BSA | remap to `textures\tx_border_adobe_brown_04.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_redoran_staircase_04.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_redoran_steps_02.nif` | texture `Tx_border_adobe_brown_05.tga` is in no BSA | remap to `textures\tx_border_adobe_brown_04.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_redoran_steps_02.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/i/in_redoran_woodrail_01.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/l/light_hangingl_blue_01.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/l/light_hangings_blue_01.nif` | texture `Tx_border_wood_01.tga` is in no BSA | remap to `textures\tx_border_adobe_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/l/light_stand_01.nif` | texture `Tx_block_metal_gold_02.tga` is in no BSA | remap to `textures\tx_block_metal_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/l/light_velothismall_01.nif` | texture `Tx_border_metal_gold_02.tga` is in no BSA | remap to `textures\tx_border_metal_gold_04.dds` (nearest by name; check it visually) | medium |
| `meshes/l/light_velothismall_01.nif` | texture `Tx_block_metal_gold_02.tga` is in no BSA | remap to `textures\tx_block_metal_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/o/contain_ropecage_01.nif` | texture `Tx_rope_net_01.tga` is in no BSA | remap to `textures\tx_rope_woven_01.dds` (nearest by name; check it visually) | medium |
| `meshes/o/contain_ropesphere_01.nif` | texture `Tx_rope_net_01.tga` is in no BSA | remap to `textures\tx_rope_woven_01.dds` (nearest by name; check it visually) | medium |
| `meshes/o/contain_ropesphere_02.nif` | texture `Tx_rope_net_01.tga` is in no BSA | remap to `textures\tx_rope_woven_01.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_cave_ash10.nif` | texture `Tx_ashlands_02.tga` is in no BSA | remap to `textures\tx_ashlands_08.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_hlaalu_balcony_01.nif` | texture `Tx_hlaalu_wall1_01.tga` is in no BSA | remap to `textures\tx_hlaalu_wall2_01.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_hlaalu_balcony_01.nif` | texture `Tx_hlaalu_wall1_02.tga` is in no BSA | remap to `textures\tx_hlaalu_wall2_02.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_hlaalu_balcony_01.nif` | texture `Tx_hlaalu_wall1_03.tga` is in no BSA | remap to `textures\tx_hlaalu_wall2_03.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_hlaalu_balcony_02.nif` | texture `Tx_hlaalu_wall1_01.tga` is in no BSA | remap to `textures\tx_hlaalu_wall2_01.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_hlaalu_balcony_02.nif` | texture `Tx_hlaalu_wall1_02.tga` is in no BSA | remap to `textures\tx_hlaalu_wall2_02.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_hlaalu_balcony_02.nif` | texture `Tx_hlaalu_wall1_03.tga` is in no BSA | remap to `textures\tx_hlaalu_wall2_03.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_hlaalu_fb_02.nif` | texture `Tx_hlaalu_wall1_01.tga` is in no BSA | remap to `textures\tx_hlaalu_wall2_01.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_hlaalu_steps_01.nif` | texture `Tx_hlaalu_wall1_02.tga` is in no BSA | remap to `textures\tx_hlaalu_wall2_02.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_hlaalu_steps_02.nif` | texture `Tx_hlaalu_wall1_02.tga` is in no BSA | remap to `textures\tx_hlaalu_wall2_02.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_imp_pool_01.nif` | texture `Droplet1.bmp` is in no BSA | remap to `textures\nvwater\droplet1.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_velothi_dome_01.nif` | texture `Tx_border_metal_gold_01.tga` is in no BSA | remap to `textures\tx_border_metal_gold_04.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_velothi_dome_01.nif` | texture `Tx_dome_metal_goldsection_01.tga` is in no BSA | remap to `textures\tx_block_metal_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_velothi_dome_01.nif` | texture `Tx_block_metal_goldtaper_01.tga` is in no BSA | remap to `textures\tx_block_metal_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_velothi_dome_01.nif` | texture `Tx_dome_metal_goldwedge_01.tga` is in no BSA | remap to `textures\tx_block_metal_gold_01.dds` (nearest by name; check it visually) | medium |
| `meshes/x/ex_velothi_tower_01_a.nif` | texture `Tx_stain_brown_01.tga` is in no BSA | remap to `textures\tx_saint_seryn_01.dds` (nearest by name; check it visually) | medium |
| `meshes/a/a_indoril_m_fa_mail.nif` | texture `TX_A_Indoril_LA_mail.tga` is in no BSA | remap to `textures\tx_a_indoril_ua_mail.dds` (nearest by name; check it visually) | low |
| `meshes/c/c_m_shirt_fa_common03.nif` | texture `TX_C_UA_shirtcom03.bmp` is in no BSA | remap to `textures\tx_c_ua_shirtcom04.dds` (nearest by name; check it visually) | low |
| `meshes/c/c_m_shirt_gnd_common03.nif` | texture `TX_C_C_shirtcom03.bmp` is in no BSA | remap to `textures\tx_c_c_shirtcom04.dds` (nearest by name; check it visually) | low |
| `meshes/c/c_m_shirt_w_common03.nif` | texture `TX_C_LA_shirtcom03.bmp` is in no BSA | remap to `textures\tx_c_la_shirtcom02.dds` (nearest by name; check it visually) | low |
| `meshes/i/bm_colony_stoneoven_02.nif` | texture `tx_S_stone_edges.dds` is in no BSA | remap to `textures\tx_s_stone_head.dds` (nearest by name; check it visually) | low |
| `meshes/i/in_ar_bridge_01.nif` | texture `Tx_eggmine_bannerback.tga` is in no BSA | remap to `textures\tx_eggmine1_water00.dds` (nearest by name; check it visually) | low |
| `meshes/i/in_ar_bridge_01.nif` | texture `Tx_eggmine_banner.tga` is in no BSA | remap to `textures\tx_eggmine1_water00.dds` (nearest by name; check it visually) | low |
| `meshes/i/in_lavalayer00.nif` | texture `tx_lavacrust00.tga` is in no BSA | remap to `textures\tx_lavacrust02.dds` (nearest by name; check it visually) | low |
| `meshes/i/in_om_wall_pillar.nif` | texture `tx_stone_base04.dds` is in no BSA | remap to `textures\tx_stone_base06.dds` (nearest by name; check it visually) | low |
| `meshes/i/test _cavern_i_01.nif` | texture `Tx_CI_azura_01.tga` is in no BSA | remap to `textures\tx_ci_azura_02.dds` (nearest by name; check it visually) | low |
| `meshes/inventory_window.nif` | texture `Tx_menu_outerbevel_default.tga` is in no BSA | remap to `textures\tx_menubook_journal_idle.dds` (nearest by name; check it visually) | low |
| `meshes/menu_contents.nif` | texture `Tx_menu_outerbevel_default.tga` is in no BSA | remap to `textures\tx_menubook_journal_idle.dds` (nearest by name; check it visually) | low |
| `meshes/menu_contents.nif` | texture `Tx_menu_innerbevel_default.tga` is in no BSA | drop the slot (untextured fallback); no close substitute | low |
| `meshes/menu_help.nif` | texture `Tx_menu_innerbevel_default.tga` is in no BSA | drop the slot (untextured fallback); no close substitute | low |
| `meshes/menu_main.nif` | texture `Tx_menu_outerbevel_default.tga` is in no BSA | remap to `textures\tx_menubook_journal_idle.dds` (nearest by name; check it visually) | low |
| `meshes/menu_messagebox.nif` | texture `Tx_menu_outerbevel_default.tga` is in no BSA | remap to `textures\tx_menubook_journal_idle.dds` (nearest by name; check it visually) | low |
| `meshes/sky_clouds_01_no_tex.nif` | texture `poxyclouds2.tga` is in no BSA | remap to `textures\tx_steamclouds2.dds` (nearest by name; check it visually) | low |
| `meshes/sky_moon_large.nif` | texture `tx_moon2.tga` is in no BSA | remap to `textures\tx_mount.dds` (nearest by name; check it visually) | low |
| `meshes/sky_moon_small.nif` | texture `tx_moon.tga` is in no BSA | remap to `textures\tx_mount.dds` (nearest by name; check it visually) | low |

## Geometry

| mesh | problem | proposed fix | priority |
|---|---|---|---|
| `meshes/r/greatbonewalker.nif`, `meshes/r/xgreatbonewalker.nif` | shape `Bonewalker00 13` holds NaN/inf in vertex data | per-vertex entry: zero the bad vertices (or drop the shape's triangles that use them); check in game first, the engine may already discard them | medium |

Degenerate triangles (86 shape entries; the largest are `meshes/e/magic_area_poison.nif` Tri GeoSphere02 x576/576, then dremora BODY 15 and the armour skins): removed at load by the mesh cleanup
pass (OT3-210, `[Models] mesh cleanup`), so no row is needed while that pass is on.

## Not covered

- Seams, broken UV islands and vertex-normal discontinuities that are not NaN or zero: need
  rendering, not a file scan. Start from player reports and the MOP / Patch for Purists
  changelogs (not fetched here; no network was used).
- The 322 early-stopped files (mostly `r/` creature particles and `e/` effects).
