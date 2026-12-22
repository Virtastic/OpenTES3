# 639: a page reload during Ingmar's duel lost his quest

- **Where:** `openmw/files/data/scripts/mp/` `actors.lua` (`noteHitPos`, the health report), `variants.lua` (a private
  copy's report), `puppet.lua` `MP_Stats`; `server/src/core/worldstate.ts` `boundHitPos`. Left open by [633](633-ingmar-draugr-blow.md).
- **What:** the draugr's script writes BM_Ingmar 40 ("you interfered") when its health falls and Ingmar's sword did not
  land. After a reload the draugr stands whole on the player's screen, and the first health report lowers it to the
  simulator's value. Most reports name no weapon (they are sent when fatigue changes too), so that fall read as the
  player's own blow: 40, and stages 50, 60 and 100 (the belt) out of reach. A friend with the quest who walks in
  during the duel met the same.
- **Who:** anybody who reloads, drops or walks in during that duel. **Severity:** medium: rare, but the quest is lost.
- **Fix (OT3-2283):** the simulator remembers what an NPC last wounded an actor with (a player's blow clears it) and says so in
  every health report of a wounded actor (`was`). The watcher's copy uses it only for the first report it hears.
- **Proof:** Lua runner, "finding 639" (4 checks), `actorhitpos.test.ts` (the name is bounded). The old code fails both. Not
  played in a browser.
- **Ships with:** engine rebake and peer rebuild. With only one of them it behaves as before.
