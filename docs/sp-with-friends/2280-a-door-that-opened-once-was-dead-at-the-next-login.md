# 2280: a door that opened once was dead at the next login: the way to Almalexia

- **Where:** `server/tools/scan-quests.mjs` (`actsFromZero`), which fills `script-classes.json`.
- **What the player sees:** they go through a door of the Mournhold temple to the High Chapel, play on, and log in another day.
  The same door no longer answers: no sound, no message, nothing. With all four doors used once and a new login after that, nobody
  reaches Almalexia, and Tribunal's main quest stops there. The same for the door to Helseth's chambers, the one to Gedna
  Relvel's tomb, and for books, notes and rings that lie in the world: read once and left, they can never be opened or taken.
- **When:** only with **script classes on**, so not on the live build: there `done` was never kept.
- **Root cause:** such a script opens the thing itself the first time (`if ( OnActivate == 1 )`, `set done to 1`, `Activate`) and from then
  on returns before the question, so the click is the engine's again. A script that has asked `OnActivate` once gets every
  click on its object until it calls `Activate`; that is the original's rule. On a page that has just loaded every variable is
  0 until the state of the room comes. In those first frames the script asked; then `done` came back as 1 and it
  asked no more. The click went to a script that no longer listened.
- **Why now:** finding [072](072-door-local-lost-on-teleport.md) made the server keep a variable that a door writes as it
  sends the player away. It said that a lost `done` does no harm. Lost, it did none; kept, it needed this.
- **Which:** 15 scripts of the three games were dead: `chapeldoorScript` (4 doors), `helsdoorScript`, `PlagueStart`, `MoonAndStar`,
  `secretsAnimunculi`, `eotScript`, the yearbooks and the letters. Six more of the same shape had their memory in time already, for another reason
  ([1390](1390-scripts-start-from-nothing-at-login.md)). Two doors of the census office have the shape too; the page lets a finished
  character through them itself.
- **Fix:** the scanner counts the click as something a script does from zero, for scripts that call `Activate`. What
  they remember then goes out with the login itself, before any script runs, as since 1390. 23 rows of the table get the
  mark (285 instead of 262), no other row changes.
- **What goes out:** a character with every such object in the three games used once gets 760 objects, 2,122 values, 40 KB (before the fix:
  724, 2,033 and 38 KB). The bound is 4,096 values.
- **Not covered:** a page that is reloaded (not a new login) inside the very room of the door. The state of that room follows right
  after the login's answer, and the scripts wait for the answer. In 245 of about 256 logins of our played runs the state was there
  first; in the other order the old fault is possible until the next login. By reading and counting only.
- **Proof:** `deadclick2280.test.ts`. The rule; every script of the three games that calls `Activate`, played with the engine's rule for the
  click; and on the real server, for 21 scripts: the first evening, a friend beside them for the first time, a new login, a restart of the server,
  a second character of the same account, the two quest doors shut before their stage on every page, and somebody who went through
  with script classes off and comes back with them on. The engine itself is a model there: scenario `s2280` is the real
  game, not run yet.
- **Needs:** a peer rebuild (tables). No engine rebake. Plane OT3-3341.
