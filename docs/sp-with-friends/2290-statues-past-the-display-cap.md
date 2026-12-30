# 2290: In a square of a hundred every screen held a body for everybody, half of them statues that nothing moved or took away

- **Where:** `server/src/net/connection.ts` (`handleCellChange`, `sendVisibleOccupants`, the resume), `server/src/core/movement.ts` (`noteTold`, `isFull`, `shownOf`, new), `global.lua` (`MP_PlayerCellChange`).
- **What:** the server sends each client the poses of at most 50 others (`[limits] maxVisiblePlayers`), the nearest and the party, and nobody beyond 12,288 units. But a
  PlayerCellChange went to everybody who can see the cell, and a client builds a copy for each. The part that sends the poses knew nothing of those copies, so it never sent the
  "gone" either. They stood where their player had come in, facing north, until that player left the nine cells or came among the nearest fifty.
  1. Whoever came into a square of 100 built 99 bodies at once, 49 of them for good: the cap, which is there so that a browser can bear a crowd, did nothing on arrival.
  2. One more was left at the cell border every time somebody who is not shown walked across it.
- **Reproduce:** more than 50 people in one place (or more than 12 near you and somebody else 1.5 cells away).
- **Who:** everybody in a full place, such as Seyda Neen on the release night. **Severity:** high in a crowd (looks, frame rate, memory), none below about 13 players.
- **Live:** the build that is live (8093645c) has it, but its world is capped at 30 players, so only the part beyond the radius can show there.
- **Fix:**
  1. The server asks its own choice of who is shown before it orders a copy; who was told is noted, so the next tick (66 ms) moves the copy or takes it away.
  2. Whoever comes among the shown later is introduced with their cell and place just before their first pose. So a copy is made at once also of somebody who stands still, and never in
     the wrong room behind a door (OT3-1066).
  3. Always shown, however many stand nearer: the party (as before), the partner of a trade or a duel, whoever is reviving or being revived, whom you have whispered to in the last ten minutes
     and whom you have struck or who has struck you in the last minute (`server/src/core/company.ts`, new). A whisper counts for its writer only: nobody writes themselves onto somebody
     else's screen. If they are more than the cap, all of them are shown and nobody else. The radius of 12,288 units in the open is not for them either:
     a friend 15,300 units off had no body as soon as twelve strangers stood nearer.
  4. Who comes back after a dropped line or a restart follows the same rule: no body for one tick on a screen that is full.
  5. The simulator is told of everybody, as before. No new message; an older page works with it.
- **Everybody's look, gear, effects and bars** still go to all who can see the cell, shown or not, at the meeting and at each change. That is why a copy that is shown later is complete.
- **At the edge:** whoever is shown counts a fifth nearer (OT3-2773), so two people at the edge do not change places at every step.
- **Proof:** `server/test/crowdstatues2290.test.ts`: real server, every client keeping bodies by the rules of `global.lua`; eight tests, seven red before, all green after. `company2290.test.ts`.
  Counted with 100 players in one square, cap 50 (average of one client):

  | | before | after |
  |---|---|---|
  | most bodies on a screen | 99 | 52 for a moment, then 50 |
  | bodies that did not follow when everybody took a step, on all 100 screens | 3,828 | 0 |
  | events heard while the 100 came in | 284 | 246 |
  | pose batches while the 100 came in | 22 | 22 |

  The next nearest has a body 15 to 18 ms after somebody shown left (server and network on one machine, without the reading of files). Not played in a browser.
- **Companions, pack animals and summons (OT3-3383), not yet run:** they are actors of the cell and stood there without the one they belong to. The simulator says whom each
  serves (finding 1146), so the server now names to each page, at most twice a second and only on a change, the owners whom the cap keeps off its screen (`ServantsUnshown`), and the
  page's engine does not draw who serves one of them. Drawn all the same: whoever fights you or your party or has one of you next on its list, the dead, and the people
  and creatures of the world who are only under that player's Command (the simulator says so: `byCommand`): a shopkeeper or a guard does not vanish. An owner who is in another room or beyond the radius while there is
  room for all is not named: what they left standing is seen. Test: `server/test/servants3383.test.ts`, Lua runner "OT3-3383". Server and engine image; an older page draws them as before.
  Their poses still come (28 bytes each, 20 times a second), so this spares the graphics, not the line; and on the simulator they are there, so a blow can still meet one that is not drawn.
  When only the reason changed (commanded first, then recruited before the Command ends), the simulator did not say so until their gear changed; mended in OT3-3566 (`streamStamps`
  in `luabindings.cpp`, `refreshBodyMaster`, `servedByCommand` in `puppets.cpp`; `streamstamp.test.ts`, `servants3383.test.ts`): the reason is noted together with the player, once a second, and read
  from that note. Until then it was asked of the packages at the moment of telling, and a Command that had just ended could read "for good" for up to a second. For the round after 1 January, simulator image, not run.
- **And they cost the page nothing (OT3-3714), not yet run:** not drawn, each of them was still walked, animated and given its physics and its script on every page. The engine now treats
  them as out of range (`offStage` in `actors.cpp`), and the page's script keeps back all but their newest pose (`restsUnseen` in `actors.lua`); it sets them down there, once, when they are to
  be seen again, when they serve nobody any more, or when they die. Until then the body on this page stands where it no longer is, so it is not solid and no blow struck here meets it (`setBodiless` in
  `actors.cpp`, `getHitContact` in `combat.cpp`); nor is it heard. The simulator is not touched. Tests: Lua runner "OT3-3714", `servants3383.test.ts`, s2368. Engine image; with it, always on.
- **Left:** fighting beside a stranger against the same enemy does not count as company.
- **Needs:** server rebuild only. **Ticket:** OT3-3325.
