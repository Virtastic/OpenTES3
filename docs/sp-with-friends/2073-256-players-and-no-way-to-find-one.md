# 2073: with a full world nobody could be found on the Players page, and each kick drew it anew

- **Where:** `server/web/app.js` `pageConsole`.
- **What:** one row a player, in the order they came, 59 pixels each: about 15,000 pixels for 256 people. No search, no way to read the list again but a
  reload. After a kick or a ban the whole page was drawn anew, the answers under "Output" were gone and the list stood at the top.
- **Who:** the operator on a full evening. **Severity:** medium.
- **Fix (OT3-3186, page):** a search by name, account or place, the list by name, a refresh button; after a press only the list is read again. "find" beside
  a report puts the name into the search.
- **Proof:** in a real Chromium with 256 stand-in players in the world: the page stood in 0.3 s, "Rowan" left one row, the ban kept the search. The page's
  parts are held by `server/test/deskpages2072.test.ts`. Overview, Map, Logs, Metrics, Audit, Signups and Economy also opened with 256 people in the world.
