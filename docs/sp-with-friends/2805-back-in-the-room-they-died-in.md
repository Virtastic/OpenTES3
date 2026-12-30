# 2805: back in the very room they had died in, in a town that has no outside

- **Where:** `noteShrine` (`server/src/net/connection.ts`), `respawnNow` (`server/src/plugins/builtin/respawn.ts`).
- **What:** all of Mournhold is rooms. With no outside to remember, the place of the return is the last room they entered, also the one they died in, with the same
  enemies: Plaza Brindisi Dorom while the machines attack (TR_MHAttack), Velas Manor, the house of Ignatius Flaccus, the Hall of Ministry. In Vivec the same
  for whoever came by guild guide and never went outdoors (the Underworks). OT3-981 mended it for towns with an outside.
- **Who:** everybody who falls in Tribunal's fights inside the city. One can walk out of the room if quick; the enemies there leave the returned alone for 5 seconds. **Severity:** medium.
- **Mend (OT3-3760):** the room of the same town they were in before is kept beside the last one, and a death in the last one ends there. After that the room they
  died in is no place to come back to until they enter it again. Died in the first room they ever entered: as before.
- **Proof:** `server/test/comeback2804.test.ts`. Not run, not played. **Needs:** the server only. No switch: a plain error.
