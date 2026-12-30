# 2510: what a friend took out of a companion's pack was written on one side only

- **Where:** `server/src/core/worldstate.ts` (`containerOp`), `server/src/server.ts` (`valueMoved`).
- **What the player notices:** nothing, unless the server dies within a second and a half of the move. Then the thing a friend took is with the
  friend and in the companion's pack as well. What a friend had laid in is in neither.
- **Who:** friends who share a companion's pack or find things on its body. Its owner alone is not affected. **Severity:** low (rare), but a thing is lost or doubled.
- **Root cause:** a move out of a chest writes the character and the room together (OT3-278). Since [740](740-companion-pack-filed-per-cell.md) a companion's
  pack lies on the record of the player it follows, and that record was only marked and written with the next flush.
- **Fix (OT3-3494):** the owner's record is written together with the friend's, also when the owner has just gone. When a put is judged late (what is in the pack was not known yet), the
  soul or wear of the thing is laid down before both records are written. A chest had the same gap: after a crash the gem was in it without its soul. It is closed with it.
- **Left as it is:** the stolen mark of a third friend's thing is still written a moment later: after a crash that friend has a mark too many, no thing.
- **With finding 2558:** a take can also change a second body of the same companion. That record belongs into the same write; the joined branch has it.
- **Proof:** `server/test/packcrash2510.test.ts` (reads the files with the answer, without a flush). Not run yet, not played.
- **Needs:** the server image. **Related:** 740, 741, 1861, OT3-278, OT3-954.
