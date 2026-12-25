# 1413: A player who was already inside a room counted as coming in

**Where:** the sim peer: `mwworld/roomentry.hpp`, `mwworld/scene.cpp` (markCellAsUnchanged).

**What the player sees:** after a restart of the simulation, at a login inside a room, or when the body the peer keeps for a
player is built again (a new look), the scripts of that room behave as at a new visit. From reading the scripts: the ghost of
the Gateway Inn stands up again over its own body (`resurrectHaunt`), the Daedra of Mount Kand breaks off its fight
(`atronachMountKand`), and the fighters of the Hearthfire Hall fall (`cent_fab_attack`).

**Root cause:** since finding 729 `CellChanged` is 1 on the frame in which a room has a player's body and had none before. A new
body made inside the room looked the same as one that walked in. In the original game that is a save loaded there, and
`CellChanged` is 0.

**Who:** whoever is alone in such a room at that moment.

**Severity:** medium.

**Fix:** only a body that came from somewhere else comes in. The visit still begins when the room's scripts run (finding 1412),
so a player who walks into a room that is still loading is not missed.

**Kept:** finding 729: the first who comes in, at every visit, for one frame.

**Proof:** `server/test/roomentry729.test.ts` compiles the header and plays each case. No built peer has run it; s1787 plays 729.

**Needs:** peer image rebuild (peer C++).

**Plane:** OT3-2638
