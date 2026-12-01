# Glass, Dwemer metal, ebony: the material classes measured (opaque glass that still reads as glass, half-metal for painted textures)

Area: realism track R5 (materials), the follow-up `materials-pbr-lite.md` asked for. Priority: **P2**. Goes with
OT3-1157 (generated normal and gloss maps) and the PBR-lite shader in `materials-pbr-lite.md`; this note fills in the
class table for glass and metal from the retail data, and settles how glass should look when it stays opaque.
Researched 2026-12-01 (eighth standing agent) with a read-only scan of the three ESMs and BSAs (a scratchpad ESM, BSA,
NIF-property and DXT reader; nothing in the repo). Placements are CELL references summed over the three ESMs.

## Today (code and data read)

- **The NIFs hold no usable specular.** `nifloader.cpp:2854-2859` zeroes specular and shininess for every
  Morrowind-version NIF ("Morrowind has its support disabled"). The data agrees in Morrowind.bsa: all 12,399
  `NiMaterialProperty` blocks have specular 0. Tribunal.bsa and Bloodmoon.bsa are different: 6,999 of their 7,016
  material blocks carry specular 0.9 and glossiness 0.25 (2,934 + 3,065), the 3ds Max exporter's default, on everything
  from snow logs (`flora_bm_snow_log_*`) to Sotha Sil's gears. **Turning NIF specular on would give 7,000 Tribunal and
  Bloodmoon shapes the same broad haze and Morrowind's none**, so the class table must come from texture names, as
  `materials-pbr-lite.md` proposed.
- **No gloss slot is ever used.** The `NiTexturingProperty` slots across all 7,319 NIFs: base 25,787, dark 36, glow 20;
  gloss, bump and decal 0.
- **Bethesda's own shine: 34 NIFs carry an `NiTextureEffect` sphere map of `enviro 01`** (64 x 64 DXT1, mean luma
  16 of 255, a dark sky over a lighter floor): glass pauldrons and boots, the ebony cuirass, the silver claymore, the
  daedric battleaxe and longspear, the Telvanni crystals (`in_t_crystal_01`, 102 placements; `_02`, 18), the Council
  Hall, `ex_dwrv_ruin30`, the eleven propylon portals (`active_port_*`). OpenMW draws them (`nifloader.cpp:587-626`, `envMap` in
  `objects.frag:193-212`), but the map is so dark (95% of its pixels under luma 33) that it adds about 0.13 at most. The artists meant these
  things to shine; the engine of 2002 could not show much.
- **Glass is opaque.** The common bottles (`misc_com_bottle_01..15`), goblets (`misc_de_goblet_01..09`) and pots carry
  no `NiAlphaProperty`. Only the lantern glass (`tx_item_pot_glass_*_03`, `tx_glass_de_*` in candle lanterns) is
  blended: DXT3 with alpha 119-128 (47-50% opaque), blend flags 237 (src alpha, inverse src alpha), and 13 (additive)
  for the flame.

## The data

| class (texture names) | textures | with a painted highlight (> 1% of pixels over luma 200) | placements (interior / exterior) | mean albedo (sRGB) | where |
|---|---|---|---|---|---|
| bottles and pots (`tx_glass_bottle_*`, `tx_item_pot_glass_*`) | 13 | **1** | **10,226 / 67** (49 meshes) | (75, 77, 64), sat 0.17 | Vivec 1,471, Ald-ruhn 1,369, Balmora 1,149, Sadrith Mora 422 |
| potion bottles (`tx_bottle_01..10`) | 10 | 5 | 1,618 (19 meshes; ALCH 2,279 with the crocks) | | every shop and dungeon |
| Dwemer (`tx_dwrv_*`, `tx_dwe_*`) | 128 | 30 | **6,049 / 995** (245 meshes) | (92, 73, 54), hue 30, sat 0.41 | Arkngthand 751, Bamz-Amschend 667, Dagoth Ur 333 |
| Sotha Sil (`sotha`) | 12 | 3 | 587 | (84, 70, 47) | the clockwork city (its brass trims are in the bronze row) |
| ebony | 34 | **24** | 270 / 8 | (51, 46, 38), median luma 17, p99 219 | weapons, armour, ore |
| daedric | 59 | 15 | 154 / 0 | (44, 38, 37), hue 11 | the rule also catches 79 daedric-script books |
| glass armour and weapons (`tx_a_glass_*`, `tx_w_*glass*`, crystal) | 37 | 19 | 839 | (51, 63, 46), hue 101 | |
| silver | 30 | **27** | 1,982 / 42 | (90, 88, 87), sat 0.03 | Vivec 382, Fort Frostmoth 212 |
| steel and iron | 99 | 39 | 17,619 | (73, 64, 56) | weapons, lanterns, fittings |
| bronze, brass, copper | 29 | 2 | 5,893 / 287 (2,755 lights) | (80, 67, 35), sat 0.57 | Sotha Sil 910, Vivec 289 |
| gold | 23 | 8 | 541 / 252 | (103, 81, 46) | Urshilaku 96 (the burial treasures) |
| glazed ceramic, redware (`crock`, `redware`, `tx_item_pot_*`, `ceramic`) | ~40 | 3 | ~8,200 | | the rule's "urn" catches the journal's menu textures |

