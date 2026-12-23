# 1501: looted while the connection was down, then out of the door: in the pack and still in the chest

- **Where:** `server/src/core/worldstate.ts` (`docAndRef`, `sawCell`, `containerOp`, `spawn`), `openmw/files/data/scripts/mp/objects.lua` (`reset`,
  `MP_ContainerOpResult`).
- **What the player notices:** the connection drops for some seconds. They take a shield out of a chest and walk out. The connection is back: the shield is in the
  pack, and in the chest again too. Put into the chest instead, it is in neither.
- **Who:** whoever opens a chest or a body during a short loss of the line and goes through a door before it is over. **Severity:** high, not rare on a bad line.
- **Root cause:** the page says the take again when it is back, from where it stands by then. The server found the chest out of reach and dropped the take without an
  answer. An answer would not have helped: at a reconnect the page forgot which takes it was waiting for, so a refusal was passed over. That
  part hit every refusal of a repeated take or put (somebody else was faster, a full chest). Finding 1443 is the other side of the door: there the *first* room was the known one.
- **Fix (OT3-2723):** in the first minute back, what is said again may be about the room the line died in, and at any time about the room just left (5 s). Anything
  further away is refused, and always with an answer. The page keeps the takes and puts it will say again, and undoes a refused one: what was
  taken leaves the pack, what was put away comes back.
  A trade said again (finding 040) is settled the same way: refused goods are paid back, and the purse takes the price although the talk is over,
  within what the trade itself said.
- **Which side wins:** the server's answer. The thing then stays where the server has it, so it is neither lost nor there twice. What can be lost is the *act*
  (the loot has to be taken again), never the thing.
- **While a release is going out:** an old page with the new server is right in the ordinary case and as before in the refused one (it passes the refusal over). **A
  new page (1502) with an old server is worse than before in one case:** a thing the server had just moved, put away on a dead line, and out of the door
  before the line is back, is lost (7 of 8 rings in the test; today's page keeps 8), because the old server drops the put without a word. So the new
  server goes out with or before the new page, and a rollback takes both back, never the server alone.
- **Proof:** `everyplace1500.test.ts`, the stories "1501" (2 shields of 1, 202 of 200, 0 of 1 on the old server); in the Lua runner "finding 1501" (three checks).
  Not played.
- **Left:** a chest in a room *between* two doors, both passed on the dead line: refused and undone, so the loot is still in the chest and the player has to go back.
- **Needs:** a server rebuild and an engine rebake. The server alone fixes the ordinary case (the room the line died in).
