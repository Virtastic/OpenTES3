# 2656: a shot far from the simulator's own body is taken out of the air

- **Where:** `openmw/apps/openmw/mwworld/projectilemanager.cpp` (`periodicCleanup`, `createModel`), new `mwmp/shotlife.hpp`.
- **Seen:** not in a run; read.
- **What:** every two seconds the engine removes the arrows and bolts that are 72,000 units (about nine cells) or more from the player. On the simulator that is its own idle body, put once outdoors beside
  whoever came first, and left there. Every shot in the air at that moment farther than that from it is gone, without a hit.
- **In rooms it is worse:** a room has coordinates of its own, near 0. Nobody minds that where the player is in the same room; here the distance is taken from the land to the room. With the idle body more
  than 72,000 units from 0,0,0 this is every shot in every room. Seyda Neen's shore, where most people begin, is 71,000 to 72,000 away; the whole east, south and north is farther.
- **What it costs:** the shot is lost when a look falls into its flight, so in about flight time / 2 s of the cases. A full draw flies 3,000 units in a second: one arrow in six at 1,000 units. A half-drawn
  bow, a thrown weapon and a spell are three times as slow and more: up to every second one at that distance, and every one that flies two seconds.
- **Who:** players' arrows, bolts and thrown weapons, enemies' arrows and enemies' spells. A player's own spell flies on their page and is not touched. Alone too; live has it. **Severity:** medium.
- **Fix (OT3-3603):** the simulator measures from where the shot began. That stays the same whoever dies or walks through a door, and is in the coordinates of the shot. An arrow that has left the world falls
  until it is far enough away (under a minute); a bolt that does not move ends after two minutes. The page and single player measure from the player, as before, also what comes from a save.
- **Proof:** `server/test/shotlife2656.test.ts`; scenario **s2422**. **Written, not run.** Not played.
- **Needs:** a new simulator (C++); no change on the page.
