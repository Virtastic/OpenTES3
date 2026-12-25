# 788: the body of somebody who had been traded with or pickpocketed was looted by the first character only

**Where:** any living actor somebody bartered with, pickpocketed, or whose pack a script had touched, and who then died.
`server/src/core/worldstate.ts` (`traderToBody`, the death, `ActorRevive`). Plane OT3-2281.

**What a player sees.** One of three friends tries a bandit's pocket, the fight breaks out, the bandit falls. The first
at the body takes everything; for the other two it is empty. For any other bandit each of them finds the loot.

**Who is affected:** parties, and strangers on one spot. Medium: ordinary loot only. Quest items and keys were still
handed to each character, but the same character could also take them from such a body again and again.

**Cause.** The server keeps one row per pack. A row with a purse is one shop for everybody, a row without is looted from
each character's own copy (OT3-82). Opening the pack of a living actor makes a row with a purse, and the purse stayed on
the body. It also restocked every day like a shop, and an arrow that struck the actor never came back from the body
(finding 294 waits for a row without a purse).

**Fix.** At the death the row loses its shop and is a body like any other; what was lifted while the actor lived stays
gone. Not when it holds more than it was first seen with: that is what players sold or stored there, one piece each, and
a copy for each looter would multiply it. Such a body is first come, first served, as before. An actor a script raises
gets a fresh pack, as the engine gives it, and its purse with it.

**Proof.** `server/test/questitemroutes.test.ts`, the two tests "788": three characters on a real server; both failed
before. Not played.

**Needs:** a server rebuild (peer image). No engine rebake. Bodies lying about at the update stay as they are until they
are cleared.
