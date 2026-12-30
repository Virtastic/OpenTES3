# 1661: the page kept the engine's whole file package, 84 to 89 MB, for the whole session

- **Where:** `play/index.html` (`omwPackTrim`), `openmw.data` and emscripten's MEMFS.
- **What:** `openmw.data` arrives as one buffer, and every file in it is a view of that buffer. None of it can be freed while
  one file is there. Counted in a build of 2026-12-22 (84.2 MB): the ICU locale data 28.6 MB, which the engine maps once,
  and a map is a second copy in the engine's heap; the WebGPU shader texts and their descriptions 50 MB, held on WebGL2 too,
  where nothing reads them; everything else 6 MB.
- **What the player sees:** nothing by itself. It is memory a weak computer does not have for the game, from the first
  minute to the last.
- **Who:** everyone; it matters with 8 GB or less. **Severity:** medium.
- **How found:** by counting the package's files and reading how MEMFS holds them.
- **Fix (OT3-2794, page only):** the small files get memory of their own at the start. Once the loading screen is gone the
  rest is done, 3 ms at a time: the ICU file becomes a view of the engine's own copy, the shader texts are taken out on
  WebGL2 before the engine starts, and on WebGPU their equal parts are kept once (they stay readable, byte for byte).
  One log line: `[mem] engine package: 80 MB let go, 19 MB kept (425 files, 3244 shader texts, ICU heap)`.
  `?packtrim=0` keeps the package whole.
- **Counted, with the file system and the package of a real build, under node:** 84.2 MB become 19.4 MB on WebGPU and
  6.1 MB on WebGL2; all 3,670 files read back unchanged; the buffer is really collected; the loader of `openmw.js` does not
  hold it either. The packing takes 0.6 s in 129 slices; most are 3 ms, the longest was 33 ms on a loaded machine.
- **Not run in a browser.** It should show in `jsMb`: live, 2026-12-22, `jsMb` was 198 MB in the middle on low and 452 MB on high,
  about the streaming cache (96 and 384 MB) and this package together, so Chrome does count such buffers there.
- **Left:** the ICU data itself. The engine uses 2 MB of its 28.6 MB (six languages, no collation, no converters), but a cut
  file crashed the engine at start (6e9d14e67, taken back by e740c9256). A cut one would save about 26 MB of the engine's
  heap and several MB of every first download. It needs a test against a native ICU 68.2 first.
- **Proof:** `server/test/packtrim1661.test.ts`: the page's own code over MEMFS's rules, with the garbage collector asked
  whether the package is gone, a file that a thread is reading, and a map that was given back.
- **Since OT3-1865** the engine's build packs the shader texts itself (one file, each line once), so the package is that much
  smaller from the first moment, and there is next to nothing left here to pack. Unproven until a build has run.
