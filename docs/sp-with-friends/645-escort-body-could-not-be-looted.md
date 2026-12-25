# 645: the body of an NPC that walked with me could not be looted

- **Where:** server `src/server.ts` (`onVariantDeath`), `src/phase/escort.ts`, `src/core/worldstate.ts` (`seedForkCorpse`,
  `forkCorpseOf`, the script `additem`).
- **What:** an NPC that follows a player for a quest is that player's own copy (an escort). At a copy's death the sim
  peer is asked for the body before the copy goes, but only for a private fight's copy (finding 069) and a copy at rest
  in another cell (OT3-678). Nobody asked for an escort's.
  - Died in its home cell: every open of the body was refused `absent_in_phase`.
  - Died elsewhere: the body was asked for only when the player opened it, after the copy had gone (by reading).
  - A quest item it carries was not paid to the player, as it is for a private fight's kill.
- **Quest:** `MV_SlaveMule`. Rabinna walks with the player, and `rabinna_death` puts 20 moon sugar on the body.
  Vorar Helas asks for 20 (stage 109, 200 gold). The player had to find the sugar elsewhere. 227 placed records can walk with a
  player; for the others it is their belongings.
- **Reproduce:** `server/test/phasefork.test.ts` "finding 645 wired" (killed by the player, by an NPC, by an NPC in
  another cell).
- **Who:** one player is enough. **Severity:** medium: loot and quest goods lost; no quest is stuck for good.
- **Fix (OT3-2106):** the holder is asked for an escort's body too, and whoever it walked with loots their own copy of
  it, as in finding 069. The row remembers the cell the `dead` fact is filed under, for one that died away from home. The
  item of a death script (finding 482) goes on it once, also away from home. Quest items are paid as for a private fight.
  - A friend who only walked along without the quest (finding 496) gets nothing: the death is not theirs.
- **Proof:** the three cases fail before and pass after; escort.test.ts checks whose body it is. Server only (peer image). Built on
  finding 482 (OT3-1877), which must be merged first. Not played: that the sim peer answers for an escort's copy as it
  does for the other two kinds is by reading.
- **What stands now:** finding [743](743-companion-body-cannot-be-searched.md) (OT3-2125) mended the same body for hired
  companions too, with what they had been given. The two are one rule since: the body is kept with the character the NPC
  walked with (`server/src/phase/followerpack.ts`, `bury` and `gift`), no longer in the cell's `forkCorpses`. Of this fix
  stand `escorts.walkersOf`, the quest items paid at the death, and the death script's own put taken as an echo. Its three
  tests are unchanged and pass.
