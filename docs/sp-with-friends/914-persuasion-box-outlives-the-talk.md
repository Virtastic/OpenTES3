# 914: the persuasion box stayed up after the conversation was ended from outside

- **Where:** `openmw/apps/openmw/mwgui/dialogue.hpp` (`PersuasionDialog`), `confirmationdialog.hpp`.
- **What:** finding 605 closes a question ("how many?", which item) together with the window that asked it. The box with
  Admire, Intimidate, Taunt and Bribe is such a question and was not marked as one; nor was the yes/no box ("delete
  this spell?").
- **What the player sees:** the box is open and a friend kills the speaker, a guard arrests the player, an invite or a
  Follow moves them, or they die. The conversation closes, the box stays in the middle of play and takes the keys and
  clicks. A bribe pressed then still costs its gold.
- **How to reproduce:** open Persuasion with an NPC and let a friend kill that NPC.
- **Who:** anyone talking while others play on; in the single-player game the world stands still. **Severity:** medium.
- **Fix (OT3-2423):** both boxes are questions now and go with their window, as Esc would do.
- **Proof:** `countdialog.test.ts` reads that every question box is marked (failed before); syntax gate. The symptom is
  read in the code, not played. Engine rebake.
