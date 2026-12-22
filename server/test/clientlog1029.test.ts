// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1029: what the players' browsers say for the log has a limit in bytes, for each address and for all
// together, and it was first come, first served: with 200 players the renderer's counters filled it and the line that
// said why a page died was the one thrown away. Errors and warnings have room of their own; counters come once a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { clientLogBytesAllowed, clientLogRoute, clientLogRepeats } from '../src/net/http';
import { metrics } from '../src/metrics';

const min = 60_000;
let clock = Date.now() + 10 * min; // each test further on than the last, so that the shared room is full again
const later = (): number => (clock += 60 * min);

test('1029: 200 pages that fill the room with chatter, and an error of any of them is still logged', () => {
  const now = later();
  for (let i = 0; i < 200; i++) for (let k = 0; k < 40; k++) clientLogBytesAllowed(`198.51.100.${i}`, 2000, now, 'info');
  assert.equal(clientLogBytesAllowed('192.0.2.1', 2000, now, 'info'), false, 'the room for chatter is used up');
  for (let i = 0; i < 200; i++) assert.equal(clientLogBytesAllowed(`198.51.100.${i}`, 500, now, i % 2 ? 'error' : 'warn'), true, `page ${i}`);
});

test('1029: a page that used up its own room with chatter still gets its error through', () => {
  const now = later();
  while (clientLogBytesAllowed('203.0.113.1', 1000, now, 'info'));
  assert.equal(clientLogBytesAllowed('203.0.113.1', 1000, now, 'error'), true);
});

test('1029: errors have a limit too, for one address and for all, and use what the chatter left before any is dropped', () => {
  let now = later(), one = 0, all = 0;
  while (clientLogBytesAllowed('203.0.113.2', 1000, now, 'error')) one += 1000;
  assert.ok(one > 64 * 1024 && one <= 128 * 1024, `${one} bytes from one address`);
  now = later();
  for (let i = 0; i < 1000; i++) for (let k = 0; k < 40; k++) if (clientLogBytesAllowed(`2001:db8::${i}`, 2000, now, 'error')) all += 2000;
  assert.ok(all > 1024 * 1024 && all <= 2 * 1024 * 1024, `${all} bytes from all`);
});

test('1029: the renderer\'s counters: the first three of a page, then one a minute; nothing else is held back', () => {
  const now = later(), perf = '[gpu] perf frame 3767 (137 frames, 5.0 s): per frame draws=87.0', frame = '[gpu] frame 5042: draws=183 skipped=0';
  const kept = (session: string, text: string): number => { let n = 0; for (let s = 0; s < 600; s += 5) if (!clientLogRepeats('203.0.113.3', session, text, now + s * 1000)) n++; return n; };
  assert.equal(kept('a', perf), 12);
  assert.equal(kept('b', perf), 12, 'another page of the same address');
  assert.equal(kept('a', frame), 12, 'another kind of the same page');
  for (const t of ['[telemetry] fps=60', '[gpu] device lost: unknown', '[gpu] perf frame 9: error in the pass', '[mem] warn heap'])
    assert.equal(kept('a', t), 120, t);
});

test('1029: on the wire: a household of eight is not refused, and what is left out is counted by its reason', async (t) => {
  const srv = createServer((q, r) => { if (!clientLogRoute(q, r, q.url ?? '')) r.end(); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => srv.close(r)));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/clientlog`;
  const post = async (session: string, lines: string[]) => (await fetch(url, { method: 'POST', body: JSON.stringify({ session, lines }) })).status;
  const thinned = () => metrics.clientLogThinned.get() ?? 0;
  const before = thinned();
  for (let i = 0; i < 32; i++) assert.equal(await post(`s${i % 8}`, ['[gpu] perf frame 1 (60 frames, 5.0 s): per frame draws=1']), 204, `post ${i}`);
  assert.equal(thinned() - before, 8, 'eight pages, four each, three kept');
});
