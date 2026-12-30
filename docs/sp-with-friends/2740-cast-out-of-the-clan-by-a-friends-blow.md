# 2740: my friend kills one of the clan's cattle, and I am cast out for good

- **Where:** `storyGoesOnWith` in `server/src/core/content-table.ts` (whose death it is, findings [1180](1180-friend-lost-the-giver-my-quest-killed.md) and [2332](2332-who-must-live-dies-by-a-friends-hand.md)).
- **State:** mended on its own branch for after 1 January (OT3-3684); written, not run, not played. The live release has the fault.
- **What happens:** a vampire has served the clan and may feed on its cattle. A friend in the party who has no part in that quest kills one of them. The vampire struck no blow, but the death is theirs as well, and
  their own page writes that they have broken the clan's rule. They may not feed any more, and the clan attacks them on sight. Nothing in the game takes that back.

| clan | quest | the right | cast out |
|---|---|---|---|
| Aundae | VA_VampHunter | 100 | 110 |
| Berne | VA_VampCountess | 60 | 70 |
| Quarra | VA_VampAmulet | 40 | 50 |

- **Who:** a vampire with that right, and a friend in the same party in the same place: a human, a vampire of another clan, or one of the same clan who has not earned the right yet. A stranger's blow does nothing to them.
  **Severity:** medium: few get that far, but it cannot be undone in play.
- **Why:** the rule keeps for me whom my quest still needs, and asks only about quests under way. The right to feed is itself an end of the quest, so nothing asked.
- **In the original:** the death of any of the cattle costs the right, whoever killed them. The friend is another player, so this follows 2332: what a friend does wrong is theirs.
- **Fix:** if a death takes back an end that somebody already has, they keep out of it. If whoever struck has the same right, both lose it, as with every death on one quest; with `[rules] partyFailure = "killer"` only the
  killer does. Whoever strikes the blow loses the right as before. The stage itself was never handed on by party credit (it is behind a test of the vampire's own body).
- **The same question of every other quest.** Of all people and creatures whose death moves a quest on, 360 cases begin at an end of that quest. Only the cattle take something back:
  - Holmar, Thrud, Dilborn, Geon Auline and others still have a word to say at that point and were kept already.
  - Graring, Falco, the miners, Tul: their scripts write nothing any more once the quest is over.
  - Svenja and Baro are gone from the world of whoever has finished, and a death that did not happen in my own world is not mine (finding 066).
  - The rest changes a line of the journal and nothing else.
  - Rights lost by a word and not by a death: finding [2741](2741-my-friend-admitted-that-irarak-lives.md).
- **Proof:** `mustlive2332.test.ts`, three tests "2740" (a placed one, one's own blow, a spawned one as in the game); `questaudit-sides.test.ts`, "finding 2740" (all 19 of the cattle and the three clans on the retail files, and nobody else). Written, not run.
- **Needs:** server image. No new tables, no engine rebake.
