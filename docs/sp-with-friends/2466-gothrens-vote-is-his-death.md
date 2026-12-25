# 2466: a friend who stood by when Gothren fell never had his vote for the Telvanni Hortator

- **Where:** `server/src/server.ts` (`keepsForStory`).
- **What the player notices:** two friends collect the votes of House Telvanni. One kills Archmagister Gothren, the other stands beside. Aryon then names the killer Hortator, and
  tells the friend that votes are missing. If they go back together and the killer leads the party, Gothren lies dead for the friend as well, and there is nobody to kill.
- **Who:** parties at `B7_TelvanniHort`, main quest, whoever struck no blow. **Severity:** high. Not in the live version of 2026-12-09, which has no sparing: finding 1180 brought it.
- **How to reproduce:** both at `A2_6_Incarnate` 50 with the votes of Aryon, Dratha, Neloth and Therana. A kills Gothren, B does nothing. The server logs `phase.variant_death` with
  `spared: 1` and `phase.fork_death_spared`. B asks Aryon: five votes.
- **Root cause:** a friend who stood by is spared the death of somebody who still has quest lines for them ([1180](1180-friend-lost-the-giver-my-quest-killed.md)). Gothren has some:
  he refuses (`B7_GothrenHort` 30, 50, 60). But his vote cannot be had by a word. `CountTelvanniHortator` asks `GetDeadCount Gothren` and nothing else, and no table said that a
  quest wants this death, because the script writes a global and not a stage.
- **The way out without the mend:** the friend goes back without the killer, or leaves the party. Gothren stands for them again as soon as they have left the place, and their own
  kill counts. Played: `s2239` on 109ab210, 24 December, five votes and then six. Party credit is no way: it never opens a quest the friend has not begun, and Aryon's line begins
  and ends `B7_TelvanniHort` at once.
- **Fix (OT3-3460):** Gothren's death is never spared. A friend of the party who is there has it and the count at once, at whatever stage they are. It is one name, not a new rule.
  His lines only put people off, no line that gives something asks for him alive, and Aryon promotes a Telvanni once he is dead.
- **What a friend can lose by it:** two optional errands of House Telvanni. `mallamRyonScript` disables Mallam Ryon at the next change of cell once Gothren is dead, and only he ends
  `HT_SpyBaladas` (100) and gives and ends `HT_NchuleftKey` (10, 100). The killer loses the same in the original game, and in the live version of 2026-12-09 the friend does too. The
  vote is the main quest, so it weighs more. Found by the second reader; the first version of this page and the comment in the code said that nobody loses anything.
- **Who else is of that kind:** nobody, by reading the scripts of the three files. They count 146 people and creatures with `GetDeadCount`; 64 of them still have quest lines.
  The other Telvanni councillors (Aryon, Dratha, Neloth, Therana, Baladas) give their vote for a word too, so the friend who keeps them loses nothing. The five Redoran councillors in
  `CountMonopolyVotes` are counted as a failure when dead. For the rest the death writes a stage, which the tables know, or the script asks whether they are alive.
- **Proof:** `server/test/gothren2466.test.ts` (the real server, a stand-in simulator): three cases at three stages, red without the fix; Neloth stays with the friend as before; and
  over the retail files, that his lines give nothing. The tests of 1180 are unchanged and green. Played with the fix: `s2239`, the killer leads and
  stands beside, on e3469d9b, 24 December: the friend has six votes at the first visit.
- **Needs:** a server (peer image) rebuild; no new table.
