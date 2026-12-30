# 2783: a friend was gone, and their torch crackled on

- **Where:** `openmw/apps/openmw/mwworld/scene.cpp` (`removeObjectFromScene`), `mwsound/soundmanagerimp.cpp` (`stopBodyLoops`), `mwrender/npcanimation.cpp` (where the loop begins). **Ticket:** OT3-3741.
- **What the player notices:** a friend with a burning torch signs out, goes through a door or recalls. The crackle stays in the empty air where they stood until you are out of hearing or the place is
  unloaded. Every time they come and go with it there is one more. The run of a werewolf friend stays the same way.
- **Who is affected:** whoever plays with friends in the dark; alone, a companion or somebody a script takes away. **Severity:** medium. By reading; the live build has it.
- **Cause:** the loop of a carried light begins with the body's picture and ends only when the light is put away. When a body left the scene its sounds were left on purpose, as in the original, where hardly
  anybody with a torch vanishes in front of you. Online friends do it all evening, each time with a new body.
- **Mend:** whoever leaves the scene takes the loops of their body along. A single sound (the last word, a thud) rings out, a loop that a script plays is the script's to stop, and things that are not people or
  creatures stay as they were. On by default, no switch.
- **Together with OT3-3685** (a sound that waits for its file): a werewolf's run may still be waiting when the body goes. At the join `stopBodyLoops` also gets `mPendingSounds.erase(ptr.mRef)` inside `__EMSCRIPTEN__`,
  or a loop begins for a body that is gone.
- **Proof:** `bodyloops2783.test.ts` (by the text of the code). Not run, not compiled, not heard.
- **To hear in a game:** two players at night, one with a torch: out by the door and in again three times. Silence when they are out, one crackle when they are in.
- **Needs:** the engine. No server, no simulator.
