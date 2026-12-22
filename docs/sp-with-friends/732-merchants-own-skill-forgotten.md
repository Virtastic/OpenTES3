# 732: a merchant's better prices, set by his own line, were gone after a reload

- **Where:** `quests.lua` (`releaseLock`), `actors.lua` (`noteDisposition`, `MP_ActorDisposition`), `companion.lua`
  (`mpSetStats`), `server/src/core/worldstate.ts` (the talker's `ActorDisposition`), `server/src/core/quests.ts`.
- **What:** four retail lines change the Mercantile of the merchant who says them, and with it every price he asks:
  - Elbert Nermarc, given his stolen notes back (`MS_ScrollSales` 100): `SetMercantile 5`, the discount he promises;
  - Gadayn Andarys, at the ends of the love potion quest (`EB_Unrequited`): +50 (worse), -50 and -30 (better).
- **How to reproduce:** bring Elbert his notes, look at a price, reload the page, look again: the old price.
- **Who:** everybody, alone or with friends. **Severity:** low (two merchants, gold only).
- **Root cause:** prices are worked out on the player's own page. The line changed the skill there and nothing told anybody.
  Only his disposition and his Fight, Flee and Alarm were read when a talk ends.
- **Fix (OT3-2460):** the skill is read at the start and the end of a talk. A change goes out with the disposition (`mc`),
  is kept beside it on the character (a later bribe leaves it alone) and is set again on entering the cell.
- **With a friend:** it is the talker's own, like the disposition. A friend credited with the quest's stage keeps the old prices.
- **What else a line or a script sets on an NPC and no record keeps** (all retail results and scripts read):
  - Attributes, other skills, scale: no line does; the scripts that do run on the peer or are orders (065, 147).
  - `RaiseRank` (Edd Theman, Telvanni Mouth): his own rank name only; no line asks for it. Left.
  - `SetHello` (Urvel Dulni, Gureryne Selvilo, Rigmor Halfhand): how far off they greet; gone after a reload. Left.
  - Services: the game has no script function that changes them.
- **Proof:** `quests.test.ts` "732" (failed before) and five checks in the Lua runner. Not played.
- **Needs:** an engine rebake (client Lua) and a server rebuild. Either order is safe: an old server ignores `mc`, an old
  page sends none.
