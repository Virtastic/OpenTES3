# 534: a friend's fireball looked like a spell cast on themselves

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (`showSwing`, `MP_CastFx`), on the friends' clients.
- **What:** when a friend cast a spell, your screen always showed the arm gesture of a spell cast on oneself, also
  for touch and target spells. When they used a ring or a scroll your screen showed the same gesture, although
  their own screen moves no arm for an item. The sound, the glow and the projectile were right.
- **Reproduce:** watch a friend cast Fire Bite, then a fireball, then read a scroll.
- **Who:** anyone beside a friend who casts. **Severity:** low (looks only).
- **Root cause:** the gesture came from the attack bit of the friend's pose, which does not say which spell it is, so
  it was fixed to `self`. The cast message does name the spell, but it asked for the animation's `start` key, which
  the retail cast animation does not have (its keys are `self start`, `touch start`, `target start`), so that
  call never played anything.
- **Fix (OT3-1950):** a friend's gesture is played from the cast message, by the range of the spell's first effect, as
  the caster's own engine chooses it. An item plays none. NPCs still use their pose.
- **Proof:** Lua runner, "finding 534": the real puppet.lua, with the retail animation's keys; four checks failed first.
  Engine rebake needed. No scenario has run.
- **Left:** an NPC's touch or target spell still shows the self gesture: their pose does not name the spell.
