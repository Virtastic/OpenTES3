# 1293: with the Rest window already open you could sleep through a fight

- **Where:** `openmw/apps/openmw/mwgui/waitdialog.cpp` (`enemyCameSince`, `startWaiting`).
- **Who:** everybody in the shared world, alone too.
- **What:** the game asks whether enemies are near when the window opens. In single player the world then stands still. Here
  it goes on: an enemy could walk up and strike while the window was open, and the Rest button still gave eight hours and
  full health in the middle of the fight.
- **How to reproduce:** open the Rest window, let an enemy reach you, press Rest.
- **Severity:** low (an advantage the original does not give; nobody loses anything).
- **Fix (OT3-2452):** the button asks again on a multiplayer client, before the autosave, the fade and the first hour. The
  answer is the original's own, and the window closes.
- **Left as is:** being under water or in the air is not asked again: both were ruled out when the window opened, and the
  player cannot move behind it.
- **Proof:** `restgate1292.test.ts` (failed before). Not seen in a running game. Engine rebake.
