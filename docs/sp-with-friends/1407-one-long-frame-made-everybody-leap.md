# 1407: one long frame made everybody leap, a second's pause made them run

- **Where:** `scripts/mp/interp.lua` (`beat`, `thawed`), `scripts/mp/puppet.lua` (`onUpdate`, `requestSnap`).
- **What:** the third part of [1405](1405-npcs-rubber-band-on-a-slow-computer.md). A picture that takes 0.2 s among short
  ones (a cell that loads, a shader, the browser) is followed by one engine step of 0.2 s, and every walking copy went
  the whole of it in one picture: about 60 units at a run. After a pause of a second (the engine counts 0.2 s of it at most)
  each copy ran after its NPC until it caught up or was put there by the distance rule.
- **Who:** everybody, also at 60 fps: it takes a hitch, not a slow computer. **Severity:** medium.
- **Fix (OT3-2619, client Lua only):** at the end of a frame the script knows how long the next step will be.
  - After a longer frame it orders less, so that no copy goes much further in one picture than in the others, and the rest is
    made up at the usual catching-up pace.
  - After a pause of 0.8 s or more a copy that was left behind is put where it belongs, once, as soon as the places it
    missed have come in. A door its owner takes right afterwards does not wait for that.
- **Proof:** `slowview.lua` "1407": 7 of its 10 checks fail on the scripts before. Jumps a minute, with a long frame every 3 s,
  before and after (with 1405 and 1406 in both):

  | | an NPC running | a friend running |
  |---|---|---|
  | 15 fps, frames of 0.2 s | 14 / 0 | 9 / 0 |
  | 60 fps, frames of 0.3 s | 14 / 0 | 14 / 0 |

  After pauses of 1 s, off its place for all but 5% of the time by at most: an NPC running 262 / 126 u, walking 147 / 59, a
  friend running 342 / 115. Even frame rates from 12 to 60 fps: the same numbers as before, on every path; 5 and 8 fps
  within a few units. No engine was built with it yet and nobody has seen it in the game.
- **The price:** after such a frame a running copy is further behind for about a second: 105 instead of 75 u at p95 with a 0.3 s
  frame every 3 s at 60 fps, 84 instead of 78 with 0.2 s frames at 15 fps.
  With a pause of 1 s every 3 s an NPC that goes through a door is drawn on the old side for 1 to 4% longer in all; the
  longest single time stays 1.15 s.
- **Known limit:** the placement after a pause is itself one visible jump, also in a fight. It comes after a picture that
  stood still for a second. Each one is a "puppet snap ... (pause)" line in the page's log.
- **Found on the way:** a copy that came to rest right after a pause kept the mark of it, and would have been put in place at
  its first step much later. The resting check (`framecost.lua`) caught it before the commit.
