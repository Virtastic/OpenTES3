# 514: two characters at the same quest step: the second one's NPC did not move

- **Where:** server `src/core/scriptorders.ts` (`handle`, the repeat check).
- **What:** a quest script's order that does not name the player (walk there, wander, a stat change) is
  the same whoever's client sends it, so a repeat within 10 seconds is dropped. The check named the actor
  but not which copy of it. Two characters who each have their own copy of the NPC and reach the step
  within 10 seconds sent "the same" order: the first copy walked, the second stood still for good.
- **Reproduce:** `scriptorders.test.ts` "finding 514": the second order answers `idempotent`.
- **Who:** two or more characters at one step of one quest at the same time; common in a crowd.
- **Severity:** high (the step does not happen again by itself).
- **Fix:** the check names the copy (`vphase`). The shared original still takes one order.
- **Proof:** the test failed first and passes. Needs a server rebuild. OT3-1891.
