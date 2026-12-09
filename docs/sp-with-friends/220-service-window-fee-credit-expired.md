# 220: A service window held open more than 30 s after paying got the honest fee noted as merchant_gold_delta

| | |
|---|---|
| Category | services (training, spells, spellmaking, enchanting, repair), anti-cheat false positive |
| Severity | low-medium: one moderation-ledger note per affected window, against an honest player; nothing is refused |
| Who | anyone who pays at a service window and then keeps it open (reading the spell list, comparing skills) for more than 30 s before closing it, when the fee is above the NPC's starting purse (most trainers, many spellmakers) |
| Status | fixed (server; OT3-1699) |
| Ticket | OT3-1699 (child of OT3-1063) |

## What happens

The client sends a service window's purse op (the merchant's gold rise) only when the window closes
(`objects.lua onBarterClose`; `player.lua` sends mpBarterClose on Training/Spells/... -> Dialogue).
The payment itself, the pack's gold fall, reaches the server on the next ~2 s inventory declaration
and is kept as credit (`feepair.ts packGoldFell`) for `FEE_PAIR_MS` = 30 s. Train once, then read the
window for 31 s or more: the credit has expired when the close's purse op arrives, the whole fee is
owed (`purseRose`), and 30 s later (`unpaidFee`) it is noted `merchant_gold_delta` with
`why: 'fee_unpaid'`. Two friends taking turns at one trainer, each waiting for the other, hit it
easily.

## Reproduce

Talk to a trainer whose barter gold is below the training price, train one skill, wait 40 s in the
Training window, close it. The server log shows `world.merchant_gold_anomaly ... why:"fee_unpaid"`
about 30 s later.

## Fix

A fall now records the NPC the player last talked to (`player.lastTalkKey`, set at the dialogue grant).
That NPC's fee may use the fall for as long as a silent conversation can stay open
(`TALK_CREDIT_MS` = `DIALOGUE_IDLE_MS` + 30 s). Any other fee still pairs within 30 s only. The
credit is still used once, and only real, server-seen falls count.

Test: `server/test/feepair.test.ts` "finding 220" (fails before). Server only: peer image rebuild, no engine rebake.
