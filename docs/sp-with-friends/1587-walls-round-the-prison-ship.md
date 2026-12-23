# 1587: with script classes on, the invisible walls round the prison ship are gone for every new player

- **Where:** `server/src/server.ts` (`peerPlayerScoped`, `staleSharedToggle`), `server/src/core/worldstate.ts` (`enabled`,
  `dropStaleToggles`).
- **What:** 23 invisible walls ("CharGenCollision - extra") keep a new character on the deck, on the plank and in the hold. Their
  script, `CharGenDisable`, returns while `CharGenState` is 0 or more and does `Disable` otherwise. For the sim peer creation is
  always over, and it boots in Seyda Neen (`[simPeer] startCell`). Its class table comes with the join, and until then it runs every
  script: it takes the 22 outdoor walls away and reports that on its first joined frame.
  With script classes **off** the server drops the 22 reports (OT3-792). With them **on** that rule was skipped, because "the peer
  does not run client scripts". The reports became everybody's row and came with the cell to each new character. Their own copy of
  the script never puts a wall back.
- **What a player meets:** jumping is off until the courtyard barrel, but one step off the plank is enough. In the water nothing leads
  back to the ship, nobody has asked for race, class or papers, and nothing is saved while creation is unfinished.
- **Reproduce:** start the server with `scriptClasses = true`; make a new character; the cell state of -2,-9 lists the walls as
  disabled. The live boot log of 2026-12-01 has the 22 reports and, with classes off, 22 `world.enabled_peer_client_class` with
  `dropped: true`.
- **Who:** every new player, from the first start with script classes on. **Severity:** high (the switch ships on 2026-12-25).
- **Fix (OT3-2789):** with script classes on, a toggle the peer reports from a script that the table gives to the clients is
  dropped, unless a quest table lists the object (that way was right already). Rows of these walls filed earlier (the live world ran
  without OT3-792's rule from 2026-11-16 to -28) are taken out when the cell is next sent.
- **Worlds that already have the rows** (a test world started once with classes on; perhaps the live one): the rows are dropped from
  the record the first time each cell is sent (`world.stale_toggles_dropped`), before the newcomer gets it. Nothing to run by hand.
- **What else the simulator can report before it has the table:** the live boot log shows three scripts: `CharGenDisable`, and the
  start-up scripts `MarkTRStartScript` and `BMStartUpScript`, which are the world's defaults and are kept (OT3-543). The other client
  scripts in its nine boot cells were read: they wait for a journal stage, an activation or a player close by, or only turn a sign.
  The rule covers every client script, not this one alone: with classes on the simulator never runs it again to correct itself.
- **The simulator's own copy** of a wall stays hidden after the report is dropped. That does no harm: its people do not walk there. If
  `[simPeer] startCell` is ever changed to a place where such a script hides a person, answer the simulator with the state the record
  has, as `world.startup_kept_row` does.
- **The newcomer's own engine** keeps the walls: it starts with `--new-game`, so `CharGenState` is 1 from its first frame.
- **On the live server:** the reports are dropped there (classes off). Whether old rows are still in its record was not looked at. A
  read-only count, on a copy of `world/world.db` (with its `-wal` file, if there is one):
  ```sql
  SELECT c.cellKey, count(*) AS walls FROM cells c, json_each(c.doc, '$.enabled') j
  WHERE c.cellKey IN ('-1,-9', '-2,-9', '-2,-10') AND j.type = 'false' AND j.key LIKE 'c:%:1'
    AND (CAST(substr(j.key, 3) AS INTEGER) BETWEEN 445155 AND 445168
      OR CAST(substr(j.key, 3) AS INTEGER) BETWEEN 484252 AND 484258 OR CAST(substr(j.key, 3) AS INTEGER) = 484480)
  GROUP BY c.cellKey;
  ```
  No line: no old rows. All of them: 9, 9 and 4 (-1,-9, -2,-9, -2,-10). It finds those 22 in a database a server wrote, and leaves
  out other objects of the cells. The 23rd wall is inside the ship, where the simulator never goes.
- **Proof:** `server/test/shipwalls1587.test.ts` (one case reads the retail tables and is skipped without them; one shows that what
  `BMStartUpScript` hides for the whole world stays hidden); without the
  fix the two cases that matter fail (classes on; a stored row) and the classes-off case passes. The 20 closest test files (toggles,
  creation, script orders, private copies) on the merged branch: 200 passed, 0 failed, 4 skipped.
- **Not proven:** nobody has walked off the plank in a running game for this. A calculation over the collision shapes of the ship, the
  plank and the walls says that a straight walk off either side of the plank ends in the water without the walls and at a wall with
  them. Scenario s2196 plays it (unrun).
