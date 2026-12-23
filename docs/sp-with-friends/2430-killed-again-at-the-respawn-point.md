# 2430: an enemy that killed you beside the respawn point stands there, healed, and kills you again

- **Where:** the respawn on the simulator, `openmw/files/data/scripts/mp/avatars.lua` (`RESPAWN_GRACE_S`, `sweepFoes`), and the place chosen in
  `server/src/plugins/builtin/respawn.ts`.
- **What:** at a respawn every enemy ends its fight with you and starts no new one for 5 seconds (OT3-788). It is not sent away. If you fell close to
  the respawn point, it stands near you when you come back, and after the 5 seconds it attacks on sight. A fight that has ended heals the enemy
  (by decision, `resetHeal`), so what you had struck off it is gone.
- **Live, 2026-12-18, Fort Frostmoth, one player:** eight deaths that day. Seven fell between 18:20 and 18:43 UTC: two to wolves, one to a bear, then four
  to the same Dark Brotherhood assassin.

| respawn | the assassin has the player as its target again | death |
|---|---|---|
| (first meeting, 18:31:04) | - | 18:31:24 |
| 18:32:24 | after 6 s | 18:33:06 |
| 18:34:06 | after 6 s; the fight broke off, and was taken up again at 18:40:30 | 18:40:58 |
| 18:41:59 | after 13 s; the player's tab was in the background from 18:42:15 on | 18:42:48 |
| 18:43:49 | after 18 s | none: the player went into the fort |

- Each death costs 60 seconds of waiting. The assassin was healed at three of the four.
- **In the original game** a death loads a save, so nobody comes back in front of the killer.
- **Who:** anybody killed near a town's temple or the respawn point by something that stays: an assassin above all, who comes to where you sleep.
  **Severity:** medium. Nothing is lost, and the way out is to run indoors.
- **Not mended.** The release has the same 5 seconds. How long a player is left alone is a rule of the game, so it is the maintainer's to decide:
  1. **Longer, until you strike:** 30 seconds instead of 5, ended by the player's own first blow. Time to walk away or indoors. Recommended, for January.
  2. An assassin sent by a script leaves when it has killed you, and comes again another night.
  3. Leave it.
- Option 1 is in the simulator's Lua and needs a new simulator image. It was not built two days before the release: it touches every respawn.
- **A tab in the background** protects from other players and not from NPCs (OT3-535, decision 4). That is the rule, not a fault.
- **Proof:** the live log, read as fixed words and times. That the 5 seconds are the same on the tip: by reading. No test, not played.
- **Ticket:** OT3-3342.
