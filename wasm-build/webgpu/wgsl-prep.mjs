// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-247 (WG5): turn one PREPROCESSED GLSL ES shader (as WebGL compiles it, after `glslang -E`)
// into Vulkan GLSL that glslang -> SPIR-V -> naga -> WGSL accepts, with the bind group layout of
// the WG5 <-> WG6 contract, and describe that layout (the `.reflect` sidecar's input).
//
// What WebGL GLSL has that WGSL (or naga's SPIR-V reader) does not, and what this does about it:
//   - loose `uniform`s: WGSL has none. Each stage's loose uniforms become ONE std140 block,
//     group 0, binding 0 (vertex) / 1 (fragment), members in declaration order. OT3-1029 (round 7):
//     but for SHARED_BLOCKS (the per-draw matrices, the light list), each a block of its own at a
//     binding both stages share, in a fixed layout; round 12: and the frame uniforms (FRAME_BLOCK: the
//     sun, fog, projection, view and shadow matrices...) in one block at binding 4 with one layout for
//     every program, so a material block holds only its material's values. Types whose std140
//     and WGSL-uniform layouts differ are widened so the two agree byte for byte: mat2 -> vec4
//     (uses read mat2(v.xy, v.zw)), float/int/vec2/vec3 arrays -> vec4/ivec4 arrays (uses read
//     .x/.xy/.xyz). Offsets are then the WGSL ones (layoutBlock below = scene_logic's layoutBlock).
//   - combined `sampler2D` uniforms: naga's SPIR-V reader rejects OpTypeSampledImage variables
//     ("invalid id"). Each becomes a texture + a sampler (group 1 for the fragment stage, group 2
//     for the vertex stage; bindings 2i and 2i+1 in declaration order) and every use becomes
//     `sampler2D(tex, smp)`; a user function taking a sampler takes the pair instead.
//   - matrix varyings: WGSL inter-stage values are scalars/vectors only. `out mat3 m` becomes
//     three vec3 column varyings, copied after (vertex) / before (fragment) the original main.
//   - varying locations: WGSL matches stages by @location, not by name. Locations come from the
//     caller (pairLocations: the program's fragment inputs, sorted), so the two separately baked
//     modules of a program agree; a vertex output no paired fragment reads stays a private.
//   - vertex inputs: OSG aliasing names get fixed locations (VERTEX_INPUTS); generic attributes
//     keep the index the engine binds them to (GENERIC_ATTRIBUTES).
//   - depth textures read through sampler2D (soft particles, refraction depth, precipitation
//     occlusion): WebGPU binds a depth format to a float texture only as unfilterable-float with a
//     non-filtering sampler (DEPTH_AS_FLOAT).
//   - clip space written straight from a vertex input (the omwfx passes: gl_Position =
//     vec4(_omw_Vertex.xy, 0, 1), no projection matrix): the WG6 bridge flips clip y for a
//     render-texture pass through the projection uniforms (wg_conventions.hpp), which these never
//     read. With `clipFlip` the stage gets one more uniform, CLIP_FLIP_UNIFORM, LAST in its block
//     (no other offset moves), and main() is wrapped: `if (omw_wgFlipY != 0.0) gl_Position.y =
//     -gl_Position.y;` after the original. The bridge sets 1 for a texture pass and 0 (also what
//     a missing value packs) for the canvas (OT3-252, WG10).

export const UNIFORM_GROUP = 0;
export const UNIFORM_BINDING = { vert: 0, frag: 1, comp: 0 };
// OT3-1029 (round 7): the uniforms whose bytes change at another rate than the rest, each set in a
// block of its own at one group 0 binding shared by the vertex and fragment stages (one ring slice a
// draw for both: the WG6 scene merges a binding both modules declare, visible to both). In one block
// per stage, every draw copied and uploaded the whole block for the matrices that change per draw
// (objects: 2592 + 2368 bytes a draw, LightBuffer[32] 2 KiB of each), ~7 MiB a frame at 1477 draws;
// now the matrices are 176 bytes a draw, the light list is written once per light list, and the
// rest (material, fog, sun) when it changes. The layout is fixed (members in this order, every
// member declared whenever the stage declares one of them, an array only last) so both stages
// agree byte for byte; a stage declaring one with another type keeps it in its own block.
export const SHARED_BLOCKS = [
  { binding: 2, name: 'OmwDrawUniforms', members: [['osg_ModelViewMatrix', 'mat4'], ['osg_ModelViewProjectionMatrix', 'mat4'], ['osg_NormalMatrix', 'mat3']] },
  { binding: 3, name: 'OmwLightUniforms', members: [['PointLightCount', 'int'], ['LightBuffer', 'mat4', 'array']] },
];
export const SHARED_STAGES = new Set(['vert', 'frag']);
// OT3-1029 (round 12): the uniforms that are the same for every draw of a camera pass and move with the
// frame (the sun, fog, projection, view and shadow matrices, the clip plane, the screen, near/far and the
// rest renderingmanager/shadow/sky/groundcover set at the root or the camera), in ONE block of their own at
// group 0 binding 4, shared by both stages, in this fixed layout for every program. In the stage blocks
// they made every material block move every frame (round 11: a kept draw's material blocks repacked and a
// new slice each frame); now a material block holds only what its material sets and stays byte-identical
// between frames, and the frame's values are one slice per pass for every draw that answers them alike.
// A member the stage does not declare (or declares with another type, which then stays in its own block) is
// a pad of the same type (FRAME_PAD + name): never reflected, so never asked or written; the offsets of the
// others are the same in every module. The matrices first, then the vec4s, so the layout has no holes.
// FULL: 512 of 512 bytes. A 129th float makes every pass's slice 768 (offsets go in steps of 256). A value that one
// object may set for itself does not belong here anyway: docs/webgpu-engine/limits.md.
export const FRAME_BLOCK = {
  binding: 4, name: 'OmwFrameUniforms', members: [
    ['projectionMatrix', 'mat4'], ['osg_ViewMatrix', 'mat4'], ['osg_ViewMatrixInverse', 'mat4'],
    ['shadowSpaceMatrix0', 'mat4'], ['shadowSpaceMatrix1', 'mat4'],
    ['sun_position', 'vec4'], ['sun_diffuse', 'vec4'], ['sun_ambient', 'vec4'], ['sun_specular', 'vec4'],
    ['osg_Fog_color', 'vec4'], ['clipPlane', 'vec4'],
    ['gridSize', 'vec3'], ['clusterFar', 'float'], ['playerPos', 'vec3'], ['near', 'float'],
    ['screenRes', 'vec2'], ['far', 'float'], ['skyBlendingStart', 'float'],
    ['osg_Fog_start', 'float'], ['osg_Fog_end', 'float'], ['osg_Fog_scale', 'float'], ['osg_Fog_density', 'float'],
    ['maximumShadowMapDistance', 'float'], ['shadowFadeStart', 'float'], ['osg_SimulationTime', 'float'],
    ['windSpeed', 'float'], ['rainIntensity', 'float'],
    // OT3-1065 SW2 (r3): shadow PCF taps and texel size (shadow.cpp, on the shadowed scene): frame
    // uniforms, not defines, so they add no WebGPU permutation. 500 -> 508 bytes, still one 512 block.
    ['shadowPcfTaps', 'float'], ['shadowMapTexel', 'float'],
    // OT3-1178: the lamp shadows' look-up in a room (shadow.cpp). The last free 4 of the 512 bytes: one more
    // member makes two slices of it.
    ['shadowLampBias', 'float'],
  ],
};
export const FRAME_PAD = 'omw_framePad_';
// The frame block of a stage whose uniforms are `members` ([{ name, type, arrayCount }], `type` as the block
// declares it: a widened member is never a frame member): null when it declares none of FRAME_BLOCK's,
// else { taken: the names that leave the stage's block, list: FRAME_BLOCK's members in order as
// { name, type, pad, offset }, size }. The bake (prepareForWgsl) and the bench's reflections
// (tools/osg-bench/frame-reflect.mjs) both split by it.
export function frameBlockOf(members) {
  const byName = new Map(members.map((m) => [m.name, m]));
  const ok = (name, type) => { const m = byName.get(name); return !!m && m.type === type && !m.arrayCount; };
  if (!FRAME_BLOCK.members.some(([n, t]) => ok(n, t))) return null;
  const list = FRAME_BLOCK.members.map(([name, type]) => ({ name, type, pad: !ok(name, type) }));
  const l = layoutBlock(list.map((m) => ({ type: m.type, arrayCount: 0 })));
  list.forEach((m, k) => { m.offset = l.offsets[k]; });
  return { taken: new Set(list.filter((m) => !m.pad).map((m) => m.name)), list, size: l.size };
}
export const TEXTURE_GROUP = { frag: 1, vert: 2, comp: 1 };

