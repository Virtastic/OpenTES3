# 2514: what was handed over in a trade stays handed over across a dropped line

- **Where:** `server/src/core/trade.ts` (`apply`, `handedOverUnheard`), `server/src/core/worldstate.ts` (`containerOp`), `openmw/files/data/scripts/mp/reconcile.lua` (`withStoredPack`), `global.lua`.
- **What the player notices:** after a trade and a dropped line right behind it, the pack was not always what the trade had made it.
- **Who:** rare; it needs the line to fail in the seconds of the trade, on a page that stays open. **Severity:** medium.
- **Root cause:** the page that comes back takes the record's count, but nothing told it, nor the server, that the record no longer had what the page still spoke of.
- **Mend (OT3-3522):** the server remembers for ten minutes what a connection that ended had not confirmed; the page that comes back knows what its record no longer had. Fares, fees and letters go the same way as a trade.
- **Second part (OT3-3522):** the server kept that in memory only, so a restart in between forgot it. It is written into the character's record now (`handing`), in the same commit as the pack, struck off by the page's answer, and a server that starts anew goes by it for its first ten minutes. What is over is struck off, also while the server runs on, and nothing is kept longer than a day or beyond sixteen. The answer names what it answers, so the one to stolen marks alone no longer counts for a fare's.
- **Not covered:** a put said in the moment between the return of the line and the restore of the pack is not counted among them (older; a drop is).
- **Side effect of the mend, mended (OT3-3524):** what the record no longer had was owed by the kind of thing for 20 seconds after the reconnect, so another drop or put of that kind that was refused came back short. It is owed by the moves that waited for their answer at the reconnect, together, and by no other (`objects.lua`, `shortIs`); a line that goes again sets it anew. Engine bake.
- **Proof:** `server/test/handedover2514.test.ts` (since the second part also with a server killed or stopped in between; both characters, the chests and the floor counted together) and the Lua runner, "finding 2514" and "OT3-3524". Found by reading. Not run yet, not played.
- **Needs:** the server image and an engine bake (client Lua). Either half alone changes nothing for the worse. **Related:** 392, 652, 1384, 1501, 1502.
