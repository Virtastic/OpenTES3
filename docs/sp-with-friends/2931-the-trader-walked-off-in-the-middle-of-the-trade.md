# 2931: the trader walked off in the middle of the trade

- **Where:** `server/src/core/quests.ts` (`parkBudget`, `parkAllowed`, `overCap`, `expireIdleDialogue`, `endTalk`).
- **What:** seen live on 26 and 27 December, with six people (traders, a guild mage, a landlady, a guard), 47 times in the log, 31 of them one guard asked again and again. While somebody talks
  to an NPC, it stands still for them. Nobody may keep it standing for longer than two minutes, for the sake of the others (OT3-278). Two things were wrong with that:
  1. **The two minutes ran from the first word on, talk or no talk.** Who talked for twenty seconds, tried on what they had bought and came back a
     minute and a half later had their second talk cut after a few seconds: the NPC went back to its round with the window open. Only two whole
     minutes without a word to it gave them anew.
  2. **It counted with nobody else there.** A player alone in the shop lost the trader as well, for nobody's sake.
- **For the player:** the window stays open and the trade goes on, but the trader turns away and walks off. The next click has to catch up with them.
- **Reproduce:** `server/test/parkcap2931.test.ts`.
- **Who:** everybody who trades or talks for long, alone too. **Severity:** medium (often, nothing is lost).
- **Fix (server only, so pages that are open have it too):** only the time the NPC really stood for this player counts, and the limit holds only while somebody
  else sees that cell. If somebody comes along after the two minutes, the NPC is let go within seconds. An NPC who is busy with another player is never held, as
  before, and a talk nobody touches is ended as before.
- **Not changed:** the two minutes themselves (`[sharing] dialogueParkSeconds`), and with others in the shop a trade longer than that still loses its
  trader. The decision (OT3-413) says "without dialogue traffic"; the limit runs with traffic too. Advice: leave it for the first weeks and look at the log
  (`quests.dialogue_park_ended`, `park_cap`).
- **Proof:** 2 server tests, both fail before the mend; with 6 neighbouring files 60 pass. The old test of the limit (`quests.test.ts`) had the talker alone in the
  world; it has a second player in the room now. Not played. Live has it.
