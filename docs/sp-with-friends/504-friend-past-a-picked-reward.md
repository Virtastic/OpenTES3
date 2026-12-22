# 504: a friend was credited past a line that gives a reward of the character's own, and got nothing

- **Where:** `server/src/core/quests.ts` `creditParty`, `server/tools/scan-quests.mjs`, `server/src/phase/effectcheck.ts`.
- **What:** party credit hands a co-present member on only the items and spells EVERY line that writes the stage gives
  (findings 095, 109). Where the lines give different things, that is nothing, and the credit had moved the member's
  journal past the line. They could never have it.
  - IC29_Crusher 50, the end of the Imperial Cult line: Foe-Grinder or Foe-Quern, by the speaker's Blunt Weapon skill.
  - IC2_Muck 15: one of four spells, the player's choice. At 15 the Chaplain's first line is "already done".
  - Also IL_WidowLand 120, TT_FalseIncarnate 100, HT_AurielBow 100, HT_DwemerLaw 100, HR_LostBanner 100,
    A2_4_MiloPrisonSafe 100: 65 stages in 63 quests, 26 of them the Morag Tong's Sanguine items.
- **A second cause:** a line only a character who was never on the quest can hear counted too. MG_KillTelvanni 100,
  MG_KillNecro2 100 and HH_WinSaryoni 10 give a member the same reward on every line they can get, but the line for
  somebody not on the quest gives less, so the row was empty.
- **Reproduce:** `server/test/questcredit.test.ts` and `questscan.test.ts` "finding 504".
- **Who:** a party member at the stage before, near the writer. **Severity:** high (the reward is lost for good).
- **Fix:** a line whose own test of the quest fails at every stage below no longer counts for the item and spell rows.
  A stage whose remaining lines give different items or spells is listed (phase-quests.json `pick`) and not credited:
  the member keeps their stage, takes the line themselves and gets their own reward, as at an ending that is a choice
  (094). No later stage carries them past it either, also not for two friends in step (471). Gold does not count (the
  helper reward pays the helper).
- **Cost:** the member does that hand-in themselves. Every quest item it needs is lootable per character.
- **Proof:** both tests failed first. On the retail data only `pick` and those three item rows change. Not played. Needs
  the tables and the server rebuilt (peer image), no engine rebake. OT3-2015.
