// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-557: a conversation a graceful restart cut has its ActorDisposition replayed from the
// client's outbox into the NEXT process. The dropped-talk note that admits that replay
// (quests.takeDroppedTalk) was memory only, so the replay was refused and the disposition the talk
// earned was lost on every deploy. The live notes now cross a graceful restart: once, in the window.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Quests, type QuestCtx } from '../src/core/quests';
import type { Player } from '../src/core/players';

const pl = (id: number, charId: string): Player => ({ id, name: 'N', charId, accountKey: 'acct' } as unknown as Player);
const mkQuests = (): Quests => new Quests({} as unknown as QuestCtx);
type Locks = Map<string, Map<number, { cellKey: string; ref: unknown; at: number }>>;
const talking = (q: Quests, refKey: string, playerId: number): void => {
  const locks = (q as unknown as { dialogueLocks: Locks }).dialogueLocks;
  locks.set(refKey, new Map([[playerId, { cellKey: '-2,-9', ref: {}, at: 0 }]]));
};

test('a talk the shutdown cut is admitted once by the next process, inside the window', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'droptalk-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'dropped-talks.json');
  const now = 1_000_000_000_000;

  const before = mkQuests();
  talking(before, 'c:191:0', 7);
  before.noteDroppedTalks(pl(7, 'char-a'), now); // close() disconnects every session first
  assert.equal(before.saveDroppedTalks(file, now + 1000), 1);

  const after = mkQuests();
  assert.equal(after.takeDroppedTalk('c:191:0', 'char-a', now + 5000), false, 'nothing loaded yet: refused (the old behaviour)');
  assert.equal(after.loadDroppedTalks(file, now + 5000), 1);
  assert.equal(existsSync(file), false, 'the file is deleted on read');
  assert.equal(after.takeDroppedTalk('c:191:0', 'char-b', now + 5000), false, 'another character: refused');
  assert.equal(after.takeDroppedTalk('c:191:0', 'char-a', now + 5000), true, 'the replay is admitted');
  assert.equal(after.takeDroppedTalk('c:191:0', 'char-a', now + 5000), false, 'once');
  assert.equal(mkQuests().loadDroppedTalks(file, now), 0, 'a later boot finds nothing');
});

test('an expired note is neither saved nor loaded; garbage loads nothing; none writes no file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'droptalk-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'dropped-talks.json');
  const now = 1_000_000_000_000;

  const q = mkQuests();
  talking(q, 'c:1:0', 1);
  q.noteDroppedTalks(pl(1, 'c'), now);
  assert.equal(q.saveDroppedTalks(file, now + 121_000), 0, 'past the 120 s window');
  assert.equal(existsSync(file), false);

  writeFileSync(file, JSON.stringify({ v: 1, talks: [['c|c:1:0', now - 200_000], ['nobar', now], [5, now], ['c|c:2:0', 'x']] }));
  assert.equal(mkQuests().loadDroppedTalks(file, now), 0);
  writeFileSync(file, 'nope');
  assert.equal(mkQuests().loadDroppedTalks(file, now), 0);
  writeFileSync(file, JSON.stringify({ v: 2, talks: [['c|c:1:0', now]] }));
  assert.equal(mkQuests().loadDroppedTalks(file, now), 0);
});
