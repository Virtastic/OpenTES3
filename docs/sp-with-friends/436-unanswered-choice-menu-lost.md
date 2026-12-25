# 436: A choice menu nobody answered was lost for good

- **Where:** `openmw/files/data/scripts/mp/cutmenu.lua` (new), `player.lua`, `global.lua`, `outbox.lua`;
  `openmw/apps/openmw/mwmp/openmenu.hpp` (new), `mwdialogue/dialoguemanagerimp.cpp`
  (`reopenMenu`), `mwmp/luabindings.cpp` (`mp.setOpenMenu`); `server/src/core/quests.ts`
  (`dialogueMenu`, `creditMenu`, `sendOpenMenus`), `PlayerDoc.openMenus`.
- **What vanilla assumes:** one player, who cannot leave an open choice menu. So one line can write
  a journal stage and open the menu, and the topic never has to offer it again: Llaalam Dredil's
  "running an errand" writes EB_Express 10 and asks, and at 10 he has no line for it.
- **What happened in multiplayer:**
  1. **The friend.** Party credit moves a friend beside the talker onto the menu's stage (085). An
     answer that is an ending is never made for them (094). So when the talker says no, the friend
     stays on a stage whose menu only the talker ever saw.
  2. **The cut.** The page closes, the connection drops or the character dies with the menu open.
     The stage is saved and the menu is not.
  3. **The item.** The same cut, on a line that takes an item and then asks. Caius Cosades takes the
     package and asks "Yes" / "No"; to a player without the package he has only a Goodbye, so the
     main quest ends at its first step. Divayth Fyr does it with the Boots of Flying, just before the
     Corprus cure.
- **Who is affected:** the friend in case 1, the talker in cases 2 and 3. The quest cannot go on for that
  character unless something else in the game moves it.
- **How to reproduce:** two party members at EB_Deed 15 by Alusaron. A asks "get that contract" and
  says no. B's journal reads 20, and Alusaron says nothing more to B about the contract. Or: give
  Caius the package and close the page before you answer him.
- **Scale (retail, three ESMs):** 133 lines write a stage and open a menu. For 55 of them the same
  speaker has no way back to it; for some of those another speaker can still move the quest. Two are
  first contracts: EB_Express 10 and VA_VampCult 10. The scan judged one plausible state per line,
  so the number is approximate; the four quests in the test were checked line by line.
- **Severity:** high: the quest is stuck for good and there is no save to load.
- **Evidence from play:** none. Found by reading the data, not from a player's report.
- **Fix:** the client tells the server when such a menu opens and when it is answered. The server
  keeps it on the character, sends it back at join, and hands it to a friend it credits with that
  stage. The next talk with that NPC opens on the menu in place of the greeting, as long as the
  quest is still at that stage and at least one of the answers still has a line. Only the `Choice` lines run again, never the journal, items or gold.
- **Proof:** `server/test/openmenu436.test.ts` (4 of its first 6 checks failed before the server
  change; the retail checks show six speakers with no way back, Caius and Divayth Fyr among them) and the `finding 436` checks of the
  Lua runner. Both C++ files pass the syntax check with g++ and clang. Nothing has run in a browser.
- **Scenarios:** s1725 (the friend and the cut) and s1726 (Caius's package), both **unrun**.
- **Not covered:** a character already stuck before this ships, since no menu was kept for them. And
  topics that are not menus: Sinyaramen (VA_VampChild 70 to 90) ends every later talk, in the retail
  game too.
- **Needs:** an engine bake and a server build. An old client with a new server, or the reverse,
  behaves as before.
