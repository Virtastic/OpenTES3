# 502: abandoned twin scripts hid what a quest stage gives, so a credited friend went without it

- **Where:** `server/tools/scan-quests.mjs` (phase-quests.json `items`, `spells`, `standing`, `globals`, `scripts`,
  `journey`, `body`, `dreams`), read by `server/src/core/quests.ts` `creditParty`.
- **What:** those rows list only what EVERY writer of a stage does. The game data keeps old copies of live scripts that
  are attached to nothing and started by nothing (`bill_*` in the Temple quests, `werechange2script` and
  `weredreamscript1..3` in Bloodmoon). They write the stage bare and never run, and each one counted as a writer:

  | stage | what the friend missed |
  |---|---|
  | TT_BalUr 100 | the `shrine_balur_sp` spell the Bal Ur shrine teaches |
  | BM_FrostGiant2 100 | the `bm_hunterwind` spell |
  | BM_BearHunt2 10, BM_Ceremony2 10, BM_FrostGiant2 10 | their own way there: the only live writer (`werechangescript`) moves the werewolf, and a friend beside them was credited and left behind (finding 111's rule) |
- **Reproduce:** `server/test/questscan.test.ts` "finding 502".
- **Who:** a party member credited one of these stages. **Severity:** medium.
- **Fix:** the rows ask only the writers that can run (`liveSources`, `liveWriters`): a script with class reason
  `unreferenced` is left out. A stage that only such scripts write is unchanged.
- **Proof:** the test failed first. On the retail data the five rows above are the only ones that change. Needs the
  tables rebuilt (peer image), no engine rebake. Not played. OT3-1966.
