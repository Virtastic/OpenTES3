# Mood lights: Bethesda's negative "dark" lights, the glow lights, and exterior lights by day

Pass 28 (2026-12-01). Notes only. Follows `lights-sea-glow-blue-coast-refs.md` (the water lights) to the rest of
Bethesda's model-less lights: the negative `dark_*` lights, and the glow lights (`bc mushroom`, `ghostgate glow`,
`lava_light_*`, `eggsack_glow`, lichen, the Bloodmoon ice-cave lights). It answers the queue's open question, "day
against night": what these lights look like at noon on the web compared with the original. Data: the three retail
masters (every `LIGH` record, every placement, each interior's `AMBI`, the `LAND` heights). Code (read from
`OpenTES3`): `components/sceneutil/lightutil.cpp`, `lightmanager.cpp`, `lightcut.hpp` (OT3-1071),
`files/shaders/lib/light/util.glsl`, `lib/light/clamp.glsl`, `lib/core/lighting_fragment_impl.glsl`,
`compatibility/objects.frag`, `apps/openmw/mwrender/renderingmanager.cpp`, `play/index.html`. No frame shows any of
this: the s1280 `ghostgate` pose looks away from the Ghostfence, and no pose is in a Telvanni tower.

Related: `lights-sea-glow-blue-coast-refs.md` (SG1 to SG6, the same per-pixel, unclamped, 1.75x-reach fault),
`fire-flames-candles-torches.md` (FL1), `lava-molten-glow-heat.md` (L2), `lighting-interior-quality.md` (I1),
`interior-fog-distance-colour.md`. Tickets: OT3-1071 (light cut), OT3-1117 (interior floor), OT3-1133 (AO),
OT3-1110 and OT3-1109 (HDR, eye adaptation), OT3-1115 (god rays).

## Why it matters

Model-less lights are not lamps. Nothing on screen emits them: they are the designers' fill and mood lighting.
There are 5,127 placements of 132 such records. The water lights are 2,135 of them; the rest are the blue glow of
the Bitter Coast mushrooms and of the Ghostfence, the red of the lava, the orange of the kwama egg mines, and 334
**negative** lights that carve darkness into Telvanni towers and houses. They set the mood of whole regions. The web
build treats them as ordinary per-pixel lamps, which changes that mood in three ways:

- the negative lights punch black holes in walls;
- the glow lights stay visible at noon;
- the glow lights reach 1.75 times as far as they did in the original.

## Today (data and code read)

**1. The negative lights: 334 placements, 322 inside, almost all in houses and Telvanni towers.** There are 17
records (`dark_64` to `dark_1000`), all white (255, 255, 255) with flag `0x004` (Negative) and no model.

- The common ones: `dark_128` 172 placements, `dark_256` 65, `dark_64_01` 25, `dark_512_01` 22, `dark_64` 15.
- They sit in 142 interiors. 138 placements are in 45 Telvanni cells: Tel Aruhn's living quarters (11) and
  underground (10), Tel Naga's upper tower (10), Tel Branora's guardpost, Therana's chamber and dungeon (7, 7, 6).
  The rest are in houses, manors and the Molag Mar underworks. Only 29 are in caves.
- Half of them sit outside the reach of every lamp in their cell (p50: no lamp covers the centre). They darken the
  cell's ambient, not a lamp's pool.

**2. On the web a negative light subtracts from everything, per pixel, and reaches 1.33x farther into black.**
`createLightSource` negates the diffuse (`diffuse *= -1`, no specular). `calcPointLighting` adds it to the diffuse
sum like any light: `r / (3d)` x `N . L`, out to 1.75x the radius. `objects.frag` then forms
`diffuseColor * diffuseLight + ambientColor * ambientLight`, and `clampLighting` is only `max(lighting, 0)` (the page
sets `clamp lighting = false`). So a negative light takes away the cell's ambient, the interior sun and any lamp
nearby, and any surface that faces it goes **black** wherever the subtraction exceeds what is left.

- The cells' own ambient at the negative lights is luminance p50 0.199 (p10 0.039). 93% are below the page's 0.25
  floor (`minimum interior brightness`), so the floor raises them to 0.25.
- With no lamp nearby, a facing surface is therefore black out to `r / (3 x 0.25)` = **1.33 x radius** on the web:
  171 units for a `dark_128` (2.4 m), 341 for a `dark_256`. The original's vertex lighting went black only inside
  the radius (128 units), and D3D's hard range ended it there. The web's black zone covers 1.78x the area, and a
  soft grey ring continues out to 1.75 x radius.
