# 112: Under partyCredit = "any", the stage after a skipped one jumped the friend past it (OT3-1569)

- **Where:** `server/src/core/quests.ts` (`creditParty`, new `ownStagesCrossed`).
- **What happened:** findings 093/108/110/111 refuse to credit a stage that is the member's own (an ending
  choice, a dream, a body-state stage, a journey). With `[rules] partyCredit = "any"` the writer's NEXT stage was
  still copied, past it: A and B at TR_SothaSil 10, A is sent to the Clockwork City (20, refused for B), A's 50
  there moved B's journal to 50 while B stood in Mournhold, past Almalexia's `== 10` offer: B never got in.
- **Who / severity:** low. Only an operator who sets `"any"`; the default `"adjacent"` refuses every jump (gap).
- **Fix (unbaked: peer):** under any rule but 'adjacent', a jump over a stage rules 093/108/110/111 keep is
  refused with the helper reward and no chat line (the HUD stays vanilla); the other if/else arm (OT3-1463) is
  not crossed. Once the member reaches that stage themselves, credit resumes.
- **Proof:** `server/test/questcredit.test.ts` "party credit 'any' never jumps a friend past a stage the skips
  keep theirs (finding 112)"; fails on the old `quests.ts` ("not moved past the trip they still have to take").
- **Audit:** every rule and its retail count is in [party-credit-rules.md](party-credit-rules.md).
