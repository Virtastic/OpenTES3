# 040: Closing the tab just after a barter offer or after paying a trainer leaves the trade half-recorded

| | |
|---|---|
| Category | persistence, economy, browser (tab close) |
| Severity | low-medium: rare timing; the character's merchant purse view is left wrong, and a resumed session's late purse op could be noted against the honest player |
| Who | a player who closes the tab (or loses the machine) within a round trip of an accepted barter offer, or within about 1 s of paying for training, travel or a spell |
| Status | fees: fixed, unbaked (e89eaa52f: engine, client Lua). Barter: fixed, unbaked (4722b4181: peer) |
| Ticket | OT3-1063 (pass 13, queue item "save and quit mid-dialogue, mid-barter or mid-levelup") |

## Where

- **Barter** (corrected in pass 14). The engine closes the Barter window on every accepted offer
  (`tradewindow.cpp` `onOfferButtonClicked` ends with `removeGuiMode(GM_Barter)`), and nothing moves while the
  window is open: the trade model only borrows the items until the offer is accepted.
  - So a tab closed with the window open loses only an unaccepted offer, as in vanilla. Pass 13's reading
    ("the items land, the purse is never debited") was wrong about the window.
  - The real gap comes after the offer. `objects.lua` `onBarterClose` sends the `BarterDone` and the item ops at
    once, but the merchant's purse delta only once the server has answered every item op (`settleBarter`,
    OT3-278: a refused item is refunded first). That takes a round trip, or up to `BARTER_SETTLE_S` (10 s) when
    an op waits behind a seed.
  - A tab closed in that window kept the items and the pack's gold (both declared at once) while the purse
    never moved. A sale left that character's purse view full, and its gold was never credited as a sale. A
    purchase left the purse short.
  - A socket that dropped and resumed sent the purse op late, on a new session: a sale's fall was refused
    `no_barter` (and noted under enforce) and a purchase's rise counted as a fee.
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

## Fixes

- Barter: done in 4722b4181 (server). `connection.ts` calls `WorldState.settleDroppedBarter` when the session
  closes.
  - It runs on the merchant's cell lane, so after every item op the session sent.
  - It settles only a `BarterDone` still unpaired and within `BARTER_PAIR_MS` (20 s), and only when none of the
    trade's take or put ops failed (refused, or parked behind a seed). Those need the client's refund, which the
    server cannot make for it, so such a trade is left as before and logged `world.dropped_barter_unsettled`.
  - It applies `-gold` through `merchantGold`'s own checks (rate, `exceeds_paid`, `exceeds_sold`, the sale's
    worth); only the dialogue lock, which the close released, is not asked for. Logged
    `world.dropped_barter_settled`.
  - A resumed session's late purse op for that same trade (same merchant, same sign, no larger) is answered
    as landed and changes nothing, once.
  - The per-offer settle proposed in pass 13 is not needed: the window already closes per offer.
- Fees: done in e89eaa52f. Gold joins the used-up kinds of OT3-669 (`isUsedKind`), so a gold fall is declared
  from the next acquisition pass (0.25 s), spaced by `USED_MIN_GAP`, as a drink is.
  - The stronger fix stays possible later: the server takes the fee from its own copy of the pack, as the party
    fare does (OT3-450).

## Proof

- Fees: Lua runner 3976/0. A fee paid is declared at once, and only once; both checks fail on the old
  `identity.lua`.
- Barter: `merchant-gold.test.ts`, 11/0. A dropped sale is settled once and its late op absorbed; a dropped
  purchase raises the purse; a trade with a refused put is left alone. The first two fail on the old code (the
  purse stays at 500). economy, feepair, itemsource, busy and partytravel-honest pass; tsc is clean.
