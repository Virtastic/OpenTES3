# 2980: a thing laid down and back in the pack before the answer stood twice in the record

- **Where:** `server/src/core/takesinflight.ts` (`noteLaid`, `spendSinceLaid`), `server/src/core/worldstate.ts` (`markLaidDown`, the intake of a take), `server/src/server.ts` (`valueMoved`).
- **What the player sees:** nothing, as long as the game goes on: the next word about the pack puts it right. If the page, the line or the session ends before that, the thing is there twice at the next login: in the pack and on the floor (or in the chest), or twice in the pack.
- **Who:** everybody, alone too. A window has to be open, so that the game takes the thing back into the pack at once, before the server has answered that it lies there. **Severity:** low, rare. Live has it too.
- **Cause:** the page can ask for the thing only when the answer has told it the number. By then it has reported the thing as new in the pack, and may have laid it down or put it away again. When the take came at last, the report had been used up, by that second move or by the first one
  (which takes its turn after the report has been heard): the server found no trace of it and counted the take as one more.
- **Fix (OT3-3842):** the server keeps in order what a page reports of its own. A drop notes how far that had come when it was received. The take of that very thing, when the game had it first, counts what has come since then as this thing, once. What came before the drop never counts, so finding 2518 stands.
- **Known limit:** another one of the same kind that comes from nowhere the server knows, between the drop and the take, passes for this one until the next word about the pack. And with two packs told between the drop and a second move, all within one answer of the server, the second move is refused, as before.
- **Proof:** `server/test/laidtakenback2980.test.ts` (the plain cases were red on the old code: also a thing only laid down and taken back). Not played. **Needs:** server only (peer image).
