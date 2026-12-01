# Windows: daylight through interior panes, lamp glow from town windows at night, and light shafts

Area: realism track (lighting, interiors; the R3 god-rays row for interiors). Priority: **P2**. Goes with
`lighting-interior-quality.md` (lamp falloff and leaks), `materials-pbr-lite.md` (material classes from texture
names) and OT3-1071 (the light cut). Researched 2026-12-01 (sixth standing agent) from the engine code and a read-only
pass over the three masters and their BSAs: every interior and exterior reference, and the window meshes' textures and
materials (a small ESM/BSA/NIF reader in the scratchpad; nothing copied, nothing written to the repo).

## Today (code read)

- **A window looks the same at noon and at midnight.** Every window pane in the game is an opaque textured face with
  material emissive 0 and no alpha property (amber glass `tx_glass_amber_02` on Velothi and Redoran windows,
  `Tx_MH_window_01` in Mournhold, `tx_S_windowpane` / `tx_S_window02` in Skaal Village, `tx_window_pane` and
  `tx_window_diamond_01` on Imperial buildings). Inside, it is lit by the room's ambient and lamps like the wall
  around it; outside, by the sun or the night light like the wall around it.
- **The interior "sun" ignores the hour.** `RenderingManager::configureAmbient` (`renderingmanager.cpp:582-590`) sets
  the directional light from the cell's AMBI directional colour along a fixed vector (`interiorSunPos`, commented
  "total nonsense but it's what Morrowind uses"). Vivec's plazas get an orange 80,40,0; the Mournhold manors almost
  nothing (26,23,21). Nothing in an interior changes between day and night.
- **The engine already knows the hour and the weather indoors.** `WeatherManager::update` (`weather.cpp:800-830`) keeps
  running weather transitions in interiors and sets `mNightDayMode = InteriorDay` when it is day and the current
  weather's glare view is at least 0.5 (Clear, Cloudy). Morrowind uses that mode for `NightDaySwitch` nodes, but no
  vanilla mesh has one (none of the BSAs' NIFs contains a switch node), so it changes nothing today.
- **No light shafts, no dust.** There is no volumetric or billboard light anywhere indoors. The cobwebs
  (`furn_web00` / `furn_web10`, 156 placements) are sorted-blended without an alpha test (`NiAlphaProperty` 0xED).

## What the data holds (measured)

**Interior windows.** 16 window objects, **195 placements in 68 of the 1328 interiors (5%)**:

| town | interiors with windows | examples (windows) |
|---|---|---|
| Vivec | 34 | St. Olms Plaza (8), Hlaalu Plaza (7), St. Delyn Plaza (7), Foreign Quarter, Redoran and Telvanni Plazas (4 each) |
| Mournhold | 16 | Godsreach (39, a quasi-exterior), Velas Manor (8), Craftsmen's Hall (7), Llethan Manor (6) |
| Ald-ruhn | 6 | Guild of Fighters (6) |
| Skaal Village | 5 | the houses (closed Nordic windows with shutters) |
| Molag Mar 3, Gnisis 2 (Barracks: 4 windows), Balmora 1, Maar Gan 1 | | |

The panes come in four styles: Velothi (`ex_velothi_window_01`, used inside the Vivec cantons, 73 placements), Mournhold
(`in_mh_window_01`, `ex_mh_window_01`, `_03`), Redoran (`in_redoran_window_01`, `in_redoran_window2_01`,
`ex_redoran_window_02`) and Skaal (`ex_s_window`, `ex_s_window_closed`, `ex_s_window01_closed`). The five Mournhold
quasi-exteriors (Godsreach, Great Bazaar, Plaza Brindisi Dorom, Royal Palace: Courtyard, Temple Courtyard) have a real
sky, so their windows are facades seen from outside.

**Exterior windows.** At least **289 exterior placements of 36 objects** carry window glass (by texture name; house
meshes that paint their windows into a wall texture are not counted; pass 12 found none do): `ex_hlaalu_win_01` (37, Balmora, Suran),
`ex_redoran_window_02` / `_01` (29, Ald-ruhn, Maar Gan), `ex_common_window_01` to `_03` and the dormers (48, Pelagiad,
Caldera, Ebonheart), `ex_velothi_tower_01` (12), Skaal windows (11); the rest are lanterns (`light_com_lantern_*`,
about 100), which already carry a light and are left alone.

**Pass 12/13 addendum: the full exterior list is 319 placements, by texture.** The twelve most-placed town facade
textures (Hlaalu, Imperial, Redoran, stronghold plaster, Vivec base) were decoded: no window is painted into any of them,
so the window meshes are the whole scope. By texture: `tx_glass_amber_02` 109 (`ex_hlaalu_win_01` 40,
`ex_redoran_window_02` 22, Velothi towers), `tx_win_weather00` 89 (`ex_stronghold_window00`, the Imperial forts),
**`tx_shack_screen` 64 (the `ex_de_shack_*` shacks of Seyda Neen, Hla Oad and the fishing villages)**,
`tx_window_diamond_01` 54 (`ex_common_window_*`, dormers), `tx_s_shutters` 3. The 289 above left out
`tx_win_weather00` and `tx_shack_screen`; W4's texture list takes both. The shacks matter most: they are the first
windows a new character sees at night. A shack screen is a slatted shutter, not glass, so it takes a dimmer, broken
glow (`0.35` instead of `0.6`, the hash lighting 50% rather than 70%), and the stronghold windows (forts, mostly
unoccupied at night) take 30%.

**Glass elsewhere** is bottles and pots (about 3,000 placements of `tx_glass_bottle_*` and `tx_item_pot_glass_*`), all
opaque. That belongs to the materials note's class table (a `glass` class: high gloss, strong Fresnel), not here.

## Proposal

**W1 (P2). Interior panes carry the daylight.** A pane texture on an interior window emits the outdoor light of the
hour and weather: warm amber at noon through `tx_glass_amber_02`, grey under overcast, nothing at night. Emission =
`daylight * paneAlbedo * k`, where `daylight` is the weather's sky colour mixed with its sun colour for the current
hour (the same `calculateWeatherResult` the exterior uses), `k` about 1.5 so a sunlit pane is the brightest thing in a
dim room (with the HDR scene of OT3-1110 it can exceed 1 and bloom softly, OT3-1107). The leading and frame stay
unlit because the emission is scaled by the texture's own luminance. **Cost:** one uniform and a few ALU on pane
pixels only. **Look:** windows that read as windows; the time of day becomes visible from inside for the first time.

**W2 (P2). A light from each window cluster.** One point light per window (windows closer than 300 units merged into
one), placed 64 units inside the pane, radius 384, colour `daylight * glassTint` (amber for the amber glass), switched
by the same day factor as W1. It brightens the floor and walls under the windows by day and goes dark by night, so
the room's own lamps carry the night. Counted against the per-object light limit like any lamp (OT3-1071's stable cut
decides which lights win). The worst rooms: Velas Manor 8 windows (3-4 lights after merging), St. Olms Plaza 8.
**Cost:** at most 4 extra lights in a handful of rooms; none in the 95% of interiors without windows.

