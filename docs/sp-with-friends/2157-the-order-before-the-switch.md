# 2157: a script switched somebody on and gave them an order, and the simulator could not carry the order out

- **Where:** `server/src/core/worldstate.ts` (the orders, `sendCellState`), `scripts/mp/actors.lua` (`standsHere`), `scripts/mp/objects.lua`.
- **What:** a script's `Enable` and an order in its next line (`SetFight`, a stat, a spell, a fight with another NPC) leave the page in one frame. Two things went
  wrong. (1) On the server the switch asks for the cell state on the cell's own queue; the order already stood in the queue for all cells and went out first. (2) Also
  in the right order the simulator lost it: a body is switched on after the events of a frame, so when the order was looked at the body was still off,
  "nothing will be put on it", and the order went to a body without scripts, which hears nothing.
- **Who:** a player whose quest brings somebody in and says at once what they are to do: they stand there without it. A fight with the player, a walk and a follow were
  kept already (finding 862). **Severity:** medium; how many scripts of the game do both in one frame was not counted. The live build 8093645c has the
  server's part in its code (read), but script classes are off there, so few orders go out; they are on from the Christmas release.
- **How it was found:** the reader of finding 2031, on the real server.
- **Fix (OT3-3255):** what the simulator is still owed of a cell is sent before an order there; orders keep their own order. The simulator keeps an order
  for a body it has been told to switch on until the body is on and has its scripts, at most ten seconds (the list of finding 2001). An order to
  somebody who is off and stays off waits for nothing, as before.
- **Left:** what a page says itself of a walk or a fight (`ActorAI`) takes the server's old way; the simulator's half helps it too where it asks `standsHere`.
  On the simulator the note "told to switch on" can stay behind for somebody who was on already (the poll that clears it looks only at the cell of the
  simulator's own player). If a script there switches them off later, an order to them waits up to ten seconds and then goes as before: a delay, not a loss.
- **Proof:** `server/test/orderbehindswitch2157.test.ts`: real server, 0, 4 and 20 ms between the messages, two orders for one NPC. Red at 0 ms without the change; 4 and 20 ms
  were right already. The Lua runner with the real
  `scriptorders.lua`, `actors.lua` and `objects.lua`. Server rebuild and peer rebuild (its Lua), a commit for each; each half is safe without the other. No running game.
