# 501: a friend's vow of silence was put on the party, and the next word to anyone failed the quest

- **Where:** `server/src/core/quests.ts` `creditParty`, fed by `server/tools/scan-quests.mjs` (phase-quests.json `journey`).
- **What:** TT_SanctusShrine 20 is a promise: Endryn Llethan asks for the vow (Choice 1) or a delay (Choice 2). From 20
  until the shrine lifts it (50), the first greeting line of every NPC in the game writes 70, the failure (hand-in 110:
  no reputation and none of the four skill books). The "delay" answer writes no stage, so the scanner saw no choice
  between two stages, and party credit copied 20 to a member standing at 10 beside the one who took the vow. That
  member's next conversation, with the giver to take the vow themselves for instance, ended the quest for good.
- **Reproduce:** two party members on stage 10 in the High Fane; one takes the vow; the other talks to anybody.
- **Who:** a party doing the Temple line together. **Severity:** medium (a quest and its rewards lost, silently).
- **Fix:** `vowStages`: a stage at which a greeting with no speaker filter, gated on the quest's own journal alone, writes
  another stage of the quest is the member's own to take. It joins the `journey` list (finding 111), which party
  credit skips and never jumps over. The shrine's own 50 is still shared by members who are both under the vow.
- **Proof:** `server/test/questscan.test.ts` "finding 501" (failed first); `questcredit.test.ts` "finding 111" holds the
  credit side of the list. On the retail data TT_SanctusShrine 20 is the only stage it finds and the only row that
  changes. Needs the tables rebuilt (peer image), no engine rebake. Not played. OT3-1947.
- **Correction (finding 1851):** this file said that a friend who breaks their own vow (70) does not break yours. That was true only at 20
  and only until finding 471. See [1851](1851-a-friends-mistake-was-mine-too.md).
