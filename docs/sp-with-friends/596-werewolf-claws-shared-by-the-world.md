# 596: Hircine's gift of stronger claws went to every werewolf, and its owner's logout left every claw harmless

| | |
|---|---|
| Area | werewolves, Bloodmoon main quest, per-character globals, combat on the sim peer |
| Severity | high: with script classes off (live), after one dreamer logs out no werewolf in the world, player or NPC, can hurt anyone with its claws until the peer restarts |
| Who | every werewolf in the world once one player has had Hircine's first dream |
| Ticket | OT3-2040 |

**Where.** `werechangescript` (Bloodmoon.esm), `server/src/core/quests.ts globalVar` and `onCharacterLeft`,
`openmw/apps/openmw/mwmechanics/combat.cpp getHandToHandDamage`.

**What.** The engine multiplies a werewolf's blow by the global `WerewolfClawMult`: 25 in the game's data, 35 after
the player's first dream of Hircine (`BM_Ceremony2` 100). It is the only reward of that dream. In single player the
global belongs to the one player.

Here the blow is rolled on the sim peer, with the peer's own copy of the global:

- **Script classes off (live).** The server relayed the dreamer's 35 to the peer. Every werewolf then struck 40 %
  harder, for everyone. When the dreamer left the world the server put the peer's copy back to "neutral", which it
  takes to be 0. For this global that is not the game's value: 0 times the blow is no damage at all.
- **Script classes on.** The value was never sent to the peer, so the gift did nothing.

**How to reproduce.** Player A sleeps as a werewolf to the end of the first dream, then logs out. Player B, a
werewolf, claws any NPC: it loses no health. s1845 plays this with the global set by hook.

**Root cause.** `WerewolfClawMult` was treated as an ordinary story global. It is the state of one body, like
`PCKnownWerewolf` (OT3-348), and the peer has many bodies and one global. The reset covers the globals that quest
scripts write. Of the 9 globals whose value in the game's data is not 0, only this one is written by a script, so the
reset to 0 stays right for the others it covers.

**Fix.** The global joins the character's own ones: kept on the character, given back at the next login, never
written to the peer's copy, which stays at the game's 25. The peer learns it for that avatar: `AvatarState.claw` at
join and `AvatarClaws` on a change, bounded to 0..35 because the client says it. `getHandToHandDamage` uses the value
of the avatar that strikes. A werewolf NPC that strikes an avatar uses that avatar's value, because in single player
the hounds of the Hunt also hit a dreamer with 35.

**Proof.** `peerglobals.test.ts` ("the claws Hircine gives are the dreamer's"): failed before (the peer was sent the
global), passes after. Four source checks in the Lua runner cover the engine's half; the syntax gate is clean.
Scenario s1845 is written and unrun. The severity is from reading the code and from that test, not from a running
game, and the live log of the last nine days shows no werewolf.

Needs an engine rebake (client Lua and C++), a peer rebuild and a server rebuild. With only the server rebuilt the
claws work at 25 for everyone and the gift waits for the peer.
