# Materials: from Morrowind's matte Blinn-Phong to "PBR-lite" (Fresnel, normalised highlights, material classes, wetness)

Area: realism track R5 (materials). Priority: **P2**. Goes with OT3-1157 (normal and gloss maps generated in the
browser): that ticket makes the maps; this note is about **what the shader does with them** and where the material
values come from when the data has none. Researched 2026-12-01 (third standing agent) from the shaders and a
read-only scan of the retail texture names.

## Today (code read)

- Lighting is Blinn-Phong: `specularIntensity = pow(max(dot(N, H), 0), shininess)` (`files/shaders/lib/light/util.glsl`),
  **not normalised** (a tight highlight is as dim as a broad one is bright) and **with no Fresnel** (a surface reflects
  the same at a grazing angle as head-on).
- Specular colour and shininess come from `gl_FrontMaterial` (the NIF's `NiMaterialProperty`, specular almost always
  0 in the retail data) or, when a `_spec` texture exists, `specTex.rgb` and `specTex.a * 255`
  (`files/shaders/compatibility/objects.frag:232-245`). Retail ships no `_spec` textures, so **almost nothing in the
  game has a highlight**; only env-mapped gear (glass, enchanted items) shines.
- There is no ambient (indirect) specular: in shade and at night, every surface is perfectly matte.
- Rain changes nothing on surfaces.

## What the data offers

4783 DDS textures in the three BSAs; a first pass of name rules (scratchpad regexes) sorts 42% of them:

| class (by name) | textures | examples | notes |
|---|---|---|---|
| metal, other | 321 | `tx_w_spear_ebony_01`, `tx_art_metal_shaft2` | weapons, armour |
| metal, Dwemer | 128 | `tx_dwrv_capacitor00`, `tx_dwrv_golemvent00` | the most iconic shine in the game |
| wood | 262 | | the rule also caught "wood elf" body textures: exclusions needed |
| stone, rock | 218 | `tx_ma_sulphur_rock01` | |
| terrain ground | 194 | `tx_bc_dirt`, `tx_bc_muck` | |
| cloth, fur | 131 | `tx_rug00` | |
| glass, crystal | 130 | `tx_glass_bottle_blue`, `tx_w_crystal_quillion` | "_ice" caught "apprentice": exclusions needed |
| skin, body | 533 | `tx_b_n_imperial_f_*` | handled by OT3-1150 (skin) |
| water, wet | 57 | | |
| unclassified | 2780 | | the default material |

So a name table is a workable seed but must be curated by hand (the false positives above), as MGE XE does with its
"Statics Classifiers" override file for distant statics.

## Proposal: four changes in the existing per-pixel path

1. **Material classes** (`materials.yaml`, shipped like `meshfixes.yaml`): texture-name globs to `{f0, roughness,
   metal}`; the default for everything else is a rough dielectric (`f0 0.04, roughness 0.85`), which looks like today.
   Dwemer metal `f0 (0.95, 0.64, 0.54)` (copper), roughness 0.45, metal 1; other metals `f0 0.6`, roughness 0.5; glass
   and crystal roughness 0.1; wood 0.7; stone 0.75; wet muck and Bitter Coast mud 0.4.
2. **Normalised Blinn-Phong with Schlick Fresnel**: `spec = F(VdotH) * (s + 8)/8 * pow(NdotH, s) * NdotL`, with
   `s = 2/roughness^4 - 2` (clamped 1..2048) and `F = f0 + (1 - f0) * (1 - VdotH)^5`. A metal tints its highlight with
   `f0` and darkens its diffuse by `(1 - metal)`. The look: Dwemer pipes catch the lamps, polished floors glint at a
   grazing angle, cloth stays matte. Morrowind's palette is untouched (the diffuse texture is the albedo).
3. **Ambient specular**: `ambientSpec = envBRDFApprox(f0, roughness, NdotV) * ambientColour * (1 - roughness)`
   (Karis' mobile approximation, a few ALU): shaded metal and glass are no longer flat.
4. **Wetness from the weather**: a uniform `wetness` (0 dry, 1 soaked) driven by the rain and thunder weathers
   (rises over 30 s of rain, dries over 3 minutes after); on up-facing surfaces of stone, terrain, wood and cloth it
   lowers roughness (`mix(r, 0.15, wetness * up)`) and darkens albedo by up to 25%. Rain then reads as rain on the
   ground, the biggest single "realistic weather" cue, at a few ALU.

With OT3-1157's generated gloss map present, its value multiplies the class roughness (detail inside one material:
mortar matte, stones glossier).

## How-to

Files: `files/shaders/lib/light/util.glsl` (`specularIntensity`), `files/shaders/lib/core/lighting_fragment_impl.glsl`
(`doLighting` passes `f0`, roughness), `files/shaders/compatibility/objects.frag` (:232-249) and `terrain.frag` (the
same block), new `files/data/materials/materials.yaml`, `components/shader/shadervisitor.cpp` (`applyStateSet`, :299, sets the
uniforms where it already reads the diffuse texture's file name, :397 and :463), `apps/openmw/mwrender/sky.cpp` or `weather.cpp`
(the wetness uniform on the scene root), the WebGPU side (`wasm-build/webgpu/`: the
translated objects and terrain programs and `permutations.mjs` when a define is added).

1. `materials.yaml` loader beside the mesh-fix list's (`components/nif/meshfixes.cpp` is the model: parsed once,
   hash map by lower-case texture path, glob entries compiled to a prefix/suffix test); `link-openmw.sh` copies it into
   `fsroot/resources/vfs/materials/` like `meshfixes.yaml` (:148-150).
2. In `ShaderVisitor::applyStateSet`, beside the auto normal/specular lookups, when the diffuse texture's file name matches an entry, add
   `uniform vec3 matF0`, `uniform float matRoughness`, `uniform float matMetal` to the state set; the root state set
   carries the defaults, so unmatched objects cost nothing extra.
3. Shader: replace `specularIntensity`'s body with the normalised, Fresnel-weighted form (keep the old one under
   `#if !@pbrLite` for the A/B); `objects.frag` uses `matF0` when no `_spec` map is bound, the map's rgb when it is.
4. Wetness: `uniform float wetness` set each frame from `WeatherManager` (current weather's rain or thunder flag and
   the transition factor), ramped as above; `objects.frag`/`terrain.frag` apply it with the world-space up component
   of the normal.
5. Settings: `[Shaders] pbr lite = false` (desktop), page `true` on mid and high, `?pbrlite=0` for the A/B; `?wet=0`
   for wetness alone.
6. Tests: a host gtest of the YAML loader (globs, exclusions, the default) and a shader compile test through the
   existing `permutations.mjs` corpus (both defines); frames: s990 views `street` and `ground` by day, a Dwemer
   interior (s1280 `arkngthand`) and a rain run (`setweather:rain`, 60 s in) at Balmora, `?pbrlite=0` against the
   default. Pass: Dwemer metal shows highlights, cloth and dry stone unchanged within 2 levels by day, wet streets
   darker with highlights in rain.

**Cost per tier:** low: off (today's shader). Mid: on without ambient specular (about 15 ALU per lit pixel, under
0.2 ms at 1080p on an iGPU). High: everything (about 25 ALU). Memory: three uniforms per matched state set; the YAML
about 20 KB. Download: the YAML only. **Needs:** engine rebake (shaders and the loader); no peer rebuild.
