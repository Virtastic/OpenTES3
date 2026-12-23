# 1494: the repair at the login could send a werewolf to the Wild Hunt a second time, and it missed half of Gaenor's quest

- **Where:** `server/src/core/stuckrepair.ts`, the rules of [1550](1550-the-stage-without-its-script.md) and [1551](1551-the-werewolf-who-lost-a-dream.md). Found
  in their review, before anybody had them.
- **What the player would have noticed (werewolf):** the next night they stand in Mortrag Glacier again, away from wherever they were, also when the Wild
  Hunt was over long ago.
- **What the player notices (Gaenor):** they struck Gaenor in Mournhold, he vanished, and he never comes back with his armour. The journal stays at 15 or 20.
- **Who:** a werewolf who lost the count of their dreams (986) at the last dream, or lost it altogether; whoever lost Gaenor's timer (1156) and struck him
  after that. **Severity:** high for each of them, and rare.
- **Root cause:** `WereChangeScript` carries the character to the glacier at `dreamcount` 3 with BM_FrostGiant2 100, and writes BM_WildHunt 25 and
  `dreamcount` 4 in the same go. The repair knew the first three dreams only, so it raised a lost count to 3 and left a 3 that should be 4.
  `GaenorTimer` runs from MS_Natural 10 until he is back at 25; the repair asked for 10 exactly.
- **Fix (OT3-2777):** the count is 4 when 25 was ever in the journal, and when a lost count is mended with the hunt begun (20 or more). Gaenor's timer is
  started at 10, 15 and 20.
- **As in the original:** a werewolf at count 3 who asked Korst for his plan (10, 15) is still taken there by the dream.
- **Proof:** `server/test/lostscript1550.test.ts`, failed before. The game's own script plays the next night for every dream, with its count lost altogether and in
  part, and the hunt not begun, open, just over and long over: nobody is carried off whom the count that belongs there would not carry. Read and tested, not played.
- **Needs:** a server rebuild, together with 1550 and 1551.
