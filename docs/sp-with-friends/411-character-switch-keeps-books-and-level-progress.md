# 411: a character switch in one tab kept the last character's read skill books and level progress

- **Where:** `openmw/files/data/scripts/mp/identity.lua` restore: the record's `usedBooks` were only
  ADDED to the engine's set (`mp.markUsed`), and `levelProgress` was applied only when stored;
  `openmw/apps/openmw/mwmp/luabindings.cpp` had no way to replace the set.
- **What:** the engine's NpcStats survive a character switch without a reload (as finding 132 found
  for the greater powers). Character B could not learn from any skill book character A had read on
  that engine (vanilla: each character gains from each book once), and a B with no stored level
  progress kept A's progress and per-attribute skill increases: an early level-up with A's x2..x5
  attribute multipliers.
- **Reproduce:** Lua runner, "finding 411": apply A's books, then B's record (none): A's set stayed;
  `applyLevelProgress(lv, nil)` left A's 7 / x5 Strength.
- **Who:** anyone switching characters in one tab (two friends sharing a computer, an alt).
  **Severity:** low.
- **Fix:** `mp.setUsedIds(list)` (NpcStats::clearUsedIds, then flag each) replaces the set;
  `identity.applyUsedBooks` replaces it whole (none = none) and reseeds the diff;
  `identity.reportBooks` is the extracted tick report; `identity.applyLevelProgress` replaces the
  progress and every attribute/specialization count (unlisted = 0, none stored = 0). The old check
  "a record with no levelProgress leaves the live counter alone" now expects 0 (the live counter at
  restore is the boot template's 0 or the last character's).
- **Audited, no failing test (character progression with friends):** skill books per character
  (OT3-16 usedBooks, server union, bounded); weapon/armour/block uses follow the peer's real blow
  (OT3-447, backlog 307); stat raises from trainers/books/level-ups are paced by a refilling bucket,
  never refused (OT3-278); quick level-ups (039, 361), reputation (043), powers once a day per
  character (132), service fees paired with the payer's pack (feepair, 220), crafted record quota
  (041). Open question (C++ only, not unit-testable here): a Cast-on-Strike weapon's Enchant use
  on a hit against a peer NPC is counted only by the client's local strike, never forwarded from
  the avatar.
- **Proof:** the Lua runner's finding 411 checks failed first (3 FAIL), 4569 passed after,
  RUNNER COMPLETE; syn-hooks (gcc + clang) ok. Needs an engine rebake. OT3-1809.
