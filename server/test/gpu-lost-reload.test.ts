// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 168: the page's reload after a lost GPU passes its own beforeunload guard and
// waits for the save flush; neither GPU-lost path calls a bare location.reload().

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

/* eslint-disable @typescript-eslint/no-explicit-any */
function run(syncIdle: ((ms: number) => Promise<boolean>) | undefined) {
  const m = /\/\*GPURELOAD\*\/([\s\S]*?)\/\*END GPURELOAD\*\//.exec(html);
  assert.ok(m, 'GPURELOAD block present');
  const calls: string[] = [];
  const win: any = { __omwSyncIdle: syncIdle };
  const loc = { reload: () => calls.push('reload:' + String(win.__omwAllowLeave)) };
  new Function('window', 'location', m[1]!)(win, loc);
  return { win, calls };
}

test('GPU-lost reload sets __omwAllowLeave before reloading, after the flush', opts, async () => {
  let release!: (v: boolean) => void;
  const { win, calls } = run(() => new Promise<boolean>((r) => { release = r; }));
  win.__omwGpuReload();
  assert.equal(win.__omwAllowLeave, true);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [], 'waits for the save flush');
  release(true);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, ['reload:true']);
});

test('GPU-lost reload still reloads without the sync helper', opts, () => {
  const { win, calls } = run(undefined);
  win.__omwGpuReload();
  assert.deepEqual(calls, ['reload:true']);
});

test('both GPU-lost paths use the guarded reload', opts, () => {
  const lost = html.slice(html.indexOf("canvas.addEventListener('webglcontextlost'"));
  srcMatch(lost.slice(0, 900), /__omwGpuReload\(\)/);
  const fail = html.slice(html.indexOf('window.omwWebGpuFail = function'));
  const body = fail.slice(0, fail.indexOf('\n   };'));
  srcMatch(body, /__omwGpuReload\(\)/);
  srcMatch(body, /if \(window\.__omwGpuReload\) window\.__omwGpuReload\(\)/);
});
