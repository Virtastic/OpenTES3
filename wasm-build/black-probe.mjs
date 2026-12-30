// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Which draws of a WebGL2 frame come out black, and by which of their inputs. Whole draws were pure (0,0,0) now and then, right
// after the player had come into a new cell (26 December 2026, s992 on 3ba10a05d: region-south, balmora-street).
//
//   BLACK_PROBE_DOC   goes into the page before its own scripts (launchClient opts.newDocScript). It remembers the context and,
//                     for every texture, what was uploaded into it. It costs something only at an upload.
//   probeExpr()       for client.evalAsync: looks at ONE frame. Every draw is made a second time into a small float picture of
//                     the probe's own, where a value that is no number can be seen (on the screen it is 0). For a black draw:
//                     everything that goes in (uniforms, textures, vertex data), and then the same draw again and again with ONE
//                     input exchanged for a harmless one: a flat texture, no lamps, one lamp alone, a normal of (0,0,1), the value
//                     that a right draw of the same program had. The exchange after which it is no longer black names the cause.
//   blackReport()     the lines for the log.
//
// The game stands still for a few seconds while the frame is looked at. All state is put back: osg::State does not notice.
// Checked against made-up faults in a real browser: wasm-build/black-probe-check.mjs.

/* eslint-disable no-undef */
function install() {
  if (globalThis.__blackProbe) return;
  const P = (globalThis.__blackProbe = { ctxs: [], uploads: 0 });
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const c = getContext.call(this, type, ...rest);
    if (c && type === 'webgl2' && !P.ctxs.includes(c)) P.ctxs.push(c);
    return c;
  };
  const proto = WebGL2RenderingContext.prototype;

  // ---- what was uploaded into each texture
  const known = new WeakMap();
  let ids = 0;
  const TARGET = { 0x0de1: 0x8069, 0x8513: 0x8514, 0x806f: 0x806a, 0x8c1a: 0x8c1d }; // target -> its binding
  const bindingOf = (t) => TARGET[t] ?? (t >= 0x8515 && t <= 0x851a ? 0x8514 : 0x8069);
  const infoOf = (t) => { let i = known.get(t); if (!i) known.set(t, (i = { id: ++ids, storage: null, levels: {}, n: 0, log: [] })); return i; };
  const BPP = { 0x8227: 2, 0x1908: 4, 0x1907: 3, 0x1903: 1 }; // RG, RGBA, RGB, RED, one byte each
  /** The share of bytes that are not 0, or null when it cannot be said. */
  const filled = (data, off, bytes) => {
    if (!data || !ArrayBuffer.isView(data) || data.BYTES_PER_ELEMENT !== 1 || !(bytes > 0)) return null;
    const step = Math.max(1, Math.floor(bytes / 4096)) | 1;
    let n = 0, k = 0;
    for (let i = off; i < off + bytes && i < data.length; i += step) { k++; if (data[i]) n++; }
    return k ? Math.round((n / k) * 1000) / 1000 : null;
  };
  const note = (gl, target, op, level, w, h, format, what) => {
    const t = gl.getParameter(bindingOf(target));
    if (!t) return;
    const i = infoOf(t);
    P.uploads++;
    i.n++;
    if (op === 'storage') i.storage = { levels: level, w, h, format };
    else i.levels[level] = { op, w, h, format, what };
    const line = `${op} level ${level} ${w}x${h} 0x${Number(format).toString(16)} ${what ?? ''}`;
    if (i.log.length < 16) i.log.push(line); else i.log[15] = `... ${line}`;
  };
  const wrap = (name, before) => {
    const f = proto[name];
    proto[name] = function (...a) { const r = f.apply(this, a); try { before(this, a); } catch { /* a note less */ } return r; };
  };
  const dataOf = (d, off, bytes) => (d === null || d === undefined ? 'no data' : typeof d === 'number' ? `from a buffer +${d}` : `filled ${filled(d, off ?? 0, bytes)}`);
  wrap('texStorage2D', (gl, [t, levels, f, w, h]) => note(gl, t, 'storage', levels, w, h, f));
  wrap('texImage2D', (gl, a) => { if (a.length >= 9) note(gl, a[0], 'image', a[1], a[3], a[4], a[2], dataOf(a[8], a[9], a[3] * a[4] * (BPP[a[6]] ?? 0))); });
  wrap('texSubImage2D', (gl, a) => { if (a.length >= 9) note(gl, a[0], a[2] || a[3] ? 'part' : 'sub', a[1], a[4], a[5], a[6], dataOf(a[8], a[9], a[4] * a[5] * (BPP[a[6]] ?? 0))); });
  wrap('compressedTexImage2D', (gl, a) => note(gl, a[0], 'image', a[1], a[3], a[4], a[2], typeof a[6] === 'number' ? `from a buffer +${a[7]}` : dataOf(a[6], a[7], a[8] ?? a[6]?.length)));
  wrap('compressedTexSubImage2D', (gl, a) => note(gl, a[0], 'sub', a[1], a[4], a[5], a[6], typeof a[7] === 'number' ? `from a buffer +${a[8]}` : dataOf(a[7], a[8], a[9] ?? a[7]?.length)));
  wrap('generateMipmap', (gl, [t]) => { note(gl, t, 'mips', 'all', 0, 0, 0); const x = gl.getParameter(bindingOf(t)); if (x) infoOf(x).mips = true; });
  wrap('copyTexSubImage2D', (gl, a) => note(gl, a[0], 'copy', a[1], a[6], a[7], 0));

  // ---- one frame
  const GW = 64, GH = 36, EMPTY = -7;
  const NOTHING = 0.0022; // half a step of an 8-bit picture and the noise the scene adds to it
  const FULLSCREEN = 6; // vertices: a pass over the whole picture, not a thing in it
  const round = (v) => (Number.isNaN(v) ? 'NaN' : v === Infinity ? 'inf' : v === -Infinity ? '-inf' : typeof v === 'number' ? Number(v.toPrecision(6)) : v);
  const plain = (v) => (v && v.length !== undefined && typeof v !== 'string' ? Array.from(v, round) : round(v));
  const odd = (v) => (Array.isArray(v) ? v.some(odd) : v === 'NaN' || v === 'inf' || v === '-inf');
  const SET = { 0x1406: 'uniform1fv', 0x8b50: 'uniform2fv', 0x8b51: 'uniform3fv', 0x8b52: 'uniform4fv', 0x1404: 'uniform1iv', 0x8b53: 'uniform2iv',
    0x8b54: 'uniform3iv', 0x8b55: 'uniform4iv', 0x8b56: 'uniform1iv', 0x8b57: 'uniform2iv', 0x8b58: 'uniform3iv', 0x8b59: 'uniform4iv',
    0x8b5a: 'uniformMatrix2fv', 0x8b5b: 'uniformMatrix3fv', 0x8b5c: 'uniformMatrix4fv', 0x1405: 'uniform1uiv' };
  const SAMPLER = { 0x8b5e: 0x8069, 0x8b62: 0x8069, 0x8b5f: 0x806a, 0x8b60: 0x8514, 0x8dc1: 0x8c1d, 0x8dc4: 0x8c1d }; // -> the binding to ask for
  const FLAT = 0x8b5e; // sampler2D: the kind that a flat texture can stand in for

  P.run = ({ maxBad = 12, maxRight = 90, maxTried = 8, points = [] } = {}) => new Promise((resolve, reject) => {
    const gl = P.ctxs.find((c) => c.canvas && c.canvas.id === 'canvas') ?? P.ctxs[0];
    if (!gl || gl.isContextLost()) { reject(new Error('black probe: no WebGL2 context (WebGPU, or the probe came after the page made it)')); return; }
    const raw = {};
    for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) raw[n] = gl[n];
    const out = { at: Date.now(), size: [gl.drawingBufferWidth, gl.drawingBufferHeight], draws: 0, shadowOnly: 0, noTarget: 0, looked: 0, passes: 0, uploads: P.uploads,
      black: [], right: [], some: [], errors: [], sources: {} };
    const float = gl.getExtension('EXT_color_buffer_float');
    const programs = new Map(), targets = new Map(), rights = new Map(), byName = {};
    let mine = null, flat = null, busy = false;
    const sizes = new Map(), held = new Map(), one = new Float32Array(4), four = new Uint8Array(4);
    out.writers = points.map(() => []);
    const buf = new Float32Array(GW * GH * 4);

    const setUp = () => {
      const was = [gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), gl.getParameter(gl.RENDERBUFFER_BINDING), gl.getParameter(gl.TEXTURE_BINDING_2D)];
      mine = gl.createFramebuffer();
      const rb = (mine.rb = gl.createRenderbuffer());
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA32F, GW, GH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, mine);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      flat = gl.createTexture();
      const unpack = [gl.getParameter(gl.UNPACK_ALIGNMENT), gl.getParameter(gl.UNPACK_ROW_LENGTH), gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING)];
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.bindTexture(gl.TEXTURE_2D, flat);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, unpack[0]); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, unpack[1]); gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, unpack[2]);
      gl.bindTexture(gl.TEXTURE_2D, was[3]);
      gl.bindRenderbuffer(gl.RENDERBUFFER, was[2]);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, was[0]); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was[1]);
      if (!ok) throw new Error('no float picture to draw into');
    };

    /** The draw that was just made, once more into the probe's picture: how many of its pixels are no number, or 0. */
    const again = (name, args) => {
      const was = { d: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), r: gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), v: gl.getParameter(gl.VIEWPORT), m: gl.getParameter(gl.COLOR_WRITEMASK),
        pb: gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING), pa: gl.getParameter(gl.PACK_ALIGNMENT), pr: gl.getParameter(gl.PACK_ROW_LENGTH) };
      const on = [gl.SCISSOR_TEST, gl.BLEND, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.SAMPLE_COVERAGE].filter((c) => gl.isEnabled(c));
      gl.bindFramebuffer(gl.FRAMEBUFFER, mine);
      gl.viewport(0, 0, GW, GH);
      for (const c of on) gl.disable(c);
      gl.colorMask(true, true, true, true);
      gl.clearBufferfv(gl.COLOR, 0, [EMPTY, EMPTY, EMPTY, EMPTY]);
      raw[name].apply(gl, args);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.pixelStorei(gl.PACK_ALIGNMENT, 4); gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
      gl.readPixels(0, 0, GW, GH, gl.RGBA, gl.FLOAT, buf);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, was.pb); gl.pixelStorei(gl.PACK_ALIGNMENT, was.pa); gl.pixelStorei(gl.PACK_ROW_LENGTH, was.pr);
      for (const c of on) gl.enable(c);
      gl.colorMask(...was.m);
      gl.viewport(...was.v);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, was.d); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was.r);
      const s = { px: 0, nan: 0, inf: 0, zero: 0, mean: [0, 0, 0] };
      for (let i = 0; i < buf.length; i += 4) {
        const r = buf[i], g = buf[i + 1], b = buf[i + 2];
        if (r === EMPTY && g === EMPTY) continue;
        s.px++;
        if (r !== r || g !== g || b !== b) s.nan++;
        else if (![r, g, b].every(Number.isFinite)) s.inf++;
        else { if (r < NOTHING && g < NOTHING && b < NOTHING) s.zero++; s.mean[0] += r; s.mean[1] += g; s.mean[2] += b; }
      }
      const n = Math.max(1, s.px - s.nan - s.inf);
      s.mean = s.mean.map((v) => Number((v / n).toPrecision(3)));
      return s;
    };
    const blackOf = (s) => (!s.px ? null : s.nan + s.inf >= s.px * 0.5 ? 'no number' : s.px >= 3 && s.zero >= s.px * 0.95 && !gl.isEnabled(gl.BLEND) ? 'zero' : null); // blended nothing (the stars) is no black

    const programOf = (prog) => {
      let p = programs.get(prog);
      if (p) return p;
      p = { id: programs.size + 1, uniforms: [], samplers: [], attribs: [] };
      programs.set(prog, p);
      for (let i = 0, n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i < n; i++) {
        const u = gl.getActiveUniform(prog, i);
        const base = u.name.replace(/\[0\]$/, '');
        for (let k = 0; k < Math.min(u.size, 16); k++) {
          const name = u.size > 1 ? `${base}[${k}]` : base;
          const at = gl.getUniformLocation(prog, name);
          if (!at) continue;
          if (SAMPLER[u.type]) p.samplers.push({ name, at, type: u.type }); else p.uniforms.push({ name, at, type: u.type });
        }
      }
      for (let i = 0, n = gl.getProgramParameter(prog, gl.ACTIVE_ATTRIBUTES); i < n; i++) {
        const a = gl.getActiveAttrib(prog, i), at = gl.getAttribLocation(prog, a.name);
        if (at >= 0) p.attribs.push({ name: a.name, at });
      }
      return p;
    };

    const textureOf = (s, prog, deep) => {
      const unit = gl.getUniform(prog, s.at), active = gl.getParameter(gl.ACTIVE_TEXTURE);
      const e = { sampler: s.name, unit };
      gl.activeTexture(gl.TEXTURE0 + unit);
      try {
        const t = gl.getParameter(SAMPLER[s.type]);
        if (!t) { e.problem = 'NO TEXTURE on this unit'; return e; }
        const i = infoOf(t);
        e.id = i.id; e.storage = i.storage; e.uploads = i.n; e.log = i.log;
        if (s.type !== FLAT) return e;
        const min = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER), max = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL);
        e.min = min;
        const base = i.storage ?? i.levels[0];
        if (!i.n) e.problem = 'nothing was ever uploaded (a render target, or never filled)';
        else if (!base) e.problem = 'INCOMPLETE: no level 0';
        else if (!i.storage && !i.mips && min !== gl.NEAREST && min !== gl.LINEAR) {
          const need = Math.min(max, Math.floor(Math.log2(Math.max(base.w, base.h, 1))));
          const missing = []; for (let l = 0; l <= need; l++) if (!i.levels[l]) missing.push(l);
          if (missing.length) e.problem = `INCOMPLETE: levels ${missing.join(',')} of ${need + 1} missing`;
        }
        if (i.storage) { const none = []; for (let l = 0; l < i.storage.levels; l++) if (!i.levels[l]) none.push(l); if (none.length && i.n > 1) e.problem = `levels ${none.join(',')} have storage and were never filled`; }
        const f = base && base.format, empties = Object.entries(i.levels).filter(([, l]) => /^(no data|filled 0)$/.test(l.what ?? '')).map(([l]) => l);
        if (empties.length) e.problem = `${e.problem ? `${e.problem}; ` : ''}EMPTY upload into level ${empties.join(',')}`;
        // what the card holds: only the formats that can be read back
        if (deep && [0x822b, 0x8058, 0x8229, 0x8227, 0x1908].includes(f)) {
          const wr = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), pb = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING), fb = gl.createFramebuffer();
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          e.holds = {};
          const top = Math.floor(Math.log2(Math.max(base.w, base.h, 1)));
          for (const l of [0, 1, 2, 3, top]) {
            if (e.holds[l] || l > top) continue;
            const w = Math.max(1, base.w >> l), h = Math.max(1, base.h >> l);
            gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, l);
            if (gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { e.holds[l] = 'cannot be read'; continue; }
            const px = new Uint8Array(w * h * 4);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
            const lo = [255, 255, 255, 255], hi = [0, 0, 0, 0];
            let beyond = 0;
            for (let k = 0; k < px.length; k += 4) {
              for (let c = 0; c < 4; c++) { lo[c] = Math.min(lo[c], px[k + c]); hi[c] = Math.max(hi[c], px[k + c]); }
              if (((px[k] / 255) * 2 - 1) ** 2 + ((px[k + 1] / 255) * 2 - 1) ** 2 > 1) beyond++;
            }
            e.holds[l] = { lo, hi, longerThanOne: beyond, of: w * h };
          }
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, wr); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pb); gl.deleteFramebuffer(fb);
        }
        return e;
      } finally { gl.activeTexture(active); }
    };

    /** The vertices the draw uses (the first 3000 indices): how many of an input's vectors are 0 long or no number. */
    const vertices = (name, args, a) => {
      const e = { name: a.name, at: a.at, on: gl.getVertexAttrib(a.at, gl.VERTEX_ATTRIB_ARRAY_ENABLED) };
      if (!e.on) { e.constant = plain(gl.getVertexAttrib(a.at, gl.CURRENT_VERTEX_ATTRIB)); return e; }
      const b = gl.getVertexAttrib(a.at, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING), size = gl.getVertexAttrib(a.at, gl.VERTEX_ATTRIB_ARRAY_SIZE), type = gl.getVertexAttrib(a.at, gl.VERTEX_ATTRIB_ARRAY_TYPE);
      const stride = gl.getVertexAttrib(a.at, gl.VERTEX_ATTRIB_ARRAY_STRIDE), offset = gl.getVertexAttribOffset(a.at, gl.VERTEX_ATTRIB_ARRAY_POINTER);
      Object.assign(e, { size, type, stride, offset });
      if (!b) { e.problem = 'NO BUFFER'; return e; }
      const was = gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
      try {
        let first = 0, count = 0, index = null;
        if (/Elements/.test(name)) {
          const range = name === 'drawRangeElements', n = Math.min(3000, args[range ? 3 : 1]), it = args[range ? 4 : 2], io = args[range ? 5 : 3];
          index = it === gl.UNSIGNED_INT ? new Uint32Array(n) : it === gl.UNSIGNED_SHORT ? new Uint16Array(n) : new Uint8Array(n);
          gl.bindBuffer(gl.COPY_READ_BUFFER, gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING));
          gl.getBufferSubData(gl.COPY_READ_BUFFER, io, index);
          let hi = 0; first = Infinity; for (const v of index) { if (v > hi) hi = v; if (v < first) first = v; }
          count = hi - first + 1;
        } else { first = args[1]; count = Math.min(3000, args[2]); }
        const wide = type === gl.FLOAT ? 4 : 1, step = stride || size * wide;
        gl.bindBuffer(gl.COPY_READ_BUFFER, b);
        const have = (e.bufferBytes = gl.getBufferParameter(gl.COPY_READ_BUFFER, gl.BUFFER_SIZE)), from = offset + first * step, bytes = (count - 1) * step + size * wide;
        if (from + bytes > have) e.problem = `BEYOND ITS BUFFER (${from + bytes} bytes wanted, the buffer has ${have})`;
        if (type !== gl.FLOAT || from >= have) return e;
        const data = new Uint8Array(Math.min(bytes, have - from, 4 << 20));
        gl.getBufferSubData(gl.COPY_READ_BUFFER, from, data);
        const view = new DataView(data.buffer);
        e.vertices = 0; e.zero = 0; e.noNumber = 0;
        for (let k = 0; k < count && k * step + size * 4 <= data.length; k++) {
          let len = 0; for (let c = 0; c < Math.min(3, size); c++) len += view.getFloat32(k * step + c * 4, true) ** 2;
          e.vertices++; if (len === 0) e.zero++; else if (!Number.isFinite(len)) e.noNumber++;
        }
        if (data.length >= size * 4) e.first = Array.from({ length: size }, (_, c) => round(view.getFloat32(c * 4, true)));
      } finally { gl.bindBuffer(gl.COPY_READ_BUFFER, was); }
      return e;
    };

    const full = (name, args, prog, p, deep) => {
      const uniforms = {};
      let lamps = Infinity;
      for (const u of p.uniforms) if (u.name === 'PointLightCount') lamps = gl.getUniform(prog, u.at);
      for (const u of p.uniforms) {
        const k = /^LightBuffer\[(\d+)\]$/.exec(u.name);
        if (k && Number(k[1]) >= lamps) continue; // left over from another draw
        uniforms[u.name] = plain(gl.getUniform(prog, u.at));
      }
      return { uniforms, textures: p.samplers.map((s) => textureOf(s, prog, deep)), vertices: deep ? p.attribs.map((a) => vertices(name, args, a)) : undefined,
        blend: gl.isEnabled(gl.BLEND), depthWrite: gl.getParameter(gl.DEPTH_WRITEMASK) };
    };

    const setUniform = (u, v) => {
      const f = SET[u.type], list = (Array.isArray(v) ? v : [v]).map((x) => (x === 'NaN' ? NaN : x === 'inf' ? Infinity : x === '-inf' ? -Infinity : Number(x)));
      if (!f) return false;
      if (/Matrix/.test(f)) gl[f](u.at, false, list); else gl[f](u.at, list);
      return true;
    };
    /** The black draw with one input exchanged at a time. */
    const tryOut = (name, args, prog, p, f, before) => {
      const tried = [], ref = rights.get(p.id)?.full.uniforms ?? {};
      const look = (what, detail) => { const s = again(name, args); tried.push({ what, detail, px: s.px, nan: s.nan + s.inf, zero: s.zero, mean: s.mean, cures: s.px > 0 && !blackOf(s) && s.nan + s.inf <= before.px * 0.02 }); };
      const active = gl.getParameter(gl.ACTIVE_TEXTURE);
      for (const s of p.samplers) {
        if (s.type !== FLAT) continue;
        gl.activeTexture(gl.TEXTURE0 + gl.getUniform(prog, s.at));
        const t = gl.getParameter(gl.TEXTURE_BINDING_2D);
        gl.bindTexture(gl.TEXTURE_2D, flat);
        look(`texture ${s.name}`, 'a flat one in its place');
        gl.bindTexture(gl.TEXTURE_2D, t);
      }
      gl.activeTexture(active);
      const count = p.uniforms.find((u) => u.name === 'PointLightCount'), lamps = count ? gl.getUniform(prog, count.at) : 0;
      if (lamps > 0) {
        gl.uniform1i(count.at, 0); look('no lamps', `there were ${lamps}`);
        const first = p.uniforms.find((u) => u.name === 'LightBuffer[0]');
        if (first) {
          const kept = gl.getUniform(prog, first.at);
          gl.uniform1i(count.at, 1);
          for (let k = 0; k < Math.min(lamps, 16); k++) {
            const u = p.uniforms.find((x) => x.name === `LightBuffer[${k}]`);
            if (!u) continue;
            gl.uniformMatrix4fv(first.at, false, k ? gl.getUniform(prog, u.at) : kept); look(`only lamp ${k}`, f.uniforms[u.name]);
          }
          gl.uniformMatrix4fv(first.at, false, kept);
        }
        gl.uniform1i(count.at, lamps);
      }
      for (const a of p.attribs) {
        if (/vertex$|position/i.test(a.name)) continue;
        const on = gl.getVertexAttrib(a.at, gl.VERTEX_ATTRIB_ARRAY_ENABLED), kept = gl.getVertexAttrib(a.at, gl.CURRENT_VERTEX_ATTRIB);
        if (on) gl.disableVertexAttribArray(a.at);
        gl.vertexAttrib4f(a.at, 0, 0, 1, 1); look(`vertex input ${a.name}`, '(0,0,1,1) for all');
        gl.vertexAttrib4f(a.at, 1, 0, 0, 1); look(`vertex input ${a.name}`, '(1,0,0,1) for all');
        gl.vertexAttrib4fv(a.at, kept);
        if (on) gl.enableVertexAttribArray(a.at);
      }
      const changed = [];
      for (const u of p.uniforms) {
        const v = f.uniforms[u.name];
        if (v === undefined || u.name === 'PointLightCount' || /^LightBuffer/.test(u.name) || /ModelView|Projection|NormalMatrix/.test(u.name)) continue;
        const from = ref[u.name] !== undefined ? ref[u.name] : byName[u.name];
        let to = odd(v) ? (Array.isArray(v) ? v.map(() => 0) : 0) : null;
        if (from !== undefined && !odd(from) && JSON.stringify(from) !== JSON.stringify(v) && (!Array.isArray(v) || from.length === v.length)) to = from;
        if (to === null) continue;
        const kept = gl.getUniform(prog, u.at);
        if (!setUniform(u, to)) continue;
        look(`uniform ${u.name}`, { was: v, now: to });
        setUniform(u, plain(kept)); changed.push([u, to, kept]);
      }
      if (changed.length > 1 && !tried.some((t) => t.cures)) {
        for (const [u, to] of changed) setUniform(u, to);
        look('all uniforms of a right draw', changed.map(([u]) => u.name).join(' '));
        for (const [u, , kept] of changed) setUniform(u, plain(kept));
      }
      return tried;
    };

    /** From the picture's side: at the black points, what the target now drawn into holds; every draw that made it black, or no longer. */
    const whoWrote = (name, count) => {
      const fb = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), key = fb ?? 'screen';
      if (!sizes.has(key)) {
        let size = [gl.drawingBufferWidth, gl.drawingBufferHeight];
        if (fb) {
          const kind = gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE), v = gl.getParameter(gl.VIEWPORT);
          size = kind === gl.NONE || gl.getParameter(gl.SAMPLES) ? null : [v[2], v[3]];
          if (size && Math.abs(size[0] / size[1] / (gl.drawingBufferWidth / gl.drawingBufferHeight) - 1) > 0.02) size = null; // the water's, the map's
        }
        sizes.set(key, size); held.set(key, points.map(() => null));
      }
      const size = sizes.get(key), was = held.get(key);
      if (!size || !gl.getParameter(gl.COLOR_WRITEMASK).some(Boolean)) return false;
      const rb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), pb = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      let turned = false;
      points.forEach(([u, v], i) => {
        const x = Math.min(size[0] - 1, Math.floor(u * size[0])), y = Math.min(size[1] - 1, Math.floor((1 - v) * size[1]));
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, one);
        if (gl.getError()) { gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, four); for (let c = 0; c < 4; c++) one[c] = four[c] / 255; }
        const now = one[0] !== one[0] || one[1] !== one[1] || one[2] !== one[2] ? 'no number' : one[0] < NOTHING && one[1] < NOTHING && one[2] < NOTHING ? 'black' : 'light';
        if (now === was[i]) return;
        if (now !== 'light') turned = true;
        if (was[i] !== null || now !== 'light') out.writers[i].push({ draw: out.draws, call: name, count, target: fb ? (targets.get(fb) ?? '?') : 'screen', program: programs.get(gl.getParameter(gl.CURRENT_PROGRAM))?.id ?? '-', was: was[i], now, value: Array.from(one, round) });
        was[i] = now;
      });
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rb); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pb);
      return turned;
    };

    const lookAt = (name, args) => {
      const count = name === 'drawArrays' || name === 'drawArraysInstanced' ? args[2] : name === 'drawRangeElements' ? args[3] : args[1];
      const fb = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), turned = points.length > 0 && whoWrote(name, count);
      if (!fb) { out.noTarget++; return; } // the menus, and the finished picture
      let t = targets.get(fb);
      if (t === undefined) { t = gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE) === gl.NONE ? 0 : targets.size + 1; targets.set(fb, t); }
      if (!t || !gl.getParameter(gl.COLOR_WRITEMASK).some(Boolean)) { out.shadowOnly++; return; }
      if (count <= FULLSCREEN) { out.passes++; return; }
      const prog = gl.getParameter(gl.CURRENT_PROGRAM), p = programOf(prog), s = again(name, args);
      out.looked++;
      const rec = { draw: out.draws, call: name, count, target: t, program: p.id, ...s }, why = blackOf(s) ?? (turned ? 'black at a point of the picture' : null);
      if (!why) {
        if (s.nan + s.inf) out.some.push(rec); // a pixel here and there (finding 2335)
        if (s.px >= 3 && !rights.has(p.id) && rights.size < maxRight) {
          rec.full = full(name, args, prog, p, false);
          rec.full.vertices = p.attribs.map((a) => vertices(name, args, a));
          rights.set(p.id, rec); Object.assign(byName, rec.full.uniforms); out.right.push(rec);
        }
        return;
      }
      rec.why = why;
      const share = out.black.filter((b) => b.target === t).length;
      if (share >= maxBad) { out.moreBlack = (out.moreBlack ?? 0) + 1; return; }
      rec.full = full(name, args, prog, p, true);
      out.black.push(rec);
      if (!out.sources[p.id] && Object.keys(out.sources).length < 3) out.sources[p.id] = (gl.getAttachedShaders(prog) ?? []).map((x) => gl.getShaderSource(x));
      if (share < maxTried) rec.tried = tryOut(name, args, prog, p, rec.full, s);
    };

    let started = 0;
    const end = () => {
      for (const n of Object.keys(raw)) delete gl[n]; // the instance's own: the prototype's come back
      try { if (mine) { gl.deleteRenderbuffer(mine.rb); gl.deleteFramebuffer(mine); gl.deleteTexture(flat); } } catch { /* a lost context */ }
      out.ms = Math.round(performance.now() - started);
      const e = gl.getError(); if (e) out.glError = e;
      out.programs = programs.size;
      out.lights = globalThis.__omwLightStats ?? null;
      resolve(JSON.stringify(out));
    };
    if (!float) { reject(new Error('black probe: no EXT_color_buffer_float')); return; }
    gl.getError(); // an older one is not the probe's
    // Set in one animation frame and taken out in the next, at the same place among its callbacks: one frame of the engine.
    let frames = 0;
    const tick = () => {
      if (frames++ === 0) {
        started = performance.now();
        try { setUp(); } catch (e) { reject(new Error(`black probe: ${e.message}`)); return; }
        for (const n of Object.keys(raw)) {
          gl[n] = function (...args) {
            const r = raw[n].apply(gl, args);
            out.draws++;
            if (!busy) { busy = true; try { lookAt(n, args); } catch (e) { if (out.errors.length < 8) out.errors.push(`draw ${out.draws}: ${e.message}`); } finally { busy = false; } }
            return r;
          };
        }
        requestAnimationFrame(tick);
      } else if (!out.draws && frames < 120) requestAnimationFrame(tick); // the engine did not draw in that one
      else end();
    };
    requestAnimationFrame(tick);
  });
}
/* eslint-enable no-undef */

