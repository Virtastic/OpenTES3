# 1061: the plaza's guards had killed some of the machines before your attack began, and your count stayed below four

- **Where:** the quest tables: `server/tools/scan-quests.mjs` (`killStages`, `addKill`), read by `content-table.ts` `killAhead`.
- **What the player sees:** Plaza Brindisi Dorom, the attack of the fabricants (`TR_MHAttack`, Tribunal's main quest). Stage 30 asks for four
  dead of each of two kinds, whoever kills them. The last ones fall, nothing is left to fight, and the quest does not go on.
- **Who:** every character, alone or with friends, in whose plaza the guards had killed some before the attack began for them. In the shared
  world guards and fabricants stand there for nobody in particular and fight each other as soon as somebody is near: in the class matrix of
  65b8c54f (12-23, 22:35:43 to 22:35:47) the guards killed three with nobody's attack on. **Severity:** high: a main quest stands still.
- **How long:** the bodies stand up again after two game hours, four real minutes, if the character is there (finding 638). This is read, not
  measured. None of the actors below carries the Respawn flag (read from the game's files), so the 72 hours of OT3-3436 do not apply to them.
- **Root cause:** finding 1470 lets a body stand up again for whoever's quest still needs that death, as long as the character has fewer than the
  stage asks for. The scanner took that number from dialogue conditions only. From a script (`GetDeadCount ... >= 4`) it took "one is
  enough": with the first death counted, nobody else stood up for the character any more.
- **What was not wrong:** a death by a guard or a friend counts for the character and for a friend in the party while the attack is on for
  them. A stranger without the attack gets none.
- **Fix:** the scanner reads the number. Five rows of `story-kills.json` change for the retail files, and no other row or table: both
  fabricants (4), the liches of `TR_ShrineDead` 50 (5), the werewolves of `BM_SkaalAttack` 30 (2), the innocent of `BM_WolfGiver` 120 (2,
  he dies twice).
- **Proof:** `server/test/plazafight1061.test.ts` on the server, without browsers: 7 of 7 pass, none skipped. With three dead before
  the attack the count stayed short without the fix and comes to four and four with it. The others: all eight dead before; both of a party
  counting; the leader short of two while the friend has all four, who counts none twice; nobody stands up once the count is complete; a
  record that is stuck at three goes on without a repair; the retail tables, every stage for which a script counts several dead.
- **Behind a switch that is off:** `[rules] partyTarget` (finding [1802](1802-the-leader-has-killed-them-already.md)) lends the friend the room, and with it the
  count can be completed; two cases in the same test, not run yet. As the server is set today:
- **As it is set today:** in a party whose leader already has the full count, the kill of a friend who does not is not counted for that
  friend; with the friend leading it is. The same with the old table (played on the server by the reader of this fix, agent
  a50abe833deafaa0b, who also saw that the innocent of `BM_WolfGiver` rises no oftener than before, and never without end).
- **Only read:** that the page's script writes 30 from these counts; script classes off (the same table and counts).
- **Live:** 8093645c does not have finding 1470, so nobody stands up early there; how long the bodies lie there was not looked at.
- **Needs:** the peer image (tables). **Ticket:** OT3-3437.
