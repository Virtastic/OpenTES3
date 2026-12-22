# 081: In enforce, an honest put or drop taken back is refused and flagged when the declaration overtakes the take

- **Where:** `server/src/core/departures.ts` (`judge`, `sweep`, `onLate`), `server/src/core/playerstate.ts`
  (`budgetInventory`), `server/src/server.ts` (`valueMoved`, the `onLate` wiring) (OT3-1523).
- **What:** this is finding 080's race in enforce mode. A player puts an item in a chest or drops it, then
  takes it back. The take is a request on the cell's lane, so the client's 2 s inventory declaration can
  reach the server first. Finding 080 fixed observe. Enforce still refused that gain at the
  declaration and raised an `inventory_redeclare` staff flag on an honest account. The item was not
  lost: the take credited the doc when it landed.
- **Who / severity (medium once enforce is on):** any player who puts or drops something and takes it back
  quickly. It is latent today because `redeclareCheck` is observe live, but it blocks moving the check
  to enforce (OT3-421).
- **Fix (unbaked, peer):** in enforce, the part of the gain that a drop/put departure covers is
  **withheld**. It is not stored, no `Refused` is sent, nothing is flagged, and the log shows
  `state.inventory_take_deferred`, as for a take in flight (OT3-736). Any take or pickup of that id that
  lands withdraws the hold, and its own path credits the doc. If none lands within `OVERTAKE_MS` (30 s),
  the sweep counts the redeclare and `departures.onLate` flags the account then (`client: false`).
  Every 2 s snapshot of the same pack repeats the hold at its max, so the holds never add up. A trade's
  departure is still refused and flagged at once.
- **Proof:** `server/test/redeclareenforce.test.ts` (2 tests; it fails on the old code). The enforce dupe
  test in `cheat-bot.test.ts` now expects the flag after the window: the cheat is still refused and
  flagged. The redeclareovertake, trade-credit, trade-integrity, departures-restart and configcheck
  tests and tsc all pass.

## Lead (a): the contain.put_refused bursts on 12-01 at 11:xx (26) and 16:xx (14)
These are not new. All 40 lines (and the 17:xx burst) come from one new account under containment,
selling household goods, books and scrolls to merchants (a merchant is a shared row, so the put is
refused: OT3-460/OT3-1102). That is finding 023 (OT3-1375, shipped: the player is now told why). The
earlier pointer to 066/069 named the wrong findings; the conclusion is the same.
