# 983: every NPC a vampire speaks to runs from any fight afterwards, for everybody

| | |
|---|---|
| Area | vampires, wanted players, dialogue, combat on the sim peer |
| Severity | medium: one vampire on a walk through a town leaves guards and townspeople who defend nobody |
| Who | everybody in the places a vampire, or a player with a bounty of 1000 or more, has talked in |
| Ticket | OT3-2155 |

**Where.** `server/src/core/worldstate.ts` (ActorDisposition from a talker), `openmw/files/data/scripts/mp/actors.lua`,
`openmw/apps/openmw/mwmechanics/aicombataction.cpp vanillaRateFlee`.

**What.** "No! A vampire! Get away, you foul creature!", "Get away from me, vampire!" and "The notorious outlaw.... Let
me outta here." end with `ModFlee 100`. At Flee 100 an NPC always runs in a fight. In single player that is about the
only player there is. Here the value went to the shared NPC.

**How to reproduce.** Be a vampire, speak to an NPC below level 10 (from level 10 up they answer "I don't fear you, vampire"
and lose no courage; most guards are above it). A friend who is not a vampire is attacked beside that NPC, or attacks them:
the NPC runs. s2102 plays it (not run yet).

**Root cause.** What a conversation does to an NPC's Fight and Alarm is kept between the two when it is a raise (OT3-278,
dialogue F7). Flee was left out, so a raise was relayed to the sim peer and to every screen. The peer keeps changed AI
values across a restart (finding 625).

**Fix.** A raised Flee is between the two as well. The server tells the peer who raised it, the engine files it under
that character beside what the NPC thinks of them (finding 564), and the NPC weighs it when the one he fights is that
character's avatar. A lowered Flee (a taunt) is shared as before. After a restart of the peer it is gone until the two
speak again. NPCs who already have Flee 100 in the live world's saved state are not repaired.

**Proof.** worldstate.test.ts "finding 983" failed before and passes after; three checks in the Lua runner; the C++ syntax
gate is clean. Not run in the engine.

Needs a peer rebuild (server, client Lua and C++ in the peer image). The browser needs nothing.