Two readings decide the design:

1. **Bottles have no painted highlight; most metal does.** The six `tx_glass_bottle_*` textures are dark (median luma
   41-63, p99 115-145, no pixel over 200). Ebony (24 of 34), silver (27 of 30) and a quarter of the Dwemer textures
   carry their shine painted into the albedo, lit from a fixed imagined light. A real highlight on top of those makes
   two highlights, one of them in the wrong place.
2. **The albedo is already the metal's colour, lit.** Dwemer is a saturated bronze (hue 30, sat 0.41) at median luma 70.
   A full PBR metal (`metal 1`) drops the diffuse term: in an interior with ambient 0.3 the hemisphere reflection gives
   0.07-0.09 where today's diffuse gives 0.15-0.39. **Arkngthand would turn two to four times darker.** A recognisable
   Dwemer ruin needs a *half* metal.

## What opaque glass looks like with Fresnel and a glint (modelled)

A green bottle (`tx_glass_bottle_green`, albedo luma 0.20) as a cylinder with a round shoulder, 16 px wide,
supersampled 6x6, a lamp up and to the left, today's shader against the G1 shader below (normalised Blinn-Phong,
Schlick Fresnel with f0 0.04, a hemisphere reflection, the lamp widened as an 8-unit sphere at 128 units):

| scene | shader | mean | brightest pixel | pixels over 0.6 (of 710) |
|---|---|---|---|---|
| interior (lamp 1.0, ambient 0.30) | today | 0.170 | 0.26 | 0 |
| | G1, roughness 0.1 | 0.179 | 1.61 | 2 |
| | G1, roughness 0.2 | 0.179 | 1.21 | 4 |
| | G1, roughness 0.3 | 0.179 | 0.75 | 3 |
| day exterior (sun 1.2, sky 0.9) | today | 0.221 | 0.33 | 0 |
| | G1, roughness 0.2 | 0.262 | 1.49 | 4 |

- **The glint does the work, not the rim.** Indoors the reflected room (0.22-0.30) is about as bright as the bottle's
  own shading, so the Fresnel rim adds 5% on average; the glint is a clipped 2-4 px spot. Outdoors the sky in the rim
  lifts the mean by 18% and lines the silhouette.
- **The glint lands on the shoulder and neck, not the body.** On the vertical sides the normal has no up component, so
  a lamp above the eye gives `NdotH` at most 0.987 and `0.987^1200 ~ 0`; the highlight sits where the shoulder turns
  toward the lamp, which is where it sits on a real bottle. A body glint needs the lamp at eye height or a rougher
  surface; do not tune roughness up to force one.
- **Thick dark glass with liquid is nearly opaque in life.** Morrowind's bottles are painted dark green, brown and blue
  (wine, flin, greef). Opaque with a sharp glint and a sky rim is the physically right look for them; see-through glass
  is right only for the pale vessels (G3).
- **The glint aliases.** With roughness 0.1 the lobe is narrower than a pixel on a 16 px bottle, so it sparkles on and
  off as the bottle or the camera moves. Geometric specular anti-aliasing (Kaplanyan and Hill 2016, a few ALU)
  widens the roughness by the screen-space change of the normal.

## Proposal

**G1. An opaque glass class.** `f0 0.04`, roughness 0.15, metal 0, through the PBR-lite path. Add three things to that
path, which every class then shares:
- *sphere lights:* `alpha' = min(1, alpha + lightRadius / (2 * distance))` with `lightRadius` = 8 units for lights
  (Karis 2013), so a lantern makes a glint, not a needle;
- *specular AA:* `alpha^2 += min(2 * (dot(dFdx(N), dFdx(N)) + dot(dFdy(N), dFdy(N))) * 0.25, 0.18)` before the
  exponent is built;
- *a hemisphere reflection* in world space: `env(R.z) = mix(ground, mix(horizon, sky, saturate(2 * R.z)),
  smoothstep(-0.3, 0.0, R.z))`, with `sky` the weather's sky colour, `horizon` the fog colour and `ground` the ambient
  times 0.5 outdoors; indoors `sky = horizon = ambient` and `ground = ambient * 0.5`. Scaled by the env BRDF
  (`materials-pbr-lite.md` item 3), so rough surfaces get little of it.

