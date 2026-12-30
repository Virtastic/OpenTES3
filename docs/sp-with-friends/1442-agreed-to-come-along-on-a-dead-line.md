# 1442: who agreed to come along on a dead line stood there for good

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`noteFollow`, `noteTravel`), `server/src/core/worldstate.ts` (`followClaim`,
  `variantFollowClaim`), `server/src/core/quests.ts` (`takeDroppedTalk`).
- **What the player notices:** they tell a pilgrim "travel together" in the seconds before the game notices that the connection is gone.
  The journal has the stage. The pilgrim never moves.
- **Who:** whoever ends such a talk in the up to 12 s of a dead line. The retail files have 119 lines with an AiFollow, AiEscort or AiTravel
  result, 90 of them with a journal entry as well. **Severity:** high for whoever it hits, rare.
- **Root cause:** the stage waits in the outbox and is said again after the reconnect. "They follow me now" (`ActorAI`) was sent once, into the
  dead socket. The NPC's script says it only on a change, so never again. Had it been said again, the server would have refused it: it named the
  id of the dead session, and that session's talk was over.
- **Fix (OT3-2662):** the claim goes through the outbox, marked `mine`, which the server reads as whoever says it. The talk the last session was in
  when its line died admits it once, as it already did for the disposition; each of the two now has its own "once". "Wait here" and
  an NPC a line or a script on the player's page sends somewhere (AiTravel) go the same way.
- **Second half:** the vetter of s2175 saw it: the engine starts a Follow only with the leader within about 600 u and in sight, as in any talk. A
  player who runs on through the dead seconds is farther off when the order arrives, and the NPC stood there all the same. The server now names such an
  order ahead of it (`late`), and the simulator starts it from where the NPC is (`actors.startsNow`, `AiFollow::start`): only this player, only for
  a minute, only in the player's cell or one beside it outdoors. All other orders keep the engine's rule.
- **Proof:** `deadfollow1442.test.ts` on the wire: an ordinary NPC, a quest NPC (their own copy) together with the disposition of the same talk, "wait
  here", and that nobody is recruited without a talk or under another's id. The first two fail on the old server; "wait here" was lost by
  the page only. Lua runner, "finding 1442": both claims wait on the dead line and go out after it; fails on the old script. Second half: the same two
  wire tests ask for the mark (they failed before it) and a third that an ordinary yes has none; Lua runner: who starts at once and who does not. The C++ is
  syntax-checked only. s2175 plays it.
- **Played, red (s2175 on `65b8c54f`, 24 December, 10:44 UTC, WebGPU, script classes on):** Botrir was asked along on the dead line in 13,9 and the
  player ran on into 13,8. The stage and the claim arrived: the server made him their follower at 10:41:28.662. He never moved and never came to 13,8.
  The simulator had lost cell 13,9 at 10:41:28.585 and got it back at 10:41:30.495; at 10:41:30.919 it had the order with the player 2812 u away.
  So the second half did not work here. **Cause (read, not proven):** the server's word `late` went out in the two seconds in which nobody
  held the cell, and is not said again. The player was alone there, so their
  line's end had emptied the area. He has the order and waits: by the code (`AiFollow::execute`) he starts once the player is back within about 500 u and in
  sight, also after a new login, so nobody is stuck (read, not played). OT3-3453.
- **Mend of that (January, OT3-3453):** the server keeps the word for a minute, as the simulator does, and says it to whoever is given the cell, ahead of the
  cell. Two more tests in `deadfollow1442.test.ts` with nobody holding the cell; results on the ticket. **Not played since** (s2175). Needs a peer bake (server).
- **Left:** a player who went through a door in those seconds: the NPC is told to come, but does not follow through the door (read).
  A page reloaded or closed in those seconds (now 1446), a way back of more than two minutes (now 1445). An NPC told to attack the player on a dead line does not attack; left so on purpose.
- **Needs:** an engine rebake, a server rebuild and the peer's C++ (second half).
