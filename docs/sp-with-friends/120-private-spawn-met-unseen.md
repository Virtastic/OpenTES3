# 120: a private script spawn was met on the sim peer by friends who were never shown it

| | |
|---|---|
| Ticket | OT3-1584 (child of OT3-1063) |
| Where | server/src/core/worldstate.ts (private ask, `reconcileOwnTags`, `AvatarOwn`); openmw/files/data/scripts/mp/global.lua (`applyAvatarPhase`, `MP_AvatarOwn`) |
| Who | friends together where a client-run script places an actor: the Dome of Serlyn fabricant machine (sotha_machine1), sleeper ambushes, PlaceAtPC quest NPCs (Lucan Ostorius, Ranes Ienith, Karrod's guard, the dwarven ghost, ...) |
| Severity | medium (invisible attackers; a party follower's spawn shown to nobody) |
| Status | fixed, unbaked (server + peer Lua: engine rebake for the peer's Lua, peer rebuild) |

## What

Pass 47 asked whether the fabricant machine's fabricants are doubled with two friends present.
sotha_machine1 is client class, so each friend's engine runs it and `PlaceItemCell`s
`fabricant_machine_1` on its own timer. Each engine asks the server for the actor
(ObjectSpawnRequest actor). Under `[sharing] privateScriptSpawns` (default on) the ask becomes a
private QuestSpawn: one per character, shown only to the players who see that character's world.
So the bodies are not doubled on anyone's screen: each friend sees their own machine's fabricants,
as in single player.

The fault was on the sim peer. The spawn was tagged with the owner's *phase key*. That key is shared
by every character with the same facts, and in an unphased cell such as the Dome it is no tag at
all, which meets everything (mwmp/phases.hpp). So a friend's avatar fought, and was hit by,
fabricants their client never built. Combat, AI and threat are phase-filtered, so those were the
only bodies they could meet.

Second fault: a party follower (OT3-273) sees the anchor's world, but their private ask was owned
by their own character. The audience filter (`viewerOf(p) === owner`) then matched nobody, so the
spawn was invisible to everyone, the follower included, while it still stood on the peer.

## How to reproduce (before the fix)

Two friends in the Dome of Serlyn. Wait for the machine: A is attacked by B's fabricant, which only B
sees, and the reverse. Or: B follows A in a party and sleeps into an ambush. The assassin is on the
peer, but neither client is shown it.

## Fix

- The private spawn belongs to the world the asker sees (`viewerOf`): the follower's goes to the
  anchor's world, and the dedupe key uses the same world.
- The QuestSpawn tag is `own:<world>`, not the phase key.
- `reconcileOwnTags` sends `AvatarOwn {id, own}` to the sim peer(s). It runs on every 2 s peer
  pass and when a spawn is named, and it resends everything when a peer (re)joins. Each human whose
  world (in their cell) has a live private spawn gets that world's key; the rest get ''.
- The peer tags the avatar with `{phase, own}`, so only that world's avatars meet the spawn.
- Bits are used only while a world has a private spawn, so the 64-bit budget is not spent per player.
- Accepted limit: a private spawn no longer meets refs tagged only with the owner's phase (an
  overlay NPC). Before, it met them and every avatar too.

## Proof

- `server/test/privatespawn.test.ts`, "finding 120": the two asks carry distinct `own:` keys; naming
  A's spawn tags only A's avatar, and naming B's tags only B's. It fails on the old code.
- The Lua runner checks `applyAvatarPhase` and `MP_AvatarOwn`.
- No scenario has been run (it needs a rebake).

## Audit: every client/both-class script that places objects (retail, 70 sites)

- **Actors** (CREA/NPC_/LEVC: fabricants, Lucan Ostorius, Ranes Ienith, Drarel Andus, Karrod's guard,
  the dwarven ghost, ...): every one goes through the private path above. One per world, so no
  doubling, and the peer side is covered by this fix.
- **Activators** (trapProjectile from Old Mournhold's projectileMine, the bm_wereeffect* visuals,
  sprigganup): never reported. `onItemActive` fires only for items, so each placement stays on its
  own engine, as in single player.
  - The projectile mine homes on each engine's own player, so it is not doubled.
- **Items** (the four effect rings, CLOT): reported and shown to all. Their world-class scripts
  disable and SetDelete them at once (finding 115). Worst case is a doubled one-off visual when two
  friends trigger the same ring scene. Cosmetic, left as is.
