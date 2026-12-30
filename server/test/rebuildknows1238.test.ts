// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// rebuildcheck.mjs: does a shader read, with every switch as players have it, something the WebGPU engine rebuild has no place
// for? ?dryroof= did with its switch off, and every solid object and the ground would have stayed on the old path (OT3-1238).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpDir } from './tmpdirs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const ROOT = join(import.meta.dirname, '..', '..');
const WG = join(ROOT, 'wasm-build', 'webgpu'), SHADERS = join(ROOT, 'fsroot', 'resources', 'shaders');
const opts = existsSync(join(WG, 'rebuildcheck.mjs')) && existsSync(SHADERS) ? {} : { skip: 'wasm-build/ or fsroot/ is not here' };
const load = (f = 'rebuildcheck.mjs'): Promise<Any> => import(pathToFileURL(join(WG, f)).href);

// The page's shaders with one of them changed.
function changed(edit: Record<string, (s: string) => string>): string {
  const dir = tmpDir('omw-rebuildcheck-');
  cpSync(SHADERS, dir, { recursive: true });
  for (const [f, fn] of Object.entries(edit)) {
    const p = join(dir, ...f.split('/')), old = readFileSync(p, 'utf8'), now = fn(old);
    assert.notEqual(now, old, `${f}: the edit found its place`);
    writeFileSync(p, now);
  }
  return dir;
}

test('OT3-1238: as players have it, no shader of the solid objects or the ground reads what the rebuild has no place for', opts, async () => {
  const m = await load(), r = m.check();
  assert.equal(m.report(r), '');
  for (const t of ['objects.vert', 'objects.frag', 'terrain.vert', 'terrain.frag', 'terrain_layers.frag']) assert.ok(r.counts[t] > 0, `${t} was read`);
});

