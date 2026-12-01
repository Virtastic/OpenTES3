// OT3-1029 osg-bench: what the engine's JS sees in node, without a page.
//  - WebGPU: as scene-bench (a pass whose calls do nothing, so the pass replay runs its decode loop).
//  - WebGL2: a fake context for emscripten's GL library, which OSG (and the quiet layer, wg_glquiet.cpp)
//    talk to. It answers what OSG asks at start-up (version, limits, extensions: none) and links every
//    program with the uniforms and attributes its shaders declare, so osg::Program finds real locations.
//    Every other call does nothing. It is only the hidden context a WebGPU page keeps: the WebGPU path
//    never draws through it (the quiet layer drops the state calls before they get here).
globalThis.location = { search: '' };
// OT3-1162: BENCH_WGLEAF=0 draws with OSG's own RenderLeaf::render (?wgleaf=0): the State work WebGL2's
// traversal does too (its GL calls aside), to see what a change to OSG itself gives that renderer.
if (typeof process !== 'undefined' && process.env.BENCH_WGLEAF === '0')
  globalThis.__omwWgpuLeaf = false;
// OT3-1029 (round 11): BENCH_KEEP=0 draws every leaf in full (?wgkeep=0): no kept draws.
if (typeof process !== 'undefined' && process.env.BENCH_KEEP === '0')
  globalThis.__omwWgpuKeep = false;
(function () {
  const pass = { drawIndexed() {}, draw() {}, setBindGroup() {}, setVertexBuffer() {}, setIndexBuffer() {}, setPipeline() {},
    setViewport() {}, beginOcclusionQuery() {}, endOcclusionQuery() {}, setScissorRect() {}, setBlendConstant() {},
    setStencilReference() {} };
  globalThis.WebGPU = { getJsObject(p) { return p ? pass : undefined; }, IndexFormat: [undefined, 'uint16', 'uint32'] };
  // OT3-1029 (round 7): BENCH_CMDSUM=1 folds every replayed pass call (its name and arguments, the
  // handles by their stub address: setBindGroup's bind group, setPipeline's pipeline, the buffers) into
  // a checksum printed at exit, so an A/B also proves the same calls with the same objects in the same
  // order, beside the writeBuffer checksum (bind groups and pipelines carry no bytes). Not for timing.
  // OT3-1029 (round 11): BENCH_CMDSUM=2 folds, at each draw, what the draw reads: its arguments, the pipeline,
  // each bound group and every vertex and index buffer bound, but not the bind groups' dynamic offsets (where in
  // the uniform ring a block is, not what it holds: OMW_WGPU_BLOCK_SUM checks that). Two builds that draw the
  // same with the same contents bound from other slices (and so other or skipped setBindGroup calls) print the
  // same number.
  const cmdsum = typeof process !== 'undefined' ? process.env.BENCH_CMDSUM : undefined;
  if (cmdsum === '1' || cmdsum === '2') {
    let h = 0x811c9dc5 >>> 0, calls = 0;
    const fold = (v) => {
      if (v === undefined) v = -1;
      else if (typeof v === 'object' && v !== null && 'h' in v) v = v.h;
      else if (typeof v === 'string') { for (let i = 0; i < v.length; i++) fold(v.charCodeAt(i)); return; }
      const lo = Number(v) % 4294967296, hi = Math.floor(Number(v) / 4294967296);
      h = Math.imul(h ^ (lo >>> 0), 16777619) >>> 0;
      h = Math.imul(h ^ (hi >>> 0), 16777619) >>> 0;
    };
    const proto = {};
    const bound = { pipeline: undefined, groups: [], vertex: [], index: [] };
    const draws = { draw: true, drawIndexed: true };
    for (const name of Object.keys(pass))
      proto[name] = function (...args) {
        if (cmdsum === '2') {
          if (name === 'setPipeline') bound.pipeline = args[0];
          else if (name === 'setBindGroup') bound.groups[args[0]] = args[1];
          else if (name === 'setVertexBuffer') bound.vertex[args[0]] = args.slice(1);
          else if (name === 'setIndexBuffer') bound.index = args;
          else if (draws[name]) {
            ++calls;
            fold(name);
            for (const a of args) fold(a);
            fold(bound.pipeline);
            for (const g of bound.groups) fold(g);
            for (const v of bound.vertex) if (v) for (const a of v) fold(a);
            for (const a of bound.index) fold(a);
          }
          return;
        }
        ++calls;
        fold(name);
        // setBindGroup(index, group, u32array, start, count): the offsets themselves
        if (name === 'setBindGroup' && args.length === 5) { fold(args[0]); fold(args[1]); if (cmdsum === '1') for (let k = 0; k < args[4]; k++) fold(args[2][args[3] + k]); return; }
        for (const a of args) fold(a);
      };
    globalThis.WebGPU.getJsObject = (p) => (p ? { __proto__: proto, h: Number(p) } : undefined);
    process.on('exit', () => console.log((cmdsum === '2' ? 'draws checksum ' : 'pass calls checksum ') + h.toString(16).padStart(8, '0') + ' over ' + calls + ' calls'));
  }
})();

