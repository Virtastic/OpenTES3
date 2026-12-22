# Looks: remaining gaps versus a well-modded desktop OpenMW (pass 317)

Area: looks (all). Notes only (OT3-1065). Head read: `9a8c20571`. Multiplayer impact: none for every item
below (all client-local rendering; weather and time already come from the server).

Question: now that WebGPU stability is planned (`webgpu-plan-after-hf15.md`, hotfix 16/17), what still separates
our look from a desktop OpenMW with a modlist like MOMW "Total Overhaul" (distant statics, sky/weather packs,
lighting tweaks, shiny/normal packs, grass), **excluding anything already in a note or in hotfix 16**?

## 1. Already covered (checked this pass, not repeated)

| modded-desktop feature | where we have it |
|---|---|
| Distant statics / object paging at high view distance | `archive/meshes-distant-land-objects.md`, hotfix 16 r3-39 (`hotfix16-plan.md`) |
| Lamps and banners beyond the active grid | `paging-lamps-banners-beyond-active-grid.md` |
| Grass (Remiros/Vurt groundcover look) | round 4 procedural groundcover from vanilla flora (`round4-candidates.md`), grass default decision in hotfix 16 |
| Sky packs (Skies .IV style), cloud repetition, sun glare, moons/stars, scattering | `sky-weather-tiers-and-shared-sky.md`, `archive/clouds-filtering-repetition-detail.md`, `archive/night-sky-moons-stars.md`, `archive/sky-scattering-from-weather-colours.md`, r3-42 stars |
| Shiny/normal packs (Intelligent Textures, Normal maps) | generated normal/gloss + PBR-lite (`pbr-genmaps-default.md`, `archive/normals-generated-quality.md`) |
| Mesh fixes (Morrowind Optimization Patch, Patch for Purists' meshes) | OT3-1131 served-mod route (`archive/meshes-mop-served-mod.md`) |
| Lighting mods (light limits, flicker, interior ambient, Glow in the Dahrk windows) | `archive/lighting-*.md`, `archive/windows-daylight-night-glow.md`, round 5 (`round5-interior-lighting.md`) |
| Storms, rain wetness, lightning lighting the sky | `archive/rain-storm-wet-world-lightning.md` (R2-R6), `archive/storms-ash-blight-particles-veils.md` |
| Wind sway, shore tint, SMAA, contact shadows, interior shafts | hotfix 16 r3-40/41/43, round 4 |
| Terrain transitions, anti-tiling mottling | `terrain-texture-transitions-height-blend.md` |
| Texture replacer packs and their licences | `textures-web-formats-replacers-roadmap.md` section 3 (hosting any third-party pack: **do not** without written permission) |

## 2. Gaps found (ranked)

| # | gap | what we have now | improvement | cost | renderers | rebake | licence | priority |
|---|---|---|---|---|---|---|---|---|
| 1 | **Sea state ignores the weather** | `water.frag:19-26,47-48`: `BIG/MID/SMALL_WAVES`, `WAVE_SCALE`, `WIND_DIR (0.5,-0.8)`, `WIND_SPEED 0.2` are constants; only `rainIntensity` (`water.cpp:279`) raises mid/small waves. A Thunderstorm or Blight storm sea is as calm as Clear. The weather already has `mWindSpeed` (`weather.cpp:175`) and hotfix 16 r3-40 adds a wind direction for sway | one `uniform vec3 waterWind` (dir.xy, strength) set from the weather's wind speed and the r3-40 wind direction; scale BIG/MID strength 1x..2.5x, `WIND_SPEED` 0.2..0.6, `WAVE_CHOPPYNESS` 0.05..0.12, eased over the weather transition. Sea, lakes and the specular glint all follow the storm; foam/shore (r3-41) can key off the same strength | S (0.5 day); 0 ms (three MADs); 0 MB | both: a uniform, no new define, so **no new WebGPU pipeline key** (add the field to the WGSL water uniform block) | engine | n/a (code only) | **P1 look** |
| 2 | **Grass does not take the ground's colour** | `groundcover.cpp:228-236` stores only position + scale per instance; the ground uses terrain vertex colours (baked shade, `archive/terrain-vertex-colour-baked-shade.md`) and blend layers, so grass is uniformly bright on dark or shaded ground: the "pasted on" look that desktop grass mods hide with tuned textures | at instance build, sample the land's vertex colour (ESM LAND VCLR, already in memory for the cell) at each instance and store it in the instance array's spare channel or a second Vec4Array; multiply grass albedo by it (and fade toward it at the far grass distance so the edge vanishes) | S-M (1 day); CPU at cell load +<1 ms per cell; +16 B per instance | both; WebGPU: a second instance attribute changes the groundcover vertex layout (one new pipeline key per groundcover permutation; add to the key checker W1) | engine | clean (vanilla data) | **P1** once grass is on by default (hotfix 16 decision) |
| 3 | **Far sea tiles visibly** | the water normal map repeats at `WAVE_SCALE 75` to the horizon; at high's 24576 view distance the repeat reads as a grid on calm days (s994 far shore frames) | blend the normal toward flat and a 4x larger-scale octave beyond ~6000 u (`length(worldPos - cameraPos)`), like the existing `WOBBLY_SHORE_FADE_DISTANCE`; reflection then dominates far out, as on desktop with high view distance | S (0.5 day, same edit as 1); +1 texture fetch far out only | both, uniform/constant only, no new key | engine | n/a | P2 (ship with 1) |
| 4 | **No puddles in rain** | OT3-1216 (wet surfaces: darker, glossier) is a material change; flat ground never pools, while modded desktop shaders (and screenshots players compare to) show standing water | in the terrain shader on mid/high: puddle mask = noise(world xy, 1 layer) x flatness (normal.z > 0.97) x `rainIntensity` accumulated with a slow dry-out; inside the mask, flatten the normal, darken albedo, take the sky-only reflection (row 22 / OT3-1692 texture) and add the existing ripple map. Interiors and roads under roofs excluded by the existing rain occlusion | M (2 days, after OT3-1692 sky RTT); +0.2-0.4 ms on mid (est., terrain pixels only) | both; WebGPU: one terrain define (`@puddles`) = 1 new terrain key per tier | engine | clean (procedural) | P2 |
| 5 | **Interior light shafts have no dust** | hotfix 16 / round 4 brings god-ray shafts indoors on mid, but they are empty | a small osgParticle system (64-128 sprites, additive, soft-faded) spawned only inside the shaft volume of the strongest window/sun shaft per interior, lit by the shaft colour; off on low | S-M (1 day); +1 draw, <0.1 ms | both; additive particle uses an existing particle key (verify with the key checker) | engine | clean | P3 |
| 6 | **Moonlight casts no shadow** (pass 322: wrong. Shadows are on at night, from an unseen sun; see [`night-light-from-masser.md`](night-light-from-masser.md)) | the night shadow uses the night light direction (`archive/shadows-night-light-and-band.md`) but the sun shadow fades out at night on most tiers, so a full-Masser night is flat | keep the shadow map on at night when either moon is full and the sky is Clear/Cloudy, at 0.35 strength, bluish; reuse the sun cascade | S (0.5 day); same cost as day shadows (already budgeted) | both | engine (+ page tier flag) | n/a | P3 |

Not proposed: birds/insects/fireflies (not vanilla content; modded lists add them via third-party assets), lens
dirt / film grain / vignette (not the Morrowind look, the maintainer keeps the screen clean), hosting any
third-party asset pack (licence, see the texture roadmap).

## 3. Licence status of the asset side (from memory, verify before any use)

| asset family | typical licence | for us |
|---|---|---|
| MOP / Patch for Purists meshes | permissive with credit, per-author permissions | operator-mod route decided (OT3-1131); nothing new |
| Intelligent Textures, HD texture packs | author permission, no third-party hosting | do not host; procedural genmaps already cover the look |
| Remiros/Vurt groundcover, Vurt trees | author permission, no redistribution | do not host; gap 2 + round 4 procedural grass instead |
| Skies .IV and similar sky packs | author permission | do not host; sky notes cover a procedural path |
| OpenMW example suite / CC0 noise textures | GPL / CC0 | usable for gap 4's noise if a texture is wanted (a hashed noise needs no asset) |

Every gap in section 2 is **procedural or data-only from the player's own vanilla files**, so none needs a licence.

## 4. Apply order and proof

1 + 3 together (one water edit; proof: s994 far shore in Clear and Thunderstorm, s1280 water poses, both renderers,
no new `missModules` in telemetry), then 2 (after the grass default; proof: grass on dark Ashlands and Bitter Coast
frames, groundcover key added to the key checker), then 4 (after OT3-1692), 5 and 6 as a small later batch.
All need an engine rebake; none touches the server.
