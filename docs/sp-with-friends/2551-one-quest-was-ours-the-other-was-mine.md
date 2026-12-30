# 2551: a friend killed somebody we both had a quest with, and my other quest with that person stood still for good

- **Where:** the last line of `storyGoesOnWith` in `server/src/core/content-table.ts` (findings [1180](1180-friend-lost-the-giver-my-quest-killed.md), 2271).
- **What the player sees:** my friend and I are both on the trader's late shipment (MV_TraderLate). I also have an errand to her for House Hlaalu (HH_IndEsp3 10), my friend does not. My friend strikes her down. She is dead for me too, and the errand
  can never be finished. The same with Vedam Dren, whom both House Hlaalu roads need.
- **Root cause:** a murder no quest asked for is shared by friends who are on a quest with the dead person together. One quest in common, at the same step, was enough; the other quests of the friend who stood by were not looked at.
- **Who:** friends in a party, side by side. **How many,** by the retail tables: 137 people who speak in two quests or more, 4,231 of the 4,295 pairs of such quests that were asked. **Severity:** high when it happens (a quest lost for good), rare.
- **Fix (OT3-3470):** whoever stands by keeps the person while a quest they have begun, or an earlier step of the shared one, needs a word that the killer's own quests have no use for.
- **Nobody keeps somebody whose death they need:** asked over the same pairs. An order for the death at the friend's own step comes first, as before, unless the person's word is the other road at that step.
- **As before, and as the maintainer decided:** everything they have with the dead is the same quest at the same step: both lose the person (part C of OT3-2380, not built). A quest has ordered the death and both are on it: shared (OT3-3198). The three
  rules touch in one place: with a second quest of my own, C's murder no longer takes the person from me; without one it does.
- **The rest (January, OT3-3470):** somebody who has no line that moves my other quest on, but something to do in it, was still shared: the Nords of `CO_13a` who only take their arms, or somebody I am to walk with. They are kept for me as well,
  now and for a later step of a quest I have begun, unless the killer waits for the same thing in the same quest, or my quest asks for this very death. The scanner marks such rows of `story-parts.json` (finding 2552); a death that a script counts
  (Ignatius's robots, the trackers) is not marked, and stays shared.
- **Not covered:** somebody a quest only wants a spell cast on, without a line of theirs that gives, takes or sets something: the table does not name them.
- **From the same review:** Brallion (TG_SS_GreedySlaver 10 and 20) carries the ring both friends came for. Finding [2096](2096-dead-one-step-too-late.md) had begun to keep him for the friend, who then got neither the death nor the ring. When the dead
  carries a quest's thing and both still have to speak with them, the death is shared again.
- **Proof:** `onlyonewasours2551.test.ts` (real server, made-up tables), `questaudit-sides.test.ts` "finding 2551" and "finding 2096" (the retail files). The rest: the last two of the first file, "2551, the rest" in the second, `questscan.test.ts` "story parts": run on 27 December, red without the mend, green with it. Not played.
- **Needs:** peer image (server); the rest needs its new tables, which the image build makes.
