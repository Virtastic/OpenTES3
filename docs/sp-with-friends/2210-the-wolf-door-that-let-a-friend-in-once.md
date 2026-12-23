# 2210: the wolf door of Hrothmund's Barrow let the friend beside you in on your answer, and never again on theirs

- **Where:** `server/tools/scan-quests.mjs` (`scriptCreditLocals`), `server/src/core/stuckrepair.ts`. Bloodmoon, "The Patchwork Airship" (`BM_Airship_a` 20).
- **What:** the door asks a riddle, one time. The right answer writes the journal and a mark on the door (`controlvar` 2), and the door opens for whoever
  has the mark. A friend who stands beside gets the journal line and not the mark. For them the door asks the riddle again, sees that the journal has
  the answer already, and does nothing more: at every later click it stays shut.
- **How to reproduce:** two friends in a party at the barrow; one answers. The other clicks the door, now or later alone.
- **Who:** every friend who did not answer themselves. The barrow holds the end of the airship quest and the axe for the mead hall (`BM_MeadHall`).
- **Severity:** high: neither of the two can be finished by that character.
- **Fix:** when the tables are built, a mark that one of a script's own opening branches (`Activate`) asks for is handed on with the stage, as the marks other
  stages ask for are ([786](786-second-goldbrand-for-the-credited-friend.md)). In the three games that is this one door. Characters who are stuck already
  get the mark at their next login.
- **On purpose:** whoever gave a wrong answer themselves (stage 10, the door shut for good as in the original) and then gets 20 from a friend's right answer finds
  the door open too: their journal says so.
- **Proof:** `scriptlocalcredit786.test.ts`, `stuckrepair942.test.ts`, `fromzero1390.test.ts` (red before). The door's own script is played with models; not in a browser.
- **Ships with:** a server rebuild (it builds the tables). **Ticket:** OT3-3373.
