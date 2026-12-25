# 2281: after a new login the first door of the Clockwork City would not open any more

**Corrected on 24 December:** this page first said that the levers alone bring it about, for everybody and with script classes on. They do not: it takes a click on the shut door itself.

- **Where:** `server/tools/scan-quests.mjs` (`groupToggles`, new), which adds to `menu-locals.json`.
- **What the player sees:** Almalexia has sent them into Sotha Sil. At the end of the Inner Flooded Halls they **click on the shut door 6 and pull its
  lever within six seconds**; it opens. They die further in and wake at the start of the Outer Flooded Halls (692), or come back another day, with the page
  loaded anew. The first door is shut and its lever only makes the shutting noise, at every pull. It is the only way on, nobody can teleport out, and
  Tribunal's main quest stops there.
- **How often:** rare. Whoever only pulls the levers never has it, with script classes on or off.
- **The light case:** at any other lever door, the same click before the lever, and after the next login the first pull shuts a door that is shut. The second opens it.
- **Root cause:** `SothaLever1` to `11` keep a door's way in the door's `state` (1 open, 0 shut) and show it by playing `idle2` or `idle3`. Where the
  number is filed it comes back at the login, the picture does not: every door is drawn shut again. `SothaLever1` asks door **6**, in
  the next hall, which way to turn door 1 (so in the original). With door 6 at 1 it only ever shuts door 1. In the original that
  does no harm: a save keeps door 1 open.
- **Why the click:** a page files the numbers of objects whose own script is the character's, and for six seconds those of whatever was clicked on
  (`quests.lua` `MEMBER_WATCH_SECONDS`). The doors' own script, `LocalState`, is the world's, also with script classes on. The levers' numbers are filed, the doors' are not.
- **Fix:** a number that goes both ways beside a group, in a script that does nothing else, belongs to what is drawn. The server neither files it nor
  sends an old one back, as for moved objects since [187](187-relative-pose-local-filed.md). In the three games that is `SothaLever1` to `6` and `8` to `11`,
  and the second lever of the fabricant machine. The oil lever's 1 is for good and stays filed (1450).
- **Left:** the first lever of the fabricant machine also makes fabricants, so its numbers stay. After a login it may need two pulls. Nobody is locked in by it (by reading).
- **As in the original:** in one and the same evening, shutting door 1 by hand while door 6 is open leaves it shut. Here a new login puts it right.
- **With friends:** each one's doors are their own. Nobody's lever moves a door on another page, so nobody can be shut in by a friend, and one who comes back
  opens the way for themselves. A friend can be seen walking through a door that is shut on one's own screen.
- **Who has such a number already** gets out at the next login: an old one is not sent back.
- **Others that ask for another thing's number:** all 98 such numbers in the three games were gone through. Beside a group they stand only here, at the oil bridge (1450),
  at the first machine and at the three levers of the weather machine in Bamz-Amschend. Those three work as they should after a login; only the first pull looks the wrong way round. None in Bloodmoon.
- **Proof:** `leverpose2281.test.ts`, with the levers' own scripts on the real server: door 6 clicked on and opened, a death further in, awake at the
  arrival spot, the page loaded anew; the same after a restart of the server; a record with the old numbers; two friends; the levers alone, which did no harm without the mend either;
  and the fabricant machine in 32 states. How a door is drawn is a model there. The test had `LocalState` as a script of the character until 24 December, and so saw the wide case.
- **In the game:** s2234 on 65b8c54f (24 December, 08:56 UTC, script classes on, without this fix) pulled the levers without the click: the server's record held both levers' numbers
  and none of a door, both doors read 0 after the reload, and the first pull of lever 1 opened door 1. That is the wide case, and it is no fault.
  With the click on door 6 (same build, 09:13 UTC) the fault is there: door 6 is on record with 1 and reads 1 after the reload, and the first pull of lever 1 leaves door 1 shut
  (VERDICT 2281 FAIL). One pull was played; that no later one opens it is read from the script. With this fix: `s2234` on 36aaf16f6, 24 December, 21:39 UTC, VERDICT 2281 PASS (`rc-36aaf16f/z0way-on.out` 109).
- **Needs:** a peer rebuild (tables). No engine rebake. Plane OT3-3365.
