# 505: a friend was credited the writer's failure: somebody died in the writer's world only

- **Where:** `server/tools/scan-quests.mjs`, `server/src/phase/effectcheck.ts` (`choiceStages`), used by
  `server/src/core/quests.ts` `creditParty`.
- **What:** many quests have one ending for the thing done and a higher one for somebody who died: TT_CuringTouch 100
  (Lette is cured) and 200 (she died), IL_ProtectEntius 200, IL_RescuePilgrim 200, IL_RescueRagash 200. The one who died
  is the writer's own copy. Until finding 471 the gap rule refused a friend such an ending, because the good one lay
  between. Since 471 a friend who stood where the writer stood skips nothing, so they were credited the failure, with
  their own patient or escort alive, and the quest was over for them.
- **Reproduce:** `server/test/questcredit.test.ts` "finding 505". With the retail tables, eight of the nine Legion, Cult
  and Temple endings tried moved the friend (TT_Compassion 200 did not: 100, a choice, lies
  between; only a friend already at 100 got it).
- **Who:** a party member on the same stage, near the writer. **Severity:** high (the quest fails for good for somebody
  who did nothing). 471 is not live yet, so no player has met it in this form.
- **Fix:** the scanner lists the endings every line of which needs somebody dead whom a lower ending does not need
  (phase-quests.json `byDeath`, 69 endings in 66 quests). The server reads them as endings that are each character's own
  choice (094): never credited, and not passed over by a later credit. The good ending is still shared.
- **Cost:** a few of the 69 are the violent way to succeed rather than a failure (IC28_Urjorad 55, IL_WidowLand 120): the
  friend reports those themselves.
- **Not finding 473:** that rule compares the answers to one question. With it in place the same eight endings still moved the
  friend; one of the 69 (HH_CaptureSpy 120) is in its groups too.
- **Limits:** an ending written by a script's OnDeath, not by a line that asks for the death, is not listed.
- **Proof:** both tests failed first. On the retail data only `byDeath` is new in the tables. Not played. Needs the tables
  and the server rebuilt (peer image), no engine rebake. OT3-2074.
