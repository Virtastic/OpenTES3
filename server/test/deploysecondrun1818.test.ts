// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1818: the deploy run a second time, because the first was cut off or by mistake, must not lose the way back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { FakeHost, NEW, OLD, OLDER, both, skipNoDeploy as skip } from './fakehost';

test('finding 1818: a second run of the same deploy keeps the old version as :prev', skip, () => {
  const h = new FakeHost();
  for (const run of ['first', 'second']) {
    const r = h.deploy(); assert.equal(r.status, 0, `${run}: ${r.out}`);
    assert.deepEqual(h.serves(), both(NEW), run); assert.deepEqual(h.tagged('prev'), both(OLD), `${run}: the way back is the version from before the release`);
  }
});

test('finding 1818: containers that were stopped when the first run was cut off are the old version, not "a first deploy"', skip, () => {
  const h = new FakeHost();
  const first = h.deploy();
  const stop = first.calls.split('\n').filter((l) => /^ssh \d+:/.test(l)).find((l) => l.includes('backup-sqlite'))!;
  const at = Number(/^ssh (\d+)/.exec(stop)![1]);
  const g = new FakeHost(); g.deploy([], { FAKE_DIE_AT: `${at}:before` });
  assert.deepEqual(g.serves(), both('stopped'), 'cut off at the backup');
  const r = g.deploy(); assert.equal(r.status, 0, r.out);
  assert.deepEqual(g.tagged('prev'), both(OLD)); srcMatch(r.calls, /backup-sqlite\.mjs/, 'the databases are backed up in the second run too');
  assert.ok(!/first deploy/.test(r.out), r.out);
});

test('finding 1818: cut off between the two starts, the second run keeps both old images', skip, () => {
  const h = new FakeHost(); h.tags('host', 'prev', OLD); h.tags('host', 'prod', NEW); h.runs({ engine: OLD, peer: NEW });
  const r = h.deploy(); assert.equal(r.status, 0, r.out);
  assert.deepEqual(h.serves(), both(NEW)); assert.deepEqual(h.tagged('prev'), both(OLD));
});

test('finding 1818: a release that changes only the server still has the running pair as its way back', skip, () => {
  const h = new FakeHost(); h.tags('local', 'prod', { engine: OLD, peer: NEW });
  const r = h.deploy([], {}, []); assert.equal(r.status, 0, r.out);
  assert.deepEqual(h.tagged('prev'), both(OLD), `not the engine of ${OLDER}`);
});
