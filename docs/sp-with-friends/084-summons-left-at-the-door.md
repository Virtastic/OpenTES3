# 084: A player's summons stayed at the door when the player went through it

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`MP_PlayerCellChange` on the peer: the door carry,
  `carryFollowers`), `openmw/files/data/scripts/mp/actors.lua` (new `actors.summonsOf`).
- **What vanilla assumes:** one player. `ActionTeleport` for the player gathers `getActorsFollowing`, and a
  summon's AiFollow on its summoner puts it in that list: a Scamp or an Atronach comes through the door with you
  (within 800 units; Recall and the Interventions leave it, `teleportFollowers` false).
- **What happened in multiplayer:** the summon lives on the sim peer, summoned by the player's avatar, which the
  engine sees as an NPC. The peer moves the avatar through a door with a Lua teleport, which carries nobody;
  global.lua carried the recruited followers (`actors.followersOf`) but not summons. The owner arrived inside
  alone (their own client spawns no local summon while a peer holds the cell), and everyone outside saw the
  summon standing at the door until it expired. Alone or with friends, every summoner hit it.
- **How to reproduce:** cast Summon Scamp outside a house, walk in: no scamp inside; outside, the scamp stands at
  the door.
- **Severity:** medium (every conjurer, every door, a core combat tool lost on every cell change).
- **Fix (unbaked; OT3-1527):** `actors.summonsOf(avatar)` lists the creatures in the avatar's cell the engine
  noted it summoning (`mp.summonerOf`); global.lua gathers them before the avatar moves and carries them in the
  same door carry, within FOLLOW_RANGE, fighting or not (vanilla's `includeHostiles` for the player). Recall and
  the Interventions still leave them (finding 025's `alone` rule). The carried summon's crossing is reported by
  the existing `ActorCellChange` path for net actors.
- **Proof:** Lua runner "OT3-1063 finding 084" (summonsOf picks only the avatar's own summon, nothing on a player
  client; global.lua gathers before the move). The harness proof is s1482 (`s1482-summon-through-door.mjs`: Summon Scamp,
  door, the scamp inside with the owner and gone from the door for a friend outside), not run.
- **Needs:** an engine rebake and a peer (tier2) rebuild (the peer runs the same global.lua).
