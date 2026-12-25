# Audio on the web: OpenAL emulation, music streaming, memory, autoplay (pass 196)

Notes only. Audio is not graphics, but all of it runs on the main thread in the same frame as the draw, and its
buffers sit in the same JS heap, so it counts against `perf-budget.md` and `memory-budget.md`. Companion note:
`perf-webaudio-listener-fanout.md` (AU1-AU4, pass 44). This note adds AU5-AU9.

## What we have now

- **OpenAL is emscripten's built-in `library_openal.js`** (`-lopenal` in `wasm-build/link-openmw.sh`;
  `build-deps.sh` stages only an empty `openal_stub` for CMake). It maps each AL source to Web Audio nodes
  (`AudioBufferSourceNode` -> `GainNode` -> `PannerNode` for spatial mono) on one `AudioContext`. No AudioWorklet:
  the browser's audio thread mixes, but **every AL call, the panner maths and the buffer conversion run in JS on
  the main thread**. Device name: `openaloutput.cpp` forces `"Emscripten OpenAL"` under `__EMSCRIPTEN__` (an empty
  name would give no audio).
- **Sources:** 256 allocated (`Allocated 256 sound sources` in every harness log); see AU3.
- **Per-frame CPU (measured, pass 44):** `updateSourceSpace` 0.4-0.9 ms/frame on the A750 laptop, the `sound`
  phase up to 1.0-1.13 ms on WebGPU (0.055 ms in one WebGL2 run, so it varies with how many panners have
  accumulated). That is the listener fan-out; AU1 removes most of it.
- **Streams (music, voice, long sounds) are pumped on the main thread.** Desktop OpenMW runs
  `OpenALOutput::StreamThread::run` on its own thread; under `__EMSCRIPTEN__` the thread is not started and
  `StreamThread::pump()` runs `process()` for every stream once a frame. Each refill decodes through FFmpeg
  (`build-deps.sh`: mp3, pcm, vorbis decoders) in `sBufferLength = 0.125 s` buffers. Decoding mp3 is cheap
  (estimate 0.05-0.2 ms per 125 ms of 44.1 kHz stereo in wasm SIMD), but it lands in whichever frame needs a refill.
- **Music bytes come through StreamFS** (`play/streamfs.js`): 2 MB Range chunks, LRU in JS. Music is **opt-in** for
  the background warm-up (`?warm=music`, OT3-57), so by default a new track's first chunk is a **synchronous miss**
  (`fetchChunkSync` spins, Atomics.wait is banned on the main thread): one 2 MB fetch blocks the frame. On a 20 Mbit
  link that is roughly 0.8 s; on 5 Mbit about 3 s (estimate, not measured). After that the track reads in 2 MB
  steps, one blocking miss about every 1.5-2 min of music at the retail bitrates (estimate).
- **Music bandwidth:** retail `Music/` is mp3; a track costs ~1-1.5 MB a minute (estimate from typical bitrates;
  measure with `__streamfsStats` on a run). Small next to BSAs, but every miss is main-thread stall, not bandwidth.
- **Occlusion:** none. OpenMW (desktop too) has no sound occlusion or obstruction; vanilla Morrowind had none
  either. EFX reverb is shimmed out on the web (`EfxShim` in `openaloutput.cpp`), so interiors and underwater get no
  environmental reverb; underwater uses OpenMW's low-pass-less volume path only.
- **Memory (the float32 cost from pass 194):** OpenMW's buffer cache (`[Sound] buffer cache min/max = 56/64` MB,
  `soundbuffer.cpp`) counts **decoded 16-bit PCM bytes**. Emscripten's `alBufferData` copies the PCM out of the wasm
  heap into an `AudioBuffer`, which is **float32 per channel**: 2x the counted size. So a full cache is up to
  ~128 MB of JS/audio-process memory that the engine believes is 64 MB, outside the wasm heap and invisible to
  `usedMb`. Low tier gets 16/24 with K3 (OT3-1654), i.e. ~48 MB real.
- **Autoplay:** browsers create an `AudioContext` suspended until a user gesture. `play/index.html` (~l.807-840)
  wraps the `AudioContext` constructors, tracks every context, and resumes all on the first click/keypress, and
  again for a context created lazily after the gesture (pass 112). This works; the gap is a player who boots
  straight into the world and does not touch anything: silence until the first input, which is acceptable.

## Prioritised list

**Pass 321, live:** 21 music reads over 300 ms inside a cell in 8.8 hours (19 s), and 100 **voice** reads (52 s). AU5 is now part
of one P1 fix for both, "never block on sound": [`hitches-streamed-reads-live.md`](hitches-streamed-reads-live.md).

| id | what | priority | cost | risk | rebake |
|---|---|---|---|---|---|
| AU1 | listener updates only playing sources, once a frame (pass 44, already a ticket) | P2 | 0.5 agent-day | low | engine |
| AU5 | prefetch the next music track's first chunk async (and the next chunk of the playing track) so a track start never blocks on a sync StreamFS miss | P2 | S: page-side, `streamfs.js` gets a `prefetch(path, off)` hint; engine calls it from `MusicManager` via a tiny EM_JS when it picks the next track, or simply warm `Music/Explore` + `Music/Battle` first chunks (~2 MB each) after load | low; a few MB of bandwidth per session | page only for the warm variant; engine for the next-track hint |
| AU6 | make the buffer cache count what JS really holds: on `__EMSCRIPTEN__` multiply the counted size by 2 (float32), or halve the web defaults to 28/32 | P2 | S: one line in `soundbuffer.cpp` or the settings writer | low; more decode on cache churn (a re-decode of a short sfx is cheap) | engine (or page for the settings route) |
| AU7 | pump streams with a budget: refill only when a stream has < 2 buffers queued, at most one decode per frame, so music + voice + a long loop never refill together in one frame | P3 | S-M in `StreamThread::pump` | low; underrun if the frame rate drops below ~8 fps | engine |
| AU8 | move mixing/decoding to an AudioWorklet (a real audio thread, PCM ring in SharedArrayBuffer, we already have COOP/COEP) | P3 | L: replaces library_openal's node graph; 3D panning must be redone in the worklet | high; Firefox/Safari worklet differences, latency | engine |
| AU9 | reverb: an EFX-like `ConvolverNode` for interiors/underwater | P3, LOOK CALL | M | look change; CPU on the audio thread | engine + one small IR asset (licence-free IR needed) |

AU3 (cap sources at 64) and AU4 stay as in the pass-44 note. Occlusion: not proposed (vanilla has none; the look
stays Morrowind).

## Measurement

- Main thread: `wasm-build/frame-profile.mjs` self ms of `updateSourceSpace`, `_alBufferData`, and the FFmpeg
  decode functions under `pump`; `phase.sound` from telemetry.
- Stalls: `__streamfsStats` miss count and blocked ms for paths under `/mwdata/music/` across a 10-minute walk.
- Memory: Chrome task manager "audio" + JS heap at a full sound cache, against `usedMb`.

Multiplayer: none of this touches the peer (no audio device). Browser: all items keep both the Chrome
`positionX` path and the Firefox `setPosition` fallback.
