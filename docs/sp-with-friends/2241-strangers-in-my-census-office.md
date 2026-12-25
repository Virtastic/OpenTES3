# 2241: strangers stand in a newcomer's own Census office while they make their character

- **Where:** `server/src/net/connection.ts` (`handleCellChange`, `sendVisibleOccupants`, the resume), `server/src/core/movement.ts`
  (`selectPeers`); `global.lua` (`MP_PlayerCellChange`, `refreshVisibility`).
- **What:** the prison ship and the Census office are each player's own: their own guard, their own Socucius, their own papers. A page
  therefore builds nobody from a pose while it stands in them. But the server also told it of every cell change of everybody else who
  makes a character at that moment, and from a cell change a body is built, as soon as the page knows how they look. It knows that from
  the dock, where they choose their race side by side. The body then follows its player's poses, through the furniture and in jumps.
- **How to reproduce:** two people make a character at the same time; both are on the dock together; one goes into the office, the other
  follows.
- **Who:** every newcomer while others make their character too. On the release night the office would have held everybody who was in it at
  that moment, up to the 50 one screen is sent, in one of the first rooms of the game.
- **Severity:** high on that evening (looks, frame rate), none on a quiet day. No quest is hurt (by reading): the scripts ask for the player themself, and
  players walk through each other.
- **Seen:** in a run of s1290 in the browser (2 December, 2cdbf4ea): the second newcomer comes into the office and gets the bodies of the
  first and the third in the same moment, and the third one's body is put straight again and again ("wedged"). The live build has it.
- **Fix:** in these two rooms nobody who is still in creation is told where another player stands, and nobody is told where they stand. How
  they look is told all the same, so that they are complete when both step outside. The dock, the courtyard and the town are as before, and
  whoever has finished meets others in the office as anywhere. Two of one party who make a character at the same time still see each other
  there, as before. The simulator hears of everybody, as before.
- **The same in any full place** (found by the reader of the mend): somebody who was not shown, because more than 50 stood nearer, and who
  went through a door was still told as gone to that room. The page kept it, and when its own player went through the same door it built a
  body at the door that nothing moved. Now a page hears where somebody went only if it was shown them.
- **Proof:** `server/test/strangersincreation2241.test.ts` (real server; six tests, red before, green after: the office and the ship,
  somebody who has finished, a reload in the middle and the step outside, a party, and a door out of a full place). 87 neighbouring tests are green. Not played in the browser.
- **Needs:** server rebuild only; stands on 2290 (same lines). **Ticket:** OT3-3366.
