# 1383: a disease a friend cured while the line was dead came back with the reconnect

- **Where:** new `server/src/core/bookgone.ts`, `playerstate.ts` (`handleSpellbook`, the peer's cures), `server.ts` (`creditSpells`),
  `stuckrepair.ts` (`editBook`); `identity.lua` (`keepLiveSheet`).
- **What the player notices:** their connection stalls. In those seconds a friend casts Cure Common Disease on them, or drinks
  Divayth Fyr's potion beside them (the friend is credited with the cure of Corprus). The page reconnects by itself, and they are
  still ill. The friend has spent the spell. For Corprus the story has gone on, so nobody offers the cure again; it left
  them only at the next full reload of the page, when the server repairs the record (987).
- **Who:** friends, on a bad connection. **Severity:** medium, rare. Not looked for in the live log.
- **Root cause:** a page that comes back keeps its own spellbook over the record's (556), for the spells bought meanwhile. It could not
  tell a disease the server had taken out from one the server had not heard of, named it as new, and the record had it again.
- **Fix (OT3-2627):** the record lists what the server took out of the book until the page has said it is gone. The page that comes
  back takes those off, and says so. Caught again in the meantime, it stays.
- **Proof:** `deadline1383.test.ts` on the wire, Lua runner "finding 1383". Not played.
- **Needs:** an engine rebake and a server rebuild; either half alone behaves as before.
