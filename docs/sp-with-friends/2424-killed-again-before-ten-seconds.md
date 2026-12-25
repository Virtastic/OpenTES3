# 2424: a spriggan who rose and was killed again at once stayed down

- **Where:** the page, `openmw/files/data/scripts/mp/objects.lua` `orderRepeated`; the server, `server/src/core/scriptorders.ts`, for a private copy.
- **What:** some spriggans die three times. Their script orders the same bare `Resurrect` after the first and the second death, once each. A script that gives an order every
  frame is held back: an order that equals one of the last ten seconds is dropped as a repeat. Nobody asked whether she had died in between. So her second rise never came,
  and her script, which remembers that it gave the order, waited for a third death.
- **Who:** whoever kills the risen one within about nine seconds, alone or with friends. With a strong character that is normal play. It needs script classes on: without them she does
  not rise at all (finding 184).
- **Which:** Raven Rock's four (`ColonySpriggan1` to `4`, `CO_10`), the seed grove's five (`treesprigScript`, `BM_Trees`), `BM_spriggan` of the forest lists. Not the innocent of the
  Rite and not Karrod: their scripts order one rise only.
- **Severity:** high. `CO_10` was not lost for good: the server gives the order itself after 15 seconds beside the body (finding [1464](1464-dead-since-the-classes-were-off.md)), but in a
  running fight only when the fight is over. The others have no such help: they lay there for good and their bodies could not be opened. `BM_Trees` can be finished all the same.
- **How it was found:** s2172 on 65b8c54f. All four rose once by their script. After the second death the other orders of that step came from the page, the `Resurrect` and the fight did not, and
  of two spriggans' six orders the server passed on four.
- **Why it was missed:** finding [630](630-script-resurrect-never-rises.md) mended the same mistake for a shared death on the server. The page and the private copy were left out.
- **Fix (OT3-3429), two commits:**
  - Page: the death of an actor clears the memory of the orders sent for that actor. Client Lua, engine rebake.
  - Server: the death of a private copy clears it for that copy and the characters whose copy it is. Server build.
  - Only a death of that same actor makes an order new. Said again in the same life it is still dropped, and nobody else's orders are touched.
  - Each half helps alone only in part: without the page's the order never leaves it, without the server's it is dropped there for whoever is killed inside a running fight.
- **As it was:** no safety net for the seed grove and `BM_spriggan`.
- **Proof:** Lua runner, "finding 2424"; `server/test/bloodmoon-rises.test.ts`: two friends who both run the script, three kinds of spriggan, one rise for each death and a repeat still
  dropped.
- **Played (24 December, 16:05 UTC, release head 36aaf16f6, script classes on, one player):** s2172 PASS. Three of Raven Rock's four got their second order 7.0 to 7.6 seconds after the first and
  rose by it; no order was refused (`rc-36aaf16f/z0grove-on.out`, the lines "GAP"). The seed grove's five and the forest's are not played.
- **Live:** 8093645c has script classes off, so she does not rise there at all.
