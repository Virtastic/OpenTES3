// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1510 (UA1 step 3): a WebGL2 boot starts the engine's fast uniform leaf, ?glleaf=0 keeps
// OSG's walk. The leaf is a cull visitor prototype that main() clones when it makes the viewer,
// so the call must run from Module.onRuntimeInitialized (omwRendererEngineReady), never later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { pageFn } from './pagecut';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const leaf = (): Any => {
  const src = pageFn(html, 'omwGlLeafStart');
  assert.ok(src, 'omwGlLeafStart is missing from play/index.html');
  return new Function(`${src}; return omwGlLeafStart;`)();
};

test('omwGlLeafStart: on for WebGL2, off by ?glleaf=0 or the flag, never on a WebGPU boot', opts, () => {
  const f = leaf();
  let calls = 0;
  const M = { _omw_gl_fastleaf_start: () => { calls++; return 1; } };
  assert.equal(f(M, null, '?nomw', undefined), 'on');
  assert.equal(f(M, { chosen: 'webgl2' }, '', undefined), 'on');
  assert.equal(calls, 2);
  assert.equal(f(M, { chosen: 'webgpu' }, '', undefined), 'webgpu');
  assert.equal(f(M, null, '?nomw&glleaf=0', undefined), 'off');
  assert.equal(f(M, null, '?glleaf=0&x=1', undefined), 'off');
  assert.equal(f(M, null, '?glleaf=01', undefined), 'on', 'only the exact value turns it off');
  assert.equal(f(M, null, '', false), 'off');
  assert.equal(calls, 3, 'off and webgpu never call the engine');
  assert.equal(f({}, null, '', undefined), 'absent');
  assert.equal(f({ _omw_gl_fastleaf_start: () => 0 }, null, '', undefined), 'refused');
  assert.equal(f({ _omw_gl_fastleaf_start: () => { throw new Error('x'); } }, null, '', undefined), 'threw');
});

test('the leaf starts from omwRendererEngineReady, on both WebGL2 exits, before main()', opts, () => {
  const ready = /window\.omwRendererEngineReady = function\(M\)\{([\s\S]*?)\n   \};/.exec(html);
  assert.ok(ready, 'omwRendererEngineReady not found');
  const body = ready[1]!;
  srcMatch(body, /omwGlLeafStart\(M, r, location\.search, window\.__omwGlLeaf\)/);
  srcMatch(body, /if \(!r \|\| r\.chosen !== 'webgpu'\) \{ glLeaf\(\); return; \}/);
  srcMatch(body, /r\.reason = 'engine-without-webgpu';[\s\S]*?glLeaf\(\);\s*return;/);
  assert.ok(body.indexOf('glLeaf()') < body.indexOf('_omw_webgpu_start()'), 'never after WebGPU starts');
  // onRuntimeInitialized runs before emscripten's callMain: that is where the viewer is made.
  const init = html.indexOf('onRuntimeInitialized: function(){');
  assert.ok(init > 0 && html.indexOf('omwRendererEngineReady(Module)', init) > init);
  assert.equal((html.match(/_omw_gl_fastleaf_start\(/g) || []).length, 1, 'one caller');
});
