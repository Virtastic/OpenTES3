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
- **Decided** (the maintainer, 24 December): longer, until you strike. Built in January as a number, `[rules] respawnGraceSeconds`; it is 5, as now, until the maintainer sets it to 30, which is a separate decision.
- **Decided anew** (the maintainer, 27 December, after one assassin killed the same player four times, its first blow 10 to 11 s after each respawn): a death ends the fight.
  Not a longer time: whoever fought you when you died is done with you. See "Done with you" below. `respawnGraceSeconds` stays 5, against everybody else.
- **With more than 5 seconds** it is over at once when the player
  - strikes at anybody or anything alive, hit or miss, or a harmful spell of theirs reaches somebody (`mwmp/avatarbusy.hpp`);
  - lets a creature they summoned strike. A companion's blow does not end it: whoever is attacked beside them may defend themselves;
  - takes something, from the ground, a chest, a body or a pocket. Not in the decision's words, but the way to keep a den from being emptied in peace. Looking into a chest does not end it.
- **What begins all the same**, looked at one by one: a fight a script or a line of talk orders (StartCombat), so quest fights and the Arena; a crime, and the guards; the answer to a blow; and the anger at whoever heals a friend in a fight. These do not ask for the mark.
  A person whom a script only makes angry (SetFight) waits for the end of it.
- **Duels** are fought between players and are not touched: blows land on a respawned player as before. Their own blow in one ends it.
- **As a shield:** no worse than any body. It takes the damage of what hits it, and enemies that fight a friend go on doing so.
- **An assassin** sent by a script (option 2 of the first note) still stays where they killed you.
- **A tab in the background** protects from other players and not from NPCs (OT3-535, decision 4). That is the rule, not a fault.
- **Proof of the first change:** the live log for the fault. For the change `server/test/respawngrace2430.test.ts` and the Lua runner ("finding 2430"); results on the ticket. Not played. Peer rebuild (server, simulator and its Lua).
- **Ticket:** OT3-3342.

## Done with you (`[rules] deathEndsAggro`, on by default, 27 December)

- **The rule.** Every NPC and creature that is in a fight with a player when that player dies is done with them: the killer, the others who fought them, a caster, a summoned creature.
  It begins no fight with that player by itself any more. There is no time limit. The same after a friend's revive on the spot, for whoever still fought them then.
- **It is over, for that enemy and that player,** when
  - the player attacks it: a blow, hit or miss, a harmful spell, or the first blow of what they summoned. It strikes back at once. (A companion's blow does not count, as above.)
  - a script, a line of talk, a crime or healing somebody who fights it begins a fight between them. These begin as always;
  - they have been apart for 3 seconds: another room, or outdoors farther than it is simulated (7,168 units). So a dungeon entered again fights as it did;
  - the enemy dies, or is gone. Whoever stands up in its place starts anew.
- **Everybody else is as before.** Other enemies attack after the 5 seconds. The same enemy fights friends and strangers. Whoever fights for another player (a duel) is not concerned.
  A guard comes to arrest; only the guard who killed somebody with a bounty of 5000 or more does not attack them on sight again before they have been apart.
- **What goes with the player** (a companion, a summoned creature) is left alone by that enemy too, or it would drag them back in.
- **No crime.** The first blow at an enemy who is done with the player is no assault, and if it kills, no murder: they were in a fight. This ends when the player pays their fine or serves the time,
  for then the fight over the crime is settled. An assault from before the death that nobody has paid for still counts, as it did.
- **Quest fights** (findings 693, 1378, 2250). An opponent whose script calms him when struck (Fight 0 and `OnPCHitMe`) would stand there for good; one who is done with the player answers the blow
  whatever his Fight says. Scripts that order the fight again start it again. Dagoth Ur and the others stand where they are and fight on from the first blow.
- **Who it is kept for.** The enemy by the number of the original, so it holds for a player's own copy of an NPC, made before or after the death. The player by their character, so it holds for a new body,
  and over a logout, as long as the simulator runs. A restarted simulator has forgotten it.
- **Where:** `mwmp/donewith.hpp` (the rule, no engine in it), `mwmp/puppets.cpp`, `mwmechanics/actorutil.cpp` (`noteFallen`, `doneWithSide`, `tickFallen`); noted in `AiCombat::execute`, `Threat::chooseTarget` and
  `mp.avatarFell` (`avatars.lua`, `downedRevive`); asked in `Actors::update`, `updateCrimePursuit`, `actorAttacked`, `canCommitCrimeAgainst` and `forkFirstBlow`.
  The simulator's log says "aggro over" and "aggro again", with the actor and the player.
- **Way back:** `deathEndsAggro = false` and a restart of the simulator.
- **Proof:** `server/test/deathendsaggro.test.ts`, `friendlymatrix.test.ts`, the Lua runner ("finding 2430"). `s2374`, part 243002, plays it: unrun. Peer rebuild (server, simulator and its Lua); the page is not touched.
