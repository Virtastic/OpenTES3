// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Part cull's question (OT3-2590, docs/webgpu-engine/cull.md): what do N drawIndexedIndirect recorded in render bundles cost,
// against one draw per bucket whose index list a compute pass writes? Loaded by the test page of part thread, on the main
// thread and in a worker: no DOM, no window, no feature request, no picture decoding.
//
//   const rows = await run({ device, queue, context, format, log, mark, seconds, allowSoftware, adapterName, only })
//
// Both ways draw the same triangles from the same positions: T triangles in patches of 64, at random places and depths.
//   recorded   vertices already moved, 32 bytes each, in vertex buffers, as today's merged chunks; per draw a material group and
//              the indirect call; the group's number is an instance-rate attribute, set once per 14 draws
//   compacted  patches kept once in storage buffers; compute tests every placed patch against six planes, a prefix sum gives
//              each visible one its place (the order never changes), and one workgroup per patch writes its indices
//   copied     vertex buffers as in recorded, but the group's number beside each vertex; the CPU says which patches are visible and where
//              each bucket's indices go, compute only copies them, and the draws are plain ones: what we would build (2026-12-23)
//   nothing    the empty pass: subtract it
// WHY has the cases that say what the price of a recorded draw is made of. Turned off there, one at a time: `direct`, plain draws
// instead of indirect ones; `oneMaterial`, no change of the material's group between draws; `kept`, the arguments are not written again.
// `share` is the part of the draws (recorded) or patches (compacted) that is visible. T is always what is DRAWN.
// First each case is drawn once by both ways into a texture and compared, and the arguments compute wrote are checked. Times are
// kept only when both are right, and never on a software adapter: `allowSoftware` runs it there without times. Firefox 161 names no
// adapter on the device. An unnamed one counts as software unless the host, who knows the machine, passes `adapterName`.
// The browser's own checks of indirect draws run between passes, so `gpuMs` is from the end of a pass before everything to the
// start of one after it; `renderMs` and `computeMs` are the passes alone. `submitToDoneMs` is taken every fourth frame and holds what is
// left of the three before it: a bound from above, not a frame.
const TPP = 64, VPP = 45, PATCHES = 2744, MATERIALS = 249, PER_GROUP = 14, W = 1280, H = 720;
const mid = (a) => (a.length ? +[...a].sort((x, y) => x - y)[a.length >> 1].toFixed(3) : null);
const p95 = (a) => (a.length ? +[...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)].toFixed(3) : null);

export const CASES = [
  { way: 'nothing' },
  // 1764: solid draws of today's merged chunks loaded round a player in Balmora on high, 431 of them in view (computed)
  ...[1194, 1764, 2000, 8000].flatMap((n) => [1, 0.5].map((share) => ({ way: 'recorded', n, share, tris: 285000 }))),
  { way: 'recorded', n: 1764, share: 0.25, tris: 285000 },
  ...[249, 29].flatMap((n) => [285000, 352000].flatMap((tris) => [1, 0.5].map((share) => ({ way: 'compacted', n, share, tris })))),
  { way: 'compacted', n: 29, share: 0.25, tris: 285000 },
];

// Balmora on high, computed by part cull: 615 draws and 470k triangles in the whole chunks that are in view at the median, 891 and 687k at
// most; without arguments nothing inside a group that runs can be left out. 127 materials are in view there at most, 249 are loaded.
export const WHY = [
  { way: 'nothing' },
  { way: 'recorded', n: 1764, share: 1, tris: 285000 },
  { way: 'recorded', n: 1764, share: 1, tris: 285000, direct: true },
  { way: 'recorded', n: 1764, share: 1, tris: 285000, oneMaterial: true },
  { way: 'recorded', n: 1764, share: 1, tris: 285000, direct: true, oneMaterial: true },
  { way: 'recorded', n: 1764, share: 1, tris: 285000, kept: true },
  { way: 'recorded', n: 615, share: 1, tris: 285000 },
  { way: 'recorded', n: 615, share: 1, tris: 470000, direct: true },
  { way: 'recorded', n: 891, share: 1, tris: 285000 },
  { way: 'recorded', n: 891, share: 1, tris: 687000, direct: true },
  { way: 'compacted', n: 249, share: 0.25, tris: 285000 },
  { way: 'compacted', n: 249, share: 0.25, tris: 285000, direct: true },
  { way: 'copied', n: 249, share: 0.25, tris: 285000, direct: true },
  { way: 'copied', n: 127, share: 0.25, tris: 285000, direct: true },
];
export const nameOf = (c, samples) => [c.way, c.n, c.share !== undefined && `${c.share * 100}% on`, c.tris && `${c.tris / 1000}k`, c.direct && 'direct', c.oneMaterial && 'one material', c.kept && 'arguments kept', `x${samples}`].filter(Boolean).join(' ');

