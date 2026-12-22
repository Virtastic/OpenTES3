# 884: a page closed right after paying came back with the payment and the paid question

- **Where:** `openmw/files/data/scripts/mp/cutmenu.lua`, `server/src/core/quests.ts` (DialogueMenu, finding 436).
- **What:** a choice menu nobody answered is kept, so the NPC asks again (finding 436). A line that takes an item
  before it asks sends that menu at once, and it outlives the page; the pack goes out as a 2 s difference and does
  not. A page closed between the two left the character's record with the item AND the menu it had paid for.
- **What the player sees:** Galms Seles (Tribunal, "game of shells"): bet 1000 gold, close the page at once, log in:
  the 1000 gold is back and he still asks "Continue", for a chance at 2000. The same with Divayth Fyr's Boots of
  Flying and Ingwold's levitation potion: the item is kept and the quest goes on.
- **Evidence:** read in the code while looking into a failed run of s1726, and shown by the test. Not seen in play;
  the live log was not searched for it. Caius's package is not a case: it has no value, and the login gives it
  again at stage 1 on purpose.
- **Reproduce:** `server/test/openmenu436.test.ts` (the menu, then a login without the pack's declaration).
- **Who:** anybody, on purpose or by a lost page. **Severity:** medium.
- **Fix:** the menu names the item and what was left of it. The server keeps it only once the record's pack shows the
  payment; otherwise the menu goes (`quest.open_menu_unpaid`) and the speaker asks for the item again. A client from
  before the fix behaves as before.
- **Proof:** two of the four new checks failed first; all pass now, and the Lua runner's. No browser run yet. Server
  build and engine rebake. OT3-2241.
