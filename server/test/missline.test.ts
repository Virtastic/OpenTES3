// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1353 (OT3-2616): "textures and meshes do not load" could not be read from the live log: the counts of missing
// textures were WebGPU's alone, and only a client that is online sends [telemetry] (68 of 1,033 live sessions). The page
// counts, on both renderers and in single player too, the texture and model files the engine could not use and the 5 s
// windows in which something was drawn without its texture or shader, and says so in at most six lines a session. No names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const make = (): Any => {
  const m = /\/\*MISSING\*\/([\s\S]*?)\/\*END MISSING\*\//.exec(html);
  assert.ok(m, 'MISSING block present');
  return new Function(`${m[1]}; return omwMissingNew();`)();
};
const E = (t: string): string => `[12:35:20.072 E] ${t}`;

test('counts the files the engine could not use, by the lines it writes, and nothing else', opts, () => {
  const m = make();
  for (const t of [E('Failed to open image: Resource "textures/a b.dds" not found'), E("Error loading textures/x.tga: couldn't read TGA header"),
    '[12:35:20.072 W] Warning:: Compressed osg::Image not a power of two, cannot apply to texture.']) m.line(t);
  assert.equal(m.field(), ' miss=3/0/0');
  for (const t of [E("Failed to load 'meshes/x/y.nif': read failed, using marker_error instead"), E("Error adding NPC part: Can't find attachment node Tail")]) m.line(t);
  assert.equal(m.field(), ' miss=3/2/0');
  for (const t of [E("Failed to open video: Resource 'video/a.bik' not found"), 'Failed to open image: typed by a player',
    '[12:35:20.072 I] L@0x1[scripts/mp/player.lua]:	[mp] chat Failed to load \'meshes/a.nif\'', '[sfs] slow read Morrowind.bsa@12MB 900 ms', '', undefined]) m.line(t);
  assert.equal(m.field(), ' miss=3/2/0');
  for (let i = 0; i < 5000; i++) m.line(E('Failed to open image: x'));
  assert.equal(m.field(), ' miss=999/2/0', 'bounded');
});

test('WebGPU: windows with a draw that misses a texture or a shader; each window once', opts, () => {
  const m = make();
  const ok = { missModules: 0, missTextures: 0, asyncFail: 0, texSkipped: 0 };
  m.sample('webgpu', ok); m.sample('webgpu', ok); m.sample('webgpu', { ...ok });
  assert.equal(m.windows(), 2, 'the engine makes a new object for each window');
  for (const k of Object.keys(ok)) m.sample('webgpu', { ...ok, [k]: 4 });
  assert.equal(m.field(), ' miss=0/0/4');
  m.sample('webgpu', undefined); m.sample('webgpu', { draws: 5 });
  assert.equal(m.windows(), 6, 'an engine that does not publish them is no window');
});

test('WebGL2: a refused texture upload or a program that does not link', opts, () => {
  const m = make();
  let asked = 0, sent = 0, linked = true;
  const formats = [0x83f0, 0x83f3];
  const ctx: Any = { COMPRESSED_TEXTURE_FORMATS: 0x86a3, getParameter: (p: number) => { assert.equal(p, 0x86a3); asked++; return new Uint32Array(formats); },
    compressedTexImage2D(...a: unknown[]) { assert.equal(this, ctx); sent += a.length; }, compressedTexSubImage2D() { sent++; },
    getProgramParameter: (_p: unknown, q: number) => (q === 0x8b82 ? linked : 7) };
  m.watch(ctx);
  for (let i = 0; i < 50; i++) ctx.compressedTexImage2D(3553, 0, 0x83f3, 4, 4, 0, null);
  assert.equal(sent, 350, 'every upload goes on as it was');
  assert.equal(asked, 1, 'the browser is asked once a format');
  m.sample('webgl2');
  assert.equal(m.field(), ' miss=0/0/0');
  ctx.compressedTexImage2D(3553, 0, 0x9274, 4, 4, 0, null); m.sample('webgl2'); m.sample('webgl2');
  assert.equal(m.field(), ' miss=0/0/1');
  ctx.compressedTexSubImage2D(3553, 0, 0, 0, 4, 4, 0x9274, null); m.sample('webgl2');
  assert.equal(ctx.getProgramParameter('p', 0x8b82), true); assert.equal(ctx.getProgramParameter('p', 0x8b86), 7); m.sample('webgl2');
  linked = false; assert.equal(ctx.getProgramParameter('p', 0x8b82), false); m.sample('webgl2');
  assert.equal(m.field(), ' miss=0/0/3');
  assert.equal(m.windows(), 6);
  const w = make(); w.watch(ctx); ctx.compressedTexImage2D(3553, 0, 0x9274, 4, 4, 0, null); w.sample('webgpu', { missTextures: 0 });
  assert.equal(w.field(), ' miss=0/0/0', 'on WebGPU the hidden context draws nothing');
  assert.doesNotThrow(() => make().watch({}));
});

