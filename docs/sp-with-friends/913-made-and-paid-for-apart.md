# 913: a reload just after brewing or enchanting lost the product, or left both the product and what it was made of

- **Where:** `world.lua` (`holdPack`, `MP_RecordCreateAck`), `global.lua` (`mpInventoryOut`), `identity.lua`
  (`declarePackNow`), `server/src/core/playerstate.ts` (`handleInventory`).
- **What:** something a player makes has only this page's private number until the server names it: one round trip
  later, two for an enchanted item (the enchantment is named first).
  - A brew, or an enchantment by a trader: the pack was declared at once, with the ingredients or the gold gone and
    the product under its private number. A reload before the name came kept the cost and lost the product. A made
    spell's fee was the same.
  - One's own enchantment: the finished item was credited as soon as it had a name, the used sword and gem were
    declared up to 2 s later. A reload in between left all three.
  - The server stored the private number. On the next page, and on the sim peer, it is another item's.
- **How to reproduce:** brew, and reload the page within the round trip; or enchant something yourself and reload within
  2 s.
- **Who:** anyone who reloads, closes the tab or loses the page just then; the slower the line, the wider the gap.
  **Severity:** high for the one it hits, rare.
- **Fix (OT3-2415):** while something just made waits for its name, the pack is not declared, for 10 s at most. The name
  brings the credit and the declaration out together. A page gone before that has made nothing and paid nothing. A
  refused record stops the waiting. The server drops an item under a private number.
- **Repair and recharge** need no name: tool and blade, gem and ring are in one declaration. Checked, no defect.
- **Proof:** Lua runner "finding 913" (13 checks failed before); `craftreload913.test.ts`: brew, trader's enchantment,
  repair and recharge, each with the page gone at once, then a login, a new sim peer (repair, recharge) and a server
  restart. On the wire only the private number failed before; the order the client sends in is the runner's to prove.
  Not run in a browser.
- **Needs:** engine rebake, server rebuild.
