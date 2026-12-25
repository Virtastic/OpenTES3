# 1161: an item the server gives was lost for good in a server crash

- **Where:** `server/src/core/owedgives.ts`, `server/src/server.ts` (`creditItem`, quest loot, the helper's gold, plugin
  rewards), `server/src/core/quests.ts`, `server/src/persist/playerstore.ts`.
- **What happened, lost:** a friend who stands by at a stage gets its unique item too (Wraithguard, B8_MeetVivec 50). The
  stage and the "already given" mark went to disk at once. The item itself was remembered in memory until the friend's
  next pack declaration (finding 098). A server that crashed in between came back with "given" and without the item, and
  nobody gives it again.
- Finding 735 (merged first) had made one function for every gift and stopped the second copy after a report; its own
  "left" was this crash.
- **Who:** friends in a party. The time window is the 2 s to the next declaration, longer on a dead link.
  **Severity:** medium (rare; what is lost can be the item a quest line needs).
- **Fix:** what is owed stands in the character's row too (`owed`), written by that one function (`giveItem`) before the
  item is sent and together with the "already given" mark; it goes into the pack when a new process reads the row, once.
  A pickup of the same thing that was open at the crash (finding 915) is not taken for settled by it. Two gifts of one
  kind in a row are owed one after the other, or the first to land settled both. Staff gifts go the same way.
  The item a line gives the one who talked (finding 737) is on disk too, until it is shown or its five seconds are over.
- **Proof:** `server/test/owedcrash1161.test.ts` with a real server and a copy of its data folder as the crash: 0 items
  instead of 1 without the fix. It counts exactly one after a crash before the report, after the report, after the
  declaration, and when the page outlives the crash and reports again. `gifttake1161.test.ts` for the open pickup. Not played.
- **Needs:** a server rebuild. OT3-2518.