test('the line: when all is well too, at most six a session', opts, () => {
  const m = make(), said: string[] = [];
  const run = (from: number, to: number): void => { for (let s = from; s <= to; s += 5) { m.sample('webgl2'); const l = m.due(s, 'webgl2'); if (l) said.push(l); } };
  run(5, 700);
  assert.deepEqual(said, ['[miss] tex=0 mesh=0 gpu=0/12 webgl2 60s land=0 run=0 wait=0 now=0', '[miss] tex=0 mesh=0 gpu=0/120 webgl2 600s land=0 run=0 wait=0 now=0']);
  m.line(E('Failed to open image: x')); run(705, 720);
  m.line(E('Failed to open image: y')); m.line(E("Failed to load 'meshes/a.nif': x")); run(725, 900);
  assert.deepEqual(said.slice(2).map((l) => l.replace(/ land=.*/, '')), ['[miss] tex=1 mesh=0 gpu=0/141 webgl2 705s', '[miss] tex=2 mesh=1 gpu=0/145 webgl2 725s']);
  const ctx: Any = { getProgramParameter: () => false };
  m.watch(ctx); ctx.getProgramParameter('p', 0x8b82);
  for (let i = 0; i < 50; i++) m.line(E('Failed to open image: x'));
  run(905, 9000);
  assert.equal(said.length, 6);
});

// Finding 1680: what left no line, or no count.
const rest = (l: string): string => l.replace(/^.*?(?= land=)/, '');
test('1680: a thing or a piece of land that could not be made is counted', opts, () => {
  const m = make();
  m.line(E("failed to render 'ex_hlaalu_b_01': read failed"));
  m.line('[12:35:20.072 W] Failed to collect references from cell "Balmora": read failed');
  assert.equal(m.field(), ' miss=0/2/0');
  for (const t of [E('[terrain] land -3,-2 from "Morrowind.esm"@123 not read: short read'), E('[terrain] chunk (-2.5,-1.5) size 1 built with 9/20 black vertex colours and 0/20 flat normals'),
    E('[terrain] composite map for (1,2) drew black: 900/1024'), E('[terrain] composite map for (1,2) read fine on its second render: the first one was a transient fault')]) m.line(t);
  assert.equal(m.due(5, 'webgl2'), '[miss] tex=0 mesh=2 gpu=0/0 webgl2 5s land=3 run=0 wait=0 now=0', 'said at once');
});

test('1680: how long something was lacking, whether it was made good, and how long a thing waited for its shader', opts, () => {
  const ok = { missModules: 0, missTextures: 0, asyncFail: 0, texSkipped: 0, deferredDraws: 0 };
  const m = make(), feed = (n: number, o = {}): void => { for (let i = 0; i < n; i++) m.sample('webgpu', { ...ok, ...o }); };
  feed(2); feed(3, { missModules: 1 }); feed(1); feed(2, { missTextures: 7 });
  assert.equal(rest(m.due(40, 'webgpu')), ' land=0 run=15 wait=0 now=1');
  feed(4, { deferredDraws: 60 }); feed(1); feed(1, { deferredDraws: 1 });
  assert.equal(m.end(70, 'webgpu'), '[miss] tex=0 mesh=0 gpu=5/14 webgpu 70s land=0 run=15 wait=20 now=0 end=1', 'waiting is no loss, it is told apart');
});

test('1680: a session says how it ended, once for each time it is left', opts, () => {
  const m = make();
  for (let i = 0; i < 3; i++) m.sample('webgl2');
  assert.match(m.end(15, 'webgl2'), /^\[miss\] tex=0 mesh=0 gpu=0\/3 webgl2 15s .* end=1$/);
  assert.equal(m.end(15, 'webgl2'), '');
  m.sample('webgl2');
  assert.match(m.end(20, 'webgl2'), /gpu=0\/4 .* end=1$/);
  const at = html.indexOf('omwMissing.end('), block = html.slice(html.lastIndexOf('window.addEventListener(', at), html.indexOf('setInterval', at));
  assert.match(block, /^window\.addEventListener\('pagehide'/);
  assert.match(block, /__omwShipLog\(l\);\s*\}, true\);/, 'before the listener that sends the last batch');
});

test('the page feeds it and sends it', opts, () => {
  assert.match(html, /print: \(t\)=>\{ console\.log\(t\); append\(t\); omwMissing\.line\(t\);/);
  assert.match(html, /printErr: \(t\)=>\{ console\.warn\(t\); append\(t,'err'\); omwMissing\.line\(t\); \}/);
  assert.match(html, /omwMissing\.watch\(ctx\)/);
  assert.match(html, /\+ omwMissing\.field\(\)/, 'on [telemetry]');
  assert.match(html, /\^\\\[\(boot\|sfs\|renderer\|gpu\|tier\|miss\)\\\]/, 'the line is one of those the page sends');
});
