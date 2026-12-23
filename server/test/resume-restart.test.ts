// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s175 (#149): a rolling restart threw every connected player out -- "resume token expired or
// unknown", then a spent login ticket. The tickets a graceful shutdown parks now reach the
// next process: once, unexpired, and never from a file a later boot could find again.

import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ResumeStore } from '../src/core/resume';

test('parked tickets survive a graceful restart, once', (t) => {
  const dir = tmpDir('resume-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'resume-tickets.json');

  const before = new ResumeStore(120);
  before.park('tok-a', { accountKey: 'a', accountName: 'A', charId: 'c1', cellKey: '-2,-9' });
  before.park('tok-b', { accountKey: 'b', accountName: 'B', charId: 'c2' });
  assert.equal(before.save(file), 2);

  const after = new ResumeStore(120);
  assert.equal(after.load(file), 2);
  assert.equal(existsSync(file), false, 'the file is deleted on read');
  assert.equal(after.claim('tok-a')?.charId, 'c1', 'the same character comes back');
  assert.equal(after.claim('tok-a'), undefined, 'still single-use');
  assert.equal(new ResumeStore(120).load(file), 0, 'a later boot finds nothing');
});

test('an expired or malformed ticket is not restored; a disabled store loads nothing', (t) => {
  const dir = tmpDir('resume-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'resume-tickets.json');
  writeFileSync(file, JSON.stringify([
    ['old', { accountKey: 'a', accountName: 'A', expiresAt: Date.now() - 1 }],
    ['bad', { accountName: 'no key', expiresAt: Date.now() + 60_000 }],
    ['ok', { accountKey: 'c', accountName: 'C', expiresAt: Date.now() + 60_000 }],
  ]));
  const s = new ResumeStore(120);
  assert.equal(s.load(file), 1);
  assert.equal(s.claim('ok')?.accountKey, 'c');
  writeFileSync(file, '[]');
  assert.equal(new ResumeStore(0).load(file), 0);
  assert.equal(new ResumeStore(120).save(join(dir, 'none.json')), 0, 'nothing parked, nothing written');
  assert.equal(existsSync(join(dir, 'none.json')), false);
});

// Finding 1562: who was playing as the last process stopped, for the steps their friends take before they are back.
test('who was here is known from the file once, also past the reconnect, and from no file that is old, foreign or broken', (t) => {
  const dir = tmpDir('resume-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'resume-tickets.json');
  const who = (text: string | undefined): (string | undefined)[] => {
    if (text !== undefined) writeFileSync(file, text);
    const s = new ResumeStore(300);
    s.load(file);
    const names = s.whoWasHere().map((x) => x.charId);
    assert.equal(s.whoWasHere().length, 0, 'once');
    return names;
  };
  const at = (min: number, o: object = {}): string => JSON.stringify([['tok', { accountKey: 'a', accountName: 'A', charId: 'c1', cellKey: '0,0', expiresAt: Date.now() + 300_000 - min * 60_000, ...o }]]);
  assert.deepEqual(who(at(0)), ['c1']);
  assert.deepEqual(who(at(20)), ['c1'], 'twenty minutes: no ticket is good any more');
  assert.deepEqual(who(at(24 * 60)), [], 'the file of a backup');
  assert.deepEqual(who(at(-24 * 60)), [], 'or of a clock that was wrong');
  assert.deepEqual(who(undefined), [], 'no file');
  for (const bad of ['', '{', at(0).slice(0, 60), 'null', '7', '{"a":1}', '[null,3,["t"],["t",null],[1,{}],["t",{}]]', at(0, { accountKey: 5 }), at(0, { expiresAt: 'soon' })]) assert.deepEqual(who(bad), [], bad);
});
