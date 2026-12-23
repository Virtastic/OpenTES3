# 2271: a friend who is past the quest kills the person you still have to talk to, and they are gone for you for good

- **Where:** `storyGoesOnWith` in `server/src/core/content-table.ts`.
- **What the players notice.** One friend finished a quest long ago, the other is in the middle of it. The first one kills somebody they no longer need. For the other that person is dead too, before their last word: the
  quest cannot be finished.
- **Why.** [1180](1180-friend-lost-the-giver-my-quest-killed.md) spares a friend who only stood by, when the dead still has something to say to them. Two friends on the *same* quest share the death on purpose. "On the same quest"
  was read from the journal alone, so somebody who is past everything that person had to say still counted.
- **How often:** counted on the retail tables (1,256 lines that a quest waits for, the other friend at the last stage of the same quest): 60 lines lost that way before, 12 after. The 12 belong to nine people:
  - three carry a quest item, and such a death is still shared between friends on one quest ([1180](1180-friend-lost-the-giver-my-quest-killed.md)): Baladas, Therana, Ienas Sarandas (4 lines);
  - for five the quest itself has a stage for their death: Yngling, Rigmor, Salas Valor, Teris Raledran, Antonius Nuncius (7 lines);
  - only Dinok's one line stays open to the end of the quest.
  - Eno Hlaalu is not among them: his death makes the killer Grandmaster, so the server always takes it for a kill with a purpose, and the friend keeps him ([1284](1284-a-friends-own-words-killed-who-your-quest-needs.md)).
- **The mend:** a friend counts as being on the same quest only while that person still has a line of it ahead for them, too.

| Who | After the mend |
|---|---|
| the friend in the middle of the quest, who only stood by | sees the body while they stay, and finds the person standing when they come back; no kill is counted |
| the killer | the person is dead for them, once, and stays so, also when the party parts |
| both still within that person's lines | they share the death, as before |
| whoever struck a blow | has killed them, as before |
| a stranger in the room | nothing changes |

- **Proof:** `finishedkiller2271.test.ts` (real server, stand-in simulator): two of its four cases are red without the mend, all four green with it. Merged with the tip of 23 December, 77 of 77 tests of the neighbouring rules pass. The old rule
  against the new one on the retail tables: in 6,243 of 452,264 cases the friend newly keeps the person, in none do they newly lose them. The full suite was not run for it, and nobody has played it in a browser.
- **Who:** every party with one friend further on, on the live build too. **Severity:** high when it happens: a quest that cannot be finished. **Ships with:** a server (peer image) rebuild. OT3-3420.
- **What is left** of 1180's exception for people who carry something a quest wants is on OT3-3427 (January).
