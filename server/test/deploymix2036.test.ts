// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2036: page, simulator and server are one release. Two images of different commits, or one new and one old container,
// must not go live as if they were a pair: the pin only knows the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { FakeHost, NEW, OLD, both, skipNoDeploy as skip } from './fakehost';

test('finding 2036: images of two commits are refused before anything is touched, in the dry run too', skip, () => {
  const h = new FakeHost();
  h.revision(NEW, 'aaaa11112222', 'bbbb11112222');
  for (const args of [[], ['--dry-run']]) {
    const r = h.deploy(args); assert.equal(r.status, 1, r.out);
    srcMatch(r.out, /aaaa11112222.*bbbb11112222/); srcNoMatch(r.calls, /docker\[host\] (tag|load)| stop /);
  }
  assert.equal(h.deploy(['--mixed-commits']).status, 0, 'one half alone, on purpose');
});
test('finding 2036: one image without its commit beside one with it is no pair either; the same commit is said', skip, () => {
  const h = new FakeHost();
  h.revision(NEW, 'aaaa11112222', ''); assert.equal(h.deploy().status, 1);
  h.revision(NEW, 'aaaa11112222'); const r = h.deploy(); assert.equal(r.status, 0, r.out); srcMatch(r.out, /both images are commit aaaa11112222/);
});
test('OT3-3656: two images that both say "unknown", or were built from changed files, are not one known release', skip, () => {
  for (const c of ['unknown', 'unknown-dirty', 'aaaa11112222-dirty']) {
    const h = new FakeHost(); h.revision(NEW, c); const r = h.deploy(); assert.equal(r.status, 1, r.out);
    srcMatch(r.out, /nobody can say what they were built from/); srcNoMatch(r.calls, /docker\[host\] (tag|load)| stop /);
    assert.equal(h.deploy([], { ALLOW_DIRTY: '1' }).status, 0, 'on purpose');
  }
});
test('finding 2036: build-prod.sh writes the commit into both images', skip, () => {
  const h = new FakeHost();
  const r = spawnSync('bash', [join(import.meta.dirname, '..', '..', 'deploy', 'build-prod.sh'), '--dry-run'], { encoding: 'utf8', env: { ...process.env, MWDATA_DIR: h.dir } });
  assert.equal(r.stdout.match(/--label opentes3\.commit=\w+/g)?.length, 2, r.stdout + r.stderr);
});
test('finding 2036: a rollback in which only one container could be replaced is not called healthy', skip, () => {
  const h = new FakeHost(); assert.equal(h.deploy().status, 0);
  const r = h.deploy(['--rollback', OLD], { FAKE_FAIL: `up-engine-sha256:${OLD}e0` });
  assert.equal(r.status, 3, r.out); srcMatch(r.out, /do not run the old images/);
  const g = new FakeHost(); g.gate = 1; const auto = g.deploy([], { FAKE_FAIL: `up-peer-sha256:${OLD}f0` });
  assert.equal(auto.status, 3, auto.out); srcNoMatch(auto.out, /previous images healthy/);
});
test('finding 2036: a new game container beside the old front page is not a finished deploy: back to the old pair', skip, () => {
  const h = new FakeHost(); const r = h.deploy([], { FAKE_FAIL: `up-engine-sha256:${NEW}e0` });
  assert.equal(r.status, 1, r.out); assert.deepEqual(h.serves(), both(OLD)); assert.equal(h.pin(), OLD);
});
