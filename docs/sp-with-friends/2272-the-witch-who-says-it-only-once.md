# 2272: beside a leader who is further on, a friend greets the witch too early, and BM_WolfGiver stops for good

- **Where:** the refused line in `server/src/core/quests.ts` (`notYetSentTo`, finding [1602](1602-the-friend-nobody-had-sent.md)), `handleTalkedTo` in `server/src/core/playerstate.ts`.
- **What the players notice.** They walk into the Gloomy Cave with a leader who is further on. The witch stands there, the friend greets her. Later the raven sends the friend to her, and she only says goodbye. The quest goes no further.
- **Why.** She writes stage 40 only in the first talk you ever have with her. The friend's 40 is refused, rightly: nobody had sent them. But she stayed on the friend's list of people they have talked to, and that list is kept for good.
- **Who else:** counted in the lines of the three retail masters: 601 lines are said only in a first talk, 77 of them do something. A line can be refused only of somebody whom a quest stage brings into the world. Among those there are
  two who write a stage in the first talk: this witch (40) and the one at the altar (90, the same quest). The third, Ovis Velas, only ends the talk.
- **The mend:** a refused line was no first talk. That person is taken off the list, and the character remembers for which quest (`unheard`, saved): the page names everybody it has met again after a dropped line. When a
  line of that quest is accepted from them, it was the first talk, and the server puts them on the list itself.
- **Can anything be had twice?** No. The two people in the game who hand something over in a first talk (Skjoldr Wolf-Runner's mead, Athellor's brandy) are brought in by no stage, so no line of theirs is refused. A line that was
  accepted keeps its place on the list. What the witch says too early gives nothing, however often it is said.
- **What it does not solve:** the friend's own game still remembers the talk until they sign out or reload the page. Until then she says goodbye. To clear that at once the game itself has to change: after Christmas (OT3-3424).
- **Proof:** seen in a replay on the real server beside a hero with a finished quest (`quest.talk_journal_corrected`, refused 40, to 10; afterwards 30, and no 40). `metearly2272.test.ts` (both orders in which the page reports, with a real second login in between): red
  before, green after, with the tests of 1602 and of the list. Not played in a browser.
- **Who:** friends beside a leader who is further on. Not on the live build: 1602 is newer than it. **Severity:** high, rare: a quest that cannot be finished. **Ships with:** a server (peer image) rebuild. OT3-3424.
