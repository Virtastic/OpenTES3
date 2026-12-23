# 1449: two fights by name on the simulator (open)

- **Status:** open, low, read in the code only. Nothing changed. OT3-2697.
- **Who:** the second and later players at Saprius Entius (Imperial Legion, IL_ProtectEntius 40); whoever takes Larienna Macrina into Nchurdamz
  (Fighters Guild) while another player stands at its door. **Severity:** low: both quests get a little easier, neither is blocked.
- **What a player would notice:**
  1. Saprius's greeting brings two Ordinators. In the original both go for him. The first player on the server sees that; for the next ones only the first
     Ordinator fights (Saprius attacks him), and the second stands there.
  2. The centurions of Nchurdamz go for the player, but not for Larienna.
- **Root cause:**
  1. `sapriusAttack` is a world script (script classes on): it runs on the simulator, on the one body all players share, and its `state` ends at -1 after the
     first attack. The Ordinators are shown to each character by their own fact, but the script does not start again for the next one.
  2. The name in `GetDetected "x"`, `GetLOS "x"` and `StartCombat "x"` goes through `searchActorOrAvatar` (`mwscript/aiextensions.cpp`), which takes the first
     body with that name in the loaded cells. `"x"->` picks the asker's own (`phaseView`, OT3-562). The Larienna of the game files stands outside.
- **How many:** of all retail scripts that fight or look for somebody by name and run on the simulator, these two are the only ones whose target or
  bearer a quest shows or moves per character. The others are brawls between shared people. Orders from a page find the right one (finding 623).
- **Proposed:** (1) run `sapriusAttack` on the page ("client"). To check first: Saprius is a story actor, so the simulator refuses the
  order from a player without the licence (`combat.storyMayHurt`), and `hidesOnce {state: 10}` would then hide the Ordinators while the page still
  says 10. (2) in `searchActorOrAvatar`, on the simulator only: when the body found is in another cell or hidden, take a shown one from the asker's own cell.
- **Not done now:** peer C++ and a class change hours before the release, for two fights that nobody misses.
