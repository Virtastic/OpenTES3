# 729: walking into a room was never "CellChanged" for the scripts the sim peer runs

- **Where:** `openmw/apps/openmw/mwscript/cellextensions.cpp` (`OpCellChanged`), `mwworld/scene.cpp`
  (`setSimAnchors`, `markCellAsUnchanged`).
- **What:** `CellChanged` means "the player has just come in". On the sim peer it was the peer's own flag. The peer's
  body stands where it was first put, and rooms are loaded beside it by name, so **coming into a room never set it**. It
  was set, in every room the peer held, whenever the exteriors it holds changed: when any player anywhere walked
  into another outdoor cell, or 30 s to 5 min after one had gone indoors.
- **What the player saw:**
  - *Ald Daedroth* (the Ahemmusa's quest of the main story, `B2_AhemmusaSafe`): in the antechamber, the two wings and
    the inner shrine witches and Ordinators set on each other as you come in (ten NPCs, `fightKardryn`, `fightEigma`, ...).
    Alone on the server they stood side by side; with others online the brawl began at some later moment.
  - *The Gateway Inn's ghost* (`ResurrectHaunt`): it is back at your next visit. Alone it was not; with others
    outdoors it stood up again while you were still over the body.
  - *Mount Kand* (`atronachMountKand`): after a wrong answer the Daedra attacks; coming back later finds it calm. With
    others outdoors it broke off the fight each time somebody crossed a cell border.
- **How to reproduce:** alone on a server, go through Ald Daedroth's antechamber into the inner shrine.
- **Who:** everybody; the first form hits the lone player, the second a busy server. **Severity:** medium.
- **Root cause:** one flag for "the player changed cell" in a process with many players and none of its own.
- **Fix (OT3-2354):** for a script on something in a room, the peer's answer is 1 on the one frame a player's body is in
  that room and none was the frame before (`mwworld/roomentry.hpp`). A room that is still loading counts from the
  moment it is loaded. A friend who comes in second is no new visit: it would calm the Daedra the first is fighting.
  Outdoors, for global scripts, on the clients and in single player nothing changes.
- **Also looked at:** the disease scripts, which wait for `CellChanged` to give a creature its disease: every creature with
  one has the disease in its record already, nothing was missing.
- **Not changed:** the Hearthfire Hall centurions (181) wait for a value the peer does not have.
- **Proof:** `server/test/roomentry729.test.ts` compiles the real header with the host compiler and plays the visits; a
  second test pins where the engine asks it. The header did not exist before, so what failed first is
  the source check, not a played scene. Changed C++ passed the syntax gate. **Read, not run:** that the peer's own flag
  stayed 0 on entry. Scenario s1787 (one player, the inner shrine from the antechamber), unrun.
- **Needs:** a peer image rebuild (engine C++). The browser engine does not need it.
