# 1161: an item the server gives was lost in a server crash, or there twice after a closed tab

- **Where:** `server/src/core/owedgives.ts`, `server/src/server.ts` (`creditItem`, quest loot, the helper's gold, plugin
  rewards), `server/src/core/quests.ts`, `server/src/persist/playerstore.ts`.
- **What happened, lost:** a friend who stands by at a stage gets its unique item too (Wraithguard, B8_MeetVivec 50). The
  stage and the "already given" mark went to disk at once. The item itself was remembered in memory until the friend's
  next pack declaration (finding 098). A server that crashed in between came back with "given" and without the item, and
  nobody gives it again.
- **What happened, twice:** the client also reports the item the moment it is in the pack. A tab closed after that report
  and before the declaration counted both the report and the debt: two Wraithguards.
- **Also:** the item of a quest body somebody else looted, the helper's gold and a plugin's reward were not
  remembered at all, so an ordinary dropped connection was enough to lose them.
- **Who:** friends in a party. The time window is the 2 s to the next declaration, longer on a dead link.
  **Severity:** medium (rare; what is lost can be the item a quest line needs).
- **Fix:** one function gives everything. The debt is written with the character's row, in the same write as the mark, and
  goes into the pack when a new process reads the row. A report of the item settles it.
- **Proof:** `server/test/owedcrash1161.test.ts` with a real server and a copy of its data folder as the crash: 0 items
  instead of 1 after the crash, 2 instead of 1 after the closed tab before the fix. That quest loot, helper gold and
  plugin rewards go through the same function is read in the code (source checks in two tests), not played.
- **Not covered:** an item staff hands out by hand (`core/admin.ts`) is still not remembered.
- **Needs:** a server rebuild. OT3-2518.
