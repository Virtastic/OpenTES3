# 1857: one friend lied to Trebonius about Ranis Athrys, and it was both friends' word

- **Where:** `server/tools/scan-quests.mjs`, `SLIP_STAGES` (`phase-quests.json` `slips`), rule 8a of [party-credit-rules.md](party-credit-rules.md).
- **What:** Ranis sends you to find a Telvanni spy (MG_SpyCatch). You can tell Trebonius the truth, or lie that Ranis is the spy. The lie ends the quest at 110 and
  takes Ranis away. It was credited to a friend at the same step: their journal said they had denounced her, and she was gone for them too.
- **What the friend lost:** Ranis's reward (two scrolls of a summoned Golden Saint and a Daedric dagger that traps souls), and whatever else she still had for them: she gives
  the guild's early work in Balmora.
- **In the original:** the lie is one answer out of two, and nobody alone gets it unasked.
- **Why it was missed:** finding [094](094-party-credit-makes-dialogue-choice.md) knows a choice by two answers that write different stages. The truthful answer writes none: Ranis writes 100 later.
- **How many:** one in the retail files. The other endings that only an answer gives and that shut another one (nine quests) were read: they hang on what was brought, who
  died, the player's health or the only answer there is ("Continue"), not on a second answer.
- **How to reproduce:** two Mages Guild members in one party at MG_SpyCatch 80, together at Trebonius. One tells the lie.
- **Who:** friends in one party on this quest. **Severity:** medium.
- **Fix (OT3-3147):** the stage is on the list of finding [1851](1851-a-friends-mistake-was-mine-too.md): it stays the liar's. The friend goes to Ranis and gets 100.
- **Proof:** `server/test/slips1851.test.ts` on the retail files, through the server's credit code. Not played.
- **Not repaired:** who was already moved keeps the stage.
- **Ships with:** a peer image build (tables). No engine rebake.