// osg::State compact vertex attribute aliasing is NOT what the WebGPU path uses: locations here
// are the WGSL @location of each input, and `slot` names the OSG array it reads (scene_logic
// VertexSlot). maxVertexAttributes is 16, so 0..15.
export const VERTEX_INPUTS = {
  osg_Vertex: [0, 'position'], osg_Normal: [1, 'normal'], osg_Color: [2, 'color'], osg_SecondaryColor: [3, 'secondarycolor'],
  osg_FogCoord: [4, 'fogcoord'],
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`osg_MultiTexCoord${i}`, [8 + i, `texcoord${i}`]])),
};
// Generic attributes bound by name (osg::Program::addBindAttribLocation): location = the index.
export const GENERIC_ATTRIBUTES = { aOffset: 6, aRotation: 7, _omw_Vertex: 0 }; // groundcover.cpp:367, fx/pass.cpp:395
export const DEPTH_AS_FLOAT = new Set(['opaqueDepthTex', 'refractionDepthMap', 'orthoDepthMap', 'omw_SamplerDepth']);
export const CLIP_FLIP_UNIFORM = 'omw_wgFlipY';
// The modules that write clip space without a projection matrix: every omwfx vertex stage.
export const needsClipFlip = (entry) => entry.stage === 'vert' && /^omwfx\//.test(entry.template || '');

const SAMPLER_TYPES = {
  sampler2D: ['texture2D', 'sampler', '2d', 'float'],
  sampler2DShadow: ['texture2D', 'samplerShadow', '2d', 'depth'],
  sampler2DArray: ['texture2DArray', 'sampler', '2darray', 'float'],
  sampler2DArrayShadow: ['texture2DArray', 'samplerShadow', '2darray', 'depth'],
  samplerCube: ['textureCube', 'sampler', 'cube', 'float'],
  samplerCubeShadow: ['textureCube', 'samplerShadow', 'cube', 'depth'],
  sampler3D: ['texture3D', 'sampler', '3d', 'float'],
  usampler2D: ['utexture2D', 'sampler', '2d', 'uint'],
  isampler2D: ['itexture2D', 'sampler', '2d', 'sint'],
};
export const isSamplerType = (t) => Object.hasOwn(SAMPLER_TYPES, t);

// ---- WGSL uniform address space layout (mirrors scene_logic.cpp uniformLayout/layoutBlock) ----
const LAYOUT = {
  float: [4, 4], int: [4, 4], uint: [4, 4], bool: [4, 4], vec2: [8, 8], ivec2: [8, 8], uvec2: [8, 8], bvec2: [8, 8],
  vec3: [16, 12], ivec3: [16, 12], uvec3: [16, 12], bvec3: [16, 12], vec4: [16, 16], ivec4: [16, 16], uvec4: [16, 16], bvec4: [16, 16],
  mat3: [16, 48], mat4: [16, 64],
};
export const roundUp = (n, a) => Math.ceil(n / a) * a;
export function uniformLayout(type) {
  const l = LAYOUT[type];
  if (!l) throw new Error(`no WGSL uniform layout for ${type}`);
  return { align: l[0], size: l[1] };
}
// Array element stride in the uniform address space: a multiple of 16.
export const uniformArrayStride = (type) => roundUp(uniformLayout(type).size, 16);
// members: [{type, arrayCount}] in declaration order -> { offsets, size } (size >= 16, x16).
export function layoutBlock(members) {
  let off = 0, align = 16;
  const offsets = [];
  for (const m of members) {
    const { align: a, size } = uniformLayout(m.type);
    const ea = m.arrayCount ? roundUp(a, 16) : a;
    off = roundUp(off, ea);
    offsets.push(off);
    off += m.arrayCount ? uniformArrayStride(m.type) * m.arrayCount : size;
    align = Math.max(align, ea);
  }
  return { offsets, size: Math.max(16, roundUp(off, align)) };
}

