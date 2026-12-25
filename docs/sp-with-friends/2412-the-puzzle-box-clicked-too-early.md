# 2412: whoever clicked the Dwemer puzzle box before being sent for it could never fetch it

- **Where:** `server/src/core/worldstate.ts` (`take`, `returnKept`), `content-table.ts`, `server/tools/scan-quests.mjs` (`CLICK_RULES`).
- **What:** the script on the box in Arkngthand does nothing with a click until Caius has sent you to Hasphat (`A1_2_AntabolisInformant` 1). In the
  original the box stays where it is. Here the page asks the server first, and the server wrote the box down as taken by you, though nothing went
  into your pack. At the next visit it was not there. Hasphat wants it, and the main quest ends at its second step.
- **Through a friend:** you put your box down, a friend who is not on the quest clicks it. It left the world, and nobody had it.
- **How to reproduce:** a new character goes to Arkngthand first and clicks the box; then plays Caius and comes back.
- **Who:** everybody who looks around there early, or follows a friend there. **Severity:** high (main quest stop; staff can give the box).
- **Live:** yes, in 8093645c, by reading its code: there one early click is enough. In the code to be released it took ten seconds more
  (finding 915). Whether anybody is stuck was not looked up.
- **Fix (OT3-3363):** the server knows the journal. Below stage 1 it writes nothing down, for the box in its place and for one that somebody
  dropped, and says nothing: the page forgets an unanswered click, and nothing happens on the screen, as in the original.
- **With a window open:** the game can also pick a thing up past its script, and tells the server afterwards. Such a pickup of the box in its
  place is refused below stage 7, and the page takes the copy out of the pack again: otherwise the box would come back at every visit.
- **Who is stuck already:** with every real take the script also writes stage 7. A box written down for somebody whose journal is below 7 was
  never theirs: it is there again when they next enter. From 7 on it cannot be told from a box that was taken and sold, so nothing is given
  back. That leaves one case to staff (`restoreitem`): clicked too early on the old build, then credited with stage 7 by a friend's take. They
  need the box only if that friend's visit to Hasphat is not credited to them as well.
- **The other things:** all scripts on loose things that ask for the click were played, 150 lives each. Eight can keep it. This box is the only
  one that waits for a stage; the other seven are finding 2411. Books and scrolls are opened by the click and written down only once they are
  in the pack; they never had this.
- **Proof:** `server/test/keptclicks2411.test.ts`: the retail scripts played (which things, from which stage), and the real server with a
  model page, script classes on and off: too early, a new login, a restart, then sent for it, once; the dropped box and the friend; strangers before,
  after and at the same moment; characters of the old build; a pickup with a window open. The server parts failed while the rule was not reached.
- **Played (`s2241`, 98b03052f, 25 December, not judged):** clicked too early, the page loaded anew: the box was there, and once sent the player had one, with stage 7.
  The run then stopped at the scenario's own mistake: it laid the box down, and the server lets nobody lay a quest thing down (OT3-178, `world.bound_drop_refused`).
- **Played: PASS** (`s2241`, 98b03052f, 25 December, 11:43), with what follows: two friends click it too early, and one of them once more on its shelf in the other's party: nobody has it. Whoever is
  sent first gets one, and keeps it, one, at stage 7, when the server refuses to let them lay it down. The friend, out of the party and sent later, gets one too.
- **Not judged in the game:** a box on the floor and a friend's click on it. No player can bring that about today; the rule for it stays, for boxes that lie
  there from before, and only the server test has it. So "Through a friend" above cannot happen by laying the box down.
- **Needs:** server image with its tables rebuilt (the normal build does both). No engine.
