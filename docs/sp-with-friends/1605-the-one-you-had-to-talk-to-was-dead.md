# 1605: strangers killed the one your quest has you talk to, and he stayed dead for you

- **Where:** `server/src/core/worldstate.ts` (`wantersOf`), `server/src/server.ts` (`stillToHear`), `server/src/core/content-table.ts` (`talkAhead`).
- **What:** whoever attacks on sight (AI Fight 80 and up) dies in the shared world. Since finding 1470 such a dead one stands up at once
  for somebody whose quest still needs that death. Somebody whose quest has them *talk* to that person was not among those. If they
  stood there, they were taken for a bystander: the death was lent to them, and lasted until they left the cell. If they came later, he
  lay there for two game hours (four real minutes). Nothing told the player that going out and coming in again helps.
- **Who:** players at a stage where such a person has the next line, while others are in the same place. The retail tables name 22 people
  who attack on sight and have a line that moves a quest on, among them Krish (Bloodmoon's main quest), Barilzar and Dandras Vules (Tribunal),
  Carecalmo, Brerama Selas, Volrina Quarra and Marara. Alone on the server it cannot happen this way. **Severity:** medium: a main quest
  stands still, until the player leaves the place.
- **How it was found:** `latejoin2757.test.ts`, Bloodmoon, eight parties on one server: two friends at `BM_FrostGiant1` 40 came into the
  caverns of Karstaag, and 3 seconds later another party killed Krish. "bm_riekling_krish_uniqu is disabled for this character." One
  place of eight; the walk had hidden nothing here.
- **Reproduce:** `wantedrise1470.test.ts`, "finding 1605": one player stands at the talk's stage, a stranger strikes the speaker down.
- **Fix:** he stands up too, by the same rule and at the same time (the 2 s pass, at the earliest 4 s after the death), for whoever is there
  and has begun a quest that stands where he has the line that moves it on (`story-talk.json`, which the server already loads).
  - The killers and the bystanders whose quest does not need him keep the body, as before.
  - Not for a quest that is not begun, or stands before or after his lines: nobody can start a quest with a dead man this way.
  - Not at once for the friends of a killer who stood by: for them after two game hours ([2450](2450-a-friend-killed-the-one-you-must-talk-to.md)).
- **Left alone:** somebody to whom the death was lent first, and whose quest only then comes to his lines: he is back when they have left the place.
- **Proof:** `wantedrise1470.test.ts`, all 11 tests: the first of the two new ones failed before the mend ("timed out: they stand up") and passes with it: somebody who was
  there, and somebody who came later; the second holds back a quest not begun, before and after the lines, and the killer's own. Not played in a running game.
- **Needs:** a server (peer image) rebuild; no new table. **Ticket:** OT3-3307.
