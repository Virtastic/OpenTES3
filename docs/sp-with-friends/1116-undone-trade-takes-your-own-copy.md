# 1116: a trade that fell through gave back the receiver's own copy, not the one it had handed over

- **Where:** `server/src/core/trade.ts` (`reclaim`, `swap`, `charge`), `openmw/files/data/scripts/mp/global.lua` (`MP_TradeApply`).
- **What:** when one engine says it could not hand over everything (a potion drunk at the last moment), the server undoes the
  swap ([652](652-trade-shortfall-robbed-the-payer.md)). It took the goods back from the front of the receiver's stacks. With one
  of their own there already, that one was given away and the one just received stayed: wear, charge and soul changed hands.
- **How to reproduce:** A gives B a broken dagger and 10 gold for a ring; B has a whole dagger. A's engine reports the gold as short.
  B is left with the broken dagger and A has the whole one.
- **Who:** anybody who already has one of what they are given. An honest shortfall is rare; a modified client can report one at
  will, so this was a way to swap a broken weapon for a whole one, or an empty soul gem for a filled one. **Severity:** high
  for that, although no case is known. **Live:** not looked for.
- **Root cause:** what a trade hands over joins the end of the receiver's stacks and is always taken from the front. The engine
  had the same rule (first spare in the pack), so the two agreed on the wrong one.
- **Fix (OT3-2356):** a swap remembers the states of what it handed over. An undo takes those stacks (the nearest, when one was used
  since) and names them to the engine, which removes the same ones, worn or not.
- **Proof:** `tradeshort652.test.ts` ("finding 1116 ...": both ways round, a filled gem, an untouched copy; failing before), Lua runner
  "finding 1116" (six checks). No scenario: an undone trade needs an engine that reports a shortfall.
- **Ships with:** the server image and an engine rebake, together.

`trade-integrity.test.ts` failed now and then on a busy machine, with and without this fix: a bot offered on what it had received a few
milliseconds before the other bot's answer was read, which finding 652 refuses on purpose. The test waits for both answers now.
