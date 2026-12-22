# 735: a quest item from a killed NPC's body was lost for good when the page closed before it landed

- **Where:** `server/src/core/owedgives.ts` (`giveItem`, `owedArrived`), `server.ts` (quest loot, helper's gold, plugin rewards,
  credited items), `core/admin.ts` (`/give`, `/restoreitem`), `core/playerstate.ts` (`handleItemAcquired`).
- **What:** when an NPC who carries a quest item dies in a player's own fight, the server puts the item into the pack of
  everybody in it, once per character. It noted "given" first and then sent it. A page that reloaded, closed or lost its line
  before its next pack declaration (up to about 2 s, and longer while it loads: what is owed from an earlier session comes 10 s after a join) had the item
  nowhere, and the note stopped it from ever coming again. The body is hidden after such a fight, so there was nothing left to loot.
- **The same for** a helper's gold, a plugin's reward and what staff hand out.
- **And twice:** the item a friend is credited with a stage was owed already (finding 098). A page that had reported it (0.25 s after it
  landed) and closed before the declaration got it a second time at logout: once from the report, once as owed.
- **Who:** everybody, alone too. **Severity:** high for the one it hits, rare. Not looked for in the live log.
- **Fix (OT3-2482):** one helper gives and owes, for every gift. What the page reports is taken off what is owed.
- **Proof:** `giveowed735.test.ts`, on the wire: the lost item failed before; with the report's guard switched off the second copy is there.
  A test keeps any other code from sending the event by itself. Not played.
- **Left:** nothing: a server killed outright within those seconds lost the item; finding 1161 puts what is owed on disk.
- **Needs:** a server rebuild.
