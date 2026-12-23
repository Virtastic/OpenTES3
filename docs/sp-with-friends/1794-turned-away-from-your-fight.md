# 1794: a stranger's Turn Undead drove off what you were fighting

- **Where:** `openmw/files/data/scripts/mp/combat.lua` (`mindRefusal`), on the sim peer.
- **What:** while an enemy fights a player, nobody outside the party may calm or frighten it (decision OT3-418). Turn Undead makes
  the undead flee just as Demoralize makes others, and was not on the list. Cast again and again, it kept a skeleton or a
  bonewalker running from whoever wanted to end the fight.
- **Who is affected:** whoever fights in a tomb with a stranger near. **Severity:** low.
- **Fix:** Turn Undead follows the rule of Demoralize. On an enemy that fights nobody else, on one's own, for a party friend and on a
  private copy it lands as before.
- **Proof:** Lua runner "finding 1794" (failed before the fix). Not played.
- **Needs:** server image (the sim peer runs it). The live server has the fault. OT3-2945.
