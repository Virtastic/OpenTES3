# 1009: a friend's other quest killed the person you were bringing home

- **Where:** `server/tools/scan-quests.mjs` (`storyTalk`; table `story-talk.json`), read by `storyGoesOnWith` in `server/src/core/content-table.ts`.
- **What:** a kill is not shared with a friend whose own story with the dead goes on (finding 1180). That was judged by the lines the dead
  still have. Somebody you escort has said their last line when the walk begins; the arrival is written by their own script. So on the way they
  counted as somebody with nothing left to do: Vedelea Othril (HH_Odirniran 50 to 70), whom the Telvanni side of the same quarrel wants dead
  (HT_Odirniran), and the hermit Assaba-Bentus (IL_RescueHermit 25 to 30).
- **How to reproduce:** two friends in a party, one of House Hlaalu with Vedelea following, one of House Telvanni on HT_Odirniran. The second kills
  her, the first strikes no blow.
- **Who:** a party member who strikes no blow. Two friends on the same quest share the death as before.
- **Severity:** medium: the hermit's quest ends there; Vedelea's rescue is lost, with only the poorer end left (80, once Milyn Faram is dead too).
- **Fix:** the table also names the stages between a person's last line and the one their own script writes while they live. 38 people have
  a new row, nearly all of them somebody you escort. It also keeps them when a friend murders them without any quest.
- **Proof:** `questaudit-sides.test.ts` "finding 1009" (failed first), `questscan.test.ts`; `sides1180.test.ts` unchanged and green. Not seen on a real peer yet.
- **Checked beside it:** all 76 retail scripts with a test that somebody lives (97 people), against the kills of every quest. The rest are safe: the
  Telvanni councillors' votes count a dead one too, the writs on two people want both dead, and most only tell somebody to walk or to fight.
- **Ships with:** a peer image build (tables). No engine rebake. OT3-2713.
