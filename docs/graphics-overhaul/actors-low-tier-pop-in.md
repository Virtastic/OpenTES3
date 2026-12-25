# Low tier: NPCs pop in and out 43 m away (actors processing range 3072) (OT3-1065, pass 58)

> **Rebuild (pass 328): cheaper, step 3.** AP1's price is 20 to 25 draws a person. With everybody in a few draws (part people) low can show people as far away as mid does. Their bones still move on the CPU.

**Priority: P2** (AP1), **P3** (AP2). Look track, next tier after the top 10. Notes only, no run.

**Counted in pass 333** (retail file, walls ignored, standing places chosen by hand): of the people within 7,168 units low leaves out 9 of 15 at Balmora's silt strider, 11 of 16 by
the river, 9 of 12 in the high town, and 3 or 4 of 13 in Seyda Neen.

## What we have now

- `play/index.html` TIER table (`:3244-3246`): `actors` = 3072 on low, 7168 on mid and high; single player without a
  server uses 4096 instead of 7168 (`:3437`). The page comment (`:3248`) says what matters for the look: the engine's
  `actors processing range` also decides which actors are **drawn**. Player puppets are exempt (`actors.cpp`), NPCs
  are not.
- **Corrected in pass 348:** they fade in over the last tenth of the range, 2,765 to 3,072 units (`Actors::updateVisibility`), so they do not pop. They still come late.
- So on low an NPC or creature appears about 43 m away (3072 units, under half a cell) and vanishes again
  when the player walks off, in full daylight, while the land, statics and paged objects run to vd 8192. In a town
  (Balmora, Vivec) that is a crowd blinking in and out at the edge of a street; on open ground a cliff racer appearing
  in mid-air. The server streams NPCs at mid LOD out to `lodMidRadius = 8192` (`server/config.default.toml:942`), so
  the client has the data; it just does not draw it.
- Archive check: `archive/actors-npc-draws-skinning.md` covers the draw cost of actors, not the pop-in; nothing covers
  the low tier's range.

## AP1 (P2): a separate, longer draw range for actors on low

- **How:** keep the 3072 processing range (AI, animation update: the CPU cost low needs to save), and draw actors
  beyond it to ~6144 as they stand, unanimated (their last pose). Engine:
  in `mwmechanics/actors.cpp` the "not in processing range" branch hides the actor; a web-only `[Game] web actors draw
  range` would keep it visible past processing and skip only its animation update. `?actordraw=0` for a before/after.
- **Cost:** draws, not CPU work: 20-25 draws per actor (the archived actor note's count), maybe 5-15 more actors on a
  low town frame = 100-375 draws on low, where the frame is 1000-1300. Measure before deciding (s989 low, Balmora,
  `actorDraws=` from OT3-1108, batch item 22). If it does not fit, AP2 alone.
- Engine edit and rebake; no peer change.

## AP2 (P3): fade instead of pop

At whatever range is chosen, fade actors in over ~256 units with a screen-door dither in the actor shader (no alpha
sorting, works on both renderers). Small shader + one uniform per
actor; engine rebake. Hides the edge on every tier, including mid/high's 7168.

## Not covered here (already in archive/)

Groundcover density (`archive/meshes-distant-land-objects.md`, P3: retail has none, it needs a mod), distant-object LOD
meshes (same note, P2), faces and heads (`archive/skin-hair-eyes-heads.md`, K1-K5).
