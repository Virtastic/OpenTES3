# 632: a stranger's kill emptied a quest's cave for up to three days

- **Where:** `server/src/core/content-table.ts` `storyRelevant` (asked by `worldstate.ts` `actorDeath`); `server/tools/scan-quests.mjs`
  `refEffects` (the phase refs).
- **What:** a unique hostile creature dies in one of two ways. If a quest needs it, its killer keeps it dead and it stands again for
  everyone else after 2 h (OT3-270, OT3-511). Otherwise it is an open-world kill, gone for everyone for up to 72 h. Two kinds of
  Solstheim creature were filed as open-world although a quest needs them:
  1. **Creatures counted through a global.** Their own OnDeath adds one, and another line of script or dialogue reads the total, so
     neither a Dead filter nor a GetDeadCount names them: the ten `atronach_frost_bm` of Aesliip's Lair (`deaddaedra >= 10` writes
     BM_Draugr 80) and the eight `bm_icetroll_fg_uni` of the Caverns of Karstaag (`trollsdead == 8` for Krish and BM_FrostGiant1,
     `krishcount == 9` for BM_FrostGiant2 70).
  2. **Creatures another creature shows.** Raven Rock's `bm_spriggan_co2` and `bm_spriggan_co3` enable themselves by
     `"bm_spriggan_co1".deathvar` (CO_10). Nothing in their scripts reads a journal, so they were no phase refs, though co1 and co4 are.
- **Who:** the second player to reach the cave or the mine, alone or in a party, whoever killed the creatures first. The count is each
  character's own, so with the creatures gone it could not be finished. Read, not played: with co2 and co3 outside every quest table,
  a client's own Disable of them is refused as the simulator's business (`world.enabled_peer_only`), so the simulator keeps two
  Fight 100 spriggans standing there for characters whose quest has not shown them.
- **Severity:** high: three quests stop, for up to 72 h, because a stranger did them first.
- **Fix (OT3-2007):** an actor whose OnDeath writes a global kept per character is a story's, as one with a kill stage is. A script on
  the player's own engine that shows or hides its object by a local of a quest ref's object makes that object a quest ref too,
  repeated down the chain (co3 waits for co2). On the retail files this adds the 18 creatures, the two spriggans and three
  Redoran councillors, whose death `RedoranMurdered` counts.
- **Side change:** 32 display items of Mournhold's museum were quest refs already; the table now also lists the `disable` in their script.
- **Proof:** `server/test/bloodmoon-counted.test.ts`: the wired case (a counted creature's death resets, a mudcrab's and a world-kept
  tally's do not) and the retail case (10/10, 8/8 and the four spriggans). Both fail without the fix. Peer rebuild (it regenerates
  the tables), no engine rebake. Not run in a browser.
- **Already dead on live:** a death stored under the old rule keeps its 72 h.
