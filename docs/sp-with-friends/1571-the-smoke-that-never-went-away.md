# 1571: with script classes on, the smoke where somebody turns or comes up never went away

- **Where:** `server/tools/script-class-overrides.json` (the table built into the peer image). **Ticket:** OT3-2778.
- **What the player would see:** in Bloodmoon a burst of light or smoke marks the spot where Tharsten turns, Hircine's aspects come, the statues wake
  or a spriggan rises again. With script classes on it stays there until the page is closed. **With script classes off (live today) it goes after two seconds.**
- **Who:** everybody on those quests, each on their own screen, once script classes are on. **Severity:** low to medium, looks only; the spriggan
  grove gets one more with every rise.
- **Root cause:** the page's script lays the thing, and a laid activator is never told to the server (finding 120), so it exists on that page only. Its own
  script (`wereeffectScript`, `sprigganeffect`) hides it after two seconds and deletes it after four, but reads nothing of the player's, so the
  scanner classed it "world": it ran on the simulator, where the thing does not exist.
- **Fix:** both scripts run on every engine. The complement of finding 1448, which looked only at things that explode a spell.
- **Proof:** `placedeffects1571.test.ts`: the class, and on the retail files that nothing a page's script or a dialogue line lays down (activator, light,
  static, door, container) carries a script that runs on the simulator only. These two were the only ones. Read and counted, not played.
- **Still so with script classes on:** the flash where a werewolf appears in the wilds (`wildwerewolf`) is laid by a script on the simulator, which has no
  screen, so nobody sees that one. Looks only.
- **Needs:** a rebuild of the peer image (its tables).
