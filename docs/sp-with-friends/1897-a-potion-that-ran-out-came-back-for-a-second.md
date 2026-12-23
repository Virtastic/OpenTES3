# 1897: a potion or spell of your own that ran out could come back for a second

- **Where:** `global.lua` `MP_AvatarActiveSpells`, `avatars.lua` `avatarEffectsTick`, on the simulator.
- **What:** when an effect of your own ends, the page says so and the simulator takes it off your avatar. The engine does that after the frame, but the
  book of what is yours was closed at once. Once a second the simulator looks for what the world has put on you. When that look fell into the
  frame between, the ended effect belonged to nobody: it was told to the page as something new, and put on again with its full length.
  The next look took it off, a second later.
  - A Levitate, a Fortify Health or an Invisibility was back for a second after its end. The server also counted it among what the world had done to you.
  - With finding 1893 it would flash and sound too, for nothing.
- **How often:** one or two frames of each second, so perhaps every tenth to thirtieth end of an effect, more when the simulator is slow (reckoned, not measured).
- **Who:** everybody online. **Severity:** low to medium.
- **Found by:** the question whether 1893 can sound for something old. The other ways were read and are quiet: after a login, a new body, a door or a simulator that
  starts again, whatever still runs is handed over as the player's own and is never told back. Diseases and curses go another way (`SelfSpells`), without flash or sound.
- **Fix (OT3-3042):** the simulator remembers which ones it is taking off, for as long as they can still be seen, and does not take them for new.
- **Proof:** Lua runner, "finding 1897" (fails before), and two checks beside it that what is handed over is not told back, and that what the world really does is. Not played.
- **Needs:** peer rebuild. The live build 8093645c has the fault (without the flash).