// ---- top-level structure --------------------------------------------------------------------
// Splits preprocessed GLSL into top-level items: directives (#...), declarations (to ';' at
// depth 0, struct bodies included) and function definitions (header + braced body).
export function splitTopLevel(src) {
  const items = [];
  let i = 0, start = 0;
  const n = src.length;
  const push = (kind, s, e, extra = {}) => { const text = src.slice(s, e); if (text.trim()) items.push({ kind, text, ...extra }); };
  while (i < n) {
    const c = src[i];
    if (c === '#' && src.slice(start, i).trim() === '') {
      const e = src.indexOf('\n', i);
      const end = e < 0 ? n : e + 1;
      push('directive', start, end);
      i = start = end;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === ';') { push('decl', start, i + 1); i = start = i + 1; continue; }
    if (c === '{') {
      const head = src.slice(start, i);
      const close = matchBrace(src, i);
      if (/\)\s*$/.test(head)) { // function definition
        const m = /([A-Za-z_]\w*)\s*\(([\s\S]*)\)\s*$/.exec(head);
        push('func', start, close + 1, { name: m ? m[1] : null, head, params: m ? m[2] : '', body: src.slice(i + 1, close), bodyStart: i + 1 - start });
        i = start = close + 1;
        continue;
      }
      i = close + 1; // struct / block body: continue to its ';'
      continue;
    }
    i++;
  }
  if (src.slice(start).trim()) push('decl', start, n);
  return items;
}

function matchBrace(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '/' && s[i + 1] === '/') { i = s.indexOf('\n', i); if (i < 0) break; continue; }
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return i;
  }
  throw new Error('unbalanced braces');
}

const QUALS = new Set(['centroid', 'flat', 'smooth', 'noperspective', 'invariant', 'highp', 'mediump', 'lowp', 'const']);
const PRECISIONS = new Set(['highp', 'mediump', 'lowp']);

