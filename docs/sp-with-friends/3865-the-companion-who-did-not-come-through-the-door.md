# 3865: two friends through a door at once, and one of their companions was not to be seen

- **Where:** `server/src/core/worldstate.ts` (`relayVariant`, the crossing of a copy), `server/src/phase/escort.ts` (`beside`).
- **What the player sees:** two friends go through the same door in the same moment, each with somebody who follows them. On the other side one of the two companions is not there, for their own player. He walks beside
  them for the simulator and for the server.
- **Who:** friends who travel together with a companion each. **Severity:** high for them: whenever both are through before their companions, and it lasts until something tells the page of him again.
- **How it was found:** s2222 on the final play build (29 December, 222232): 31 ms between the two, and Calvus Horatius was not on his player's screen for a minute. The day before it was 650 ms, and he was there.
  Played once more on the same build, 62 ms apart: this time Calvus was first and Itermerel was missing (222222).
- **Cause:** a crossing is told to whoever shares the world the companion belongs to, by its name in the room he leaves. The simulator sends the companions after their players one by one. The first one's crossing
  changes that name. Whoever still stands in the room gives the second one the new name; with both players gone nobody did, and the second crossing was told to a world without anybody in it.
- **Fix:** a companion's crossing is always told to those he walks with, whatever the room behind them is called by then. Others hear of it as before.
- **Proof:** `server/test/doorcompanions3866.test.ts` (both through the door before their companions: failed before; one still in the room). s2222 has to pass on the next build. Server only.
- **Ticket:** OT3-3866.
