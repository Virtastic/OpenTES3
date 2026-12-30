# 2867: a brewed potion or an enchanted blade could not be offered in a trade or sent by letter

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`mpSocial`), `itemwords.lua`.
- **What:** a self-made item has one id in the page's engine and another in the stored pack. The pack, chests, drops and shops are put into
  the server's ids on the way out; an offer and a letter were not. The server looked for an item nobody has: "You do not have that many ...
  to offer. The trade is still open."
- **How to reproduce:** brew a potion or enchant a ring, trade, offer it. Dropping it on the floor for the friend works.
- **Who:** every alchemist and enchanter who wants to give something to a friend. **Severity:** high.
- **Fix (OT3-3804):** the ids of an offer and of a letter's items are put into the server's on the way out, and a refusal that names an item
  into the page's on the way back, so it is told by its name.
- **After the second reader (OT3-3804, its own commit):** two things alike, made in one session, have two ids in the page's engine and one on
  the server; the page now knows every one of them, for a trade, a letter and a line that dropped. And a letter waits, in nobody's box, until
  the sender's engine says the goods are out of the pack: what it did not give up means no letter, and everything is the sender's again; a line
  that ends before the answer brings the letter back to its sender. "Sent" is said when it has gone.
- **Proof of that:** `mail.test.ts` and the Lua runner (`OT3-3804`), red before. Not played.
- **After the second look (OT3-3804, one more commit, server only):** a letter that waited while its reader looked into the box came as already
  read; it comes as new. An engine that says nothing for two minutes ends the wait as a dropped line does, and a late answer doubles nothing: until
  it is there, or the line has ended, what came back cannot be collected. Letters that wait fill nobody's box; they count for who wrote them, and
  the box is counted again when they go. A reader who is no more by then, or who does not want letters from this sender: refused as ever, the
  goods are in the pack again, and the sender gets the box as it is. `mail.test.ts`, four tests, red before. Not played.
- **Proof:** Lua runner (`itemwords.lua`): written, not run. Not played: no scenario trades a self-made item. Live has it (read in `40fbfa0f6`).
- **Ships with:** the engine image; the wait of a letter with the server image.
