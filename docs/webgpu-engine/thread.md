# Part thread: the picture on its own thread

2026-12-22, OT3-2573. **Measured** = in the installed Chromium 159 and Firefox 161 on software adapters, on a busy machine: what
works, not how fast. Only "the run that decides" has run on a card; nothing here has run in Safari or in the engine. Test: `wasm-build/webgpu/gen/thread-test/`. How step 1 should
draw, on any computer: `node measure.mjs --decide` in that folder (Node 22, Chrome, Firefox; `--low-power` for the built-in chip).

## The answer
**Yes.** A pthread with its own device, made through emdawnwebgpu (6.0.1, wasm64, wasm exceptions, the engine's flags), draws to the
page's canvas while the page's main thread is blocked: 42 to 60 frames a second submitted and finished, in both browsers.

| question | Chromium | Firefox |
|---|---|---|
| WebGPU from an emscripten pthread | yes | yes |
| OffscreenCanvas with emdawnwebgpu | yes, also without `-sOFFSCREENCANVAS_SUPPORT` | the same |
| Do callbacks (map, work done, pipelines, errors) come while the page is blocked, on the thread that asked? | yes | yes |
| Device, queue, buffer, texture, pipeline or command buffer sent to another thread | refused, each | refused, each |
| `writeBuffer`, `writeTexture` straight from shared memory | yes | yes |
| Resize, readback, a lost device made again on the same canvas, by the thread alone | yes | yes |
| A thread that does not return to its event loop | no picture, no answers until it does | no answers; picture not seen |
| Calls that wait for the page | none found | `fetch` waits; **`createImageBitmap`, `convertToBlob`, `new Worker` freeze the whole thread** |
| Did the screen itself change during the block? | yes, see below | **not shown**: headless Firefox gives no such pictures |
| indirect-first-instance, timestamp-query, clip-distances, BC textures | all four | all four |
| Input to the first frame that knows it, median (tiny frames) | 7 to 13 ms | 5 to 6 ms |
| Frame written to frame **on screen** | not measured: needs the card and a real screen | the same |

**One fault, not explained.** In 7 of 30 Chromium runs the canvas stood still for the whole block, though every frame was submitted and the
rest of the page moved. With a `requestAnimationFrame` loop on the page, which the game always has, 0 of 18. Look at it again on the card.

## What follows for the plan
1. **The thread cannot come early.** GPU objects belong to one thread. While old and new path draw into the same colour and depth (steps
   1 to 3), they share a device, so the new path records on the main thread. The thread takes over everything at once, after the last draw has
   left OSG. That includes what **no part owns yet**: interface, sky, water, particles, maps, the figure in the inventory, post-processing.
2. **It hides no stall.** Input and the camera come from the main thread. If that stands still for a file, the last view is drawn again.
   What it gives: the picture's time runs beside the game's instead of after it, and new pipelines and uploads stop holding up the game.
3. **So it may not be worth it.** If the picture costs the main thread 2 ms after step 3, two ms is all it can win, for one more
   frame of delay at worst. Measure then, and decide by number.

## Design
- **Owner.** One pthread owns device, queue, canvas and every GPU object. It runs from its own `requestAnimationFrame`, returns to its
  event loop after each frame, and never waits for the main thread. It is started while the page runs, from the pool (one more).
- **What crosses, main to picture, in shared memory.** (a) *Changes*: `WorldChanges`, materials, bytes to upload. A queue, in order, nothing
  skipped. (b) *The frame*: view, lights, moved things, time, weather, interface vertices, canvas size, switches. Three slots, the newest
  wins. Each frame names the last change it needs; the picture thread applies up to that one first. Nothing new: nothing drawn.
- **What crosses back.** `Answer`s, readbacks, counters, "the device is lost". The main thread looks once a frame and never waits.
- **Uploads.** Written from shared memory by the picture thread, with a limit per frame. The main thread may free the bytes only when
  the picture thread has said so: today they die with the OSG object.
- **Readback** (screenshot, save picture, maps): asked with a number, mapped on the picture thread, bytes into shared memory, taken in a
  later frame, as `wg_readback` does now. PNG is made in C++, never with `convertToBlob`.
- **Resize.** After the handover the page may no longer set `canvas.width` (it throws, measured). SDL and the page do that today: both
  must write the size into the frame instead. CSS size, mouse and keyboard stay with the element.
- **Lost device.** The thread makes a new one on the same canvas and asks for everything again. If that fails, today's plan: the page
  reloads. **WebGL2 changes nothing**: the renderer is chosen before the handover, because a canvas once handed over never gives a
  WebGL2 context (measured). Falling back later means a reload, as today. No new link flag touches its build.
- **Input delay.** At worst one frame more. If it is felt: the picture thread reads the newest mouse angle itself, just before it makes
  the matrices. That needs point 2 below.

## What the contract must hold
1. Plain data, as frozen. Also no pointer to bytes without an owner: **bytes to upload need a struct of their own** with a release (step 4).
2. **View test, matrices and arguments are a function of the retained scene and a `View`**, with nothing from OSG and nothing global, so that it
   can run on either thread. `GroupsInView` inside OSG's cull is the exception of step 1 and must end with today's shadow maps.
3. No question that needs its answer in the same frame. `Answer` gets the number of the frame it belongs to (step 4).
4. No clock, no random number, no setting read while drawing: they come with the frame.
5. New code in `gen/` reads nothing from the page. Today's renderer has 53 lines with `EM_ASM`, 40 that name `globalThis.__omw…` and 14
   `location.search`: on another thread these are another page's. Switches are read once on the main thread, counters are written by it.
6. No file access while drawing. Emscripten sends it to the main thread and waits (so its documentation says; from memory, not measured).

## Recorded draws or one compacted draw: the run that decided (2026-12-23): COMPACTED IS NEEDED
`node measure.mjs --decide`: 1764 recorded draws with a quarter in view (Balmora on high, computed) against the same triangles in 249 compacted
draws, plain and with 4x MSAA, twice, the second time in the opposite order; Chrome, then Firefox. About 3 minutes a browser, never over ten for both.
The rule was written before there was a time: **recorded draws hold if they cost at most 1.0 ms a frame more** on the page's thread, in the browser's
GPU process and on the GPU, each by itself. It prints one line a browser, and none that sounds like a result for a wrong picture, a software adapter, a missing
number or two rounds that disagree. In Firefox on Linux the time of its parent process is read (it has no GPU process there), and the kernel is asked
whether the card did any work for it, because Firefox names no adapter.

| line | what follows |
|---|---|
| RECORDED DRAWS HOLD in both | step 1 stays as it is (`gen/gen_record.*`) |
| COMPACTED IS NEEDED in one | `gen_record.*` is written again for part cull's design; nothing outside it knows what a bundle is |
| NEITHER, or the browsers differ | the lead and the maintainer decide with the table |

**Measured on 2026-12-23, Arc A750, Linux, Chrome 159 and Firefox 161**, ms a frame on the GPU, the empty pass taken off, always 285k triangles drawn. Both
rounds and both browsers agree within 0.02 ms, except 8000 draws.

| | plain | 4x MSAA |
|---|---|---|
| 1764 recorded; the same with 100%, 50% and 25% visible (MSAA: 100% and 25%) | 5.08 to 5.09 | 5.04 to 5.08 |
| 8000 recorded, 50% visible (the card at about 2400 MHz, everything else at 1000) | 13.8, Firefox 15.2 and 16.4 | |
| 249 compacted, compute included | 1.15 to 1.16 | 1.19 |
| 29 compacted, compute included | 0.37 to 0.38 | 0.63 to 0.64 |

- Page thread: at most 0.20 ms for all of these. Chrome's GPU process: 3.5 to 4.5 recorded, 0.9 to 1.4 for 249 compacted, with the computer 28% busy
  before that run. Firefox's process times are no use: its empty pass read 4.5 to 20.7 ms.
- **It is a price per draw, not per empty draw:** about 2.9 us at 1000 MHz, visible or not; the compacted way pays 2.4 for each of its own. The browser's check
  of the arguments lies outside the pass and takes 0.03 ms. Concluded, not measured: the card and its driver. Whether the indirect draw or the
  material change before each one is the dear part cannot be told: the page always has both.
- **The game would pay less than the page**, which runs all 126 bundles; the game runs those of groups in view. Computed in proportion to 1764: Balmora on high 615
  draws 1.8 ms, 891 at most 2.6; Vivec 800 and 949, 2.3 and 2.7. That is 0.6 to 1.6 more than 249 compacted. Not reckoned from the 8000: another clock.
- Not measured: an integrated chip, Windows, macOS.

Lead, 2026-12-23: the new path ends with compacted draws. Step 1 is first joined and run with the recorder below, because the hand-over has to be proved first.

### What the price is made of: the next run (`node measure.mjs --why`, about 2 minutes a browser; no times yet)
1764 recorded draws again, with one thing taken away at a time, GPU time only, no MSAA, two rounds. "Cheap" is at most half of the full case. Written before the run:

| line | meaning | what follows |
|---|---|---|
| THE INDIRECT DRAW IS DEAR | plain draws alone are cheap | a bundle a group with plain draws; no arguments; the bundles that run are the cull |
| THE MATERIAL CHANGE IS DEAR | one material alone is cheap | copied draws, one a material; texture arrays (29 instead of 249) are worth more than thought |
| EITHER IS DEAR | each alone is cheap | as the first line |
| ONLY BOTH TOGETHER | cheap only without both | copied draws, plain ones |
| EVERY DRAW IS DEAR | not even then | only fewer draws help: copied draws |

The second half of the line decides what is built. DIRECT BUNDLES WILL DO if 891 plain draws of whole chunks cost at most 1.0 ms more than 127 copied ones;
else COPIED DRAWS ARE NEEDED. Both are the most in view in Balmora on high, computed by part cull; in Vivec 949 draws and 204 materials. A group that runs draws its parts
out of view as well: 687k triangles at most, 470k at the median, instead of 285k. Also in the run: 1764 with the arguments not written again, 615 and 891 indirect, 615 plain
(470k), 249 compacted plain and 249 copied.

**Copied draws**, agreed on paper with part cull, 2026-12-23: the CPU's view test gives each bucket its count and place, one dispatch copies the visible parts' indices
in a fixed order with `baseVertex` added, and each bucket is one plain `drawIndexed`. The design is in cull.md, "A compacted draw". What `run()` needs from the vertex entry:
- the group's number per **vertex**: slot 3 stays uint32 at location 7 and becomes step mode "vertex", as long as the vertex arena and in step with it (one for each vertex stride), 4 bytes a vertex,
  written when a group enters and again when a geometry moves. Two live objects cannot share a mesh's vertices: each gets a copy;
- slots 1 and 2 (per draw and constant) equal for all parts of a bucket, or in the bucket's key;
- the index arenas readable by compute, 16-bit indices unpacked there, and a compute pass before the scene pass opens.

## Pictures the old path draws whole
`skipped` in `__omwWgen` counts only those in which claimed groups had already been left out of the old path's cull and `run()` then drew none: **something is missing in
that picture**, so the number should stay near 0. In all others the claimed bit stays on, nothing is missing, and `skipped` does not move.

| picture | how | `skipped` |
|---|---|---|
| no `frameBegins()`: loading screen, message box, film, screenshot | claims count for one picture after `frameBegins()` | no |
| `why` is set: not started, no frame yet, a frame still open, `__omwWgenShow` is false | `begin()` says no | no |
| the scene pass has another shape than in the last frame (samples, formats, post-processing) | `why`, until one picture has been drawn with it; then groups return one by one | no |
| a map of the pass, or a texture that a material names, was destroyed outside an open frame | found in `draw()` | **yes** |

When a map of the pass is merely another one now (shadows on or off, another size or number), the picture is drawn with the last picture's maps, which live until
the submit; the next step records for the new ones. Its shadows may be wrong for that one picture; without this its houses would be missing.

## How step 1 records (`gen/gen_record_plan.hpp` pure and host-tested, `gen/gen_record.*` for webgpu.h; never run in the engine)
- One bundle a group, one indirect draw a part, all arguments in one buffer; a frame writes only what came into view or left it.
- A bundle whose texture, shape, arena, pass or bind group went is dropped between two frames, before the cull, and recorded again within a limit of
  milliseconds a frame. Until then the old path draws the group. It is recorded only while part material calls it Ready: a group that waits is not told
  what it loses meanwhile, so a bundle made then could name a buffer that is gone (two arenas growing in frames that follow each other). Each bundle is made in an error scope and used only once the browser has found no fault.
- Run in Chromium 159 and Firefox 161 on software adapters (2026-12-23, `thread-test/record.cpp`, compiled with emscripten 6.0.1): 400 random frames each, once more after the change to material's answers, with
  groups, buffers, bind groups and samples changing and some groups faulty on purpose. The picture equals plain draws byte for byte in every frame, no draw is
  missing, and no error reached the page. Its scene is made up: six triangles, not the engine's vertices, pipelines or shaders.
- **For later:** when an arena grows, every group goes back to the old path for some frames. The lead can let the outgrown buffer live until nobody
  names it (it costs that memory for as long); then nothing has to go back. Not in step 1.
