# 1187: the leader logged out, and their world stayed on the friend's screen

- **Where:** server `src/server.ts` (`deliverShift`, `keepLeftFacts`, new).
- **What:** a friend beside the leader sees the leader's world. When the leader logged out or lost the connection, the friend was told that
  they see their own world again, but who the leader's story had taken away stayed away, whoever it had brought in stayed, and doors
  stayed locked. The server already judged by the friend's own world. So a quest giver was missing for the friend until they left the place
  and came back.
- **Cause:** the change is worked out from the leader's record and the friend's. The leader's record is let go at logout, before the friends are
  told. What only the leader had was then unknown, and nothing was sent for it.
- **Who:** every party with different stories whose leader (or the friend they sync to) logs out first. **Severity:** high.
- **Fix (OT3-2541):** the leader's facts are kept for a minute when they leave with a friend in their world, and that change uses them.
- **Proof:** `server/test/partyswitch.test.ts` "the leader logs out beside a friend" and the random orders with logouts; both failed before. The
  screens are models of what the page does with the messages. Not seen in a browser.
- **Ships with:** a peer image build (server only).
