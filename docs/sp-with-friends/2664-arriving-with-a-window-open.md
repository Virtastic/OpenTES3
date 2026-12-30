# 2664: whoever arrives with a window open never arrives for 33 of the game's scripts

- **Where:** `OpMenuMode`, `OpCellChanged` (`openmw/apps/openmw/mwscript`), `mwworld/scene.cpp`.
- **What:** the game says `CellChanged` for one frame after the player came to another place. 33 scripts ask `MenuMode` first and do
  nothing while it is 1. In the original nobody arrives with a menu open. Here "Follow", "Go" and "Join" are buttons in the Social panel,
  which counts as a menu and stays open, and our order to move closes only windows of our own. The arrival's frame goes by behind it.
- **How to reproduce:** a writ of the Morag Tong, and a bounty from before. A friend stands by the target; follow them from the Social
  panel, close it on arrival, kill the target unseen: the journal says that the execution was reported.
- **What is lost:** 21 of the 33 note the crime level at the arrival (writs, and three errands of House Hlaalu); with a bounty the journal
  takes the other of two endings. The reward is the same. J'Saddha is not shown, Caius and Denegor have not left, the Heart is not put
  away, until the next arrival with nothing open.
- **Who is affected:** whoever travels to a friend by the panel. **Severity:** low. Live has it.
- **Fix (OT3-3634):** a script that was told of the menu in the arrival's frame, and had not asked about the arrival by then, gets its
  answer in the first frame without a menu, for that one frame (`mwworld/arrivalbehindmenu.hpp`). On a multiplayer page only; single
  player and the simulator, which has no menus, are as they were.
- **Left as it is:** scripts without a place in the world (global ones, things in a pack). None of the 33 is one that matters there.
- **Proof:** `server/test/arrivalmenu2664.test.ts` (the rule compiled and played frame by frame, the wiring read, the scripts counted in
  the game files), `roomentry729.test.ts` follows the wiring. Written, not run. Not played; that the panel is still open on arrival is
  read in the code only.
  Scenario s2446 plays it: the card pressed in the open panel, the manor, and what the script noted. Not run.
- **Needs:** an engine rebake.
