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
- **Not covered (OT3-3549, first update after Christmas):** a page that is reloaded inside the very room of the script.
  - **Safe:** every new login, in any room. The memory goes out before the scripts are let go.
  - **The race:** F5, a browser crash or a lost GPU. The session goes on, the server leaves the player's own room out of what goes with the login, and sends
    the room's state while the page still waits in the boot room, where it drops it. The state comes again once the page is home. If the scripts there have run by
    then, they started from nothing. A new login heals the dead click.
  - **How often:** not once in five reloads beside the yearbook (`s2243` on 98b03052f, 25 December, WebGPU, script classes on): the room's state was there 377 to
    406 ms before the scripts were let go, and the book opened each time. One browser on the server's own machine; a slow line or a busy server was not measured.
  - **What else it can do:** Taren Andoren (MS_Adulterer 20) and Ignatius Flaccus's two machines (MS_BattleBots1) hide while their scripts' memory says they were
    shown. The next login brings them back, and a bet placed meanwhile still gets its result (real server, the game's own scripts, page and simulator
    stand-ins; not played). That holds while the world has no stored "hidden" row of its own for them. For Taren this is older ([1457](1457-taren-andoren-gone-after-a-login.md)); for the machines
    it is new with script classes on, by reading. A few gifts are handed out twice, as with script classes off.
  - **Mend:** the resumed login brings the own room's memory too, as a new one does; written with its test (`ownroom2280.test.ts`), not in this release.
- **Proof:** `deadclick2280.test.ts`. The rule; every script of the three games that calls `Activate`, played with the engine's rule for the
  click; and on the real server, for 21 scripts: the first evening, a friend beside them for the first time, a new login, a restart of the server,
  a second character of the same account, the two quest doors shut before their stage on every page, and somebody who went through
  with script classes off and comes back with them on. The engine itself is a model there: scenario `s2280` is the real
  game, not run yet.
- **Needs:** a peer rebuild (tables). No engine rebake. Plane OT3-3341.