**G2. Light through glass.** For glass only: `trans = albedo * lightColour * pow(saturate(dot(V, -L)), 4) * 0.6` per
light, added to the diffuse. A bottle between the eye and a lamp glows its own colour, and the lantern glass
(`tx_item_pot_glass_*_03`, `tx_glass_de_*`), lit by its own flame from inside, glows instead of reading as a flat
amber sheet. A few ALU, and only on glass pixels.

**G3. See-through pale vessels (high tier).** The pale potion vessels (`tx_item_pot_glass_{blue,peach,yellow}_0[12]`,
`misc_bowl_glass_*`, `misc_flask_0[1-4]`: about 1,700 placements) only: premultiplied alpha (`ONE, ONE_MINUS_SRC_ALPHA`)
in the transparent bin, depth write off, both faces drawn so the back wall tints a second time, alpha 0.45 + 0.4 x the
Fresnel term (rims turn solid as real glass does), the glint and G2 added at full strength. The dark bottles stay G1.
Not on mid or low: blended items need sorting, and a shop shelf of 40 vessels is 40 sorted draws.

**M1. Half-metal for painted textures.** For the metal classes, keep `(1 - 0.5 * metal)` of the diffuse and tint the
specular with the albedo's chroma at the class's brightness: `specColour = f0Lum * albedo / max(luma(albedo), 0.05)`.
Dwemer stays bronze and stays as bright as today, and its pipes and gears catch the lamps in their own colour.

**M2. A painted-highlight flag.** For a texture with a painted highlight (a list computed offline from the retail
textures and shipped as names only: 30 Dwemer, 24 ebony, 27 silver, 19 glass armour, 15 daedric, 39 steel and
iron...), the class's specular strength times 0.35 and its roughness plus 0.15: the added highlight is a soft sheen
that moves with the light, and the painted one stays the main one.

**M3. Keep the NIF's own shine.** Where a shape already has an `envMap` (the 34 `enviro 01` NIFs; six more are
werewolf and spell effects), skip the hemisphere
reflection and multiply `envMapColor` by 2.5, so Bethesda's sheen is finally visible and is not doubled. Scale only the NIF's
uniform (`nifloader.cpp` 626), never the enchantment glow's: `effects-enchant-glow-lit-or-emissive.md` G1 moves the
glow to its own `glowMap` and `glowMapColor`, so the two no longer share a name.

**Class values** (`f0` as linear luminance or colour, roughness, metal):

| class | f0 | roughness | metal | painted list applies | note |
|---|---|---|---|---|---|
| dark bottles, goblets | 0.04 | 0.15 | 0 | no | G1 + G2 |
| pale vessels | 0.04 | 0.10 | 0 | no | G3 on high, G1 otherwise |
| lantern and candle glass | 0.04 | 0.20 | 0 | no | G2 matters most |
| potion bottles `tx_bottle_*` | 0.04 | 0.20 | 0 | yes (5 of 10) | labels and corks share the shape: the class only on the bottle's texture |
| Dwemer, Sotha Sil | 0.55 | 0.45 | 0.5 | no (architecture `tx_dwrv_*`: its bright specks are grit, so a grit roughness floor instead); yes (gear `tx_a_*`, `tx_w_*`) | M1; the verdigris trims at roughness 0.7 (corrected in pass 14 after `materials-painted-highlights-by-class.md`) |
| ebony | 0.06 | 0.25 | 0 | yes | black volcanic glass, a neutral highlight |
| daedric | 0.08 | 0.35 | 0.2 | yes | books excluded |
| glass armour, crystal | 0.05 | 0.15 | 0 | yes | M3 on the pieces with `enviro 01` |
| silver | 0.9 | 0.35 | 0.5 | yes | |
| steel, iron | 0.55 | 0.5 | 0.5 | yes | lantern iron at roughness 0.65 |
| bronze, brass, gold | 0.7 | 0.4 | 0.5 | gold only | |
| glazed ceramic, redware | 0.04 | 0.35 | 0 | no | unglazed redware stays default |

**Exclusions the name rules need:** `daedric` books (`tx_book_*daedric*`), `urn` in `journal`, `ice` in
`apprentice` (from the earlier note), `wood` in `wood elf`, `glass_6th` and `obsidian` (the Sixth House's black glass:
ebony-like, roughness 0.3), the window glass `tx_glass_amber_02` (handled by `windows-daylight-night-glow.md`).

## How-to

