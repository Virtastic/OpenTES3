# Translucent actors: Invisibility, Chameleon, phase ghosts and the distance fade

**Priority: P2** (TR1, TR2), **P3** (TR3, LOOK CALL). Notes only, from the engine code; no run. Not covered before
(INDEX, archive: `effects-spells-in-depth.md` only lists which effects are relayed). Neighbours:
`effects-night-eye-light-spell-vision.md` (the other relayed "vision" effects), `actors-low-tier-pop-in.md`
(the actor range edge).

## What we have now

One code path draws every see-through actor:

- `CharacterController::setVisibility` (`openmw/apps/openmw/mwmechanics/character.cpp:2937-2971`): Invisibility
  gives alpha 0.25 for the local player and 0.05 for anyone else; Chameleon multiplies by
  `clamp(1 - n/100, 0.25, 0.75)`; the result is `min`'d with the distance-fade ratio and handed to
  `Animation::setAlpha`. Both sites carry upstream's "TODO: dithering shader rather than transparency".
- The distance fade (`actors.cpp:1530-1542`): actors fade linearly over the last 10% of "actors processing range"
  (`index.html:3437` sets it per tier; the peer never fades a held interior).
- `Animation::setAlpha` (`animation.cpp:1940-1964`) adds a `TransparencyUpdater` (`animation.cpp:439-477`) cull
  callback on the whole actor root: a default `BlendFunc` OVERRIDE, `TRANSPARENT_BIN` OVERRIDE, and an OVERRIDE
  `osg::Material` with `ColorMode OFF`, diffuse `(1,1,1,a)`, ambient `(1,1,1,1)`, and uniform `colorMode = 0`
  (the "FIXME: overriding diffuse/ambient/emissive colors" in the source). Depth write stays on.
- Shadows (`components/sceneutil/shadowsbin.cpp:36-40, 96, 135, 164-168`): a blended state set casts only if the
  material's diffuse alpha is above 0.5, and goes through the alpha-test caster (`shadowcasting.frag:30`, discard at
  0.5).
- WebGPU (`wasm-build/webgpu/scene_logic.cpp:401-426`) maps the same GL blend and depth-write state, so both
  renderers draw it the same way.

Where players see it, all multiplayer-heavy:

1. **Phase ghosts** (OT3-274, `openmw/files/data/scripts/mp/ghosts.lua`): another phase's fight, talk or escort is
   drawn as a local Chameleon at the 0.25 floor (OT3-1080), faded in and out in steps. This is the most common
   translucent actor in the game now, and it is ours, not vanilla's.
2. **Invisible and chameleoned friends** (`avatars.lua:954-960` VISIBLE_EFFECT): alpha 0.05 to 0.75 on the puppet.
3. **The actor range edge**: every NPC walking out of range fades through the same path.

## The defects (code read)

- **D1, self-overlap.** One blend pass with depth write on, the body parts sorted as one bin entry: the far arm,
  the inside of the cuirass, the back of the head and the hair cards draw or fail to draw by submission order. At
  0.25 a ghost shows dark inner seams and a "hollow" torso where a near part wrote depth first; behind it, the far
  limbs vanish where the near ones were drawn first. Particles and other translucent things behind the actor are
  cut by its depth.
- **D2, colours lost.** The override material sets `colorMode 0` and white diffuse/ambient, so vertex colours and
  NIF material colours (tinted armour, coloured robes, creature skins with material diffuse) go flat-white-lit the
  moment alpha leaves 1: a fading NPC visibly changes colour, then pops back at 1.
- **D3, shadow snap.** The shadow is on above 0.5 and gone below it: a range-edge fade drops the whole shadow at
  half-fade; a ghost (0.25) and an invisible friend never cast one, which is right; Chameleon 25-50 (alpha 0.5-0.75)
  keeps a full solid shadow under a see-through body.
- **D4, the extra light** follows `setActorFade` already (correct, keep).

## Improvements

**TR1 (P2): keep the material, multiply alpha only.** Replace the OVERRIDE material by a uniform
(`actorFade`, default 1) multiplied into `gl_FragData[0].a` in `objects.frag` (and the WebGPU module twin), keeping
the blend and bin overrides. Fixes D2. Effort S. Cost 0 (one uniform per faded actor). Rebake engine; WebGPU shader
permutation regeneration. Risk: low; parity check on a still.

**TR2 (P2): depth pre-pass for translucent actors.** For actors with alpha < 1 only: draw the actor once
colour-masked to depth (in the transparent bin, just before itself; a second child under a `ColorMask(false)`
state set, or a render-bin callback), then the colour pass with `depthFunc LEQUAL` and depth write off. Result:
one clean translucent shell, like a ghost should look; nothing inside shows. Fixes D1. Effort M. Cost: the draws
of faded actors twice (depth-only, cheap); a typical scene has 0-4 such actors, so well under 0.1 ms; on the
range edge on low tier maybe 5-10 actors for a moment. Rebake engine. Risk: skinned meshes must take the same
skinning path in both passes (they do, same drawable); WebGPU needs a depth-only pipeline variant (colour write
mask 0, already a state field). Look: Morrowind vanilla shows the self-overlap too, so this is a fix, not a style.

**TR3 (P3, LOOK CALL): dithered fade for the range edge only.** The upstream TODO: screen-door discard with the
interleaved gradient noise we already have (`lib/util/dither.glsl`) against `actorFade`, opaque bin, depth write,
and the same discard in `shadowcasting.frag` so the shadow fades with the body (fixes D3 for the fade). Ghosts and
spells keep TR1+TR2 blending (a dithered ghost at 0.25 reads as noise; the post AA pass, OT3-1068, smooths it only
partly). Effort S-M. Cost: removes the faded actors from the sorted bin, slightly cheaper. Risk: visible pattern at
1x on low tier without AA; hence a look call.

Not proposed: refraction/shimmer for Chameleon (a high-tier distortion pass; nothing in vanilla, needs a scene
copy, which OT3-1529 is removing).

## Cost summary

| item | frame cost | effort | rebake | assets |
|---|---|---|---|---|
| TR1 | 0 | S | engine + WebGPU permutations | none |
| TR2 | < 0.1 ms typical | M | engine | none |
| TR3 | <= 0 | S-M | engine | none |

All tiers. Multiplayer: purely local rendering, nothing on the wire; ghosts (OT3-274/1080) look better with TR1+TR2
and the 0.25 floor might then go back up a little (a bystander's call, OT3-1080's live note). Licence: none.

## Evidence needed (batch item 28, proposed)

One s990 look A/B still set, before/after, of: a ghost NPC (ghosts.lua path), a player at Chameleon 50 and the
range-edge fade at half alpha, on WebGL2 and WebGPU. No existing scenario sets these up: it needs a test hook that
applies `activeEffects:modify(n,'chameleon')` to a named NPC in front of the camera (a `MEASURE_*` switch in s990).
Listed in `SESSION-LOG.md` pass 67; not added to `gfx-batch.sh` until the hook exists.
