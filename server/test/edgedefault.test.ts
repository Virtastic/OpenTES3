// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Microsoft Edge starts on WebGPU by the server's default. The harness has Chrome and Firefox only, so this is our own half of it:
// the page's whole selection with the names Edge gives itself. It says nothing about Edge's own WebGPU: that needs a person with Edge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { boot, gpu, HW, indexUrl } from './rendererboot';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const tail = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';
const EDGE = { Windows: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${tail}`, macOS: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${tail}`, Linux: `Mozilla/5.0 (X11; Linux x86_64) ${tail}` };
const onlyEdge = { webgpu: 'default', webgpuFor: ['edge'] }, notEdge = { webgpu: 'default', webgpuFor: ['chrome-desktop', 'firefox'] };
const start = async (userAgent: string, policy: object, card: unknown) => {
  // The address of a player: no ?renderer=. The policy is what GET /worlds answers.
  const b = boot('', { policy, worlds: async () => ({ worlds: [], renderer: policy }), globals: { navigator: { userAgent, gpu: card } } });
  return { b, d: await b.g.omwSelectRenderer() };
};

for (const [os, ua] of Object.entries(EDGE)) {
  test(`Edge on ${os}: WebGPU by the server's default, under its own name`, opts, async () => {
    const { b, d } = await start(ua, onlyEdge, HW());
    assert.deepEqual([d.chosen, d.source, !!d.fellBack], ['webgpu', 'policy', false]);
    assert.match(b.counted.join('\n'), /^\[renderer\] boot to=webgpu .*fam=edge/m, 'the line that proves it in the live log');
    assert.equal((await start(ua, notEdge, HW())).d.chosen, 'webgl2', 'it is not taken for Chrome');
  });
}

test('Edge without a graphics adapter plays on WebGL2 and says why', opts, async () => {
  const { b, d } = await start(EDGE.Windows, onlyEdge, gpu(null));
  assert.deepEqual([d.chosen, d.fellBack], ['webgl2', true]);
  assert.match(b.counted.join('\n'), /^\[renderer\] boot to=webgl2 why=\S+ fam=edge/m);
});
