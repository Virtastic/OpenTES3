# 1466: somebody a script had just brought in could be killed on your screen alone

- **Where:** `openmw/files/data-mw/scripts/omw/combat/local.lua` (and its copy in `fsroot/resources/vfs-mw`), `mwmp/luabindings.cpp` (`mp.isPuppet`), `server/src/core/worldstate.ts` (the health bars).
- **Who:** whoever strikes an NPC in the second after a script has made them appear, with a blow that kills. **Severity:** high for whoever it hits: the quest stops. It is rare.
- **Ticket:** OT3-2741.

## What the player sees

Cimber Valerius, one of the two assassins of `CO_12`, lies dead before you. The quest does not know it: `ColonyAssassin` waits for
`GetDeadCount "Cimber Valerius" == 1`, which never comes. For everybody else, and for the simulator, he is alive.

## How it was seen

The quest runner on 1152f3dc (`solo/co_12.json`, first try): `mpTestHit: cimber valerius ... puppeted=false`, then for 28 s `dead: true, hp: 0,
puppet: true`, no count, and 12 blows without a victim.

## Cause

A weapon blow is an event that the game's own `local.lua` turns into damage. On a page only `puppet.lua` stops it, and that script comes onto
a body with the simulator's first pose of it, or with the sweep once a second. Between a script's `Enable` and that moment the page did the damage itself.
The engine knew better: since OT3-1478 a hidden actor is in the puppet registry before it appears, and magic asks that registry. Only the
weapon did not.

Nothing put it right afterwards. A body is stood up again after a death the server has told, or when its holder's copy swings a weapon; neither happened.

## Fix

- `local.lua` asks `mp.isPuppet` first and does nothing to a body the simulator rules. The player's real blow is struck on the simulator anyway.
- **The health bar after a kill** (found with the test for this): after finding 1482 the killer's page is no longer told that the simulator's copy
  stands up again, but it was still sent that copy's health. In the first 1.5 s that only fills the bar of the dead one; later it would have stood
  him up. It is not sent to whoever killed him.

## Not covered

An NPC who stands there from the start is not in the registry before `puppet.lua` is on them. That happens when the cell is handed over, or with the
first pose, so the gap is about one round trip after you come in. Not seen in any run; not changed.

## The three deaths of Raven Rock and Ano Vando (1152f3dc, script classes off)

| Plan | Verdict |
|---|---|
| `co_12`, Cimber Valerius never counted | this finding |
| `co_12` 100 not set after Capiton Popillius | the runner, by the log: the script gave its orders 16 s after he had died and 0.07 s before the try ended. It sleeps while a window is open, and Falco greets by force whoever is more than 512 away. Which window was open then is not in the log |
| `co_12a` 40 not set after Falco Galenus | the runner: 40 is for a Falco who is poisoned and blind at once (the arrow and the scroll from the tower), in the original too |
| `va_vamphunter` 60 not set after Ano Vando | the plan: at night 60 is out of reach in the original too. 70 by day needs finding 1482, which 1152f3dc does not have |

## Proof

**The class.** 83 people in retail are brought in by a script or a line, and a stage hangs on their death (`OnDeath`, `GetDeadCount`, or a line's Dead
condition). 82 of them are in the scanner's tables (102 bodies in 53 cells). Each was brought in and killed by a lone player on the real server with its own row,
once, by hand: all 102 gave the page one death and the count, no revive, no health bar, no hiding. `Skaal_hunter` is placed by a script while it runs: not played here.
24 more came up in the search and do not belong to it: 21 stand there from the start and are only taken away, and three (`BM_werewolf_ritual`, the two
`wolfender_f`) are placed nowhere in the game. No stage hangs on an `OnMurder` of anybody in the class.

`server/test/broughtdeath1466.test.ts`: the real server with the retail rows of Ano Vando and Cimber Valerius. Lua runner, "finding 1466": the game's own two
combat scripts; three checks failed before the fix. Not run in a browser. Needs the engine and the server.
