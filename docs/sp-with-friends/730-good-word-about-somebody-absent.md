# 730: a line that puts in a word with somebody else was forgotten at the next reload

- **Where:** `openmw/apps/openmw/mwscript/statsextensions.cpp` (`noteScriptDisposition`), `actors.lua`
  (`noteScriptDisposition`), `server/src/core/quests.ts` (`scriptDisposition`).
- **What:** some lines change what a third person thinks of you, mostly one who is in another cell. The player's own page
  took the change and nobody recorded it, so it was gone after a reload, a relog or a crash. In the retail data:
  - Fargoth, given his ring back: Arrille likes you 40 better (the first reward most players get, and the first shop);
  - Caius, when you report: the six Blades trainers 20 better each; before you go to Vivec, Mehra Milo 20 better;
  - Nileno Dorvayn, Avon Oran, Athyn Sarethi, Turedus Talanian, Galos Mathendis, Arara Uvulas, Hlormar Wine-Sot,
    Tharsten Heart-Fang, Piernette Beluelle, Zabamund and others: rivals and patrons, better or worse.
- **How to reproduce:** new character, give Fargoth the ring before you have been in the tradehouse, reload the page, go to
  Arrille: his disposition is what it was without the ring.
- **Who:** everybody, alone or with friends. **Severity:** medium (prices, services and lines that ask for a disposition).
- **Root cause:** what the speaker thinks is read when the conversation ends; what a script of the game changes is noted by
  the engine (OT3-451). A line's result was counted as conversation, so a third person fell between the two. And the
  server refused a change for an NPC the player cannot see.
- **Fix (OT3-2384):** the engine notes the change when the line's speaker is not the one it is about, and when a
  dialogue-started script (`PrisonSafe`, `CorprusBeastSafe`) makes it far away. The server takes it from afar only
  while the player is talking or has just been, under the limits it had (one character, -100 to 100, 20 a minute).
  - Not met yet in this session: the page does not know what the server holds from other days, so it sends the change
    itself (`add`) and the server adds it. Without that a bribe of last week would have been overwritten.
- **With a friend:** it is the talker's own, like every disposition.
- **Proof:** `scriptdisposition.test.ts` "730" (2 tests, both failed before), 2 checks in the Lua runner, C++ syntax gate. Not
  played; no browser run.
- **Needs:** an engine rebake and a server rebuild. In either order nothing breaks: an old server drops the note
  as it did, an old page sends none.
