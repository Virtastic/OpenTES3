# 906: armour a player enchanted was worn and not seen

- **Where:** `openmw/files/data/scripts/mp/world.lua` (`applyRecord`; new `worldmp.madeFrom`).
- **What:** an enchanted cuirass, helmet, boot, robe or glove was drawn as bare skin on every friend's screen, and on
  its maker's own screen from the next login on. The icon, the weight and the armour rating were right.
- **Two more losses in the same item:**
  - A silver weapon was no longer silver after enchanting: no extra damage to werewolves, on the simulator too.
  - A Legion cuirass or an Indoril helmet or cuirass was no longer a uniform after the next login. The game kept
    whatever it had last noted: out of uniform for the Legion's quest givers, or in Ordinator armour for good.
- **How to reproduce:** enchant a steel cuirass, put it on, look at yourself in third person after a relog, or from a
  friend's screen.
- **Who:** everybody who enchants something they wear. **Severity:** high.
- **Root cause:** the engine's enchanting copies the whole base record. What travels to other engines, and back at a
  login, is what Lua can read of the copy: not the list of body parts, not the silver flag, and no script (the server
  refuses one on purpose). The item was built from those fields alone.
- **Fix (OT3-2296):** the item is built from the content record it was enchanted from: same type, same mesh, and
  the closest in everything enchanting leaves alone. Name, capacity and enchantment are the item's own. Of the scripts,
  only the four that say what the wearer has on come back (Legion, Ordinator, the Hlaalu disguise, the Bal Molagmer
  gloves), and only when everything matches. The server and the wire are unchanged, and items made before the fix
  are repaired by it.
- **Proof:** Lua runner, nine checks seen failing before. The shipped function run over all 740 armour pieces, clothes
  and weapons of the three game files that can be enchanted: 739 get their own body parts, all get their silver and
  their uniform script. The one exception is `bonemold_tshield_hrlb`, which shares every number with the Redoran
  guard's shield. `s2021` (two players, pictures) is written, **not run**.
- **Needs:** engine rebake and peer rebuild.
