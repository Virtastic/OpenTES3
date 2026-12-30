# 1063: an actor only a quest shows could lie dead for strangers, killed in the moment between two worlds

- **Where:** `server/src/core/worldstate.ts`, `actorDeath`. **Ticket:** OT3-3445. Merged in January from 459e04336.
- **What the player sees:** Raven Rock's first spriggan (`CO_10`) lies dead when you come to fight her, though you never met her. The other three
  come only after her first death, so the grove is empty. After two game hours (about four minutes) she stands.
- **Who:** strangers and friends whose quest shows them the same actor, after somebody else's blow fell in the wrong moment. **Severity:** medium:
  it heals by itself, nothing is lost for good.
- **Root cause:** such an actor is a copy that exists only in the worlds of the characters whose quest shows it, and its death is written to them. If
  none of them holds it any more when the death arrives, the code went on to the ordinary path and filed it as the shared world's, which never
  had the actor.
- **The log** (party trial, 65b8c54f, 24 December): 07:23:12.749 B kills her while shown the leader's world: B's alone, and she stands up again for the
  leader. 07:23:14.22 B strikes the leader's copy. .258 the leader is too far away, B is shown their own world, where she is dead. .283 she dies,
  `world.kill` with nobody credited. The next two characters came at 07:24:57 and saw her stand at 07:27:15.
- **What it does and does not do** (measured in a test on the server without the fix, with a stranger beside and a restart):
  - Dead for the stranger at 1 game hour, also after the restart; standing at 2.5. Their kill then counts.
  - The stranger's kills, journal and facts stay as they were, and nothing is told to them.
  - The striker gets nothing for that blow. Where their own copy was alive it stands again after the reset, and its death counts once.
- **Fix:** a copy the shared world does not hold leaves no death there. The simulator's one body stands up again, as after every copy's death.
  Only for people and creatures the game files place; somebody a script placed dies as before.
- **The late rise for B** (finding [1464](1464-dead-since-the-classes-were-off.md)) was refused in the log because the shared death stood. With the fix none does. By reading, not tested.
- **Proof:** `server/test/phasefork.test.ts`, "finding 1063 wired": red without the fix. Not played.
- **Live:** 8093645c has the same lines in `actorDeath` (read, not tested).
