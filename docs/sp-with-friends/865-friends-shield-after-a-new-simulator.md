# 865. What others put on a player was gone from their body after the simulator restarted

- **Where:** `server/src/core/playerstate.ts` (`handleAvatarEffectsBatch`); on the sim peer
  `openmw/files/data/scripts/mp/global.lua` (`MP_AvatarActiveSpells`, `activesReplayTick`).
- **Who is affected:** a player under a spell of somebody else when the simulator starts again (a crash, a kill for
  memory). With several simulators (off today): at every border.
- **Severity:** medium.
- **Ticket:** OT3-2230.

## What a player sees

A friend has put Shield, Fortify or Water Breathing on you, or an enemy Drain or Paralyze. The simulator restarts. The icon runs on,
but the body in the fight no longer has the effect: blows land as if there were no Shield, you drown with Water
Breathing on the screen.

## Cause

Such an effect runs on the player's body on the simulator. The server passed it on to that player's screen and kept
nothing, so a new simulator was not told. The player's own spells are known and were sent again. Two more, on the
simulator:

- an effect heard before the body was built was dropped;
- one heard while the body stood in a cell not loaded there waited in the engine's queue. It began at full length when
  the player arrived, even if it had ended long before, since a waiting spell is not in the list it is removed from.
  This needs several simulators.

## Fix

The server keeps what others put on a player, since when, and which simulators have it. One that starts to drive the
player's body is told, with the time each effect has run; its end is told to all of them. The simulator remembers
what each player is under and puts it on the body once it runs that body.

**Later (OT3-2347):** putting the effects on a body again gives each one a new instance in the engine, and the simulator
told the owner that the old one was over. So a friend's Shield given back after a restart ended early on the player's
screen once they drank or cast something while their body waited for a room to load. An effect is reported as over only
when none of that spell is left on the body.

## Proof

- `server/test/worldeffects.test.ts`: a restart, and a border between two simulators. Both failed before the fix.
- Lua runner "finding 865", with the real global.lua: an effect for a missing and for a waiting body, and one that
  ended meanwhile. It failed before the fix.
- Lua runner "OT3-2347": four doors, four false reports before that fix, none after; a real end is still told once.
- Not run with a real simulator. **s2015** is the play: a friend's Shield, the simulator is killed, and the new
  engine must list the Shield on the body with the time it had left.

Needs the peer image (server and peer Lua).
