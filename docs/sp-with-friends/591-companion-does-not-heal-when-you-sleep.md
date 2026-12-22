# 591: a companion did not heal when its player slept, travelled or sat in jail

- **Where:** `MechanicsManager::rest` (engine), `world.lua` `tickClock`, `server/src/core/m7.ts`, `actors.lua`.
- **What:** in the original game a sleep, a strider or boat trip and a jail term give health and magicka back
  to every NPC near the player, 0.1 x Endurance health an hour. That is how a companion or an escort recovers: an
  NPC does not heal by itself. Here a wounded companion stayed wounded for good. Its bar rose on the sleeper's
  screen and fell back at the next report.
- **Who:** anyone with a companion, a pack animal, a hireling or an escort, alone or in a party.
  **Severity:** medium (a long escort dies of wounds a night's sleep should have closed).
- **Reproduce:** recruit someone, let them be wounded, sleep eight hours.
- **Root cause:** the rest runs on the sleeper's own client, where every NPC is a copy. The real one is on the
  sim peer, which never rests, and nothing told it.
- **Fix (OT3-1935):** the engine counts the hours of every sleep (`MWMP::noteSleptHours`; the Wait button and
  training are none), the client says them with its rest request (`slept`), the server passes them on for a rest
  it accepted, never more than the hours skipped (`FollowersRest`), and the peer restores that player's own
  followers with the engine's own formula (`mp.sleepRestore`). Nobody else's NPCs heal: the world did not rest.
- **Proof:** `server/test/followersrest.test.ts` and the Lua runner block "a sleep heals the sleeper's followers
  on the peer" (both failed first; controls: a wait, a refused rest, nonsense hours). Needs an engine rebake, a
  server and a peer rebuild; any one missing is the old behaviour. s1842 is written and unrun.
- **Left, on purpose:** an NPC who is not your follower keeps its wounds when you sleep beside it. In the shared
  world other players are awake there.
