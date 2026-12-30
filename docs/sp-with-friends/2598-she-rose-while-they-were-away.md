# 2598: a friend who was away, or whose page stood still, counts one death too few

The rest of finding 2627 (OT3-3562): there a rise told in the wrong order set a script's variables back to 0. That is mended (`bc1efedf8`); these are two more ways to the same short count.

- **Where:** `openmw/files/data/scripts/mp/actors.lua` `standIfForgotten`, `MP_ActorStatsDynamic`, `puppetAliveOnHolder` and `MP_ActorRevive`; `server/src/core/worldstate.ts` (the cell state).
- **Whom it is about:** actors whose own script raises them and counts their deaths in a variable of its own, on every player's page: Raven Rock's four spriggans (`CO_10`), the seed grove's and the forest's.
- **First way:** two friends fell one of them. One leaves the place within the second in which her script raises her, and comes back. Her death stands in no list any more and the word of her rise is long gone, so the page took her for
  somebody the world had forgotten (OT3-839) and stood her up with the script's variables at 0.
- **Second way:** a page stands still for more than a second (a hidden tab, a slow load). It gets her death and her rise in one frame. The script runs once a frame and never saw her dead.
- **Who is affected:** the friend it happens to. They need more kills; by reading it does not stop `CO_10` for good.
- **Severity:** medium, rare.
- **Fix (OT3-3562):**
  - The server remembers who was last raised by her own script and has not died since, for each character's world. The cell state names them (`raised`), and the page keeps the script's variables. A death takes the mark away, and so does a rise
    that is no script's: a spriggan who respawned after days begins anew, as before.
  - On the page a scripted rise less than half a second behind the death waits until half a second and five frames have passed. The scripts wait a second themselves, so a page that keeps up never holds anything.
    Until then nothing else on the page stands her up: on a page of two frames a second her bars would have done it first, with the count at 0.
- **Not covered:** a friend who is away for a whole death of hers is still one short. The server forgets the marks when it restarts. A page with a menu open while she dies and rises (the script does nothing in a menu, and the rise takes the death away): its own ticket.
- **Proof:** Lua runner, "finding 2598"; `server/test/bloodmoon-rises.test.ts`, "finding 2598 wired". Green on 27 December, red on the code before. Not played: s2074 plays the grove, but nobody leaves in it.
- **Needs:** engine rebake (the page's Lua) and server rebuild. Each works with an old partner: without the mark the page does as before.
