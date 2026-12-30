# 2519: in the Census Office a thing taken up with the inventory open and laid down again at once was refused

- **Where:** `server/src/core/worldstate.ts` (`world.spawn_untold`).
- **Who:** a new character during creation, alone too. **Severity:** medium. Ticket OT3-3845. The live release has it (seen in its log, seven times for one player).
- **What the player sees:** plates, candles and a bottle taken off the table with the inventory open and laid down again at once: "you do not have that", and they are back in the pack. The guard's arrest then takes them as stolen. Nothing is lost or doubled.
- **Cause:** in the rooms of the opening the page tells nobody of a pickup; the server hears of it with the next pack, a quarter of a second later. What is laid down before that is not in the record yet.
- **Fix:** during creation, in those rooms, a thing that is laid down and that the record does not have is answered as laid down, and the server keeps nothing of it. The rooms are each page's own. What the record does have of it is taken off.
  Everywhere else, and after creation (finding [2240](2240-put-down-in-the-census-office.md)), it is refused as before.
- **Proof:** `server/test/censusoffice2240.test.ts`, run. Not played.
- **Needs:** server only (peer image).
