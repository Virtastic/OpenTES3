# 1782: Corprus gave its Strength and Endurance once more at every lost line, and a login after the cure lost them

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (the Corprus count at a restore), `server/src/core/playerstate.ts` `PlayerCorprus`,
  `server/src/core/stuckrepair.ts`.
- **How the game has it:** Corprus worsens once a day: one point less of four attributes, one more of Strength and Endurance. When it ends, the
  engine gives back the harm of every worsening and leaves the gain on the character for good (`spelleffects.cpp`, the end of the
  Corprus effect).
- **What went wrong:**
  1. *A lost line in the same page.* The login rebuilds the character: the disease ends and begins again. The gain of its worsenings stayed on the
     body, and finding 134's restore laid it on once more. With three worsenings: 4 points, then 7, then 10.
  2. *A login after the cure.* The gain was in no record. A new page began without it.
  3. *Another character in the same page* inherited what the first one's disease had left.
  4. *A cure the page never ran* (a friend's drink of the potion while the player was away, the repair of finding 987): the
     harm stayed as damage, the gain was lost, and the old count waited for the next Corprus.
- **Reproduce:** catch Corprus, wait three days, drop the line without closing the page: Strength is 3 higher at each return. Or: be cured,
  reload: Strength and Endurance are back where they were before the disease.
- **Who:** everybody between Dagoth Gares and Divayth Fyr, and after. A night logged out alone is 10 to 14 worsenings (finding 748), so
  each lost line after it adds as many points. **Severity:** medium. Live build: 1 to 4.
- **Fix (OT3-2955):** the page counts the worsenings of diseases that have ended (`k`, stored with the character beside the running count) and
  what lies on its own body. A restore brings the body to the character's number, up or down. A record whose disease is gone gives back the
  harm and keeps the gain.
- **Second step (review):** the count was the one of the last look, up to a second old, and nobody looks while the line is down. A worsening in
  between was left on the body (four worsenings: 6 points, then one more each time it happened). The restore now asks the engine first. A death
  ends the disease and the spellbook starts it again at once, so fewer worsenings than at the last look means that the earlier ones have
  ended (they were lost from the count: 10 points for 5 after the next login). A corpse does not declare its attributes (finding 063), so it does
  not declare the count either: a page closed just then left the harm of the ended disease in the record with nothing to explain it.
- **Proof:** eleven checks in the Lua runner against a model of the engine's rule (eight of them failed on the old code: 7 points for 4), five more for the second step (all failed on the first),
  `corprusworsen.test.ts`, `stuckrepair942.test.ts`. Not played.
- **Not repaired:** points already doubled or lost before this build. A doubled gain is not in the record, so a reload removes it.
- **Limits:** the simulator's body of the player has the running disease with the count of its own time only, so it hits with that much less Strength.
  Under `cureCheck = "enforce"` the harm of case 4 would need a cause; it is on `observe`.
- **Needs:** engine rebake (client Lua) and server.
