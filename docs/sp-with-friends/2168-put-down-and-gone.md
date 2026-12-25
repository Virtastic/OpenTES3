# 2168: a quest thing the player tried to put down can be gone after a reload

- **What the player notices:** things a quest needs, artifacts and other things of which there is only one cannot be put on the ground; they go straight back into the pack.
  If the line fails in that very moment and the page is then loaded anew, the thing is in no place: not in the pack and not on the ground.
- **Who:** whoever tries to put such a thing down on a failing line. **Severity:** high, rare: a quest that asks for the thing cannot go on until staff have given it back.
- **Without a reload:** the thing still lies where they put it down, and can be picked up again (by reading, not tried in a browser).
- **What staff can do:** look whether it is really missing, and give it back: `docs/OPERATOR-GUIDE.md`, "When something is wrong". It takes a minute, and they can go on playing.
- **On the live server (8093645c):** the same, by reading.
- **Mend:** not yet. After Christmas, together with 2163, which is about another refusal that nobody heard (OT3-3293).
- **Proof:** `server/test/refuseddrop2168.test.ts`: the loss (marked as still to do) and the staff's lines, word for word, on a test server. Not played.
