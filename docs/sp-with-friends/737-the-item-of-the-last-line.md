# 737: a page closed within a quarter of a second of a quest line lost the item the line gave

- **Where:** `server/src/core/quests.ts` (`journal`, `lineItems`), `owedgives.ts` (`oweLineItem`).
- **What:** the page tells a quest stage at once and looks at its pack four times a second. A page closed or reloaded in
  between left the stage on the record and the item on none. Finding 1159 had left this gap open.
- **What the player notices:** somebody hands them a key, a note or a ring, they reload at once, and it is not there. The
  journal is past the line, so it is not said again. For an item the next step asks for, the quest cannot go on.
- **Who:** the one who talks, alone or in a party (friends were safe: 098, 735). Rare. **Severity:** medium.
- **Fix (OT3-2568):** the quest tables know which item every line that writes a stage gives. The record owes it to the one who
  talked, until their page reports it or declares its pack. A session that ends first puts it in the pack. Nothing is sent, as
  the page has the item. Once per line, on the ledger the friends' items use. An item reported just before the stage counts.
  A page still heard five seconds after the line without a word of the item had shown it before (a line that dropped can bring the
  pack first and the stage after), and the debt ends: a second copy came out of the first version of this fix.
- **Proof:** `lineitem737.test.ts`, on the wire, 8 of 8; on the code before, the two about the closed page failed. Not played.
- **Left:**
  - gold a line gives is not in the table (its window is one or two frames since [1382](1382-the-gold-of-the-last-line.md));
  - a stage that never left the closed page and is sent by the next one: its item is safe only if the page had seen it (1159);
- The pack first, the stage after, and the page gone within five seconds: two copies. Closed with [1417](1417-pack-overtook-the-reports-it-counts.md).
- The server killed outright in the same second: closed with [1161](1161-owed-item-lost-in-a-crash.md).
- **Trust:** a forged stage and a closed page now give the stage's item. A forged pack report could do that before, and a
  forged stage already gives it to a friend.
- **Needs:** a server rebuild.
