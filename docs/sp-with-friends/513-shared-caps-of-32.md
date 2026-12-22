# 513: from the 33rd player on, a shared kill, a fresh chest and a quest greeting went missing

- **Where:** server `src/core/worldstate.ts` (`MAX_HITTERS`, `SEED_ASK_MAX_PARKED`), `src/core/greetowners.ts`
  (`MAX_OWNERS`).
- **What:** three lists were capped at 32 entries for all players together.
  - *Kill:* the peer names everyone who hit the actor, lowest player id first. Only the first 32 counted, so
    the players who had joined last got no kill, no `dead` fact and no quest loot from a boss they fought.
  - *Chest or corpse nobody has opened yet:* the server asks the sim peer for its contents and parks the
    openers meanwhile. The 33rd opener was never answered: an empty window, and every take refused.
  - *Forced greeting of a beaten actor:* the 33rd fighter pushed out the first, whose client then
    blocked the greeting (and its journal stage).
- **Reproduce:** `crowdquests.test.ts` "finding 513": 29 of 61 fighters without the kill; 69 of 101 openers
  without the contents.
- **Who:** more than 32 players on one actor or container. **Severity:** high there, nil in a small group.
- **Fix:** hitters and fighters are bounded by a full world (1024); every opener is parked once; the ops
  parked on a seed are bounded per player (32), not for everyone.
- **Proof:** both tests failed first and pass. The greeting list is covered by `forcedgreeting.test.ts` at
  the new bound; no crowd test of its own. Needs a server rebuild. OT3-1890.
