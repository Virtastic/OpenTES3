# 2292: a man was sent on a woman's errand, and nobody there would speak to him

- **Where:** `otherRoads` in `server/tools/scan-quests.mjs` (new rows `onlyFor` in `phase-quests.json`), `creditMember` in `server/src/core/quests.ts`; rule 12b of
  [party-credit-rules.md](party-credit-rules.md).
- **What:** Maurrie Aurmine ("The Beauty and the Bandit") sends whoever brings her the note from Nelos to a friend of hers. A man goes to Emusette Bracques (`MV_VictimRomance` 105), a woman to
  Barnand Erelie (100). Barnand's line is for a woman only.
- **What happened:** a man and a woman do the quest together and both hold the note (60). She gives hers. Party credit moved him to her 100. Barnand has nothing to say to him, and Maurrie takes the
  note at 60 only. He could not finish the quest by himself; only standing beside her when she talks to Barnand helped.
- **The other way round** did no harm: Emusette speaks to women as well.
- **Who:** a party of a man and a woman on this quest. **Severity:** medium (one side quest that cannot be finished).
- **Root cause:** credit asks what a stage gives and which road it is on, never whether the member can go on from it. A line may ask for the player's sex.
- **Fix (OT3-3397):** the scanner names the stages from which every line on asks for one sex. A member of the other sex is not moved there: he stays at 60 and gives his own note. In the retail files
  this is one stage. Race, clothes and illness were searched the same way, and no stage of a quest that non-vampires play needs a rule for them.
- **Who already stands at 100:** a man's own ending is shut there: Barnand's line asks for a woman, Maurrie's for stage 60, Emusette's for 105. Only a line said to women writes the 100, so the record proves the
  defect, and the next login moves him to 105, what Maurrie would have written for him (`repairStuck` in `server/src/core/stuckrepair.ts`). Emusette then thanks him. A woman at 100 and everybody at
  another stage are left alone.
- **Proof:** `server/test/sexroad2292.test.ts`: the real server, two women and two men in one party and a stranger beside them. The other woman is credited with 100 and 110 as before, the other man with 105
  and 115 as before, and neither man with 100. The table is made from the retail files. `server/test/stuckrepair942.test.ts`: the repair, whom it leaves alone, and the lines it relies on. Both red without the mend.
  Not played in a browser.
- **Ships with:** a peer image (server and tables). With an older table nothing changes.
