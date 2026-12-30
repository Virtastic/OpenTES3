# 2746: a friend who still carries the werewolf's blood is credited with being clean: no fault

- **Where:** Korst Wind-Eye after the siege of the Skaal village, `BM_SkaalAttack` 100; party credit (`creditMember` in `server/src/core/quests.ts`). Ticket OT3-3777.
- **What was feared (by reading, 25 December 2026):** two friends have the blood, both at stage 50. One is cured and hears from Korst that they are clean (100); the other stands beside, still ill, and is credited with the same.
- **What happens:** nobody is credited. Between 50 and 100 lies 95, Korst's word to a werewolf. It is one's own (finding [110](110-body-state-stage-party-credited.md)), and credit passes over no such step (`quest.party_credit_gap`, skipped 95).
  Each hears from Korst what is true of them.
- **Shown by:** the test written for the mend, run on the retail files on 27 December 2026: a friend without the blood, whom the mend does not touch, stays at 50 as well.
- **Who does get 100 from a friend:** only somebody at 95 already, a werewolf. Korst sends a werewolf away until they are cured, whatever the journal says.
- **So:** the mend (commits 740039be8, 7e6b071a8) was not taken. Nothing to build.
