# 495: EB_Unrequited could not end: the shopkeeper's "is he here yet?" script ran on the peer

- **Where:** `server/tools/scan-quests.mjs` (`memberGates`, the script class table).
- **What:** `gadaynscript` (on Gadayn Andarys, vivec hlaalu general goods) sets his own locals `eraldilhere` /
  `glathelhere` when `eraldil` / `glathel` stands within 512 units. The ending greeting (95 -> 100) and the
  stage 80 branch read those locals. The two are stood in the shop by `eraldilscript` / `glathelscript`,
  started from dialogue, with PositionCell after ten days: a move in that character's own world.
  `gadaynscript` was `world` class, so only the peer ran it, against the shared originals, who never moved.
- **Reproduce:** `server/test/questscan.test.ts` "finding 495". On a server with `scriptClasses = true`: reach
  stage 95, wait more than ten days away from the shop, come back: the suitor is there, Gadayn has no new line.
- **Who:** every player who reaches stage 80 or 95, alone or not, where script classes are on. With them off
  every engine runs the script and the quest ends. **Severity:** high for this quest.
- **Cause:** finding 165's rule counted a watched NPC as the character's only when it is ordered to follow or
  escort the player. A Position / PositionCell by dialogue or by the character's own script moves it for that
  character just the same.
- **Fix:** such a move counts too. On the retail data exactly one script changes class: `gadaynscript`,
  world -> client (whole table set compared before and after).
- **Proof:** the test failed first (class `world`), with twins that must stay world: an NPC only a world script
  moves, and one nobody moves. `questaudit-imperial-misc.test.ts` holds the retail class. Not yet seen in a run.
  Needs the phase tables rebuilt (peer image), no engine rebake. OT3-1853.
