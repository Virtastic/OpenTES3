# 1002: at the end of Tribunal the friend never got Almalexia, and their game and the server undid each other about 17 times a second

- **Where:** `server/src/core/content-table.ts` (`adoptContentList`, `effectTables.stageLocals`), read by `quests.ts` `creditLocals`;
  the loop: `phase/capture.ts` and `server.ts` (the correction of a follower's own toggle).
- **Seen:** s1941 on the images of 2e333f582 (2026-12-22): both friends in the Dome of Sotha Sil, A finds the body, B is credited
  TR_SothaSil 50. "alm-b: Almalexia appears" timed out; B's log and the server's show her switched on and off 1,130 times in 70 s.
- **Two defects:**
  1. **The credit that names an object never matched.** `phase-quests.json` says `state@c:14127:1`, in the scanner's count of files; a
     world's list starts with builtin.omwscripts, so a client says `c:14127:2`. The other tables were re-keyed when the list is
     known, this one was not. B's copy of `Sotha_Alma` read `state` 0 and hid her on every frame. Since c68871e75 (2026-12-10, finding
     395); the live build is older than that and has no such credit at all.
  2. **The loop.** B sees the leader's world, where she stands. B's script hid her, the server put her back, the script hid her
     again. Since 2e97acc44 (2026-11-11), so the live build has it too; its log of 216 h shows no case. Only B's client and the server
     exchange it, nobody else in the cell hears it, but it fills B's 20 script notes a second, so B's other quest notes wait.
- **Which steps were broken by 1, for the friend who is credited** (every credit in the retail files that names an object):
  - Main quest: none.
  - Tribunal: **TR_SothaSil 50** (Almalexia never comes: no speech, no fight in a world of their own) and **TR_ShowPower 90** (the
    three levers of the weather machine and the coherer in its box read `PowerOn` 0: no TR_ShowPower 95 of their own).
  - Bloodmoon main quest: BM_Smugglers 93 (the smugglers in Gandrung Caverns stay as they were, 396), BM_Beasts 30 and 40 (the arrow
    cannot be taken out of the bear, 787).
  - Elsewhere: HT_Monopoly 31 to 34, HR_Stronghold 231 and 232, DA_Boethiah 70 (786).
- **Severity:** high.
- **Fix:** 1: `adoptContentList` re-keys the names after `@` too (389a81de6). 2: ended by finding 812 (the leader's state goes out with
  `own`, and the engine keeps the follower's script off the object); no code of its own.
- **Why no test saw it:** those of 394, 395, 396, 786 and 787 compare the scanner's names or write the scanner's key into the client's
  message, and the story replays (`creditserver.ts`, `storyreplay.ts`) held the tables as scanned and sent no local through the server.
  Both now hold them in a world's order (`inWorldOrder`), and the replay sends every local a line or a script sets.
- **Proof:** `server/test/tribunalcredit1002.test.ts`, on the retail tables and a world's content order: the two Tribunal steps for the
  friend (failed without 389a81de6), and a friend who is not credited beside the leader's Almalexia: one change on the screen, no report
  (passed with 812 alone; without 812 the same scene went 84 rounds in 1.5 s). `creditlocalkeys1002.test.ts`. The friend's engine is a
  model there. Server rebuild for 1; for 2 also the engine rebake of 812. In the game: s1941, unrun since. OT3-2307.
