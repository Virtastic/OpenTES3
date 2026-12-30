# 1926: Arrows, spells and the end of a fight over a bad line

- **Arrows, bolts, thrown weapons.** The simulator shoots the real one, from where you stand and as you aimed, but at the enemy where it is by then. Nothing is forgiven, unlike a sword (finding 1919). Whoever stands still, or comes
  straight at you, is hit as on your screen. Whoever crosses your view is not.

How far beside the enemy the simulator's arrow goes when yours, led rightly for its flight, is in the middle (Lua model, 60 frames a second; half a body is about 29 u):

| the enemy | good line | 100 ms, 2 % lost | 250 ms, 2 % lost | 500 ms, 2 % lost |
|---|---|---|---|---|
| walks across (150 u/s) | 24 u | 34 u | 58 u | 94 u |
| runs across (300 u/s) | 43 u | 64 u | 110 u | 188 u |
| comes at you (300 u/s) | 0 | 0 | 0 | 0 |

- **The mend (OT3-3110, January, off by default, the same switch as finding 1919: `[rules] forgivenLineMs`):** for a player whose line takes 100 ms or more the simulator flies the first part of the arrow's way at once, past the places the enemies stood at in
  that player's picture, and the rest as before. So the arrow meets whom it meets on the shooter's screen. It flies no further and no faster; walls, water and friends in the way are as before.
- **The most it can give:** an arrow that strikes an NPC or creature where it really was at most 0.72 s ago, and at most 256 u from where it is now (somebody faster is held at that distance). An enemy who has stepped behind a wall
  since is still struck. Whoever stands still gives nothing. With a player near whom the shooter may hurt (a duel, two flags, the
  Arena), every shot is as before, also at the creatures there.
- **What changes for a player with the switch on:** over a slow line, aim as you see it; no aiming further ahead. The arrow in the shooter's own picture and in the other players' is unchanged, and an enemy may be struck a moment before the arrow gets there on
  a friend's screen.
- **Advice:** on, with 1919, after one game run over a slow line. **Rebuild:** peer image. **Unproven:** the test (`arrowpicture1926.test.ts`) has not run, and it is not seen in a game. **Severity:** medium. **Ticket:** OT3-3110.

What was looked at besides, by reading only, and found right:

- The word "hit" or "miss" for an arrow goes to the body it struck (finding 1918), and the arrow left in a body is reported by the simulator, which knows the body (finding 294).
- Arrows are not paid twice: your quiver and the body's each lose their own, and a lower count waits 2 s (finding 535).
- A spell, by touch, at a target or over an area, is judged on the caster's own screen, each struck body by itself. So it takes in whom you saw in it, not who had walked in on the simulator.
- A scroll used up before its bolt lands still counts (finding 007). A spell or a blow that reaches a dead body does nothing.
- Death is told before the bars that go with it, on the same connection, so an enemy does not stand up again on your screen for an older report. Its body can be searched once it is dead on your screen.
- A summoning cast twice, because the first creature came late, leaves one creature: the engine keeps one for each effect and the second cast replaces the first, as in the original (finding 1522 for the way to the other screens). Both casts cost
  their magicka, as in the original.

A friend's heal that came just after your death was described here too, under the same number. It is finding [2470](2470-a-friends-heal-after-your-death.md) now.
