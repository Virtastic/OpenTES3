# 528: a player who walked at somebody on a bridge walked them over the edge

- **Where:** `Actors::predictAndAvoidCollisions` (`mwmechanics/actors.cpp`), switched on at the sim peer by finding 292.
- **What:** a standing wanderer, a companion and anybody on the way steps aside for whoever comes at them, up to 200 units
  ahead. Nothing looked at the ground they stepped onto. On a bridge, a pier, a walkway or a ledge every passer-by moved
  them a little further, and after a few they went over. The original does not do this at all (its people stand), so
  it is a fault of the server's own.
- **Reproduce:** walk up and down past somebody who stands on a bridge.
- **Who:** townspeople on the bridges of Vivec, Balmora, Ebonheart and the docks, guards, companions whose owner has stopped,
  quest people waiting on a ledge. The more players, the sooner. **Severity:** high.
- **Live:** no line in the log says that an NPC stepped off something; `placeheal.lua` and `voidheal.lua` put back only
  some of them.
- **Fix:** the step is taken only where the walker could walk back from (the rule of finding 523: no edge, no deep water, no
  lava). Otherwise a standing one stands, and a walking one keeps to its way. The sim peer only.
- **The price:** on a bridge too narrow for two, somebody in the middle no longer makes room. That is the original game.
- **Proof:** `server/test/crowdstep.test.ts` cuts the engine's own function out of `actors.cpp`, compiles it on the host and
  has a player walk past 12 times, 500 different ways each:

  | on the bridge | wide | over the edge before | now |
  |---|---|---|---|
  | a wanderer between two walks | 160 / 256 | 484 / 455 | 0 / 0 |
  | a companion | 160 / 256 | 491 / 457 | 0 / 0 |
  | somebody crossing it | 160 / 256 | 44 / 0 | 0 / 0 |

  On open ground every frame is the same as before (over 500,000 frames). Syntax gate. Not run in an engine: s2115, unrun.
- **Who pushes whom otherwise** (read, no defect found): nobody. A body that meets another stops; the solver that frees a
  stuck body ignores other bodies, and a player's body on the peer is never steered. So a crowd cannot press a player
  through a wall or off a bridge. Copies of one NPC in two worlds pass through each other (finding 293).
- **Needs:** peer rebuild. OT3-2386.
