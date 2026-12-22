# 189: one character's story script raising Fight (SetFight 90/100) on a shared actor makes it hostile to every player

- **Where:** client-class scripts that read a story global and run `SetFight 90|100` on an actor that is not that
  character's fork. Server: `core/scriptorders.ts` (`aisetting` `set`). Finding 188's private view
  (`worldstate.ts privateAiOrder`) covers only a value BELOW the shared one. A raise is still forwarded to the shared
  actor. Peer: `mwmechanics/combat.cpp isAggressive` attacks any avatar once the fight term reaches 100.
- **What:** with `[sharing] scriptClasses` on, one character's raise reaches the shared actor, and the peer's actor
  then attacks every avatar it sees. In vanilla only the causer's world has a hostile NPC. Examples from the retail
  scan (pass 139):
  1. `vivecArenaScript` (on `common_ring_01_arena`, shared): MG_Guildmaster 50 / B5_VenimHort 30 / HR_Archmaster 50 /
     IL_Grandmaster 10 / HH_BeroSupport 50 send `PositionCell` to the Arena Pit, then `SetFight 100`, then
     `StartCombat Player`, on Trebonius Artorius, Bolvyn Venim, Varus Vatinius or Garding. StartCombat forks the
     actor for the challenger (OT3-358). The SetFight comes first, so unless the PositionCell has already made a
     variant (variantRoute), the raise lands on the SHARED original. Trebonius in the Mages Guild would then attack
     every avatar in the hall. Unverified: is there a variant at the moment of the SetFight?
  2. `Vampire_Aundae/Berne/Quarra` at VA_VampHunter 110 (`setFight 100`), on shared clan members (Aleri Duro,
     Estalenya, Silasson, Ano Dran, Nush, Pustula Baenius). OT3-1454 already spares avatars of the clan. A non-member
     is attacked at the record's Fight 90 anyway, so the extra harm is small.
- **Who:** friends who share a cell with a shared actor while another character's story raises its Fight.
- **Severity:** low to medium (an unprovoked attack on a friend; the arena case is the worst). Live today:
  scriptClasses is off (184), so these orders are dropped.
- **Root cause:** an absolute AI-setting order meant as "this NPC turns on ME" is applied to the shared actor. 188
  handled the calming direction. The raise cannot simply be made private: the peer's actor decides who it attacks,
  so a client-only view would not make it attack the causer.
- **Fix direction (needs a decision):** (a) drop a story script's Fight raise on a shared (unforked) actor when the
  same script also sends `StartCombat Player`: the per-player combat order (fork, OT3-358) carries the hostility.
  Most retail raises are paired this way. (b) For a raise with no StartCombat (vampire_* 110, mertaScript,
  artoriaScript), keep the raise per criminal through the OT3-504 per-avatar hostility on the peer (engine change).
  (c) Order the arena's SetFight after its StartCombat's fork (queue a raise on a phase-relevant actor until the
  fork decision), so it routes to the copy.
- **Status:** fixed (OT3-1675), option (a) by the coordinator. `content-table.ts combatScripts` (client-run scripts
  whose `analysis.refWrites` has `startcombat`: vivecArenaScript, artoriaScript) and `worldstate.ts privateAiOrder`
  drop a Fight raise (>= 70, above the shared value) from such a script on a shared, unforked actor (logged
  `world.script_order` with `private: fight`); a variant-routed order is untouched. Raises from scripts with no
  StartCombat (Vampire_* at VA_VampHunter 110, mertaScript) stay the shared order: accepted, the clans are hostile
  by default. No table change. Proof: `scriptorders.test.ts` "finding 189" fails before, passes after; scenario
  s1597 (unrun). Server only, no rebake.
