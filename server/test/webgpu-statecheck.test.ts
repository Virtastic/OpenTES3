// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Every way the engine draws has an answer on WebGPU: wasm-build/webgpu/statecheck.mjs lists the drawables, raw GL,
// hand-made programs, state objects, GL modes, blend factors and target formats of the engine's sources and
// compares them with statecheck.json and the bridge. webgpu-keycheck.test.ts does the same for shader keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const CHECK = join(ROOT, 'wasm-build', 'webgpu', 'statecheck.mjs');
const opts = existsSync(CHECK) && existsSync(join(ROOT, 'openmw', 'apps', 'openmw')) ? {} : { skip: 'wasm-build/ or openmw/ is not part of the server image' };
type Kinds = Record<string, Map<string, string[]>>;
type Src = { file: string; text: string };
type Check = {
  stripComments: (s: string) => string; engineSources: () => Src[]; collect: (s: Src[]) => Kinds;
  findings: (k: Kinds, l: Record<string, Record<string, string>>, w: { bridge: string; logic: string }) => string[];
  readList: () => Record<string, Record<string, string>>; readWebGpu: () => { bridge: string; logic: string };
};
const load = async () => await import(CHECK) as Check;

test('WebGPU has an answer for every draw, raw GL call, program, state object, mode, blend factor and target format', opts, async () => {
  const c = await load();
  const kinds = c.collect(c.engineSources());
  assert.equal(c.findings(kinds, c.readList(), c.readWebGpu()).join('\n'), '', 'node wasm-build/webgpu/statecheck.mjs');
  // The scan still sees what it is for.
  assert.ok(kinds['draws']!.size >= 15 && kinds['attributes']!.size >= 20 && kinds['blendFactors']!.size >= 15, 'the scan went blind');
  // statecheck.json calls LuminanceCalculator off because no technique of ours asks for it.
  const fx = join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders');
  for (const f of existsSync(fx) ? readdirSync(fx).filter((n) => n.endsWith('.omwfx')) : [])
    assert.doesNotMatch(c.stripComments(readFileSync(join(fx, f), 'utf8')), /\bhdr\s*=\s*true/, `${f}: hdr = true runs LuminanceCalculator's raw GL, which WebGPU does not record`);
});

test('the check sees a new drawable, state object, mode, factor and format, a stale entry and a lost path', opts, async () => {
  const c = await load();
  const w = c.readWebGpu(), list = c.readList(), src = c.engineSources();
  const at = (text: string, l = list, g = w) => c.findings(c.collect([...src, { file: 'openmw/apps/openmw/mwrender/fresh.cpp', text: c.stripComments(text) }]), l, g);
  assert.deepEqual(at('// glClear(1); new osg::LogicOp\n/* setMode(GL_DITHER, 1) */'), []);
  assert.match(at('void Fresh::drawImplementation(osg::RenderInfo& info) const {}').join(), /^draws: openmw\/apps\/openmw\/mwrender\/fresh /);
  assert.match(at('void f() { glFrontFace(GL_CW); }').join(), /^rawGl: .*fresh /);
  assert.match(at('auto s = new osg::Shader(osg::Shader::VERTEX, text);').join(), /^programs: .*fresh\.cpp /);
  assert.match(at('s->setAttribute(new osg::LogicOp(osg::LogicOp::XOR));').join(), /^attributes: LogicOp /);
  assert.match(at('s->setMode(GL_DITHER, on);').join(), /^modes: GL_DITHER /);
  assert.match(at('new Thing(osg::BlendFunc::SRC1_COLOR);').join(), /^blendFactors: .*SRC1_COLOR/);
  assert.match(at('t->setInternalFormat(GL_RGB10_A2);').join(), /^targetFormats: .*GL_RGB10_A2/);
  assert.match(at('', { ...list, modes: { ...list['modes'], GL_DITHER: 'same: gone' } }).join(), /modes: GL_DITHER is listed and no source has it/);
  assert.match(at('', list, { ...w, bridge: w.bridge.replaceAll('recordRipples', 'x') }).join(), /ripples: osg_wgpu_bridge\.cpp has no "recordRipples"/);
});
