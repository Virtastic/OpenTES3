# To build: row 2 of the January plan, shaders made while the first area loads (pass 358)

OT3-1065, notes only, 2026-12-23. Read on `7b60cefda`; nothing here has run. Ticket OT3-3339. Findings 830 (OT3-2302) and 1669 (OT3-2967) are the ground it stands on.

**Built 2026-12-24, switched off, nothing has run.** `?wgprepare=64` turns it on for one start; the default is one number,
`OMW_WGPREPARE` in `play/index.html`. Different from the plan below: (a) off for everybody until s2093 and s2094 have measured
it, or the week of `[boot]` lines has answered section 1; (b) so `[fx] off` does not know it yet (add `wgprepare` there on the day
it goes on); (c) no separate number for low: decide it from a run on a small card; (d) a hidden tab does not wait, its timers can
be a minute apart; (e) the engine's own loading screen answers "do not wait" inside `main()`, where nothing can land;
(f) `Scene::prepare` calls `prewarmTick` twice, once to read the lists and once with the higher limit.

## 1. What is done, and what is left

- **The prepared list itself is built.** Its recording is booked for this night (24 December, 00:20 to 02:00, s2096, `docs/RELEASE-2026-12-25.md`), and the file is committed before 08:00. The January plan did not say so. **Record it again after every release that changes shaders**, with the rebuild's switch off.
- **Left:** the list is not used while the first area loads, 10 to 20 s on a slow machine, because the graphics device is not there yet. `_omw_webgpu_start()` only asks for it, and `main()` loads the first area in the same call. Afterwards the page's screen waits up to 3 s more, or things are missing for a moment.
- **Who gains:** a player who returns to a character, most of all on the first visit after a release. A new character does not need it: the list is made during the opening movie.

**Decide first, for free.** The `[boot]` line of the Christmas release carries `pictureMs`, `listDone` and `listAll`. After a week: if `pictureMs` is under 500 ms in nine of ten WebGPU starts, **do not build this**. If one in ten is over 1,500, build it.

## 2. How the start works, and the three traps

1. **The start can be split without a change to the glue.** Emscripten reads `Module.noInitialRun` after `onRuntimeInitialized` has returned, and `callMain` is exported already (`link-openmw.sh`).
2. **Eight at a time is not enough here.** While `main()` loads, the browser's event loop stands still, so no answer arrives and nothing is topped up. Whatever is to be made during the load must be **asked for before `main()` begins**, all at once. The browser's graphics process goes on working while the page is busy.
3. **The rest of the engine must go on believing that the device is not there until the first load is over.** Today it is not, and code relies on it: the local map (`holdOneShotRtt`) and the map tiles (`rttTextureWaiting`) wait only while `deviceStarting()` says yes. With a device too early the loading screen would also record and submit a frame each time it redraws, without one ever being shown.

## 3. The change

**Engine, `wasm-build/webgpu/omw_webgpu.cpp`:**
- A flag `g.firstLoad`, false by default. While it is set, `device()`, `queue()` return null and `deviceStarting()` returns true.
- New export `omw_webgpu_prepare(int most)`: if the state is Running, call `Scene::instance().prepare(most)` and then set `firstLoad`. Returns how many were started; 0 in any other state.
- New export `omw_webgpu_first_load_done()`: clears `firstLoad`. The page calls it as soon as `callMain` has returned (it does return: the page drives the frames itself). **Not from an animation frame:** a hidden tab has none, and its game would go on without a picture.
- `device()` sets `g.taken`, which ends the retries of a refused start (finding 820). That is right here: something has been made with it.

**Engine, `wasm-build/webgpu/wgpu_scene.cpp`:** `Scene::prepare(most)` sets the in-flight limit to `most`, calls `prewarmTick()` once, and puts the limit back to `prewarmInFlightFor(variant)`. `prewarmTick` already reads this browser's own list first and the shipped one behind it. It needs files (`/resources/shaders/wgsl`, in the file system by then) and the device, no frame and no GL.
- The limit must also not be cut by `kPrewarmHoldMs`: the hold starts later, so nothing to do.
- `shippedTick` sets `st.inFlight` itself; set the limit after it, or pass it in.

