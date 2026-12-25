# 1645: two friends killed several of one kind, and only one of them was counted beyond the first

- **Where:** `server/src/phase/capture.ts` (`fresh`, the ledger), asked by `server/src/core/worldstate.ts` (`tallyKill`).
- **What:** a quest's own actors (those a quest shows, moves or stands up again) die as the characters' own copies. When two characters
  own the death, a party or two people who watched guards do it, both hold every one of the dead. One of the two had a kill count
  (`GetDeadCount`, the `Dead` filters) of 1 for good, however many fell.
- **Who:** the retail plans that ask for more than one of a kind: the machines in Plaza Brindisi Dorom (`TR_MHAttack` 30) and the Shrine
  of the Dead (`TR_ShrineDead` 50) of the Tribunal main quest, Karstaag's trolls (`BM_FrostGiant1` 80), the ten rats of `EB_Pest` 40, the
  spriggans of `CO_10` 30, Rerlas Mon's pack rats, the rats of `FG_RatHunt` and of `MS_CrimsonPlague`, where the victims die as copies.
  Seen: `EB_Pest`, `CO_10`, `TR_ShrineDead`. The dead do not come back for whoever holds them dead, so the step could not be
  finished alone afterwards. Party credit hides it only where the friend goes on first and stands beside them.
  **Severity:** high: a main quest can stop for good for one of two friends.
- **How it was found:** the quest matrix with two friends in a party, played on the server without browsers (OT3-2809).
- **Root cause:** finding 642 counts no death of somebody already dead in the character's own world, unless the `dead` fact was written
  for this very death a moment ago. The note of who took a death a moment ago held one name for each actor. Two owners are written one
  after the other, before either is counted, so the first of them was forgotten. The first death was still counted (nothing to compare
  with), none after it.
- **Fix:** the note holds everybody who took the change within the window, each with their own time. A friend who shares a script's
  kill is noted as well.
- **Proof:** `phasefork.test.ts` "finding 1645 wired": three of a kind, a party and two strangers with no human killer; before the fix one of the two counts
  1 of 3. The three plans above in the model, party mode. Not played in a browser.
- **Live:** no. The live build 8093645c does not have finding 642 yet; this would have come with the Christmas release.
- **Needs:** a server (peer image) rebuild. **Ticket:** OT3-2872.
