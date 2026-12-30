# 2932: the companion whose body you had emptied stood up again

- **Where:** `server/src/phase/followerpack.ts` (`fallen`, `seed`, `bodyHere`, `cleared`), `server/src/core/worldstate.ts` (`ownBody`, `clearBody`).
- **What:** seen in the live log on 27 December. Somebody who walked with a player died on the road. The player took everything from the body, went a few
  steps over the border of the cell and came back. The cell's record named only bodies with something still on them, so the page stood her up again,
  alive, and every word to her was refused (she is dead for that player).
- **Reproduce:** `server/test/emptybody2932.test.ts`.
- **Who:** the player whose companion died, alone too. **Severity:** medium (nothing is lost; the story looks broken).
- **Fix (server only):** the emptied body stays in the record for six hours, as the body of any other private kill does, and a click on it is heard.
  A quest's script that clears the body away ends that. Nothing can be taken from it a second time.
- **Changed on purpose:** the older test "an emptied body is not laid out again" (finding 1142) is gone; it asked for what this finding is about.
- **Proof:** 5 server tests. Not played. Live has the fault.
