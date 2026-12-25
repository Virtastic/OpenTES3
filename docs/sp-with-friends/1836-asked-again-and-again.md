# 1836: the same stranger could ask for a trade every 10 seconds and for a duel every 30, without end

- **Where:** `server/src/core/trade.ts` (`request`), `server/src/core/pvp-consent.ts` (`duel`).
- **What:** each question is a card or a line on the other's screen. The pause between two of them was the only limit; nobody
  counted how often one had been left unanswered. Invitations to a party, a friendship or a fellowship have such a limit.
- **Who is affected:** anybody a spiteful player stands beside. **Severity:** medium.
- **Reproduce:** press Trade on a stranger every 10 seconds; 50 presses are 50 questions.
- **Fix (OT3-3014):** three questions of one kind in ten minutes that got no answer, then "You asked them a moment ago" or "You already
  challenged them" until the ten minutes are over. Counted by account, so signing in anew does not help. An accepted one
  starts the count anew. Friends, the party and the fellowship are not counted.
- **Proof:** `strangerasks1836.test.ts` (failed before the fix), the other trade and duel tests. Not played.
- **Needs:** server rebuild only. The live build 8093645c has the fault.
