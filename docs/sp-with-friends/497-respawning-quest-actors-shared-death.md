# 497: one player's kill took a respawning quest actor from everybody

- **Where:** `openmw/files/data/scripts/mp/forkrule.lua` (the rule), server `src/core/content-table.ts`
  (`storyActors`), `tools/quest-items.mjs`, `src/phase/respawndead.ts`.
- **What:** a player's blow on a peaceful content actor forks it into the attacker's own world, except when the
  actor carries the Respawn flag: then it is an ordinary hit in the shared world. Seven retail actors that speak
  a journal stage are peaceful, stand once in the world and carry that flag:

  | actor | quest |
  |---|---|
  | `dremora_ttmg` | TT_MaarGan (30 needs him alive to be taunted; the taunt starts the fight he dies in) |
  | `dremora_ttpc` | TT_PuzzleCanal 50 |
  | `atronach_flame_ttmk`, `atronach_frost_ttmk`, `atronach_storm_ttmk` | TT_MountKand 25, 50, 75 |
  | `ancestor_ghost_vabdas` | IL_WidowLand |
  | `din` | MV_MonsterDisease |

  One player's kill left a shared corpse for 72 game hours (2.4 real hours at timescale 30), 12 at the soonest in
  a busy cell. In TT_MaarGan every pilgrim does exactly that to the next one.
- **Reproduce:** `server/test/phasefork.test.ts` "finding 497 wired".
- **Who:** everybody on those quests, more the busier the server is. **Severity:** high with many players.
- **Fix:** the content table generator writes the list (`respawnQuestActors`), and the server names them to the
  peer as story actors: a blow on one forks whatever its Respawn flag says. A `dead` fact lasts for good, but
  vanilla stands these actors up again, so the killer's record keeps when that is due (72 game hours) and the
  fact goes on the first pass after it with that character not there.
- **Proof:** both tests failed first (no list, no fork licence). On the retail data the list is exactly the seven
  above and no other table row changes. The Lua runner holds the peer's half of the rule. Not yet seen on a real
  peer. Needs the tables and the server rebuilt (peer image), no engine rebake. OT3-1878.
- **Not covered:** `ordinator_high fane` (B8_MeetVivec 25) carries the flag too but stands four times as a guard,
  so his death stays shared.
