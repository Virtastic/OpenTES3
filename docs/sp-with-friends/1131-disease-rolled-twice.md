# 1131: a disease drained one amount on the player's sheet and another on the body that fights

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (the roll of an effect's size).
- **What:** twelve retail diseases and blights drain a rolled amount: Swamp Fever 10 to 20 Strength and Endurance, Dampworm 10
  to 30 Speed, Witbane and Rockjoint 10 to 40 Agility, Chanthrax 20 to 40 Agility and Speed, and so on. The player's own
  engine and the simulator each rolled, and both again at every login. The sheet said Speed -12 while the body that walks and
  is hit had -28. With Speed the two bodies walk at different paces, and the simulator pulls the player back at every step
  (the same as was seen earlier with rolled potions; not measured for a disease).
- **Reproduce:** catch Dampworm, read Speed, log in again, read it again.
- **Who:** anybody with one of these diseases. **Severity:** medium.
- **Cause:** a potion's rolled size is sent from one engine to the other; a disease is only named in the spellbook.
- **Fix (OT3-2414):** for a spell of the book that is applied once, on a player, the size comes from the character's id, the
  spell's id and the effect's place in it (`mwmp/steadyroll.hpp`): the same on both engines and at every login, spread evenly
  over the range, different between characters. NPCs and single player without a session roll as before.
- **Not the same as the original game:** one who catches the same disease twice gets the same amount twice.
- **Open:** an item the player enchanted with a constant effect of a range (Fortify Strength 1 to 25) has the same defect: each
  engine rolls when it is put on. The fix here does not fit: players put such an item on again until the roll is good.
- **Checked, no defect found by reading:** fixed resistances and weaknesses. Race, birthsign and disease spells are all in the
  record's spellbook, and the simulator's body gets that book.
- **Proof:** `server/test/diseaseroll1131.test.ts` compiles the rule and pins where the engine asks it; it failed before.
  Syntax gate ok. Engine rebake and peer rebuild. No game has run.
