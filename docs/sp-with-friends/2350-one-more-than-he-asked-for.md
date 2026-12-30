# 2350: with the friend's added to one's own, whoever asks for exactly so many does not see it

- **What the player notices:** two friends are on the same errand, and one gives the other theirs: "here, take mine too". The one who has asked for it now says nothing about it, or the topic is not in the list.
  With exactly the number asked for it goes on at once.
- **Where:** the game's own lines. Most ask for "at least one"; these ask for "exactly":

| Quest | Thing | Asked for | With one more |
|---|---|---|---|
| `MV_TraderLate` 100 | Rasha's shirts | 5 | Bivale Teneran does not offer the topic |
| `MV_OutcastAshlanders` 100 | Girith's guar hides, when both ashlanders are dead | 10 | he speaks as if there were none (with one of them alive, or both, at least 10 is enough) |
| `BM_WolfGiver` 100 | the innocent heart | 1 | the altar gives its general greeting |
| `MS_Performers` 10 | the script of the play | 1 | Meryn Othralas says nothing about it (by reading; the later line, at 20, does not count) |
| the stock certificate of Raven Rock | `bk_bm_stockcert` | 1 | Carnius Magius does not take it (by reading) |

  Eight more quests stopped the same way for things that are bound (the skooma pipe, the Snow Prince's book, the Emerald Pinetear and others). A friend cannot give those, so nobody comes to two that way.
  Divayth Fyr's topic about the Dwemer piece asks for exactly one, too, and is gone with two; his greeting takes it with any number (by reading), and the piece is common, so a player alone has the same.
- **In the original** one player finds one set, so it never came up.
- **Who:** two friends who put their finds together. **Severity:** low. Nothing is lost and nothing is written. Putting the surplus down makes the line appear, but nobody says so.
- **How to reproduce:** `server/bots/questhands.ts --more`.
- **Fix (OT3-3392):** on a player's page in the online game a line counts no more of these five things than the number asked for (`mwmp/askedfor.hpp`, asked by `mwdialogue/filter.cpp`). The line takes what it always took,
  and the surplus stays in the pack. The miner's picks (`CO_3a`) are left out: they have a line for each number. The single-player game is as it was.
- **Proof of the fix:** `server/test/askedfor2350.test.ts` (the header compiled on its own, the table held against the retail files, the place in the filter). Not built into an engine, not played. The model page of
  `questhands.ts --more` follows the original's rule and still stops at the first three. **Needs:** engine bake (client C++).
- **Seen before the fix:** played on the real server with the retail tables and a model of the page, 91 plans: the first three stop with one more and go on without it. Not played in a browser.
- **What the same tool showed otherwise:** all 207 plans in which a step asks for a thing (244 things) end when a friend brings it, by trade, by the ground, by the ground with a stranger who takes it first, or by a
  letter; also when the friend keeps one, and when the friend stands at the same step. Nothing was lost or there twice. The 135 bound things were refused and stayed where they were.
