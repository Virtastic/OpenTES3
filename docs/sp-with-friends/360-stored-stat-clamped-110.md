# 360: a stored character's base stat past 110 was clamped to 110 and lost for good

- **Ticket:** OT3-1753 (child of OT3-1063). **Area:** anti-cheat false positive, progression, vampirism, artifacts.
- **Severity:** medium (permanent loss of earned points on honest late-game characters).

## Where
`server/src/core/playerstate.ts` `parseNumberMap`: every declared base attribute or skill over
`MAX_STAT_VALUE` (110) was clamped to 110 when the character had a stored map.

## What, and how to reproduce
Retail raises the BASE past 110: vampirism's onset (+30 on eight skills, +20 on Strength,
Willpower, Speed), the Bittercup (+20 on the top attribute), a birthsign ability (+25, The Lover).
A character with Sneak 90 and Speed 100 who catches vampirism declares 120/120; the server stores
110/110 (`state.stat_clamped`), the next login restores 110, and the cure takes 30/20 off a value
that already lost 10: the points are gone for good. Single player has no such cap.

## Fix
A budgeted map (a stored character: the raise bucket and the stat_raise judge, findings 191/192,
still pace every climb) takes up to `MAX_STORED_STAT_VALUE` = 200 (100 + 25 + 20 + 20 + 3 and
headroom). A first declaration (chargen, the harness template's Acrobatics 125) keeps 110.

## Proof
`server/test/statbound360.test.ts`: 2 of 4 failed before the fix, 4/4 after; abilityraise191,
bittercup192, chargenskills, declaredstate, adversarial, avatarstats, levelprogress-mp pass.
Server only (no rebake, peer image rebuild to ship). No scenario.