/** For launchClient's opts.newDocScript. */
export const BLACK_PROBE_DOC = `(${install.toString()})();`;

/* eslint-disable no-undef */
/**
 * OT3-1526, the cause: a vertex input handed over from memory, with no buffer, that nothing takes back. Counted while the game runs:
 *   fromMemory  the particle systems' normal, given so: a vertex array object bound, input 1 switched on and pointed, no buffer bound between
 *   left        of those, how many were still on when the next vertex array object was bound (a system without a particle yet)
 *   leftBare    of those, with no buffer bound at all: emscripten then takes the next things drawn to have theirs in memory too
 *   tied        vertex array objects that got emscripten's buffer of one byte for good: these are drawn black
 */
function watchInputs() {
  if (globalThis.__blackWatch) return;
  const W = (globalThis.__blackWatch = { fromMemory: 0, left: 0, leftBare: 0, tied: 0 });
  const p = WebGL2RenderingContext.prototype, oneByte = new WeakSet(), tied = new WeakSet();
  let step = 0, open = null, now = null;
  const wrap = (name, f) => { const o = p[name]; p[name] = function (...a) { f.apply(this, a); return o.apply(this, a); }; };
  wrap('bindVertexArray', (v) => { if (open) { W.left++; if (open.bare) W.leftBare++; open = null; } now = v; step = 1; });
  wrap('bindBuffer', (t) => { if (t === 0x8892) step = 0; });
  wrap('enableVertexAttribArray', (i) => { step = step === 1 && i === 1 ? 2 : 0; });
  wrap('disableVertexAttribArray', (i) => { if (i === 1) open = null; });
  wrap('bufferData', function (t, x) { if (t === 0x8892 && x === 1) { const b = this.getParameter(0x8894); if (b) oneByte.add(b); } });
  wrap('vertexAttribPointer', function (i, n, type, norm, stride, at) {
    if (at || !now || tied.has(now)) return;
    const b = this.getParameter(0x8894);
    if (b && oneByte.has(b)) { tied.add(now); W.tied++; }
  });
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const g = getContext.call(this, type, ...rest);
    if (g && type === 'webgl2' && !Object.hasOwn(g, 'currentArrayBufferBinding')) {
      let bound = 0; // emscripten's own note of what is bound, which its glVertexAttribPointer asks
      Object.defineProperty(g, 'currentArrayBufferBinding', { configurable: true, set(v) { bound = v; }, get() { if (step === 2) { step = 0; W.fromMemory++; open = { bare: !bound }; } return bound; } });
    }
    return g;
  };
}
/* eslint-enable no-undef */

