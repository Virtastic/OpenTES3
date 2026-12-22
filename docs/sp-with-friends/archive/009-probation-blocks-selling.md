# 009: A new account cannot sell to merchants or drop anything for its first 24 hours

| | |
|---|---|
| Category | anti-cheat side effects on honest players; trade and merchants |
| Severity | high on an open server: the first day of Morrowind is selling loot to Arrille and Fargoth's neighbours to buy gear. With probation on, every sale is refused ("contained") and nothing can be dropped, not even to shed weight |
| Who | every new account, solo or with friends, while `[limits] probationHours > 0`. `deploy/config.production.example.toml` sets 24 (OT3-535 B); the playtest example sets 0 |
| Status | **decision** (the maintainer's anti-mule rule, OT3-535 B); a narrower rule is proposed below |
| Ticket | OT3-1063 |

## Where

`server/src/core/worldstate.ts`:
- `contained()` and `onProbation()`;
- the drop refusal (`contain.drop_refused`);
- the container put refusal (`contain.put_refused`): `op === 'put' && !ownCopy && contained`.

A merchant's barter row is a **shared** row (`cont.gold !== undefined`: one stock for the whole
world), so a sale, which is a put into it, is refused.

## What

Decision OT3-535 B reads: "a new account cannot drop items, put them in shared containers or post
global chat for a day". Its aim is to stop a throwaway account muling items to another. In play,
the rule also covers:
- **every sale to a merchant** (a put into the merchant's shared stock), for 24 h;
- **every drop**, including dropping a heavy item to walk again (vanilla's answer to being
  overencumbered), or dropping a quest item a script expects on the floor.

The player is told once ("srv.contain.probation", with the hour it ends), and every sale or drop
after that fails.

## How to reproduce

1. A server with `probationHours = 24`, a fresh account.
2. Leave the census office, loot the dead tax collector or a barrel, and try to sell to Arrille.
3. The barter closes with the items back in the pack, and `contain.put_refused` is logged. Drop an
   item: `contain.drop_refused`.

## Options (for the maintainer)

1. Keep it (today), and accept a first day with no selling on an open server. Run 0 while sign-up
   is invite-only, as the playtest example does.
2. **Contained sale** (proposed): during probation a sale to a merchant lands (the seller is
   paid from their own per-character purse view, as today), but the sold item does not join the
   merchant's shared stock: it is destroyed, or kept only in the seller's own view for buy-back.
   Nothing a probation account sells can be bought by another character, so the mule path stays
   shut and selling works.
3. **Contained drop**: a probation account's drop is placed in its own world only (a private
   placement, like a per-character container copy), visible to nobody else.

Options 2 and 3 are code changes in `containerOp` and the drop path. Each needs a test that a
second account cannot see or buy what the contained one sold or dropped.

## Proof

Read from the code (`worldstate.ts` `containerOp` put branch and the drop path; the comments at
`probationHours` in `server/config.default.toml` and the production example).
