# 1884: friends could not follow a trip when the leader's line dropped on arrival

- **Where:** `server/src/core/social.ts` `partyFollow`.
- **What:** the leader of a party takes a strider, boat or guide, and the friends get the card "Follow". The load at the far
  end is the moment a slow line drops. A friend who says yes while the leader is away is told that they are not online, and
  the offer is used up. The leader is back seconds later, alone, and the friends stand at the port.
- **Why:** the answer needed the leader's live spot. Since finding 151 the server knows where the trip ended, and uses that when
  the leader has gone on, talks or fights (461). Nobody thought of a leader who is not there at all.
- **Who:** parties with somebody on a slow line or computer. **Severity:** medium. Live build: not compared.
- **Fix (OT3-3048):** without a leader the friend lands where the trip ended, for the same fare. A summon has no such spot and
  still needs the one who asked.
- **Proof:** `server/test/partyfollowbusy.test.ts`, "finding 1884" (failed before). Not played.
- **Needs:** the server image.