- **Per pixel against per vertex** is the bigger change. The original lit a wall at its vertices, which in house and
  tower meshes are metres apart. A negative light near a wall darkened that wall's vertices, and the darkness was
  smeared across the face. Per pixel, the same light draws a sharp round black hole on the wall, centred on the
  point nearest to it, with `1/d` falloff around it. The community names exactly this: "with per-pixel lighting, so
  called 'negative lights' in the game become dark voids". Modding-OpenMW's lists carry a Lua mod that deletes them
  on the fly ("Remove Negative Lights for OpenMW", DeathDaisy69 and Pharis, Nexus 52487; no licence on the list
  page).
- Lamps are no help. A lamp pool that overlaps a dark light is cut by the same subtraction, so a lamp-lit wall can
  carry a black blot.
- The post-processing light buffer already skips negative lights (`lightmanager.cpp`: `getDiffuse().x() < 0`). The
  per-object lists do not, and in `lightcut.hpp` a negative light competes for a slot like a lamp (gap, then the
  larger reach). At `max lights = 32` no interior list was seen to overflow (s1284: overflow 0), so today it costs
  no lamp its slot. Below 32 it would.

**3. The glow lights, outside: hot spots under the mushrooms, a wide Ghostfence.** The exterior placements of the
model-less non-water families, each modelled on the land heights with per-pixel `N . L`, the web's reach and fade,
and the original's reach and clamp:

| family | placements | height above ground p50 | light on the ground below, p50 (p90) |
|---|---|---|---|
| `bc mushroom 256/128` (4, 162, 255) blue | 332 | 38 units | **2.13** (85: planted at the ground) |
| `ghostgate glow` (44, 105, 220) PulseSlow, r 800 | 207 | 662 units (on the fence pylons) | 0.40 (0.73) |
| `lava_light_500/700` red PulseSlow | 74 | 240 units | 0.91 (2.31) |
| `blue ice ref 512` | 28 | 290 units | 0.59 (1.22) |

Under the mushrooms the sea-glow note's fault repeats: a blue disc brighter than the texture under each of 332
Bitter Coast mushrooms. The original clamped it to a tint.

**4. Day against night: on the web the glow is there at noon; in the original it was not.** The original summed
sun, ambient and lights per vertex and clamped the sum to 1. In Clear weather at noon, sunlit ground already reaches
1 in every channel (sun 255,252,238 x `N . L` plus ambient 137,140,160), so a point light added **nothing visible by
day**, and the exterior glow appeared as the light fell. The web does not clamp (`clamp lighting = false`), so a
light adds the same amount at noon as at midnight. Here is the dry land changed by at least 10% of its lighting,
with a sun at 60 degrees in Clear (one cell is 67 million square units):

| family | noon, web | noon, original | night, web | night, original |
|---|---|---|---|---|
| `ghostgate glow` | **256 M (3.8 cells)** | 25 M (0.4) | 402 M (6.0 cells) | 145 M (2.2) |
| `lava_light_*` | 98 M | 5 M | 196 M | 83 M |
| `bc mushroom` | 13 M | 0 | 28 M | 22 M |
| `blue ice ref` | 0.8 M | 0 | 4.9 M | 1.1 M |

So at noon the Ghostfence casts a blue wash over 3.8 cells of the Ashlands, where the original showed a little only
in the shade of slopes. At night its glow spreads 2.8x as wide as the original's. The same rule holds for every
exterior lamp (731 modelled placements: town lanterns and braziers). Their pools are as bright at noon as at night,
and with object shadows on (mid, high), a lantern's pool shows inside the shadow of the post it hangs from.

**5. Inside, the glow families are 2,010 more placements.** There are no exterior hot-spot numbers for them,
because without the meshes there is no floor to measure against:

- `bc mushroom 64/128/256` in caves: 349;
- the Bloodmoon ice-cave and barrow lights (`bm_ic_*`, `bm_ka_glo*`): 299;
- `eggsack_glow_256` (219, 122, 26), PulseSlow: 270, all in egg mines;
- the blue, green and purple `*_pulse` lights: 166 + 156 + 38;
- the lava lights: 134;
- model-less `flame light*`, placed beside fires: 118.

Like the lamps, all of these are unclamped and reach 1.75x their radius. Under the page's raised interior floor,
the glow colours lose contrast against the ambient. On the web the egg mines' orange breathing is a smaller share
of the light than it was in the original.

## What the community does

- **Negative lights.** MOMW's lists delete them, through the Lua mod above. OpenMW upstream keeps them; with
  `classic falloff` and `clamp lighting` on (its "vanilla" look), the voids still appear, only less often.
- **Glow lights by day.** MGE XE kept fixed-function clamping, so the lights vanish by day as in the original. Its
  HDR mode brightens exteriors further, which hides them better still. Zesterer's and Wareya's shader packs do not
  special-case them.
