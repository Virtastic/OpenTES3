# The enchantment glow: lit like a reflection on the web, so it fades out in the dark places it was made for

Area: effects, materials, lighting. Priority: **P1** (G1: the glow is added after lighting again, as an emission,
while the NIF reflections stay lit: free, restores the vanilla look and the loot cue in dark tombs), **P2** (G2: the
first glow on a mesh compiles a new program mid-play; measure it, then compile those variants at load), **P3** (G3: a
small HDR gain so the caustic crests reach the bloom on high, after OT3-1110/1107). Researched 2026-12-01 (twenty-eighth
standing agent, pass 31): code on `OpenTES3` (`3374003f1`) and the retail ESMs and BSA (Morrowind, Tribunal, Bloodmoon),
read with pure-Python scratch readers; no frame exists yet. Finding 6 corrected and counted in pass 32. Related: `materials-glass-metal-classes.md` (M3 scales the
NIF's own `envMapColor`), `effects-spells-in-depth.md`, `lights-mood-negative-darkness-daylight.md`, OT3-1110 (HDR),
OT3-1107 (bloom).

## Today

1. **One shader path for two different things.** `SceneUtil::addEnchantedGlow` (`components/sceneutil/util.cpp`
   202-239) puts the glow on as a texture named `envMap` with an `envMapColor` uniform, the same name and uniform the
   NIF loader uses for Bethesda's sphere-map reflections (`NiTextureEffect`, `nifloader.cpp` 623-626: the 34
   `enviro 01` NIFs of the glass note). The shader cannot tell them apart.
2. **The page turned on `apply lighting to environment maps = true`** (`play/index.html` 3423-3425: "env-mapped gear
   (glass armor, enchanted items) is shaded by scene lighting instead of glowing fullbright in dark rooms"), so
   `@preLightEnv` is 1 (`renderingmanager.cpp` 246) and `objects.frag` adds the env term *before* the multiply by
   `lighting` (lines 217-219 against 251-253). Right for a reflection; wrong for the glow, which is magic, not a
   reflection of the room. The upstream default is `false` (`settings-default.cfg` 494), so the web build is the one
   that dims it.
3. **What the glow is:** 32 frames `textures/magicitem/caust00-31.dds` (32 x 32 DXT1, 3 mips, 800 bytes each), cycled
   at 16 frames a second (`GlowUpdater::apply`, `time * 16 % 32`), sphere-mapped from the view reflection
   (`objects.vert` 120-125), times the colour of the enchantment's first effect (`Class::getEnchantmentColor`, the
   `MGEF` colour). The frames are dark with thin bright crests: mean luma 0.051-0.079 (p50 0.069), peak 0.55, so the
   glow is a sparse moving net of lines, the familiar Morrowind shimmer. The colours are bright: luma p50 0.84 over
   the non-scroll items (the commonest is (166, 224, 255), 178 records: the pale blue of the frost and restoration
   schools; then fire orange, 73).
4. **Who carries it** (retail ESMs, records after the expansions' overrides):
   - 981 enchanted item records: 389 weapons (297 on strike), 126 armour, 332 clothing (62 constant), 134 scrolls.
   - **553 placed in the world** (240 scrolls, 193 weapons, 72 clothing, 48 armour; `ObjectAnimation` gives every
     one the glow, `animation.cpp` 2146-2148). **546 of them are indoors**, and the interiors' own ambient (`AMBI`) is
     p50 0.063 luma, 67% under 0.15: tombs, Telvanni towers, Mournhold's vaults. Example: the Dagger of Judgement in
     Andrano Ancestral Tomb (ambient 0.039), near Pelagiad.
   - 699 of 3,041 NPC records and 58 of 396 creatures carry visible enchanted gear (weapons 407, armour 246,
     clothing 185; rings and amulets have no worn mesh), so about one placed NPC in five glows somewhere
     (`npcanimation.cpp` 720, `actoranimation.cpp` 84/248/405/486), more when weapons are drawn.
   - The same path draws the **spell-cast flash** (`Animation::addSpellCastGlow`, 1.5 s on the caster and target,
     1 s on a telekinesis door), and enchanted arrows, bolts and thrown weapons in flight (`projectilemanager.cpp`
     509/547).
5. **The result, by arithmetic** (no frame yet): the glow's crest is about 0.55 x colour added on top in the original
   and with the upstream default. On the web it is multiplied by the fragment's lighting first: at the page's
   interior floor (`minimum interior brightness = 0.25`, `index.html` 3407) a crest is 0.14 x colour, a quarter of
   vanilla, and the mean net (0.07 x 0.25 = 0.017) is under 5/255: **the enchanted loot in a dark tomb shows no
   glow**, which is the one place the glow told a player "this is magic, take it". Beside a lamp (unclamped
   lighting, `clamp lighting = false`, 1.5-2 near a candle) it is 1.5-2x vanilla instead. A spell flash in a cave
   vanishes; the same flash in a lit hall blazes.
6. **Enchanted gear with Bethesda's own shine** (read in pass 32). The glow and the NIF's `enviro 01` sphere map are
   both textures named `envMap`, on two units: the NIF's on its effect node (`nifloader.cpp` 623-626, which also puts
   `envMapColor = (1,1,1,1)` on that node's state set), the glow's on the item root at the lowest unit the subtree
   leaves free (`util.cpp` 218-235). `ShaderVisitor` keys the texture names by unit and adds the sampler uniforms in
   unit order (`shadervisitor.cpp` 367, 858-863), so the higher unit, the glow's, takes the `envMap` sampler; but the
   deeper state set's `envMapColor` (the NIF's white) wins over the root's glow colour, since neither is `OVERRIDE`.
   So on those shapes **the reflection is gone and the glow is the caustic net in white**, not in the effect's colour.
   Which items (the 34 `enviro 01` NIFs against every `WEAP`/`ARMO`/`CLOT` model and worn `BODY` part): **29 of the
   33 weapon records that use an `enviro 01` mesh are enchanted** (the steel `w_shortsword00` blades such as
   Fireblade, Spider Blade, Jinksword and the flame/shard/spark/viper sets, 16; the `w_staff00` staves, Trebonius'
   staff among them, 9; the silver claymores, Fury among them, 6 with the plain one; the Bound Battle Axe), plus
   Soscean's ebony cuirass. The glass armour itself (pauldrons, boots, tower shield) is not enchanted in any record.
   Placed in the world: 6; carried by NPCs and creatures: 65 units; and every Bound Battle Axe cast. A red Fireblade
   in an NPC's hand glows white, and loses its steel shine. To confirm on a frame (step 7 below).
