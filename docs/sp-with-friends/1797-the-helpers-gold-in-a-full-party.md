# 1797: a full party that takes a quest together is paid the helper's gold five times each

- **Where:** `server/src/core/helperrewards.ts` (`reward`), called from `quests.ts` `creditParty`.
- **What:** a friend beside you who gets nothing from your quest step is paid 40 gold for helping (OT3-91). It is counted per friend
  who reaches the step. Six friends who all take one quest from its giver are each paid for the other five.
- **Reproduce:** a party of six, everybody takes the same quest within a minute.
- **Seen by each of the six:** 200 gold instead of the 40 that one of two friends gets, and five lines "... reached a stage you helped
  with" in the chat. After three quests taken like that the day's 600 are used up, so helping or reviving somebody later that evening
  pays nothing.
- **Who is affected:** parties of three to six. **Severity:** medium.
- **Mended behind a switch** (decided by the maintainer on 24 December): `[rules] helperGold = "step"`. A step that several of a party reach within ten minutes is one step helped with: 40 gold once, one line. Two friends are paid as before. The default
  is `"friend"`, today's rule, because the release's test plans hold it for parties of four (`questcredit.test.ts`,
  the plans of s996 and the playtest). When the switch is turned on, those plans change with it.
- **With `"step"`, and meant so:** the step is paid once, at the rate of whoever reaches it first. If that is a peer, a novice who reaches it within ten minutes brings no mentor's 20 on top.
- **Ten friends, one evening:** the same test file plays ten friends as two parties (six and four) on the real server with a scripted
  simulator: a fight with one far away, one leaving in the middle and the leader dropping out and returning; a body for each; an
  escort and a door. No other fault there.

  | per friend, messages (KB) | 2 | 5 | 10 as 6 + 4 | 10 in one party (not allowed today) |
  |---|---|---|---|---|
  | standing together, 4 s | 2 (0.2) | 2 (0.8) | 2 (0.9) | 2 (1.8) |
  | one opponent dies | 6 (0.5) | 9 (0.9) | 11 (1.1) | 14 (1.4) |
  | all go through a door | 9 (0.7) | 16 (1.6) | 30 (2.2) | 29 (3.0) |
  | private copies the simulator runs for that fight | 1 | 1 | 2 | 1 |

  Only events are counted, not the movement stream, and the test's cell is nearly empty.
- **Proof:** `server/test/tenfriends1797.test.ts`, which holds today's rule and the new one; `helperrewards.test.ts`. Not played.
- **Needs:** peer image only. OT3-3029.