**W3 (P3, high tier). Light shafts with dust.** For each interior window, a generated shaft mesh at cell load: the
pane's outline extruded into the room along a fixed slant (the inward normal tilted 40 degrees down, 600 units long),
drawn additively with an edge fade (`alpha = (1 - |dot(N, V)|)^2` so the volume has no hard sides), a fade along its
length, and a soft depth fade where it meets the floor (the effects note's S3 soft-billboard term). Strength =
`daylight * sunVisibility` (Clear and Cloudy only; none under overcast, rain, ash or blight), so on a clear morning
the Vivec plazas get the cathedral look and an overcast day stays flat. Optional dust: 20-40 slow additive motes inside
each shaft on high. **Cost:** one draw per shaft (at most 8 in the worst room) and the fill of large additive quads
close to the camera (about 0.1-0.3 ms on an integrated GPU when standing in a shaft); nothing in rooms without windows.

**W4 (P2). Town windows glow at night.** Outside, the same glass textures emit lamp light at night: a warm
`(1.0, 0.78, 0.47) * 0.6`, ramped in over the sunset (18:00-20:00) and out over the sunrise. Not every window: a hash
of the reference's id lights about 70% of them at dusk and puts them out one by one between 23:00 and 02:00, so a town
at midnight has a few lit windows rather than all or none. Balmora, Ald-ruhn, Pelagiad, Caldera and Ebonheart read as
inhabited at night, which is also a navigation aid in the dark (OT3-1113's readability problem, solved by content
rather than gamma). With the HDR scene and bloom on high, the panes bloom faintly. **Cost:** as W1. The community
equivalent, "Glow in the Dahrk", does this by replacing meshes (Nexus, permissions not checked: it is not needed,
since this proposal works on the player's own meshes and ships no art).

**W5 (P3). Cobwebs.** Add `furn_web00` and `furn_web10` to the mesh-cost tool's alpha check (`server/tools/mesh-cost.mjs`
`--alpha-fixes`): if their texture alpha is binary enough, they join the OT3-964 alpha-test block like the flora; if
soft, they stay blended (they are few, so the sort cost is small either way).

**Not proposed:** a real interior sun direction (Morrowind's fixed diagonal is how every interior was lit by its
authors; turning it would change 1,300 rooms), screen-space god rays indoors (the exterior OT3-1115 pass needs the sun
on screen; indoors there is no sun disc), and window reflections (the panes are opaque art).

## How-to

Files: new `openmw/files/data/windows/windows.yaml` (copied into `fsroot/resources/vfs/windows/` by
`wasm-build/link-openmw.sh` like `meshfixes.yaml`), `openmw/components/nifosg/nifloader.cpp` (where a shape's base
texture is known), `openmw/apps/openmw/mwworld/weather.cpp` and `.hpp`, `openmw/apps/openmw/mwrender/renderingmanager.cpp`
(`configureAmbient` `:550-590` and the per-frame update), `openmw/apps/openmw/mwrender/objects.cpp` (W2 lights and W3
shafts at cell load), `fsroot/resources/shaders/compatibility/objects.frag` and its `openmw/files/shaders/compatibility/`
mirror, `wasm-build/webgpu/permutations.mjs`, `play/index.html` (TIER and `?` switches), `wasm-build/drawup.mjs`.

1. **Data.** `windows.yaml`: `panes:` a list of `{texture, tint: [r,g,b]}` (the seven glass textures above plus
   `tx_win_weather00`, `tx_shack_screen` and `tx_s_shutters` from the addendum: amber `[1.0, 0.72, 0.35]`, the
   others near white; each entry may carry `glow` and `litShare` for W4: shack screens `0.35` / `0.5`, stronghold
   windows `0.6` / `0.3`, the rest `0.6` / `0.7`), `lantern-exclude:` the lantern meshes. A host gtest for the parse.
2. **Mark the panes at load.** In the NIF loader, when a shape's base texture is in `panes`, add the define
   `@webWindowPane` to its StateSet and a `windowTint` uniform. No per-placement data is needed for W1; W4 needs the
   reference's hash, which `objects.cpp` sets as a per-object uniform `windowLit` (0 or 1, re-rolled from the
   reference id and the in-game day, so the pattern changes nightly but is stable within a night).
