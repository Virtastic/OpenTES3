# 269: finding 268's chargen-room strip took the warehouse key for good

- **Where:** Seyda Neen, Census and Excise Office. `openmw/files/data/scripts/mp/chargenseal.lua` (`stripRoom`), `global.lua` (env).
- **What:** 268's fix removes every content-file item in a chargen room for a returning character. The office shelf holds `Key_SN_Warehouse` (the Census and Excise Warehouse key, owned by the Imperial Legion). A character who skipped it during creation could never take it afterwards; in vanilla it stays there for the whole game.
- **Reproduce:** finish creation without the key, relog, enter the office: the key is gone (s1609's office, unbaked fix in place).
- **Who:** every character who did not take the key during creation. **Severity:** low (the warehouse lock can still be picked).
- **Root cause:** the strip treated a way in as loot.
- **Fix (OT3-1737):** keys (`types.Miscellaneous` `isKey`), loose or in a container's stock, are never stripped. A key taken again in a later session is a duplicate of no value (and still a theft, since it is owned).
- **Proof:** Lua runner "OT3-1063 finding 269" (3 checks; fail on the old code). Client Lua: engine rebake. Unbaked.
