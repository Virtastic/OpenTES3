// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2582 (OT3-3448): when the browser's graphics process dies, "tell me when this work is done" is refused.
// emdawnwebgpu's wgpuQueueOnSubmittedWorkDone listens for the answer "done" alone, so the refusal was an uncaught
// exception on the page, and the engine went on waiting. The scene asks for itself (omw_wg_work_done_js) and hears both.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';

const WB = join(import.meta.dirname, '..', '..', 'wasm-build');
const opts = existsSync(join(WB, 'webgpu', 'wgpu_scene.cpp')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(WB, ...p), 'utf8');
const bare = (s: string) => s.replace(/\/\/[^\n]*/g, '');

type Queue = { onSubmittedWorkDone?: () => Promise<unknown> };

/** What the engine is told, and what the page would have logged as an uncaught exception. */
async function ask(queue: Queue | undefined, abort = false): Promise<{ told: number[][]; uncaught: string[] }> {
  const src = read('webgpu', 'wgpu_scene.cpp');
  const head = 'EM_JS(void, omw_wg_work_done_js, (const void* queuePtr, int asker), {';
  const at = src.indexOf(head);
  assert.ok(at >= 0, 'the scene asks the browser itself');
  const js = src.slice(at + head.length, src.indexOf('\n});', at)).replace(/\s*\n\s*/g, ' '); // the preprocessor makes it one line
  const told: number[][] = [], uncaught: string[] = [];
  const hear = (e: unknown) => { uncaught.push(String(e)); };
  process.on('unhandledRejection', hear);
  try {
    const WebGPU = { getJsObject: (p: number) => (p === 64 ? queue : undefined) };
    const fn = new Function('WebGPU', 'ABORT', '_omw_wg_work_done', `return function (queuePtr, asker) { ${js} };`)(
      WebGPU, abort, (asker: number, ok: number) => { told.push([asker, ok]); }) as (q: bigint, asker: number) => void;
    fn(queue ? 64n : 0n, 1);
    for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  } finally {
    process.off('unhandledRejection', hear);
  }
  return { told, uncaught };
}

test('2582: no question to the browser\'s queue goes unheard when it is refused', opts, () => {
  for (const f of readdirSync(join(WB, 'webgpu')).filter((n) => /\.(cpp|hpp)$/.test(n)))
    srcNoMatch(bare(read('webgpu', f)), /wgpuQueueOnSubmittedWorkDone\s*\(/, `${f}: its glue has no ear for a refusal`);
});

test('2582: the engine is told "done", and "not done" when the graphics process died; nothing is left uncaught', opts, async () => {
  const died = Object.assign(new Error('A valid external Instance reference no longer exists.'), { name: 'OperationError' });
  assert.deepEqual(await ask({ onSubmittedWorkDone: () => Promise.resolve() }), { told: [[1, 1]], uncaught: [] });
  assert.deepEqual(await ask({ onSubmittedWorkDone: () => Promise.reject(died) }), { told: [[1, 0]], uncaught: [] });
  assert.deepEqual(await ask(undefined), { told: [[1, 0]], uncaught: [] }, 'the device went before the question');
  assert.deepEqual(await ask({}), { told: [[1, -1]], uncaught: [] }, 'a browser without the question has refused nothing');
  assert.deepEqual(await ask({ onSubmittedWorkDone: () => Promise.resolve() }, true), { told: [], uncaught: [] }, 'an engine that has ended is not called');
});

test('2582: "not done" ends the wait of whoever asked, and is no reading', opts, () => {
  const src = bare(read('webgpu', 'wgpu_scene.cpp'));
  srcMatch(src, /whenWorkDone\(FrameWatch, \[\]\(int ok\) \{\s*if \(ok > 0\)\s*omw::wg::lost::gTrail\.finished\(emscripten_get_now\(\)\);\s*else if \(ok < 0\)\s*omw::wg::lost::gTrail\.notAsked\(\);\s*else\s*omw::wg::lost::gTrail\.gaveUp\(\);/);
  srcMatch(src, /whenWorkDone\(GpuTimeEstimate, \[\]\(int ok\) \{[^}]*gpuDonePending = false;\s*if \(ok > 0\)\s*scene\.gpuWindow\.latency\(/);
  srcMatch(src, /EMSCRIPTEN_KEEPALIVE void omw_wg_work_done\(int asker, int ok\)/);
});

test('2582: the scenario that crashes the graphics process is red again for an uncaught exception', opts, () => {
  srcNoMatch(read('mp-scenarios', 's2135-graphics-card-comes-back.mjs'), /jsErrors\s*=/);
});