7. **A compile on first glow.** `addEnchantedGlow` and the end of a temporary glow call `recreateShaders` on the node
   (`util.cpp` 236; `GlowUpdater::apply` on `mDone`), and an `envMap=1` key is a new program for that mesh's define
   set. The first spell cast on a skinned NPC, the first enchanted sword drawn, each compiles and links a program on
   the main thread unless the same key already exists. WebGL2 compiles synchronously at first draw (WebGPU: a
   pipeline from the baked WGSL set, `wasm-build/webgpu/permutations.mjs` 125-127 has `diffuse+env` and
   `diffuse+env+bump`, not skinned or normal-mapped glow keys). Not measured: the live telemetry has no long-frame
   reason field.

## Why it matters for realism

A reflection should follow the room's light; an emission should not. The overhaul's direction (HDR, eye adaptation,
bloom) treats glowing things as light sources, and Morrowind's enchant shimmer is the game's one universal "this
object is charged" signal: keeping it emissive is both the vanilla look and the physically sensible split. With G1 the
dark tombs read as in the original (loot shimmers in the gloom) while glass armour keeps its lit, more realistic
reflection.

## Improvements

### G1 (P1, free): a separate `glowMap`, added after lighting

The glow gets its own texture name and uniform, and the shader adds it after the lighting multiply and before the fog,
exactly as `@preLightEnv = 0` did for it. NIF reflections keep `envMap` and stay lit (the page's setting keeps its
purpose). The 30 enchanted items with a NIF shine (finding 6) keep their reflection and glow in their own
effect colour again, not white. Vanilla intensity (gain 1.0). Cost: none on any tier
(the fetch moves; objects without a glow are untouched).

### G2 (P2): no compile on first glow

**2026-12-24 (OT3-1177), what is left of this.** The numbers of the old text are of the time when WebGL2 was the default.
- *WebGPU, the default now.* The glow's shaders are baked (40 and more combinations, `permutations.mjs`), and what a first
  visit is likely to draw is prepared in the background from the shipped list (finding 830). Counted in the list of 24 December
  against that bake: 2 entries with a glow for low and for built-in graphics, 4 for high, 6 for high with HDR. That is a weapon
  and the hands of first person. The flash of a cast over a whole body was in none: each new kind of it is made on the spot, two
  a frame, and past that a part of the body is missing for a moment. s2096 casts in third person now (`glow`), so the next
  recording has them. **They help only after that recording.**
- *WebGL2, the fallback.* Still a link on the main thread at the first glow. Not built: nobody has measured it, a program made
  at the loading screen costs every player the same time there, and the unit of the glow follows from the whole body
  (`FindLowestUnusedTexUnitVisitor`), so a fixed list would miss. The `[telemetry]` line says it already: a window in play with
  `programsNew=` and a high `linkMaxMs=`. Build it if live windows over 50 ms are common there.
- *For the rebuild of the WebGPU renderer:* the hitch goes for good if a mesh whose state changes is drawn with the pipeline
  it had until the new one has landed. A flash that begins two frames late is not seen; a hole is.

Measure first (step 7 below); if a first spell flash or drawn enchanted weapon costs a frame over 50 ms on the Arc,
compile the glow variants of the scene's actor and weapon programs during the loading screen (the define sets already
in use, plus `glowMap=1`), and add the skinned and normal-mapped glow keys to the WebGPU permutation set.

### G3 (P3, high only, after OT3-1110 and OT3-1107): the crests reach the bloom

