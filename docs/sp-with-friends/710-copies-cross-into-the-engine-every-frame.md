# 710. Every NPC's copy crossed from Lua into the engine 18 times a frame standing, 34 walking

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` `onUpdate`; new bindings `mp.puppetState`,
  `mp.puppetControls`, `mp.puppetAtRest` (`openmw/apps/openmw/mwmp/luabindings.cpp`); `interp.lua` `settled`.
- **Who is affected:** everyone in a town, most of all laptops with integrated graphics. In 94% of their
  slow windows the main thread is the limit, not the GPU (48 live sessions, nine days).
- **Severity:** high for low-end machines; no wrong behaviour, only frame time.
- **Ticket:** OT3-2038.

## Cause

`puppet.lua` runs on every NPC and creature of the cells in view, inline in the frame. It read the body
one property at a time (position, then its x, y and z, the rotation twice, a swim and a levitate check,
the stance), wrote up to eight controls one at a time, and asked for magic hits with a new table each
time. An NPC that stands still sends no poses, and its copy still went through all of that every frame
to come to the same answer: stand.

In the saved Seyda Neen CPU profiles (2026-12-01, frames of 32 to 34 ms) `LuaManager::update()` is 4.8 to
5.4 ms, about half of all main-thread work outside the renderer, and the scripts on actors are most of it.

## Fix

- One call reads everything the frame needs, one call writes all controls. The values are the same.
- A copy that parked twice running on one spot, with nothing pending (a glow, an equip, a swing's
  recovery, an interpolation still settling), rests: each frame asks the engine one question, "does it
  still stand exactly there, with no spell waiting?". Any event to the script ends the rest, and so
  does the body moving by itself (pushed, a lift, a fall). Friends' copies do not rest: they keep
  their drift samples.
- One flaw went with it: the engine hands the run and sneak flags back a frame late, so a parked copy
  written with zeros every frame could flip its sneak posture for as long as it stood, when a long
  frame had come right after its last pose. A parked copy now writes its posture.

## Proof

- `wasm-build/lua-tests/framecost.lua` (Lua runner) counts the calls on a small model of the engine.
  Standing: 18 before, 1 now. Walking: 34 (a creature 36) before, 5 or fewer now. The old script fails it.
- The same file runs 24 random lives of 3000 frames (walks, pushes, falls, spells, glows, gear, deaths,
  teleports, long frames), with the rest and without: same body and same events in every frame.
- Run once by hand: the old `puppet.lua` against the new one over 200 such lives. Position, heading,
  stance and events are identical in every frame; only the run and sneak flags of a parked body differ.
- **Not measured:** the saving in a browser. It needs a bake: compare `lua` in the `phases=` field.

Needs an engine rebake (C++ and client Lua).
