# 270: a pet bought from Rerlas Mon vanished 15 minutes later or at logout, with what the pack rat carried

- **Where:** `server/src/core/worldstate.ts` sweepPrivateSpawnsOnly and expireFollows (OT3-278 private script spawns).
- **What:** Rerlas Mon (Mournhold, MS_BadPets) sells pets with a dialogue `PlaceAtPC`: `rat_pack_rerlas`
  (100 gold; its `packrat` script sets `companion` to 1, so its inventory is a companion share),
  `rat_rerlas` (25) and `scrib_rerlas` (20). With `[sharing] privateScriptSpawns` (default on) a human's
  script actor spawn is private to that character's world and is swept when its owner leaves or after
  `PRIVATE_SPAWN_TTL_MS` (15 min). The bought pet, and every item stored in the pack rat, was deleted.
- **Repro:** buy the pack rat, put items in it, wait 15 minutes (or log out and back in): it is gone
  (`world.private_spawn_removed` why=timeout / owner_left).
- **Who:** anyone who buys a pet, alone or with friends. **Severity:** medium (paid gold and stored items lost).
- **Root cause:** the sweep treated every private spawn as a transient (an ambusher, a summon); a follower
  bought by its owner is a companion.
- **Fix (OT3-1726):** `privateSpawnSweep()` keeps a private spawn whose follow claim names its own
  character; `expireFollows` never frees a private spawn following its owner (nobody else can see it).
- **Proof:** `server/test/privatepet.test.ts` (fails before: no export); worldstate.test.ts 53/0; tsc clean.
  Server only, no rebake. **Open for proof:** confirm on the peer that the pet's record follow (AI_F target
  player) becomes a follow claim for the buyer (companion.lua ActorAI); without one the exemption does not fire.
