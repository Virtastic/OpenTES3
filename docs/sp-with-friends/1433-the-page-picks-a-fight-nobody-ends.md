# 1433: They stand there calm, and your game says "in combat" to every try to talk

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`Actors::update`, the aggression check), `mwmechanics/mechanicsmanagerimp.cpp`
  (`startCombat`), `mwclass/npc.cpp` (`Npc::activate`, sActorInCombat); new `mwmp/pagefight.hpp`.
- **What:** the page holds copies of the simulator's actors, with their AI off. Two things still put a fight on such a copy:
  1. the page's own aggression check, with the record's Fight 90, although the player's story has calmed the actor;
  2. a line's own `StartCombat Player` (Umbra), run on the copy as well as claimed at the simulator.

  A copy never carries a fight out, so it never ends one. The simulator ends only the fights it has said, and it looks whom an actor fights
  once a second: Umbra kills a new character faster than that. The fight stays on the copy, and the engine refuses the talk.
- **What the player notices:** somebody who is calm for everybody says "in combat" to them alone. Rest can be refused beside them too. Nothing
  tells them why. In 1. it came back with every loading of the copy, since the page decided it anew.
- **Who:** alone or with friends. **Severity:** high: the quest stops at that talk.
- **How it was found:** the solo quest matrix of build fa9f1157, `dialogueLock ... why "noopen"`. The page's own log was not kept, so the cause
  is read from the code and fits every row:

  | Whom | Row | What put the fight there | In the live build of 9 December? |
  |---|---|---|---|
  | Umbra | ms_umbra 50 | his line's StartCombat, then the player's death | yes, the same code |
  | Dhaunayne Aundae | va_vamphunter 10 | the page's check: it did not count the player's clan (1434) | yes, the same code |
  | Marara | va_vampmarara 40 | the same, in the middle of the talk (below) | not in this form |
  | Carecalmo | mt_db_carecalmo 50 | the page's check, record Fight 90, calmed from afar | not in this form |
  | Remasa Othril | hh_odirniran 30, 80 | the same | not in this form |
  | Milyn Faram | ht_odirniran 30, 50 | the same | not in this form |
  | Faves Andas | ht_shishi 50 | the same | not in this form |
  | Brerama Selas | hr_shishireport 30 | the same; the row itself was not played | not in this form |

  "Not in this form": that build does not calm them on the simulator (findings 620, 980), so there they simply attack.
- **Worse in the middle of a talk (Marara):** a fight that comes up on the copy of whom you are talking to is claimed at the server as the
  talk's outcome (a taunt, a line's StartCombat). The page cannot tell its own check's fight from those, so it claimed this one too. The
  server admitted it, and as she is Fight 90 it was laid on the one Marara everybody shares: from then on she really fought the player
  ("busy_combat"). With no fight of its own on the copy, the page has nothing false to claim. The server's rule is unchanged: a true claim
  about somebody calmed looks the same there (Umbra after his line), so refusing it would lose real fights.
- **All 27 the retail data calms from afar with a record Fight of 70 or more** (`content-table.json` `dialogueCalms`): the five above; at
  Odirniran and Shishi Anise Romoran, Haleneri Salor, Temis Romavel, Valyne Vedaren; in the Ministry of Truth Ervas Aradil, Fadren Dalis,
  Favas Nilem; the witches Bovkinna, Clendil, Domba, Eigma, Gnaw Tooth, Je Tee, Kar Alber, Kardryn, Oisig, Sloomalah; Brelda Quintella; four
  beasts of the Corprusarium. The quest plans have no talk with those 22 after the calm.
- **Fix:**
  - A page's copy starts no fights by itself. Single player, the simulator, and an actor that is no copy keep the engine's check. A fight the
    page had picked before the body became a copy goes when it becomes one, unless the simulator has said it since.
  - When the server grants a talk, a fight with us that is still on the copy ends first. The server refuses a talk with anybody who really fights us.
  - When the player gets up from their death, the copies' fights with them end. A friend's fight stays. The simulator says again 1.5 s later who
    still fights that player: it would have no change to report.
- **What a real fight still does:** the simulator says it (`ActorAI combat`), the copy gets it, and battle music, "enemies are near" and "in
  combat" read it there. A guard's pursuit is not touched.
- **Does he fight back?** Struck, Umbra fights on the simulator as ever. Read, not tried: such a fight, once said and ended, also cleared the copy.
- **Proof:** `server/test/pagefight1433.test.ts` (the rule compiled on the host, and its places in the engine) and the Lua runner's "finding
  1433" checks; they fail without the fix. Not seen in a browser: scenario **s2171** (Umbra) is for that.
- **Needs:** engine and peer rebuild. **Ticket:** OT3-2676.
- **What this took away:** a taunt, and a line with SetFight and no StartCombat, needed that check to end in a fight. Mended in finding 2653: asked once, at the end of the talk that raised the Fight.