3. **The daylight value.** `WeatherManager`: in the `!isExterior` branch, still compute the weather result for the
   hour (the function the exterior branch calls), and expose `getInteriorDaylight()` = `lerp(skyColour, sunColour, 0.5)
   * dayFactor`, `dayFactor` = 1 between sunrise end and sunset start, ramped over the sunrise and sunset durations
   (6-8 and 18-20 from the fallback table), 0 at night; and `getTownGlow()` = `1 - dayFactor`. RenderingManager sets two
   uniforms per frame: `windowDaylight` (interiors) and `windowNight` (exteriors).
4. **Shader (W1, W4).** In `objects.frag` under `@webWindowPane`: `float lum = dot(diffuseColor.rgb, vec3(0.2126,
   0.7152, 0.0722)); vec3 e = windowDaylight * 1.5 + vec3(1.0, 0.78, 0.47) * 0.6 * windowNight * windowLit;
   gl_FragData[0].rgb += e * windowTint * diffuseColor.rgb * smoothstep(0.15, 0.5, lum);` before fog.
   RenderingManager zeroes the uniform that does not apply (`windowNight` indoors, `windowDaylight` outdoors and in
   the five quasi-exteriors, whose panes are facades), so the shader needs no interior flag. Keep it out of the shadow
   and reflection passes. The same in the WGSL permutation (`permutations.mjs`), regenerated by WG5.
5. **W2 lights.** In `objects.cpp` at interior cell load: collect the pane shapes' world bounds per reference, merge
   clusters within 300 units, add one `SceneUtil` light per cluster (radius 384, colour from the tint, a light
   callback that multiplies by `windowDaylight` each frame). Behind `[Lighting] web window lights` (page
   `?winlight=0`).
6. **W3 shafts (high).** At interior cell load, per cluster: build the extruded outline (the pane's four extreme
   corners in the pane plane, pushed 600 units along the inward normal rotated 40 degrees down; inward = the side
   facing the cell's bounds centre), a new `shaft.vert/frag` pair (edge fade, length fade, depth fade from the
   scene depth the soft-particle path already binds), additive, depth test on, depth write off, in the transparent
   bin. `[Lighting] web window shafts` (`?shafts=0`), high tier only.
7. **Frames.** Add interior entries to s1280's `wasm-build/drawup.mjs` PLACES the way s992 has its interior view:
   Vivec, St. Olms Plaza and Ald-ruhn, Guild of Fighters, each at hours 9, 13 and 23, Clear and Overcast; and an
   exterior entry in Balmora (`ex_hlaalu_win_01` facades) at 21:00 and 01:00. A/B with `?winlight=0&shafts=0` and the
   define off (`?winpane=0`). Pass: no change at all in interiors without windows (pixel diff 0 on s992's interior
   view, Caius Cosades' house), panes brighter by day than by night, the Balmora frame at 21:00 has lit panes and
   at 01:00 fewer; s1001-style parity between renderers (ssim >= 0.80). The look is the maintainer's call on the
   s990 sheet.

**Cost per tier:** low: W1 and W4 only (a few ALU on pane pixels, under 0.01 ms; one uniform). Mid: W1, W2, W4 (up to
4 extra lights in about 20 rooms, nothing elsewhere). High: all, W3 adding 0.1-0.3 ms on an integrated GPU only while
standing in a shaft. Memory: a few KB of YAML and shaft meshes. Download: the YAML. **Needs:** engine rebake (loader,
weather, shaders) and the WG5 regeneration; no peer rebuild (the peer draws nothing).
