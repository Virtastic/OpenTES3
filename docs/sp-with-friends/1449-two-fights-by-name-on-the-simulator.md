# 1449: two fights by name on the simulator (one mended, one open)

- **Status:** low, read in the code only. The second (Nchurdamz) mended in January, not played; the first (Saprius) open. OT3-2697.
- **Who:** the second and later players at Saprius Entius (Imperial Legion, IL_ProtectEntius 40); whoever takes Larienna Macrina into Nchurdamz
  (Fighters Guild) while another player stands at its door. **Severity:** low: neither quest is blocked. The second gets a little easier; whether the
  first does is doubtful (below).
- **What a player would notice:**
  1. Saprius's greeting brings two Ordinators. In the original both go for him. The first player on the server sees that; for the next ones only the first
     Ordinator is set on him (Saprius attacks him). The second probably goes for the player: both attack on sight (Fight 100). So the fight may be harder
     for them, not easier.
  2. The centurions of Nchurdamz go for the player, but not for Larienna.
- **Root cause:**
  1. `sapriusAttack` is a world script (script classes on): it runs on the simulator, on the one body all players share, and its `state` ends at -1 after the
     first attack. The Ordinators are shown to each character by their own fact, but the script does not start again for the next one.
  2. The name in `GetDetected "x"`, `GetLOS "x"` and `StartCombat "x"` goes through `searchActorOrAvatar` (`mwscript/aiextensions.cpp`), which takes the first
     body with that name in the loaded cells. `"x"->` picks the asker's own (`phaseView`, OT3-562). The Larienna of the game files stands outside.
- **How many:** of all retail scripts that fight or look for somebody by name and run on the simulator, these two are the only ones whose target or
  bearer a quest shows or moves per character. The others are brawls between shared people. Orders from a page find the right one (finding 623).
- **The Ordinators, gone through again (24 December, read in the code only): it does not only wait for a run.** What stood open before:
  - *Would the simulator take the order?* Yes. The licence goes by the journal (`storyLicence`, content-table.ts): whoever has IL_ProtectEntius may
    hurt Saprius, and the greeting that brings the Ordinators writes 40.
  - *Would `hidesOnce {state: 10}` hide them?* No. `hidByOwnScript` leaves out every object a quest changes, and both Ordinators are such objects.
  - *The same Saprius?* Yes. The order names him, `nearestByRecord` finds the one the asker sees, and a fight between two NPCs makes no copy.
  - *New:* the class alone would do harm. Today the simulator's run of the script's first line (`Disable`) is what hides the two in the world
    everybody shares: the server keeps it because the script is of class world. As `client` nobody makes that report. A page's own hide counts for
    its own character only, and the list of what is hidden from the start (finding 1570) takes conditions on the journal, not a bare `Disable`.
    In a fresh world two Ordinators who attack on sight would stand in the storage room from the start, for everybody who comes in, with or without
    the quest. That is worse than the fault. A world that has the row already keeps it. Class `both` does not
    help: only a script of class client gives orders (`ordersPuppet`).
  - *So the mend has two parts that go together:* the class `client` (script-class-overrides.json), and the two ids among what is hidden from the
    start (the scanner marks a script whose first step, on its own local at 0, is a bare `Disable`; effectcheck.ts `baseSelfDisabled`). The second
    touches a rule that 137 kinds of object hang on, for a fight nobody is stopped by. Not built.
- **The run that decides: s2400** (written, not played; script classes on, players A and B, no party, about ten minutes). **No mend before it has run.**
  By name only, a sweep leaves it out: `HARNESS_STANDALONE=1 SCENARIOS=s2400`, the rest as for every scenario (`ci/jenkins/run-harness.sh`).
  1. A and B stand in "Vivec, Arena Storage" with the quest at 10. Neither sees an Ordinator.
  2. A greets Saprius (INFO 10909327311897330757, stage 40). B still sees neither. A strikes both down, then B greets him.
     Each is put at the room's far door right after the greeting, about 1,000 units from Saprius, so it shows whether an Ordinator runs to him or to the player.
  3. *Today's fault is proven* by `VERDICT 1449 FAIL`: for A both Ordinators go for Saprius, for B `_1` does and `_2` goes for the player, or stands. A is the control: if not
     both go for A, the line says NOT JUDGED.
  4. *The mend is proven* by three PASS lines on a build that has it: 1449; 144901, nobody sees the two before they have spoken; 144902, the
     simulator's log has `[mp] script order combat on ordinator wander_ilpe_1 by player N (sapriusattack)` and the same for `_2`, for A and for B, and
     the server logs no `world.script_order_forged` for them. Today 144902 is NOT JUDGED, so the run is never green on today's build.
  5. If B's `_1` does not go for Saprius either, or B sees none, the cause above is wrong or not the whole: look at the simulator's body and its tags first.
- **Proposed:** (1) run `sapriusAttack` on the page ("client"). To check first: Saprius is a story actor, so the simulator refuses the
  order from a player without the licence (`combat.storyMayHurt`), and `hidesOnce {state: 10}` would then hide the Ordinators while the page still
  says 10. (2) in `searchActorOrAvatar`, on the simulator only: when the body found is in another cell or hidden, take a shown one from the asker's own cell.
- **Done (January):** (2), as `mwmp/namedbody.hpp`: when the body found is hidden or somewhere else, the nearest shown copy of that person in the asker's room (outdoors: its cell or one beside it) is taken; else the one found, as before.
  `server/test/namedbody1449.test.ts`, the syntax gate; results on the ticket. Peer rebuild.
- **The next visitor's Larienna** (January, later build): each centurion's script looks for her once and then sets its own `doOnce`, on the one body all players share, so whoever still stood left the next player's Larienna alone until the simulator
  started again. Every player's Larienna is a copy of her own. When a new one comes into the room, the simulator sets the `doOnce` of the centurions there back to 0 (`variants.lua`, `SOUGHT`: one name, one script), and they look again. Nobody else's script is touched.
  Lua runner, "finding 1449", run on 27 December: red without it, green with it; not played. Peer rebuild; no engine rebake for players.
- **Open:** (1). A class change moves the attack to each player's own page, and three things can only be seen in a game: whether the simulator takes the order from somebody who may not hurt Saprius,
  whether the Ordinators stay shown while the page's script still says 10, and whether both then attack the same Saprius. First step: a scenario with two players in the Arena's storage room, one after the other.
