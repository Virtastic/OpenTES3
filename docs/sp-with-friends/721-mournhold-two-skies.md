# 721: two friends in Mournhold stood under two different skies

- **Where:** `server/tools/weather-regions.mjs` (the region table), read by `server/src/core/regiontable.ts`
  and `server/src/core/weather.ts`.
- **What:** in Mournhold each player had their own weather: rain for one, a clear sky for the friend
  beside them, for as long as they stayed.
- **Evidence (live, 2026-12-18 20:05:46):** `weather.region_not_here`, region `mournhold region`, from a
  player standing in `mournhold, royal palace: courtyard`.
- **Root cause:** one player in a region holds its weather and the others follow. Since OT3-582 (2026-11-16)
  the server takes a player's word about their region only if its table says that cell is there, and the
  table listed exterior cells only. Mournhold's streets are interior cells that behave like exteriors: they
  have a sky, a region and weather. So nobody ever held Mournhold Region, and each game kept the weather it
  rolled itself.
- **Which cells (all three retail files):** five, all in Tribunal: Godsreach, Great Bazaar, Plaza Brindisi
  Dorom, Royal Palace: Courtyard, Temple Courtyard. No other retail interior has a sky or a region.
- **Reproduce:** two players in Mournhold's streets; compare the weather.
- **Who:** friends (or strangers) in Mournhold together. Alone nothing shows. **Severity:** medium (looks,
  in a whole city).
- **Fix:** the table lists interiors with a sky by name. A room without a sky stays out.
- **Not changed:** a quest's own Mournhold weather (the ash storms) stays the character's own, as decided in
  OT3-278.
- **Proof:** `weather.test.ts` "finding 721": two players in two districts, one holds the region and the other
  hears its rain; and all five districts from the retail files. Both failed before the fix. Not run in a
  browser: s1785 is written and unrun. That the holder's game reads the weather in such a cell was read in
  `weatherbindings.cpp` (`hasWeather`), not run.
- **Needs:** a peer image rebuild (the tables are built into it, and the harness builds its own). No engine
  rebake. OT3-2048.