const FRAG = `
@group(1) @binding(0) var tex: texture_2d_array<f32>;
@group(1) @binding(1) var smp: sampler;
struct O { @builtin(position) p: vec4f, @location(0) uv: vec2f, @location(1) c: vec3f, @location(2) @interpolate(flat, either) layer: u32 }
@fragment fn f(i: O) -> @location(0) vec4f { return vec4f(textureSample(tex, smp, i.uv, i.layer).rgb * i.c, 1.0); }`;
const RECORDED = FRAG + `
@group(0) @binding(0) var<storage, read> groups: array<mat4x4f>;
@vertex fn v(@location(0) p: vec3f, @location(1) n: vec4f, @location(2) uv: vec2f, @location(3) c: vec4f, @location(4) id: u32) -> O {
  return O(groups[id] * vec4f(p, 1.0), uv, c.rgb * (0.75 + 0.25 * n.z), 0u); }`;
const COMMON = `
struct Placed { m0: vec4f, m1: vec4f, m2: vec4f, patchNo: u32, bucket: u32, layer: u32, pad: u32 }
struct Vert { p: vec3f, n: u32, uv: vec2f, c: u32, pad: u32 }`;
const COMPACTED = FRAG + COMMON + `
@group(0) @binding(0) var<storage, read> placed: array<Placed>;
@group(0) @binding(1) var<storage, read> verts: array<Vert>;
@vertex fn v(@builtin(vertex_index) i: u32) -> O {
  let o = placed[i >> 8u]; let a = verts[o.patchNo * ${VPP}u + (i & 255u)]; let p = vec4f(a.p, 1.0);
  return O(vec4f(dot(o.m0, p), dot(o.m1, p), dot(o.m2, p), 1.0), a.uv, unpack4x8unorm(a.c).rgb * (0.75 + 0.25 * unpack4x8snorm(a.n).z), o.layer); }`;
// Two running sums at once: x = visible patches, y = their triangles. Blocks of 256, then the blocks' own sums (at most 256 x 256).
const COMPUTE = COMMON + `
struct U { planes: array<vec4f, 6>, count: u32, buckets: u32, pad: vec2u }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> placed: array<Placed>;
@group(0) @binding(2) var<storage, read_write> sums: array<vec2u>;
@group(0) @binding(3) var<storage, read_write> blocks: array<vec2u, 257>;
@group(0) @binding(4) var<storage, read_write> list: array<vec2u>;
@group(0) @binding(5) var<storage, read_write> args: array<u32>;
@group(0) @binding(6) var<storage, read> starts: array<u32>;
var<workgroup> w: array<vec2u, 256>;
fn seen(i: u32) -> bool {
  let o = placed[i]; let c = vec3f(o.m0.w, o.m1.w, o.m2.w); let r = length(vec3f(o.m0.x, o.m1.y, o.m2.z)) * 1.5;
  for (var k = 0u; k < 6u; k++) { if (dot(u.planes[k].xyz, c) + u.planes[k].w < -r) { return false; } }
  return true; }
@compute @workgroup_size(256) fn cull(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) l: u32, @builtin(workgroup_id) b: vec3u) {
  let on = g.x < u.count && seen(min(g.x, u.count - 1u));
  w[l] = select(vec2u(0u), vec2u(1u, ${TPP}u), on);
  workgroupBarrier();
  for (var s = 1u; s < 256u; s = s << 1u) { if ((l & s) != 0u) { w[l] += w[(l & ~(s - 1u)) - 1u]; } workgroupBarrier(); }
  if (g.x < u.count) { sums[g.x] = w[l]; }
  if (l == 255u) { blocks[b.x + 1u] = w[255]; } }
@compute @workgroup_size(1) fn top() {
  var a = vec2u(0u); blocks[0] = a;
  for (var i = 1u; i <= (u.count + 255u) / 256u; i++) { a += blocks[i]; blocks[i] = a; } }
fn upTo(i: u32) -> vec2u { if (i == 0u) { return vec2u(0u); } let k = i - 1u; return sums[k] + blocks[k >> 8u]; }
@compute @workgroup_size(256) fn place(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.count) { return; }
  let a = upTo(g.x); let b = upTo(g.x + 1u);
  if (b.x > a.x) { list[a.x] = vec2u(g.x, a.y); } }
@compute @workgroup_size(1) fn argue() {
  args[0] = upTo(u.count).x; args[1] = 1u; args[2] = 1u; args[3] = 0u;
  for (var b = 0u; b < u.buckets; b++) { let from_ = upTo(starts[b]).y; let to = upTo(starts[b + 1u]).y; let k = 4u + b * 5u;
    args[k] = (to - from_) * 3u; args[k + 1u] = select(0u, 1u, to > from_); args[k + 2u] = from_ * 3u; args[k + 3u] = 0u; args[k + 4u] = 0u; } }`;