Files: everything in `materials-pbr-lite.md`'s how-to (the `materials.yaml` loader beside `components/nif/meshfixes.cpp`,
`components/shader/shadervisitor.cpp` `applyStateSet`, `files/shaders/lib/light/util.glsl`,
`files/shaders/lib/core/lighting_fragment_impl.glsl`, `files/shaders/compatibility/objects.frag`), plus
`components/sceneutil/stateupdater.hpp/.cpp` (`SharedUniformStateUpdater`, which already carries the wind and the
player position: add `envSky`, `envHorizon`, `envGround`), `apps/openmw/mwrender/renderingmanager.cpp` (set them
beside `setWindSpeed` at :774, from `mSky->getSkyColor()`, the fog colour and the ambient; indoors from
`configureAmbient`, :551), and the WebGPU translation (`wasm-build/webgpu/`, the objects program and
`permutations.mjs` for the new defines).

1. **Class defaults, not a per-texture list** (changed in pass 14 after `materials-painted-highlights-by-class.md`, which
   showed the 1%-over-luma-200 test flags grit): `painted` is a property of the class (gear metal and gear glass yes,
   chitin and bone x0.6, hair x0.5, Dwemer architecture and architecture metal no), plus that note's 29-name
   `painted-except` list and its `grit` list, generated once by a host tool in `server/tools/` or `wasm-build/` and
   committed as names only. Write the class globs, the exclusions and the two lists into
   `files/data/materials/materials.yaml` (about 25 KB).
2. **Loader and uniforms:** as `materials-pbr-lite.md` steps 1-2, with the extra fields `painted`, `glass` (G1/G2) and
   `seeThrough` (G3). Unmatched textures take the root defaults (`f0 0.04, roughness 0.85, metal 0`), which shade as
   today.
3. **Shader:** in the PBR-lite `specularIntensity`, add the sphere-light widening (light radius from a constant: 8
   units), the specular AA line, the class's `painted` scale; in `objects.frag`, the hemisphere reflection (view-space
   `R` to world with `mat3(osg_ViewMatrixInverse)`, already declared in `objects.vert`; pass it as a varying or declare
   it in the fragment shader), G2's transmission inside the per-light loop under `#if @glassClass` (a define so other
   objects pay nothing), M1's diffuse keep and chroma tint, M3's `envMapColor` scale.
4. **G3 state:** in `ShaderVisitor::applyStateSet`, for a `seeThrough` texture on the high tier, set the state set's
   blend function to `ONE, ONE_MINUS_SRC_ALPHA`, `setRenderingHint(TRANSPARENT_BIN)` (as `nifloader.cpp:2301` does for
   NIF alpha), a `Depth` with write off, cull face off, and define `@premultipliedGlass` so the shader writes
   `rgb * a`. Skip it when the NIF already has an `NiAlphaProperty` (the lanterns).
5. **Settings:** `[Shaders] pbr lite` (from `materials-pbr-lite.md`) gates all of it; `see through glass = false`
   (desktop default), page `true` on high only; `?glass=0` turns G1-G3 off for the A/B, `?painted=0` drops M2.
6. **Tests:** a host gtest of the loader with the exclusions (`tx_book_daedric_*` is not daedric metal,
   `menu_*journal*` is not ceramic) and of the painted flag; the shader through the `permutations.mjs` corpus with
   `@glassClass` and `@premultipliedGlass` on and off; frames on s1280's interiors: `balmora-mages` and
   `vivec-waistworks` (shelves of bottles and potions under many lamps) and `arkngthand` (Dwemer), `?glass=0&pbrlite=0`
   against the default, the turn sequence for the glint's flicker (a glint that blinks between consecutive 200 ms
   frames while nothing moves means the AA line is missing), and a Seyda Neen street frame at noon for the sky rim.
   **Pass:** bottles show a glint on the shoulder and a lit rim outdoors; Arkngthand's mean luma within 5% of today
   (M1 kept the brightness) with highlights on pipes; no painted-highlight texture shows two equal highlights; G3 vessels
   show the shelf behind them on high only.

**Cost per tier.** Low: none (PBR-lite off). Mid: G1, G2, M1-M3 inside the PBR-lite budget, plus 6 ALU for the
hemisphere and 4 for the specular AA, and G2 only on glass pixels: under 0.05 ms at 1080p on an iGPU. High: G3 adds
one sorted, blended draw per pale vessel in view (a shop shelf: 10-40) in place of an opaque one, and its back faces.
Memory: three vec3 uniforms on the root; the YAML about 25 KB. Download: the YAML. Licences: the names and numbers are
measurements of the player's own retail files, no texture content is shipped; the techniques are published (Schlick
1994, Karis 2013, Kaplanyan and Hill 2016). **Needs:** an engine rebake (shaders, loader, the uniforms); no peer
rebuild (the peer renders nothing).
