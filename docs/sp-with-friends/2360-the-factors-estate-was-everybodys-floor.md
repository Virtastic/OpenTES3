# 2360: what the factor laid down in their estate in Raven Rock could be taken by anybody

- **Where:** server `src/plugins/builtin/strongholds.ts` (`ownedHomeAt`, new), `src/server.ts` (`world.ownedHome`).
- **What:** [330](330-stronghold-drops-shared.md) made the floors and shelves of the three strongholds their owner's: a stranger looks and takes nothing, and
  no heap of junk throws a trophy out. The fourth home a quest builds for the player, the East Empire Company's estate for its factor in Raven Rock,
  was left out. Whoever walked in took the display home, and past a hundred things of one's own the first ones went.
- **How to reproduce:** lay something down in the estate; another player in the same room picks it up.
- **Who:** whoever finishes the Raven Rock line and decorates the house. **Severity:** medium (own things lost for good, late in the game).
- **Fix:** the estate counts as a home as the strongholds do. Raven Rock's other rooms stay everybody's. Chests there were never at risk: each character
  has their own contents in every chest.
- **Live:** the build of 2026-12-09 has the same rule (read).
- **Proof:** `server/test/strongholddrops.test.ts`, last case (red before). Played on the real server with models of the page; not in a browser.
- **Ships with:** a server rebuild only. **Ticket:** OT3-3334.
