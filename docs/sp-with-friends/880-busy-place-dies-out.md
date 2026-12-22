# 880: a place many players walk through ran out of creatures

- **Where:** `openmw/apps/openmw/mwclass/creaturelevlist.cpp` (`rerollLevelledSpawn`, `rollNow`),
  `mwmechanics/levelledlist.cpp` (`getLevelledItem`).
- **What:** most wild creatures come from levelled lists, and many lists have a chance of nothing (75% for a cliff
  racer's, 25% for the sea's). When the server forgets such a creature's death it asks the sim peer to roll the list
  again (OT3-664), and that roll kept the chance of nothing. An empty roll left the spot empty, and the old corpse
  on the sim peer.
- **Why it stays empty:** in single player an empty spot is rolled again the next time the cell loads. The sim peer
  does not load a cell anew while people keep walking through it, so the spot was out until the place fell quiet or the
  server restarted. The busier the place, the emptier it got.
- **Numbers (retail data):** 5,346 of the 7,478 placed creature lists have a chance of nothing. On average 36% of the
  re-rolls at level 5 and above came out empty. A shore with only cliff racer lists is empty after a few rounds.
- **Who:** everyone who comes to a well-used road, shore or grotto after others. **Severity:** high in a full world,
  none for a player alone.
- **Decision:** OT3-641 / OT3-664 say "the corpse is deleted and a fresh creature is rolled". This is that, kept. How
  long it takes (12 to 72 game hours) is unchanged.
- **Fix:** where a creature was killed, the server's re-roll always stands one up: the chance of nothing is not
  rolled (nor the one of a list inside the list), and a list with nothing for the players' level gives its weakest
  entry. A cell load still rolls as the content says.
- **Not changed:** a spot that rolled empty when the peer first loaded the cell stays so while the cell stays loaded
  (the known limit in `KNOWN-LIMITS-V2.md`, OT3-663).
- **Proof:** `server/test/levelledreroll880.test.ts` compiles the real `getLevelledItem` with g++ and plays it
  (100 cliff racer spots, killed and rolled again 12 times: 0 left with the old roll, 100 with the new one); it failed
  first. The syntax gate passes in every mode. Not run in a game yet. Peer rebuild. OT3-2112.
- **Live:** `world.levelled_reroll_asked` 17 times in nine days and no `levelled_rerolled` answer. Not explained by this
  finding. The likely cause is finding 445 (the bodies were deleted when the cell was let go); not proved.
