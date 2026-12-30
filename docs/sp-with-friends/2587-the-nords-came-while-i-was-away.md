# 2587: six Nords a friend could never meet

- **Where:** "Drastic Measures" (CO_13a, East Empire Company, Carnius's side of Raven Rock). `server/src/phase/effectcheck.ts`
  `buildEffectTables` (`gatedEnables`); the scripts ColonyToralf, ColonyAlfbrand, ColonyAudmund, ColonyBryngrim, ColonyOrmvard, ColonyValgeir.
- **What:** Toralf and his five men hide below stage 10 and show themselves at exactly 10, between 20:00 and 22:00. At 20 their scripts show
  nobody. A friend whom the party gives 20, and who had not seen them come, had a journal that no longer lets them come. The server holds
  the six hidden for everybody whose own world does not say otherwise, and it left this Enable to the player's own game on purpose (the script
  asks for an hour, finding [764](764-stage-shows-what-the-script-still-waits-for.md)).
- **How to reproduce:** A and B both have CO_13a 10 and are not in one party. In the evening A goes to the camp and the Nords come. Then B joins
  A's party, and A talks to Toralf about the equipment (20). B leaves the party. In B's world the camp is empty, at every hour and after every login.
- **Who:** friends in one party. When the friend was already in the party and beside A as the Nords came, they were shown to both. A player
  alone cannot pass 10 without having met them. Strangers are not affected.
- **Severity:** medium. Rare, but the quest stops for good: 25, 30 and 40 need all six.
- **Fix (OT3-3509):** past 10, and until their own scripts write 40 (all six dead), the server writes them as shown for that character, at the
  stage and at the next login. At 10 itself nothing changes: the hour is the script's. Whoever fell stays dead. The rule is for every script that
  hides its object below a stage and shows it at exactly a stage of the same quest, asking for more than the journal; in the three games that is
  these six.
- **Not a way round it, followed through the code:** the mark that a man has his gear (`ormvardequip` and the other four) is set by his line on the
  page of whoever gave it, kept with that character (`quests.ts` memberVar), told to no other player, handed out at a cell entry or a login from
  the character's own record only, and named by no credited stage: what B hands over cannot move A to 25, in this code or in the Christmas release.
- **Whoever is stuck already** gets them at the next login, no help needed.
- **Proof:** `server/test/nordsmet2587.test.ts` (the rule, the login, two players on a server, the retail list), `alsoasked764.test.ts` (nobody at 10).
  Written, **not run**. Played by nobody: unproven.
- **Needs:** the server image. No engine image, no new quest tables.
- **Found by:** [the list of exact stages](../quest-audit/exact-stages.md) (OT3-3506).
