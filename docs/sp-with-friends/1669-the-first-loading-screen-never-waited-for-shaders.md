# 1669: the first loading screen never waited for the prepared shaders

- **Where:** WebGPU; `play/index.html` (`__omwLoading`, `pictureWaits`). Page only. **Ticket:** OT3-2967.
- **What a player sees:** after joining, the loading screen lifts and walls, people or things are missing for a moment.
- **Cause:** a mesh whose pipeline is still being made is left out of the picture (finding 827). The loading screen was meant to hold for the
  prepared list, 3 s at most (OT3-1792, finding 830). At the start it cannot: `_omw_webgpu_start()` only asks for the graphics device, and `main()`
  loads the first area in the same call. The device arrives after that call, so when the engine's loading screen ends the list is not even read and
  `omw_wgpu_prewarm_hold` answers "do not wait". The harness logs show the order: "Starting a new game" comes before "device ready".
- **Who:** everybody who returns to a character on WebGPU; most on the first visit after a release with new shaders, and on a slow machine.
  **Severity:** medium. The live build has no prepared list and makes every pipeline on the spot, so there the same moment is a standstill.
- **Fix (OT3-2967):** the page's own loading screen stays until two frames were drawn since it was asked to go and the last one left nothing out,
  3 s at most. It does not wait on WebGL2, for a new character (its game begins when the movie ends, finding 582), when the connection failed or the
  name picker is under it. `?wgfadehold=0` (or `wgfadehold` on `[fx] off`) turns it off, together with finding 829's wait.
- **To see it in the live log:** the `[boot]` line now has `pictureMs` (how long it waited; 3000 or more: the limit ended it), `listDone` and
  `listAll` (prepared pipelines ready by then, and on the list).
- **Proof:** `server/test/pictureheld1669.test.ts`: without the fix the screen is gone after 0 ms. Not run in the game.

## The first two minutes on the low tier (read in the code, 2026-12-23)

- **The list for low:** empty until s2096 has recorded it; at most 256 entries.
- **Behind the loading screen:** none during the load itself. Somebody who watches the opening movie gets the list made meanwhile, 4 at a time;
  somebody who skips it gets what landed by then. A returning player gets what lands while the world settles (1.5 to 5 s) and in the wait above.
  Later loading screens hold for the first 64, 3 s at most.
- **During play:** 2 of the list at a time, none while something in the picture waits for its own.
- **A pipeline that is not on the list:** new in the picture: made by the browser beside the game, the thing is missing until then. The interface and
  pictures drawn once: on the spot. The ground and things of a kind already in the picture: on the spot, two a frame.
- **Not known:** how long one pipeline takes on such a machine. So whether 3 s are enough for a list of 256 is open; `listDone` will tell.
- **What the recording lacked:** all retail meshes have 55 kinds of material as far as a pipeline is concerned. Of what a new player meets, only the
  cast effect of healing spells (also shield and area spells) was in none of the short tour's places. The guar's body depends on the races shown.

## For after Christmas

The 10 to 20 s of the first load are lost for this work on a slow machine, because the device is not there yet. Starting `main()` only once the
device has arrived would let the list be made during the load. It changes the order of the start for everybody, so it needs its own test runs.
