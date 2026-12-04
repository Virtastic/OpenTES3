# WebGL2 glue: a getParameter on every VAO bind and nine heap checks per 3x3 matrix (pass 45, profile read)

Priority: P2 (GG1, GG2), P3 (GG3, GG4). Engine side only: emscripten's GL library as linked into `openmw.js`
(GG1, GG2: a `--js-library` override or a post-link patch in `wasm-build/link-openmw.sh`) or the link flags
(GG3). Needs an engine relink and rebake; no peer change, no assets. Licence: emscripten's `library_webgl.js` is
MIT/UIUC; an override keeps its header.

WebGL2 only (the WebGPU renderer does not go through this glue). Main-thread time in the draw phase.

## What we have now

The engine links with `-sFULL_ES3=1 -sALLOW_MEMORY_GROWTH=1 -pthread` and MEMORY64
(`wasm-build/link-openmw.sh:281-294`). In the generated `openmw.js`:

- **`glBindVertexArray` reads GL state back.** `_emscripten_glBindVertexArray` is
  `GLctx.bindVertexArray(vao); var ibo = GLctx.getParameter(34965 /* ELEMENT_ARRAY_BUFFER_BINDING */);
  GLctx.currentElementArrayBufferBinding = ibo ? ibo.name|0 : 0`. FULL_ES3 needs to know the bound index buffer
  (to emulate client-side index arrays in `glDrawElements`), and it asks the browser after every bind.
  `getParameter` is a synchronous state query through Blink's WebGL binding, and OSG binds a VAO for nearly every
  draw.
- **`glUniformMatrix3fv` calls `growMemViews()` nine times per matrix.** Its small-count path reads
  `(growMemViews(),HEAPF32)[...]` once per element. `glUniform4fv` and `glUniformMatrix4fv` hoist the view
  once (`var heap=(growMemViews(),HEAPF32)`); the 3x3 version does not. With growable shared memory
  `growMemViews` compares the memory's buffer against the cached views on every call. OSG sends a normal matrix
  (`mat3`) per draw.
- **Every pointer argument is a BigInt** (`bigintToI53Checked`) under MEMORY64: `glDrawElements`'s `indices`,
  every `glUniform*v` value pointer, `glBufferSubData`.
- `glDrawElements` also runs `GL.preDrawHandleClientVertexAttribBindings` (a loop over the 16 attribute slots
  looking for client-side arrays) for every draw.

## Evidence

Self time, Dec 1 frame profiles (`~/opentes3-work/logs/wg10-2-webgpu-sky/webgl2-*.cpuprofile`, engine
`34869993`, names from its `openmw.js.symbols`), ms per frame:

| item | caller | noon-street (126 fr) | noon-east-up (112 fr) |
|---|---|---|---|
| `getParameter` (browser) | `_emscripten_glBindVertexArray` < `osg::Drawable::draw` | 0.37 | 0.51 |
| `growMemViews` | 0.23 of it in `_emscripten_glUniformMatrix3fv` | 0.35 | 0.40 |
| `bigintToI53Checked` | `glDrawElements` 0.12, `glUniform*` 0.23, the rest | 0.40 | 0.46 |
| `preDrawHandleClientVertexAttribBindings` | `glDrawElements` | 0.08 | 0.12 |
| `bindVertexArray` itself (browser) | for comparison | 0.63 | 0.80 |

So 1.2-1.5 ms a frame of glue around the GL calls on the A750 laptop; about 0.6-0.8 ms of it (the
`getParameter` and most of `growMemViews`) does nothing useful. It scales with draws and with a slower CPU.

## Improvement

