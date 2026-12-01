# 030: A sale refused whole leaves a coin and a purse op behind, which the server refuses and notes as an anomaly against the honest player

| | |
|---|---|
| Category | economy, anti-cheat false positive, new accounts; live log |
| Severity | low-medium: an honest new player gets a merchant_gold_refused anomaly on their account for a sale they were refused; a coin is kept for nothing |
| Who | any trade the server refuses in part or whole with more than one item (containment on a new account's first day: every sale) |
| Status | fixed, unbaked: 6d9126dd7 (branch ot3-fan-sp1063k). Engine rebake (client Lua). s1336 plays it |
| Ticket | OT3-1063 (pass 11); the containment rule itself is OT3-1102 (DECISION) |

## Where

`openmw/files/data/scripts/mp/objects.lua` `objects.barterSettle`: once every item op of a trade is answered, works
out the refund for the refused ones and the purse delta to send.

## What the live log shows (2026-12-01, Ra'Virr's in Balmora)

```
11:45:17.909-.931  contain.put_refused x14 (SaintVeloth, outlander-eca886: plates, cups, the chargen dagger, ...)
11:45:18.212       world.merchant_gold_refused goldDelta -1 why exceeds_sold mode enforce
```

In enforce mode the refusal also calls `moderation.noteAnomaly(account, 'merchant_gold_refused')`.

## Root cause

Each refused item's share of the trade's price was rounded on its own, so the refund of a 14-item sale refused whole
came out a coin short of the merchant's payment, and the remainder went out as a purse op of -1. Nothing had been
sold, so the server refused it (exceeds_sold) and noted it against the player.

## Fix (6d9126dd7)

The refused value is netted (takes minus puts) and rounded once: a trade refused whole gives back exactly its delta
and sends no purse op; a partial refusal is off by half a coin at most.

## Proof

Lua runner 3945/0: three items sold for 7, all refused: 7 back and no op (the old code: 6 back, a -1 op). s1336
(unrun) plays a new account's refused sale and asserts the gold to the coin and no merchant_gold_refused.
