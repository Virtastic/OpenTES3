# 2002: picked up with a window open as the line died: in the pack, and still in the world

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`pollWindowPickups`, `pollBookReads`, `askUnackedTake`, purchases off a shelf, `reset`),
  `reconcile.lua` (`withStoredPack`), `server/src/core/worldstate.ts` (`docAndRef`).
- **What the player notices:** nothing at once. They pick something up from the ground with the inventory open, take a book from its own window or buy a cup off a
  shelf, and the connection drops in those seconds. The thing is in the pack, and it is there again where it lay: for everybody if somebody had dropped it, for
  this character at the next login if the game put it there.
- **Who:** whoever does this in the up to 12 seconds before a dead line is noticed. **Severity:** medium (things out of nothing in a shared world), rare.
- **Root cause:** these four takes are made by the game first and told to the server afterwards. The message went out once, and at the reconnect the page forgot
  it. A click on a thing asks first and moves nothing until the answer: there nothing was wrong (finding 915).
- **Fix (OT3-3124):**
  - The page says these takes until the server has heard them, in their order among its other unsent steps, and undoes a refused one also after the reconnect.
    If the thing was dropped or put away meanwhile, it is not given back a second time (as in finding 1501).
  - A pack that takes over the server's count keeps what was picked up and not heard yet (as in finding 1502).
  - A refused pile of coins leaves the purse. It was looked for under the name of the pile, and stayed.
  - The server hears such a take also from behind a door or from across the square, in the first minute back, as it does for a chest (finding 1501).
- **While a release is going out:** an old page is as before. A new page with an old server is right, but for the one who went through a door or far off: that take is
  refused, and the thing lies where it was. Nothing is doubled or lost.
- **Left:** a page that was closed or reloaded on the dead line has not picked it up: the thing is where it lay, and not in the pack.
- **Left at first, narrowed since (OT3-3124, 25 December):** the take heard, the report behind it not, and the page reloaded in that instant: the thing is gone from the world
  and in no pack. The page looked at its pack four times a second; it now does so in the frame of the take, as for a quest line's gift (1382). What is left is a frame or two.
- **A choice:** in the first minute back the distance to such a thing is noted and not refused for every take of this kind, not only for one said again. It
  still has to lie in a place the player can see or has just left.
- **Proof:** `nativetake2002.test.ts`: twenty stories on the wire with a model of the page, everything counted afterwards, the line, the page or the server dying at
  each message. By the old page 12 of the first 19 end with too much. Lua runner "finding 2002" (nine checks, one trade off a shelf among them). The reviewer played a shelf purchase on
  the server, cut after each message (30 stories): the thing and its price go together, but for one cut that belongs to finding 1899. Not played in the game.
- **Needs:** an engine rebake (client Lua) and a server rebuild.