- **Physically**, a lamp is invisible in daylight because the sun is roughly 100 times brighter and the eye adapts.
  An HDR pipeline with eye adaptation (OT3-1110 with OT3-1109) reproduces the original's behaviour for physical
  reasons, not because of a clamp.

There are no assets and no licences in what follows: everything reads retail records at load time.

## Proposal

Direction: keep every mood the designers placed (Telvanni gloom, the blue Ghostfence, the egg mines' amber) and
make it read as light and shade, not as discs and holes.

**MD1. Negative lights become hand-placed occlusion (every tier, free, P1).** A negative light no longer subtracts.
It multiplies the **ambient** term by `1 - 0.85 x occ`, where `occ = fade(d / r)` is a smooth bump of distance
only, with no `N . L`, out to the record radius. It never touches the sun or the lamps. Results:

- no black holes, and lamp pools are never cut;
- the corners the designers darkened stay darker than the room (at most 15% of the ambient left at the centre);
- it is the same term OT3-1133's SSAO multiplies, so the two compose: the designers' occlusion now, screen-space
  occlusion on mid and high later.

Realism and recognisability both gain: the Telvanni gloom becomes soft contact shadow, not a void.

**MD2. Negative lights last in the cut (every tier, free, P2).** In `lightcut.hpp`, a negative light ranks after
every positive light, so a lamp never loses its slot to darkness. This matters below 32 lights, and with
MD1 a negative light only dims ambient.

**MD3. Exterior point lights fade by day, as in the original (every tier, free, P1).** In exteriors only, cap each
pixel's point-light sum per channel at `max(0, 1 - base)`, where `base` is the shadowed sun plus ambient (the
original's clamp, applied to the lights only). The web's unclamped sun and the interiors' brighter lamp pools stay
as they are. Results:

- the Ghostfence's noon wash goes from 3.8 cells to about the original's 0.4;
- lantern pools fade in at dusk, as in the original;
- in a shadow by day (mid, high) a lamp still shows its pool, which is realistic: under an awning a lantern reads.

When OT3-1110 and OT3-1109 land, MD3 becomes the exposure's job: drop the cap, scale the sun up and let eye
adaptation hide the lamps. Keep MD3 as the LDR path.

Measured for the 731 modelled exterior lamps in `lights-exterior-lamps-day-night.md` (noon pools 107 against the
original's 2 million units² of land). Its LE1 replaces step 6's `min()` with a soft knee, so the 96 night hot spots
under fires and torches roll off instead of plateauing.

**MD4. Model-less glow lights take the water lights' SG1 and SG2 (every tier, free, P1).** Generalise the
sea-glow note's family rule from "`blue coast ref`/`blue water ref`" to **"a light record with no model"**
(5,127 placements, 132 records). Two changes:

- Constant attenuation 1, so a glow light never exceeds its colour (the mushrooms' 2.13 peak becomes 0.6).
- The record reach, so a glow light reaches what it did in the original (the Ghostfence's night spread drops from
  6.0 cells to about 2.2).

Modelled lamps keep today's falloff. Negative lights are excluded (MD1 handles them). The rule is data-driven, so a
mod's own model-less fill lights follow it with no list to maintain.

**MD5. The Ghostfence glow in the air (high, look call, P3).** With MD3 and MD4 the Ghostfence is the original's
again. On high, at night and in Ashstorm or Blight, the 207 `ghostgate glow` lights could add a faint in-scattered
halo around each pylon, from the same analytic in-scattering as the interior fog note's F4, or as sprites like the
fire note's FL3. That makes the fence a wall of light visible across the Ashlands at night. This is the maintainer's
look call; it costs about 0.1-0.3 ms when the fence is in view.

**MD6. The egg mines' and caves' glows keep their contrast (every tier, free, P3).** For interior model-less glow
lights only, treat the colour against the **original** ambient: scale the light by
`max(1, floor luminance / original luminance)` up to 2x, so the floor that brightened the room brightens the glow
with it, and the amber and green read as they did. This is one multiplier, set once per cell in the same place the
floor is applied. Look call; judge it on frames.

## How-to

1. **Mark the light kind (C++).** Add `bool mModelless` to `SceneUtil::LightCommon`
   (`components/sceneutil/lightcommon.{hpp,cpp}`), set from `light.mModel.empty()` in the ESM3 constructor and false
   for ESM4. Store `kind` on `SceneUtil::LightSource` (`Lamp`, `Glow`, `Negative`) in `createLightSource`. The
   sea-glow note's step 1 then reads `Glow` rather than its id-prefix list; keep the prefix setting only as an
   override.
2. **MD4.** In `createLightSource`, for `Glow` call `light->setConstantAttenuation(1.f)` after `configureLight`, and
   `lightSource->setRadius(radius / Settings::shaders().mLightRadiusMultiplier)`. No shader change.
3. **MD1, the light buffer.** For `Negative`, keep the negated diffuse, which marks the light in the buffer: both
   renderers already upload diffuse, and `lightmanager.cpp` already tests `getDiffuse().x() < 0`. Give it
   `setConstantAttenuation(1)` and the record reach as in step 2.
4. **MD1, the shader.** In `lib/light/util.glsl` `calcPointLighting`:
   `if (light.diffuse.x < 0.0) { ambientOcc *= 1.0 - 0.85 * (1.0 - fade(lightDistance / light.radius)); return; }`.
   Add `inout float ambientOcc` to `doLighting` (`lighting_fragment_impl.glsl`) and its callers (`objects.frag`,
   `terrain.frag`, `groundcover.frag`, `bs/default.frag`), and multiply: `getAmbientColor().xyz * ambientLight *
   ambientOcc`. Particles (`particle point lighting`) take the same multiplier, so smoke beside a dark light stops
   going black. Regenerate the WebGPU corpus (`permutations.mjs`), as WP2 asks of every shader change.
5. **MD2.** `lightcut.hpp`: `bool negative` in `Light`; `better()` compares it first (positive first). Extend
   `wasm-build/lightcut-hosttest/test.cpp`: at max 8, a chunk with 8 lamps and 3 dark lights keeps the 8 lamps.
6. **MD3.** Add a `uniform bool isExterior`, set on the scene root's StateSet by `RenderingManager` where it
   configures the cell's ambient (it already knows interior from exterior there), so no new shader permutation is
   needed. In
   `lighting_fragment_impl.glsl`, split the point-light sum into its own accumulator (`pointDiffuse`), and in
   exteriors
   `pointDiffuse = min(pointDiffuse, max(vec3(0.0), vec3(1.0) - (sunDiffuse * shadowing + ambient)))`
   before adding it. The cost is three ALU ops a pixel. Use the page's `?clamplight=1` path as the reference image
   for "the original".
7. **MD6.** In `renderingmanager.cpp` where the floor scales `ambient`, keep the factor
   (`minimumAmbientLuminance / relativeLuminance`, clamped to 2) and hand it to the light manager. In
   `createLightSource`, or each frame for `Glow` lights in interiors, multiply their diffuse by it.
8. **Test** (one bake; the page's `?moodlights=0` turns MD1, MD3, MD4 and MD6 off for an A/B):
   - Tel Aruhn, Tower Living Quarters, and Sadrith Mora, Tel Naga Upper Tower (MD1): new s1280 interior poses facing
     a wall beside a `dark_128`. Count the pixels at luma under 4 in the wall region. Today there is a round void;
     with MD1 a soft corner, never black.
   - The Ghostfence from Ghostgate's gate, at noon and at 22:00 (MD3, MD4): a new `ghostgate-fence` pose. Compare
     the blue channel's excess over the `?clamplight=1` frame. At noon it should match the clamped frame within a
     level step; at night the glow should be roughly the original's width.
   - The Bitter Coast west of Seyda Neen at 23:00 (MD4): the mushroom discs, with peak luma under the texture's.
   - Balmora's street at 14:00 (MD3): the lantern pools gone in sun and visible under the awnings. s1284's lamp walk
     at night should be unchanged.
   - The Ahallaraddon egg mine (MD6): the amber breathing visible against the floored ambient.
   - Unit tests: the host light-cut test (MD2), and a source check in `server/test/lightcut.test.ts` that the
     negative flag reaches the cut.

## Cost per tier

| item | low | mid | high |
|---|---|---|---|
| MD1 negative lights as occlusion | free (one branch per light, fewer pixels lit) | free | free |
| MD2 cut order | free | free | free |
| MD3 day cap for exterior lights | 3 ALU per pixel | same | same |
| MD4 glow lights: constant attenuation 1, record reach | saves (smaller lists) | saves | saves |
| MD5 Ghostfence halo | off | off | 0.1-0.3 ms with the fence in view |
| MD6 glow contrast in floored interiors | free (once per cell) | free | free |

All of it needs an engine rebake (C++ and shaders), plus a WebGPU corpus regeneration for MD1 and MD3. There is no
peer change, no data and no licence. Order: MD4 with the sea-glow note's SG1 and SG2 (same code, one bake), MD1 and
MD2 together, MD3 with the frames above, MD6 and MD5 on frames only. MD3 is superseded by OT3-1110 and OT3-1109 once
the HDR scene exists.

Sources: "Remove Negative Lights for OpenMW" (modding-openmw.com/mods/remove-negative-lights-for-openmw/, Nexus
52487); the UESP Construction Set wiki's Light page (cs.uesp.net/wiki/Light: the Negative flag "reduces the
illumination on surrounding objects").
