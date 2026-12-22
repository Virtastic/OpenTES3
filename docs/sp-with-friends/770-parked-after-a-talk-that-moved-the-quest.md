# 770: after a talk that moved the quest on, the NPC stood still for up to five minutes

- **Where:** `server/src/core/quests.ts` (`dialogueLocks`, `copyRenamed`), `server/src/core/worldstate.ts` (`onVariantRenamed`).
- **What:** the simulator keeps an NPC in its place while somebody talks to it. A line's result that did something in the same cell
  (somebody appears, leaves or is set down) left the NPC parked after the talk was over: a companion or escort did not come along, and an
  NPC the quest had set down did not go about its day.
- **How to reproduce:** talk to an NPC who walks with you, choose a line that shows or hides somebody in the same cell, close the window
  and walk away.
- **Who:** also a player alone. **Severity:** medium: nothing is lost, but an escort that stands still for minutes looks broken.
- **Root cause:** the server remembers which private copy the talk began with, by the key of the player's world. The line's result changes
  that key, and the copy goes along under the new one (findings 342, 682, 765). The end of the talk let go of the old key, which was
  nobody any more. The simulator gives a hold up by itself after 300 s (`HOLD_MAX_S`).
- **Fix:** when a copy goes on under another key or into another cell, the talks with it follow.
- **Proof:** `server/test/questmptalk770.test.ts` (real server, 2 cases, both fail without the fix). Server rebuild only. Not run in a
  browser.