const EXPAND = COMMON + `
@group(0) @binding(0) var<storage, read> placed: array<Placed>;
@group(0) @binding(1) var<storage, read> list: array<vec2u>;
@group(0) @binding(2) var<storage, read> tris: array<u32>;
@group(0) @binding(3) var<storage, read_write> index: array<u32>;
@compute @workgroup_size(${TPP}) fn expand(@builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  let e = list[g.x]; let t = tris[placed[e.x].patchNo * ${TPP}u + l]; let at = (e.y + l) * 3u; let hi = e.x << 8u;
  index[at] = hi | (t & 255u); index[at + 1u] = hi | ((t >> 8u) & 255u); index[at + 2u] = hi | ((t >> 16u) & 255u); }`;

const COPY = `
struct Piece { from_: u32, to: u32, count: u32, base: u32 }
@group(0) @binding(0) var<storage, read> pieces: array<Piece>;
@group(0) @binding(1) var<storage, read> source: array<u32>;
@group(0) @binding(2) var<storage, read_write> index: array<u32>;
@compute @workgroup_size(${TPP}) fn copy(@builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  let p = pieces[g.x]; if (l * 3u >= p.count) { return; }
  for (var k = l * 3u; k < l * 3u + 3u; k++) { index[p.to + k] = source[p.from_ + k] + p.base; } }`;

