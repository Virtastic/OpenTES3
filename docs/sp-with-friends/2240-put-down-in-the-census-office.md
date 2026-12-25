# 2240: what a player puts down or away in the Census office is gone after the next login

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`openContainerNow`, `sendContainerOp`), `server/src/core/worldstate.ts` (`spawn`).
- **What the player notices:** in Seyda Neen's Census and Excise Office, the first building with chests a new player knows, they put
  something into a chest or lay it on a table. After the next login, or a reload of the page, it is neither there nor in the pack.
  In the original it lies there for good.
- **How to reproduce:** finish creation, go back into the office, put something into the chest there, leave the game, come back.
- **Who:** whoever uses the office as a store; the prison ship has the same rule, but nobody gets back there. Rare so far: the live log
  since 9 December has one thing laid down there among 1,515 in the whole world (counted, read only); what goes into a chest there
  cannot be counted. **Severity:** medium: few people, but the things are lost for good.
- **Root cause:** the office is each player's own, so that many can make a character at once: nothing done there is told to the server,
  and the page ignores what the server says about it. The put had left the pack and was in no record. The thing on the floor was in
  the server's record, and no page ever showed it.
- **Fix (OT3-3349):** once creation is over the office keeps nothing, and says so at once instead of at the next login. What is put into a
  chest, a body or a companion's pack there comes straight back into the pack, the same stacks with their wear, charge and soul; a
  thing laid on the floor is refused by the server, and the page gives it back. The player reads the lines a refused put and a
  refused drop already have. Creation itself is as it was, the evidence chest too (finding 019), and what a script puts into a chest
  stays in it; what is sold there stays sold. "Creation is over" is the page's own sign (`chargenTick`): a page reloaded in the middle of creation is still in it.
- **Proof:** Lua runner, "finding 2240" (by the real way in: the chest is activated, the thing moved, the frames go by), and
  `server/test/censusoffice2240.test.ts`; both were seen failing without the fix. Not played in a browser.
- **Not covered:** to keep things there as in the original the office would have to be told to the server like any other room, for finished
  characters only. That touches the opening; after the release, if wanted. What was laid down there before stays out of reach.
- **Live (8093645c):** has the fault. **Needs:** an engine bake (client Lua) for the chests, the server image for the floor.
