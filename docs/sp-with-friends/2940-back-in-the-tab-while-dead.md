# 2940: who died in a hidden tab and came back during the wait saw nobody move for the rest of the session, and was struck by somebody they could not see

**Status:** mended for the release of 1 January 2027, tests green, not played. OT3-3836 (and the cause of what was reported in OT3-3837). Page only.

- **Where:** `play/index.html`, the word "this tab is hidden / shows" to the server.
- **Seen live:** 2026-12-26, twice in one session, reported as an unseen attacker after jail and as an unseen enemy who wakes a sleeper.
- **Who:** everybody online whose tab goes to the background and who dies there, or who dies and looks at another tab during the wait. A minute's wait
  invites just that.
- **Severity:** high. Nothing on the screen says so, and only hiding and showing the tab once more, or a reload, ends it.

## What happened

An assassin came for a sleeper outdoors. It was made by the simulator, told to the sleeper's page and seen: the player struck at it for ten minutes and died
to it several times. In between the tab was in the background. Twice the player died while it was, and came back during the wait. From that moment the page drew
20 pictures a second and received **no movement of any NPC or creature**: 50 seconds the first time, until the tab was hidden and shown again; the second time
until the player gave up. In that second time fell the arrest, the jail and the release. The page had the assassin's body in its list all along, but it stood
where it had been before. The real one stood beside the player and struck.

## Cause (certain)

The server holds back every movement for a hidden tab (`connection.ts`, `held`, `flushHeld`) until the page says "shown". The page said so on
`visibilitychange`, but only while `Module.__omwRunning` was not 0. The engine sets that to 1 for a running game and to 0 for everything else (`engine.cpp`,
`tick`), and a dead player's game counts as ended (`State_Ended`). So "hidden" was said, and "shown" was dropped and never said again. Friends saw that player as away as well.
The jail has no part in it: after a release the server sends the whole list of who is near, the player's own attacker included, also when the marker lies
in the same cell. A test now holds that.

Live (page 05f68fe2c) and January both had it, since 1.7.0.

## Mend

The page keeps what it last told the engine and says the present state as soon as an engine is there to hear it, in every state of the game: at each
`visibilitychange`, and once a second when the two differ. This also covers a tab that was hidden before the first picture. Single player says nothing, as before.

## Proof

`tabword2940.test.ts` runs the page's own block: two of three cases red before, green after. `privatespawn.test.ts`: the list after a jump within the cell (green before too). To
play: `s2510-back-in-the-tab-after-a-death`.

## Left out on purpose

A rule "an attacker the page never got cannot hurt" would not have helped: the page had the body. What would: a page that shows its tab and has had no movement for some seconds, with a
simulator at work and people near, could ask the server again. The server must not take a page's word for more than that. Not built.
