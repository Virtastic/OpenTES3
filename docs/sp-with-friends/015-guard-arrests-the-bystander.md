# 015: A guard chasing one player arrests their friend: "You violated the law", then jail or resist

| | |
|---|---|
| Category | crime and witnesses; dialogue; multiplayer state leaking between characters |
| Severity | high: an innocent player is greeted as a criminal and offered only "go to jail" (a day in prison, skills lost) or "resist" (a real assault, a real bounty and a fight); it lasts until the criminal pays, so one who logs off with a bounty leaves the guard arresting everyone who talks to it |
| Who | every party where one player commits a crime; every player who talks to a guard another player is wanted by |
| Status | fixed, unbaked: d8385e390 (branch ot3-fan-sp1063e), engine rebake (C++ and client Lua) and peer image (holder Lua, C++, server) |
| Ticket | OT3-1063 (the crime and witnesses hunt) |

## Where

- The retail guard greetings (Greeting 0, class Guard) that arrest: "You violated the law, %PCName. Pay the court
  %PCCrimeLevel gold..." and "Since you don't have the %PCCrimeLevel gold to pay the court...", plus the vampire
  and werewolf variants and "You can't be in here". Their only crime condition is the filter **Alarmed = 1** on the
  guard. Read from the retail ESMs: 8 in Morrowind.esm, 8 in Tribunal.esm, 4 in Bloodmoon.esm.
- `mwdialogue/filter.cpp` `Function_Alarmed`: `CreatureStats::isAlarmed()` of the talker's copy of the guard.
- `mwmp/luabindings.cpp` `combatMemory` / `setCombatMemory` (OT3-505): the holder's flags (friendly hits,
  attacked, alarmed) are relayed on the `ActorDisposition` beat as `cm` and written onto every client's copy.
- `mwmechanics/actors.cpp` `updateCrimePursuit` and `mechanicsmanagerimp.cpp` `reportCrime`: on the peer, a guard
  goes Alarmed for ANY wanted avatar it sees, or any avatar's crime it witnesses. The flag clears only when the last
  of those crimes is paid (`hasWitnessCrimes`).

## What

In vanilla, Alarmed is about the one player: only their crime sets it, and their fine clears it. Here:

1. A has a bounty (a theft, an assault, or a big bounty a guard spots). A guard on the peer pursues A and goes
   Alarmed.
2. B, wanted for nothing, talks to that guard, perhaps the one walking past B toward A.
3. B's copy of the guard reads Alarmed = 1, so B gets "You violated the law, %PCName. Since you don't have the 0 gold
   to pay the court...". The choice leaves B only "go to jail" or "resist arrest".
4. The flag stays until A pays. A who logs off wanted leaves the guard alarmed for everyone, indefinitely.

## How to reproduce

Two players beside a guard. A gets a bounty above iCrimeThreshold (s126's `bounty:6000` hook does it), and the guard
pursues A. B talks to the guard and gets the arrest greeting.

## Root cause

OT3-505 made the holder's combat memory reach the talker's client, because otherwise the filters never matched. That
was right for FriendHit and Attacked: vanilla sets both for any attacker. But Alarmed is about one person, and the
peer keeps one flag per NPC. The per-character crime book already existed on the peer (OT3-504 crime #9,
`noteWitnessCrime`); the relay simply did not use it.

## Fix

- Engine: `MWMP::witnessCrimeCharacters(witness)` lists the characters whose unpaid crimes the witness remembers.
  `mp.combatMemory` adds `alp`, their player ids, for the avatars in the world.
- Holder Lua (actors.lua `combatMemory`): `alp` also takes the crimes that clients judged and claimed to the holder,
  under crime-law F4: a witness's crime fight (`crimeWitnesses`) and a guard's arrest chase (`crimePursuers`, new).
  Both are forgotten on that player's `CrimeCleared`. The beat's fingerprint includes `alp`, so a change is sent.
- Client (`applyCombatMemory`): Alarmed is set on our copy only when our own id is in `alp`. A holder without `alp`
  (an older one) keeps the shared flag.
- Server: `alp` is bounded (positive integers, at most 32) and relayed with the other `cm` fields.
  PROTOCOL.md documents it.

Also fixed: a client-judged theft's chase claimed no crime on the holder. So the beat that the guard's new Pursue
package triggered carried al = false, and it could clear the alarm the thief's own engine had set. The arrest then
opened on a plain greeting.

## Proof

- Lua runner 3878/0, with a new block. The holder's `alp` comes from the engine book plus the claims, each player
  once, and its fingerprint changes. A paid fine forgets the chase. A bystander's copy is not alarmed, the wanted
  player's is, an empty list means nobody, and an older holder keeps the flag. The wiring is checked in actors.lua
  and luabindings.cpp. The old actors.lua fails the block.
- `server/test/worldstate.test.ts` (OT3-505 case): `alp` is relayed and bounded.
- The C++ was not compiled in this lane (no docker). The coordinator's bake is its first full compile.
- **To prove in a run:** s126 with a second, innocent client beside the guard. B's greeting must not be an arrest,
  A's must be. Written in 28dd573f7 (branch ot3-fan-sp1063f), not run yet: the coordinator runs it after the next
  bake. A is offered the arrest (choices 2 and 3). B greets the same guard while A's arrest window is still open, and
  must get none of the 13 retail Greeting 0 Guard INFOs filtered on Alarmed, no jail-or-resist choice and no bounty.

## Not changed

- Attacked and FriendHit stay shared: vanilla sets them for any attacker, not only the player. For example, "Go away!
  Leave me alone!" after anyone hit the NPC is vanilla behaviour.
