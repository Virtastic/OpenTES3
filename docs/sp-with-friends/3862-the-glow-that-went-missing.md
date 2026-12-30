# 3862: enchanted armour put on a few seconds after the first of its kind had no glow

- **Where:** `openmw/components/shader/shadervisitor.cpp` (the units of the normal and gloss maps it adds), `openmw/components/sceneutil/util.cpp` (`addEnchantedGlow`).
- **What the player sees:** an enchanted cuirass glows when it is put on. Taken off and put on again, it is plain armour; the same on a friend who dresses later.
- **Who:** everybody whose graphics level makes normal maps, WebGPU and WebGL2 alike. **Severity:** low (looks only).
- **How it was found:** the pictures of s2021 and s2499 (28 December): the bodies without a glow were the ones that showed the relief of the normal map.
- **Cause:** the normal map made for a texture (OT3-1157) is ready some seconds after its mesh was first loaded. Whatever is dressed after that gets it in the visit `addEnchantedGlow`
  makes, and the visitor put it on the unit after the drawable's own textures. The glow hangs on the node above and had that unit: the shader knew of no glow any more. On high the gloss map
  took the unit of the normal map in the same way, so the relief was lost too.
- **Tried and taken out again:** 2c9ea96c01 gave each map the first unit nobody has and let `addEnchantedGlow` visit the maps before it picked the unit of the glow. In the game (s2499, WebGPU, engine
  891b05b81725, 29 December) whatever was put on after the first of its kind was solid black, on oneself and on friends, with no WebGPU error logged. No glow is the lesser harm. Why it is black is not known: the
  second visit over a node that has its normal map already is the first place to look.
- **Proof a next mend needs:** the pictures "own-off-and-on-again", "friend-on-own-screen" and "a-on-friends-screen" of s2499 (`S2499_FIRST=1`), looked at; the play itself judges nothing.
- **Ticket:** OT3-3862.
