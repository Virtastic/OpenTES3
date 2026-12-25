# 703: a player away while an NPC walked where their quest sent it never heard that it arrived (OT3-2013)

- **Where:** `ActorAI` `done` (`server/src/core/worldstate.ts`), AI orders (`server/src/core/scriptorders.ts`),
  `scripts/mp/actors.lua`. 32 client-class retail scripts poll `GetAiPackageDone`, among them `karrodMovement`,
  `lookoutScript` (Fargoth), `hentusTravel` and `hunter2Script`.
- **What:** a script on the character's client sends an NPC somewhere and waits for `GetAiPackageDone`. The walk is the
  sim peer's. When it is over the peer says so once, and the server passed that on to the clients that saw the cell at
  that moment. A player who was away then (page closed, connection lost, a step outside while somebody else kept the
  room awake) came back with the script where it was (its locals are restored, OT3-278), waiting for good.
- **Example:** Helseth's Champion (Tribunal main quest). `karrodMovement` sends six of the court to the walls and starts
  the duel when all six have arrived. Until the duel is won the throne room's doors say "This door has been barred from
  the outside while the duel is in progress". Reload during that walk and Karrod never attacks. The way out is to attack
  him first.
- **Reproduce:** class table on; TR_Champion 70, "fight my champion", reload the page while the court walks, with
  another player in the room.
- **Who:** whoever drops out during such a walk. **Severity:** medium: rare, and it stops a main quest. Only with
  `[sharing] scriptClasses` on: with it off the server takes no such orders.
- **Root cause:** an answer to one character's script was treated as an event of the room.
- **Fix:** the server keeps, per character, the actors their scripts gave an AI package and whether it is done
  (`core/aiwaits.ts`), and says it again with the cell's state until that character's next order to the actor. Only the
  one who gave the order hears it. The client keeps the word until the actor is a puppet there (up to 60 s); before, it
  dropped it.
- **Not fixed here:** a restart of the server or the peer during the walk. The order dies with the peer's run and nothing
  gives it again. That is finding 1476.
- **Proof:** `server/test/aidoneowed.test.ts` (a real server, relogs: both failed before) and the Lua runner's "finding
  703" (failed before). The duel itself was only read, not played.
- **Needs:** engine rebake (client Lua) and peer rebuild (server).
