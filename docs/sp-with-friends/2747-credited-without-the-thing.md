# 2747: friends credited a step before 4 December still lack what its line hands over

- **Where:** `server/src/core/stuckrepair.ts` (`STEP_THINGS`, `owedByStep`), `server/src/persist/cellstore.ts` (`keptBy`), `server/src/server.ts`. Ticket OT3-3795.
- **What:** until the build of 4 December 2026 a friend who stood by was given the journal step, but not the thing the line hands over ([095](095-party-credit-without-stage-items.md)).
  That mend helps whoever is credited from then on. Whoever was credited before it stayed without.
- **Result:** at sixteen steps of the three main quests nothing went on. The giver does not say the line again, and what comes next asks for the thing.

| step | what is missing | who waits for it |
|---|---|---|
| A1_2_AntabolisInformant 15 | Hasphat's notes | Caius |
| A1_4_MuzgobInformant 20 | Sharn's notes | Caius |
| A1_7HuleeyaInformant 50 | Huleeya's notes | Caius |
| B8_MeetVivec 50 and 55 | Wraithguard | the Heart of Lorkhan; only the way by Yagrum Bagarn is left |
| A2_3_CorprusCure 40 | Yagrum's boots | Divayth Fyr, who gives the potion for them |
| A2_4_MiloGone 15 | the key to the Ministry of Truth | its door (lock 80) |
| B3_ZainabBride 40 | the key to Falura's cage | its door (lock 60) |
| B8_MeetVivec 30 | the key to Vivec's palace | its doors (locks 75 and 100) |
| TR_Blade 20, 45, 50 | the first piece, the Dwemer shield, the third piece | the smiths |
| TR_Blade 65, 80 | the blade, the blade with its flame | Radac's ghost, Almalexia |
| TR_ShowPower 80 | the piece for the weather machine | the machine |
| BM_CariusGone 20, 25 | the skull | Tharsten Heart-Fang, who sends the player away without it |

  The three keys stop only somebody who can open such a lock neither with a pick nor with a spell.

- **Who:** a friend credited one of these steps between 16 November and 4 December who did not also stand by at the next one. How many there are is not known. **Severity:** high for them.
- **The proof in the record:** `topicLog` keeps the number of every line a character has heard, since the first build. The step is in the journal's log, and none of the lines
  that write it is among those.
- **Fix:** such a character finds the thing in the pack at the next login. It is written down on the ledger party credit uses (`creditedItems`, finding 096), so it never comes twice, not from
  here and not from a friend. The Christmas release keeps that ledger too: a way back to it and forward again changes nothing, and `before-rollback.mjs` has nothing to do.
- **Nobody gets it who** heard the line; has the thing in the pack, on the way, with a companion or in a chest of theirs; was credited with it by a later build; has passed the next step, now or at any
  time before; has heard the line that takes the thing (`taken`); or whose record of heard lines is empty, full or unreadable, because that proves nothing. No Wraithguard for whoever has begun the way by Yagrum (any stage of CX_BackPath), or has either of
  his two. The key to Falura's cage only until she has her clothes (45), the key to the palace only until Vivec has spoken (34).
- **The blade of Nerevar** is one thing in five steps, each made of the one before. Whoever has a later form gets no earlier one, so the repair never makes a second blade. Left out:
  - *Karrod's piece (35):* he says his line until he has given it, so nobody is stuck there.
  - *The three pieces at 60*, once a friend's smith has them: whether the smith is at work for this player as well is not in this list. Staff.
  - *The plain blade still in the pack at 80 to 99:* the flame would be a second blade. Staff give the one and take the other.
- **What it cannot tell:** somebody who heard the line, whose line dropped in that same second, and who has since lost the thing, looks the same and gets another one.
- **Switch:** `[rules] oldStepThings`, on by default. `[persist] stuckRepair = "report"` only names them in the log (`players.stuck_repair`, 2747, by character id, no name).
- **For staff:** `docs/PLAYTEST-OPS.md`, the table of characters stuck since before the Christmas release.
- **Proof:** `server/test/stepthings2747.test.ts`: each gift and each refusal, the chests, the game's own lines, and one login on the real server. Written, not run. Not played.
- **Ships with:** a peer image (server only). No engine bake, no new tables.
