# 2203: two friends clicked the same line in the same moment, and the later one has its gift twice

- **Where:** `creditMember` in `server/src/core/quests.ts`.
- **What:** two friends stand at the giver, both with the talk open, both click the line that ends the task. The server hears one first and credits the other with the step and its item. The other one's page has run the line itself
  by then and has the item from it. So they have two.
- **Who:** friends who talk to the same person side by side. The window is as long as the later line is late: a fraction of a second as a rule, a few seconds on a slow line. **Severity:** low: nobody loses anything.
- **Seen:** on the real server with two model pages, the second word 0, 300 and 1000 ms after the first: the item is sent each time. That their page keeps its own as well is by reading (`admin.lua` `MP_AdminGive` adds, it does not
  ask). Standing and reputation are not doubled (finding [1282](1282-two-hand-ins-at-once-one-reward-lost.md)).
- **Open (OT3-3358):** the clean mend is on the page, as 1282 did it for standing: an item that comes for a step its own engine wrote is not added. That is client Lua, closed for this release. On the server the late word looks the same
  as the page's echo of the credit, so nothing there can tell them apart.
