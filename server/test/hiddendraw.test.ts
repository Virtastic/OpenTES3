// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 828 (OT3-2157): a hidden tab drew the whole world about 21 times a second, for up to 105
// minutes. The game goes on in it (OT3-504), the picture is drawn once a second. The rule is
// components/misc/hiddendraw.hpp, compiled for the host and run here; the wiring is checked by text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const openmw = fileURLToPath(new URL('../../openmw/', import.meta.url));
const opts = existsSync(openmw) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(openmw, ...p), 'utf8');
function body(src: string, sig: string): string {
  const at = src.indexOf(sig);
  assert.ok(at >= 0, `${sig} is there`);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error(`${sig} does not end`);
}

test('828: a visible page draws every frame, a hidden one a frame a second, and at once on return', opts, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'hiddendraw-'));
  const src = join(dir, 'main.cpp');
  writeFileSync(src, `#include "${join(openmw, 'components', 'misc', 'hiddendraw.hpp')}"
#include <cstdio>
int main(){
 Misc::HiddenDraw d; std::printf("%d", d.drawn()); // the native build never asks: always drawn
 double now=1000; int n=0;
 for(int i=0;i<60;++i,now+=16.6) n+=d.next(false,now); std::printf(" %d",n);
 n=0; for(int i=0;i<310;++i,now+=33.4) { const bool r=d.next(true,now); n+=r; if(r!=d.drawn()) return 1; } std::printf(" %d",n);
 std::printf(" %d", d.next(true,now)); std::printf(" %d", d.next(false,now+1)); // on return
 std::printf(" %d", d.next(true,now+20)); // hidden again a moment after a drawn frame
 std::printf(" %d", d.next(true,5)); // a clock that went back cannot stop the picture
 std::printf(" %d", &Misc::hiddenDraw()==&Misc::hiddenDraw());
}
`);
  const out = join(dir, 'hiddendraw');
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++20', '-Wall', '-o', out, src], { encoding: 'utf8' });
  if (cc.error) { t.skip('no host compiler'); return; }
  assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
  assert.equal(spawnSync(out, { encoding: 'utf8' }).stdout, '1 60 10 0 1 0 1 1');
});

test('828: the engine asks before the update traversal and skips only the drawing', opts, () => {
  const frame = body(read('apps', 'openmw', 'engine.cpp'), 'bool OMW::Engine::frame(unsigned frameNumber, float frametime)');
  const ask = frame.search(/const bool drawFrame = Misc::hiddenDraw\(\)\.next\(\s*EM_ASM_INT\(\{ return \(document\.hidden && !globalThis\.__omwDrawHidden\) \? 1 : 0; \}\) != 0, emscripten_get_now\(\)\);/);
  assert.ok(ask > 0, 'the page says whether it is hidden');
  assert.ok(ask < frame.lastIndexOf('mViewer->updateTraversal();'), 'decided before the cameras that draw once count their frames');
  srcMatch(frame, /if \(!sHeadless && drawFrame\)\s*\{[^}]*mViewer->renderingTraversals\(\);/);
  // The rest of the frame does not ask: the world, the sound, the scripts and the socket go on.
  assert.equal((frame.match(/drawFrame/g) ?? []).length, 3);
});

test('828: a camera that draws once keeps its frame while nothing is drawn', opts, () => {
  const cases: Array<[string, string, string]> = [
    ['localmap.cpp', 'void CameraLocalUpdateCallback::operator()(LocalMapRenderToTexture* node, osg::NodeVisitor* nv)', 'mFramesHeld'],
    ['characterpreview.cpp', 'void operator()(osg::Node* node, osg::NodeVisitor* nv)', 'if (mRendered'],
    ['globalmap.cpp', 'void operator()(osg::Camera* node, osg::NodeVisitor* nv)', 'if (mRendered)'],
  ];
  for (const [file, sig, first] of cases) {
    const src = read('apps', 'openmw', 'mwrender', file);
    srcMatch(src, /#include <components\/misc\/hiddendraw\.hpp>/);
    const cb = body(src, sig);
    const at = cb.search(/if \(!Misc::hiddenDraw\(\)\.drawn\(\)\)\s*return;/);
    assert.ok(at > 0 && at < cb.indexOf(first), `${file}: asked before anything is counted`);
  }
});

const S2095 = fileURLToPath(new URL('../../wasm-build/mp-scenarios/s2095-hidden-tab-rests.mjs', import.meta.url));
test('s2095: it judges the drawn and the simulated frames apart, and can hide the page itself', existsSync(S2095) ? {} : { skip: 'wasm-build/ is not here' }, async () => {
  type Span = { s: number; drawn: number; pumped: number };
  const m = await import(S2095) as { FORCE: string; hiddenProblems: (x: { hidden: Span; shown: Span; backMs: number }) => string[] };
  const shown = { s: 5, drawn: 200, pumped: 200 };
  assert.deepEqual(m.hiddenProblems({ hidden: { s: 20, drawn: 20, pumped: 560 }, shown, backMs: 40 }), []);
  assert.equal(m.hiddenProblems({ hidden: { s: 20, drawn: 420, pumped: 420 }, shown, backMs: 40 }).length, 1); // before the fix
  assert.equal(m.hiddenProblems({ hidden: { s: 20, drawn: 1, pumped: 1 }, shown, backMs: 40 }).length, 2); // a stopped tab
  assert.equal(m.hiddenProblems({ hidden: { s: 20, drawn: 20, pumped: 560 }, shown: { s: 5, drawn: 5, pumped: 150 }, backMs: 1200 }).length, 2);
  const told: string[] = [];
  const doc = { hidden: false, dispatchEvent: (e: { type: string }) => told.push(e.type) };
  const force = new Function('document', 'Event', `return ${m.FORCE}`)(doc, class { constructor(public type: string) {} }) as (on: boolean) => boolean;
  assert.deepEqual([force(true), force(false), told], [true, false, ['visibilitychange', 'visibilitychange']]);
});
