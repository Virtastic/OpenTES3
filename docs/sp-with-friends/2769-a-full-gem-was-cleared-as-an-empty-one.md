# 2769: outdoors, a filled soul gem was cleared away before a cheap dagger

- **Where:** `server/src/core/worldstate.ts` (`expireLitter`).
- **Who:** whoever has more than a hundred things of their own lying in one place outdoors. **Severity:** low. Ticket OT3-3794. The live release has it.
- **What:** past a hundred the cheapest goes ([2361](2361-a-heap-of-bottles-threw-out-the-sword.md)). A soul gem was priced as an empty one, whatever was in it.
- **Fix:** what holds a soul counts as the server's check of a sale counts it. In a room nothing is cleared any more ([2676](2676-the-hundred-and-first-thing-in-a-room.md)).
- **Proof:** `server/test/litterfair.test.ts`, one test more. Run, green, 27 December. Not played.
