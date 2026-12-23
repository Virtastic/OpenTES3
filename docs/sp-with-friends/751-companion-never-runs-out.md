# 751: what a companion shot, drank or read never left its pack

- **Where:** `openmw/files/data/scripts/mp/variants.lua` (sim peer), server `src/core/worldstate.ts`,
  `src/phase/followerpack.ts`.
- **What:** a companion's pack is kept by the server (finding 740). The body on the sim peer has the same things, and
  uses them: arrows and bolts, thrown weapons, potions, scrolls. Nothing told the server. In the original they are gone.
  - Give Calvus Horatius arrows: they are all in his pack after every fight, and full again on his body at the next
    stand-up (a relog, a peer restart, an unloaded cell).
  - A potion he drank could be taken back out and drunk again.
- **Can it multiply goods?** Yes, slowly: a quarter of the plain arrows that hit are found on the enemy
  (`fProjectileThrownStoreChance`), and his pack still had every one of them.
- **Who:** retail has three who share their pack: Calvus, the pack rat and a Bloodmoon bear. Only Calvus uses anything.
  **Severity:** medium.
- **Fix:** the peer looks every 2 seconds at what the body was seen to hold and holds no more (ammunition, thrown
  weapons, potions, scrolls only) and says so (`FollowerUsed`). The server takes it off that character's pack, never
  more than is in it, and an open share shows it. Only the peer that holds the cell is believed. What the player
  puts in or takes out is not a use, nor is an enemy's arrow stuck in the companion and shot back.
- **Limits:** a use in the 2 to 4 seconds around the player's own move in the pack is not counted. Wear and spent
  charge of the companion's gear are still not kept: its gear is as it was given at the next stand-up. That makes no
  goods, only spares a repair. The arrows of a companion on a body are in every looter's copy of it, as any NPC's are.
- **Proof:** `companionpack740.test.ts` "finding 751" (walking and told to wait), Lua runner "finding 751" (five
  checks); all but "nothing used, nothing said" failed before. Not run with an engine. Peer rebuild (server and Lua),
  engine rebake for the same scripts. A peer without the new Lua says nothing, and all is as before. OT3-2459.
- **In a browser:** `s1983` (Calvus Horatius with a bow, arrows and potions against a kwama forager) plays this with a real client
  and the real sim peer. On 65b8c54f (2026-12-23) the three potions he drank came off his pack; the arrows were not tested: the enemy was
  then a scamp, which normal weapons do not hurt, so he used his fists.
