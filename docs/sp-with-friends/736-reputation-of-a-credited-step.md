# 736: a friend credited with a quest step never got the reputation or the skill point its line gives

- **Where:** `server/tools/scan-quests.mjs` (`raises`), new `server/src/core/stageraises.ts`, `quests.ts` (`journal`,
  `creditParty`), `playerstate.ts` (the page's totals), `identity.lua` (`selfRaise`), `outbox.lua`.
- **What:** a quest line often raises the character's own numbers beside the journal entry: Reputation at 148 stages of
  Morrowind.esm (Moon-and-Star +5, each Hortator +4, Wraithguard +5, most last steps of a guild quest +1), a skill at five and
  Strength at one. Party credit hands on the stage's items, spells, topics, globals and faction standing. These numbers it did not.
- **What the player notices:** two friends play the main quest together, and one of them is less known to everybody at the end.
  The line is not said again, so it is lost for good. The game asks for 50 to go on after the prophecies are broken (Vivec's
  other way), 20 for Zabamund, 20 and 30 for Yagrum Bagarn, 10 for a word about the Morag Tong. It also counts in persuasion.
- **The same loss alone:** the page tells the stage at once and the number up to three frames later. Closed in between, or
  closed on a dead connection (the stage is stored in the browser, the number is not), it was gone as well.
- **Who:** parties, at every such step; alone, rarely. **Severity:** medium.
- **Reproduce:** two friends on MS_Piernette, one returns the bowl: the other's Mercantile stays.
- **Fix (OT3-2545):** the quest tables list what every line that writes a stage adds. The record takes it together with the
  stage, once per line, kept on the character (Athyn Sarethi's one line writes four stages). A friend's page is told and adds it; what that page declared
  before it heard of it does not take it off again. The page that said the line has it: its total is not added to, whether it
  came before the stage or after.
- **Proof:** `stageraises736.test.ts`, on the wire, 7 of 7; with the credit switched off, four of the six that existed then failed.
  The seventh covers a page closed between two stages of one line (the replayed stage must not add again). Lua runner, "finding 736".
  The scan of the retail file lists 154 stages. Not played.
- **Left:** a skill point (six stages) credited in the very second the friend's line drops, if the same page comes back, is
  overwritten by that page's older numbers; reputation is not. What friends missed before this ships cannot be told from the
  record. ModReputation without `Player->` (one line, Ingwold) raises the speaker's, as in the original.
- **Needs:** a server and tables (peer image) rebuild and an engine rebake. Server without the engine: the record has it, the page
  shows it from the next login, unless the page declares its older total after ten seconds.
