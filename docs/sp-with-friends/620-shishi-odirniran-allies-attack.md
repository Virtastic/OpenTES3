# 620: the player's own side at Shishi and Odirniran attacked on sight

- **Where:** `openmw/apps/openmw/mwscript/aiextensions.cpp` (`noteAiSettingOrder`), `server/src/core/worldstate.ts`.
- **What:** a conversation can start a script that calms NPCs in another cell. Finding 056 sends such a calm to the sim
  peer only for an NPC in the player's sight, so a calm on a distant NPC was applied to the player's own screen and
  nowhere else.
- **Houses:** Theldyn Virith, Edryno Arethi and Aryon start `ShishiOdirniranFights` (HR_ShishiReport 10, HH_Odirniran 10,
  HT_Shishi 10, HT_Odirniran 10). It sets ten NPCs in Shishi and Odirniran, all but one of them AI Fight 90 in the game
  files. The player's own side should stop attacking. It did not, so the people the quest sends the player to talk to
  attacked first: Brerama Selas (HR_ShishiReport 30), Remasa Othril (HH_Odirniran 80 and 90), Milyn Faram (HT_Odirniran 30
  to 60), Faves Andas (HT_Shishi 50). The kills and the final stages still worked.
- **Same cause elsewhere:** the Grand Inquisitor's pass (`PrisonSafe`: four guards), most of the Ald Daedroth witches
  and Ordinators, the four Corprusarium beasts after Divayth Fyr's cure, and Carecalmo, whom Eno Hlaalu calms in the
  conversation itself.
- **Reproduce:** as a Redoran, take HR_ShishiReport from Theldyn Virith, go to Shishi, walk up to Brerama Selas.
- **Who:** everyone on these quests, alone or with friends.
- **Severity:** high: the middle of four house quests could not be played as written.
- **Fix:** the engine reports the calm with the NPC's record id. The server accepts only a calming line the content has,
  from a player in a conversation, and keeps it on the character's record (`PlayerDoc.calms`). It tells the sim peer who
  is calm toward which player (`AvatarCalms`), and the peer uses that value toward that player only
  (`getFightTerm`).
  - Solo: it survives a relog and a restart.
  - Party: members share their calms, so a Redoran and a Telvanni can walk in together (the same choice as finding 056).
  - Strangers: a rival still meets hostile NPCs, as the game intends.
- **Proof:** `server/test/farcalm.test.ts` (5: own calm and relog, a party of two houses, a conversation's own line, refusals;
  it failed before the fix), 3 checks in the Lua runner, C++ syntax check in all modes. Not played yet. Needs an engine rebake and a peer rebuild.
- **Ticket:** OT3-1956.
