# 298: finding 297's fight-following rule also redirected shared scripts' WRITES into one fighter's fork

- **Where:** `openmw/apps/openmw/mwscript/ref.cpp` (`phaseView`), `interpretercontext.cpp`
  (`getMemberLocals`, both overloads), the explicit `"X"->` refs.
- **What:** 297 let a shared (untagged) actor's causer-less script resolve a named object in the
  phase of the avatar it fights. That was needed for one READ (DagothUrCreature2 reading
  `"heart_akulakhan".countHits`), but `phaseView` is shared, so it also applied to member WRITES
  (`set "X".var`, the non-const `getMemberLocals`) and to every explicit `"X"->` action from such
  a script (Disable, StartCombat, AddItem...). AiCombat stays on a dead actor, so OnDeath blocks
  hit it too: a shared thug killed by A ran `set dilborn.thugDead to dilborn.thugDead + 1`
  (drathasthugscript) into A's fork copy of Dilborn when one existed. A fork copy is transient
  (dropped when the fork retires, never seen by anyone else), so the shared event was lost for
  everyone, A included once the fork was dropped.
- **Audit (retail Morrowind/Tribunal/Bloodmoon, every `X.var` across scripts):** 230 non-sound
  member references. Readers/writers fall in three classes:
  1. *shared peer actor, causer-less, in a fight* (the only class 297's new branch touches):
     reads OK to follow the fighter (dagothurcreature2 -> heart counthits; battlebot1/2 ->
     ignatius fightstart; cent_fab_attack / fab_cent_fight_die -> fab_cent_fight_watcher
     fight_state; colonyspriggan2-4 deathvar; drenslaveowners slavestatus; barassscript fightday;
     colony* NPCs toralf nordhit); WRITES must not (drathasthugscript, drathasnerusscript
     thugdead/attack, thrudscript, dilbornscript, denegorscript hessdeath, highpocketsscript
     elfdeath, alvisteriscript, bill_fg_hrelvesuu questover, colony* nordhit, jsaddhascript
     follownow, ondresneranoscript / varvursarethiscript athyn sarethi): fixed here.
  2. *forked actor's script (phase-tagged reader)*: OT3-562 own-tag rule, unchanged, right.
  3. *activator/container/item/global scripts run with a causer* (museum*, sotha levers,
     stal pipes, landdeedchest, galbedirdesk, sirilonwechest, tarenenablescript, global
     cellchecks, werechange -> global script locals): causer's copy or the original; no combat
     branch (not actors, or global locals which never fork). Unchanged, right.
- **Who:** players beside a friend who forked an NPC a shared actor's script writes to.
  **Severity:** medium (quest flags such as thugDead lost; can strand a quest for others).
- **Fix:** `phaseView(found, reader, followFight)`: only the const (read) `getMemberLocals`
  passes true; the write overload and explicit refs pass false (pre-297 behaviour for them); the
  branch also needs a living reader, so an OnDeath read-modify-write reads and writes the original.
- **Proof:** Lua runner "finding 298" (5 checks, failed first, pass now); OT3-562 and 297 checks
  updated to the new signature; syn-hooks ok (no hooks, OMW_TEST_HOOKS, __EMSCRIPTEN__). Engine +
  peer rebake. Plane OT3-1779 (audit noted on OT3-1778).