- **GG1 (P2): track the element buffer per VAO in JS.** Keep `vao.ibo` (set in `glBindBuffer(ELEMENT_ARRAY_BUFFER)`
  while that VAO is bound, and `null` for VAO 0's own) and set `currentElementArrayBufferBinding` from it in
  `glBindVertexArray`, with no `getParameter`. Exact, not a heuristic: element-buffer binding is VAO state and only
  changes through those calls (plus `glDeleteBuffers`, which already clears it). Saves 0.37-0.51 ms.
- **GG2 (P2): hoist the heap view in `glUniformMatrix3fv`** (and `glUniform{1,2,3}iv`/`Uniform4iv`, which show
  the same per-element pattern) like `glUniform4fv` already does. Saves most of the 0.23 ms. Worth sending
  upstream to emscripten as well.
- **GG3 (P3): drop FULL_ES3 if nothing uses client-side arrays.** Without it the `currentElementArrayBufferBinding`
  bookkeeping, the pre/post draw client-attribute loops and GG1's need all disappear. Check first: MyGUI's
  `Drawable::drawImplementation` calls `glVertexAttribPointer` (seen in the profile), and OSG can fall back to
  client arrays when VBOs are off. Higher risk: a missed client array draws garbage or nothing.
- **GG4 (P3): fewer BigInt conversions.** The conversions are inherent to MEMORY64 imports. They shrink with
  fewer GL calls (the uniform-batching notes already archived in `archive/perf-cpu-draw-calls.md`) rather than
  by a glue change.

## Cost and risk

- Effort: GG1 and GG2 are a ~40-line `--js-library` override (`$GL`-level functions replaced by name) and a
  relink. Cost-saving on every tier; on by default on low too.
- Browser risk: an override must track emscripten upgrades (pin to 6.0.1, re-check on bump). A wrong `vao.ibo`
  would make `glDrawElements` think no index buffer is bound and upload client indices from a bogus pointer:
  test with a debug build that compares against `getParameter` once per frame (an assert mode) before shipping.
- MP risk: none.

## Measure

s989/s990 on WebGL2, frame p50/p95 per view, GG1+GG2 off against on, same bake. Expect -0.5 to -0.8 ms.

Related: `perf-webgpu-draw-timers-in-production.md` (the WebGPU side's own per-draw JS cost),
`perf-ico-flush-deleted-gl-objects.md`. Ticket: OT3-1506 (new).

## Implementation spec (pass 53, OT3-1506): GG1 + GG2

Code read at `9df2b86a9`. The engine link is the `em++` call in `wasm-build/link-openmw.sh` (~268-320; flags
`-sFULL_ES3=1` at :281, closure only with `OMW_CLOSURE`). There is no `--js-library` yet. The generated glue (as
in `play/openmw.js`): `_glBindVertexArray=vao=>{GLctx.bindVertexArray(GL.vaos[vao]);var ibo=
GLctx.getParameter(34965);GLctx.currentElementArrayBufferBinding=ibo?ibo.name|0:0}`, and `_glBindBuffer` already
sets `GLctx.currentElementArrayBufferBinding=buffer` for target 34963. Read the 6.0.1 sources
(`/emsdk/upstream/emscripten/src/lib/libwebgl.js`, `libwebgl2.js`) in `openmw-builder64:1` before writing.

**The change.**
1. New `wasm-build/js/omw_gl_glue.js` (keep emscripten's MIT header), a `mergeInto(LibraryManager.library, {...})`
   (or `addToLibrary`) that redefines:
   - `glBindVertexArray(vao)`: `GLctx.bindVertexArray(GL.vaos[vao]); GL.omwVao = vao;
     GLctx.currentElementArrayBufferBinding = vao ? (GL.vaos[vao].omwIbo | 0) : (GL.omwIbo0 | 0);`
   - `glBindBuffer(target, buffer)`: emscripten's body unchanged, plus for target 34963: `if (GL.omwVao)
     GL.vaos[GL.omwVao].omwIbo = buffer; else GL.omwIbo0 = buffer;`
   - `glDeleteBuffers`: emscripten's body plus clearing any `omwIbo`/`omwIbo0` equal to a deleted id (the
     current VAO's only: GL unbinds a deleted buffer from the bound VAO only, which is what `getParameter` would
     then say).
   - `glDeleteVertexArrays`: if the current VAO is deleted, `GL.omwVao = 0` (GL falls back to VAO 0).
   - `glUniformMatrix3fv` (and `glUniform{1,2,3,4}iv`): the same body with `var heap = (growMemViews(), HEAPF32)`
     hoisted once, as `glUniform4fv` does.
   Copy the aliases (`emscripten_glBindVertexArray`, `...OES`) with `__sig`/`__deps` as in the 6.0.1 source.
2. `link-openmw.sh`: add `--js-library "$ROOT/wasm-build/js/omw_gl_glue.js"` to the main link, guarded by
   `OMW_GL_GLUE=${OMW_GL_GLUE:-1}` (env, also a Dockerfile `ARG`) as the **build-time rollback**. A runtime
   switch: `?glglue=0` sets `Module.omwGlGlueOff = true`, and the overrides fall back to calling
   `GLctx.getParameter(34965)` exactly as stock (one `if` per call).
3. Assert mode: `?glglue=check` (TEST_HOOKS builds) compares the tracked value against `getParameter(34965)`
   once per `glBindVertexArray` and logs `[gl] glue ibo mismatch vao=.. tracked=.. real=..` once.

**Parity check.** `?glglue=check` across s989 WebGL2 (both views), s990, a load/save, a cell change and the
main menu: zero mismatch lines. s989 WebGL2 image diff max 0 against `glglue=0`. A node test
(`server/test/` or `wasm-build/*.test.mjs`) that loads the library file in a fake `GL`/`GLctx` and replays a
bind/delete sequence against a reference VAO model.

**Measurement.** `frame-profile.mjs` WebGL2: `getParameter` under `_emscripten_glBindVertexArray` 0 (from
0.37-0.51), `growMemViews` self down >= 0.2 ms. s989 WebGL2 frame p50 down 0.5-0.8 ms.

**Risks.** A wrong tracked ibo makes `glDrawElements` treat an index pointer as client memory: covered by the
check mode before default-on. Emscripten upgrades: the override pins 6.0.1 shapes; add a link-time check in
`link-openmw.sh` that greps the generated `openmw.js` for `getParameter(34965)` absent (GG1 active) and fails the
bake if the override was silently dropped. Effort 1 day. Relink + engine rebake.
