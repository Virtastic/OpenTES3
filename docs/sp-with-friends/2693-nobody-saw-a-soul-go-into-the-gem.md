# 2693: nobody saw or heard a soul go into the gem

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp`, `soulTrap`.
- **What:** in the original the light of Soul Trap stands where the creature fell, with a sound, when its soul goes into a gem. Online
  the creature dies on the simulator, which has no screen: the catcher only read the line, and a friend had nothing at all.
- **Who:** everybody who fills soul gems. **How to see it:** cast Soul Trap at a mudcrab with an empty common gem in the pack and kill
  it. **Severity:** low.
- **Mended (OT3-3668; not yet built, run or played):** the simulator says it by the message of finding 2692 (`catch`), to the catcher
  too, and the page puts the original's light and sound where the creature lies.
- **Proof:** `server/test/bodyflash3667.test.ts`, `wasm-build/lua-tests/run.lua`, s2449 (269301). Unrun.
