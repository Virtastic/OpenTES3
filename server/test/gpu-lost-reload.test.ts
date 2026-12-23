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
function run(syncIdle: ((ms: number) => Promise<boolean>) | undefined, net?: (u: string, o: any) => Promise<unknown>, waits: number[] = []) {
  const m = /\/\*GPURELOAD\*\/([\s\S]*?)\/\*END GPURELOAD\*\//.exec(html);
  assert.ok(m, 'GPURELOAD block present');
  const calls: string[] = [];
  const win: any = { __omwSyncIdle: syncIdle };
  const loc = { pathname: '/index.html', reload: () => calls.push('reload:' + String(win.__omwAllowLeave)) };
  // The page's timers run at once, in order.
  const later = (f: () => void, ms: number) => { waits.push(ms); return setImmediate(f); };
  new Function('window', 'location', 'fetch', 'setTimeout', 'clearTimeout', 'document', m[1]!)(win, loc, net ?? (async () => ({ status: 200 })), later, clearImmediate, { getElementById: () => null });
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
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, ['reload:true']);
});

test('GPU-lost reload still reloads without the sync helper', opts, async () => {
  const { win, calls } = run(undefined);
  win.__omwGpuReload();
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, ['reload:true']);
});

test('finding 823: after sleep the GPU is lost before the network is back: the reload waits for the server', opts, async () => {
  const answers = ['offline', 'offline', 'hangs', 503, 200];
  const asked: string[] = [], waits: number[] = [];
  const net = async (url: string, o: any) => {
    asked.push(url);
    assert.equal(o.cache, 'no-store', 'a cached answer says nothing about the network');
    const a = answers[Math.min(asked.length - 1, answers.length - 1)];
    if (a === 'offline') throw new TypeError('Failed to fetch');
    if (a === 'hangs') return new Promise((_ok, no) => o.signal.addEventListener('abort', () => no(new Error('aborted'))));
    return { status: a };
  };
  const { win, calls } = run(undefined, net, waits);
  win.__omwGpuReload();
  for (let i = 0; i < 60; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, ['reload:true']);
  assert.deepEqual(asked, Array(5).fill('/index.html'));
  // A server that only ever answers with an error does not hold the page for good.
  const bad = run(undefined, async () => ({ status: 503 }), waits);
  bad.win.__omwGpuReload();
  for (let i = 0; i < 200; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(bad.calls, ['reload:true']);
});

test('both GPU-lost paths use the guarded reload', opts, () => {
  const lost = html.slice(html.indexOf("canvas.addEventListener('webglcontextlost'"));
  srcMatch(lost.slice(0, 900), /__omwGpuReload\(\)/);
  const fail = html.slice(html.indexOf('window.omwWebGpuFail = function'));
  const body = fail.slice(0, fail.indexOf('\n   };'));
  srcMatch(body, /__omwGpuReload\(\)/);
  srcMatch(body, /if \(window\.__omwGpuReload\) window\.__omwGpuReload\(\)/);
});
