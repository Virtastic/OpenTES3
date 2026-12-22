# 1213: a page reloaded in character creation forgot every answer

**Status:** fixed, unbaked (engine rebake with the page, together). OT3-2365.

- **Where:** `openmw/apps/openmw/mwgui/charactercreation.cpp` (and `race`, `class`, `birth`, new `chargenanswers.hpp`),
  `play/index.html` (`/*CREATIONANSWERS*/`).
- **What:** a reload in creation starts Morrowind's opening again on the prison ship, and every window opened empty.
- **Live, 2026-12-10:** one new player reloaded 20.9 minutes into creation, and once more 5.3 minutes in.
- **Why it starts again:** no written decision asks for it. It came with e897bdf23 (2026-07-31): a save written in the middle
  of the opening came back as a half-made character in a script that was already past the step. The steps live in the local
  variables of twelve scripts on the people, doors and barrels of three places, so that reason still holds, and findings
  552 and 553 are built on it. It is kept.
- **What a reload loses, by step:**

  | step | lost before | lost now |
  |---|---|---|
  | name (Jiub, on the ship) | the name | nothing: the window opens with it |
  | race, sex, face, hair (the dock) | all four | nothing: selected |
  | class (the census office) | the class; one of the player's own with ten skills, two attributes, name and text | nothing: selected in the list, or the player's own class filled in. The ten questions are not kept, the class they gave is |
  | birthsign | the sign | nothing: selected |
  | papers, the barrel's ring, things picked up | all | all: the new run gives them once (552) |
  | the way from the ship to the captain | the walk and the talk | the same |

- **Fix:** each confirmed answer is kept by the page in this browser, for the account, for one day, and deleted when the
  server has recorded the character. A window that has no answer in this run opens with the kept one. Nothing is applied until
  the player presses OK in that window, so no step can be skipped, creation cannot be passed twice, and no item is given
  twice. By account and not by character, because signing in again gives a creation a new id (the 5.3 minutes case).
- **Not trusted:** a race, sign or class this game does not have is ignored, and so is a class the window could not have
  made (a skill twice, a number off the list). The server judges the name and the character as before.
- **Left:** the walk is still lost. Another browser or a private window has no answers to offer.
- **Proof:** `server/test/creationanswers1213.test.ts` failed first (5 of 5). It runs the page's block over several loads,
  compiles the class format with the host compiler, and reads the windows' code. `creationrestart.test.ts` (one ring, one
  start) still passes. The changed C++ passes the g++ and clang syntax gate. Not run in a browser: s2110 is unrun.
