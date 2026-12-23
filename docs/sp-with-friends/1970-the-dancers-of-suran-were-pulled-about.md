# 1970: the dancers of Suran were pulled about, and never finished a dance

- **Where:** `mwmechanics/character.cpp` (`idleKeepsBody`), `mwrender/animation.cpp` (`showRootTravel`, `getRootTravel`),
  `mwmp/puppetgesture.hpp` (`bodyStandsInIdle`).
- **What:** s2571 on 60271e3a: "nord dancer girl moved 61 units and has no way to walk". The same run began 28, 41 and 36
  dances in 120 s, where 9 whole ones fit.
- **Who:** everybody in Desele's house with the gestures on (OT3-2571); creatures whose gestures travel (a guar's, 33 units)
  by the same rule. **Severity:** medium: it decides whether the gestures ship.
- **Cause:** the dance (`idle9` of the dancers' own animation, 14.33 s) goes 63.3 units off and ends exactly where it began.
  An idle moves the body, on the simulator as in the original. Its stream pulled the copy on the page after it, and each step
  the copy took ended the dance it was making itself. A person's other gestures stay under 9 units, too few to steer for.
- **Measured** (s2571 again on 60271e3a, the page's places): with the gestures switched off the dancers moved 41, 45 and 45
  units, with them on 40, 48 and 61; 30 to 38 dances begun in 120 s. So the simulator moves them by itself.
- **The original** carries her as well, and brings her back. So her way belongs in what one sees.
- **Fix (engine and simulator, both from one build):** online the body stands during an idle that ends where it began, on
  the simulator and on the page, and the page shows a person's way in the picture, counted from the idle's first place. A
  creature's copy leaves its way out of the picture, as before, but makes its gestures to the end. An idle that ends somewhere else (a wolf's, 36 units on)
  moves the body as before. Single player is unchanged.
- **Proof:** `puppetgesture.test.ts` "1970": the engine's rule, compiled, in a model of the simulator's body and the copy that
  follows it. Bodies that go along: many dances begun, off their place; bodies that stand: 9 dances in 120 s, 0 units.
  With only one of the two bodies held the model gets worse, not better. No engine built with it yet, not seen in the game.
- **What it leaves alone:** single player, players and their avatars, anybody who walks, falls, is struck or dies, idles a
  script plays (`PlayGroup`, `isScriptedAnimPlaying`), and idles that end elsewhere. In the retail files those are the ones of
  the wolves (36 units), the riekling (`xiceminion`, 29 to 49) and its rider (30), the ash vampire (2 and 15), and three
  creatures' of about 2 (cliff racer, Dwarven spectre, Dagoth Ur).
- **The picture and the body** are apart by up to 63 units for the three dancers and by less than 9 for every other person.
  - A click goes by what is drawn (`getFocusObject` casts a ray at the picture): one talks to her by clicking on her.
    The server's reach check goes by the body; it only observes today, so a dancer can leave a mark in that log and refuses nobody.
  - A blow, an arrow and a bump go by the body. A swing is judged by its angle to the body (about 42 degrees to
    either side) and its reach, so one at a dancer far out in her dance can miss. The first blow that lands ends the dance.
  - A talk or a blow in the middle of the dance puts the picture back on the body in one step.
  - In the room itself, by rays at the retail meshes: no picture passes a wall or a thing. The redguard dancer's is up to 5 units past the
    edge of her platform for 1.6 of the 14.3 seconds, at the platform's height.
- **Switch:** `idlegestures` on the server's `[fx] off` list turns the gestures and this off together, on the pages (at
  their next load) and on the simulator (`OPENMW_MP_IDLE_STANDS=0`), from the next restart of the server.
  Open pages must reload too: until then only one half is off, which is worse than none.
