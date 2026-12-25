# 1570: with script classes on, nobody hid the people and monsters of quests that have not begun

- **Where:** `server/src/persist/cellstore.ts` (the base of a cell), `server/src/core/content-table.ts` (`selfHiddenRefs`), `server/src/core/quests.ts`
  (`sendScriptClasses`), `server/tools/scan-quests.mjs` (`later`). **Ticket:** OT3-2776.
- **Who:** everybody, alone or not, once `[sharing] scriptClasses` is on. **Severity:** critical for the switch; live today has it off.

## What the player would have met

The seven werewolves of Skaal Village, six of them set to attack on sight, before the siege has begun; Helseth's three assassins in Barenziah's
chambers; the plague rats; the liches of the Old Mournhold shrine; the spriggans and rieklings of the Skaal trials. Their own page hides them, but the
simulator has them standing, so they would be fought by something the player cannot see. It was played: s723 with the switch on, before this fix
(2026-12-23), had all seven wolves go for a player without the quest 7.2 seconds before the other player's siege began (stage 10), and that player died.

It is worst in a fresh world. Live has a stored row for each cell the simulator loaded since OT3-794, and those stay right.

## Cause

These objects hide themselves: their script says "hidden while the quest is below its stage". A new game reads journal 0, so it hides them at once.
With the switch off the simulator ran those scripts on its empty journal and reported the hide, and the server kept it as the world's state for
everybody without a story of their own there (OT3-794). They are the player's scripts by class (they read the journal). With the switch on the
simulator skips them, and nobody makes the report. A page's own hide is no report either: the server already reads such an object as hidden.

`BMStartUpScript`, Bloodmoon's new game, is of the player's class too. In the played run it still ran on the simulator: the engine starts it by itself, a
moment before the class table arrives. That order is luck, so the server now names it as a script the simulator runs. This half is a guard; nobody has
seen it go wrong.

## Fix

- With the switch on, the server files the hide itself whenever it loads a cell. Which objects comes from the retail scripts' own conditions, as the
  scanner reads them; there is no list by hand. A row already stored always wins, and a character whose quest brings them in keeps their own copy.
- The world's new-game scripts run on the simulator whatever their class, also after the table has arrived. On a page nothing changes.
- Two in that list did not belong there: Dilborn's hide waits for three deaths, and that of Baladas's centurion for stage 10, though the journal
  test around it passes at 0. Filed, both would have been missing for everybody. The scanner now marks a hide that a new game does not reach (`later`).
  This also corrects how the server judged those two with the switch off.
- The staff command that clears a leaked hide leaves these alone.

## Proof

`server/test/selfhidden1570.test.ts`, on the real server with a stand-in for the simulator:

- a fresh world; a cell read before any engine has named its files; a cell stored with the switch off and without the row; a stored row that says
  otherwise; the switch turned off again;
- one player whose quest has begun and a stranger beside them: the first meets the wolves, the stranger does not, and the simulator keeps them for the first one's world only;
- the seven wolves of the siege with the retail tables: hidden before anybody has begun; when one player reaches stage 10, before and after that
  player comes to the village, still hidden for the stranger standing there, and kept on the simulator for the first player's world alone;
- `BMStartUpScript` reaches the simulator as a script it runs;
- retail, record by record: each script the simulator runs with the switch off is played in a new game, and what it hides is compared with the
  server's rows with the switch on. 137 records, 316 objects, no difference. Ten more are left out by name with the reason: their script hides
  them at every entry, each page does it too and files it as that character's own.

Not proven: that the simulator applies the row in the running game (it asks for each cell's record when it has loaded it and holds the cell's scripts until
then, finding 1412). s723 with the switch on, on an image with this fix, is the proof still to come.

`azurawakes1410.test.ts` also pinned that Azura's ending failed with the old tables and the switch on, reached in three ways. She is hidden from the start
now, which her script waits for, so those play as well; the expectations for the old tables were changed, those for today's tables were not.

**Needs:** the peer image (server and tables).
