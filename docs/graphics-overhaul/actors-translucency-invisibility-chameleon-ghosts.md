# Translucent actors: Invisibility, Chameleon, phase ghosts and the distance fade

> **Rebuild (pass 328): easier, step 3.** A fading person moves to a blended list, sorted per person and drawn depth first, so no inside shows (`people.md`). No more work on the old path.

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
  (the "FIXME: overriding diffuse/ambient/emissive colors" in the source). Depth write stays on from half solid up (OT3-2752, below).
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

## Evidence needed (batch item 28, pass 92)

s1545 (hotfix 9) already gives the Chameleon 50 and Invisibility frames of a friend's puppet with an opacity metric.
Item 28 covers the rest: a **phase ghost** (Arrille with a local `SetChameleon 100`, the ghosts.lua 0.25 floor) and
the **range-edge fade** (friend A at 0.95 x the low tier's range, solid from a mid-tier boot), on WebGL2 and WebGPU,
with s1545's opacity plus `spread` (D1 self-overlap) and `tint` (D2 colour loss) per frame, so TR1 and TR2 have a
number to beat. No new hook: it runs on hotfix 9's engine with `mwscript:` only. Draft scenario
`drafts/s1550-ghost-edge-fade-stills.mjs`; batch row 28 in `SESSION-LOG.md` (pass 92), `gfx-batch.sh` items
`28-webgl2`/`28-webgpu` (NEXT-ENGINE until the scenario is copied in), reader `gfx-batch-read.mjs 28`.

## Clean ghosts, built for ghosts only (OT3-2475, 2026-12-22, not yet seen on a screen)

TR1 and TR2 are built for **people at another stage of a quest**. Chameleon, Invisibility, the range edge and the game's own ghosts are drawn as before.

- **Who:** the tag `ghosts.lua` puts on them (`MWMP::isGhostRef`) and its Chameleon up to 75. The fade out still counts as a ghost although the tag is off by then (`GhostFade`).
- **One shape:** `TransparencyUpdater::cullGhost` and `sceneutil/ghostshell.hpp`. All parts go into the see-through bin at one distance: first each part's depth, with colours masked, then the colours. Soft hair
  below half strength leaves no depth, spells' shells come after the body, flames keep their place. Beyond 1800 units, and for the ninth ghost in a view and on, the parts are drawn once, nearest first.
- **Colours:** the parts keep their material; `lib/material/ghost.glsl` fades to 40% in the middle and 85% at the outline, with a little light at the outline for the night. One uniform (`ghostLook`), no new
  shader key. Hair with an alpha test is judged by its texture again, not by texture times fade.
- **Shadows:** the shadow pass keeps the old state, so who casts is unchanged.
- **Cost (computed, not measured):** 25 parts a person, 3-5 us a draw ([`characters-up-close.md`](characters-up-close.md) section 7): one near ghost +25 draws, 0.08-0.13 ms; twenty in view at most +200 draws, 0.6-1.0 ms.
  On the graphics card the depth draws stop before lighting, and hidden layers are no longer lit.
- **Switch:** `?ghosts=0|1`, `[fx] off = ["ghosts"]`. **Pictures:** s2140 (unrun). **Tests:** `cleanghosts.test.ts`.
- **Needs** an engine rebake and the WGSL bake (`permutations.mjs`, `wgsl-bake.mjs`): the source of every objects shader changed.

## The depth of the screen effects (OT3-2752, 2026-12-25, not yet seen on a screen)

See-through bodies stay out of the depth of the screen effects when they are less than half solid, as in desktop OpenMW.

- **Why the web had lost it:** desktop draws the see-through things a second time, into a depth of the effects' own, and leaves out what is under half. The web skips that second drawing (OT3-962) and gives the effects the
  scene's one depth. WebGPU has no second one either.
- **Now:** the body writes no depth from the start (`TransparencyUpdater::keepOutOfDepth`). No pass, no draw, no shader. On WebGPU one more pipeline for each material of such a body, in place of the one it had;
  Invisibility needs no more of them than before, only a slow fade past one half needs a second set, once, and parts may be missing for some frames then.
- **What changes in the body itself:** its parts were drawn the farthest first already. Inside one part, a far triangle can now show through a near one under half solid,
  and so can the skin under a sleeve or a pauldron: desktop keeps the body in the scene's own depth and leaves it out only for the effects. Not one's own arms in first person: their bin is not sorted by distance,
  so they keep their depth, and desktop leaves them in the effects' depth too.
- **Not touched:** ghosts of another stage (`cullGhost`), and the see-through things of the world, which still count as solid.
- **Test:** `seethroughdepth2752.test.ts`.
