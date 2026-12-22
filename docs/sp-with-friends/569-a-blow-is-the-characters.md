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

## A walk is not a fight (where findings 1360 and 569 meet)

- **What:** since finding 1360 an NPC whom one character's script sends for a walk gets a copy of their own, kept with the same machinery as a
  private fight. The one whose script gave the order was written down as who began the fight. When a friend in the party then killed that NPC, the
  friend who had raised no hand, and whose own quest still needs them, got the kill and lost the NPC for good (finding 1180 spares them).
- **Who:** friends in a party while a scripted walk is on. **Severity:** medium. Never live: both changes are in the same release.
- **Fix** (`server/src/phase/fork.ts` `ForkActor.begunBy`, `server/src/server.ts` `variantSpared`): it is kept for each NPC and only once they are
  fought. Who strikes the walking one first has begun it; in a brawl of several it is no longer whoever began the first of the fights.
- **Proof:** the two tests named "findings 569 and 1360" in `server/test/sides1180.test.ts`; the first failed before. Not played. Server only.
- **Ticket:** OT3-2562.
