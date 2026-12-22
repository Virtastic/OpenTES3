# 569: whoever struck an NPC and reloaded the page before it fell had not struck it

- **Where:** `server/src/core/killeffects.ts` `fightersOf`, `soloOf`; `server/src/core/players.ts` `sameCharacter`;
  `server/src/phase/fork.ts` `Fork.begunBy`; `server/src/server.ts` `variantSpared`.
- **What:** who fought an NPC was kept by session number, and a reload or a lost connection gives a new one. A death within the half minute after it
  named the old one, so:
  - two strangers fight the same enemy and one of them reloads: the other one's kill, not theirs. No count, no quest step;
  - in a party, a friend whose own story still needs the dead (finding 1180) counts as somebody who only stood by. They had struck him, or even
    begun the fight, and he stood there again for them.
- **How to reproduce:** two players hit an enemy; one reloads the page and is back before the other one lands the last blow.
- **Who:** anybody who fights beside others and loses the connection. **Severity:** medium.
- **Fix:** the last sessions that left are remembered with their character, and a blow is counted for whatever session that character is on. A
  private fight remembers the character who began it.
- **Left:** a character still away when the enemy falls gets nothing, as before.
- **Proof:** the three tests named "finding 569" in `server/test/sides1180.test.ts`; all failed first. Not played. Peer image rebuild (server only).
- **Ticket:** OT3-2421.
