// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1820: the engine was linked to ask for 1.5 GiB of shared memory before it runs, on every machine.
// A small one refuses ("uncaught exception: out of memory": live 2026-12-17, 8 boots in 2 minutes) and
// the page could only offer a reload. The page now makes the memory: a small start on a small
// machine, and a smaller one in place when the wanted size is refused. The heap grows either way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const pageUrl = new URL('../../play/index.html', import.meta.url);
const linkUrl = new URL('../../wasm-build/link-openmw.sh', import.meta.url);
const page = existsSync(pageUrl) ? readFileSync(pageUrl, 'utf8') : '';
const link = existsSync(linkUrl) ? readFileSync(linkUrl, 'utf8') : '';
const opts = page && link ? {} : { skip: 'play/ and wasm-build/ are not part of the server image' };

type Made = { memory: unknown; mb: number; refused: number[] };
function helpers() {
  const m = /\/\*STARTMEM\*\/([\s\S]*?)\/\*END STARTMEM\*\//.exec(page);
  assert.ok(m, 'the STARTMEM block is in play/index.html');
  return new Function(m![1] + '; return { sizes: omwStartMemorySizes, make: omwStartMemory, max: OMW_MEM_MAX_PAGES };')() as {
    sizes(devMem: number, cores: number, search: string, step?: number): number[];
    make(sizes: number[], Memory: unknown): Made; max: number;
  };
}

test('page: a small machine starts small, the others keep 1.5 GiB with smaller sizes behind it', opts, () => {
  const { sizes } = helpers();
  assert.deepEqual(sizes(4, 8, ''), [512], 'a 4 GB machine (the low tier)');
  assert.deepEqual(sizes(2, 2, ''), [512]);
  assert.deepEqual(sizes(0, 4, ''), [512], 'Firefox tells no memory: four cores or fewer (the live machine)');
  assert.deepEqual(sizes(0, 2, ''), [512]);
  assert.deepEqual(sizes(8, 4, ''), [1536, 1024, 512], 'an 8 GB machine starts as before');
  assert.deepEqual(sizes(0, 8, ''), [1536, 1024, 512]);
  assert.deepEqual(sizes(0, 0, ''), [1536, 1024, 512], 'nothing known: as before');
  assert.deepEqual(sizes(8, 8, '?startmem=768'), [768, 512], 'QA');
  assert.deepEqual(sizes(8, 8, '?startmem=64'), [512], 'never below what the engine is linked for');
  // OT3-3641: after a run the browser killed.
  assert.deepEqual([-1, 0, 1, 2].map((step) => sizes(8, 8, '', step)[0]), [1536, 1536, 1024, 512]);
  assert.deepEqual(sizes(4, 8, '', 1), [512], 'a small machine has the smallest already');
  assert.deepEqual(sizes(8, 8, '?startmem=768', 2), [768, 512], 'by hand');
});

test('page: a refused size falls to the next in place; the engine gets the memory it made', opts, () => {
  const { make } = helpers();
  const asked: { initial: bigint; maximum: bigint; shared: boolean; address: string }[] = [];
  const Memory = function (this: unknown, d: (typeof asked)[0]) {
    asked.push(d);
    if (Number(d.initial) * 65536 > 600 * 1048576) throw new RangeError('could not allocate memory');
  };
  const r = make([1536, 1024, 512], Memory);
  assert.equal(r.mb, 512);
  assert.deepEqual(r.refused, [1536, 1024]);
  assert.ok(r.memory instanceof (Memory as unknown as new () => unknown));
  assert.deepEqual(asked[0], { initial: BigInt(24576), maximum: BigInt(262144), shared: true, address: 'i64' });
  const none = make([512], function () { throw new RangeError('no'); });
  assert.equal(none.memory, null, 'nothing fits: the engine asks itself, and its error path (retry, overlay) stands');
  assert.deepEqual(none.refused, [512]);
});

test('page and link agree: the linked minimum is the smallest start, the maximum is the linked one', opts, () => {
  const { sizes, max } = helpers();
  const initial = Number(/-sINITIAL_MEMORY=(\d+)/.exec(link)![1]);
  const maximum = Number(/MAX_MEMORY="\$\{OMW_MAX_MEMORY:-(\d+)\}"/.exec(link)![1]);
  assert.equal(initial, Math.min(...sizes(4, 4, '')) * 1048576, 'a memory smaller than the wasm declares does not link');
  assert.equal(max, maximum / 65536, 'a shared memory with a larger maximum does not link');
});

test('page: the memory is made right before openmw.js loads', opts, () => {
  srcMatch(page, /function start\(\)\{\s*try \{ omwGiveStartMemory\(\); \} catch \(e\) \{\}\s*(?:try \{ omwBootWatch\(\); \} catch \(e\) \{\}\s*)?document\.body\.appendChild\(s\); \}/);
  srcMatch(page, /if \(demo\) demo\.then\(start\); else start\(\);/);
  srcMatch(page, /Module\.wasmMemory = r\.memory/);
});
