# Where our picture and sound differ from the original by mistake (pass 333)

OT3-1065, notes only, 2026-12-23. The records of all three retail games and all 7,481 meshes were read by script and held against our code,
to find what a normal desktop OpenMW shows and we do not. Changes made on purpose are not faults and are not here. The first half of this search,
the names and numbers in `openmw.cfg`, is pass 332: [`names-that-must-exist.md`](names-that-must-exist.md).

**How sure.** *Read*: in the code. *Counted*: from the retail files. **Nothing on this page has been seen in the game yet.**

## The pattern: what gets lost between the server's game and the screen

Online, people and creatures live in one game without a screen (the peer). What a player sees are copies: they stand and walk where the peer says, and
their own will is switched off. So something disappears without any error message in two cases:

1. **It was started by the will of the body**, and nobody sends it. (Gestures.)
2. **It was decided once "for the player"**, and the peer's own player is a dummy that stands outdoors at one spot, in Seyda Neen or where the
   first player was. (Torches.)

And in a third, on the way in: **what a body does to itself is taken for something done to it** by somebody else. (Ghosts.)
Single player has none of the three.

## What was lost, and is mended

All three are committed on `ot3-fan-hf15scen` for the build of 23 December, 12:00 UTC.

| what | who sees it | how many | mend | proof |
|---|---|---|---|---|
| **Nobody made a gesture while standing**: no stretching, looking round or scratching; the dancers in Suran stood still. **Creatures were silent too**: their growls, moans and squeaks are part of these movements | everybody online, everywhere, all the time | chances for gestures: 3,270 of 3,441 placed people, 1,020 of 1,357 creatures; 842 of those creatures have sounds in them | OT3-2663, `0d85cd789` (engine, page, server list). Off with `?idlegestures=0`, or live through `[fx] off` | unit tests; s2571 not yet run |
| **Torches by the wrong place**: at night people held one in lit shops; guards in dark mines had none by day; rain at the dummy's spot put out every torch on the island, rain where one stood did not | everybody online | 294 placed people carry a light: 170 indoors where the original never lights it, 25 in dark places, 99 outdoors | OT3-2669, `5a0abba91` (peer) | unit test; s2170 (Caldera Mine by day, South Wall Cornerclub at night), not yet run |
| **Dwemer ghosts almost solid**: 0.9 instead of 0.4, shield and weapon 1.0 | everybody online, in Dwemer ruins | 60 levelled spots can roll one | OT3-2670, `1a3e7ce24` (engine) | unit test |

**Not wrong: ancestor ghosts.** They lost the same ability, but their mesh is see-through by itself (0.45 against 0.5). My first message about the ghosts
said tombs too; that was before I had read the mesh.

**The cost of the gestures:** 0.6 to 0.9 dice rolls a frame for 40 people at 60 fps, at most 15.6 in one frame (computed). The frame time on low has not been measured.

## What is left

| what | who sees it | state |
|---|---|---|
| **A werewolf's wide view is missing** in first person: `General_Werewolf_FOV` (100) is not in `openmw.cfg`, and the function that should return it returns "1" | players who are werewolves | OT3-2665, low, after the release. Look at it first |
| **Colour-changing meshes share one colour**: two copies of the same mesh show the state of whichever moved last | six meshes have such a colour change (counted) | OT3-1540, open |
| **A door moved by a world script** reaches the screen after it has come to rest, as one turn; a `PlaySound` without a place is heard only by who caused it | 22 doors and gates | as designed (OT3-307); not a fault |

## Low, in the first ten minutes: Seyda Neen and Balmora

The page's settings for low, against OpenMW's own (read). Ranked by how visible.

| # | what differs | how much | by mistake? |
|---|---|---|---|
| 1 | **People are drawn only to 3,072 units** (43 m); OpenMW has 7,168 | counted from standing places I chose, walls and people hidden by scripts not taken out: at Balmora's silt strider 9 of the 15 people within 7,168 units are missing, by the river 11 of 16, in the high town 9 of 12. In Seyda Neen 3 or 4 of 13 | no: each person costs 20 to 25 draws. [`actors-low-tier-pop-in.md`](actors-low-tier-pop-in.md), rebuild step 3. **It is the largest difference on low, and largest in Balmora** |
| 2 | people snap from one movement into the next | every person | no, original behaviour; OT3-2570 can ease it |
| 3 | sky and ground a little paler | every view outdoors | known, OT3-2529 (`?daycolour=1`) |
| 4 | dark rooms are lifted: least brightness 0.25 instead of 0.08 | every dark room, on every tier | on purpose |
| 5 | shadows end at 512 units, and houses cast none | outdoors | on purpose; OpenMW draws none unless asked |
| 6 | nothing is lost on low alone among signs, lamps and banners: Balmora's 37 swinging street lamps and its banners, and the creaking boats of Seyda Neen, run on the page itself | - | in order |

I found no new mistake that is only on low. The three above are the same on every tier.

## In order (read or counted; no fault found)

- **Scripts that animate, move or sound:** of the 31 retail scripts that play an animation 28 run on the page and one on both sides; the two left to the peer belong to nothing that is placed.
  Floats, signs and levers too. The 120 Sixth House bells and the world's doors run on the peer, and their sounds and turns are sent (`scriptfx.lua`, OT3-307).
- **People:** heads that follow you, idle remarks, greetings and shouts; steps and swimming come from the copy's own movement. No retail person sits or lies because of a script.
- **Meshes:** none of the 7,481 uses a picture-flipping controller, stencil or its own fog. Dark maps (22 meshes), glow maps (18), moving textures (50), changing transparency (51) are read on both renderers.
- **Records:** no reference to a missing file besides the retail games' own gaps (20,902 checked). Light flags mean here what they mean in OpenMW; no lamp has radius 0. Blood has the three types of the records.
- **Water indoors:** both ways of storing its height are read. **Settings:** no default of OpenMW was changed in `settings-default.cfg`.
- **Unchanged from OpenMW's own code:** spell effects on bodies (`effectmanager`), weapons in the hand, rings on water, summoning looks (two lines).

- **Spell effects:** all 141 name shapes that exist (cast, bolt, hit, area). **A friend who is a vampire** has the face of one: the spell is sent with the looks (`global.lua`, OT3-649).

## Not looked at yet

Beast races' feet and tails; a werewolf's body; hands and weapons in first person; the colours of spell effects;
the sun's path; the water of Mournhold's five open-air cells; textures that repeat although they were packed into a shared picture.

## The tools

`~/opentes3-work/gfx-diffs-combined/tools-pass333/`: readers for ESM, NIF and KF files, and one script for each count above.
