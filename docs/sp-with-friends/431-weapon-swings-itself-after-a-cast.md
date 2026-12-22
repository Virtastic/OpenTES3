# 431: a weapon drawn right after casting a spell swung by itself

- **Where:** `avatar.lua` (`strike`, `mpAvatarInput`).
- **What:** cast a spell, draw your weapon within about two seconds, and your avatar on the peer swung it with
  no click from you, at whoever stood in front. Your own screen showed nothing.
- **Reproduce:** next to somebody, cast a heal on yourself and draw a sword at once.
- **Who:** anyone who mixes spells and weapons. **Severity:** high: the target may be a friend, or a peaceful
  NPC, where the blow is an assault.
- **Evidence:** live, 2026-12-20. 14:43:45 a heal starts (health climbing from 59 to 65), 14:43:46.98 the
  sword is up and winds up, 14:43:47.07 a blow of strength 0 on the friend standing there (a miss). At
  14:37:28 to 14:37:32 the same player's heal ended in a swing of strength 0.55 that hit nobody, and the log
  says the owner's use bit was off. In nine days 120 presses reached an avatar with nothing drawn (reading
  them as casts is an inference); each kept the attack held, for two seconds in the usual case.
- **Root cause:** the use bit of the input is also the cast of a spell. The avatar never casts, so `strike`
  kept that press pending (`START_WAIT_S`, meant for a click made while the body is still busy) and released
  it into the next weapon that came up.
- **Fix (OT3-1851):** a press counts only when the same input says a weapon is drawn (bit 4). A button still
  held when the weapon comes up swings, as in the game.
- **Proof:** Lua runner "finding 431" on the real `avatar.lua` (the cast pressed the attack and 24 frames of
  use followed the draw; both fail before, pass now; two controls hold). Needs a peer rebuild. No scenario has
  run.
