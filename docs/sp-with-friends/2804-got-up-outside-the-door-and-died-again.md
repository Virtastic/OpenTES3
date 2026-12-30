# 2804: got up outside the town door, and what had killed them was outside

- **Where:** `respawnNow` (`server/src/plugins/builtin/respawn.ts`): the place of the return is outside the last town door they went in by.
- **What:** three kinds of player are killed there again, after every wait of a minute.
  - **A vampire while the sun is up:** 5 health a second, 6 to 10 seconds to reach a door. Whoever is not at the keyboard dies every minute until dusk,
    in the worst case for about 24 minutes. Known and left in [dying-in-a-story-fight.md](dying-in-a-story-fight.md).
  - **A bounty of 5000 or more:** guards do not arrest any more, they attack on sight, and stand in every street.
  - **Whoever fell close to that door:** the enemy still stands there ([2430](2430-killed-again-at-the-respawn-point.md): one assassin, four deaths in 12 minutes).
- **Who:** few players, but the same ones again and again. Alone and with friends. Nothing is lost but time; from level 5 on they get up with half the bars. **Severity:** medium.
- **Mend (OT3-3759), behind a switch that is off:** `[rules] respawnInside = true`: in these three cases they get up behind that door, where it put them down when they
  went in. Never in the building they died in. The hour is that of the sky they see; close is 3,000 units, outdoors. The place itself is kept from the next time they
  go in by a town door, so a record of today has it after one door. A respawn there is no walk through the door: the spot of the death does not become the town's
  point (`noteShrine`, `server/src/net/connection.ts`).
- **What stays:** guards inside a building attack a wanted player too. They then come back outside, as before.
- **Proof:** `server/test/comeback2804.test.ts`. Not run, not played. **Needs:** the server only.
- **Advice:** switch it on, with `respawnGraceSeconds` (2430) and `wolfDeathEndsNight` (2501).
