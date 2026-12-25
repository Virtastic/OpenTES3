/**
 * @license
 * Copyright 2010 The Emscripten Authors
 * SPDX-License-Identifier: MIT
 *
 * OT3-1506 (GG1, GG2): overrides of five emscripten 6.0.1 GL glue functions (src/lib/libwebgl.js,
 * libwebgl2.js), linked with --js-library by wasm-build/link-openmw.sh. WebGL2 only; the WebGPU
 * renderer does not use this glue.
 *
 * GG1. Stock glBindVertexArray asks the browser for the bound index buffer after every bind
 *      (GLctx.getParameter(ELEMENT_ARRAY_BUFFER_BINDING)), a synchronous state query: 0.37-0.51 ms
 *      a frame in the Dec 1 profiles. The index buffer binding is VAO state that only changes
 *      through glBindBuffer(ELEMENT_ARRAY_BUFFER) while that VAO is bound, so it is tracked here:
 *      each VAO object (and, for VAO 0, the context) remembers the WebGLBuffer bound to it, and a
 *      bind reads `ibo ? ibo.name|0 : 0` from it -- the same expression stock applies to the
 *      getParameter result. glDeleteBuffers sets a deleted buffer's .name to 0, so a deleted index
 *      buffer reads 0 here as it does from getParameter. glDrawElements' own temporary index
 *      buffer is bound only when the tracked value is 0 and is unbound (null) after the draw, so
 *      the VAO's tracked "none" stays true.
 * GG2. Stock glUniformMatrix3fv and glUniform{1,2,3,4}iv call growMemViews() once per element
 *      (nine times per mat3); glUniform4fv already hoists the heap view. Same bodies with the view
 *      read once (`var heap = HEAPF32`: the growable-heap pass turns that into one
 *      `(growMemViews(),HEAPF32)`).
 *
 * Runtime switches (read once from location.search):
 *   ?glglue=0      stock behaviour (getParameter after every VAO bind), for an A/B or a rollback.
 *   ?glglue=check  tracked value compared with getParameter on every bind; the first mismatch is
 *                  logged as `[gl] glue ibo mismatch vao=.. tracked=.. real=..` and the real
 *                  value is used. For the parity runs before default-on.
 * Build-time rollback: OMW_GL_GLUE=0 in link-openmw.sh leaves this file out.
 * Pinned to emscripten 6.0.1's bodies; re-check on an emsdk bump (link-openmw.sh fails the link
 * if the getParameter(34965) in glBindVertexArray comes back).
 */

