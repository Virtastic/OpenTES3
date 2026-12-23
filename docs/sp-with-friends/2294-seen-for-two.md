# 2294: one friend was seen, and the hidden one was "spotted" too

- **Where:** `SLIP_STAGES` in `server/tools/scan-quests.mjs` (`slips` in `phase-quests.json`); rule 8a of [party-credit-rules.md](party-credit-rules.md).
- **What:** Balen Andrano wants the Dwemer bone put into the chest beside Jeanne's bed, unseen. Two friends go in, one hides, the other is seen (`EB_Bone` 50).
- **What happened:** party credit gave the hidden friend the 50 as well: "I was spotted". Even a friend whose bone was already in the chest (40) was moved to 50.
- **What it cost:** Andrano's sleep amulet, then Jeanne's own errand and its Shardmauler: from 50 the quest goes to 70 and is over.
- **The same kind:** the wrong lie to the widow Arnsa Thendas (`MS_EstateSale` 25). She turns whoever stands there away for good; the friend who had said nothing could no longer talk her out of the
  dagger or buy it.
- **Who:** friends in one party on these two quests. **Severity:** medium (rewards lost for good in a side quest). The live build has it, by reading.
- **Root cause:** finding [1851](1851-a-friends-mistake-was-mine-too.md) keeps such mistakes with whoever made them, from a list picked by hand. These were missing; finding 1856 had called the two
  roads of `EB_Bone` the same, and they are not.
- **Fix (OT3-3401):** `EB_Bone` 50 and 55 and `MS_EstateSale` 25 are on the list. Who was seen is still taken along when the other goes on, as in 1851.
- **Searched for more:** the journal stages whose text says seen, caught, refused, disappointed or failed, and the script stages behind a test of what the player does (sight, invisibility, a blow, a weapon in hand). I took
  no other from that. It was no full search: finding [2300](2300-your-answer-closed-my-quest.md) found more of the kind by another way, the lost riddles and the refusals among them. The blow on Ingmar's draugr (`BM_Ingmar` 40) stays shared: the two fight the same draugr.
- **Proof:** `server/test/slips1851.test.ts` (retail files) and `server/test/seenbyjeanne2294.test.ts` (the real server: one seen, one hidden, one who had done it, one who joins the party while Jeanne is
  scolding, a stranger), red before. A friend who stands there unhidden is still seen: the chest's script runs on their own page and writes their own 50. Not played in a browser.
- **Who already has the 50:** the record does not say whether they were seen themselves, so staff put it right (docs/PLAYTEST-OPS.md).
- **Ships with:** a peer image (the tables). No engine rebake.