test('OT3-1238: it says so by itself: the roofs read without their define, a new texture, a new value, a map without its material', opts, async () => {
  const m = await load();
  const names = (r: Any): string[] => r.found.map((f: Any) => `${f.kind} ${f.name} ${Object.keys(f.shaders).sort().join(',')}`).sort();
  // The roofs' look (OT3-1238) is not on every branch: without its define there is nothing to take away.
  const dry = readFileSync(join(SHADERS, 'compatibility', 'objects.frag'), 'utf8').includes('@dryRoofs');
  const undry = (s: string) => s.replaceAll('PBR_LITE && @dryRoofs', 'PBR_LITE').replace('#if @dryRoofs', '#if 1');
  if (dry) {
    const root = changed({ 'compatibility/objects.frag': undry, 'compatibility/terrain.frag': undry, 'compatibility/terrain_layers.frag': undry });
    const r = m.check({ root });
    assert.deepEqual(names(r), ['texture wetCoverMap objects.frag,terrain.frag,terrain_layers.frag'], 'as it was before');
    assert.match(m.report(r), /^the texture wetCoverMap has no place in the WebGPU rebuild/);
  }
  const at = 'uniform float alphaRef;';
  const add = (more: string, use = '') => m.check({ root: changed({ 'compatibility/objects.frag': (s) => s.replace(at, `${at}\n${more}`).replace(/(void main\(\)\s*\{)/, `$1\n${use}\n`) }) });
  assert.deepEqual(names(add('uniform sampler2D newLook;', 'vec4 look = texture2D(newLook, gl_FragCoord.xy);')), ['texture newLook objects.frag']);
  assert.deepEqual(names(add('uniform sampler2D newLook;')), [], 'declared and never read: it only wants a binding');
  assert.deepEqual(names(add('uniform float newStrength;')), ['value newStrength objects.frag'], 'a value only declared is in the block all the same');
  assert.deepEqual(names(add(`#if ${dry ? '@dryRoofs' : '0'}\nuniform float newStrength;\n#endif`)), [], 'behind a define that is off');
  assert.deepEqual(names(add('#if !@darkMap\nuniform sampler2D darkMap;\n#endif', 'vec4 look = texture2D(darkMap, gl_FragCoord.xy);')), ['texture darkMap objects.frag'], 'a map the old path keeps, read where its material is not');
});

// The lighting is linked twice, behind a condition each; the text of the link that is off must not stand for both.
test('OT3-2581: the lighting code is read too, and a shader with a part missing is an error, not "nothing found"', opts, async () => {
  const m = await load(), impl = 'lib/core/lighting_fragment_impl.glsl', vert = 'lib/core/lighting_vertex_impl.glsl';
  const names = (edit: Record<string, (s: string) => string>): string[] => m.check({ root: changed(edit) }).found.map((f: Any) => `${f.kind} ${f.name} ${Object.keys(f.shaders).sort().join(',')}`).sort();
  const three = 'objects.frag,terrain.frag,terrain_layers.frag';
  const inBody = (s: string) => s.replace(/(\bvoid doLightingPbr\([^)]*\)\s*\{)/, 'uniform sampler2D newLook;\n$1\n  vec4 look = texture2D(newLook, vec2(0.0));\n');
  assert.deepEqual(names({ [impl]: inBody }), [`texture newLook ${three}`]);
  // behind the #ifndef of the file, before its first function
  const declared = (s: string) => s.replace(/(#define \w+\n)/, '$1uniform float newStrength;\n');
  assert.deepEqual(names({ [impl]: declared }), [`value newStrength ${three}`]);
  assert.deepEqual(names({ [vert]: declared }), ['value newStrength objects.vert,terrain.vert']);
  assert.throws(() => m.uniformsOf({ text: 'float far(vec3 v);\nvoid main() { gl_FragColor = vec4(far(vec3(0.0))); }' }), /its body is not in the text: far/);
  assert.deepEqual([...m.uniformsOf({ text: 'float far(vec3 v);\nuniform float a; uniform float b;\nvoid main() { }' }).values], ['a', 'b'], 'nobody calls it; two in one line');
  assert.throws(() => m.uniformsOf({ text: 'float x;' }), /no main/);
});

test('the reader of shaders: branches, loops, links and macros as the engine and the compiler take them', opts, async () => {
  const m = await load();
  assert.equal(m.substitute('@foreach i @list\nx@i y@i\n@endforeach\n@a', { list: '0,1', a: '7' }).replace(/\s+/g, ' ').trim(), 'x0 y0 x1 y1 7');
  assert.equal(m.substitute('@foreach i @list\nx@i\n@endforeach', { list: '' }).trim(), '');
  assert.throws(() => m.substitute('#if @nobody\n#endif', {}), /undefined @nobody/);
  const lines = (s: string, given = {}) => m.preprocess(s, given).text.split('\n').map((l: string) => l.trim()).filter(Boolean);
  assert.deepEqual(lines('#define A (1 && 0)\n#if A\nno\n#elif defined(B) || !defined(A)\nno\n#else\nyes\n#endif\n#ifdef A\nyes2\n#endif').filter((l: string) => /yes|no/.test(l)), ['yes', 'yes2']);
  assert.deepEqual(lines('#if 0\n#if 1\nno\n#else\nno\n#endif\n#elif 1\nyes\n#elif 1\nno\n#endif'), ['yes']);
  assert.deepEqual(lines('#if FORCE\nyes\n#endif', { FORCE: '1' }), ['yes']);
  assert.throws(() => m.preprocess('#if 1\nx'), /without #endif/);
  const u = m.uniformsOf({ text: 'uniform highp sampler2D a, b;\nuniform sampler2D e, f;\nuniform vec2 c[4];\nlayout(binding = 1) uniform float d;\n'
    + 'vec4 nobody() { return texture2D(a, c[0]); }\nvec4 two() { return texture2D(e, c[0]) + THREE; }\nvoid main() { gl_FragColor = texture2D(b, c[0]) + two(); }',
    macros: new Map([['THREE', 'texture2D(f, c[1])']]) });
  assert.deepEqual([[...u.textures].sort(), [...u.values]], [['b', 'e', 'f'], ['c', 'd']], 'not a: its function is called by nobody');
  const text = m.wholeTemplate('objects.frag', SHADERS);
  assert.ok(/#if @lightingMethodClustered\n/.test(text) && !/^\s*(?:#include|@link)/m.test(text), 'links with their condition, nothing left out');
});

// On the branch of the rebuild its own tables are here: the list must be them.
const GEN = join(WG, 'gen', 'gen-wgsl.mjs');
test('rebuild-knows.json is what the rebuild\'s copier knows', existsSync(GEN) ? opts : { skip: 'the rebuild is not on this branch' }, async () => {
  const m = await load(), knows = m.readKnows(), g = await load('gen/gen-wgsl.mjs'), gr = await load('gen/gen-ground.mjs');
  const plain = (list: Any[]) => list.map((x) => String(Array.isArray(x) ? x[0] : x).replace(/_$/, '')).sort();
  assert.deepEqual([...knows.textures.objects].sort(), plain(g.MATERIAL_MAPS));
  assert.deepEqual([...knows.textures.terrain].sort(), plain(gr.GROUND_MAPS));
  assert.deepEqual([...knows.textures.both].sort(), plain(g.PASS_MAPS));
  assert.deepEqual([...knows.values.frame].sort(), plain(g.FRAME2));
  const engines = (l: string[]) => l.filter((n) => !/^osg_/.test(n) && n !== 'reserved'); // osg_*: OSG's own, never declared as a uniform
  assert.deepEqual([...knows.values.both].sort(), engines(plain(g.MATERIAL)));
  assert.deepEqual([...knows.values.terrain].sort(), engines(plain(gr.GROUND_MORE)));
});
