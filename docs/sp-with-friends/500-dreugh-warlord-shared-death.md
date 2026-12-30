# 500: one player's kill of the Dreugh Warlord kept him, and the shrine's cuirass, from everybody for 72 game hours

- **Where:** `server/tools/scan-quests.mjs` (`killStages`, story-kills.json), `server/src/core/content-table.ts`
  (`hasKillStage`), read by `worldstate.ts` `actorDeath`.
- **What:** the Koal Cave shrine (`shrinekoalcave`, TT_RuddyMan 100) gives `dreugh_cuirass_ttrm` only to a character
  whose own dead count holds `dreugh_koal`. He stands once in the world, is hostile and does not respawn. The kill
  writes no stage, so the scanner did not list him and his death followed the open-world rule: a shared corpse for 72
  game hours (12 at the soonest in a busy cell). Every pilgrim who came after somebody else's kill donated the wax,
  got the blessing and the stage, and no cuirass.
- **Reproduce:** `server/test/phasefork.test.ts` "finding 500 wired".
- **Who:** strangers on the Pilgrimage of the Seven Graces, more the busier the server is. A party that fights him
  together was credited together already. **Severity:** medium (a reward, not the stage; the shrine takes wax again).
- **Fix:** a `GetDeadCount` branch that gives the player an item is a row of story-kills.json too, with `reward` and no
  quest. It counts only for how long the death lasts: he stands again after 2 game hours for everybody but the
  characters credited with the kill. It is no stage of any quest, so the kill credit checks do not see it.
- **Proof:** both tests failed first (`questscan.test.ts` "a GetDeadCount that gates an item", `phasefork.test.ts`
  "finding 500 wired"). On the retail data `dreugh_koal` is the only row that changes and story-kills.json the only
  table. Since January `guildhouseplans.test.ts` guards it for every kill a guild, House or Temple script counts (it had an exception for the warlord, OT3-1928; not run yet since). Not yet seen on a real peer (s1764 plays it). Needs the tables and the server rebuilt (peer image), no engine rebake. OT3-1937.
