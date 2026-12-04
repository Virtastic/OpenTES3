# The Web Audio listener update walks all 256 sound sources three times a frame (pass 44, profile read)

Priority: P2 (AU1, AU2), P3 (AU3, AU4). Engine side only: the emscripten OpenAL glue in `openmw.js` (AU1, AU2)
or `openaloutput.cpp` (AU3, AU4). Needs an engine rebake; no peer change (the peer has no audio device), no assets,
no licence questions (emscripten's `library_openal.js` is MIT; a patched copy keeps its header).

This is not a graphics feature, but it is frame time on the main thread on both renderers, in the same frame as the
draw, so it counts against the same budget (`~/opentes3-work/perf-budget.md`).

## What we have now

- **The engine asks for 256 sources.** `OpenALOutput::init` (`openmw/apps/openmw/mwsound/openaloutput.cpp:1316`)
  takes `min(ALC_MONO_SOURCES + ALC_STEREO_SOURCES, 256)` and falls back to 256; emscripten's AL reports no limit,
  so every harness log says `Allocated 256 sound sources`. On a desktop OpenAL Soft that is free: sources are
  structs in a mixer thread.
- **The listener is set with three calls a frame.** `OpenALOutput::updateListener` (`openaloutput.cpp:1969-1971`)
  calls `alListenerfv` for `AL_POSITION`, `AL_VELOCITY` and `AL_ORIENTATION` once per `SoundManager::update`.
- **Each call walks every source.** In emscripten's AL (`play/openmw.js`, `AL.updateListenerSpace`) every
  listener setter ends with `for (var i in ctx.sources) AL.updateSourceSpace(ctx.sources[i])`: a `for-in` over an
  object keyed by id, then for each source with a `PannerNode` the full relative-space transform, six reads and up
  to six writes of `AudioParam.value` (each a call into Blink), and the Doppler shift (which can reschedule the
  source's audio through `updateSourceRate`). A source gets its panner the first time it plays a mono buffer
  spatially (`initSourcePanner`) and **keeps it while idle**, so the walk grows over a session toward 256 panners,
  most of them silent. `alcSuspendContext` / `alcProcessContext` around the update batch nothing here.
- **Measured** (self time in the Dec 1 frame profiles, `~/opentes3-work/logs/wg10-2-webgpu-sky/*.cpuprofile`,
  Seyda Neen at noon, a few seconds after load, i.e. a fresh session with few panners yet):

  | run | frames | `updateSourceSpace` ms/frame | `updateListenerSpace` | engine `sound` phase |
  |---|---|---|---|---|
  | WebGL2 street | 126 | 0.40 | 0.02 | |
  | WebGL2 east-up | 112 | 0.73 | 0.09 | |
  | WebGPU street | 120 | 0.72 | 0.06 | |
  | WebGPU east-up | 97 | 0.82 | 0.06 | 1.01 ms (`phase.sound`) |

  So 0.4-0.9 ms a frame on the A750 laptop's CPU, one of the largest single JS items in the frame (after
  `(program)`, ahead of `writeBuffer` and `setBindGroup` on WebGPU). The `AudioParam` work Blink does on the audio
  side is not in these numbers. It grows with the session (more sources keep panners) and scales with a slower CPU:
  on a 2-3x slower laptop it is 1-2.5 ms, i.e. the whole low tier's budget.
- The time is spent moving silent panners: Doppler and position on a stopped source change nothing audible. A
  source about to play is positioned by the engine first (`updateCommon` -> `alSourcefv(AL_POSITION)` ->
  `setSourceParam` -> `updateSourceSpace`), but `AL.setSourceState` itself does not re-run the transform, so a
  patch must add that call on the transition to playing.

## Improvement

- **AU1 (P2): update only playing sources, once a frame.** Patch the AL glue so the listener setters only mark the
  context dirty, and `alcProcessContext` (already called by `OpenALOutput::finishUpdate` every frame) runs one walk
  over the sources whose `state === AL_PLAYING (0x1012 = 4114)`, kept in a small array maintained by
  `setSourceState` instead of `for-in` over the id map; `setSourceState(4114)` also calls `updateSourceSpace` so a
  source that starts after the listener moved is placed against the current listener.
  Expected: 3 walks of up to 256 become 1 walk of the playing few (a busy street: 5-20). Saves roughly the
  whole 0.4-0.9 ms. How: a `--js-library` override of `AL.updateListenerSpace` and `_alcProcessContext` linked in
  `link-openmw.sh` (no emsdk fork), with a node unit test that runs the patched functions against fake
  `PannerNode`s (counts `AudioParam` writes per frame, playing vs stopped sources), like `webgpu-perf.test.ts` does
  for the pass replay.
- **AU2 (P2): skip the Doppler step when the factor is 1 and nothing moved.** `updateSourceSpace` already early-outs
  only when positions or velocities are exactly equal; with AU1 it runs on few sources, so this is a small extra.
  Fold it into AU1's patch only if the test shows `updateSourceRate` firing on idle frames.
- **AU3 (P3): fewer sources on the web.** Cap `maxtotal` at 64 under `__EMSCRIPTEN__` (`openaloutput.cpp:1320`).
  Vanilla Morrowind mixes far fewer than 64 at once; OpenMW's `SoundManager` already steals the lowest-priority
  source when the pool is empty. Cheap and bounds the walk even without AU1; risk: a crowded fight or the Ghostfence
  hum plus weather plus music could drop a quiet sound sooner. Check with the s-scenarios that count sounds before
  making it the default.
- **AU4 (P3): release idle panners.** When a source returns to the free pool (`OpenALOutput::finishSound`), detach
  its buffer so the next play rebuilds the graph; only worth it if AU1 is not done.

## Cost and measurement

- Effort: AU1 about half an agent-day with its test; AU3 a one-line change plus a scenario check.
- Frame time: cost-saving on every tier, both renderers. Allowed on low by the budget rule (only zero-cost or
  cost-saving changes).
- Measure with `wasm-build/frame-profile.mjs` before and after: `updateSourceSpace` self ms/frame and the
  `sound` phase, on a 2-minute walk (so panners accumulate), not a fresh load.

## Risks

- Browser: `PannerNode` positions not updated while a source is stopped are set again on `play`; a looping source
  that is *playing* is in the list, so ambient loops (`Ghostfence`, water, fires) still follow the listener. Firefox
  uses the `setPosition` fallback path in the same function; the patch keeps both branches.
- MP: none; audio is local to each client. The peer has no audio.
- Any emsdk upgrade must re-check the overridden functions (the test pins their shape).

## Implementation spec (pass 53, OT3-1502): AU1

Code read at `9df2b86a9`. Engine side: `OpenALOutput::startUpdate` (`openmw/apps/openmw/mwsound/
openaloutput.cpp:1945`, `alcSuspendContext`), `finishUpdate` (:1950, `alcProcessContext`, then the inline stream
pump), `updateListener` (:1961, three `alListenerfv`), source pool size (:1315-1327). Glue (6.0.1
`src/lib/libopenal.js`; shapes seen in `play/openmw.js`): `AL.updateListenerSpace(ctx)` sets the listener
`AudioParam`s then walks `for (i in ctx.sources) AL.updateSourceSpace(ctx.sources[i])`; `AL.setSourceState(src,
state)` (4114 = `AL_PLAYING`); `alcProcessContext` is a no-op.

**The change.**
1. New `wasm-build/js/omw_openal_glue.js`, linked with `--js-library` in `link-openmw.sh` (same place and the
   same build guard style as GG1: `OMW_AL_GLUE=${OMW_AL_GLUE:-1}`). It redefines `$AL` members by wrapping at
   startup rather than copying the whole object: a `$omwAlPatch` with `__postset` that runs after `AL` is
   defined and
   - replaces `AL.updateListenerSpace = (ctx) => { <the listener-param half, unchanged>; ctx.omwDirty = true; }`
     (no source walk);
   - wraps `AL.setSourceState`: after the original, keep `ctx.omwPlaying` (a `Set` of src) in step: add on
     4114, delete otherwise; on 4114 call `AL.updateSourceSpace(src)` so a source starting after the listener
     moved is placed now;
   - removes a source from `omwPlaying` in the `alDeleteSources` path (wrap `AL.freeSource`/the delete
     function as named in 6.0.1).
   It also redefines `alcProcessContext(ctx)`: `var c = AL.contexts[ctx]; if (c && c.omwDirty) { c.omwDirty =
   false; for (var src of c.omwPlaying) AL.updateSourceSpace(src); }`. `OpenALOutput::finishUpdate` already calls
   it once per `SoundManager::update`, after the three listener calls.
2. Runtime rollback: `?algl=0` / `Module.omwAlGlueOff` makes the replaced `updateListenerSpace` call the
   original (kept as `AL.omwOrigUpdateListenerSpace`) and `alcProcessContext` a no-op again.
3. Keep both `positionX` and `setPosition` branches (Firefox) untouched: they live in the half copied verbatim.

**Parity check.** Node test `server/test/openal-listener.test.ts` (or `wasm-build/openal-glue.test.mjs`): load the
library file against a fake `AudioContext` with fake `PannerNode`s; for a frame of three listener calls + process,
the playing sources' final `AudioParam` values equal the stock path's, stopped sources get no writes, a source
started after a listener move is placed against the new listener. In game: a 2-minute walk in Balmora and the
Ghostfence hum (looping ambient) with headphones, `algl=0` vs `1`: no audible difference; an existing sound-count
scenario passes.

**Measurement.** `frame-profile.mjs` on a 2-minute walk (panners accumulate), both renderers:
`updateSourceSpace` self <= 0.1 ms/frame (from 0.4-0.9), `phase.sound` down accordingly.

**Risks.** A looping source paused (4115) then resumed must re-enter the set (handled by the wrap). Doppler on a
stopped source is inaudible by definition. Emsdk bump: the test pins the wrapped function names; the link step
fails if `AL.updateListenerSpace` is not found at `__postset` time (throw in the patch, caught and logged as
`[audio] AL glue not applied`). Effort half a day. Relink + engine rebake; the peer has no audio.