/** For launchClient's opts.newDocScript, beside or without the probe; the counts are __blackWatch. */
export const BLACK_WATCH_DOC = `(${watchInputs.toString()})();`;

/** For client.evalAsync: a JSON text. */
export const probeExpr = (opts = {}) => `globalThis.__blackProbe ? globalThis.__blackProbe.run(${JSON.stringify(opts)}) : Promise.reject(new Error('black probe: not in this page (BLACK_PROBE_DOC)'))`;

const short = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? '' : s.length > 260 ? `${s.slice(0, 260)}...` : s; };

/** What a look found, in lines for the log: the black draws by what cures them, then each with its odd inputs. */
export function blackReport(r) {
  const lines = [`${r.draws} draws in the frame, ${r.looked} looked at in ${r.ms} ms, ${r.programs} programs: ${r.black.length + (r.moreBlack ?? 0)} black, ${r.some.length} with single pixels that are no number`
    + `${r.glError ? `; GL error ${r.glError}` : ''}${r.errors.length ? `; the probe's own errors: ${r.errors.join(' | ')}` : ''}`];
  const by = new Map();
  for (const b of r.black) {
    const cures = b.tried ? b.tried.filter((t) => t.cures).map((t) => t.what) : null;
    const key = cures === null ? 'not tried' : cures.length ? [...new Set(cures)].join(', ') : 'nothing that was tried';
    by.set(key, (by.get(key) ?? 0) + 1);
  }
  for (const [k, n] of by) lines.push(`CURED BY ${k}: ${n} black draw(s)`);
  for (const [i, w] of (r.writers ?? []).entries()) {
    const last = [...new Map(w.map((x) => [x.target, x])).values()].filter((x) => x.now !== 'light'); // in each target, the draw that left it so
    lines.push(`black point ${i + 1} of the picture: ${last.length ? last.map((x) => `draw ${x.draw} (${x.call} ${x.count}, program ${x.program}, target ${x.target}) left it ${x.now}`).join('; then ') : 'no draw of this frame left it black'}`);
  }
  for (const b of r.black) {
    lines.push(`black draw ${b.draw}: ${b.why}, ${b.px} px (${b.nan} NaN, ${b.inf} inf, ${b.zero} zero), ${b.call} ${b.count}, program ${b.program}, target ${b.target}${b.full.blend ? ', blended' : ''}`);
    for (const t of b.tried ?? []) if (t.cures) lines.push(`  cured by ${t.what}: ${short(t.detail)} -> mean ${t.mean.join('/')}`);
    for (const [k, v] of Object.entries(b.full.uniforms)) if (/NaN|inf/.test(JSON.stringify(v))) lines.push(`  uniform ${k} = ${short(v)}`);
    for (const t of b.full.textures) {
      const zero = Object.entries(t.holds ?? {}).filter(([, h]) => h.hi && h.hi[0] === 0 && h.hi[1] === 0).map(([l]) => l);
      if (t.problem || zero.length) lines.push(`  texture ${t.sampler} (unit ${t.unit}, no. ${t.id ?? '-'}): ${t.problem ?? ''}${zero.length ? ` the card holds 0 in level ${zero.join(',')}` : ''}; ${short((t.log ?? []).slice(0, 4).join(' | '))}`);
    }
    for (const v of b.full.vertices ?? []) if (v.problem || v.zero || v.noNumber || (!v.on && !/color/i.test(v.name))) lines.push(`  vertex input ${v.name}: ${v.problem ?? (v.on ? `${v.zero} of ${v.vertices} are 0 long, ${v.noNumber} no number` : `switched off, constant ${short(v.constant)}`)}`);
  }
  return lines;
}
