# 452: a door opened and shut again at once opens by itself, or stays open for a friend

**Where:** `openmw/files/data/scripts/mp/objects.lua` `handlers.MP_DoorState` and the doors of `MP_WorldCellState` (client and sim peer).

**What:** a player opens a swinging door and shuts it again within about a second (a second click, or a friend coming through
behind them). It shuts, then opens again by itself a moment later. The server keeps it as open, so everyone finds it open.
It needs no second player: the sim peer is enough.

**Root cause, three parts:**
- `types.Door.isOpen` is false for as long as the door turns (`mwlua/types/door.cpp`: idle and off its closed angle). The
  handler compared it with the message, so a "shut" that arrived during the opening swing looked already done and was
  dropped. The friend's door and the sim peer's went on opening. The peer's once-a-second door poll then saw an open door
  it had been told was shut, and reported "open": the server stored that and told everybody.
- For 1.5 s after a player's own touch, any other word about that door was ignored (#199, against an older message crossing
  theirs). A friend's real, later touch fell under the same rule.
- The player's own check that the swing is over gives up after about 2.8 s and then reported "not closed", which is also
  true of a door that is closing but held by somebody standing in it. Shut on that player's screen, open for all others.

**Fix (OT3-1896):** a door on its way open counts as open, one on its way shut as shut (`objects.doorOpens`). The server
returns each touch to its sender in order, so once a player's own touch has come back, whatever follows is newer and is applied.
Until then a cell state (`MP_WorldCellState`) leaves that door alone: it is older than the touch.

**Proof:** Lua runner, "finding 452": two players and the sim peer on the real `objects.lua`, a relay with 0.1 s each way and
the engine's door rules. Before the fix the two quick shuts ended "open" for all three and on the server, and the held
door was shut for its player and open for the rest; after it, all are shut. The
controls (open, wait, shut by the friend) passed before and after. Not seen in a running game. Door swings are not logged, so
the live log cannot say how often it happens.

**Severity:** medium. **Who:** everyone, alone or with friends. **Ships with:** engine rebake (client Lua) and peer rebuild.
