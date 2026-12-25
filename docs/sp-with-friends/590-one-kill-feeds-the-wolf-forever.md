# 590: one kill as a werewolf ended the nightly hunger for good

- **Where:** `server/src/core/playerstate.ts` (`handleAvatarStats`, `handleAppearance`), `doc.stats.werewolfKills`.
- **What:** a Bloodmoon werewolf must kill an NPC every night or the hunger takes 23% of their health each
  hour. Here the first kill ever fed the character for the rest of the game: every later night showed "The
  flesh and blood of your prey has strengthened you for another night" right after the change, with nobody
  eaten, and the hunger never started.
- **Who:** every player werewolf, from the second night on. **Severity:** medium (the heart of the werewolf
  game is gone). Nobody on the live server has caught lycanthropy yet (0 `state.werewolf_form` in 9 days).
- **Reproduce:** become a werewolf, kill an NPC, wait for the day, wait for the next night.
- **Root cause:** `WereChangeScript` reads `GetWerewolfKills != 0` as fed. The engine sets the count to 0 at
  every change into the wolf (`NpcStats::setWerewolf`). The server kept the highest count it had seen for the
  character (backlog 314) and handed it back with every bar report, four times a second, and the client only
  ever raises its own count to it.
- **Fix (OT3-1910):** the stored count is this night's only. It is cleared when the look changes from man to
  wolf; the avatar's reports are not counted until its body has changed too (at most 10 s); and the count is
  sent only to a wolf, so an owner who has just changed is not told last night's.
- **Proof:** `server/test/wolfkillsnight.test.ts` (night two failed first; control: a relog in the same night
  keeps its kill). `avatarstats.test.ts` now makes its player a wolf before it counts. Server rebuild only.
  s1841 is written and unrun.
- **Checked:** no dialogue in the three masters reads `PcWerewolfKills`, and `WereChangeScript` is the only
  running script that reads the count.
