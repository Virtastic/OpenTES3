# 571: a friend's copy in heavy armour, or after a change of armour, could not move

- **Where:** `mwclass/npc.cpp` (`getMaxSpeed`, `getWalkSpeed`, `getJump`); the copy's record is made by `global.lua`
  `puppetRecordId`, its gear is put on by `pushEquipmentToPuppet`.
- **What:** a friend in ebony or daedric does not walk on your screen. The copy stands and is teleported after
  them, about every second and a half.
- **Who:** everybody who plays beside a friend in heavy armour, or one who has changed a full set once.
  **Severity:** high.
- **Reproduce:** a friend puts on more than 150 of gear, in one go or one set after the other, and runs past you.
- **Root cause:** the copy is built from the first NPC record of the game. In Morrowind.esm that is the record
  "player", with Strength 30, so it can carry 150. It wears the friend's gear and never puts anything down, so
  what they wore before still weighs on it. A full steel, iron or dwemer set is about 120, ebony 236, daedric 354.
  Over the limit the engine gives a body speed 0. Raising the copy's Speed (finding 456) does not help: the
  steering asks `getRunSpeed`, which still answers, and the body does not move.
- **Fix (OT3-1944):** the engine leaves weight out of a copy's speed and jump. What the inventory weighs is
  unchanged, so a companion's share window shows what it did.
- **Traffic:** no change.
- **Proof:** Lua runner "finding 571", on top of finding 456: the real `puppet.lua` with the engine's formulas. 7
  teleports in 10 s in daedric, 7 after iron then steel, before; none after. Control: light clothes. The fix is
  C++: the runner reads from the source whether the formulas leave the weight out, and the syntax gate passed; the
  compiled code has not run. Not seen live (no player there wears that much yet). Needs an engine rebake.
- **Left:** the copy jumps with Acrobatics 5, so a friend's high jump is drawn as a low hop.
