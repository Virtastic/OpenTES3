# 400: A burst of combat noise behind the loading screen on every join

- **Ticket:** OT3-1791 (child of OT3-1063). **Severity:** high (every returning player, every join). **Status:** fixed, unbaked (engine rebake: client Lua).
- **Where:** the join of a returning character (play/index.html boot args, worldimp.cpp `startNewGame`, scripts/mp/global.lua restore).
- **What players saw:** on loading in, people yelling, being attacked, combat sounds; then quiet, and the game loads in fine.
- **How to reproduce:** join with any saved character whose spot is not cell 0,0. Listen during the held loading screen.
- **Who is affected:** every returning character (not a new character: chargen starts in the prison ship).

## Root cause

A returning character boots with `--skip-menu` and no `--start` (exteriors cannot be named on the
command line, backlog 406). The engine stands the player at the default start, the middle of
exterior cell 0,0, until the server's record teleports them home (restoreTick, restorePositionTick:
after the engine boots, connects, joins, and waits up to 8 s for the record's net records). The
server has the player at the saved spot, so no peer holds cell 0,0 and this client runs its actors'
AI: hostiles attack the player, NPCs join, shout, flinch and die. index.html's `__omwAwaitRestore`
keeps an HTML overlay up over all of it, which hides it but cannot silence it, and its `pause:on`
has been a no-op since a real pause was shown to stop chargen's mwscripts (player.lua). Once the
teleport lands the 0,0 cells unload: silence.

## Fix

`scripts/mp/bootquiet.lua` (decision + apply), `global.lua` `bootQuietTick` (every frame, outside
the Joined block), `companion.lua` `MP_BootQuiet` (on every NPC and creature: `self:enableAI`).
While the player stands in cell 0,0 before the restore, every active actor that is not a puppet
has its AI off. It is let go when the player leaves 0,0 (the teleport home), when a record is
applied in place (saved in 0,0), when the session joined with no record for 3 s, or after 30 s.
Never on the sim peer, never in chargen, never again once released (a reconnect is live play).
Live events of the real world are untouched.

## Proof

Lua runner: "finding 400" block (17 checks: the hold's life cycle, the deadline, peer and chargen
exemptions, apply once per actor, puppets untouched, release restores AI, the wiring). Needs an
engine rebake; no peer rebuild. Not yet heard in a browser.
