# 149: a caster's own relock of a lock they had opened by hand came undone at the next entry (OT3-1618)

- **Where:** `server/src/core/worldstate.ts` (`lock()`, the `mayAlter` refusal of a human relock).
- **What:** a character who had picked or keyed a lock (their own unlock, `doc.unlocked`, OT3-381) and then cast Lock on it saw it locked, as the engine showed. The cell poll's relock report was refused (`object.not_owner`), which is correct: a human never changes the shared row. But their own unlock stayed. At the next entry, `cellStateBody` sent the unlock back, and the lock was open again for them alone. A relock by one of the character's own scripts had the same problem.
- **Pass 80's lead, checked, not a defect:** "A's Lock spell wipes B's own unlock". A human's relock of a content ref never reaches `doc.locks` or `doc.unlocked` (only the peer or an owner's own drop does, `mayAlter`), so B's unlock is untouched and B is sent nothing. Only the peer's world scripts (system) relock the shared row and forget every hand unlock. That is a world script's act, so the rule stays. The new test asserts B's side too.
- **How to reproduce:** pick chest X, cast Lock on X, leave the cell and come back: X is open.
- **Who is affected:** the caster only. Solo play is affected too.
- **Severity:** low (the Lock spell is rarely used on your own chests).
- **Fix:** a refused human relock drops only the sender's own unlock (`world.own_unlock_relocked`). A content lock that was open by default still cannot be locked by a player. That would need per-character lock storage, and it is a known limit.
- **Proof:** `server/test/handunlock.test.ts` "OT3-1618 (finding 149)" fails on the old code (the caster's assertion) and passes now. File 4/0. worldstate, phasecapture and celllifecycle 85/0. tsc clean. Server only, no rebake.

## Lead 2 (door swing seen by one friend only): by design, documented
When A opens a door through A's own unlock, `door()` relays the swing only to viewers for whom the door can be open (`doorOpenRelayed`). To B, the door is still locked, so B sees A pass through a closed door. If the swing were relayed, B's engine would open a door that is locked for B, and B could walk through it without picking it. That would undo OT3-381's per-character lock. The only safe fix is a visual-only swing (moving the door mesh without changing its collision or lock state on B's engine). That needs new engine code and a rebake. It is not cheap, so it is left cosmetic.
