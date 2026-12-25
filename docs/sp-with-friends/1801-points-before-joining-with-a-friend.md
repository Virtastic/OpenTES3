# 1801: points with a House or guild one has not joined went only to the one who talked

- **Where:** `creditStanding` in `server/src/core/quests.ts`.
- **What vanilla does:** `ModPCFacRep` counts for anybody, a member or not; the points wait for the day they join (finding 1160 keeps them).
- **What happened:** a friend credited the same stage got its points only as a member of that faction. FG_BeneranBounty 100 and TG_MasterHelm 100
  (Redoran +5), FG_SuranBandits 100 (Hlaalu +5), MV_RunawaySlave 100 (Twin Lamps +10), MV_CultistVictim 100 and the other small quests
  for a House or guild that ask for no membership.
- **What the player sees:** after joining later, one quest more to the first promotion than the friend who did the same quests. Nothing says why.
- **Who:** two friends together, before they join. **Severity:** low.
- **How it was found:** by the comparison described in finding 1800, then read in the code.
- **Fix:** the points are stored with rank 0, which is how finding 1160 stores one's own. Nobody becomes a member by it, a rank is still raised
  for members only, and somebody thrown out gets nothing, as before.
- **Left as it is:** points of one's own with the same faction from the last second, not yet reported when the friend's arrive, are
  overwritten for somebody who is no member (for a member they are added up, finding 1282).
- **Proof:** `points1801.test.ts` (made-up tables and the retail masters) and one check in the Lua runner (the page keeps the points, joins nobody,
  says nothing back). Nothing has run in a browser.
- **Ships with:** a server build. The page needs no change. OT3-2993.
