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

## Ready-to-apply diff (pass 103, OT3-1506): GG1 + GG2

How the repo links the glue: there was no `--js-library` and no post-link patch. `link-openmw.sh` links stock
emscripten 6.0.1 `libwebgl.js`/`libwebgl2.js`, so the diff adds the first `--js-library`
(`wasm-build/js/omw_gl_glue.js`, emscripten's MIT header kept) and a link-time guard. The stock bodies were
taken from the generated `play/openmw.js` (no emsdk on the host, and no `docker run` during the sweep): they are
what 6.0.1 emits with FULL_ES3, MEMORY64, pthreads and growth.

What it changes:
- **GG1.** `emscripten_glBindVertexArray` (aliases `glBindVertexArray`, `...OES`) no longer calls
  `getParameter(34965)`. `emscripten_glBindBuffer` records the WebGLBuffer bound to `ELEMENT_ARRAY_BUFFER` on the
  bound VAO object (`omwIbo`), or on the context for VAO 0 (`GLctx.omwIbo0`), and a VAO bind reads
  `ibo ? ibo.name|0 : 0`, the same expression stock applies to `getParameter`. Because the buffer *object* is
  stored, a deleted buffer (stock sets `.name = 0`) reads 0 with no `glDeleteBuffers` override.
  `emscripten_glDeleteVertexArrays` falls back to VAO 0's index buffer when the bound VAO is deleted (stock leaves
  the cached value stale there). `glDrawElements`' temporary index buffer path is unaffected: it runs only when
  the tracked value is 0 and unbinds to null after the draw.
