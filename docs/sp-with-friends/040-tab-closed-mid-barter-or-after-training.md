# 040: Closing the tab mid-barter or just after paying a trainer leaves the trade half-recorded

| | |
|---|---|
| Category | persistence, economy, browser (tab close) |
| Severity | low-medium: rare timing; the merchant's purse can be resold into, and the honest player may get a moderation note |
| Who | a player who closes the tab (or loses the machine) with the Barter window open, or within about 1 s of paying for training, travel or a spell |
| Status | fees: fixed, unbaked (e89eaa52f: engine, client Lua). Barter: OPEN (proposal below) |
| Ticket | OT3-1063 (pass 13, queue item "save and quit mid-dialogue, mid-barter or mid-levelup") |

## Where

- **Barter.** `openmw/files/data/scripts/mp/objects.lua` `onBarterClose` sends `BarterDone` and the merchant's purse
  delta only when the window closes. The item moves go out on the container poll during the trade.
  - If the tab closes with the window open, the items and the player's gold land, but the purse is never debited
    and no `BarterDone` explains the player's gold rise.
  - A deliberate quit through the menu is safe: Esc closes the Barter window first.
- **Fees.** `openmw/files/data/scripts/mp/identity.lua` `INTERVALS`: skills (`progression`) go out within 1 s, but
  a gold fall goes out only with the 2 s `PlayerInventory` diff. Only acquisitions and used-up items go out at
  once (OT3-666, OT3-669).
  - Training raises the skill and takes the gold in the same frame (`trainingwindow.cpp`).
  - A socket closed in between keeps the new skill and the old gold.
  - The same gap applies to a travel fare and a bought spell.
  - DECISIONS-V2 OT3-668 lists "a payer who disconnects inside the window is not noted". It does not cover the
    stored state itself.

## Vanilla

Nothing is saved mid-window. Quitting loses the whole trade, never half of it.

## Proposed fixes

- Barter: settle per accepted offer, not per window.
  - The engine's `TradeWindow::onOfferButtonClicked` raises a Lua event.
  - `objects.lua` sends `BarterDone` and the purse delta for that offer, through the same `settleBarter` wait for
    the item ops.
  - The close keeps only the last diff.
- Fees: done in e89eaa52f. Gold joins the used-up kinds of OT3-669 (`isUsedKind`), so a gold fall is declared
  from the next acquisition pass (0.25 s), spaced by `USED_MIN_GAP`, as a drink is.
  - The stronger fix stays possible later: the server takes the fee from its own copy of the pack, as the party
    fare does (OT3-450).

## Proof

- Fees: Lua runner 3976/0. A fee paid is declared at once, and only once; both checks fail on the old
  `identity.lua`.
- Barter: code read only. It wants a Lua runner test on the per-offer settle when fixed.
