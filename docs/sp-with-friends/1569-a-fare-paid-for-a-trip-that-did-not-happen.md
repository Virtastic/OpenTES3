# 1569: a friend pays the fare to follow, the line dies, and the leader has left the party (accepted)

- **Where:** server `src/core/social.ts` (`offerAgain`, `lookForRide`).
- **What happens:** the leader takes a ship or a strider and a friend says yes to following and pays. The friend's line dies before they
  arrive. Back on the line, the trip is offered again for nothing (finding 1885), but only while the leader is still in the party. If the
  leader has left it in those seconds, the fare is gone.
- **Who:** hardly anybody: a line that dies in the one or two seconds of the trip and a party that ends in the same minute. **Severity:** low, a few gold.
- **Accepted** by the coordinator on 2026-12-23: offering a trip to somebody who is no longer in the party would set the friend down beside a
  stranger, and paying the fare back needs a second purse message on a line that has just failed. Read in the code, not played.
