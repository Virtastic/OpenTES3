# 1453: after one player's lost fight, Almalexia struck the next one during her speech

- **Where:** `server/src/core/scriptorders.ts` (`handle`), `server/src/core/worldstate.ts` (`broughtIn`, `onePerson`); Tribunal.esm
  `Sotha_Alma`, Morrowind.esm `talosTraitorScript`, `girasScript`.
- **What, 1:** at the end of Tribunal a script holds the player's controls while Almalexia speaks, then says `SetFight 100` once. The
  sim peer has one body for everybody who gets that far. The value stayed on it when the player fell or left, and is saved with the cell.
  The next player to reach her finds an enemy, and cannot move until she has finished speaking.
- **What, 2:** the two Talos traitors of Gnisis and Giras Indaram's brothers are turned hostile in the same way, as the player's own
  copies. The copy goes away with the player, and on their return the man stood there calm. Finding
  [1378](1378-quest-fight-over-once-you-left.md) had mended that for `StartCombat` only.
- **Who:** 1: a player who comes to her after somebody else's lost fight. 2: whoever leaves such a fight, dies in it or loses the page.
  Both need `[sharing] scriptClasses`, as every script order does. **Severity:** 1 high (she kills a player who cannot act, at the end of
  the main quest), 2 low.
- **Seen:** the orders on the wire, in a test server. That the raised body strikes the next player is read: the same leftover was
  seen in play after her death (OT3-826, s718) and mended there for that case.
- **Fix:** somebody whom the character's own quest brought in gets a fight with that character, and with the party friends there who
  see them, in place of the lasting value. That fight and the raise of a private copy are remembered and given again after a return, as in
  1378. A script that more than eight people carry (the vampire clans) is not remembered: a whole lair would come at once.
- **Left as it is:** the Imperfect. It is the same creature for everybody, wakes for whoever comes near, and has no speech.
- **Proof:** `questraise1453.test.ts` (3; before, the value went to the shared body and nothing was kept). Neighbours 1378, 698 and
  scriptorders pass. Not played: s718 and s1941 play this fight and should run on the build that has this. Server only (peer image). OT3-2720.