- **GG2.** `glUniformMatrix3fv` and `glUniform{1,2,3,4}iv` read the heap view once per call (`var heap = HEAPF32`;
  emscripten's growable-heap pass turns it into one `(growMemViews(),HEAPF32)`), as stock `glUniform4fv` does.
- **Switches.** `?glglue=0` is stock behaviour at run time; `?glglue=check` compares the tracked value with
  `getParameter` on every bind and logs the first `[gl] glue ibo mismatch vao=.. tracked=.. real=..` (then uses the
  real value). `OMW_GL_GLUE=0` leaves the library out of the link (build-time rollback).
- **Guard.** After the link, `link-openmw.sh` fails if `openmw.js` lacks `omwIbo0` or still contains the stock
  `bindVertexArray(GL.vaos[vao]);var ibo=GLctx.getParameter(34965)` (the pattern matches today's `play/openmw.js`
  once), so an emsdk bump or a dropped override cannot pass silently.

Verification, at a78e85d0f, read-only on the repo (scratchpad copies):
- `git apply --check` clean on a `git archive HEAD wasm-build` copy; applied, `bash -n link-openmw.sh` and
  `node --check omw_gl_glue.js` pass. Stat: 2 files, +190.
- A node model (scratchpad `model.mjs`, not committed): the library loaded through a fake `addToLibrary`, driven by
  200000 random binds, index-buffer binds, buffer deletes, VAO deletes and array-buffer binds against a reference
  WebGL2 VAO model: 75511 VAO binds, 0 mismatches between `currentElementArrayBufferBinding` and the model's
  `getParameter`. GG2: 15 cases (mat3 count 1/5/33 including the >32 subarray path, iv widths 1-4 at counts
  1/7/300), 0 value mismatches against the heap.
- Not verified (needs the toolchain or a bake): that emscripten 6.0.1 accepts the overrides of the
  `emscripten_gl*` names without a duplicate-symbol error (the link guard catches a silent loss), the parity run
  (`?glglue=check`, zero mismatch lines on s989/s990, load/save, cell change, main menu) and the frame-time A/B.
  The committed test the spec asks for (`server/test/` loading the library in a fake GL) is the model above,
  to be added with the code.

```diff
diff --git a/wasm-build/js/omw_gl_glue.js b/wasm-build/js/omw_gl_glue.js
new file mode 100644
--- /dev/null	1970-01-01 00:00:00.000000000 +0000
+++ b/wasm-build/js/omw_gl_glue.js
@@ -0,0 +1,173 @@
+/**
+ * @license
+ * Copyright 2010 The Emscripten Authors
+ * SPDX-License-Identifier: MIT
+ *
+ * OT3-1506 (GG1, GG2): overrides of five emscripten 6.0.1 GL glue functions (src/lib/libwebgl.js,
+ * libwebgl2.js), linked with --js-library by wasm-build/link-openmw.sh. WebGL2 only; the WebGPU
+ * renderer does not use this glue.
+ *
+ * GG1. Stock glBindVertexArray asks the browser for the bound index buffer after every bind
+ *      (GLctx.getParameter(ELEMENT_ARRAY_BUFFER_BINDING)), a synchronous state query: 0.37-0.51 ms
+ *      a frame in the Dec 1 profiles. The index buffer binding is VAO state that only changes
+ *      through glBindBuffer(ELEMENT_ARRAY_BUFFER) while that VAO is bound, so it is tracked here:
+ *      each VAO object (and, for VAO 0, the context) remembers the WebGLBuffer bound to it, and a
+ *      bind reads `ibo ? ibo.name|0 : 0` from it -- the same expression stock applies to the
+ *      getParameter result. glDeleteBuffers sets a deleted buffer's .name to 0, so a deleted index
+ *      buffer reads 0 here as it does from getParameter. glDrawElements' own temporary index
+ *      buffer is bound only when the tracked value is 0 and is unbound (null) after the draw, so
+ *      the VAO's tracked "none" stays true.
+ * GG2. Stock glUniformMatrix3fv and glUniform{1,2,3,4}iv call growMemViews() once per element
+ *      (nine times per mat3); glUniform4fv already hoists the heap view. Same bodies with the view
+ *      read once (`var heap = HEAPF32`: the growable-heap pass turns that into one
+ *      `(growMemViews(),HEAPF32)`).
+ *
+ * Runtime switches (read once from location.search):
+ *   ?glglue=0      stock behaviour (getParameter after every VAO bind), for an A/B or a rollback.
+ *   ?glglue=check  tracked value compared with getParameter on every bind; the first mismatch is
+ *                  logged as `[gl] glue ibo mismatch vao=.. tracked=.. real=..` and the real
+ *                  value is used. For the parity runs before default-on.
+ * Build-time rollback: OMW_GL_GLUE=0 in link-openmw.sh leaves this file out.
+ * Pinned to emscripten 6.0.1's bodies; re-check on an emsdk bump (link-openmw.sh fails the link
+ * if the getParameter(34965) in glBindVertexArray comes back).
+ */
+
+addToLibrary({
+  $omwGlGlue: {
+    mode: -1, // -1 unread, 0 stock, 1 tracked, 2 check
+    warned: false,
+    get() {
+      if (omwGlGlue.mode < 0) {
+        var q = (typeof location != 'undefined' && location.search) || '';
+        var m = /[?&]glglue=([^&]*)/.exec(q);
+        omwGlGlue.mode = !m ? 1 : (m[1] == '0' ? 0 : (m[1] == 'check' ? 2 : 1));
+      }
+      return omwGlGlue.mode;
+    },
+  },
+
+  emscripten_glBindVertexArray__deps: ['$omwGlGlue'],
+  emscripten_glBindVertexArray__sig: 'vi',
+  emscripten_glBindVertexArray: (vao) => {
+    var v = GL.vaos[vao];
+    GLctx.bindVertexArray(v);
+    var mode = omwGlGlue.get();
+    if (!mode) {
+      var ibo = GLctx.getParameter(0x8895 /*GL_ELEMENT_ARRAY_BUFFER_BINDING*/);
+      GLctx.currentElementArrayBufferBinding = ibo ? (ibo.name | 0) : 0;
+      return;
+    }
+    GLctx.omwVao = v ? vao : 0;
+    var t = v ? v.omwIbo : GLctx.omwIbo0;
+    var tracked = t ? (t.name | 0) : 0;
+    if (mode == 2) {
+      var r = GLctx.getParameter(0x8895);
+      var real = r ? (r.name | 0) : 0;
+      if (real != tracked) {
+        if (!omwGlGlue.warned) {
+          omwGlGlue.warned = true;
+          err(`[gl] glue ibo mismatch vao=${vao} tracked=${tracked} real=${real}`);
+        }
+        tracked = real;
+      }
+    }
+    GLctx.currentElementArrayBufferBinding = tracked;
+  },
+  glBindVertexArray: 'emscripten_glBindVertexArray',
+  glBindVertexArrayOES: 'emscripten_glBindVertexArray',
+  emscripten_glBindVertexArrayOES: 'emscripten_glBindVertexArray',
+
+  emscripten_glBindBuffer__sig: 'vii',
+  emscripten_glBindBuffer: (target, buffer) => {
+    if (buffer && !GL.buffers[buffer]) {
+      var b = GLctx.createBuffer();
+      b.name = buffer;
+      GL.buffers[buffer] = b;
+    }
+    if (target == 0x8892 /*GL_ARRAY_BUFFER*/) {
+      GLctx.currentArrayBufferBinding = buffer;
+    } else if (target == 0x8893 /*GL_ELEMENT_ARRAY_BUFFER*/) {
+      GLctx.currentElementArrayBufferBinding = buffer;
+      // GG1: the binding belongs to the bound VAO (or to VAO 0, kept on the context).
+      var o = GLctx.omwVao ? GL.vaos[GLctx.omwVao] : null;
+      if (o) o.omwIbo = GL.buffers[buffer] || null; else GLctx.omwIbo0 = GL.buffers[buffer] || null;
+    }
+    if (target == 0x88EB /*GL_PIXEL_PACK_BUFFER*/) {
+      GLctx.currentPixelPackBufferBinding = buffer;
+    } else if (target == 0x88EC /*GL_PIXEL_UNPACK_BUFFER*/) {
+      GLctx.currentPixelUnpackBufferBinding = buffer;
+    }
+    GLctx.bindBuffer(target, GL.buffers[buffer]);
+  },
+  glBindBuffer: 'emscripten_glBindBuffer',
+
+  emscripten_glDeleteVertexArrays__sig: 'vip',
+  emscripten_glDeleteVertexArrays: (n, vaos) => {
+    for (var i = 0; i < n; i++) {
+      var id = HEAP32[(vaos + i * 4) / 4];
+      GLctx.deleteVertexArray(GL.vaos[id]);
+      GL.vaos[id] = null;
+      // Deleting the bound VAO binds VAO 0 (WebGL 2.0 5.14.6): its index buffer is VAO 0's.
+      if (id && id == GLctx.omwVao) {
+        GLctx.omwVao = 0;
+        var t = GLctx.omwIbo0;
+        GLctx.currentElementArrayBufferBinding = t ? (t.name | 0) : 0;
+      }
+    }
+  },
+  glDeleteVertexArrays: 'emscripten_glDeleteVertexArrays',
+  glDeleteVertexArraysOES: 'emscripten_glDeleteVertexArrays',
+  emscripten_glDeleteVertexArraysOES: 'emscripten_glDeleteVertexArrays',
+
+  // GG2: the heap view read once per call.
+  emscripten_glUniformMatrix3fv__deps: ['$webglGetUniformLocation', '$miniTempWebGLFloatBuffers'],
+  emscripten_glUniformMatrix3fv__sig: 'viiip',
+  emscripten_glUniformMatrix3fv: (location, count, transpose, value) => {
+    if (count <= 32) {
+      count *= 9;
+      var view = miniTempWebGLFloatBuffers[count];
+      var heap = HEAPF32;
+      value = value / 4;
+      for (var i = 0; i < count; i += 9) {
+        var s = value + i;
+        view[i] = heap[s]; view[i + 1] = heap[s + 1]; view[i + 2] = heap[s + 2];
+        view[i + 3] = heap[s + 3]; view[i + 4] = heap[s + 4]; view[i + 5] = heap[s + 5];
+        view[i + 6] = heap[s + 6]; view[i + 7] = heap[s + 7]; view[i + 8] = heap[s + 8];
+      }
+    } else {
+      var view = HEAPF32.subarray(value / 4, (value + count * 36) / 4);
+    }
+    GLctx.uniformMatrix3fv(webglGetUniformLocation(location), !!transpose, view);
+  },
+  glUniformMatrix3fv: 'emscripten_glUniformMatrix3fv',
+
+  $omwUniformIv__deps: ['$webglGetUniformLocation', '$miniTempWebGLIntBuffers'],
+  $omwUniformIv: (fn, width, maxCount, location, count, value) => {
+    if (count <= maxCount) {
+      count *= width;
+      var view = miniTempWebGLIntBuffers[count];
+      var heap = HEAP32;
+      value = value / 4;
+      for (var i = 0; i < count; ++i) view[i] = heap[value + i];
+    } else {
+      var view = HEAP32.subarray(value / 4, (value + count * width * 4) / 4);
+    }
+    GLctx[fn](webglGetUniformLocation(location), view);
+  },
+  emscripten_glUniform1iv__deps: ['$omwUniformIv'],
+  emscripten_glUniform1iv__sig: 'viip',
+  emscripten_glUniform1iv: (location, count, value) => omwUniformIv('uniform1iv', 1, 288, location, count, value),
+  glUniform1iv: 'emscripten_glUniform1iv',
+  emscripten_glUniform2iv__deps: ['$omwUniformIv'],
+  emscripten_glUniform2iv__sig: 'viip',
+  emscripten_glUniform2iv: (location, count, value) => omwUniformIv('uniform2iv', 2, 144, location, count, value),
+  glUniform2iv: 'emscripten_glUniform2iv',
+  emscripten_glUniform3iv__deps: ['$omwUniformIv'],
+  emscripten_glUniform3iv__sig: 'viip',
+  emscripten_glUniform3iv: (location, count, value) => omwUniformIv('uniform3iv', 3, 96, location, count, value),
+  glUniform3iv: 'emscripten_glUniform3iv',
+  emscripten_glUniform4iv__deps: ['$omwUniformIv'],
+  emscripten_glUniform4iv__sig: 'viip',
+  emscripten_glUniform4iv: (location, count, value) => omwUniformIv('uniform4iv', 4, 72, location, count, value),
+  glUniform4iv: 'emscripten_glUniform4iv',
+});
diff --git a/wasm-build/link-openmw.sh b/wasm-build/link-openmw.sh
--- a/wasm-build/link-openmw.sh
+++ b/wasm-build/link-openmw.sh
@@ -265,6 +265,14 @@
     "-sEXPORTED_RUNTIME_METHODS=['FS','ENV','callMain','Browser','ccall','stringToNewUTF8','UTF8ToString','wasmMemory','specialHTMLTargets']")
 fi
 
+# OT3-1506 (GG1, GG2): five GL glue functions replaced (no getParameter after each VAO bind, one
+# heap view per uniform array). OMW_GL_GLUE=0 links emscripten's stock glue; ?glglue=0 does the same
+# at run time and ?glglue=check compares the tracked index buffer with the browser's.
+GL_GLUE_LINK=()
+if [ "${OMW_GL_GLUE:-1}" = 1 ]; then
+  GL_GLUE_LINK=(--js-library "$ROOT/wasm-build/js/omw_gl_glue.js")
+fi
+
 "$EMSDK_BIN/em++" \
   -D_LIBCPP_ENABLE_CXX17_REMOVED_FEATURES -DBT_USE_DOUBLE_PRECISION \
   `# -msimd128 must match configure-openmw.sh: every hand-built dep already carries it, and` \
@@ -338,6 +346,7 @@
   -sEXPORTED_RUNTIME_METHODS=['FS','ENV','callMain','Browser','ccall','stringToNewUTF8','UTF8ToString','wasmMemory'] \
   -sEXPORTED_FUNCTIONS=['_main','_malloc','_free','_mi_process_info'] \
   ${WEBGPU_LINK[@]+"${WEBGPU_LINK[@]}"} \
+  ${GL_GLUE_LINK[@]+"${GL_GLUE_LINK[@]}"} \
   `# OT3-1072: openmw.data is the ENGINE's files only (resources, client Lua, shaders, fonts,` \
   `# ICU, openmw.cfg). The free ?nomw demo (fsroot/gamedata, 144 MB) is its own package,` \
   `# openmw-demo.{data,js} (package-demo.sh below), which only index.html?nomw loads: online` \
@@ -359,6 +368,14 @@
 if grep -q '"/icudt68l\.dat"' openmw.js; then
   echo "FATAL: openmw.data carries the staging copy /icudt68l.dat too (28.5 MB the engine never reads, OT3-1094)" >&2; exit 1
 fi
+# OT3-1506: the GG1 override really replaced the stock glBindVertexArray (an emsdk bump or a
+# silently dropped --js-library would bring back its getParameter(34965) after every bind).
+if [ "${OMW_GL_GLUE:-1}" = 1 ]; then
+  grep -q 'omwIbo0' openmw.js || { echo "FATAL: openmw.js has no omwIbo0: wasm-build/js/omw_gl_glue.js was not linked (OT3-1506)" >&2; exit 1; }
+  if grep -q 'bindVertexArray(GL.vaos\[vao\]);var ibo=GLctx.getParameter(34965)' openmw.js; then
+    echo "FATAL: openmw.js still has the stock glBindVertexArray: the OT3-1506 override did not win" >&2; exit 1
+  fi
+fi
 for fn in FS_createPath FS_createDataFile addRunDependency removeRunDependency; do
   grep -qE "Module\[[\"']$fn[\"']\] ?=" openmw.js || { echo "FATAL: openmw.js does not export Module[\"$fn\"]; openmw-demo.js cannot load" >&2; exit 1; }
 done
```
