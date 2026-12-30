# 2203: two friends clicked the same line in the same moment, and the later one has its gift twice

- **Where:** `creditMember` in `server/src/core/quests.ts`.
- **What:** two friends stand at the giver, both with the talk open, both click the line that ends the task. The server hears one first and credits the other with the step and its item. The other one's page has run the line itself
  by then and has the item from it. So they have two.
- **Who:** friends who talk to the same person side by side. **Severity:** low: nobody loses anything.
- **Seen:** on the real server with two model pages: the item is sent each time. That their page keeps its own as well is by reading (`admin.lua` `MP_AdminGive` adds, it does not
  ask). Standing and reputation are not doubled (finding [1282](1282-two-hand-ins-at-once-one-reward-lost.md)).
- **Mended for the most part by finding [2220](2220-same-line-same-moment-two-of-its-item.md)**, which is the same fault: the credited item waits a moment for the page's own report.
- **Fix of the rest (OT3-3358, server):** on a line that stands still for longer than that, the report came after the item was sent. It is not sent now before the line has answered a ping: what the page had said
  by then stands in front of the answer. A line that does not answer is not waited for for ever. It is owed from the first moment, so a session that ends has it in the record.
- **Not on the page, as was planned:** a page knows that its own engine wrote the step, but not whether the line or a script did, and a script gives nothing: it would throw away the only one.
- **Proof:** `sameline2220.test.ts`, "finding 2203", on the real server with model pages. Not run yet on ot3-january, not played.
- **Needs:** a server rebuild.
