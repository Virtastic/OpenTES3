# 1482: alone, an actor your quest had brought in got up again on your screen a moment after you killed it

- **Where:** `server/src/core/worldstate.ts` (`ActorRevive` of the simulator, `relayActor`).
- **What:** some actors stand in the world only for a character whose quest has brought them in (Feruren Oran, the first writ of the Morag Tong;
  Almalexia in the Clockwork City; the draugr of Solstheim). After a kill the simulator stands its one copy up again, for the next
  character. With nobody else at that step around, the killer's page was told so as well: the dead one gets up on their screen.
- **How to reproduce:** alone, kill an actor a quest of yours has enabled.
- **Who:** everybody who plays alone, or is alone at that step. With somebody else there who has the actor too, it went right. **Severity:** high: the
  event comes 0.2 to 0.3 s after the death, before the death animation has ended, and only then does a script read the death (finding 1430).
- **Root cause:** an event about an actor goes to whoever has it in their world, by the tags of the cell. The killer's own `dead` leaves no tag when nobody
  else differs, because dead and never brought in are the same to the simulator. A cell without tags is everybody's.
- **Fix:** that event is not sent to a viewer for whom the actor is dead.
- **Proof:** `server/test/questmpbody1482.test.ts` (real server; the case with nobody else failed before the fix). That a real simulator answers in that
  moment is in two harness logs of 2 December (Ashamanu: death to answer 0.33 s and 0.18 s, one player there; that record has
  no health, so the page itself refuses to stand that body up). What the page does with the event is
  read (`actors.lua` `reviveLocal`), not seen. The live build has the same lines; its log has no such kill in nine days.
  Server rebuild only. Not run in a browser.
- **Ticket:** OT3-2693.
