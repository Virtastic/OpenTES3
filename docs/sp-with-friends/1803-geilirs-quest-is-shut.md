# 1803: credited the captain's step, a friend can never begin Geilir's own quest

- **Where:** party credit (`server/src/core/quests.ts`, `creditMember`), BM_CursedCaptain 40 and BM_SadSeer.
- **What happens:** two friends have begun BM_CursedCaptain and stand at 30. One of them also does Geilir the Mumbling's own quest
  (BM_SadSeer, to 40), asks him about the captain, and BM_CursedCaptain goes to 40. The friend is credited 40. If they never spoke to Geilir
  about his own trouble, they now never can: he offers "my only friend", the only beginning of BM_SadSeer, while BM_CursedCaptain is below 30
  (INFO 14622183191923031526) or exactly 30 (INFO 1690423295912415616), and at no later stage.
- **Alone it cannot happen:** the line that writes 40 (INFO 22813145269358705) asks for BM_SadSeer 40 or more.
- **Who:** a friend who lets the other do the talking on Solstheim. **What they lose:** one small quest and Geilir's prophecy. The captain's
  quest itself goes on and ends well for both.
- **Severity:** low. **State:** choice 2 below is built behind `[rules] partyHoldSteps`, off by default (0c2d51149, finding
  [1604](1604-lost-by-credit-alone.md)); switching it on is the maintainer's. Not played. Ticket OT3-3282.
- **How it was found:** two friends on the road with the retail tables against the real server (seed 29): "my only friend" was not offered
  to the credited one. The credit itself is in that run's log; the driver, not a player, had set BM_SadSeer for the other friend.
- **How many such steps there are** (counted over every dialogue line of the three files: a step whose line asks for another quest, and which
  shuts every beginning of that other quest): two. This one, and BM_WolfGiver 80 with BM_WolfGiver_A 10. The second was not played.

## The choice

1. **Leave it.** The friend who followed keeps up with the captain and misses Geilir's quest.
2. **The step stays theirs to take**, as with other steps of that kind (findings 111 and 504), while they have not begun BM_SadSeer. They lose nothing,
   but must do Geilir's quest themselves before the captain's goes on for them, although their friend has just done it.
