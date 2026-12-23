# 1441: after a short loss of the connection the player was put back into the cell the server last heard of

- **Where:** `openmw/files/data/scripts/mp/restoregate.lua` (`keepLivePosition`, `trace`), `global.lua` (`puppetTick`, the restore), `net.lua`,
  `player.lua` (the first word of the place).
- **What the player notices:** the connection stalls while they run across the country. The game goes on for up to 12 s before it notices. If they
  crossed the edge of a cell in that time (one every 8192 units, about 20 to 40 s of running), they are put back to where the line
  died. If they went through a door they stand outside again. If they had paid a strider, a boat or a guild guide, they are back at the
  start and the fare is gone.
- **Who:** everybody whose connection stalls. **Severity:** medium, probably common on wireless. Not looked for in the live log.
- **Root cause:** [313](313-warm-resume-snaps-back.md) kept the live position at such a reconnect only in the same cell. The next cell of the open country counted as somewhere else.
- **Fix (OT3-2658):** outdoors the distance is measured across cells (8192 units, as before). Through a door or by a trip, the page keeps its place
  if it left the server's cell itself after the server's last word. If it did not, the server put them there (a
  respawn, a summon), and they go there as before; also if the page still shows them dead and the server has raised them. For four seconds the
  peer's old picture of them does not pull them back.
- **Proof:** Lua runner, "finding 1441" (the rule: seven checks). `deadlinetrip1441.test.ts` on the wire: the server takes the new place after a door, a
  border and a trip (it did before, too). The whole way, with a real engine, has never run. Not played.
- **Left:** a reload of the page, or a token that ran out, still starts where the server last heard of them. For a paid trip in those
  seconds the fare is gone then.
- **Needs:** an engine rebake (client Lua only).
