# 1852: a friend's fight with Ondres Nerano took him from me before my challenge had begun

- **Where:** `server/tools/scan-quests.mjs` `killStages` (`story-kills.json`, field `from`), read by `storyGoesOnWith` in
  `server/src/core/content-table.ts`.
- **What:** Ondres Nerano's script returns at its top unless HR_HonorChallenge is 50, the duel. His death writes stage 70 only for who stands at
  50. The table did not say so: the scanner knew the guard `if ( GetJournalIndex Q < 40 ) Return` ([567](567-risen-before-the-killers-eyes.md)),
  not the same with `!= 50`. So the server took his death for one that a party member at 10 (sent to him, not yet challenged) had a use
  for, and shared it. The member can never challenge him, never reach 50 and never finish; Athyn Sarethi gives no more duties below 100.
- **How to reproduce:** two Redoran in one party, one at HR_HonorChallenge 50 and one at 10. The first kills Ondres instead of
  letting him yield. He is dead for both.
- **Who:** friends in House Redoran, one a step behind the other, if the duel ends in a death (he yields below 50 health, so a strong
  blow is enough). **Severity:** medium (the House Redoran line stops for that character).
- **Fix (OT3-3052):** the scanner reads `!= N` followed by Return as "from N on". The rule of finding
  [1181](1181-friend-a-step-behind-lost-the-quarry.md) then keeps him alive in the friend's story. In the retail scripts his is the only one
  that asks this way about a death.
- **Proof:** `questaudit-sides.test.ts` "finding 1181" (his row, retail files) and `questscan.test.ts` "the one stage at which a script does
  not return at its top"; both failed before. Not played.
- **Ships with:** a peer image build (tables). No engine rebake. In the live build 8093645c every such death is shared (1180 and 1181 are not live).
