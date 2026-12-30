# 2952: a weather that was over came back with the next join

- **Where:** `server/src/core/weather.ts` (`ownOverrides`, `keepMoved`). Ticket OT3-3838.
- **What the player sees:** a script had changed the weather for them (the opening does it for every new character). The shared weather moved on, and their page followed it.
  Then a reconnect, a login or the beginning or end of a party within the hour: the script's weather is back, a friend beside them stands under another, until the shared one
  changes again (up to 40 minutes).
- **Root cause:** the page ends a `ChangeWeather` when the shared weather moves on. The server only knew "an hour", and said it again.
- **Who:** new players in their first hour above all. **Severity:** low.
- **Fix:** the server keeps with each region when it last began to turn to another weather (`movedAt` in the stored weather; an older server ignores it). A `ChangeWeather`
  from before that is over. Not where the character's quest changed the region's chances: there the page follows no shared weather.
- **Proof:** `modregion.test.ts`, red before. Live 26 December: two joins of one player fit it, but two characters of one name make it uncertain. Server image. Live has the fault.
