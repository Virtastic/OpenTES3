# 517: an NPC told to walk away stayed put because another player logged out

- **Where:** server `src/core/scriptorders.ts` (`defer`).
- **What:** when a dialogue tells a quest NPC to walk somewhere while someone else is talking to that NPC,
  the server holds the order until the conversation ends (two minutes at most). It held one order per NPC.
  A second player's order replaced the first, and if the second player then logged out, both were lost.
- **Reproduce:** `scriptorders.test.ts` "finding 517": two orders wait, the second player leaves, the
  conversation ends, and nothing is sent.
- **Who:** three or more players at one quest NPC, where one of them logs out in those two minutes.
- **Severity:** low (rare; the dialogue does not give the order again).
- **Fix:** held orders are kept per player. There is one body, so one order goes out: the newest whose
  player is still in reach.
- **Proof:** the test failed first and passes. Needs a server rebuild. OT3-2035.
