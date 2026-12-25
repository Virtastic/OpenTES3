# 1991: an NPC a quest moved to the exterior next door would not talk there

- **Where:** `server/src/core/worldstate.ts` `phaseRefused`, `refPresentFor`; `server/src/phase/stream.ts` `judgeCell`.
- **What:** an NPC who belongs to a quest and is met in a neighbouring exterior is judged by the cell that tags them, because they may have
  walked over the border. If a quest has moved them there for this player, they are no longer in the old cell in this player's world.
  So the player stood beside them and was refused the talk (`absent_in_phase`).
- **How long:** until the player's own copy runs there, normally some milliseconds; or as long as there is no room for another copy in the cell.
- **Who is affected:** three people in the retail files are moved to a neighbouring exterior: Hentus Yansurnummu (`ms_hentuspants` 100, from
  -11,10 to -11,11) and the two guards Afer Flaccus and Garnas Uvalen of Raven Rock (`co_1` 50 and 310, `colony_update` 70). Found by
  `leaks1990.test.ts`, once, in a full run.
- **Severity:** medium. The next try helps, unless the cell is full.
- **Live:** 8093645c judges by the neighbouring cell too (read, not run there).
- **Fix:** a person whom this player's own facts have moved into the cell is there for what the server answers itself (talk, activation,
  containers). What goes on to the simulator is finding [1992](1992-orders-before-the-copy-stands.md).
- **Proof:** `server/test/nextdoor1991.test.ts`: the third story was refused before. The first two passed before as well; they guard
  the stranger's talk at home, and that the player never gets the one who stands there. Not played. Server rebuild only.
- **Since OT3-3528 (2026-12-25):** a page names its player's own cell when it asks for a talk. So a player who stands in the old cell and names
  it is no longer refused, as this test used to say: they get the talk with their own copy next door, and that copy is the one held. The one
  at home is not held for them, and a stranger can talk to him at the same moment. If the quest's place is not next door, the talk is refused
  as before. The test now shows all of this.
