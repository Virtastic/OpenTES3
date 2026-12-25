# 1912: A fast computer, too, walks only twelve other players; the thirteenth, ten steps away, hops

- **Where:** server setting `[limits] lodNearMaxAvatars` (12), `openmw/files/data/scripts/mp/global.lua` (`kit.chooseNear`), `puppet.lua` (the tiers).
- **What:** a page walks twelve other players. The others are put where they are now and then, in steps of up to 1,024 units. The number is the same on every machine: a
  page with half its frame time to spare shows the thirteenth hopping across the square as the slowest one does.
- **Who:** everybody in a crowd of more than twelve on a machine with time to spare. **Severity:** medium (looks only).
- **Live:** yes, in the build that is live (8093645c), by reading.
- **Status: open, a draft, not for the Christmas release** (coordinator, 2026-12-23: only with a measured cost of one walked body and a way back down that does not flap;
  the speed of slow computers ranks above it).
- **The draft** (local branch `b9-wip-all`): a second setting, `lodNearRoomAvatars` (40). While frames stay under 1/55 s and more people are in reach, two more a second are walked. Over 1/48 s, four
  fewer a second, never under the twelve, and a rest that doubles from 20 s to 300 s each time it did not hold.
- **The two numbers it waits for:**
  1. **What one walked body costs in today's page: not measured.** The figures there are come from July and the old renderer (`server/README.md`): 0.177 ms for each of 64 people with
     everybody walked, 0.086 ms with the cap at 12. `docs/graphics-overhaul/crowds-what-a-person-costs.md` found today's cost of a person drawn at five to seven times July's.
     `s43` measures it (`S43_NEAR_MAX`).
  2. **How often it goes down again: 10 times in ten minutes** in the Lua model of a page with room for eight more and not for ten. Wanted: 8 at most. The check fails in the draft.
- **Needs, when done:** engine rebuild (client Lua) and server. **Ticket:** OT3-2996.
