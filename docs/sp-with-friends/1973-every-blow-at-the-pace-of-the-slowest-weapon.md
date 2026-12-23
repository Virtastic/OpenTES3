# 1973: every blow of a friend or an NPC was seen at the pace of the slowest weapon; a dagger's took 2.5 times as long

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (`showSwing`, the follow section).
- **What:** you see somebody else fight. In the original a dagger flicks and a staff whirls. On your screen both went at the pace of a spear. The blow began
  when it should and was then in slow motion: with a dagger it ended 2.5 times as late, and their next one began before the last had been seen.
- **Who:** whoever watches or fights anybody with a weapon faster than 1, friend or NPC. Retail speeds: short blades 2 to 2.5, staves 1.75, one-handed blades
  1.25 to 1.5, two-handed blades 1.25 to 1.35, one-handed blunt weapons and axes 1 to 1.5; spears, bows, crossbows and thrown ones are 1 and were right. Of the 1412 people of the
  three games' files who carry a close weapon, 1174 have one faster than 1 and 505 a short blade (levelled lists not counted). **Severity:** medium (looks only: when a blow lands is the simulator's).
- **Live:** very probably; `showSwing` never passed a speed. Read, not looked at on live.
- **Cause:** the engine plays all three parts of a blow (wind-up, blow, recovery) at the weapon's speed (`character.cpp`, `weapSpeed`). The copy's were played at 1.
- **Fix:** the same speed for the copy, and the moment of the recovery with it. A weapon that says 0 counts as 1. Bare hands and creatures stay at 1, as in the engine.
- **Not mended:** the recovery is always the small one. The original takes the small, middle or large by how long the button was held, and the pose does not say how long.
- **Proof:** Lua runner, the checks "finding 1973" (the dagger's fails on the old script). Not seen in a game.
- **Needs:** engine rebuild (client Lua). **Ticket:** OT3-3159.
