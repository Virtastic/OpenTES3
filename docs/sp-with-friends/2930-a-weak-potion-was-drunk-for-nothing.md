# 2930: a weak healing potion was drunk for nothing: the bar rose by two and fell back

**Status:** mended for the release of 1 January 2027, tests green, not played. OT3-3835. Needs a new engine (client Lua) and the server.

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (the claim of the bars, `identity.dynamic`), `server/src/core/playerstate.ts` (`raise`, `spend`).
- **Seen live:** 26 December, a player's video: 15 of 52 health, a Bargain Restore Health: the stack falls by one, health 16, 17, then 15 again for good.
- **Who:** everybody, alone or with friends, in a fight or at rest. **Severity:** high: the first potions of the game do nothing. **Live:** yes.

## Cause

A potion heals on the player's own page. The simulator's body does not get the Restore effect (it would heal twice); the page measures what the bar
gained and says it to the server, which adds it to the record and to that body, whose report is what the bar shows in the end.

The page looked four times a second and said a gain of more than half a point. What was less it **threw away** instead of keeping it for the next look.
A Bargain Restore Health gives one point a second for five seconds, a quarter of a point at each look: nothing was ever said. At rest the
simulator repeats its bars every three seconds only, so the bar had time to rise by two before the old figure came back.

The server had the same half point: a gain said as 0.5 was taken for rounding. A Cheap one (two a second) lies on the edge of both.

Lost in the same way: everything that gives back up to two points of health or magicka a second. In the game's data that is the Bargain and Cheap
potions of both, the healing of the Ring of Regeneration, the Hair Shirt of Saint Aralor, Malipu-Ataman's Belt and the Staff of Magnus, the scrolls of The Argent
Glow, Vitality and Restoration, the spell Blood of the North, and weak brews. The stronger ones lost only their last part.

**Not the cause:** the weight, the open inventory window, being "busy", a refusal, an unknown potion. None of them is asked on this way. The live log has no
refused or ignored bar report for that character in the minutes in question.

## Mend

- What is too little to say stays owed until it is more than half a point, or for one second (the end of a potion). The tenth that rounding leaves stays owed.
- The server takes a gain that is said as a gain (`d`) from a twentieth of a point on. A bar without `d` keeps the half point.
- The bar between two reports: what a sum of tenths left over was read as a second claim that had arrived, and the bar dipped by up to 0.7.
- Kept from being said, now that little things add up: what a worn ring or an ability (the werewolf's regeneration, one point a second) restores. The
  simulator's body has those itself. Neither uneven frames nor a full bar make a claim of it.

**Unchanged:** the budget of healing in ten seconds, the maximum, no healing of a corpse, nothing right after a respawn or a refused rest. Those last two are
the ways left in which a potion can be used up without its effect: they last a few seconds and are meant.

## Proof

Lua runner, "finding 2930": the real `identity.lua` against the sums of server and simulator: 1, 2 and 3 points a second, health and magicka, 4 to 60 frames,
100 and 500 ms. Before: 44 of the 48 fail (15 to 15 instead of 20 in all of the weakest). The case of the video (a simulator that reports every three seconds) too.
The ring and the ability: eight checks that nothing is claimed; they hold the mend, they did not fail before. `slowheal2930.test.ts`: ten gains of half a point; before,
none arrived.

**Not played.** `s2590` (two players, about 8 minutes, unrun): over-encumbered with the inventory open, with it closed, the record, and after a login. Older scenarios
drank Standard potions only (ten points a second), so none could see it.
