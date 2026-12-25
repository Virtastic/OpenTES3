# 542: a new lockpick used out of its stack took over the old one's wear

- **Where:** `server/src/core/stalestates.ts` `judgeStaleStates` (every inventory declaration).
- **What:** a player holding one worn item and a stack of new ones of the same record uses a new one.
  The server's record gave that new one the worn one's condition. The player sees it after the next
  login, when the pack is restored from the record: a pick with 24 uses left has 13. The same goes for
  probes, repair tools and the charge of enchanted items that stack.
- **Evidence (live, 2026-12-21):** `state.item_state_raise_unbelieved`,
  `condition:pick_journeyman_01:24->13`, on a player with one used pick who had taken five new ones from
  Arrille's basket 12 minutes before.
- **Root cause:** the engine splits one off a stack when it is used, so the client lists one stack more
  than the record (13, 24 and four new, against 13 and five new) while the count stays the same. The
  judge paired the 13 and the four. The 24 had no partner and no growth to explain it, and was judged
  as a forged stack: against the worst one the record holds.
- **Who:** anyone with a worn and a new item of one kind. Lockpickers above all. **Severity:** medium
  (uses lost for good, and an anomaly noted on an honest player).
- **Fix:** a claimed stack with no partner is a piece of a record stack that still has units over, and is
  judged at that stack's state. The units are counted, so a client cannot claim more new items than the
  record holds, and a piece of a worn stack is as worn as the stack. With no units over it is judged
  against the worst stack, as before.
- **Proof:** `server/test/stalestates.test.ts`, two tests (rule, and through a running server); both
  failed first with 13 for 24. The 19 test files that touch item states pass. Records already lowered
  are not raised again. The relog itself was read, not run. Needs a server rebuild only. OT3-1989.
