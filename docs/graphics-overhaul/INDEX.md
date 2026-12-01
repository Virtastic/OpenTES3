# Graphics overhaul (OT3-1065): ranked list of tickets

The research notes were converted into Plane tickets on 2026-12-01, on the maintainer's "convert now"
(`STANDING-INSTRUCTIONS.md`). Each ticket, a child of OT3-1065 in Backlog, carries its note's current state,
how-to, cost per tier, risks and licensing in full. The notes themselves are archived in `archive/`;
`SESSION-LOG.md` keeps the research passes. New research goes into new notes in this directory, each with
its own "📎 <file>" comment on OT3-1065, and is listed at the end of this file.

Priorities: P0 = urgent, P1 = high, P2 = medium, P3 = low.

## Ranked top 10

| # | what | tickets |
|---|---|---|
| 1 | Post-process AA pass (SMAA 1x / FXAA-style): landed but **never ran** (the technique failed to parse; lexer fix `e0a2ba654` in release 5) | OT3-1068 |
| 2 | Settle "dark to light": s1280 night-aware detectors and attribution runs, then the stats hooks | OT3-1106, OT3-1105 |
| 3 | Measure, then default on, the texture atlas (on by default, builds nothing: `atlas-retail-mip-chains.md`) | OT3-1069 |
| 4 | Night posterization: dither, then an RGBA16F scene and a filmic curve | OT3-1104, OT3-1110 |
| 5 | The free demo out of openmw.data | OT3-1072 |
| 6 | Actor draws: count, then one draw per NPC body | OT3-1108, OT3-1114 |
| 7 | Mipmaps for the world textures without them: 31, not ~137 (the rest are 142 inventory icons and 97 menu textures; built in the browser by `ddefbcb03`) | OT3-1070 |
| 8 | A stable light cut (with the light-list cache fix) | OT3-1071, OT3-1049 |
| 9 | Two shadow cascades with a blend band | OT3-1048 |
| 10 | Telemetry that tells CPU from GPU, then a GPU-aware tier | OT3-1074, OT3-1134 |

## Realism track (maintainer's direction)

