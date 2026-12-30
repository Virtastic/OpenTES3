# 2668: a bribe was paid at once and worked only from the goodbye on

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`tellTalkSoFar`, `releaseLock`), `actors.lua` (`noteTalkSoFar`), the engine's
  `mwdialogue/dialoguemanagerimp.cpp` (`settledDisposition`).
- **What the player notices:** they bribe somebody, or win them over with compliments or with what a quest line says, and close the page with the
  conversation still open, or it crashes or loses its line for good. The gold is gone and the person thinks of them as before.
- **Who is affected:** everybody, alone or with friends, who does not say goodbye. **Severity:** low to medium: up to 1,000 gold, and the gap is
  not a moment but the rest of the talk. No quest is lost for good: they can be won over again. Live has it.
- **Root cause:** the gold leaves with the next look at the pack ([040](040-tab-closed-mid-barter-or-after-training.md)). What a talk changed in somebody's opinion was compared and told only at its end,
  because only the goodbye takes back the passing part of a bribe, and the page could not tell the two parts apart.
- **Fix (OT3-3642):** the engine says what a goodbye now would leave, by the goodbye's own sum and without changing anything. The page looks four
  times a second and tells the server when the figure is another one. The goodbye still has the last word. The server took such a word during a talk
  already, within the same bounds. Its own word about the standing in the middle of a talk ([1703](1703-the-bribe-taken-back-mid-talk.md)) now has a part of the talk in it, which is not counted twice.
- **Left as it is:** a changed Fight or Flee and a merchant's skill (732) still go out at the goodbye: told during the talk, he would attack over the
  open window. On a line that is already dead, a closed page loses the standing as before.
- **Proof:** 17 checks in the Lua runner; `server/test/settled2503.test.ts` compiles the engine's own functions and compares the two sums; scenario s2444
  with `server/test/s2444plan.test.ts`. Written, not run. Not played.
- **Needs:** an engine rebake (C++ and client Lua). An older engine tells at the goodbye, as before. **Related:** 040, 883, 1703, 2503, 2667.
