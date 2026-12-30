# 2652: the five hours to bring Falco's report ran on while the player was signed out

- **Where:** `server/src/core/fivehours.ts` (new), `server/src/core/quests.ts` (`sendScriptsSync`). Raven Rock, "Race Against the Clock" (`CO_9`), `ColonyReportTimer`.
- **Seen:** not in a run; read. Finding 748 named it ("can fail, or gain time") and left it, and its switch for the days away does not cover the hour.
- **What:** the script keeps the hour at which Falco gave the report and asks how far the clock is from it. More than five, before the report is delivered, and it writes 100. It knows nothing of days, only
  hours, counted from ten in the morning. Whoever signed out or lost the page with the report in hand came back at another hour: with the report taken at 14, every login from 19 to 10 had failed.
- **What it costs:** at 100 Falco has one answer: 110, and the player is expelled from the East Empire Company. The rest of the Raven Rock quests is gone. The original does that too, to those who are late.
- **Who:** everybody on this quest, alone too; live has it. It has to be a sign-out inside ten minutes of play. **Severity:** medium: rare, but for good.
- **How to reproduce:** take the report at 14, sign out, sign in when it is evening.
- **Fix (OT3-3584):** at the login the start is put so that as much of the five hours has passed as when the script last looked, by the character's own clock. Nobody gains hours either. The hours they play,
  rest or travel count as before, and so do the ten minutes of play. The new start and the hour of that look go into the record as well: the page files only what differs from what it was told, so the
  second login would have counted from the old start again (found by the second reader).
- **Left:** a computer that slept with the page open: the page's own script goes on, and its clock jumps. Whoever was dismissed by this already stays dismissed: the record does not prove it.
  The numbers go in with the update in which the scripts are let go, before those run. Only for a character with a chest a script counts from afar (finding 498) that needs a second pass the script can
  have one frame from zero first; the numbers are then put over it, and at most Carnius is sent to another of his three places.
  A page closed right after Falco's words, before its first report has reached the server: its own storage brings the script's numbers back at the next login, and that start is not moved.
- **Proof:** `server/test/fivehours2652.test.ts` (the count; real server with a rest; the game's own script at seven hours of return). **Written, not run.** Not played.
- **Needs:** a server rebuild. No engine rebake.
