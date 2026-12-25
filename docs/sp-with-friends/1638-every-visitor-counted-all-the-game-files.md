# 1638: after a restart each visitor started their own count of all 7000 game files, and nobody got an answer for a minute

- **Where:** `server/src/net/mwdata-routes.ts`, `/mwdata-manifest.json` (and the list of mods beside it).
- **What:** the list of the game files is kept once it is made. Whoever asked before that started the whole walk again: 7168 files, one
  look at the disk after the other. With 200 visitors that is 1.4 million looks, side by side, and all of them end late.
- **Measured, the real gateway and world, everybody at the same instant, busy laptop:** 20 visitors 12.5 s, 200 visitors **65 s** until the
  first answer. Every other address answered within 5 s in the same run.
- **What a player sees:** the front page asks this address whether the account may use the server's copy of the game, gives up after 6 s and
  then does not offer it. The way into the game asks it again.
- **Who:** the first visitors after each start of the gateway, so everybody on release night. **Severity:** high for those minutes. The live
  version has it. How long it takes there depends on the disk and on the number of files; not measured.
- **Fix (OT3-2907, server rebuild):** one walk for all who ask at the same time, and the gateway makes it when it starts, before the first visitor.
- **After, the same run with 200:** 1.4 s for half of them, 1.7 s for the slowest; the gateway worked 14 s instead of 56 s.
- **Proof:** `server/test/manifestonce1638.test.ts` (30 walks for 30 visitors before, 1 now); `mwdata-serve`, `mwdata-signin` and `mwdatarush1630` as before.
