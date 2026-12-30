# 2098: my friend walked in, and the one I was talking to was gone

- **Where:** `server/src/phase/partyphase.ts` (`step`).
- **What:** a party that stands together sees its leader's world. A member's page changed to it the moment the leader was near, also in the middle of a talk. If the leader has killed the person, or
  their quest has moved them away, the server took them off the member's page while the talk was open.
- **How to reproduce:** the leader has killed somebody whom a friend still needs (finding [1180](1180-friend-lost-the-giver-my-quest-killed.md)). The friend goes there alone and speaks to them. The leader walks in.
- **Who:** friends in a party whose stories differ in that room. **Severity:** medium (the talk is cut off; the person is back when the leader goes). It matters more with the switch of
  [2097](2097-the-switch-that-keeps-them-for-me.md), which makes such talks more frequent.
- **Fix (OT3-3214):** whoever holds a talk begins to follow when it is over. Only the beginning waits: a member who follows already is not touched (since [2548](2548-the-lead-changed-while-i-talked.md) they are, when the lead changes hands), and a leader who *leaves* in the middle of a talk still takes their world along.
- **Found by:** the review of 1802, which warned of the same for a lent room; seen on the wire here.
- **Proof:** `talkjoined2098.test.ts`: failed before (the world changed, the person was switched off), passes now. What the page does with an open talk whose speaker goes was not looked at. Not played.
- **Ships with:** a peer image build (server). No engine rebake.
