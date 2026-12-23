# 1926: Arrows, spells and the end of a fight over a bad line

- **Arrows, bolts, thrown weapons.** The simulator shoots the real one, from where you stand and as you aimed, but at the enemy where it is by then. Nothing is forgiven, unlike a sword (finding 1919). Whoever stands still, or comes
  straight at you, is hit as on your screen. Whoever crosses your view is not.

How far beside the enemy the simulator's arrow goes when yours, led rightly for its flight, is in the middle (Lua model, 60 frames a second; half a body is about 29 u):

| the enemy | good line | 100 ms, 2 % lost | 250 ms, 2 % lost | 500 ms, 2 % lost |
|---|---|---|---|---|
| walks across (150 u/s) | 24 u | 34 u | 58 u | 94 u |
| runs across (300 u/s) | 43 u | 64 u | 110 u | 188 u |
| comes at you (300 u/s) | 0 | 0 | 0 | 0 |

- **Not mended.** It is the same choice as the sword's reach (OT3-3089) and C++ on the simulator. Until then: aim further ahead. **Severity:** medium. **Ticket:** OT3-3089 and OT3-3110.

What was looked at besides, by reading only, and found right:

- The word "hit" or "miss" for an arrow goes to the body it struck (finding 1918), and the arrow left in a body is reported by the simulator, which knows the body (finding 294).
- Arrows are not paid twice: your quiver and the body's each lose their own, and a lower count waits 2 s (finding 535).
- A spell, by touch, at a target or over an area, is judged on the caster's own screen, each struck body by itself. So it takes in whom you saw in it, not who had walked in on the simulator.
- A scroll used up before its bolt lands still counts (finding 007). A spell or a blow that reaches a dead body does nothing.
- Death is told before the bars that go with it, on the same connection, so an enemy does not stand up again on your screen for an older report. Its body can be searched once it is dead on your screen.
- A summoning cast twice, because the first creature came late, leaves one creature: the engine keeps one for each effect and the second cast replaces the first, as in the original (finding 1522 for the way to the other screens). Both casts cost
  their magicka, as in the original.

**A friend's heal that came just after your death. Mended (OT3-3149).**

- **What was wrong:** the simulator put it on the dead body. The engine applies a spell to a body that is still falling, so the body had health and stayed dead. The server took the death for over; when the owner's page had told it twice more, 5 s
  apart, it stood the owner up, and the body on the simulator went on lying there until the next respawn. Enemies left them alone and their blows did nothing.
- **Who:** a player who dies as a friend's or a stranger's heal is on its way; the slower the line, the more often. Where a fallen player waits for help (`[rules] downed`), the server revives them by its own way and this did not come up for the party. **Severity:** medium.
- **Now:** a player's dead body takes no spell and no blow, as any other dead body (OT3-1163). The death runs its course.
- **How sure:** `wasm-build/lua-tests/run.lua` ("1926") runs the drop; without the mend the heal lands on the dead body. What the engine and the server then do is read from their code. Not seen in a running game. **Needs:** the peer image.
