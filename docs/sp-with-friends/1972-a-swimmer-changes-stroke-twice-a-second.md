# 1972: somebody who swam after you changed stroke twice a second and hung back

- **Where:** `mwmp/luabindings.cpp` (`streamBody`), `scripts/mp/puppet.lua` (the top speed). New: `mwmp/puppetpace.hpp`.
- **What:** an NPC follows you through water, a companion or somebody who means you harm. On your screen they change between the slow and the quick stroke about
  twice a second, and are about 60 units behind where they are.
- **Who:** everybody who is followed into water. The change of stroke only with people of Athletics below 25 or so; the distance with everybody. **Severity:** medium.
- **Live:** yes, by reading; both rules are older than 8093645c. Not looked at on live.
- **Cause:** two, both because one swims at about half the pace of the land.
  1. The simulator calls somebody running when they go faster than their walk. It took the walk on land, so a run through water was sent as a walk. The copy walked,
     fell 48 units behind, ran after them, and walked again.
  2. The copy was steered by its run speed on land, about twice what it does in the water, and got half the pace it was meant to have. Finding 456 had
     mended this for friends' copies only.
- **Fix:** the simulator compares with the walk of the water. An NPC's copy in the water or the air is steered by its real top speed there, as a friend's is.
- **Measured** in the model of `slowview.lua`, units behind (half of the time less), the way over the line included:

  | Pictures a second | Athletics 39, before | after | Athletics 10, before | after |
  |---|---|---|---|---|
  | 60 | 45 | 23 | 60, 110 changes of stroke a minute | 19, none |
  | 30 | 52 | 28 | 66, 108 changes | 23, none |
  | 12 | 73 | 42 | 78, 100 changes | 34, none |

- **The price:** at 12 pictures a second somebody who runs through shallow water and stops steps back up to 62 units a minute, as on land; before, being so far behind hid it (0 to 12).
  Found by a second agent in the same model, with water and land in turns and old and new builds mixed: nearer in every case, no teleports.
- **Proof:** `server/test/puppetpace.test.ts` (every Athletics from 0 to 100), Lua runner, the checks "1972" (five of six fail on the old script). Not seen in a game.
- **Needs:** engine rebuild and peer rebuild. Either half alone does no harm. **Ticket:** OT3-3134.
