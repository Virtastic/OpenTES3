# 1619: A friend killed the giant bull netch beside me, and Sheogorath's quest was lost for me

- **Where:** `server/tools/scan-quests.mjs` (story-kills.json, new field `by`), `server/src/core/content-table.ts` (`storyGoesOnWith`).
- **What:** Sheogorath wants the netch killed with the Fork of Horripilation in the player's own hand. The script that notices the death is on the
  Fork, not on the netch, and the table of quest kills had no row for it. So the kill counted as an ordinary one of the whole party.
- **What it cost a friend who only stood by:**
  - **with the quest at 10 to 40** (no Fork yet): the netch was dead for them for good. Party credit does not carry anybody over the steps
    between, so they came back with their own Fork and nothing was left to kill.
  - **in step, with their own Fork in the pack:** their page could read the death too, and the Fork wrote 55, "I was not wielding the Fork": failed.
- **How to reproduce:** two friends in a party, one at `DA_Sheogorath` 50, one at 20. The first kills the netch; the second asks Big Head for the
  Fork and goes to the island: no netch.
- **Who:** parties whose members are not on the same step, or join late. **Severity:** medium (a quest and the Spear of Bitter Mercy, one place in the game).
- **How it was found:** two characters playing the retail quest on the real server, one leaving at every step.
- **Fix:** the scanner reads a death that the script of a carried thing watches by name, and from which stage on. Such a death is only the
  fighters'. Whoever strikes no blow sees it fall, and it lives on in their own story. Who is in step still has the stage by party credit.
- **As in the original:** who strikes a blow owns the death. Whoever does so with the Fork in the pack has failed.
- **Proof:** `careerdrops.test.ts` (late lines) on the retail quest, six runs that failed before and pass now; `sides1180.test.ts`, `questaudit-sides.test.ts`,
  `questscan.test.ts` ("finding 1619"). It is the only death of this kind in the three games. Not played in a browser.
- **Needs:** a peer image build (server and tables). With an older table nothing changes. **Ticket:** OT3-2927.
