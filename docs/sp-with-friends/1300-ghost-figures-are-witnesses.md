# 1300: a figure from somebody else's story sees my theft and hides my sneak sign

**Where:** crime witnesses, the sneak sign, `GetDetected` without an observer, werewolf witnesses
(`mwmechanics/mechanicsmanagerimp.cpp`, `mwmechanics/actors.cpp`).
**Who:** a thief near another player's private fight, talk or escort. **Severity:** medium.
**Ticket:** OT3-2410.

## What the player saw

A friend talks to, fights or escorts their own copy of an NPC. On my screen that copy is a pale
figure I cannot touch (`ghosts.lua`). I sneak past it and pick up a cup: the figure can see me, so the
sneak sign goes out, it can call "Thief!", and I have a bounty from someone who is not in my world.
The same figure can make me a known werewolf. On the sim peer, a stranger's private copy near my
fight can report my assault and attack me, and I cannot see who it is.

## Cause

Phases decide who meets whom. `canReportCrime` compared the witness with the **victim** only, never
with the **criminal**, and a theft from an ordinary NPC has a victim in every phase. The sneak sign,
the any-actor part of `isActorDetected` and the werewolf witness loop compared nothing. All four
already left out other players' bodies (258, 143, OT3-796), but not other players' copies of NPCs.

## Fix

`canReportCrime` takes the criminal. A witness that shares no phase with them reports nothing. The
victim is exempt, and so is the murder rule that ignores phases on purpose (OT3-451). The other three loops
skip an actor that shares no phase with the one they look at. Actors without a phase tag meet
everybody, so an ordinary room is unchanged.

## Proof

`server/test/phasewitness1300.test.ts` (failed before, passes now) checks the source shape; the engine
is not compiled in that suite. The changed files pass the syntax check in g++ and clang. **Not run in a
game.** Needs an engine rebake and a peer rebuild.
