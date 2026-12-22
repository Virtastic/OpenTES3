# 650: A message about a spawned object could act on somebody else's

- **Where:** `server/src/core/worldstate.ts` (`docAndRef`, `ownDrop`).
- **What:** "only its placer may delete, move, lock or hide it" (OT3-516, OT3-567) was asked of the
  cell the message named. An object that cell does not hold passed as "already gone", was relayed to
  everyone near and, for a move, a lock or a hide, stored.
- **Who is affected:** everybody near a modified client. An honest client never sends such a message.
- **Severity:** high (other players' drops and spawned quest actors; what was stored survived a restart).
- **Fix:** a human's delete, move, lock, trap or enable of a spawned object is a no-op in a cell whose
  record does not hold that object: nothing stored, nothing relayed. The sim peer is not limited.
  Counted as `omwmp_wire_checks_total{check="net_not_here"}`; no moderation note, because a message
  that crosses somebody's pickup on the wire is honest.
- **Proof:** `server/test/wrongcellref.test.ts` (2 tests, both failed before the fix). The old
  "delete twice" test waited for the second relay and now checks that there is none.
- **Needs:** server rebuild only. OT3-1913.
