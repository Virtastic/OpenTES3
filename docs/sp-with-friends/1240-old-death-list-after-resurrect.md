# 1240: whoever stood by at the first death was spared the second one too, though they had struck

- **Where:** server `src/phase/fork.ts` (`noteRevive`, `release`).
- **What:** three rules met on one body. A script can stand its actor up again in a private fight (finding 630); a friend who
  only stood by is spared a death they still need the actor for (1180); a friend who was elsewhere does not get the death (693).
  The last two are noted at the death and used when the whole fight ends. The revive took back the death and left both notes. A
  friend spared at the first death who then struck in the second fight had the kill counted and its OnDeath run, but was
  written the short death of a bystander: the actor stood again for them as soon as they left the cell.
- **How to reproduce:** A and B in a party. A fights somebody B still needs for a quest, and a second opponent in the same fight.
  The first falls, B not having struck; his script resurrects him while the second still fights; B strikes, he falls again; the
  second falls. B leaves and comes back.
- **Who:** nobody seen. Of the nine actors the retail scripts resurrect only one with talk for a friend comes into question
  (Karrod), and he needs a second opponent in his fight. **Severity:** low.
- **Root cause:** `noteRevive` was written before 693 and 1180 were merged beside it and cleared `witnesses` only.
- **Fix (OT3-2326):** the revive drops all three lists of the death it takes back; the next death writes its own.
- **Proof:** `sides1180.test.ts` "finding 1240" on the real server with two clients: failed before.
- **Ships with:** a peer image build (server). No engine rebake.
