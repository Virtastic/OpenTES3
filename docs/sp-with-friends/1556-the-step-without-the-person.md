# 1556: the journal had the step, and the person it is about still stood in the old place

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (what a page keeps for the next one), `server/src/phase/stageenable.ts` (what the server derives from a stage).
- **What the player notices.** A line of dialogue writes a quest step and, in the same breath, puts somebody elsewhere or takes them away. Caius's orders after the Corprus cure send you to look for
  Mehra Milo and put her in the prison of the Ministry of Truth. The connection dies, the player reloads the page (or the page closes in that second): the journal has the step, the prison
  is empty, and she stands in the Library as before. Her words about the lost prophecies are only said in the prison.
- **Who:** everybody, alone or with friends. Rare: the page has to go between the two reports, or on a line that is already dead.
  **Severity:** high for whoever it hits (main quest; no way back but staff).
- **Why.** The page stores the steps it could not send, and since findings 1156, 1159, 1162 and 1446 also the started scripts, the rewards, the script's numbers and who follows. A `PositionCell`
  or a `Disable` was not stored. The server derives only the `Enable` of a step (OT3-676).
- **How many (retail files):** 52 such acts, 10 of them moves: Mehra Milo (A2_4_MiloGone 1), Korst Wind-Eye at Lake Fjalding and Tharsten Heart-Fang (BM_Draugr 20 and 100), five people of Raven Rock (CO_13 5),
  Edd Theman, Minabibi Assardarainat. The other 42 are people and things that leave at the end of an errand.
- **Fix (OT3-2888, server):** the tables name the step and the act, so the server does it itself: at once for a step that an earlier page left behind, and at the login for a character
  who has the step and nothing at all on record about that person. This also repairs those it has already happened to (33 of the 52; for 6 of the 33, who were shown by an earlier step of
  the same errand, that earlier step is on record and the login leaves them).
  Only what every line that writes the step does in the same words, with no condition, to somebody with one place in the world. A login leaves the person alone if anything the tables list
  may have moved, shown, hidden or killed them since.
  It also moves somebody only while that step is the quest's last, and never takes away anybody who sells or trains: Odral Helvi, Ranis Athrys (both also give errands), Sovor Trandel,
  Tarvyn Faren, Adusamsi Assurnarairan. In the original they are gone for good after the step; a character who still has them because the report was lost may be in the middle of an errand of
  theirs, so nobody finds them gone at the first login after the release. When the step itself comes from a closed page, they go as in the original.
- **Not covered:** acts that only some of the lines writing a step do (among them A1_6 Duvianus, BM_BearHunt1 105, FG_TongueToad 100, HH_Stronghold 150); somebody killed by the line itself (BM_Draugr 85 and 90,
  TR_DBHunt 100) and a door it locks (MS_BattleBots2 1). Read only.
- **Proof:** `server/test/stageenable.test.ts` ("finding 1556": the step from the closed page; the page closed between the two; nobody else sees it) and `lostscript1550.test.ts` (the retail tables name the three
  main-quest moves). With the new part switched off both of the first tests fail. Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.
