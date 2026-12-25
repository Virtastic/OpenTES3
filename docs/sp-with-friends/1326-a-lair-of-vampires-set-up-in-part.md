# 1326: with script classes on, a lair of clan vampires was set up only in part

- **Where:** `server/src/core/scriptorders.ts` (the limits on script orders). **Ticket:** OT3-2920.
- **Who:** whoever is first in a vampire lair, alone or not, once `[sharing] scriptClasses` is on. **Severity:** medium.
- **Live:** no. With the switch off the simulator runs these scripts itself.

## What

`vampire_aundae`, `vampire_berne` and `vampire_quarra` give each of the 61 clan vampires seven spells and `ModRestoration 75` in one frame, and
`SetFight 90` in the next. With the switch on, the player's page runs them and sends each line to the simulator as an order. The server took six orders of
one kind for one actor, and 60 orders from one character, per minute:

- the seventh spell ("... Specials", the clan's own bonus) was dropped for every vampire, everywhere;
- in Ashmelech, with ten vampires, the setting-up alone is 80 orders: the last vampires got no spells at all (no vampire blood, so no infection; no
  immunities), and all ten lost their `SetFight 90`. Their records say 30, or 0: they do not attack on sight as the script wants;
- whatever else that player's quests ordered in the same minute was dropped too.

The script marks itself done, so it never asks again. Finding 147 mended the page's half and did not count what the server lets through.

## Fix

A spell order is counted per spell, as finding 065 did for each stat, and against an allowance of its own (120 a minute per character). The same spell on
the same actor is still held to six a minute. An order that waits its turn (finding 634) now looks at the same counters as one that is sent at once.

## Proof

`lairspells1326.test.ts`: ten vampires, two friends, nothing dropped (30 orders dropped before); a page that floods is still held; the retail scripts ask
for no more than the allowance. Not played. **Needs:** the server only.
