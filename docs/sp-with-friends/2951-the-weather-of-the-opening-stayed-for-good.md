# 2951: a new character alone kept the weather of the opening

- **Where:** `world.lua` (`tickPersonalSky`, `tickWeather`), `server/src/core/weather.ts` (`ownSkyOver`). Ticket OT3-3838.
- **What the original does:** a script's `ChangeWeather` lasts until the region rolls its next weather, twenty hours at most.
- **What the player sees:** the opening sets the weather of the Bitter Coast. For a new character who holds that region's weather (nobody else there, or the first of
  the players there, with the simulator's own body elsewhere) it never changed again: whenever the region rolled, the page asked for the opening's weather once more.
  Such a holder also says no weather, so nobody else there got a new one from them.
- **Root cause:** the page let its own weather go only when the shared one moved on, and for the holder nobody moves it.
- **Who:** new players on the Bitter Coast; any quest that changes the weather. **Severity:** low to medium.
- **Fix:** once the engine has settled on our weather and then turns to another, in a region we hold, that is the region's roll: ours is over, and the new one is said to
  everybody. The server drops the character's own with it, or the next join would bring it back. Skies whose chances a quest changed (`ModRegion`) are as before.
  Over the region's border and back within one change of weather the sky still turns to the neighbour's: that is no roll. Nothing is judged while the character stands in
  another region than the one last looked at, and after every border our weather has to settle again first (found by the second reader of the first version).
- **Proof:** Lua runner "finding 2951", `modregion.test.ts`, both red before. Read, not seen live: the log of 25 to 27 December has 68 minutes in which nobody said
  the Bitter Coast's weather with a new character there, but they were in the ship, where there is no sky. Engine image and server image.
