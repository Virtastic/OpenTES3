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

## Ready-to-apply diff (pass 104, OT3-1502): AU1

How it links: like GG1 (pass 103), a `--js-library` (`wasm-build/js/omw_al_glue.js`, emscripten's MIT header kept)
next to `-lopenal` on the main link, plus a link-time guard. The stock bodies were read from the generated
`play/openmw.js` (emscripten 6.0.1, MEMORY64, pthreads; no emsdk on the host and no `docker run` during the sweep).

What it changes (the spec of pass 53, with three refinements found in the generated code):
- `AL.updateListenerSpace` is wrapped, not copied: the stock function runs on a reused view of the context with an
  empty `sources` map, so the listener `AudioParam`s (both the `positionX` and the Firefox `setPosition` branch)
  are set by emscripten's own code and only the source walk goes. It then marks `ctx.omwDirty`. This also covers
  `alSpeedOfSound` / `alDopplerFactor`, which call `updateListenerSpace` through `setGlobalParam`.
- `AL.setSourceState` is wrapped: on a transition to `AL_PLAYING` it runs `AL.updateSourceSpace(src)` **before**
  the stock body, while the source is not yet playing, so the Doppler shift is current when the stock body
  schedules the audio (after it, `updateSourceRate` would cancel and reschedule). After the stock body,
  `ctx.omwPlaying` (a `Set`) gets the source if its state is 4114, loses it otherwise. No separate delete wrap is
  needed: `alDeleteSources` and the end-of-queue stop in `updateSourceTime` both go through `AL.setSourceState`.
- `alcProcessContext` (stock: a no-op, sig `vp`) walks `omwPlaying` once when the context is dirty.
  `__proxy: 'sync'` like the `alListener*` setters, so the walk runs where the AL state lives even if a pthread
  ever calls it. A source stopping inside the walk is deleted from the `Set` mid-iteration, which `for...of` allows.
- Switches: `?alglue=0` skips the install (stock walk, no-op `alcProcessContext`). `OMW_AL_GLUE=0` leaves the
  library out of the link. If an emsdk bump renames a wrapped member, the install logs `[audio] AL glue not applied`
  and stock runs; the link guard fails the bake if `omwPlaying` is not in `openmw.js`.
- Not covered: `OMW_CLOSURE=1` builds (closure renames `AL` members consistently inside one compilation, so it
  should hold, but nobody has linked one; closure is off in every bake).

Verification, at 963739935, read-only on the repo (scratchpad copies; diffs and model kept in
`~/opentes3-work/gfx-diffs-pass104/`):
- `git apply --check` clean on a `git archive HEAD wasm-build` copy; applied, `bash -n link-openmw.sh` and
  `node --check omw_al_glue.js` pass. Stat: 2 files, +101.
- Node model (`model.mjs`, not committed): the stock `setSourceState`, `updateListenerSpace` and
  `updateSourceSpace` sliced verbatim from `play/openmw.js`, run twice side by side (stock, and stock + this
  library's install and `alcProcessContext`) with fake `AudioParam`s that count writes; 256 sources, 3000 frames of
  three listener calls (plus a speed-of-sound change on 5%), 12 random play / stop / pause / delete / move events a
  frame before or after the listener, relative and absolute sources, moving and still listener. After every frame,
  every playing source's six panner values and Doppler shift and the listener's nine values: **350621 source checks,
  0 mismatches**. `AudioParam` writes a frame 253 -> 115 with this test's (high) 117 playing sources; with a real
  street's 5-20 playing the walk shrinks by the same ratio as the source count (3 x 256 -> 1 x playing).
- Not verified (needs the toolchain or a bake): that 6.0.1 accepts `alcProcessContext` from a `--js-library`
  without a duplicate-symbol error and emits the `__postset` (the link guard catches both), the in-game parity
  (Balmora walk and the Ghostfence hum, `?alglue=0` vs default, headphones), the `frame-profile.mjs` A/B
  (`updateSourceSpace` self <= 0.1 ms a frame, from 0.4-0.9).

```diff
diff --git a/wasm-build/js/omw_al_glue.js b/wasm-build/js/omw_al_glue.js
new file mode 100644
--- /dev/null
+++ b/wasm-build/js/omw_al_glue.js
@@ -0,0 +1,87 @@
+/**
+ * @license
+ * Copyright 2013 The Emscripten Authors
+ * SPDX-License-Identifier: MIT
+ *
+ * OT3-1502 (AU1): the Web Audio listener update walks only the playing sources, once a frame.
+ * Linked with --js-library by wasm-build/link-openmw.sh; patches emscripten 6.0.1's $AL
+ * (src/lib/libopenal.js) at startup and replaces the no-op alcProcessContext.
+ *
+ * Stock: every listener setter (alListenerfv POSITION, VELOCITY, ORIENTATION; alSpeedOfSound;
+ * alDopplerFactor) ends AL.updateListenerSpace with `for (i in ctx.sources)
+ * AL.updateSourceSpace(...)`, so OpenALOutput::updateListener's three calls a frame walk all 256
+ * sources three times, moving the PannerNodes of silent sources too: 0.4-0.9 ms a frame in the
+ * Dec 1 profiles (perf-webaudio-listener-fanout.md).
+ *
+ * Here:
+ *  - AL.updateListenerSpace sets the listener's own AudioParams (the stock function, run against
+ *    a context view with no sources) and marks the context dirty.
+ *  - alcProcessContext, which OpenALOutput::finishUpdate calls once per SoundManager::update after
+ *    the listener calls, walks the context's playing sources once when it is dirty.
+ *  - AL.setSourceState keeps ctx.omwPlaying (a Set) equal to the sources whose state is
+ *    AL_PLAYING (4114). On a transition to playing it first runs AL.updateSourceSpace, so a source
+ *    that was idle while the listener moved is placed (and its Doppler shift computed) against the
+ *    current listener before its audio is scheduled. Every stock state change, including the
+ *    stop at the end of a buffer queue (updateSourceTime) and alDeleteSources, goes through
+ *    AL.setSourceState.
+ * A stopped or paused source's panner is not moved while it is silent; nothing can be heard from
+ * it until it plays, and then it is placed first. Playing sources, looping ambients included, end
+ * every frame in the same state as stock.
+ *
+ * Runtime switch (read once from location.search): ?alglue=0 is stock behaviour (full walk in
+ * every listener setter, alcProcessContext a no-op). Build-time rollback: OMW_AL_GLUE=0 in
+ * link-openmw.sh leaves this file out. Pinned to emscripten 6.0.1's AL member names; if one is
+ * missing at startup the patch is skipped and `[audio] AL glue not applied` is logged, and
+ * link-openmw.sh fails the link if the patch marker is absent from openmw.js.
+ */
+
+addToLibrary({
+  $omwAlGlue__deps: ['$AL'],
+  $omwAlGlue__postset: 'omwAlGlue.install();',
+  $omwAlGlue: {
+    on: false,
+    view: { audioCtx: null, listener: null, sources: {} },
+    install() {
+      var q = (typeof location != 'undefined' && location.search) || '';
+      var m = /[?&]alglue=([^&]*)/.exec(q);
+      if (m && m[1] == '0') return;
+      if (typeof AL.updateListenerSpace != 'function' || typeof AL.setSourceState != 'function' ||
+          typeof AL.updateSourceSpace != 'function') {
+        err('[audio] AL glue not applied');
+        return;
+      }
+      var stockListenerSpace = AL.updateListenerSpace;
+      var stockSetSourceState = AL.setSourceState;
+      AL.omwStockUpdateListenerSpace = stockListenerSpace;
+      AL.updateListenerSpace = (ctx) => {
+        // The listener half of the stock function: run it on a view of the context with no sources.
+        var v = omwAlGlue.view;
+        v.audioCtx = ctx.audioCtx;
+        v.listener = ctx.listener;
+        stockListenerSpace(v);
+        ctx.omwDirty = true;
+      };
+      AL.setSourceState = (src, state) => {
+        if (state === 4114 /*AL_PLAYING*/) AL.updateSourceSpace(src);
+        stockSetSourceState(src, state);
+        var ctx = src.context;
+        var playing = ctx.omwPlaying || (ctx.omwPlaying = new Set());
+        if (src.state === 4114) playing.add(src); else playing.delete(src);
+      };
+      omwAlGlue.on = true;
+    },
+  },
+
+  alcProcessContext__deps: ['$omwAlGlue'],
+  alcProcessContext__proxy: 'sync',
+  alcProcessContext__sig: 'vp',
+  alcProcessContext: (contextId) => {
+    if (!omwAlGlue.on) return;
+    var ctx = AL.contexts[contextId];
+    if (!ctx || !ctx.omwDirty) return;
+    ctx.omwDirty = false;
+    // A source can stop inside the walk (updateSourceRate -> scheduleSourceAudio ->
+    // updateSourceTime -> setSourceState(STOPPED)); deleting from a Set during for-of is safe.
+    if (ctx.omwPlaying) for (var src of ctx.omwPlaying) AL.updateSourceSpace(src);
+  },
+});
diff --git a/wasm-build/link-openmw.sh b/wasm-build/link-openmw.sh
--- a/wasm-build/link-openmw.sh
+++ b/wasm-build/link-openmw.sh
@@ -214,6 +214,14 @@
 ninja components openmw-lib
 ninja apps/openmw/CMakeFiles/openmw.dir/main.cpp.o
 
+# OT3-1502 (AU1): the Web Audio listener update walks only the playing sources, once a frame
+# (wasm-build/js/omw_al_glue.js patches emscripten's $AL and replaces the no-op alcProcessContext).
+# OMW_AL_GLUE=0 links emscripten's stock OpenAL glue; ?alglue=0 does the same at run time.
+AL_GLUE_LINK=()
+if [ "${OMW_AL_GLUE:-1}" = 1 ]; then
+  AL_GLUE_LINK=(--js-library "$ROOT/wasm-build/js/omw_al_glue.js")
+fi
+
 # X11 no-op stubs (osgViewer's X11 backend symbols; see wasm-build/x11_stubs.c).
 "$EMSDK_BIN/emcc" $ARCH_FLAG -O2 -pthread -fwasm-exceptions -msimd128 -c "$ROOT/wasm-build/x11_stubs.c" -o "$BUILD/x11_stubs.o"
 
@@ -276,6 +284,7 @@
   -I"$ROOT/deps/src/bullet3/src" -I"$INC" -I"$ROOT/deps/src/boost_1_85_0" \
   -O3 -DNDEBUG \
   -lopenal \
+  ${AL_GLUE_LINK[@]+"${AL_GLUE_LINK[@]}"} \
   --use-port=sdl2 --use-port=freetype --use-port=harfbuzz --use-port=libpng \
   --use-port=libjpeg --use-port=zlib --use-port=ogg --use-port=vorbis \
   -sALLOW_MEMORY_GROWTH=1 -sMAX_WEBGL_VERSION=2 -sMIN_WEBGL_VERSION=2 -sFULL_ES3=1 \
@@ -354,6 +363,11 @@
 if grep -q '/gamedata' openmw.js; then
   echo "FATAL: openmw.js names /gamedata: the ?nomw demo is inside openmw.data again (OT3-1072)" >&2; exit 1
 fi
+# OT3-1502: the AU1 patch is in openmw.js (an emsdk bump or a dropped --js-library would bring back
+# the three full source walks a frame without failing anything else).
+if [ "${OMW_AL_GLUE:-1}" = 1 ]; then
+  grep -q 'omwPlaying' openmw.js || { echo "FATAL: openmw.js has no omwPlaying: wasm-build/js/omw_al_glue.js was not linked (OT3-1502)" >&2; exit 1; }
+fi
 # OT3-1094: one ICU data file, where the engine reads it.
 grep -q '"/icu/icudt68l\.dat"' openmw.js || { echo "FATAL: openmw.data has no /icu/icudt68l.dat: the engine dies in SettingsWindow with 'null function'" >&2; exit 1; }
 if grep -q '"/icudt68l\.dat"' openmw.js; then
```

**Update 2026-12-09 (pass 244):** `74c6331a1` (OT3-1166) throttles `alListenerfv` engine-side (sent only when the
listener moved past an epsilon), so a still listener now costs nothing. AU1 still saves the walk on moving frames;
re-size it from a walking s989 profile before the relink. See `perf-osg-patch-bundle-fl1-sg2-ua1b.md` pass 244.
