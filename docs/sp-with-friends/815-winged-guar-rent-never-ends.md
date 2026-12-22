# 815: a room in the Winged Guar, rented once, was the player's for good

- **Where:** `[sharing] ownLocalScripts` (`server/src/config.ts`); Tribunal.esm `HessionScript`.
- **What:** with script classes off, a room rented for one night in Mournhold's Winged Guar was open again at every later
  login, without paying.
- **Cause:** an innkeeper's script keeps the rent and its day in its own values. With the class table off, the server keeps
  what such a script writes only for the scripts this setting names, as shipped `pub_*`. The rent itself is set in the
  conversation, so it was kept; its end was not. Of the innkeepers who count the days, only Hession's script has another name.
- **Live:** not looked for. It needs `scriptClasses = false`; both deploy templates have it on, where the table does this.
- **Reproduce:** `server/test/rentday815.test.ts` (2 of 2 failed before).
- **Who:** whoever rents there. **Severity:** low (10 gold).
- **Fix:** the shipped setting names `hessionscript` too. A config that sets `ownLocalScripts` itself keeps its own list.
- **Proof:** `rentday815.test.ts`: what a player's game is told to keep, and every innkeeper of the retail files is named.
  The night itself was not played. Server rebuild. OT3-2402.
