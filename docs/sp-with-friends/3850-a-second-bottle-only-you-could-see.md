# 3850: what you laid down and took up again at once also stayed on the floor, for you alone

- **Where:** client Lua, `openmw/files/data/scripts/mp/objects.lua` (`askUnackedTake`, `askNativeTake`, `MP_ObjectPlace`, `MP_ObjectTakeResult`, `reset`).
- **Seen:** s2397, 251201, on 28 December (engine 32d31525368b): a bottle was laid down and taken up again on a dead line. After the reconnect the server had it right (one in the pack, none on the floor); the page showed one in the pack and one on the floor.
- **What the player sees:** a second one of the thing on the floor. Nobody else sees it, and it goes at the next load of the room. By the code the server refuses to give it.
- **Who:** whoever takes a thing up again before the server has named the drop, with the inventory open: a line that drops, and by the code also a slow line alone. **Severity:** low to medium, rare.
- **Root cause:** the server names the drop, and the page asks for the take (findings 074 and 2512) and forgets the name. Right behind the name comes the server's word to the whole room that the thing lies there. The page did not know the name any more and put a new one up. The delete that follows the take is the page's own echo and is passed over.

- The same by a second way (s2412, 200201, the same day): the bottle lay there and the server knew it, the line died, and it was taken up with the inventory open. The ask waits for the line (finding 2002), but the room's list comes before it is heard and still has the bottle; what the page had is in the pack, so a new one was put up.

## Fix

- While a take of what is in the pack already is unanswered, the word that the thing lies there (also in the room's list after a reconnect) is kept and not acted on.
- Granted: it is forgotten. Refused: the thing comes out of the pack, as before, and is shown where it lies at once; before it came back with the next load of the room.
- A take that is said again after a second dropped line keeps its word with it.

## Proof

- Lua runner, "finding 3850", both ways, granted and refused (8,318 passed; red without the mend).
- s2397 251201 and s2412 200201: red without the mend, as above. To be played again on an engine with it. **Needs:** an engine bake (client Lua).
- Related: 074, 2002, 2512.
