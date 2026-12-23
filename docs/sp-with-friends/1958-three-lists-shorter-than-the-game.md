# 1958: after a long game the character was forgotten: by whom they had won over, by whom they had met, and by the things they carry

- **Where:** `server/src/core/quests.ts` MAX_DISPOSITIONS, MAX_ITEM_VAR_ITEMS; `server/src/core/playerstate.ts` MAX_TALKED_TO.
- **What the player notices,** each without a word:
  - **Goodwill.** The server kept what 500 people think of a character. With the 501st bribe, taunt, favour or quest result, the one changed longest
    ago was dropped, and at the next login that person was as cool as to a stranger. Prices, lines that ask for a disposition, and the way to a bribe hang on it.
  - **Acquaintance.** 2,048 people were remembered as met. Whoever had been met first greeted the character as a newcomer again ("first meeting" lines).
  - **Things with a memory** (the Ring of Hircine, the vampire amulets, the writs' books, Keening): 64 carried kinds were kept. The 65th was not, so its script began from zero at the
    next login (finding 594 is what that does with the ring).
- **Who:** long games, alone or with friends. **Severity:** low to medium.
- **Root cause:** the limits were guesses. Counted in the three content files: 3,441 people are placed, and 127 kinds of things a character can carry have a script that remembers something.
- **Fix:** 4,096 people in both lists, 256 things. A record with all of it filled is about 0.4 MB larger; the warning for large records is at 2 MB.
- **Proof:** `server/test/longgamelists1958.test.ts`: a character who has met everybody and carries everything does one thing more; without the fix all three lists lose, with it none.
  Run on the real server with a bot. **Not played.**
- **Status:** fixed (OT3-3389). Server rebuild only. The live build (8093645c) has the fault.