Morrowind's architecture, palette and mood stay; the rendering moves toward modern realism. Dependencies first:
the AA pass (#1), the posterization fix (#4) and the mipmaps (#7).

| item | tickets |
|---|---|
| R1 HDR + filmic tone map, eye adaptation | OT3-1110, OT3-1109 |
| R2 AO, contact shadows, soft PCF | OT3-1133, OT3-1145 |
| R3 aerial perspective, height fog, god rays | OT3-1119, OT3-1115 |
| R4 water: reflections, depth colour, foam, SSR | OT3-1156, OT3-1147, OT3-1153 |
| R5 browser-generated normal and gloss maps | OT3-1157 |
| R6 higher-resolution textures (licence-clean upscaling) | OT3-1158 |
| R7 skin and hair shading | OT3-1150 |
| R8 sky scattering and cloud parallax (notes: `sky-scattering-from-weather-colours.md`, `clouds-filtering-repetition-detail.md`, `night-sky-moons-stars.md`) | OT3-1141, OT3-1142 |
| R9 grass and groundcover | OT3-1129 |

## Every ticket from the notes

| ticket | pri | title | source note (archive/) |
|---|---|---|---|
| OT3-1106 | P0 | s1280: see night changes, attribution runs (DRAWUP_QUERY) and the Bitter Coast rock pose | lighting-dark-to-light-s1280.md |
| OT3-1068 (existing) | P1 | Graphics: a post-process anti-aliasing pass (SMAA or FXAA-style) in the default chain -- the default game has no AA on either renderer | post-antialiasing.md |
| OT3-1069 (existing) | P1 | Graphics/perf: measure the load-time texture atlas (OT3-211, built, off) on every tier and turn it on by default if it holds | meshes-alpha-atlas-drawcalls.md, perf-cpu-draw-calls.md |
| OT3-1104 | P1 | Night posterization: dither the scene write so dark gradients stop banding | post-tonemap-bloom-grading.md |
| OT3-1105 | P1 | Engine test hooks __omwLightStats and __omwShadowStats for the draw-up | lighting-dark-to-light-s1280.md |
| OT3-1108 | P1 | Count the actors' draws (hook, A/B, actorDraws in telemetry) | actors-npc-draws-skinning.md |
| OT3-1110 | P1 | HDR scene (RGBA16F) and a filmic tone curve | post-tonemap-bloom-grading.md, realism-track.md |
| OT3-1114 | P1 | One draw per NPC body: merge rigid body parts per texture and atlas the race's body textures | actors-npc-draws-skinning.md |
| OT3-1120 | P1 | s1280 anchor stills: black-land and missing-texture detectors | meshes-distant-land-objects.md |
| OT3-1126 | P1 | Alpha test for the soft-alpha flora rows (Bitter Coast trees) | meshes-alpha-atlas-drawcalls.md |
| OT3-1131 | P1 | Serve the Morrowind Optimization Patch through the operator-mod route (maintainer decision) | meshes-mop-served-mod.md |
| OT3-1156 | P1 | Re-judge water reflections on a bake with OT3-1016 (re-run the OT3-957 A/B) | water-reflection-shore.md |
| OT3-1048 (existing) | P2 | Shadows reach only 7-15 m on the web: a longer reach needs blended cascades (A/B against the single 1024-unit cascade) | perf-memory-gpu-budget.md, shadows-reach-softness.md |
| OT3-1070 (existing) | P2 | Graphics: ~137 retail world textures (armour, clothes, weapons) ship without mipmaps [the ticket's commit `ddefbcb03` corrected this: 271 single-level DXT files, 31 world textures, 240 GUI] and shimmer at range on the web -- build their mip chains in the browser | textures-missing-mipmaps.md |
| OT3-1071 (existing) | P2 | Graphics: a stable per-object light cut (distance to the bound, hysteresis) so lamp pools stop popping where more than max lights reach a chunk | lighting-light-limits.md |
| OT3-1072 (existing) | P2 | Loading: openmw.data carries the free ?nomw demo (fsroot/gamedata, 139 MB) for every player -- move it to a package loaded only for the demo | loading-boot-and-streaming.md |
| OT3-1073 (existing) | P2 | Graphics/perf: terrain draws each near chunk once per texture layer (2.4-5.6 passes, each fully lit and shadowed) -- single-pass splatting with a texture array | terrain-single-pass-triplanar.md |
| OT3-1074 (existing) | P2 | Telemetry: draws, program switches and GPU time per frame on WebGL2, so graphics changes are measured on players' machines | perf-cpu-draw-calls.md, perf-low-tier-laptops.md |
| OT3-1075 (existing) | P2 | Mesh fix list: a texture-remap entry kind, and entries for the 58 vanilla meshes whose texture is in no BSA (checker texture today) | meshes-fixes-smoothing.md |
| OT3-1112 | P2 | GPU skinning (vertex-shader bone palette) | actors-npc-draws-skinning.md |
| OT3-1113 | P2 | Night readability: a night-ambient multiplier instead of more gamma | lighting-ambient-interiors-night.md |
| OT3-1115 | P2 | Height fog and screen-space god rays | realism-track.md |
| OT3-1117 | P2 | Interiors: a lower brightness floor with the tone curve, for contrast | lighting-ambient-interiors-night.md |
| OT3-1118 | P2 | Content-addressed packages that survive releases (ICU, fonts, demo) | loading-boot-and-streaming.md |
| OT3-1119 | P2 | Aerial perspective: desaturate and tint the far vista toward the horizon | lighting-fog-view-distance.md, realism-track.md |
| OT3-1121 | P2 | Clustered lighting on the WebGPU renderer | lighting-light-limits.md, renderer-webgpu-webgl2.md |
| OT3-1124 | P2 | Loading hitches: pack voice lines, NIF parse off the main thread | loading-boot-and-streaming.md, perf-cpu-draw-calls.md |
| OT3-1125 | P2 | Instanced statics for the most placed meshes (kelp, menhirs, cave plants) | meshes-alpha-atlas-drawcalls.md |
| OT3-1127 | P2 | Dynamic resolution driven by GPU load | perf-low-tier-laptops.md |
| OT3-1128 | P2 | LOD meshes for distant objects, generated at load (meshoptimizer) | meshes-distant-land-objects.md |
| OT3-1130 | P2 | Next mesh hand-fix batches, guided by MOP's defect list | meshes-fixes-smoothing.md |
| OT3-1132 | P2 | Small-feature culling per tier | perf-cpu-draw-calls.md |
| OT3-1133 | P2 | Ambient occlusion (depth-only SSAO/GTAO) and contact shadows | post-ssao-sharpen.md, realism-track.md |
| OT3-1134 | P2 | A GPU-aware quality tier (integrated GPUs capped at mid shadows) | perf-low-tier-laptops.md |
| OT3-1136 | P2 | Keep the night light off the horizon (20:00 and 06:00) | shadows-night-light-and-band.md |
| OT3-1137 | P2 | GPU memory estimate and context-loss count in telemetry | perf-memory-gpu-budget.md |
| OT3-1138 | P2 | SSAA 1.5x by default on high where the GPU has room | post-antialiasing.md |
| OT3-1139 | P2 | Contrast-adaptive sharpening (CAS) | post-ssao-sharpen.md |
| OT3-1145 | P2 | Soft shadow edges (4-tap rotated PCF) | realism-track.md, shadows-night-light-and-band.md, shadows-reach-softness.md |
| OT3-1146 | P2 | A night shadow floor so night shadows read as shade, not black | shadows-night-light-and-band.md, shadows-reach-softness.md |
| OT3-1147 | P2 | Water: depth colour and shore foam | realism-track.md, water-reflection-shore.md |
| OT3-1148 | P2 | Weather particle occlusion on (rain stays out from under roofs) | sky-weather-sunglare-particles.md |
| OT3-1149 | P2 | Spell and hit effects: merge an effect's shapes and cut distant ones | effects-spell-vfx.md |
| OT3-1150 | P2 | Skin wrap lighting and an anisotropic hair highlight | realism-track.md |
| OT3-1152 | P2 | Triplanar terrain mapping on steep slopes | terrain-single-pass-triplanar.md |
| OT3-1157 | P2 | Normal and gloss maps generated in the browser from the player's own textures | realism-track.md, upstream-openmw-community.md |
| OT3-1158 | P2 | Higher-resolution textures by licence-clean upscaling (server for verified owners, or in the browser) | realism-track.md, upstream-openmw-community.md |
| OT3-1049 (existing) | P3 | Light-list StateSet cache is keyed by light ids only: RTT cameras with another view (interior water reflection, local map) get the main view's light positions | lighting-light-limits.md |
| OT3-1107 | P3 | Subtle bloom on the high tier | post-tonemap-bloom-grading.md |
| OT3-1109 | P3 | Eye adaptation between interiors and exteriors | post-tonemap-bloom-grading.md, realism-track.md |
| OT3-1111 | P3 | Faces: head and hair texture sharpening at load | actors-npc-draws-skinning.md |
| OT3-1116 | P3 | A very-high tier with a 24576-unit vista | lighting-fog-view-distance.md |
| OT3-1122 | P3 | Clustered lighting on WebGL2 through data textures | lighting-light-limits.md |
| OT3-1123 | P3 | Load-time normal smoothing (crease angle) | meshes-fixes-smoothing.md |
| OT3-1129 | P3 | Grass and groundcover (licensed mod or procedural) | meshes-distant-land-objects.md, realism-track.md |
| OT3-1135 | P3 | A very-low tier for weak integrated GPUs | perf-low-tier-laptops.md |
| OT3-1140 | P3 | Pass normals on WebGL2 | post-ssao-sharpen.md |
| OT3-1141 | P3 | Sky: horizon scattering tint and cloud parallax | realism-track.md, sky-weather-sunglare-particles.md |
| OT3-1142 | P3 | Moonlit nights: scale the night light by the moons' phase | shadows-night-light-and-band.md |
| OT3-1143 | P3 | Terrain detail texture up close | terrain-single-pass-triplanar.md |
| OT3-1144 | P3 | Torch and sconce particle cost | sky-weather-sunglare-particles.md |
| OT3-1151 | P3 | Clients without S3TC: count them, then a software decode if needed | textures-compression-ktx2-basis.md |
| OT3-1153 | P3 | Water: screen-space reflections | water-reflection-shore.md |
| OT3-1154 | P3 | BC7 or KTX2 for textures we make ourselves | textures-compression-ktx2-basis.md |
| OT3-1155 | P3 | Port permissively licensed community post shaders (wareya, Apache-2.0) and ask the others | upstream-openmw-community.md |
| OT3-1159 | P3 | WebGPU render bundles for static paging chunks (after OT3-1029 parity) | perf-cpu-draw-calls.md, renderer-webgpu-webgl2.md |
| OT3-1160 | P3 | WebGPU compute particle simulation (after OT3-1029 parity) | effects-spell-vfx.md, renderer-webgpu-webgl2.md |
| OT3-260 (existing) | P3 | MSAA under post-processing on WebGL2 (refiled from WG10) | post-antialiasing.md |

Not converted (nothing to do, by the notes' own reading): torch flicker (leave the vanilla 15 fps), interior
point-light shadows (not Morrowind's look), and the renderer note's procedures (they are how-to steps reused by
every ticket, kept in `archive/renderer-webgpu-webgl2.md`). OT3-1093 (melee hit rolls) and OT3-1094 (ICU twice in
openmw.data) are not graphics improvements from these notes and were left as they are; OT3-1094 is related to
the demo split (OT3-1072).

## New notes since the conversion

| note | pri | what | related tickets |
|---|---|---|---|
| `shadows-rock-band-mesh-read.md` | P1 | the s992 band: `terrain_rock_bc_18` has no vertex colours and the land's darkest is 19%, so the band is a shadow, most likely from `flora_bc_tree_04`'s canopy or moss; settled by runs A/B/C (`&noshadow=1`, `&objshadow=0`) | OT3-1106, OT3-1146, OT3-1104 |
| `effects-spells-in-depth.md` | P2 | effects are keyframed billboards (cure_hit: 44 shapes, 44 controllers: no merge possible), 149 of 166 blends additive, 32-128 px textures; hits light nothing, bolts a 66-unit light; quads not soft; a friend's bolt vanishes with no burst, and (code read) observers never see a mirrored spell's burst or the shields' loops at all (`Flag_Lua` skips `playEffects`; shields are not relayed). S2 hit flash, S3 soft billboards, S5 the remote hit, S4 HDR emissive, S6 batched billboards, S7 heat haze (the distortion bin proven on release 2 by s1020: only content and a scrolling noise are missing), S8 upscaled VFX | OT3-1149, OT3-1110, OT3-1107, OT3-1158, OT3-1070 |
| `lighting-interior-quality.md` | P2 | lamps fall off linearly (`r/3d`, burning out near sconces) and end at a window disc; no lamp occlusion (leaks through walls); interior actor shadows along a fixed diagonal. I1 inverse-square through the fallback lines (no rebake), I2 load-time light-leak rays, I3 interior shadow direction or contact shadows, I4 SSIL (wareya, Apache-2.0) | OT3-1117, OT3-1110, OT3-1071, OT3-1133, OT3-1157, OT3-1140 |
| `loading-first-look.md` | P2 | what is on screen from click to first steps (live boots: 8-11 s returning, 34-43 s cold); the engine loads a random 3 MB splash nobody sees (328-388 ms blocking reads logged); the reveal is a 0.6 s fade into full daylight. F1 skip the hidden splash, F2 an "eyes opening" exposure reveal, F3 the player's own splash art as backdrop (look call), F4 film the first seconds | OT3-1072, OT3-1109, OT3-1110, OT3-1106 |
| `materials-pbr-lite.md` | P2 | almost nothing in the game has a highlight (retail specular 0, no `_spec` maps; unnormalised Blinn-Phong, no Fresnel); material classes from a curated texture-name table (42% of 4783 textures sorted by a first pass), normalised Blinn-Phong with Schlick Fresnel, ambient specular, and wetness from the rain weathers | OT3-1157, OT3-1150, OT3-1158 |
| `normals-generated-quality.md` | P2 | the quality of OT3-1157's generated maps, measured on all 4783 retail textures: only 33% tile both ways (trims tile along one axis, heads and creatures not at all), 577 are alpha-masked, every DXT1 carries a 4-px grid (+10% gradient, gone after a 0.6 px blur), skin is 56% painted low-frequency shading; a generator with per-axis wrap, a cleaned height, auto-gain to a class target, fading mips with Toksvig, and a generated VFS archive that makes `_n.dds` exist for both lookups; **cost measured** on all 4121 textures: 4.3 ms native per 256 px (7-9 ms wasm), so half-size maps by default and generation in idle time only, never on loading frames | OT3-1157, OT3-1150, OT3-1070, OT3-1124 |
| `water-absorption-caustics-regions.md` | P2 | the water fades every colour at one rate to one grey (`WATER_COLOR`) everywhere; 44% of the land is under water and 27% of that is under 7 m (41% in the Ascadian Isles); per-channel absorption, a water colour per place (clear coast, Bitter Coast swamp, northern and cold seas, cave pools) baked at startup into a 92 KB world-space water map from WNAM with an enclosure term (pass 9: three quarters of the Bitter Coast region's water is open sea, Seyda Neen's harbour included, and its border with the Ascadian Isles runs through open sea, so a per-player region colour would paint the start town's harbour olive), caustics on the floor inside the water shader, region-tinted sun scattering and underwater fog | OT3-1147, OT3-1156, OT3-1153 |
| `sky-scattering-from-weather-colours.md` | P2 | the sky is a cylinder blended linearly from the fog colour (the frame's clear colour) to the weather's sky colour, the same all the way round, and clouds never brighten toward the sun; S1 a per-pixel horizon curve, S2 a Henyey-Greenstein sun-side glow in the weather's own sunrise/sunset fog colour (Clear's 255,189,157), S3 silver linings, all from the Morrowind.ini weather table so ash, blight and overcast keep their palettes | OT3-1141, OT3-1104, OT3-1110, OT3-1115 |
| `clouds-filtering-repetition-detail.md` | P2 | the sky textures are not on OT3-1070's list and need not be (the 11 cloud layers, nebulae and sun are uncompressed: both renderers build their mips; only Bloodmoon's snowflake particle is compressed without mips, and it is on the list); but the cloud textures are made at run time and miss the game's 16x anisotropy, so the horizon band (5-12 degrees, measured on the `sky_clouds_01` dome: planar UVs, 5 x 5 tiles of 400 units) samples 1.2-1.6 mip levels too blurry, overhead the texture is magnified 2.5x, and a view along the horizon shows 4 copies of the same pattern. C1 anisotropy (two lines), C2 a rotated second sample that breaks the tiling, C3 bicubic alpha and eroded edges overhead | OT3-1141, OT3-1070, OT3-1104, OT3-1158 |
| `vegetation-wind-sway.md` | P2 | nothing placed moves: 13,358 tree and 33,297 small-plant placements (18,167 of them kelp) are still statics, merged by object paging even in the active grid; a sway weight baked into the vertices at load from a `sway:` kind in `meshfixes.yaml`, a vertex-shader sway on the weather's wind (kelp on its own current), the same in the shadow pass, faded by distance | OT3-1129, OT3-1075 |
| `licences-realism-ports.md` | P2 | live licence check: wareya Apache-2.0 (ship with notice), zesterer openmw-shaders GPL-3.0 by README, zesterer clouds and ssao unlicensed (ask), MGE XE GPL-2.0-only (ideas only), vtastek/glassmancody repos moved (find), Nexus rows need a human | OT3-1155, OT3-1133, OT3-1131, OT3-1129 |
| `skin-hair-eyes-heads.md` | P2 | the 160 heads and 157 hair meshes read: heads rigid, 505 triangles, 17-degree facets, all with blink and jaw morphs; no eye geometry, but the eyelid morph target locates each eye's texture area (148 of 160); skin tones by race (Dunmer grey, sat 0.05; Orc olive; Altmer gold) so a fixed warm wrap tint is wrong; 281 of 306 hair shapes opaque, and strands follow no UV axis on 82 of 110 hair textures. K1 wrap with a scatter tint from the albedo's own chroma squared (per class: skin, fur, scales), K2 Kajiya-Kay along a computed crown tangent (flow map later), K3 an eye glint from the blink morph, K4 PN-triangle heads at load (measured in pass 9 on all 160 heads and 302 hair shapes: largest midpoint shift 0.35 u median, 0.85 max, a 2-4 px silhouette change at 2 m; the 0.15 clamp hits a third of the edges, so creases over 30 degrees stay straight instead; 100 hair shells are two-sided and need a split weld; refine within 4 m only), K5 alpha test for the 24 blended hair shapes | OT3-1150, OT3-1068, OT3-1111, OT3-1157 |
| `windows-daylight-night-glow.md` | P2 | a window looks the same at noon and midnight (opaque panes, emissive 0; the interior sun is a fixed diagonal); 195 window placements in 68 of 1328 interiors (Vivec 34, Mournhold 16), at least 289 exterior placements with window glass. W1 panes emit the hour's daylight indoors, W2 a light per window cluster, W3 light shafts with dust (high), W4 town windows glow at night with a hashed 70% lit that go out after 23:00, W5 cobwebs into the alpha check | OT3-1071, OT3-1113, OT3-1110, OT3-1107, OT3-1115 |
| `night-sky-moons-stars.md` | P2 | the night light is a second sun while the moons light nothing; the moon model over 96 nights: **no moon in the sky 48% of night time**, Masser up 50% (mostly gibbous/full, always high); stars magnified 1.8x at 1080p (9.9 texels per degree vs 18 px) into soft blobs. N1 moonlight from the brightest visible moon (direction and `0.55 + 0.45 * moonIndex`), N2 the moon path on the water for free, N3 crisp point stars, N4 twinkle near the horizon, N5 moon halos, N6 the night horizon lift | OT3-1142, OT3-1136, OT3-1146, OT3-1113, OT3-1104, OT3-1110, OT3-1070 |
| `interior-fog-distance-colour.md` | P1 | interior fog on the web reaches 2.3x farther than the original (the page's distant fog leaves `distant interior fog end` at 16384, the classic path ends at 7168): measured on 1,316 interiors, the far wall is fogged p50 0.05 / p75 0.29 against the original's 0.21 / 0.68 (s1280's Upper Waistworks 0 instead of 0.41, the Hlaalu Waistworks 0.07 instead of 0.59); and the 0.25 brightness floor raised the ambient in 1,091 cells but not the fog colour, so the 658 rooms the artists made hazy (fog brighter than ambient) are down to 55. F1 two settings lines restore the original distances, F2 the fog colour scaled by the floor's factor (at most 3x), F3 window shafts tinted and weighted by the cell's fog, F4 analytic lamp in-scattering (high, dense-fog interiors) | OT3-1117, OT3-1110, OT3-1115, OT3-1113 |
| `materials-glass-metal-classes.md` | P2 | the class table for glass and metal from the data: Morrowind.bsa's 12,399 material blocks have specular 0, while 6,999 of Tribunal's and Bloodmoon's carry the exporter default (0.9, gloss 0.25), so NIF specular is unusable; 34 NIFs carry Bethesda's own `enviro 01` sphere map (glass armour, ebony, silver, Telvanni crystals), too dark to show. Bottles: 10,293 placements (99% interior), opaque, dark, no painted highlight; ebony 24/34, silver 27/30, Dwemer 30/128 textures have painted highlights. A modelled bottle: the glint (on the shoulder) does the work, the rim adds 5% indoors, 18% outdoors. G1 opaque glass with sphere lights, specular AA and a hemisphere reflection, G2 light through glass (lanterns), G3 see-through pale vessels (high), M1 half-metal so Dwemer keeps its brightness, M2 a painted-highlight flag, M3 the NIF's own env map 2.5x | OT3-1157, OT3-1150, OT3-1158 |
| `fog-exterior-aerial-weather.md` | P1 | exterior fog measured on a terrain ray-march (1,436 LAND records, 40 viewpoints): in Clear, Cloudy and Overcast (68% of the weather time) **99% of the land carries no haze on high** (the original 79%), and the thick weathers are clear air with a wall (Ashstorm 0 to 100% between 1,229 and 2,458 units, 68% of the land crisp; the original 0%); the Morrowind.ini fog depths, night 1.9 for Foggy, are unused with distant fog on. E0 the upstream `exponential fog` as an A/B (one line on WebGL2), E1 an exponential height haze under the land fog from each weather's visibility (H from the measured land heights; Clear 10% at 4,096, 22% at 8,192), E2 thick weathers shaped from the eye by the original's depth, E3 the haze in the sky's horizon colour (S2), E4 the tone-curve rule for OT3-1110: PBR Neutral without its 0.04 toe (the published toe darkens Ashstorm 17% and Blight 33%; a shoulder at 0.6 greys the clear horizon 11-13%) | OT3-1119, OT3-1115, OT3-1110, OT3-1141 |
| `materials-painted-highlights-by-class.md` | P2 | M2's painted-highlight flag measured on all 4,672 decodable textures (a bright-coherent-band detector, checked on contact sheets): worn and carried metal 70% painted (83% with weak hits; dark ebony and daedric sheen sits under the detector's floor), gear glass 26/31, chitin and bone 70-89%, hair 60%; architecture metal 9% and the Dwemer ruins none (their hits are grit). So M2 is a class property with a 29-name exception list, not a per-texture list; Dwemer architecture takes M1's full highlight with a grit roughness floor (38 of 68 `tx_dwrv_*` textures); K2 scales by 0.5 on painted hair | OT3-1157, OT3-1150 |
| `fog-night-moonlit-haze-mournhold.md` | P2 | night haze: at night the fog colour (Clear 9,10,11) is below every lit surface, so haze darkens the far land (right), but the moonlit land stays 2.5x the black sky where in life a full-moon horizon is about as bright as the ground; NH1 the night horizon and haze take `moonIndex * 0.12 * sunNightColour` (full Masser horizon 21,27,37, far land/horizon 1.06; moonless unchanged), after OT3-1104's dither. Quasi-exteriors: only five cells, all Mournhold; they take the weather's land fog, sky, outdoor shadows and weather ambient, but water reflection in interior mode; E1's height term would haze them 1.8x (36% at 8,192 in Clear), so Q1 a flat haze (rho 1), Q2 the exterior reflection if a pool shows | OT3-1119, OT3-1141, OT3-1142, OT3-1104, OT3-1113 |
| `lava-molten-glow-heat.md` | P2 | lava: 866 molten placements (`in_lava_*` planes, emissive 1, crust over molten on a UV scroll; half inside, Akulakhan's Chamber among them), 294 of them with no light within 800 units; the Red Mountain land textures named lava are cold basalt (13,611 tiles). L1 molten emissive boosted into HDR by luma (veins 3-3.5, body 1.2-1.5) with OT3-1110, L2 a Bethesda-sized lava light for each unlit pool, L3 heat shimmer in S7's distortion bin (high), L4 MA_lava04's cracks glow at night (after OT3-1073) | OT3-1110, OT3-1107, OT3-1071, OT3-1073 |
| `foliage-backlit-leaves-canopy-normals.md` | P2 | half of every tree canopy renders ambient-only: leaf cards are modelled twice back to back with no vertex colours, and `lambert()` is one-sided for objects (only groundcover is two-sided), so at noon about 50% of the visible cards are dark and against a low sun 88-91% (black cut-outs); 68 of 76 foliage textures have black transparent texels, so the stored mips darken the leaves (median 0.87 at level 4, down to 0.69). V1 two-sided leaves with transmission, V2 canopy normals at load, V3a a per-level mip gain, V3b alpha-weighted mips (high) | OT3-1129, OT3-1070, OT3-1110 |
| `frames-release-2c-read.md` | P2 | release 2c's graphics run read: the AA "on" frames have **no AA** (edgeaa.omwfx failed to parse on every client, live included, until `e0a2ba654` for release 5; the toggle error was the same fault), so they are the no-AA baseline (hard steps 10-28 per 1,000 px by pose) and s1068's boot check must also fail on "Failed parsing technique"; light cut overflow 0 in all 37 lamp-walk readings (max 20 candidates against 32); shadows 58 m / 44 m / 7 m by tier; night shadows black (3 vs 16-31); the Waistworks far wall unfogged; water reflects sky only; s1283's atlas switched on but **built nothing** (meshes 0) and GPU times vary 3x between identical runs; no pose has a long view (computed poses `isles-north`, `redmtn-north`); LV1: the low tier loses the skyline (82% sky vs 41% on high), terrain to 12,288 | OT3-1068, OT3-1071, OT3-1048, OT3-1146, OT3-1156, OT3-1069 |
| `snow-ice-solstheim.md` | P2 | snow is 41% of Solstheim's land tiles; in Clear (10-30% of its regions' weather) 63-100% of the snow texels clip to flat white at noon; no sparkle, ice shaded like rock (2,790 ice statics). SN1 the tone curve's shoulder (interim: a snow-only soft shoulder), SN2 world-space glitter, SN3 an ice material, SN4 the snowy pines via the foliage note | OT3-1110, OT3-1157 |
| `renderer-parity-measured-overhaul.md` | P2 | WebGPU measured against WebGL2 in Chrome on `0b1ef2a7`: frame p50 a median 1.10x WebGL2's on 29 pairs (balmora-street 1.10x where round 9 expected 0.90-0.93x; interiors the same share, so CPU per draw), still views SSIM 0.976-0.998 (the low pairs are rain streaks and ripples caught at other instants); the ash weather key is missing from the WG5 corpus because the corpus assumes the normals target is on (`disableNormals=1`). WP1 budget the realism track on WebGL2, WP2 corpus variants for every new or flipped define (OT3-1148, OT3-1133/1140, snow, foliage, sway), WP3 s992 as the cross-renderer check with moving content held still, WP4 the frame split is taken (pass 17, `wg10-2/3`): both renderers are main-thread bound with the GPU process idle half (WebGL2) to three quarters (WebGPU) of the frame; cull is equal, the draw phase carries most of the gap (+0.5 to +3.2 ms), because WebGPU still runs OSG's state apply (`RenderLeaf / State` 9.8 ms against WebGL2's 14.9) and then translates it (`Scene::draw` 7.7 ms): 5.9 ms more wasm, 2.6 ms less JavaScript; round 11's draw cache is the next measurement, per-pixel realism items are not CPU-bound (the run already had release 3c's OSG atomics rebuild, so 1.10x is the current engine's figure) | OT3-1029, OT3-1148, OT3-1133, OT3-1140, OT3-1121, OT3-1159, OT3-1160 |
| `atlas-retail-mip-chains.md` | P1 | the texture atlas (on by default, live in release 3c) builds nothing on retail data: s1283 got `meshes 0` in Seyda Neen, Balmora and Vivec, because `isAtlasable` wants mip chains down to 4 px and 81% of the 6,245 retail DDS stop at 8 px (5,084 files); only 28% of textured shapes keep UVs in [0,1]. Fixed, the upper bound is 17-19% of all placements, and about a third of Balmora's and Vivec's (lamps, doors, windows, barnacles, cave plants). The stats publish only on success, so they can't say why. s1283's two boots per side differ by up to 62% in frame time and 8% in draws with nothing built. A1 accept the 8 px chains (the rebuild exists), A2 rejection counters, A3 an A/B with the clock pinned and boots alternated, A4 a texture array for tiling shapes (shared with OT3-1073) | OT3-1069, OT3-1074, OT3-1125, OT3-1073 |
