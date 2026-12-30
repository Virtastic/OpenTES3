# 2683: the tomb of Gedna Relvel opens on the player's page only, and a companion stays before the stone

- **Where:** the Tribunal scripts `PlagueRock1`, `PlagueRock2`, `PlagueRock3` (Old Mournhold: Gedna Relvel's Tomb).
- **What:** in the quest of the Crimson Plague the player stands on a plate, `MS_CrimsonPlague` goes to 140, and two stones move apart. The plate asks for the player's journal and the stones for a global of the
  player's story, so all three scripts run on the page. Nothing tells the simulator, and there the stones stay shut.
- **What the player notices:** nothing for themselves: a player's body is where their page says, also on the simulator. But
  - a companion, hireling or pack animal does not come through and waits before the stone. It is there on the way back: the tomb has the one way out;
  - whoever is behind the stone does not see or reach the player through the open gap (three skeletons lie some 600 units behind it) until the player is inside; and what the player shoots or casts through the
    gap from outside may end at a stone that is not on their screen. This last point was not followed through the code.
- **A friend** stands on the plate for themselves, or is given 140 with the credit and finds the stones open at the next visit. In both cases they walk in.
- **Who:** everybody with a companion at that one place. **Severity:** low.
- **Live:** yes, in 40fbfa0f6, by reading.
- **The same shape elsewhere:** of all scripts of the three games that move something, these are the last that shut a way and run on a page alone. Finding [526](526-ghostgate-stays-down-for-friends-and-companions.md)
  looked through them and counted the plate, not the stones. The lever doors of Sotha Sil ([178](178-sotha-lever-doors-peer-only.md)) open by an animation; there a companion stays behind too.
- **Not mended, on purpose.** Three ways were weighed:
  - run the scripts on the simulator, as 526 did with the Ghostgate: they need the player's own journal, which the simulator does not have;
  - leave the stones out on the simulator: then the skeletons walk through a shut stone at everybody who comes for the first time, which is worse than now;
  - a new order "this thing now stands there" from the page: it would do, but it is a way for a page to move the world's scenery, for one gap in one tomb.
  Recommended: leave it, and take the third way only if another place needs it as well.
- **Ticket:** OT3-3595.
