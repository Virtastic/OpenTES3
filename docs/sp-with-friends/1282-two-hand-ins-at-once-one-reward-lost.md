# 1282: two friends hand in to the same guild master at once, and one reward is lost

- **Where:** `server/src/core/quests.ts` (`creditStanding`, `faction`), `openmw/files/data/scripts/mp/quests.lua`
  (`MP_FactionUpdate`).
- **What the player sees:** two members of a party stand at the same steward. One hands in a quest both are on, the other
  hands in one of their own in the same second. The second player ends up with one of the two rewards: 5 or 10
  reputation short, or a rank short. The quests are closed, so nothing gives it again.
- **Who:** friends in the same faction who hand in together. **Severity:** medium (a small, permanent loss, in a window of about
  a second; longer on a slow connection). Not looked for in the live log.
- **Root cause:** party credit (finding 086) sent rank and reputation as the server had them. The client reports its own
  changes once a second, so those numbers could lack its latest one, and it wrote them over what it had. A report already
  on its way did the opposite: it wrote over the credit on the server.
- **Fix:** the message also carries the gift alone and the step it is for. The client adds it to what it has and tells the server
  if the sum is not what the server holds. Nothing is added when its own engine wrote that step (its reward came with it), or
  when the guild threw the player out in between. Never past the last rank. A rank given this way needs no other
  cause when the client says it back within 30 s, or `factionCheck` would have marked or refused it.
- **Proof:** Lua runner, the `finding 1282` checks (four fail without the client half); `factioncheck.test.ts`, `finding 1282` (fails
  without the server half); `questcredit.test.ts`. Not played.
- **Not covered:** a credit whose message is lost with the connection, while the client holds an unsent change of its own.
- **Needs:** an engine rebake and a server rebuild; either half alone behaves as before. Plane OT3-2454.
