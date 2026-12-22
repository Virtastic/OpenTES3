# 082: A party member who follows the leader's strider or boat trip spends none of its hours

- **Where:** `openmw/files/data/scripts/mp/player.lua` (the travel watch, `MP_TravelRest`),
  `shared.lua` (`travelHours`), `global.lua` (`mpSocial`, `MP_PartyFollowGo`),
  `server/src/core/social.ts` (`PartyTravel`, `partyTravel`, `offerFollow`, `partyFollow`) (OT3-1524).
- **What vanilla assumes:** one traveller. The Travel window, from an exterior NPC (a strider or a
  boat), rests and advances the player by `floor(flat distance / fTravelTimeMult)` hours
  (`mwgui/travelwindow.cpp`: `rest(hours, true)`, `advanceTime(hours)`); a guild guide takes none.
- **What happened with two:** the leader's trip moved the leader's personal clock (world.lua sees the
  jump and files it as a rest) and healed them on the way. A member who accepted "follow the leader"
  was teleported by Lua (`PartyFollowGo`) with no hours: their clock stayed hours behind the leader's,
  so time-of-day quest steps, "come back tomorrow", shop hours and NPC schedules disagreed between
  the two friends standing side by side, and the member arrived unhealed by the journey.
- **Who / severity:** low. Any party taking a strider or a boat together.
- **Fix (unbaked: engine Lua + server):** the leader's client records where the trip started and
  whether from an exterior when the Travel window opens, and sends the trip's hours with `PartyTravel`
  (`shared.travelHours`, bounded 0..24). The server clamps them (`travelHours`), keeps them on the
  offer and hands them in `PartyFollowGo` (never on a summon, which is no trip). The member's player
  script rests them as the window would (`mp.restHours(hours, true)`), banking the heal into the
  identity claim as the sleep: hook does; the clock jump reaches the server as the member's personal
  rest. An older client sends no hours: nothing changes.
- **Proof:** `server/test/partytravel-honest.test.ts` (4 new cases: strider 3 h, a claim clamped to
  24, a guide's 0 h and an older client carry none; the 3 h and clamp cases fail on the old code);
  Lua runner, 7 `finding 082` checks (the hours formula and the wiring).
- **Needs:** an engine rebake (client Lua) and a peer (tier2) rebuild.
