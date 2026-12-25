# 536: a friend who arrives during a fight is not told there is one

- **Where:** any NPC or creature already fighting when another player comes into sight of it: on foot, through a door, or by logging in.
- **What:** on the newcomer's screen the enemy swings, but their game does not know it is in a fight. No battle music plays for them until the enemy changes target.
- **Who is affected:** the friend who arrives second.
- **Severity:** low. Health, equipment and blows are shown correctly; nothing is lost.
- **Ticket:** OT3-2012

## Root cause

The sim peer reports who an actor fights (`ActorAI`, `combat=`) when its foe changes (`companion.lua` `reportedCombat`, `actors.lua` `noteCombat`), and never again. A client puts a Combat package on its copy when it hears that, and the battle music reads the package (`scripts/omw/music/actor.lua`). `catchUpCell`, which runs when a player enters a cell, sends the equipment, the disposition and the visible magic again, but not the fight.

## Fix

- The peer keeps the fights it holds. When a player enters a cell, each fight in that cell, or in a neighbouring exterior cell, is said once more after 1.5 s, marked `again`. The delay lets the newcomer's copy become a puppet first: before that, their own engine would run the fight.
- On a client, `again` goes to the actor's own script, which adds the package only if that fight is not on it already. Players who saw the fight start get no second package and no second shout.
- A private copy's fight goes the same way, to its own phase only.

## Proof

- Lua runner, on the real `actors.lua` and `companion.lua`: the fight is said again once for a newcomer in the cell or the next one, not for someone out of sight, and not when it is over; a copy that has the fight is left alone.
- **Not run in the game.** Found by reading the code, not from a player's report.
- Needs a peer rebuild (the peer says it) and an engine rebake (the client understands `again`). They must ship together: an older client would stack a second package.
