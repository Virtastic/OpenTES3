# 058: A new character's census-office loot is logged as an unexplained item increase (live)

| | |
|---|---|
| Category | anti-cheat false positive (observe), new characters, chargen |
| Severity | low-medium (operations): nothing is refused, but almost every new player who loots the Census and Excise Office (vanilla's habit: the silverware, the Firmament book, the barrel) gets `item.unexplained_increase` lines and a place in the admin's "worst" list, the list the operator reads to find duplicators |
| Who | every new character that takes anything in the census office or on the prison ship, and anyone who re-enters the office later |
| Status | fixed, unbaked (60ec12da7: peer, server TS) |
| Ticket | OT3-1063 (pass 24, the live log read) |

## Where

- `openmw/files/data/scripts/mp/objects.lua` `sendAddressed`: nothing about an object in a chargen cell
  (`shared.isChargenCell`: "seyda neen, census and excise office", "imperial prison ship") leaves the client, except
  the evidence chest (OT3-779, finding 019). Each character's opening is private, so no pickup or container credit is
  filed there.
- `server/src/core/itemsource.ts` `observe`: an increase with no credit within CREDIT_BACK_MS is pending, then
  unexplained. `p.inChargen` covered character creation itself, not the office after it.

## What happened live (release 6, 2026-12-01, `docker logs opentes3-mp`)

SaintJiub (account outlander-67b21b, invited 16:17) finished creation at 16:24:47 (`character.created`). At 16:24:47.670
`item.unexplained_increase misc_imp_silverware_bowl delta 2` and at 16:24:58 `bk_firmament delta 1`, both declared at
-2,-9 (just outside the office), the only recent credits the census officer's gold grant and the Directions to Caius
Cosades. Later the same player's 13-item sale at Arrille's was refused (`contain.put_refused`: probation, finding
009 / OT3-1102, fixed unbaked by 1d3e25fff), with one `merchant_gold_refused exceeds_paid 329` (the refused trade's
purse op, finding 030's class, fixed unbaked by 3c5828234), and a drop of chitin boots refused (the same probation).

## How to reproduce

1. A new character: finish creation, take the silverware and the Firmament book in the census office's last room.
2. Walk out of the door. The next inventory declaration logs `item.unexplained_increase` for each.

## Root cause

The office is a sandbox the server never hears about, and the audit did not know it.

## Fix (60ec12da7)

`connection.ts` stamps `player.chargenCellLeftAt` when a cell change leaves a chargen cell. `itemsource.observe`
counts a gain declared inside a chargen cell, or within CREDIT_BACK_MS (30 s) of leaving one, as
`unobservable-source-likely` / `chargen_cell`: still counted (the tally's `likely`), never unexplained. Observe only,
as before; `refuseUnownedPuts` reads the declared pack and is unchanged.

## Proof

`server/test/itemsource.test.ts` "finding 058": the live sequence (2 bowls inside, the book 11 s past the door) is
likely, and an uncredited gain long after the door is unexplained again. It fails on the old code. 28/0; tsc clean.

## Open lead from the same log (not traced yet)

Tarhiel's journal (`bk_falljournal_unique`, -3,-8, 16:29:48) and a loaf of bread (`ingred_bread_01`, -2,-10, 16:42:18)
were unexplained too. The journal's recent credits were container credits from Tarhiel's corpse with `n: 0`
(`extravagant_shoes_02`, `sc_icarianflight`), so his corpse loot was credited with no count. Not traced in pass 24:
the next pass reads the corpse-take credit path (worldstate.ts container take, `itemSources.credit(..., 'container',
...)`) for a zero count.
