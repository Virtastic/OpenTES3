# 1906: somebody can be struck while they still look at a loading screen

- **Where:** `server/src/core/arrivalshield.ts` (new), asked by `core/busy.ts`; `play/index.html` (the screen's end), `scripts/mp/player.lua`.
- **Who:** everybody who logs in where an enemy is near, or goes through a door with one near on either side. **Severity:** high if it happens; live
  shows no death by it so far.
- **Ticket:** OT3-3126. The other half of findings 1900 to 1904. **State: a proposal, off by default, not merged. The maintainer decides.**

## What the player notices

They cannot see or move, and when the picture comes they have lost health, or lie dead. The original stops the world while it loads.

## How long

Live log of 9 to 23 December, 64 online starts, 403 doors, 16 deaths; the page's own times, nothing about how much health was lost (the page does
not report it).

| Moment | From | To | Seconds |
|---|---|---|---|
| Login | the simulator has the character's body: at once in a place somebody plays in, else about 2 to 4 s after the join | the screen goes | join to screen gone: half 2.6, one in twenty over 6.6, longest 7.5. By the code at most about 18 with a simulator that is up |
| Door | the click: the page stands still while it loads, and the body stands in the old room | the screen goes, about 0.6 s after the load | longest frame at a door, going in: half 0.2, one in twenty over 1.7, longest 8.5; going out: half 0.5, one in twenty over 4.7, longest 13.5 |
| Strider, guide, Recall, party Follow | as a door, but the page announces no load | the same | not told apart in the log |
| Respawn | the body stands up | the screen goes | out of new fights for 5 s (OT3-788); a blow on its way still lands |

None of the 16 deaths was behind a login's screen (the first one came 141 s after a join) or within 19 s of a door. Four came 6 to 17 s after walking over a cell
border outdoors, which has no screen. So live does not show it; with 64 starts that is no proof that it cannot happen.

## The shield

`[rules] arrivalShield = true` gives a character the protection a story movie gives (finding 1306: no blow, no spell, no new fight, a running one on
them ends), from the login or the door, until

- the page says its screen is gone (new: the page's `picture`, passed on as `UiBusy{busy=false, kind='loading'}`; the server of today makes nothing of
  it),
- or the player does anything: a step, a key, a blow, a word, a window,
- or 60 s after a login, 20 s after the click on a door.

## Why it is no trick

- Whoever is protected does nothing at all: the first act ends it. A page that never says it is ready gains a body that stands still for a minute.
- Not in a fight (struck or striking in the last ten seconds).
- Going offline in a fight and coming back: none for ten minutes. A reload otherwise: once in two minutes.
- Doors: none for 30 s after the last one ended, so from door to door does not work; a door that led nowhere costs a minute.
- Standing in a doorway to block it: 20 s at the most, and only by really going through one.
- Not for the downed and the dead, not on top of a revive's protection, not while the character is made.

## What it does not do

- Fleeing through a door from a fight stays as it is today: the blows of the load still land.
- Strider, guide, Recall and party Follow: not covered; the page would have to announce those loads first.
- OT3-535 decision 4 says that no NPC spares a player who is not looking. This would be the one exception to it.

## Proof

`server/test/arrivalshield1906.test.ts`: the rules above, with a clock of its own; and a whole server with a stand-in for the simulator, which hears of the login and of its end when the key is on, and nothing when it is off. Not seen in a game. The server half works alone (then it ends with the
player's first act or the time limit); the page's word needs an engine rebake (page and client Lua).