// `[layout(...)] [quals] (in|out|uniform) [precision] type name[N], name2;` -> parsed, or null.
export function parseDecl(text) {
  const t = text.trim().replace(/;\s*$/, '').trim();
  let rest = t, layout = null;
  const lm = /^layout\s*\(([^)]*)\)\s*/.exec(rest);
  if (lm) { layout = lm[1].trim(); rest = rest.slice(lm[0].length); }
  const words = rest.split(/\s+/);
  const quals = [];
  let k = 0;
  while (k < words.length && QUALS.has(words[k])) quals.push(words[k++]);
  const storage = words[k];
  if (storage !== 'in' && storage !== 'out' && storage !== 'uniform') return null;
  k++;
  let precision = null;
  if (PRECISIONS.has(words[k])) precision = words[k++];
  const type = words[k++];
  if (!type || /[{(]/.test(type)) return null; // uniform block / struct: not a plain declaration
  const declText = words.slice(k).join(' ');
  if (/[{}=(]/.test(declText)) return { layout, quals, storage, precision, type, declarators: null, unsupported: declText };
  const declarators = declText.split(',').map((d) => {
    const m = /^\s*([A-Za-z_]\w*)\s*(?:\[\s*(\d+)\s*\])?\s*$/.exec(d);
    if (!m) throw new Error(`cannot parse declarator "${d}" in "${t}"`);
    return { name: m[1], arrayCount: m[2] ? Number(m[2]) : 0 };
  });
  return { layout, quals, storage, precision, type, declarators };
}

// ---- identifier rewriting inside code -------------------------------------------------------
const isWord = (c) => /[A-Za-z0-9_]/.test(c);
// Every occurrence of identifier `name` (whole word, not a member access after '.') in s.
function* wordOccurrences(s, name) {
  let i = 0;
  while ((i = s.indexOf(name, i)) >= 0) {
    const before = i > 0 ? s[i - 1] : '';
    const after = s[i + name.length] || '';
    if (!isWord(before) && !isWord(after) && before !== '.') yield i;
    i += name.length;
  }
}
const prevSig = (s, i) => { let j = i - 1; while (j >= 0 && /\s/.test(s[j])) j--; return j; };
const nextSig = (s, i) => { let j = i; while (j < s.length && /\s/.test(s[j])) j++; return j; };

// If the occurrence at [i, i+len) is a whole call argument, the callee name and argument index.
function callArgumentOf(s, i, len) {
  const p = prevSig(s, i), q = nextSig(s, i + len);
  if (p < 0 || (s[p] !== '(' && s[p] !== ',') || (s[q] !== ',' && s[q] !== ')')) return null;
  let depth = 0, commas = 0, j = i - 1;
  for (; j >= 0; j--) {
    const c = s[j];
    if (c === ')' || c === ']') depth++;
    else if (c === '(' || c === '[') { if (depth === 0) break; depth--; }
    else if (c === ',' && depth === 0) commas++;
  }
  if (j < 0 || s[j] !== '(') return null;
  const m = /([A-Za-z_]\w*)\s*$/.exec(s.slice(0, j));
  return m ? { callee: m[1], index: commas } : null;
}

// Applies [start, end, text] replacements (non-overlapping) to s.
function applyEdits(s, edits) {
  edits.sort((a, b) => b[0] - a[0]);
  for (const [a, b, t] of edits) s = s.slice(0, a) + t + s.slice(b);
  return s;
}

// Splits a parameter list at depth-0 commas.
function splitParams(params) {
  const out = [];
  let depth = 0, cur = '';
  for (const c of params) {
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function parseParam(p) {
  const m = /^\s*((?:(?:in|out|inout|const|highp|mediump|lowp)\s+)*)([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*$/.exec(p);
  return m ? { quals: m[1], type: m[2], name: m[3], array: m[4] || '' } : null;
}

// ---- functions taking samplers -----------------------------------------------------------------
// naga's SPIR-V reader cannot tell a depth texture or a comparison sampler that arrives as a
// function PARAMETER (it infers both from how a global is used), so `textureProj(s, c)` inside
// `omw_shadow2DProj(sampler2DShadow s, vec4 c)` fails to type. Every function with sampler
// parameters is therefore specialised per call: a copy with the sampler parameters removed and
// the global sampler named in the call substituted, placed right after the later of the
// original function and that sampler's declaration (so both are declared before the copy and the
// copy before its caller, which uses the sampler). Calls through another sampler function's
// parameter resolve when that function is specialised. Originals no call needs any more go.
export function specializeSamplerFunctions(items) {
  const parse = (it) => splitParams(it.params).map(parseParam);
  const funcs = new Map();
  items.forEach((it, idx) => {
    if (it.kind !== 'func') return;
    const ps = parse(it);
    const sIdx = ps.map((p, k) => (p && isSamplerType(p.type) ? k : -1)).filter((k) => k >= 0);
    if (sIdx.length) funcs.set(it.name, { it, idx, ps, sIdx });
  });
  if (!funcs.size) return items;
  const samplerDeclAt = new Map();
  items.forEach((it, idx) => {
    if (it.kind !== 'decl') return;
    const d = parseDecl(it.text);
    if (d && d.storage === 'uniform' && isSamplerType(d.type) && d.declarators) for (const x of d.declarators) samplerDeclAt.set(x.name, idx);
  });
  const clones = new Map(); // cloneName -> { at, text, order }
  let order = 0;
  // Rewrites calls to sampler functions in `code` whose sampler args are global samplers.
  const rewriteCalls = (code) => {
    const edits = [];
    for (const [fname, f] of funcs) {
      const re = new RegExp(`\\b${fname}\\s*\\(`, 'g');
      for (let m; (m = re.exec(code));) {
        if (m.index > 0 && code[m.index - 1] === '.') continue;
        const open = m.index + m[0].length - 1;
        let depth = 0, k = open;
        for (; k < code.length; k++) { if (code[k] === '(') depth++; else if (code[k] === ')' && --depth === 0) break; }
        const args = splitParams(code.slice(open + 1, k));
        const names = f.sIdx.map((i) => (args[i] || '').trim());
        if (!names.every((n) => samplerDeclAt.has(n))) continue; // a parameter: resolved in the caller's copy
        const cname = `${fname}__${names.join('__')}`;
        specialize(f, names, cname);
        const rest = args.filter((_, i) => !f.sIdx.includes(i)).map((a) => a.trim());
        edits.push([m.index, k + 1, `${cname}(${rest.join(', ')})`]);
      }
    }
    return applyEdits(code, edits);
  };
  const specialize = (f, names, cname) => {
    if (clones.has(cname)) return;
    clones.set(cname, null);
    let body = f.it.body;
    const edits = [];
    f.sIdx.forEach((pi, j) => { for (const i of wordOccurrences(body, f.ps[pi].name)) edits.push([i, i + f.ps[pi].name.length, names[j]]); });
    body = rewriteCalls(applyEdits(body, edits));
    const params = splitParams(f.it.params).filter((_, i) => !f.sIdx.includes(i)).join(',');
    const head = f.it.head.replace(new RegExp(`\\b${f.it.name}\\s*\\([\\s\\S]*\\)\\s*$`), `${cname}(${params})`);
    const at = Math.max(f.idx, ...names.map((n) => samplerDeclAt.get(n)));
    clones.set(cname, { at, name: cname, head, params, body, text: `${head}{${body}}\n`, order: order++ });
  };
  const out = items.map((it) => {
    if (it.kind !== 'func' || funcs.has(it.name)) return it;
    const body = rewriteCalls(it.body);
    return body === it.body ? it : { ...it, body, text: `${it.head}{${body}}` };
  });
  const result = [];
  out.forEach((it, idx) => {
    if (!(it.kind === 'func' && funcs.has(it.name))) result.push(it);
    // callees were specialised (and numbered) before their callers
    for (const c of [...clones.values()].filter((c) => c.at === idx).sort((a, b) => a.order - b.order)) {
      // The pieces as they are, never read back from the text: a body with `if (...) {` was cut off at that brace.
      result.push({ kind: 'func', text: c.text, name: c.name, head: c.head, params: c.params, body: c.body });
    }
  });
  return result;
}

// ---- the transform ----------------------------------------------------------------------------
// stage: 'vert' | 'frag'. locations: Map(varyingName -> location) for the inter-stage variables
// (matrix columns named <m>_c0.. ; see varyingNames), or null to number them in sorted order.
// Returns { glsl, meta } where meta has the uniform block, textures, samplers, inputs, varyings.
// Words GLSL ES 3.10 (the Vulkan GLSL glslang compiles; wgsl-bake prepForGlslang) reserves that
// an ES 3.00 shader may use as names (bloomlinear.omwfx: `vec3 sample = ...`).
export const ES310_RESERVED = ['sample', 'buffer', 'shared', 'coherent', 'volatile', 'restrict', 'readonly', 'writeonly',
  'patch', 'resource', 'subroutine', 'atomic_uint'];
export function renameEs310Reserved(src) {
  const edits = [];
  for (const w of ES310_RESERVED) for (const i of wordOccurrences(src, w)) edits.push([i, i + w.length, `omw_es310_${w}`]);
  return edits.length ? applyEdits(src, edits) : src;
}

export function prepareForWgsl(pre, stage, locations = null, { clipFlip = false } = {}) {
  const items = specializeSamplerFunctions(splitTopLevel(renameEs310Reserved(pre)));
  const uniforms = []; // { name, type, arrayCount, glslType, precision, access }
  const samplers = []; // { name, type }
  const varyings = []; // { name, type, quals, item, cols }
  const inputs = [];
  const funcs = new Map(); // name -> sampler param indexes
  let blockAt = -1;
  const out = items.map((it) => ({ ...it, emit: it.text }));
  const varStorage = stage === 'vert' ? 'out' : 'in';

  for (let idx = 0; idx < out.length; idx++) {
    const it = out[idx];
    if (it.kind === 'func') {
      const ps = splitParams(it.params).map(parseParam);
      const sIdx = ps.map((p, k) => (p && isSamplerType(p.type) ? k : -1)).filter((k) => k >= 0);
      if (sIdx.length) funcs.set(it.name, { indexes: sIdx, params: ps });
      continue;
    }
    if (it.kind !== 'decl') continue;
    if (/^\s*uniform\s+[A-Za-z_]\w*\s*\{/.test(it.text) || /^\s*layout\s*\([^)]*\)\s*uniform\s+[A-Za-z_]\w*\s*\{/.test(it.text)) {
      throw new Error(`uniform blocks are not handled yet: ${it.text.trim().slice(0, 80)}`);
    }
    const d = parseDecl(it.text);
    if (!d) continue;
    if (d.declarators === null) throw new Error(`unsupported declaration: ${it.text.trim()}`);
    if (d.storage === 'uniform') {
      if (isSamplerType(d.type)) for (const x of d.declarators) samplers.push({ name: x.name, type: d.type, arrayCount: x.arrayCount });
      else {
        for (const x of d.declarators) uniforms.push({ name: x.name, glslType: d.type, arrayCount: x.arrayCount, precision: d.precision });
        if (blockAt < 0) blockAt = idx;
      }
      it.emit = '';
      it.uniformSlot = true;
    } else if (d.storage === varStorage && !(stage === 'frag' && d.storage === 'out')) {
      for (const x of d.declarators) {
        if (x.arrayCount) throw new Error(`array varying ${x.name} is not handled`);
        const cols = /^mat(\d)$/.exec(d.type);
        varyings.push({ name: x.name, type: d.type, quals: d.quals.filter((q) => !PRECISIONS.has(q) && q !== 'invariant'), precision: d.precision, idx, cols: cols ? Number(cols[1]) : 0 });
      }
    } else if (stage === 'vert' && d.storage === 'in') {
      for (const x of d.declarators) {
        const fixed = VERTEX_INPUTS[x.name];
        const loc = fixed ? fixed[0] : GENERIC_ATTRIBUTES[x.name];
        if (loc === undefined) throw new Error(`vertex input ${x.name} has no location (VERTEX_INPUTS/GENERIC_ATTRIBUTES)`);
        inputs.push({ location: loc, slot: fixed ? fixed[1] : `attrib${loc}`, name: x.name, type: d.type });
      }
      it.emit = d.declarators.map((x) => {
        const fixed = VERTEX_INPUTS[x.name];
        return `layout(location = ${fixed ? fixed[0] : GENERIC_ATTRIBUTES[x.name]}) in ${d.precision ? d.precision + ' ' : ''}${d.type} ${x.name};\n`;
      }).join('');
    }
  }

  if (clipFlip) {
    if (stage !== 'vert') throw new Error('clipFlip is a vertex stage option');
    if (uniforms.some((u) => u.name === CLIP_FLIP_UNIFORM)) throw new Error(`${CLIP_FLIP_UNIFORM} is already declared`);
    uniforms.push({ name: CLIP_FLIP_UNIFORM, glslType: 'float', arrayCount: 0, precision: 'highp' });
  }

  // Uniform block members, widened where std140 and WGSL disagree.
  const members = uniforms.map((u) => {
    if (u.glslType === 'mat2') {
      if (u.arrayCount) throw new Error(`mat2 array ${u.name} is not handled`);
      return { ...u, type: 'vec4', reflectType: 'vec4', blockName: `omw_m2_${u.name}`, blockType: 'vec4', use: (n) => `mat2(${n}.xy, ${n}.zw)` };
    }
    if (u.arrayCount && /^(float|int|uint|bool|vec2|vec3|ivec2|ivec3)$/.test(u.glslType)) {
      const wide = /^(int|ivec2|ivec3)$/.test(u.glslType) ? 'ivec4' : /^(uint)$/.test(u.glslType) ? 'uvec4' : u.glslType === 'bool' ? 'ivec4' : 'vec4';
      const swz = { float: '.x', int: '.x', uint: '.x', bool: '.x', vec2: '.xy', ivec2: '.xy', vec3: '.xyz', ivec3: '.xyz' }[u.glslType];
      return { ...u, type: u.glslType, reflectType: u.glslType, blockName: u.name, blockType: wide, indexSwizzle: swz };
    }
    if (!LAYOUT[u.glslType]) throw new Error(`uniform ${u.name} of type ${u.glslType} has no WGSL uniform layout`);
    return { ...u, type: u.glslType, reflectType: u.glslType, blockName: u.name, blockType: u.glslType };
  });
  // OT3-1029 (round 7): the shared sets out of the stage's own block, each in its fixed layout.
  const shared = [];
  if (SHARED_STAGES.has(stage)) {
    for (const sb of SHARED_BLOCKS) {
      const mine = sb.members.map(([name, type, array]) => {
        const m = members.find((x) => x.name === name);
        const ok = m && m.blockType === type && m.type === type && (array ? m.arrayCount > 0 : !m.arrayCount);
        return { name, type, array, m, ok };
      });
      if (!mine.some((x) => x.m) || mine.some((x) => x.m && !x.ok)) continue; // none, or not in this shape
      const arrayMissing = mine.some((x) => x.array && !x.m);
      const list = mine.filter((x) => !(x.array && !x.m)).map((x) => ({ ...(x.m || { name: x.name, glslType: x.type, arrayCount: 0,
        type: x.type, reflectType: x.type, blockName: x.name, blockType: x.type }), precision: 'highp' })); // one text in both stages
      if (arrayMissing && list.length === 0) continue;
      for (const x of mine) if (x.m) members.splice(members.indexOf(x.m), 1); // the originals (list holds copies)
      const l = layoutBlock(list.map((m) => ({ type: m.blockType, arrayCount: m.arrayCount })));
      list.forEach((m, k) => { m.offset = l.offsets[k]; });
      shared.push({ binding: sb.binding, name: sb.name, size: l.size, members: list });
    }
    // OT3-1029 (round 12): the frame uniforms (FRAME_BLOCK), every member at its fixed offset.
    const frame = frameBlockOf(members.filter((m) => m.blockType === m.type && m.blockName === m.name)
      .map((m) => ({ name: m.name, type: m.type, arrayCount: m.arrayCount })));
    if (frame) {
      const list = frame.list.map((f) => {
        if (f.pad) return { name: FRAME_PAD + f.name, glslType: f.type, arrayCount: 0, type: f.type, reflectType: f.type,
          blockName: FRAME_PAD + f.name, blockType: f.type, precision: 'highp', offset: f.offset, pad: true };
        const m = members.find((x) => x.name === f.name);
        members.splice(members.indexOf(m), 1);
        return { ...m, precision: 'highp', offset: f.offset };
      });
      shared.push({ binding: FRAME_BLOCK.binding, name: FRAME_BLOCK.name, size: frame.size, members: list });
    }
  }
  const layout = layoutBlock(members.map((m) => ({ type: m.blockType === 'ivec4' || m.blockType === 'uvec4' ? 'vec4' : m.blockType, arrayCount: m.arrayCount })));
  members.forEach((m, k) => { m.offset = layout.offsets[k]; });

  // Locations of the inter-stage variables.
  const names = varyingNames(varyings);
  const locs = locations || new Map([...names].sort().map((n, k) => [n, k]));
  const tg = TEXTURE_GROUP[stage];
  const textureDecl = samplers.map((s, k) => {
    if (s.arrayCount) throw new Error(`sampler array ${s.name} is not handled`);
    const [tex, smp, dim, sample] = SAMPLER_TYPES[s.type];
    s.binding = 2 * k;
    s.dim = dim;
    s.sample = DEPTH_AS_FLOAT.has(s.name) && sample === 'float' ? 'unfilterable' : sample;
    s.samplerKind = sample === 'depth' ? 'comparison' : s.sample === 'unfilterable' ? 'nonfiltering' : 'filtering';
    return `layout(set = ${tg}, binding = ${2 * k}) uniform highp ${tex} ${s.name};\n` +
      `layout(set = ${tg}, binding = ${2 * k + 1}) uniform highp ${smp} ${s.name}_smp;\n`;
  }).join('');

  // Emit the declarations.
  const memberDecls = (list) => list.map((m) => `    ${m.precision ? m.precision + ' ' : ''}${m.blockType} ${m.blockName}${m.arrayCount ? `[${m.arrayCount}]` : ''};\n`).join('');
  const block = (members.length
    ? `layout(std140, set = ${UNIFORM_GROUP}, binding = ${UNIFORM_BINDING[stage]}) uniform Omw${stage === 'vert' ? 'Vertex' : 'Fragment'}Uniforms {\n` +
      memberDecls(members) + '};\n'
    : '') + shared.map((b) => `layout(std140, set = ${UNIFORM_GROUP}, binding = ${b.binding}) uniform ${b.name} {\n${memberDecls(b.members)}};\n`).join('');
  let samplersPlaced = false;
  for (let idx = 0; idx < out.length; idx++) {
    const it = out[idx];
    if (it.uniformSlot && !samplersPlaced) { it.emit = block + textureDecl; samplersPlaced = true; }
  }
  if (!samplersPlaced && (block || textureDecl)) { // only the clip-flip uniform: declare it before the first function
    const first = out.findIndex((it) => it.kind === 'func');
    out.splice(first < 0 ? out.length : first, 0, { kind: 'decl', emit: block + textureDecl, uniformSlot: true });
  }
  for (const v of varyings) {
    const it = out[v.idx];
    if (!it.varyingDone) { it.emit = ''; it.varyingDone = true; }
    const q = v.quals.length ? v.quals.join(' ') + ' ' : '';
    const p = v.precision ? v.precision + ' ' : '';
    const decl = (name, type) => (locs.has(name) ? `layout(location = ${locs.get(name)}) ${q}${varStorage} ${p}${type} ${name};\n` : `${p}${type} ${name};\n`);
    if (v.cols) {
      it.emit += `${p}${v.type} ${v.name};\n`;
      for (let c = 0; c < v.cols; c++) it.emit += decl(`${v.name}_c${c}`, `vec${v.cols}`);
    } else it.emit += decl(v.name, v.type);
  }

  // Rewrite code: sampler uses, widened uniform uses.
  const globalSamplers = new Map(samplers.map((s) => [s.name, s.type]));
  let usesProjShadow = false;
  const rewriteCode = (code, localSamplers) => {
    const edits = [];
    const all = new Map([...globalSamplers, ...localSamplers]);
    // textureProj on a shadow sampler: naga mistypes the projective depth compare
    // (OpImageSampleProjDref*), so divide by w here: texture(s, c.xyz / c.w) is the same lookup.
    for (const [name, type] of all) {
      if (SAMPLER_TYPES[type][3] !== 'depth') continue;
      const re = new RegExp(`\\btextureProj\\s*\\(\\s*${name}\\s*,`, 'g');
      for (let m; (m = re.exec(code));) {
        const open = code.indexOf('(', m.index);
        let depth = 0, k = open, commas = 0;
        for (; k < code.length; k++) {
          if (code[k] === '(') depth++;
          else if (code[k] === ')' && --depth === 0) break;
          else if (code[k] === ',' && depth === 1) commas++;
        }
        if (commas !== 1) throw new Error(`textureProj on shadow sampler ${name} with a bias is not handled`);
        edits.push([m.index, m.index + 'textureProj'.length, 'texture']);
        edits.push([m.index + m[0].length, m.index + m[0].length, ' omw_projShadow(']);
        edits.push([k, k, ')']);
        usesProjShadow = true;
      }
    }
    for (const [name, type] of all) {
      for (const i of wordOccurrences(code, name)) {
        const call = callArgumentOf(code, i, name.length);
        const f = call && funcs.get(call.callee);
        if (f && f.indexes.includes(call.index)) edits.push([i, i + name.length, `${name}, ${name}_smp`]);
        else edits.push([i, i + name.length, `${type}(${name}, ${name}_smp)`]);
      }
    }
    for (const m of members) {
      if (localSamplers.has(m.name)) continue;
      if (m.use) for (const i of wordOccurrences(code, m.name)) edits.push([i, i + m.name.length, m.use(m.blockName)]);
      else if (m.indexSwizzle) {
        for (const i of wordOccurrences(code, m.name)) {
          const j = nextSig(code, i + m.name.length);
          if (code[j] !== '[') throw new Error(`widened array uniform ${m.name} used without an index`);
          let depth = 0, k = j;
          for (; k < code.length; k++) { if (code[k] === '[') depth++; else if (code[k] === ']' && --depth === 0) break; }
          edits.push([k + 1, k + 1, m.indexSwizzle]);
        }
      }
    }
    return applyEdits(code, edits);
  };
  for (const it of out) {
    if (it.kind === 'decl') { // global initializers (prototypes taking samplers: none in OpenMW)
      if (!it.uniformSlot && !parseDecl(it.text)) it.emit = rewriteCode(it.emit, new Map());
      continue;
    }
    if (it.kind !== 'func') continue;
    const f = funcs.get(it.name);
    const local = new Map();
    let head = it.head;
    if (f) {
      const ps = splitParams(it.params);
      const newParams = ps.map((raw, k) => {
        const p = f.params[k];
        if (!p || !isSamplerType(p.type)) return raw;
        local.set(p.name, p.type);
        const [tex, smp] = SAMPLER_TYPES[p.type];
        return ` highp ${tex} ${p.name}, highp ${smp} ${p.name}_smp`;
      });
      head = it.head.replace(/\(([\s\S]*)\)\s*$/, `(${newParams.join(',')})`);
    }
    // a local sampler shadows a global one of the same name
    const body = rewriteCode(it.body, local);
    it.emit = `${head}{${body}}\n`;
  }

  // Matrix varyings: copy columns around the original main.
  const mats = varyings.filter((v) => v.cols);
  if (mats.length) {
    const main = out.find((it) => it.kind === 'func' && it.name === 'main');
    if (!main) throw new Error('matrix varyings without a main()');
    main.emit = main.emit.replace(/\bmain\s*\(/, 'omw_wgsl_main(');
    const cols = mats.flatMap((v) => Array.from({ length: v.cols }, (_, c) => [v, c]));
    const copy = stage === 'vert'
      ? cols.filter(([v, c]) => locs.has(`${v.name}_c${c}`)).map(([v, c]) => `    ${v.name}_c${c} = ${v.name}[${c}];\n`).join('')
      : mats.map((v) => `    ${v.name} = mat${v.cols}(${Array.from({ length: v.cols }, (_, c) => `${v.name}_c${c}`).join(', ')});\n`).join('');
    const wrapper = stage === 'vert' ? `void main()\n{\n    omw_wgsl_main();\n${copy}}\n` : `void main()\n{\n${copy}    omw_wgsl_main();\n}\n`;
    out.push({ kind: 'func', emit: wrapper });
  }

  // Clip flip (see the file comment): after everything else, so it wraps the matrix wrapper too.
  if (clipFlip) {
    const mainAt = out.map((it) => it.kind === 'func' && /\bvoid\s+main\s*\(/.test(it.emit)).lastIndexOf(true);
    if (mainAt < 0) throw new Error('clipFlip without a main()');
    out[mainAt].emit = out[mainAt].emit.replace(/\bvoid\s+main\s*\(/, 'void omw_wgsl_flip_main(');
    out.push({ kind: 'func', emit: `void main()\n{\n    omw_wgsl_flip_main();\n    if (${CLIP_FLIP_UNIFORM} != 0.0)\n        gl_Position.y = -gl_Position.y;\n}\n` });
  }

  if (usesProjShadow) {
    const first = out.findIndex((it) => it.kind === 'func');
    out.splice(first, 0, { kind: 'func', emit: 'highp vec3 omw_projShadow(highp vec4 c) { return c.xyz / c.w; }\n' });
  }
  const glsl = out.map((it) => it.emit).join('');
  const meta = {
    stage,
    block: members.length ? { group: UNIFORM_GROUP, binding: UNIFORM_BINDING[stage], size: layout.size,
      members: members.map((m) => ({ name: m.name, type: m.reflectType, arrayCount: m.arrayCount, offset: m.offset })) } : null,
    // OT3-1029 (round 7): the SHARED_BLOCKS this stage declares, by binding.
    // Round 12: the frame block's pads are not members (never asked, never written).
    shared: shared.map((b) => ({ group: UNIFORM_GROUP, binding: b.binding, size: b.size,
      members: b.members.filter((m) => !m.pad).map((m) => ({ name: m.name, type: m.reflectType, arrayCount: m.arrayCount, offset: m.offset })) })),
    textures: samplers.map((s) => ({ group: tg, binding: s.binding, unit: s.binding / 2, dim: s.dim, sample: s.sample, name: s.name })),
    samplers: samplers.map((s) => ({ group: tg, binding: s.binding + 1, unit: s.binding / 2, kind: s.samplerKind, name: s.name })),
    inputs: inputs.sort((a, b) => a.location - b.location),
    varyings: [...names].filter((n) => locs.has(n)).map((n) => ({ name: n, location: locs.get(n) })).sort((a, b) => a.location - b.location),
  };
  return { glsl, meta };
}

// The inter-stage variable names of a parsed varying list (matrix columns as <name>_c<k>).
export function varyingNames(varyings) {
  const s = new Set();
  for (const v of varyings) {
    if (v.cols) for (let c = 0; c < v.cols; c++) s.add(`${v.name}_c${c}`);
    else s.add(v.name);
  }
  return s;
}

// The varyings a preprocessed source declares for its stage (vertex outputs / fragment inputs).
export function declaredVaryings(pre, stage) {
  const storage = stage === 'vert' ? 'out' : 'in';
  const list = [];
  for (const it of splitTopLevel(pre)) {
    if (it.kind !== 'decl') continue;
    const d = parseDecl(it.text);
    if (!d || d.storage !== storage || !d.declarators) continue;
    for (const x of d.declarators) { const m = /^mat(\d)$/.exec(d.type); list.push({ name: x.name, cols: m ? Number(m[1]) : 0 }); }
  }
  return varyingNames(list);
}

// One location table per connected group of programs (vertex and fragment sources linked by
// sharing a program): the sorted union of the group's FRAGMENT inputs. Every pairing then agrees,
// and a vertex output no paired fragment reads gets no location (it stays a private).
// programs: [[vertKey, fragKey]], inputsOf(fragKey) -> Set. Returns Map(key -> Map(name -> loc)).
// FULL: the object shaders use all 16. A new varying there needs another one gone first; which one has room is in
// docs/webgpu-engine/limits.md.
export function pairLocations(programs, inputsOf, maxLocations = 16) {
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const add = (x) => { if (!parent.has(x)) parent.set(x, x); };
  for (const [v, f] of programs) { add(v); add(f); parent.set(find(v), find(f)); }
  const groups = new Map();
  for (const [v, f] of programs) {
    const r = find(v);
    if (!groups.has(r)) groups.set(r, { members: new Set(), names: new Set() });
    const g = groups.get(r);
    g.members.add(v); g.members.add(f);
    for (const n of inputsOf(f)) g.names.add(n);
  }
  const out = new Map();
  for (const g of groups.values()) {
    const table = new Map([...g.names].sort().map((n, k) => [n, k]));
    if (table.size > maxLocations) throw new Error(`a program group needs ${table.size} inter-stage locations (max ${maxLocations}; docs/webgpu-engine/limits.md): ${[...g.names].join(' ')}`);
    for (const m of g.members) out.set(m, table);
  }
  return out;
}

// The `.reflect` sidecar (docs/WEBGPU.md "WG5 <-> WG6 module contract", scene_logic
// parseReflection). `wgsl` filters the layout to what the module really declares (naga drops
// unused globals) and the vertex inputs to the entry point's.
export function reflectText(meta, wgsl, origin = '') {
  const declared = new Set();
  for (const m of wgsl.matchAll(/@group\((\d+)\)\s*@binding\((\d+)\)/g)) declared.add(`${m[1]}:${m[2]}`);
  const lines = ['omw-wgsl-reflect 1'];
  if (origin) lines.push(`# ${origin}`);
  lines.push(`stage ${meta.stage === 'vert' ? 'vertex' : meta.stage === 'frag' ? 'fragment' : 'compute'}`, 'entry main');
  for (const b of [meta.block, ...(meta.shared || [])]) {
    if (!b || !declared.has(`${b.group}:${b.binding}`)) continue;
    lines.push(`block ${b.group} ${b.binding} ${b.size}`);
    for (const u of b.members) lines.push(`uniform ${b.group} ${b.binding} ${u.offset} ${u.type} ${u.arrayCount} ${u.name}`);
  }
  for (const t of meta.textures) if (declared.has(`${t.group}:${t.binding}`)) lines.push(`texture ${t.group} ${t.binding} ${t.unit} ${t.dim} ${t.sample} ${t.name}`);
  for (const s of meta.samplers) if (declared.has(`${s.group}:${s.binding}`)) lines.push(`sampler ${s.group} ${s.binding} ${s.unit} ${s.kind} ${s.name}`);
  if (meta.stage === 'vert') {
    const entry = /@vertex\s*fn\s+main\s*\(([\s\S]*?)\)\s*->/.exec(wgsl);
    const used = new Set(entry ? [...entry[1].matchAll(/@location\((\d+)\)/g)].map((m) => Number(m[1])) : []);
    for (const i of meta.inputs) if (used.has(i.location)) lines.push(`input ${i.location} ${i.slot} ${i.name}`);
  }
  return lines.join('\n') + '\n';
}

// ---- OT3-250 (WG8): the water clip plane in hardware ------------------------------------------
// GLES has no gl_ClipVertex, so the web shaders (@useGLES) emulate the water reflection/refraction
// clip plane: the vertex stage writes a world-space signed distance, `passClipDist` (objects.vert,
// terrain.vert, groundcover.vert), and the fragment stage discards where it is negative. The water
// RTT cameras publish the plane (`clipPlane`, water.cpp); every other pass sees the neutral
// (0,0,0,0) of renderingmanager.cpp, a distance of 0, which clips nothing either way.
// WebGPU's optional `clip-distances` feature clips in hardware. For every vertex module whose
// entry point hands passClipDist to its fragment stage, the bake also writes a `.clip` variant:
// the same module plus `enable clip_distances;` and `@builtin(clip_distances)` = passClipDist, and
// its sidecar says `clipdistances`. The WG6 scene looks it up first (wgslModuleCandidates) only
// for a pass whose camera publishes clipPlane on a device that has the feature, so every other
// pass, every device without it, and WebGL2 run the base module (and its fragment discard, which
// becomes a no-op where the rasteriser already clipped). A vertex stage that already uses
// MAX_INTER_STAGE_VARIABLES locations gets no variant (clip_distances takes one more slot).
export const CLIP_DIST_VARYING = 'passClipDist';
export const CLIP_DISTANCES_ENABLE = 'enable clip_distances;\n';
export const CLIP_DISTANCES_MEMBER = 'omw_clip_distances';
export const CLIP_DISTANCES_REFLECT = 'clipdistances\n';
export const MAX_INTER_STAGE_VARIABLES = 16; // WebGPU's default maxInterStageShaderVariables

// The brace-matched body of the `{` at `open` (naga's output has no braces in strings or comments).
function bodyFrom(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return { start: open + 1, end: i };
  }
  throw new Error('unbalanced braces');
}

// naga WGSL of a vertex module -> its `.clip` variant, or null when it has none to make (the entry
// point does not output passClipDist, or the extra slot would exceed the inter-stage limit).
// Throws when the module is not shaped as naga writes it, so a naga upgrade cannot silently drop
// the variants.
export function clipDistancesVariant(wgsl) {
  const entry = /@vertex\s+fn\s+main\s*\([\s\S]*?\)\s*->\s*([A-Za-z_]\w*)\s*\{/.exec(wgsl);
  if (!entry) throw new Error('no @vertex main returning a struct');
  if (wgsl.includes('clip_distances')) throw new Error('already writes clip_distances');
  const outName = entry[1];
  const body = bodyFrom(wgsl, entry.index + entry[0].length - 1);
  const main = wgsl.slice(body.start, body.end);
  const copy = new RegExp(`\\blet\\s+(_e\\d+)\\s*=\\s*${CLIP_DIST_VARYING}\\s*;`).exec(main);
  if (!copy) return null; // passClipDist is not an output: no fragment discards by it
  const returns = [...main.matchAll(new RegExp(`\\breturn\\s+${outName}\\s*\\(([^;]*)\\)\\s*;`, 'g'))];
  if (returns.length !== 1) throw new Error(`expected one 'return ${outName}(...)' in the entry point, found ${returns.length}`);
  if (!new RegExp(`\\b${copy[1]}\\b`).test(returns[0][1])) throw new Error(`${CLIP_DIST_VARYING} is copied but not returned`);
  const st = new RegExp(`struct\\s+${outName}\\s*\\{\\n([\\s\\S]*?)\\n\\}`).exec(wgsl);
  if (!st) throw new Error(`no struct ${outName}`);
  const locations = (st[1].match(/@location\(\d+\)/g) || []).length;
  if (locations + 1 > MAX_INTER_STAGE_VARIABLES) return null;
  const member = `    @builtin(clip_distances) ${CLIP_DISTANCES_MEMBER}: array<f32, 1>,`;
  const structEnd = st.index + st[0].length - 2; // the '\n' before the closing brace
  const ret = returns[0];
  const retAt = body.start + ret.index;
  if (structEnd > retAt) throw new Error(`struct ${outName} after the entry point`);
  const newRet = `return ${outName}(${ret[1]}, array<f32, 1>(${copy[1]}));`;
  const out = wgsl.slice(0, structEnd) + '\n' + member + wgsl.slice(structEnd, retAt) + newRet + wgsl.slice(retAt + ret[0].length);
  return CLIP_DISTANCES_ENABLE + out;
}

// The variant's sidecar: the base module's plus the directive WG6 reads (Reflection::writesClipDistances).
export const clipDistancesReflect = (reflect) => reflect + CLIP_DISTANCES_REFLECT;
