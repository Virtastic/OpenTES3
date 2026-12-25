# 1567: a friend who walks with a leader pays for a room at an inn, and the door is locked again

- **Where:** server `src/core/worldstate.ts` (`lockView`, `opened` and `ownOpened` new, the cell frames, `pushViewShift`).
- **What happened:** two friends walk together, and the one who does not lead rents a room. The publican takes the gold and the script unlocks
  the door, as alone. At once the server locks it again on the friend's screen, and it refuses their hand on the door. The gold is gone. Asking
  the publican again does not help, because for them the room is paid for. A room paid for alone was locked the same way as soon as its owner joined a leader.
- **Cause:** beside a leader a friend sees the leader's world, and there nobody rented the room. The friend's own record does say that the
  door is open. [150](150-follower-sees-anchors-picked-locks.md) let a lock picked by hand stay open for whoever picked it; what
  a script opened for them was forgotten.
- **When:** always, for whoever follows, at every inn whose publican unlocks a door (14 rooms in the three games). Whoever leads, or plays alone, never.
- **Who:** friends in a party. **Severity:** medium: the price and a night's bed. It ended by leaving the party before the day was over.
- **Fix (OT3-3296):** a door their own story has opened is open for a friend in a leader's world too: on the screen, when they come back, when
  the party changes, and when they swing it. The leader, who has not paid, still finds it locked. When the day is over the script locks it for the friend.
- **What changes besides:** the same holds for any other lock a script of their own story opened, not only for rooms.
- **Proof:** `server/test/ownrent1567.test.ts`, four cases (the friend pays beside a leader, or alone and then joins; the leader never rented
  it, or did once), all red before. `partyswitch.test.ts` knows the rule now (15 seeds green). The screens are models of what the page does with the
  messages. Not played.
- **Ships with:** a peer image build (server only). The live build has the same code (read, not tried).
