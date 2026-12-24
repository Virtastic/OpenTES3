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
  taken leaves the pack, what was put away comes back, with its wear, charge and soul (second commit).
  A trade said again (finding 040) is settled the same way: refused goods are paid back, and the purse takes the price although the talk is over,
  within what the trade itself said. Out of the door too (second commit: before it, the trade's own word was still out of reach there, the purse stayed
  as it was and an honest player got a `merchant_gold_refused`).
- **Which side wins:** the server's answer. The thing then stays where the server has it, so it is neither lost nor there twice. What can be lost is the *act*
  (the loot has to be taken again), not the thing, but for the body under "Left".
- **While a release is going out:** an old page with the new server is right in the ordinary case and as before in the refused one (it passes the refusal over);
  finding 1502's duplicate stays with an old page, and now also when it went out of the door after the put (9 of 8 rings; the old server dropped that put). **A
  new page (1502) with an old server is worse than before in one case:** a thing the server had just moved, put away on a dead line, and out of the door
  before the line is back, is lost (7 of 8 rings in the test; today's page keeps 8), because the old server drops the put without a word. So the new
  server goes out with or before the new page, and a rollback takes both back, never the server alone.
- **Proof:** `everyplace1500.test.ts`, the stories "1501" (2 shields of 1, 202 of 200, 0 of 1 on the old server); in the Lua runner "finding 1501" (six checks).
  In a browser: s2191 (an amulet taken on the dead line, then out of the door), passed on `65b8c54f`, 24 December, 10:52 UTC.
- **From the review (third commit), page only:** taken *and put away again or dropped* on the same dead line, both refused: the take found nothing in the
  pack to give up, and the put made a second one (2 shields of 1, in the record too). What a refused take could not find is owed now, and the refused
  put or drop that follows pays it. An op of the silence's first two seconds is still waited for (it was forgotten after 10 s, a line is found dead after
  12 s). A put the server had heard is not shown twice in a chest opened right after the reconnect. A trade is settled at its last answer, not at its
  first. Seven checks in the Lua runner, two stories in `everyplace1500.test.ts`; not played.
- **Left:** a chest in a room *between* two doors, both passed on the dead line: refused and undone, so the loot is still in the chest and the player has to go back.
- **Left too:** a body the server cleared away while the line was dead: the take is refused and the loot goes back, but there is no body to take it from
  again, so it is gone (before, the page kept it; the reviewer's test).
- **Checked, no defect:** finding 405, a tab killed with a put in its tail, and the login after it. A put is not kept over a closed page, a reward is: the
  reward is in the pack, once, and nothing is in the chest (four stories).
- **Needs:** a server rebuild and an engine rebake. The server alone fixes the ordinary case (the room the line died in).
