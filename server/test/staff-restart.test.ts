// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-323: /restart <minutes> -- <reason>: a broadcast countdown, joins refused (retryable) in the
// last 30 s, then the graceful restart path; /restart cancel stops it. Owner only, audited.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { RestartCountdown, unsavedWords } from '../src/core/restart';
import { staffRig } from './staff-drill.test';
import type { Player } from '../src/core/players';

function clock() {
  let now = 1_000_000;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let seq = 0;
  const said: string[] = [];
  const restarts: string[] = [];
  const lost: { words?: string } = {}; // OT3-3767
  const cd = new RestartCountdown({
    now: () => now,
    setTimer: (fn, ms) => { timers.set(++seq, { at: now + ms, fn }); return seq; },
    clearTimer: (t) => { timers.delete(t as number); },
    broadcast: (t) => said.push(t.text),
    restart: (r) => restarts.push(r),
    unsaved: () => lost.words,
  });
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      timers.delete(next[0]); now = next[1].at; next[1].fn();
    }
    now = end;
  };
  return { cd, said, restarts, advance, timers, lost };
}

test('countdown: broadcasts at the start and the marks, refuses joins only in the last 30 s, then restarts once', () => {
  const c = clock();
  assert.equal(c.cd.start(5 * 60_000, 'peer update', 'Own'), true);
  assert.equal(c.cd.start(60_000, 'again', 'Own'), false, 'one countdown at a time');
  srcMatch(c.said[0]!, /^Server restart in 5 min: peer update\. You will be reconnected automatically/);
  c.advance(4 * 60_000 + 29_000);
  assert.deepEqual(c.said.map((s) => /in (\S+ \S+):/.exec(s)?.[1]), ['5 min', '3 min', '2 min', '1 min']);
  assert.equal(c.cd.refusal(), undefined, '31 s left: joins still admitted');
  c.advance(1000);
  srcMatch(c.cd.refusal()!, /restarting; you will be let in automatically/);
  assert.equal(c.restarts.length, 0);
  c.advance(30_000);
  assert.deepEqual(c.said.slice(-3).map((s) => s.slice(0, 26)), ['Server restart in 30 s: pe', 'Server restart in 10 s: pe', 'Restarting now. You will b']);
  assert.deepEqual(c.restarts, ['/restart by Own: peer update']);
});

test('countdown: cancel clears every timer and tells the players', () => {
  const c = clock();
  c.cd.start(2 * 60_000, 'x', 'Own');
  assert.equal(c.cd.cancel()?.by, 'Own');
  assert.equal(c.timers.size, 0);
  srcMatch(c.said.at(-1)!, /cancelled/);
  c.advance(10 * 60_000);
  assert.deepEqual(c.restarts, []);
  assert.equal(c.cd.refusal(), undefined);
  assert.equal(c.cd.cancel(), undefined);
});

test('/restart: owner only, needs a reason, status and cancel, audited', async () => {
  const c = clock();
  const x = staffRig({ restart: c.cd });
  const owner = { ...x.staff, rank: 3 } as Player;
  assert.equal((await x.run('restart 5 -- update')).outcome, 'refused', 'a moderator cannot');
  assert.equal((await x.admin.execRec(owner, 'restart', ['5'])).outcome, 'error', 'a reason is required');
  assert.equal((await x.admin.execRec(owner, 'restart', ['999', '--', 'x'])).outcome, 'error');
  const r = await x.admin.execRec(owner, 'restart', ['5', '--', 'peer', 'update']);
  assert.equal(r.outcome, 'ok', r.message);
  srcMatch(r.message, /Restart in 5 min .*reconnect|redial automatically/);
  srcMatch((await x.admin.execRec(owner, 'restart', [])).message, /^Restart at .* by Mod: peer update\.$/);
  assert.equal((await x.admin.execRec(owner, 'restart', ['1', '--', 'y'])).outcome, 'error', 'already counting down');
  const can = await x.admin.execRec(owner, 'restart', ['cancel']);
  assert.equal(can.outcome, 'ok', can.message);
  assert.equal((await x.admin.execRec(owner, 'restart', ['cancel'])).outcome, 'error');
  const rows = x.rows().filter((e) => e.cmd === 'restart' && e.outcome === 'ok' && (e.fields?.cancel || e.fields?.minutes));
  assert.equal(rows.length, 2, 'the start and the cancel (status is a read)');
  assert.equal(rows.at(-1)!.reason, 'peer update');
  assert.equal(rows[0]!.fields?.cancel, true);
});

test('OT3-3767: a restart that would lose something is refused with the number, unless it is said; one that is counting is called off', async () => {
  assert.equal(unsavedWords({ characters: 0, places: 0 }), undefined);
  assert.equal(unsavedWords({ characters: 1, places: 2 }), '1 character and 2 places');
  const c = clock(), x = staffRig({ restart: c.cd, unsaved: () => c.lost.words });
  const owner = { ...x.staff, rank: 3 } as Player;
  c.lost.words = '3 characters';
  const no = await x.admin.execRec(owner, 'restart', ['5', '--', 'update']);
  assert.equal(no.outcome, 'error');
  srcMatch(no.message, /^No restart: 3 characters cannot be saved now/);
  assert.equal(c.cd.pending, undefined);
  assert.deepEqual(c.said, [], 'the players hear nothing of it');
  assert.equal((await x.admin.execRec(owner, 'restart', ['5', 'force', '--', 'update'])).outcome, 'ok');
  c.advance(5 * 60_000);
  assert.equal(c.restarts.length, 1);

  const d = clock(); // saves begin to fail while it counts
  d.cd.start(60_000, 'update', 'Own');
  d.lost.words = '1 place';
  d.advance(60_000);
  assert.deepEqual(d.restarts, []);
  srcMatch(d.said.at(-1)!, /cancelled/);
  assert.equal(d.cd.pending, undefined);
});

import { startServer } from '../src/server';
import { TestClient, tmpDataDir, MANIFEST } from './helpers';

test('on the wire: inside the last 30 s a joiner is refused with the retryable SHUTDOWN; cancel reopens', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const owner = { id: -1, name: 'Own', accountKey: 'own', charId: '', rank: 3, inWorld: false, peer: { disconnect: () => {}, sendEvent: () => {} } } as unknown as Player;
  const r = await server.admin.execRec(owner, 'restart', ['0.5', '--', 'test']);
  t.after(() => void server.admin.execRec(owner, 'restart', ['cancel'])); // never let the SIGTERM fire in the test runner
  assert.equal(r.outcome, 'ok', r.message);
  const late = await TestClient.connect(server.port);
  late.hello(MANIFEST);
  const bye = await late.waitJson('SessionDisconnect');
  assert.equal(bye['code'], 'SHUTDOWN');
  assert.equal(bye['recovering'], true, 'the client keeps redialling past its first-dial grace');
  srcMatch(String(bye['detail']), /restarting; you will be let in automatically/);
  late.close();
  assert.equal((await server.admin.execRec(owner, 'restart', ['cancel'])).outcome, 'ok');
  const after = await TestClient.connect(server.port);
  t.after(() => after.close());
  assert.ok((await after.joinAsNew('AfterCancel'))['playerId']);
});
