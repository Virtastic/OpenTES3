# 2671: with a big pack, ten seconds of mixing potions or filling a chest cut the line

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`identity.packTick`); the limit is `[limits] bytesPerSec` / `bytesBurst` (`server/src/net/ratelimit.ts`).
- **What the player notices:** they stand at a chest and put sixty ingredients away one after the other, or press "Create" at the mortar again and again. The game
  stops: "disconnected", and the page has to be loaded anew.
- **Who is affected:** whoever carries 400 different stacks or more: collectors, alchemists, after some hundred hours. Alone or with friends. **Severity:** medium (nobody seen yet).
- **Root cause:** whenever a potion, an ingredient, a book or gold leaves the pack, the whole pack is told at once, twice a second at most, so that a page closed right behind
  it does not bring the thing back. That is about 100 bytes a stack. The server takes 65,536 bytes a second from one page, and 262,144 at once.

  | stacks in the pack | told twice a second | the line is cut after |
  |---|---|---|
  | 300 | 60 KB a second | never |
  | 400 | 80 KB | 18 s |
  | 500 | 100 KB | 10 s |
  | 700 | 140 KB | 6 s |

  Reckoned from the form of the message, not measured in a game.
- **Fix (OT3-3662):** the page counts what its packs weigh. The first 160 KB go as they come, after that 40 KB a second: with 500 stacks three at once, then one in a bit more than a second.
  Whatever waits is in the next one, which always holds the whole pack. Up to 200 stacks nothing changes.
  A pack that is held back until something just made has its id is not counted.
- **Not changed:** a page closed in that second brings back what was used in it, as for everybody before findings 040 and 669.
- **Proof:** Lua runner, `packcost.lua` "finding 2671": a minute of using things up out of 500 and 1,000 stacks, weighed as the wire writes it, against the server's own rule. Written, not run. Not played.
- **Needs:** an engine rebake (client Lua). The live build has it. **Until then** an operator can set `bytesPerSec = 131072` and `bytesBurst = 524288`: enough for 600 stacks.
