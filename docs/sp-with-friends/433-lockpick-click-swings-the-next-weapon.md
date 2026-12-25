# 433: a click with a lockpick or probe swung the weapon taken in hand next

- **Where:** `avatar.lua` (`strike.input`).
- **What:** use a lockpick or probe, switch to a weapon within about two seconds, and your avatar on the peer
  swung the weapon with no click from you. The same symptom as finding 431, by another way in.
- **Who:** whoever picks a lock or disarms a trap and draws a weapon, for example a thief about to be caught.
  **Severity:** medium (rarer than 431; the target may be a friend or a peaceful NPC, where it is an assault).
- **Evidence:** live, 2026-12-20 14:37:56.3: a press with a journeyman pick in hand; 1.3 s later the sword is
  up, winds up and lands a blow of strength 0 on the friend standing there. In nine days 19 presses with a
  pick or probe were followed to their release; none wound up with the tool, and this one did with a sword.
- **Root cause:** a click made while the body is busy is queued until the body is seen to wind up. A pick or
  probe has no wind-up, so its click stayed queued for the full two seconds (`START_WAIT_S`).
- **Fix (OT3-1857):** a press with a pick or probe in hand is passed on and never queued.
- **Proof:** Lua runner "finding 433" on the real `avatar.lua` (26 frames of attack after the switch before,
  none now; controls: the tool is still used, the next click with the weapon swings). Needs a peer rebuild. No
  scenario has run.
- **Left:** a click queued with one weapon is still delivered with another taken in hand within two seconds.