addToLibrary({
  $omwGlGlue: {
    mode: -1, // -1 unread, 0 stock, 1 tracked, 2 check
    warned: false,
    get() {
      if (omwGlGlue.mode < 0) {
        var q = (typeof location != 'undefined' && location.search) || '';
        var m = /[?&]glglue=([^&]*)/.exec(q);
        omwGlGlue.mode = !m ? 1 : (m[1] == '0' ? 0 : (m[1] == 'check' ? 2 : 1));
      }
      return omwGlGlue.mode;
    },
  },

  emscripten_glBindVertexArray__deps: ['$omwGlGlue'],
  emscripten_glBindVertexArray__sig: 'vi',
  emscripten_glBindVertexArray: (vao) => {
    var v = GL.vaos[vao];
    GLctx.bindVertexArray(v);
    var mode = omwGlGlue.get();
    if (!mode) {
      var ibo = GLctx.getParameter(0x8895 /*GL_ELEMENT_ARRAY_BUFFER_BINDING*/);
      GLctx.currentElementArrayBufferBinding = ibo ? (ibo.name | 0) : 0;
      return;
    }
    GLctx.omwVao = v ? vao : 0;
    var t = v ? v.omwIbo : GLctx.omwIbo0;
    var tracked = t ? (t.name | 0) : 0;
    if (mode == 2) {
      var r = GLctx.getParameter(0x8895);
      var real = r ? (r.name | 0) : 0;
      if (real != tracked) {
        if (!omwGlGlue.warned) {
          omwGlGlue.warned = true;
          err(`[gl] glue ibo mismatch vao=${vao} tracked=${tracked} real=${real}`);
        }
        tracked = real;
      }
    }
    GLctx.currentElementArrayBufferBinding = tracked;
  },
  glBindVertexArray: 'emscripten_glBindVertexArray',
  glBindVertexArrayOES: 'emscripten_glBindVertexArray',
  emscripten_glBindVertexArrayOES: 'emscripten_glBindVertexArray',

  emscripten_glBindBuffer__sig: 'vii',
  emscripten_glBindBuffer: (target, buffer) => {
    if (buffer && !GL.buffers[buffer]) {
      var b = GLctx.createBuffer();
      b.name = buffer;
      GL.buffers[buffer] = b;
    }
    if (target == 0x8892 /*GL_ARRAY_BUFFER*/) {
      GLctx.currentArrayBufferBinding = buffer;
    } else if (target == 0x8893 /*GL_ELEMENT_ARRAY_BUFFER*/) {
      GLctx.currentElementArrayBufferBinding = buffer;
      // GG1: the binding belongs to the bound VAO (or to VAO 0, kept on the context).
      var o = GLctx.omwVao ? GL.vaos[GLctx.omwVao] : null;
      if (o) o.omwIbo = GL.buffers[buffer] || null; else GLctx.omwIbo0 = GL.buffers[buffer] || null;
    }
    if (target == 0x88EB /*GL_PIXEL_PACK_BUFFER*/) {
      GLctx.currentPixelPackBufferBinding = buffer;
    } else if (target == 0x88EC /*GL_PIXEL_UNPACK_BUFFER*/) {
      GLctx.currentPixelUnpackBufferBinding = buffer;
    }
    GLctx.bindBuffer(target, GL.buffers[buffer]);
  },
  glBindBuffer: 'emscripten_glBindBuffer',

  emscripten_glDeleteVertexArrays__sig: 'vip',
  emscripten_glDeleteVertexArrays: (n, vaos) => {
    for (var i = 0; i < n; i++) {
      var id = HEAP32[(vaos + i * 4) / 4];
      GLctx.deleteVertexArray(GL.vaos[id]);
      GL.vaos[id] = null;
      // Deleting the bound VAO binds VAO 0 (WebGL 2.0 5.14.6): its index buffer is VAO 0's.
      if (id && id == GLctx.omwVao) {
        GLctx.omwVao = 0;
        var t = GLctx.omwIbo0;
        GLctx.currentElementArrayBufferBinding = t ? (t.name | 0) : 0;
      }
    }
  },
  glDeleteVertexArrays: 'emscripten_glDeleteVertexArrays',
  glDeleteVertexArraysOES: 'emscripten_glDeleteVertexArrays',
  emscripten_glDeleteVertexArraysOES: 'emscripten_glDeleteVertexArrays',

  // GG2: the heap view read once per call.
  emscripten_glUniformMatrix3fv__deps: ['$webglGetUniformLocation', '$miniTempWebGLFloatBuffers'],
  emscripten_glUniformMatrix3fv__sig: 'viiip',
  emscripten_glUniformMatrix3fv: (location, count, transpose, value) => {
    if (count <= 32) {
      count *= 9;
      var view = miniTempWebGLFloatBuffers[count];
      var heap = HEAPF32;
      value = value / 4;
      for (var i = 0; i < count; i += 9) {
        var s = value + i;
        view[i] = heap[s]; view[i + 1] = heap[s + 1]; view[i + 2] = heap[s + 2];
        view[i + 3] = heap[s + 3]; view[i + 4] = heap[s + 4]; view[i + 5] = heap[s + 5];
        view[i + 6] = heap[s + 6]; view[i + 7] = heap[s + 7]; view[i + 8] = heap[s + 8];
      }
    } else {
      var view = HEAPF32.subarray(value / 4, (value + count * 36) / 4);
    }
    GLctx.uniformMatrix3fv(webglGetUniformLocation(location), !!transpose, view);
  },
  glUniformMatrix3fv: 'emscripten_glUniformMatrix3fv',

  $omwUniformIv__deps: ['$webglGetUniformLocation', '$miniTempWebGLIntBuffers'],
  $omwUniformIv: (fn, width, maxCount, location, count, value) => {
    if (count <= maxCount) {
      count *= width;
      var view = miniTempWebGLIntBuffers[count];
      var heap = HEAP32;
      value = value / 4;
      for (var i = 0; i < count; ++i) view[i] = heap[value + i];
    } else {
      var view = HEAP32.subarray(value / 4, (value + count * width * 4) / 4);
    }
    GLctx[fn](webglGetUniformLocation(location), view);
  },
  emscripten_glUniform1iv__deps: ['$omwUniformIv'],
  emscripten_glUniform1iv__sig: 'viip',
  emscripten_glUniform1iv: (location, count, value) => omwUniformIv('uniform1iv', 1, 288, location, count, value),
  glUniform1iv: 'emscripten_glUniform1iv',
  emscripten_glUniform2iv__deps: ['$omwUniformIv'],
  emscripten_glUniform2iv__sig: 'viip',
  emscripten_glUniform2iv: (location, count, value) => omwUniformIv('uniform2iv', 2, 144, location, count, value),
  glUniform2iv: 'emscripten_glUniform2iv',
  emscripten_glUniform3iv__deps: ['$omwUniformIv'],
  emscripten_glUniform3iv__sig: 'viip',
  emscripten_glUniform3iv: (location, count, value) => omwUniformIv('uniform3iv', 3, 96, location, count, value),
  glUniform3iv: 'emscripten_glUniform3iv',
  emscripten_glUniform4iv__deps: ['$omwUniformIv'],
  emscripten_glUniform4iv__sig: 'viip',
  emscripten_glUniform4iv: (location, count, value) => omwUniformIv('uniform4iv', 4, 72, location, count, value),
  glUniform4iv: 'emscripten_glUniform4iv',
});
