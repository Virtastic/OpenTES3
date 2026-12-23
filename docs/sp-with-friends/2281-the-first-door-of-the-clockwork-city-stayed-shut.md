# 2281: after a new login the first door of the Clockwork City would not open any more

- **Where:** `server/tools/scan-quests.mjs` (`groupToggles`, new), which adds to `menu-locals.json`.
- **What the player sees, the heavy case:** Almalexia has sent them into Sotha Sil. They go through the Outer Flooded Halls, open the door at the
  end of the Inner ones, and die further in. They wake at the start of the Outer Flooded Halls (692). If the page is loaded anew
  then, or they come back another day, the first door is shut and its lever only makes the shutting noise, at every pull. It is
  the only way on, nobody can teleport out, and Tribunal's main quest stops there.
- **The light case:** at every other lever door of the Clockwork City the first pull after a login shuts a door that is shut. The second opens it.
- **When:** with **script classes on**, as they ship.
- **Root cause:** `SothaLever1` to `11` keep a door's way in the door's `state` (1 open, 0 shut) and show it by playing `idle2` or `idle3`. The
  number was filed and came back at the login, the picture does not: every door is drawn shut again. `SothaLever1` asks door **6**, in
  the next hall, which way to turn door 1 (so in the original). With door 6 at 1 it only ever shuts door 1. In the original that
  does no harm: a save keeps door 1 open.
- **Correction:** finding [1450](1450-bridge-and-cave-in-shut-again-after-a-login.md) said of these levers that they "start shut and open at the next pull". They do so only with this change.
- **Fix:** a number that goes both ways beside a group, in a script that does nothing else, belongs to what is drawn. The server neither files it nor
  sends an old one back, as for moved objects since [187](187-relative-pose-local-filed.md). In the three games that is `SothaLever1` to `6` and `8` to `11`,
  and the second lever of the fabricant machine. The oil lever's 1 is for good and stays filed (1450).
- **Left:** the first lever of the fabricant machine also makes fabricants, so its numbers stay. After a login it may need two pulls. Nobody is locked in by it (by reading).
- **As in the original:** in one and the same evening, shutting door 1 by hand while door 6 is open leaves it shut. Here a new login puts it right.
- **With friends:** each one's doors are their own. Nobody's lever moves a door on another page, so nobody can be shut in by a friend, and one who comes back
  opens the way for themselves. A friend can be seen walking through a door that is shut on one's own screen.
- **Script classes off (the live build):** pulling the levers was never enough to file a door's number, so the way in is open there. One exception: a page
  files whatever was clicked on for the next six seconds, so a click on door 6 itself, then its lever, leaves the same number and the same shut door 1.
  With this change that one is gone too; the levers' own numbers are no longer filed either, which shows nowhere but in how the lever is drawn.
- **Who has such a number already** gets out at the next login: an old one is not sent back.
- **Others that ask for another thing's number:** all 98 such numbers in the three games were gone through. Beside a group they stand only here, at the oil bridge (1450),
  at the first machine and at the three levers of the weather machine in Bamz-Amschend. Those three work as they should after a login; only the first pull looks the wrong way round. None in Bloodmoon.
- **Proof:** `leverpose2281.test.ts`, with the levers' own scripts on the real server (5 of its 7 tests are red without the change): door 6 open, a death further in, awake at the
  arrival spot, the page loaded anew; the same after a restart of the server; a record with the old numbers; two friends; script classes off; and the fabricant machine in 32 states.
  That door 1 is the first on the only way in is read from the places of the arrival, the levers and the doors. How a door is drawn is a model there. Not seen in the game.
- **Needs:** a peer rebuild (tables). No engine rebake. Plane OT3-3365.
