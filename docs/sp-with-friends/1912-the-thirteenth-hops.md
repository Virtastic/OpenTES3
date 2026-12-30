# 1912: A fast computer, too, walks only twelve other players; the thirteenth, ten steps away, hops

- **Where:** server setting `[limits] lodNearMaxAvatars` (12), `openmw/files/data/scripts/mp/global.lua` (`kit.chooseNear`), `puppet.lua` (the tiers).
- **What:** a page walks twelve other players. The others are put where they are now and then, in steps of up to 1,024 units. The number is the same on every machine: a
  page with half its frame time to spare shows the thirteenth hopping across the square as the slowest one does.
- **Who:** everybody in a crowd of more than twelve on a machine with time to spare. **Severity:** medium (looks only).
- **Live:** yes, in the build that is live (8093645c), by reading.
- **The mend (OT3-2996, January, off by default):** `[limits] lodNearRoomAvatars`, 0 = as before. With 40, a page that has more people walking in reach than the twelve walks two more a second while its frames stay under 1/55 s. The page measures the cost
  itself: whoever was added stays only while the frames stay that short. A second over 1/48 s, or two over 1/55, takes the last two away again (four a second when it got slower for another reason); never under the twelve. When the crowd goes, its places go too. A computer that does not hold 55 frames with twelve never gets a thirteenth.
- **It does not flap:** after a try that did not hold it waits 20 s, then 40, 80, 160 and 300. In the Lua model of a page with room for some, worked out by hand, somebody is stopped again 5 times in ten minutes (the draft of December: 10; wanted: 8 at most). The
  runner has not run yet.
- **What it costs:** a second or two of longer frames at each try. **What one walked body costs in today's page is still not measured:** the figures are July's, on the old renderer (`server/README.md`: 0.177 ms for each of 64 with everybody walked, 0.086 ms
  with the cap at 12), and `docs/graphics-overhaul/crowds-what-a-person-costs.md` found a drawn person five to seven times dearer today. `s43` measures it (`S43_NEAR_MAX`, run with 12 and with 40).
- **What the run must look at:** the view distance (`viewdistctl.lua`) takes spare frame time too, and accepts frames up to 20 ms, while this gives people back above 18.2 ms. On a middling computer the view distance may use up the spare time first, and the
  thirteenth goes on hopping there. So: with s43, on a fast and on a middling computer, note together how many are walked, the view distance and the frame time, for some minutes, with the setting at 0 and at 40; and whether the two take turns.
- **What changes for a player with the switch on:** on a fast computer the people of a full square walk instead of hopping. On a slow one, nothing.
- **Advice:** 40, once s43 has run on the new build and one fast computer has been looked at in a crowd. **Rebuild:** engine (client Lua) and server. **Unproven:** no test has run, and it is not seen in a game. **Ticket:** OT3-2996.
