# 2148: your own copy of a vampire whose script makes him one fought as an ordinary man

- **Where:** `openmw/files/data/scripts/mp/variants.lua` (`copyState`).
- **What the player notices:** Irarak (`VA_VampCult`) is a vampire of the Berne clan. The one you fight has not the strength, the skills
  and the resistance to common weapons that he has in the original, and however often he strikes you, you do not catch his blood.
  The same with a master of a clan (Raxle Berne, Dhaunayne Aundae) when one of the clan's own strikes them.
- **Who:** everybody who fights one of these, alone or not. The clans' vampires who attack on sight have no copy and were never
  affected. **Severity:** low: the fight is easier; somebody who wants to become a vampire has the others. Live build 8093645c: the copy is made
  the same way there, but its own script may run on it (script classes are off): not looked into.
- **Cause:** the first blow at a peaceful person of a quest gives you a copy of them, made from their record. A vampire's record says
  nothing of it: the script adds seven or eight spells to the one who stands there. As a script's order they go on that one body, not into the
  record. Pack, clothes, bars and temper were copied, the spells were not, and on the page the script had long done its part.
- **Fix (OT3-3273):** the copy gets every spell the original has and it has not.
- **Not changed:** `ModRestoration 75` of the same scripts is not copied. After a restart of the simulator the original has the spells again when a
  page comes that has not seen him yet, as before; a copy made before that is without them.
- **Proof:** Lua runner, "finding 2148" (fails on the old code). Not played.
- **Needs:** peer image (Lua the simulator runs).