**Page, `play/index.html`:**
- In `onRuntimeInitialized`, after `omwRendererEngineReady(Module)`: only if the renderer chosen is WebGPU and the export exists, set `Module.noInitialRun = true` and ask `_omw_webgpu_state()` every 20 ms. At 2: `_omw_webgpu_prepare(most)`, `main`, `_omw_webgpu_first_load_done()` in a `finally`, all three in one task. At 3 or 4, or after **1,000 ms**: `main` as today.
- `main` is `Module.callMain(args.slice())`. Keep the arguments in a variable where `arguments:` is built (about line 5450): emscripten may trap a later read, and `callMain` changes the array.
- **Before calling it, look at `window.__omwStopped` and `#omw-fatal`.** A fatal panel may have come up in between; then there is no start.
- `[boot]`: add `deviceMs` (the wait) and `prepared` (the number asked for).

**Switch and defaults:** `?wgprepare=0` is today's order; `?wgprepare=N` sets the number. Add `wgprepare` to `FX_EFFECTS` in `server/src/config.ts` so that the server can turn it off. Default: 64 on mid and high (`kShippedHold`, what the loading screen waits for), **16 on low**. The low number is a guess: today low makes 4 at a time to spare a small card, and nobody has measured what 16 do there. WebGL2: untouched.

**Shaders:** none change, no budget is touched, no bake of shaders. **Data:** none but the list. **Needs:** engine bake and page. **Effort:** 1.5 days with tests (estimate).

## 4. Tests that are red before

- `server/test/pictureheld1669.test.ts`, last test: it **pins today's order** ("main() follows in the same task", no `noInitialRun`). Turn it round: the page sets it on WebGPU alone.
- New `server/test/firstload.test.ts`, with the page's own function and a clock: (a) `prepare` is called before `main`; (b) device after 5 s: `main` at 1,000 ms, once; (c) state 3: `main` at once; (d) WebGL2: `main` in the same task; (e) a fatal panel during the wait: `main` never; (f) `--start` and its cell reach `main` unchanged; (g) `first_load_done` is called once after `main`, also when `main` throws.
- `scene_logic_test.cpp`: a state with 64 entries and the limit 64 starts 64 in one call; today it starts 8.

## 5. The run that decides

- **s2093 with `S2093_LIST=1`** (first visit with the shipped list), once with `S2093_QUERY=wgprepare=0`, once plain. Compare the line `prepared when the world came up` (`done` of `total`), `pictureMs`, and the draws left out in "first". Then **s2094** (three doors), and s193 and s170 for the order of the start.
- **The two pictures:** the first frame after the loading screen, both ways, returning to Balmora. Today a wall or a person may be missing; after, nothing may be.
- **To beat:** no run has measured `pictureMs` yet, so take the plain value first. From the live site (engine 541aa95e601e, nine days): 61 lines with a frame over 250 ms in the first 90 s, **45 from files, only 6 from shaders** (0.5 to 1.0 s each). This note helps those 6, not the 45.
- **Must not change:** time to the first frame by more than `deviceMs`; the local map after the first load (drawn, not black); the number of lost devices; low's frame time (nothing runs per frame).
- **Smallest version worth shipping alone:** mid and high only, 64, low as today.

## 6. The WebGPU rebuild

Asked and answered (by reading, `3140684c5`): **step 1 needs nothing in the list.** A group stays on the old path until its own pipeline is ready, so no hole. Record the list with `wgen` off, or it lacks what the old path still draws. When the new path becomes the default, its pipelines need a line kind of their own and a new version in the file's header; a further variant of today's lines would not do.
So this can be built before or after step 1. `prepare` is then the place that starts both kinds.