function random(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

// The patches (8 x 4 quads with a little relief) and where each stands. Hidden ones stand beside the picture.
function scene(tris, share) {
  const rnd = random(7), drawn = Math.round(tris / TPP), total = Math.round(drawn / share);
  const verts = new ArrayBuffer(PATCHES * VPP * 32), vf = new Float32Array(verts), vu = new Uint32Array(verts), index = new Uint32Array(PATCHES * TPP);
  for (let p = 0; p < PATCHES; ++p) {
    for (let y = 0; y < 5; ++y) for (let x = 0; x < 9; ++x) {
      const o = (p * VPP + y * 9 + x) * 8;
      vf.set([x / 4 - 1, y / 2 - 1, rnd()], o); vu[o + 3] = 0x007f0000; vf.set([x / 8, y / 4], o + 4); vu[o + 6] = (0xff000000 | (rnd() * 0xffffff)) >>> 0;
    }
    for (let y = 0; y < 4; ++y) for (let x = 0; x < 8; ++x) {
      const a = y * 9 + x, t = p * TPP + (y * 8 + x) * 2;
      index[t] = a | ((a + 1) << 8) | ((a + 9) << 16); index[t + 1] = (a + 1) | ((a + 10) << 8) | ((a + 9) << 16);
    }
  }
  const at = [];
  for (let i = 0; i < total; ++i) { const on = i < drawn; at.push({ on, x: on ? rnd() * 1.9 - 0.95 : 3 + rnd(), y: rnd() * 1.9 - 0.95, z: 0.05 + 0.9 * rnd(), patchNo: Math.floor(rnd() * PATCHES), mat: i % MATERIALS }); }
  return { verts, index, at, drawn, total };
}
const SX = 0.02, SY = 0.035, SZ = 0.0001;
// Every patch with its vertices already moved, one after the other, as a merged chunk has them.
function placedOnes(s) {
  const vb = new ArrayBuffer(s.total * VPP * 32), f = new Float32Array(vb), u = new Uint32Array(vb), ib = new Uint32Array(s.total * TPP * 3);
  const from = new Float32Array(s.verts), fromU = new Uint32Array(s.verts);
  s.at.forEach((a, i) => {
    for (let v = 0; v < VPP; ++v) { const o = (i * VPP + v) * 8, q = (a.patchNo * VPP + v) * 8; f[o] = from[q] * SX + a.x; f[o + 1] = from[q + 1] * SY + a.y; f[o + 2] = from[q + 2] * SZ + a.z; for (let k = 3; k < 8; ++k) u[o + k] = fromU[q + k]; }
    for (let t = 0; t < TPP; ++t) { const x = s.index[a.patchNo * TPP + t]; ib.set([i * VPP + (x & 255), i * VPP + ((x >> 8) & 255), i * VPP + ((x >> 16) & 255)], (i * TPP + t) * 3); }
  });
  return { vb, ib };
}

export async function run({ device, queue = device.queue, context, format, log = () => {}, mark = async () => {}, seconds = 4, allowSoftware = false, adapterName = '', only = () => true, cases = CASES, sampleCounts = [1, 4] }) {
  const info = device.adapterInfo || {};
  const own = [info.vendor, info.architecture, info.description].filter(Boolean).join(' '), who = own || (adapterName && `${adapterName} (named by the host, not by the browser)`);
  const software = !!info.isFallbackAdapter || /swiftshader|llvmpipe|lavapipe|softpipe|microsoft basic|warp/i.test(who) || !who;
  log(`indirect-draws: adapter ${who || 'unnamed'}${software ? ' (software or unnamed: no times are reported)' : ''}`);
  if (software && !allowSoftware) return [{ test: 'indirect-draws', refused: 'software or unnamed adapter', adapter: who || 'unnamed' }];
  const S = GPUBufferUsage, V = GPUShaderStage, made = [], stamps = device.features.has('timestamp-query');
  const buffer = (data, usage) => { const b = device.createBuffer({ size: Math.max(16, typeof data === 'number' ? data : data.byteLength), usage: usage | S.COPY_DST }); if (typeof data !== 'number') queue.writeBuffer(b, 0, data); made.push(b); return b; };
  const texture = (d) => { const t = device.createTexture(d); made.push(t); return t; };
  const module = (code) => device.createShaderModule({ code });
  const layout = (visibility, types) => device.createBindGroupLayout({ entries: types.map((type, binding) => ({ binding, visibility, buffer: { type } })) });
  const group = (l, list) => device.createBindGroup({ layout: l, entries: list.map((b, binding) => ({ binding, resource: { buffer: b } })) });
  const matLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: V.FRAGMENT, texture: { viewDimension: '2d-array' } }, { binding: 1, visibility: V.FRAGMENT, sampler: {} }] });
  const smp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const texels = texture({ size: [64, 64, 250], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  // Every layer holds the same picture: a draw's material follows its number, so the pictures of the two ways could not be compared.
  { const r = random(3), one = new Uint8Array(64 * 64 * 4).map(() => 128 + Math.floor(r() * 128)), px = new Uint8Array(one.length * 250); for (let k = 0; k < 250; ++k) px.set(one, k * one.length); queue.writeTexture({ texture: texels }, px, { bytesPerRow: 256, rowsPerImage: 64 }, [64, 64, 250]); }
  const matGroup = (from, count) => device.createBindGroup({ layout: matLayout, entries: [{ binding: 0, resource: texels.createView({ dimension: '2d-array', baseArrayLayer: from, arrayLayerCount: count }) }, { binding: 1, resource: smp }] });
  const recLayout = layout(V.VERTEX, ['read-only-storage']), cmpLayout = layout(V.VERTEX, ['read-only-storage', 'read-only-storage']);
  const cullLayout = layout(V.COMPUTE, ['uniform', 'read-only-storage', 'storage', 'storage', 'storage', 'storage', 'read-only-storage']);
  const expLayout = layout(V.COMPUTE, ['read-only-storage', 'read-only-storage', 'read-only-storage', 'storage']);
  const recModule = module(RECORDED), cmpModule = module(COMPACTED), cullModule = module(COMPUTE), expModule = module(EXPAND);
  const compute = (l, m, entryPoint) => device.createComputePipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [l] }), compute: { module: m, entryPoint } });
  const steps = Object.fromEntries(['cull', 'top', 'place', 'argue'].map((n) => [n, compute(cullLayout, cullModule, n)])), expand = compute(expLayout, expModule, 'expand');
  const copyLayout = layout(V.COMPUTE, ['read-only-storage', 'read-only-storage', 'storage']), copy = compute(copyLayout, module(COPY), 'copy');
  const BUFFERS = [{ arrayStride: 32, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'snorm8x4' }, { shaderLocation: 2, offset: 16, format: 'float32x2' }, { shaderLocation: 3, offset: 24, format: 'unorm8x4' }] },
    { arrayStride: 4, stepMode: 'instance', attributes: [{ shaderLocation: 4, offset: 0, format: 'uint32' }] }];
  const pipeline = (l, m, buffers, samples) => device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [l, matLayout] }), vertex: { module: m, entryPoint: 'v', buffers },
    fragment: { module: m, entryPoint: 'f', targets: [{ format }] }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' }, multisample: { count: samples } });
  const NUMBERED = [BUFFERS[0], { ...BUFFERS[1], stepMode: 'vertex' }];
  const pipes = {}, targets = {};
  for (const samples of [1, 4]) {
    pipes[samples] = { recorded: pipeline(recLayout, recModule, BUFFERS, samples), compacted: pipeline(cmpLayout, cmpModule, [], samples), copied: pipeline(recLayout, recModule, NUMBERED, samples) };
    targets[samples] = { depth: texture({ size: [W, H], format: 'depth32float', sampleCount: samples, usage: GPUTextureUsage.RENDER_ATTACHMENT }).createView(),
      ms: samples > 1 ? texture({ size: [W, H], format, sampleCount: samples, usage: GPUTextureUsage.RENDER_ATTACHMENT }).createView() : null };
  }
  const shot = texture({ size: [W, H], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const kept = made.splice(0);
  const read = async (src, size, isTexture) => {
    const b = device.createBuffer({ size, usage: S.MAP_READ | S.COPY_DST }), e = device.createCommandEncoder();
    if (isTexture) e.copyTextureToBuffer({ texture: src }, { buffer: b, bytesPerRow: W * 4 }, [W, H]); else e.copyBufferToBuffer(src, 0, b, 0, size);
    queue.submit([e.finish()]); await b.mapAsync(GPUMapMode.READ); const out = new Uint32Array(b.getMappedRange().slice(0)); b.destroy(); return out;
  };

  // ---- the two ways: each gives before(encoder, writes) for compute and draw(pass)
  const ways = {
    nothing: () => ({ before() {}, draw() {} }),
    recorded(c, samples) {
      const s = scene(c.tris, c.share), { vb, ib } = placedOnes(s);
      // N draws, the visible ones spread evenly among them. A draw is an equal piece of its side's triangles, whatever N is.
      const on = Math.round(c.n * c.share), sides = [{ n: on, from: 0, tris: s.drawn * TPP }, { n: c.n - on, from: s.drawn * TPP, tris: (s.total - s.drawn) * TPP }], args = new Uint32Array(c.n * 5), seen = [0, 0];
      for (let k = 0; k < c.n; ++k) {
        const side = Math.floor((k + 1) * c.share) > Math.floor(k * c.share) && seen[0] < on ? 0 : seen[1] < sides[1].n ? 1 : 0, q = sides[side], j = seen[side]++;
        const a = Math.floor((j * q.tris) / q.n), b = Math.floor(((j + 1) * q.tris) / q.n);
        args.set([(b - a) * 3, side ? 0 : 1, (q.from + a) * 3, 0, 0], k * 5);
      }
      const groups = Math.ceil(c.n / PER_GROUP), mats = new Float32Array(groups * 16); for (let g = 0; g < groups; ++g) for (let k = 0; k < 4; ++k) mats[g * 16 + k * 5] = 1;
      const vbuf = buffer(new Uint8Array(vb), S.VERTEX), ibuf = buffer(ib, S.INDEX), ids = buffer(new Uint32Array(groups).map((_, k) => k), S.VERTEX), abuf = buffer(args, S.INDIRECT), bind = group(recLayout, [buffer(mats, S.STORAGE)]);
      const materials = Array.from({ length: MATERIALS }, (_, k) => matGroup(k, 1)), bundles = [], t = performance.now();
      for (let g = 0; g < groups; ++g) { // a bundle a chunk
        const e = device.createRenderBundleEncoder({ colorFormats: [format], depthStencilFormat: 'depth32float', sampleCount: samples });
        e.setPipeline(pipes[samples].recorded); e.setBindGroup(0, bind); e.setVertexBuffer(0, vbuf); e.setVertexBuffer(1, ids, g * 4, 4); e.setIndexBuffer(ibuf, 'uint32');
        for (let k = g * PER_GROUP; k < Math.min(c.n, (g + 1) * PER_GROUP); ++k) {
          if (!c.oneMaterial || k === g * PER_GROUP) e.setBindGroup(1, materials[c.oneMaterial ? 0 : k % MATERIALS]);
          if (c.direct) e.drawIndexed(args[k * 5], args[k * 5 + 1], args[k * 5 + 2], 0, 0); else e.drawIndexedIndirect(abuf, k * 20);
        }
        bundles.push(e.finish());
      }
      const recordOnceMs = +(performance.now() - t).toFixed(2);
      // The CPU's cull writes the arguments every frame, as the engine would.
      return { recordOnceMs, before() { if (!c.direct && !c.kept) queue.writeBuffer(abuf, 0, args); }, draw(p) { p.executeBundles(bundles); }, check: async () => (seen[0] === on ? null : `${seen[0]} visible draws, not ${on}`) };
    },
    compacted(c, samples) {
      const s = scene(c.tris, c.share), n = s.total, data = new ArrayBuffer(n * 64), f = new Float32Array(data), u = new Uint32Array(data), per = Math.ceil(MATERIALS / c.n);
      const bucketOf = (m) => Math.min(c.n - 1, Math.floor(m / per)), order = s.at.map((a, i) => i).sort((a, b) => bucketOf(s.at[a].mat) - bucketOf(s.at[b].mat) || a - b), starts = new Uint32Array(c.n + 1), want = new Uint32Array(c.n);
      order.forEach((i, k) => { const a = s.at[i], b = bucketOf(a.mat), o = k * 16; f.set([SX, 0, 0, a.x, 0, SY, 0, a.y, 0, 0, SZ, a.z], o); u[o + 12] = a.patchNo; u[o + 13] = b; u[o + 14] = a.mat - b * per; starts[b + 1] = k + 1; if (a.on) want[b] += TPP * 3; });
      for (let b = 1; b <= c.n; ++b) starts[b] = Math.max(starts[b], starts[b - 1]);
      const firsts = new Uint32Array(c.n); for (let b = 1; b < c.n; ++b) firsts[b] = firsts[b - 1] + want[b - 1];
      const view = new ArrayBuffer(112); new Float32Array(view).set([1, 0, 0, 1, -1, 0, 0, 1, 0, 1, 0, 1, 0, -1, 0, 1, 0, 0, 1, 0, 0, 0, -1, 1]); new Uint32Array(view).set([n, c.n], 24);
      const placed = buffer(new Uint8Array(data), S.STORAGE), verts = buffer(new Uint8Array(s.verts), S.STORAGE), tris = buffer(s.index, S.STORAGE), ubuf = buffer(new Uint8Array(view), S.UNIFORM), sums = buffer(n * 8, S.STORAGE), blocks = buffer(257 * 8, S.STORAGE), list = buffer(n * 8, S.STORAGE);
      const args = buffer(16 + c.n * 20, S.STORAGE | S.INDIRECT | S.COPY_SRC), index = buffer(n * TPP * 12, S.STORAGE | S.INDEX);
      const cullGroup = group(cullLayout, [ubuf, placed, sums, blocks, list, args, buffer(starts, S.STORAGE)]), expGroup = group(expLayout, [placed, list, tris, index]), bind = group(cmpLayout, [placed, verts]);
      const materials = Array.from({ length: c.n }, (_, b) => matGroup(Math.min(b * per, 249 - 1), Math.min(per, Math.max(1, 249 - b * per))));
      return {
        before(e, timestampWrites) {
          queue.writeBuffer(ubuf, 0, view);
          const p = e.beginComputePass(timestampWrites ? { timestampWrites } : {}), wide = Math.ceil(n / 256);
          p.setBindGroup(0, cullGroup); p.setPipeline(steps.cull); p.dispatchWorkgroups(wide); p.setPipeline(steps.top); p.dispatchWorkgroups(1);
          p.setPipeline(steps.place); p.dispatchWorkgroups(wide); p.setPipeline(steps.argue); p.dispatchWorkgroups(1);
          p.setPipeline(expand); p.setBindGroup(0, expGroup); p.dispatchWorkgroupsIndirect(args, 0); p.end();
        },
        draw(p) { p.setPipeline(pipes[samples].compacted); p.setBindGroup(0, bind); p.setIndexBuffer(index, 'uint32'); for (let b = 0; b < c.n; ++b) { p.setBindGroup(1, materials[b]); if (c.direct) p.drawIndexed(want[b], 1, firsts[b], 0, 0); else p.drawIndexedIndirect(args, 16 + b * 20); } },
        async check() { const a = await read(args, 16 + c.n * 20); if (a[0] !== s.drawn) return `${a[0]} patches seen, not ${s.drawn}`; let first = 0; for (let b = 0; b < c.n; ++b) { if (a[4 + b * 5] !== want[b] || a[6 + b * 5] !== first) return `bucket ${b}: ${a[4 + b * 5]} indices from ${a[6 + b * 5]}, not ${want[b]} from ${first}`; first += want[b]; } return null; },
      };
    },
    copied(c, samples) {
      const s = scene(c.tris, c.share), { vb, ib } = placedOnes(s), size = VPP * s.total;
      const groups = Math.ceil(s.total / PER_GROUP), mats = new Float32Array(groups * 16); for (let g = 0; g < groups; ++g) for (let k = 0; k < 4; ++k) mats[g * 16 + k * 5] = 1;
      const numbers = new Uint32Array(size).map((_, v) => Math.floor(v / VPP / PER_GROUP));
      const buckets = Array.from({ length: c.n }, () => []); s.at.forEach((a, i) => buckets[a.mat % c.n].push(i));
      const vbuf = buffer(new Uint8Array(vb), S.VERTEX), nbuf = buffer(numbers, S.VERTEX), source = buffer(ib, S.STORAGE), index = buffer(s.drawn * TPP * 12, S.STORAGE | S.INDEX), list = buffer(s.total * 16, S.STORAGE);
      const bind = group(recLayout, [buffer(mats, S.STORAGE)]), copyGroup = group(copyLayout, [list, source, index]);
      const materials = Array.from({ length: c.n }, (_, b) => matGroup(b, 1));
      const pieces = new Uint32Array(s.total * 4), counts = new Uint32Array(c.n), firsts = new Uint32Array(c.n); let seen = 0;
      return {
        before(e, timestampWrites) {
          // Who is visible is known already (the CPU's cull); where each goes is worked out in every frame, as the engine would.
          let to = 0; seen = 0;
          for (let b = 0; b < c.n; ++b) {
            firsts[b] = to;
            for (const i of buckets[b]) if (s.at[i].on) { const o = seen++ * 4; pieces[o] = i * TPP * 3; pieces[o + 1] = to; pieces[o + 2] = TPP * 3; to += TPP * 3; }
            counts[b] = to - firsts[b];
          }
          queue.writeBuffer(list, 0, pieces, 0, seen * 4);
          const p = e.beginComputePass(timestampWrites ? { timestampWrites } : {}); p.setPipeline(copy); p.setBindGroup(0, copyGroup); p.dispatchWorkgroups(seen); p.end();
        },
        draw(p) { p.setPipeline(pipes[samples].copied); p.setBindGroup(0, bind); p.setVertexBuffer(0, vbuf); p.setVertexBuffer(1, nbuf); p.setIndexBuffer(index, 'uint32'); for (let b = 0; b < c.n; ++b) if (counts[b]) { p.setBindGroup(1, materials[b]); p.drawIndexed(counts[b], 1, firsts[b], 0, 0); } },
        check: async () => (seen === s.drawn ? null : `${seen} patches copied, not ${s.drawn}`),
      };
    },
  };
  const pass = (e, samples, view, timestampWrites) => {
    const t = targets[samples];
    return e.beginRenderPass({ colorAttachments: [{ view: t.ms || view, ...(t.ms ? { resolveTarget: view } : {}), loadOp: 'clear', storeOp: t.ms ? 'discard' : 'store', clearValue: [0, 0, 0, 1] }],
      depthStencilAttachment: { view: t.depth, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' }, ...(timestampWrites ? { timestampWrites } : {}) });
  };
  const picture = async (way, samples) => { const e = device.createCommandEncoder(); way.before(e); const p = pass(e, samples, shot.createView()); way.draw(p); p.end(); queue.submit([e.finish()]); return read(shot, W * H * 4, true); };

  // ---- run
  const errors = [], onError = (e) => { if (errors.length < 5) errors.push(String(e.error.message).slice(0, 300)); };
  device.addEventListener('uncapturederror', onError);
  const rows = [], reference = {};
  const raf = () => new Promise((r) => self.requestAnimationFrame(r));
  const querySet = stamps && device.createQuerySet({ type: 'timestamp', count: 8 }), resolve = stamps && device.createBuffer({ size: 64, usage: S.QUERY_RESOLVE | S.COPY_SRC });
  try {
    if (context.canvas) { context.canvas.width = W; context.canvas.height = H; }
    context.configure({ device, format });
    for (const samples of sampleCounts) for (const c of cases) {
      const name = nameOf(c, samples);
      if (!only(name)) continue;
      const way = ways[c.way](c, samples), row = { test: 'indirect-draws', variant: name, n: c.n || 0, samples, share: c.share, tris: c.tris, adapter: who, software };
      // Right first: both ways of one scene must give the same picture, and compute's arguments must be the CPU's.
      if (way.check) {
        const px = await picture(way, samples), key = `${c.tris} ${c.share} ${samples}`, bad = await way.check();
        const other = reference[`${c.tris} 1 ${samples}`]; let differ = 0, painted = 0;
        for (const x of px) if ((x & 0xffffff) !== 0) ++painted;
        if (other) for (let k = 0; k < px.length; ++k) if (px[k] !== other.px[k]) ++differ;
        if (!other) reference[key] = { px, name };
        Object.assign(row, { painted: +(painted / px.length).toFixed(3), comparedWith: other && other.name, differ: other && +(differ / px.length).toFixed(5), wrong: bad || (painted < px.length / 10 ? 'almost nothing was painted' : other && differ > px.length / 200 ? 'the pictures differ' : null) });
      }
      const cpu = [], done = [], gpu = [], comp = [], render = [], reads = []; let frames = 0;
      for (let k = 0; k < 10; ++k) await raf(); // the picture's own work is over
      await queue.onSubmittedWorkDone();
      await mark(name, true);
      for (const end = performance.now() + seconds * 1000; performance.now() < end; ++frames) {
        await raf();
        const t = performance.now(), e = device.createCommandEncoder(), timed = stamps && frames % 8 === 0, w = (a) => (timed ? { querySet, beginningOfPassWriteIndex: a, endOfPassWriteIndex: a + 1 } : undefined);
        if (timed) e.beginComputePass({ timestampWrites: w(0) }).end();
        way.before(e, w(2));
        const p = pass(e, samples, context.getCurrentTexture().createView(), w(4)); way.draw(p); p.end();
        let back = null;
        if (timed) { e.beginComputePass({ timestampWrites: w(6) }).end(); e.resolveQuerySet(querySet, 0, 8, resolve, 0); back = device.createBuffer({ size: 64, usage: S.COPY_DST | S.MAP_READ }); e.copyBufferToBuffer(resolve, 0, back, 0, 64); }
        queue.submit([e.finish()]); cpu.push(performance.now() - t);
        if (back) reads.push(back.mapAsync(GPUMapMode.READ).then(() => { const a = new BigUint64Array(back.getMappedRange()), d = (x, y) => Number(a[y] - a[x]) / 1e6; gpu.push(d(1, 6)); if (c.way === 'compacted' || c.way === 'copied') comp.push(d(2, 3)); render.push(d(4, 5)); back.destroy(); }, () => {}));
        if (frames % 4 === 0) { await queue.onSubmittedWorkDone(); done.push(performance.now() - t); }
      }
      await Promise.all(reads);
      await mark(name, false);
      Object.assign(row, { frames, ...(way.recordOnceMs !== undefined && !software ? { recordOnceMs: way.recordOnceMs } : {}) });
      if (!software && !row.wrong) Object.assign(row, { cpuEncodeMs: mid(cpu), cpuEncodeP95: p95(cpu), submitToDoneMs: mid(done), gpuMs: mid(gpu), computeMs: mid(comp), renderMs: mid(render) });
      rows.push(row); log(JSON.stringify(row));
      for (const b of made.splice(0)) b.destroy();
    }
  } finally {
    device.removeEventListener('uncapturederror', onError);
    for (const x of kept) x.destroy();
    if (querySet) { querySet.destroy(); resolve.destroy(); }
  }
  if (errors.length) rows.push({ test: 'indirect-draws', errors });
  return rows;
}
