# 2464: sent on by his own script, he stood still

- **Where:** `server/src/core/scriptorders.ts` (`handle`, the order that ends an escort).
- **What the player notices:** after the five Profane are dead (`TR_ShrineDead` 50) Urvel Dulni says his line at the shrine and stays where he is. The shrine is never cleansed,
  stage 60 never comes, and talking to him again gets the same goodbye.
- **Who:** everybody who plays Tribunal's main quest alone, with script classes on. With a friend beside them the friend's page sends the same order a moment later,
  and that one walked him. Rigmor Halfhand (`BM_Trial` 105, sent to the wolves) is sent on in the same way. **Severity:** high, a main quest stops for good.
- **How to reproduce:** take Dulni along to the Temple Shrine, alone, kill the five, let him speak. The server counts `ai.escort_ended` and no `ai.forwarded`.
- **Root cause:** an AiTravel or AiWander to somebody who follows the player says that the following is over (OT3-271). The server ended it and dropped the order. For "stay here"
  that is all there is to do. A walk was gone with it: no body walked, nobody was noted as waiting for the arrival (703), and `dulniScript` asks GetAIPackageDone for good.
- **Fix (OT3-3456):** the following ends as before; an AiTravel is then judged again as the script's first word to whoever stands there now, on the same road as every other walk.
  Away from his home that is the copy that stands up in his place; until it is there the walk waits in the line of finding 1400. At his home the player gets a copy that walks
  (1360), and the one everybody sees stays. AiWander is unchanged. AiEscort with the player is a following and never came this way.
- **Who else is sent on while following**, from all scripts and dialogue results of the three files: Satyana (`MS_ArenimTomb` 100 and later) now walks back to her place at the
  entrance instead of stopping there; nothing waits for it. Aldam Berendus and Rolf Long-Tooth have both orders, but their walks come before the following.
- **Seen without the fix:** `s2060`, two friends, 24 December, 11:48 UTC, 65b8c54f: A's order ended the escort and was dropped, B's reached the copy. That run is red at stage 60 for
  the scenario's sake too: it left A's window open, which held him for two minutes, and moved him by PositionCell on B's page meanwhile (mended in 1aecf77ab).
- **Seen without the fix, one player alone:** `s2237`, 24 December, 12:16 UTC, 65b8c54f, script classes on: red for both, as it must be (`red2237-on.out` 133, 134). Dulni was let go
  and wandered about the shrine, `TR_ShrineDead` stayed at 50 for the 150 s watched; Rigmor did the same outside, `BM_Trial` at 105, never nearer than 2317 units to the pen.
- **Related:** 703, 1360, 1400, 1475 (who waits for an arrival), 271 (escorts).
- **Left as it was:** a walk that leads out of the cell he stands in outdoors is still answered by placing him there (OT3-357), as for everybody else a quest touches.
- **Characters who stood there already when the release came.** The fix is for the order; it does not give an old one again.
  - Where his script stands is kept per character. Filed as "sent off" (`approach` 3 or 4), it only waits for the arrival, and his greeting is the goodbye without an order.
    Talking to him again does not help. No walk is on record either (1476), so a new login does not help.
  - If the step was not filed, or an earlier one was (`approach` 0 to 2), he speaks again and the walk is ordered anew, on the ordinary road. So: talk to him once and wait a
    minute. Which of the two a character has cannot be said from here.
  - **Dulni:** `/quest set <player> TR_ShrineDead 60 live`, then the report to Gavas Drin, who asks for exactly 60 and a living Dulni and gives the reward himself. What is missed
    is the walk and the light at the shrine; nothing later asks for them.
  - **Rigmor:** `/quest set <player> BM_Trial 100 live` makes the verdict exile. Tharsten Heart-Fang then goes on with `BM_Draugr` 10; at 105 he says only goodbye while Rigmor
    lives. The helmet was given with the verdict, so nobody gets a second one; do not go back below 100, for the verdict would give it again. What comes later asks for 100 or
    more. Without staff: Rigmor's death by any hand is enough for Tharsten.
  - `live` means without a disconnect. Without it the player is disconnected and has the stage at the next login. Both are read from the code and the scripts, not tried.
  - **From January the login does it (`server/src/core/stuckrepair.ts`, `SENT_ON`).** The record proves the fault: the script's number waits for an arrival (`approach` 3 or 4,
    `rigmorMove` 1), no walk of his is on record, and he stands where he was let go (Rigmor: `-20,26`,
    where the Great Hall's door opens, or `-20,25`, where the pen is). That number goes one step back (to 2, and to 0) and the script gives the order again, once.
    Nobody's stage is changed. Not for somebody who follows again, is dead for them, or stands elsewhere: there the staff's way above stays. Server image; tests not run,
    not played. The two numbers 2 and 0 are read; a check on the retail scripts is in `stuckrepair942.test.ts`.
- **Proof:** `server/test/followersent2464.test.ts` (the real server, a stand-in simulator): red without the fix for one player alone, away from his home and at it; two
  friends pass with and without it, in the shrine; Rigmor with two friends, out of a hut and to the pen, is there too (24 December). The fix (53911178a) is in the final build
  109ab2100.
- **Seen with the fix:** `s2237` on 109ab2100 (engine 25e4da2b500a), one player alone, 24 December, 12:36 UTC, WebGPU, script classes on: both pass at the first attempt
  (`rc-109ab210/z0sent-on.out` 123, 124). Dulni's script wrote 60; Rigmor walked to the pen and, not judged, on into it. Rigmor with two friends is not played.