In the RGBA16F scene the glow term takes a gain of 1.25 so its 0.55 crests (times a bright colour) pass the bloom
threshold and bleed softly, as a real emitter would; low and mid keep 1.0. Look check against vanilla: the net must
stay a net, not a halo.

**Not proposed:** a point light per enchanted item (draws, light slots, and not Morrowind), new glow textures (the
32 x 32 frames are the look; a procedural caustic would only be worth it if frames show the 32 x 32 net blurring
badly in first person).

## How-to

1. **`components/sceneutil/util.cpp`** (`addEnchantedGlow`, `GlowUpdater::setDefaults`, `removeTexture`): use
   `new TextureType("glowMap")` instead of `"envMap"` (line 234), and the uniform name `"glowMapColor"` instead of
   `"envMapColor"` (lines 86, 94, 235). The texture unit search (`FindLowestUnusedTexUnitVisitor`) is unchanged.
2. **`components/shader/shadervisitor.cpp`**: add `"glowMap"` to `defaultTextures` (line 289) so the visitor emits
   `@glowMap` (and `@glowMapUV`, unused: the UV is generated). In the branch that marks texture names, `glowMap` needs
   no tangents.
3. **`components/shader/shadermanager.cpp`**: `{ "glowMap", "0" }` and `{ "glowMapUV", "0" }` beside `preLightEnv`
   (line 1213) so every template expands without it.
4. **`files/shaders/compatibility/objects.vert`**: compute the sphere UV when `@envMap || @glowMap` (lines 116-125;
   keep the varying name `envMapUV`, declared under the same `#if`).
5. **`files/shaders/compatibility/objects.frag`**: declare `#if @glowMap uniform sampler2D glowMap; uniform vec4
   glowMapColor; #endif` (and the `envMapUV` varying under `@envMap || @glowMap`), then after the
   `#if @envMap && !@preLightEnv` block (line 251-253) and before `applyFogAtPos`:
   `gl_FragData[0].xyz += texture2D(glowMap, envMapUV).xyz * glowMapColor.xyz;` (G3 later multiplies by a
   `glowGain` uniform the post chain sets per tier: 1.0, 1.0, 1.25). With a normal map, reuse the per-pixel `r` the
   env block computes, under `@glowMap` too.
6. **WebGPU**: `wasm-build/webgpu/permutations.mjs` adds `glowMap` to `TEXTURES` (line 70) and the combinations
   `diffuse+glow-env`, `diffuse+glow-env+skinned`, `diffuse+normal+glow-env`, `diffuse+env+glow-env`; rerun
   `wgsl-bake.mjs` and its host test (`wasm-build/webgpu/test`). A QA flag `?glowlit=1` in `play/index.html`
   (passed as a setting the engine reads, or a define) restores today's lit glow for the A/B.
7. **Test (frames, the coordinator's harness):**
   - s989 (`wasm-build/mp-scenarios/s989-renderer-ab.mjs`) with two new `AB_SCENES` entries in
     `wasm-build/renderer-ab.mjs`: `andrano-dagger` (Andrano Ancestral Tomb, 1.5 m from the Dagger of Judgement,
     looking down at it) and `balmora-guard-noon` (a Balmora street at noon facing an NPC with an enchanted weapon
     drawn, e.g. by `StartCombat` in a test hook), `HARNESS_RENDERER=both`, with and without `?glowlit=1`.
     Pass: in the tomb the dagger crop's 99th-percentile luma rises by 0.2+ over the lit-glow frame and matches a
     vanilla-blend reference (the same frame with `apply lighting to environment maps = false`) within 2%; in Balmora
     at noon the two differ by under 5% (lighting there is near 1).
   - A test hook giving an NPC Fireblade (`w_shortsword00`, an `enviro 01` mesh, a fire enchantment) drawn, in
     Balmora at noon: today the blade's glow pixels are near-grey (hue saturation under 0.15) and the steel shine
     is missing; with G1 the glow is red-orange (the `MGEF` colour) and the shine shows between the crests. The same
     crop with `apply lighting to environment maps = false` shows today's white glow too (it is the uniform order,
     not the lighting).
   - G2: the telemetry's frame times around a first `Fire Bite` cast in the census office (s989 pose, `?glperf=1`):
     record the longest frame of the cast's second with and without the variants compiled at load.
8. **Cost per tier:** G1 0 ms on low, mid and high (one texture fetch on glowing objects only, moved, not added;
   one more sampler binding where a NIF shine and the glow meet); no new draws, no memory, no download. G2 0 ms per frame,
   a few ms of compile moved into the loading screen. G3 under 0.01 ms (one multiply), high only, rides on the
   bloom's own cost. **Needs:** an engine image (C++ and shaders are baked); the WGSL corpus rebake for WebGPU. No
   peer change (the peer is headless). **Licences:** none (code only; the glow textures are the player's retail
   data, unchanged). **Upstream:** the split is generic (upstream has the same one path and the same setting) and
   could be offered to OpenMW.