globalThis.__omwBenchGlCalls = 0;
globalThis.__omwBenchMakeFakeGl = function () {
  const T = { float: 0x1406, vec2: 0x8B50, vec3: 0x8B51, vec4: 0x8B52, int: 0x1404, ivec2: 0x8B53, ivec3: 0x8B54,
    ivec4: 0x8B55, bool: 0x8B56, mat2: 0x8B5A, mat3: 0x8B5B, mat4: 0x8B5C, sampler2D: 0x8B5E, samplerCube: 0x8B60,
    sampler2DShadow: 0x8B62, sampler2DArray: 0x8DC1, uint: 0x1405 };
  const params = {
    0x1F00: 'Bench', 0x1F01: 'Fake WebGL2 (osg-bench)', 0x1F02: 'WebGL 2.0', 0x8B8C: 'WebGL GLSL ES 3.00',
    0x0D33: 16384, 0x84E8: 16384, 0x851C: 16384, 0x8869: 16, 0x8872: 16, 0x8B4D: 32, 0x8B4C: 16, 0x8B4A: 1024,
    0x8DFB: 1024, 0x8DFD: 1024, 0x8B49: 1024, 0x8DFC: 15, 0x84E2: 8, 0x8824: 8, 0x8CDF: 8, 0x0D3A: [16384, 16384],
    0x84E0: 0x84C0, 0x0BA2: new Int32Array([0, 0, 1920, 1080]), 0x0C10: new Int32Array([0, 0, 1920, 1080]),
    0x8073: 2048, 0x88FF: 2048, 0x8D57: 4, 0x8A2F: 72, 0x8A2B: 14, 0x8A2D: 14, 0x8A30: 65536, 0x8A34: 256,
    0x0D50: 8, 0x0D52: 8, 0x0D53: 8, 0x0D54: 8, 0x0D55: 8, 0x0D56: 24, 0x0D57: 8, 0x80A9: 1, 0x80A8: 4,
  };
  let nextId = 1;
  const object = (kind) => ({ __kind: kind, __id: nextId++ });
  const decl = /\buniform\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*;/g;
  const attr = /\b(?:in|attribute)\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+(\w+)\s*;/g;
  const link = (p) => {
    const uniforms = new Map(), attribs = new Map();
    for (const sh of p.__shaders) {
      const src = sh.__source || '';
      for (const m of src.matchAll(decl))
        if (!uniforms.has(m[2])) uniforms.set(m[2], { name: m[2], type: T[m[1]] || T.float, size: m[3] ? +m[3] : 1 });
      if (sh.__type === 0x8B31)
        for (const m of src.matchAll(attr))
          if (!attribs.has(m[2])) attribs.set(m[2], { name: m[2], type: T[m[1]] || T.vec4, size: 1 });
    }
    p.__uniforms = [...uniforms.values()];
    p.__attribs = [...attribs.values()];
    p.__locations = new Map();
    p.__uniforms.forEach((u) => {
      p.__locations.set(u.name, { __loc: u.name, __program: p });
      if (u.size > 1)
        for (let i = 0; i < u.size; ++i) p.__locations.set(u.name + '[' + i + ']', { __loc: u.name + i, __program: p });
    });
    p.__attribLocations = new Map(p.__attribs.map((a, i) => [a.name, i]));
  };
  const impl = {
    canvas: null,
    drawingBufferWidth: 1920, drawingBufferHeight: 1080,
    getParameter(n) { return n in params ? params[n] : 0; },
    getSupportedExtensions() { return []; },
    getExtension() { return null; },
    getContextAttributes() { return { alpha: true, depth: true, stencil: true, antialias: false, premultipliedAlpha: true,
      preserveDrawingBuffer: false, majorVersion: 2, minorVersion: 0 }; },
    isContextLost() { return false; },
    getError() { return 0; },
    getShaderPrecisionFormat() { return { rangeMin: 127, rangeMax: 127, precision: 23 }; },
    createShader(type) { const s = object('shader'); s.__type = type; return s; },
    shaderSource(s, src) { s.__source = src; },
    getShaderSource(s) { return s.__source || ''; },
    getShaderParameter(s, n) { return n === 0x8B4F ? s.__type : true; },
    getShaderInfoLog() { return ''; },
    createProgram() { const p = object('program'); p.__shaders = []; return p; },
    attachShader(p, s) { p.__shaders.push(s); },
    getAttachedShaders(p) { return p.__shaders.slice(); },
    detachShader(p, s) { p.__shaders = p.__shaders.filter((x) => x !== s); },
    linkProgram(p) { link(p); },
    getProgramParameter(p, n) {
      switch (n) {
        case 0x8B86: return (p.__uniforms || []).length; // ACTIVE_UNIFORMS
        case 0x8B89: return (p.__attribs || []).length; // ACTIVE_ATTRIBUTES
        case 0x8A36: return 0; // ACTIVE_UNIFORM_BLOCKS
        case 0x8B85: return p.__shaders.length; // ATTACHED_SHADERS
        case 0x8C83: return 0; // TRANSFORM_FEEDBACK_VARYINGS
        default: return true; // LINK_STATUS, VALIDATE_STATUS, DELETE_STATUS (false would be better, unused)
      }
    },
    getProgramInfoLog() { return ''; },
    getActiveUniform(p, i) { const u = p.__uniforms[i]; return u ? { name: u.size > 1 ? u.name + '[0]' : u.name, size: u.size, type: u.type } : null; },
    getActiveAttrib(p, i) { return p.__attribs[i] || null; },
    getUniformLocation(p, name) { return (p.__locations && p.__locations.get(name)) || null; },
    getAttribLocation(p, name) { return p.__attribLocations && p.__attribLocations.has(name) ? p.__attribLocations.get(name) : -1; },
    getUniformBlockIndex() { return 0xFFFFFFFF; },
    getFragDataLocation() { return 0; },
    createBuffer() { return object('buffer'); },
    createTexture() { return object('texture'); },
    createFramebuffer() { return object('framebuffer'); },
    createRenderbuffer() { return object('renderbuffer'); },
    createVertexArray() { return object('vao'); },
    createQuery() { return object('query'); },
    createSampler() { return object('sampler'); },
    createTransformFeedback() { return object('xfb'); },
    checkFramebufferStatus() { return 0x8CD5; },
    fenceSync() { return object('sync'); },
    clientWaitSync() { return 0x911A; },
  };
  return new Proxy(impl, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === 'string' && /^[A-Z_0-9]+$/.test(k)) return 0;
      if (typeof k === 'string') return function () { ++globalThis.__omwBenchGlCalls; return undefined; };
      return undefined;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
};
