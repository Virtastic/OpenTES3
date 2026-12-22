# 651: One player's show/hide of an object no quest touches applied to everyone

- **Where:** `server/src/core/worldstate.ts` (`enabled`, `ownToggle`), `server/src/phase/capture.ts`
  (`captureOwn`), `server/src/server.ts`.
- **What:** a quest's show/hide is a fact of the character who caused it (OT3-265). For a ref no quest
  table lists, a player's toggle is refused where the sim peer holds the cell (OT3-166), but in a cell
  nobody is in it became the shared, stored state. The budget of backlog 368 slowed that and its
  comment said it could not end it, because the server did not know which refs scripts touch.
- **Who is affected:** everyone who later enters that cell. **Severity:** high.
- **Fix:** with the quest tables loaded, such a toggle becomes the sender's own fact, the same rule as
  an unflagged unlock (OT3-576). Their own world still shows what their script did, also after a relog.
  Without tables the shared path stands, as before.
- **Not covered:** a shared row written before this ships stays until staff clear it (`staffClearRef`).
- **Proof:** `server/test/fartoggleown.test.ts` (failed before the fix); the last check of the
  "A's dialogue disables N" test in `phasecapture.test.ts` described the old rule and was changed.
- **Needs:** server rebuild only. OT3-1914.
