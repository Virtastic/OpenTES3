# Night Eye and the Light spell: how the two "see in the dark" effects look (OT3-1065, pass 66)

**Priority: P2** (NE1), **P3** (LS1, LS2). Notes only, from the engine code; no run. Neighbours:
`archive/lighting-ambient-interiors-night.md` (OT3-1113 night-ambient multiplier, OT3-1117 interior floor),
`archive/post-tonemap-bloom-grading.md` (filmic curve, OT3-1110), `archive/lighting-light-limits.md`,
`archive/particles-lighting-classes-glow-census.md` (the only earlier mention: a #4954 comparison spoiled by Night Eye).

## What we have

**Night Eye** (Khajiit racial, Eye of Night, potions, Vampirism's 'Night Eye' and many enchantments):
- `openmw/apps/openmw/mwworld/player.cpp:451-452`: the LOCAL player's magnitude / 100, clamped to 1, goes to
  `RenderingManager::setNightEyeFactor`.
- `openmw/apps/openmw/mwrender/renderingmanager.cpp:1329-1340` (`updateAmbient`): `ambient += (0.7, 0.7, 0.7) x factor`,
  set on the sun light, the scene state updater and the post-processor's ambient uniform.
- So it is a flat grey add to the global ambient: every surface gains the same light, colour-blind, with no falloff
  and no change to fog, sky or the sun. That matches Morrowind.exe's behaviour closely (an ambient raise), so the
  vanilla look is right; what is ours is what happens AFTER it: the default `gamma = 1.2` (`play/index.html:3273`),
  the dither, and (when on) the RGBA16F scene + filmic curve (OT3-1110).
- Multiplayer: per viewer, correct. Night Eye reads only the local player's effects, so one Khajiit does not light
  the world for the party, and a relayed copy (`effectfx.lua`) changes nothing on other screens.

**Light** (the spell effect, Light potions and the Light-enchanted rings):
- `openmw/apps/openmw/mwmechanics/character.cpp:2916-2921` -> `Animation::setLightEffect`
  (`openmw/apps/openmw/mwrender/animation.cpp:1966-2006`): a point light on the actor, radius = magnitude x 22
  units (1 ft per point), **ambient 1.5 only, diffuse and specular 0**, and its cutoff radius x3 "to make the
  cut-off less obvious".
- It is ambient-only, so it lights every face of a wall the same: a flat grey bubble with no shading and no
  direction, and through the attenuation it is brightest at the caster's feet.
- Multiplayer: the Light effect is one of the relayed effects (`effectfx.lua` header: invisibility, light,
  levitate ... added to the copy with `activeSpells:add`), so a friend's Light spell lights the cave on your
  screen too. That is right (in vanilla an NPC's Light lights the room), and each caster costs one point light in
  the per-object list (`max lights = 32`, `play/index.html:3463`) and in the stable cut (OT3-1071).

## Findings

1. **NE1: Night Eye on top of our brightening.** At magnitude 100 the ambient add is 0.7 grey on top of an
   interior ambient that is often 0.2-0.4. Desktop OpenMW shows it at gamma 1.0; we show it after a 1.2 gamma lift,
   so the night-vision frame is flatter and lighter than vanilla (the shadows go first). With OT3-1110's filmic
   curve the add lands in the shoulder less, but any future **night-ambient multiplier (OT3-1113)** must apply to
   `mAmbientColor` before the Night Eye add, never to the sum, or Night Eye's grey gets multiplied too (an
   over-bright, milky night for every Khajiit). Same for OT3-1117's interior floor: a floor on the sum is a no-op
   under Night Eye (fine), a floor before it double-counts (not fine).
   - How: keep `updateAmbient`'s order (base -> multiplier/floor -> + Night Eye) and write that as an assert in the
     ticket that implements OT3-1113/1117. Optional look call: scale the add by `1/gamma` so Night Eye at our
     default looks as it does on desktop (one multiply in `updateAmbient`, zero frame cost).
   - Proof: two s990 stills in a dark interior (Arkngthand, 02:00) with `Night Eye 100` via the console vs off,
     at `gamma=1` and `gamma=1.2`; the 1.2 pair should not lose more shadow detail than the 1.0 pair.
   - Cost: zero frame time; code-only, engine rebake; no assets, no licence issue.
2. **LS1: the Light spell's flat bubble.** Diffuse 0 means no shape on anything it lights. A small diffuse share
   (say 0.3 of the 1.5, tinted the MGEF's colour, which the record carries) would give walls and faces direction
   from the caster without making it a torch. LOOK CALL (it departs from vanilla's flat look); zero cost (same
   light, same count). Engine rebake.
3. **LS2: one light per caster in a party.** Four friends casting Light in one cave are four more lights for every
   object near them; with `max lights = 32` that is fine, but the stable cut ranks lights by distance and the
   Light glows sit at the players, so they win over the cave's own lamps on nearby walls. Worth one s990 still with
   four Light-buffed bots once the cut (OT3-1071) is measured: if lamp pools pop, give the glow lights the lowest
   class in OT3-1191's cut order (after negative and water lights). P3, no new code until that still shows it.

## Risks

- Browser: none new; both are an ambient change and one existing light type.
- Multiplayer: Night Eye stays per viewer (keep it so); Light is shared by design.
- Rebake: NE1 and LS1 need an engine rebake; LS2 is data only if it rides OT3-1191.
