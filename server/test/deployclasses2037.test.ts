// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2037: [sharing] scriptClasses goes on with this release, and the version live before it has faults with it on. It
// is written with the pin while the server is stopped, and goes back with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { CONFIG, FakeHost, NEW, OLD, both, skipNoDeploy as skip } from './fakehost';

const now = CONFIG.replace(OLD, NEW).replace('scriptClasses = false', 'scriptClasses = true');
test('finding 2037: on with the new images, and off again with the old ones, whichever way back', skip, () => {
  const h = new FakeHost(); const r = h.deploy(['--script-classes', 'on']);
  assert.equal(r.status, 0, r.out); assert.equal(h.config(), now); assert.equal(readFileSync(join(h.state, 'checked.toml'), 'utf8'), now, 'checked as it will be');
  assert.equal(h.deploy(['--rollback', OLD]).status, 0); assert.equal(h.config(), CONFIG);
  const g = new FakeHost(); g.gate = 1; assert.equal(g.deploy(['--script-classes', 'on']).status, 1); assert.deepEqual(g.serves(), both(OLD)); assert.equal(g.config(), CONFIG);
});
test('finding 2037: a second run and then the way back: still the file from before the release', skip, () => {
  const h = new FakeHost(); for (let i = 0; i < 2; i++) assert.equal(h.deploy(['--script-classes', 'on']).status, 0);
  assert.equal(h.deploy(['--rollback', OLD]).status, 0); assert.equal(h.config(), CONFIG);
});
test('finding 2037: one line, wherever the table is, or a table of its own', skip, () => {
  const engine = `[engine]\npin = "${OLD}"\n`;
  for (const [before, after] of [
    [`[sharing]\nother = 1\n${engine}`, `[sharing]\nscriptClasses = true\nother = 1\n${engine}`],
    [`${engine}  [sharing] # who shares\nscriptClasses=false # off\n[x]\nscriptClasses = false\n`, `${engine}  [sharing] # who shares\nscriptClasses= true # off\n[x]\nscriptClasses = false\n`],
    [engine, `${engine}\n[sharing]\nscriptClasses = true\n`],
  ] as const) {
    const h = new FakeHost(); writeFileSync(h.cfg, before); const r = h.deploy(['--script-classes', 'on']);
    assert.equal(r.status, 0, r.out); assert.equal(h.config(), after.replace(OLD, NEW));
  }
});
test('finding 2037: --script-classes alone, or with a word it does not know, is refused', skip, () => {
  const h = new FakeHost();
  const a = h.deploy(['--script-classes', 'on'], {}, ['--config-path', h.cfg]); assert.equal(a.status, 2); srcMatch(a.out, /needs --set-pin/);
  assert.equal(h.deploy(['--script-classes', 'yes']).status, 2);
});
