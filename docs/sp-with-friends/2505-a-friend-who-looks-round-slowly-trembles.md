# 2505: a friend who looks round slowly trembles

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (`friend.turn`). OT3-3330, from [`a-party-seen-by-its-members.md`](../graphics-overhaul/a-party-seen-by-its-members.md), section 2 (pass 356).
- **What the player sees:** a friend stands and looks round slowly, under some 18 degrees a second. Their body turns in jerks of 1 to 1.5 degrees and flips between standing and its turning step 5 to 9 times a second. To be seen at 2 metres, hardly at 10.
- **How to reproduce:** two players at 2 metres; one turns the mouse very slowly. Or the Lua runner, "OT3-3330".
- **Who:** everybody near them; a townsperson's copy that turns as slowly has it too. **Severity:** low.
- **Cause:** a copy holds back every turn under 1.1 degrees, so that the last rounding error does not leave it frozen in the turning step (s194). It did that while the friend was still turning as well: the turn added up, was given at once, and the engine leaves the turning step 0.05 s after the last turn.
- **Fix:** a small turn is held back only once the heading of its player stands still. Then the hold is as it was.
- **Proof:** the Lua runner (`otherplayers.lua`): the real `puppet.lua` and `interp.lua` with the engine's rule for the turning step, at 6, 11, 20 and 46 degrees a second. Not run yet. s194 has to run with the next engine image. **Not played: unproven.**
- **What stays:** under some 3 degrees a second the poses come further apart than the copy shows them behind, so it may still pause between two of them.
- **To be seen:** at some 6 degrees a second the turning step plays at about 3 percent of its speed; the friend may look frozen in a half turn.
- **Needs:** an engine rebake (client Lua).
