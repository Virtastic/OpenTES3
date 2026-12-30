# 2782: the sounds of an area fell silent for as long as a torch burned or it rained

- **Where:** `openmw/apps/openmw/mwsound/soundmanagerimp.cpp` (`updateRegionSound`, `updateSounds`, `clear`). **Ticket:** OT3-3740.
- **What the player notices:** outdoors, wind gusts, howls and falling rocks are heard now and then, by the region. At some moment they stop, and none comes for minutes or hours.
- **Who is affected:** everybody outdoors, alone and with friends. **Severity:** medium. By reading; the live build has it, and so has OpenMW itself.
- **Cause:** a new area sound waits until the last one has ended, and the last one is remembered by pointer. When it ended, the manager forgot its two other remembered sounds (under water, near water) and not
  this one. The sound's object goes back to a pool, and the pool hands out the last returned first. If the next sound is a loop (a torch, a fire, the rain), "is the last area sound still playing?" is answered
  yes for as long as that loop runs.
- **Mend:** it is forgotten where the other two are: when it ends, and when everything is stopped. On by default, no switch: nothing sounds that the original does not play.
- **Proof:** `areasounds2782.test.ts`: every sound the manager remembers by pointer is forgotten in both places (red without the mend by its text). Not run, not compiled, not heard.
- **To hear in a game:** ten minutes in the Ashlands or on Solstheim with a torch in hand: area sounds go on coming.
- **Needs:** the engine. No server, no simulator (it plays no sound).
