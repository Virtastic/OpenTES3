// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278 (state F10): the character record's size per section, and the soft-cap alarm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { measureDoc, checkDocSize } from '../src/core/docsize';
import type { PlayerDoc } from '../src/persist/playerstore';

test('a record is measured per top-level section', () => {
  const doc: PlayerDoc = { topics: ['a', 'b'], explored: Array.from({ length: 1000 }, (_, i) => `${i},0`) };
  const s = measureDoc(doc);
  assert.equal(s.sections.topics, JSON.stringify(doc.topics).length);
  assert.ok(s.sections.explored! > 5000);
  assert.ok(s.total > s.sections.explored! + s.sections.topics!);
});

test('past the soft cap a join notes a doc_size anomaly; under it, none', () => {
  const doc: PlayerDoc = { explored: Array.from({ length: 2000 }, (_, i) => `${i},${i}`) };
  const notes: string[] = [];
  const who = { charId: 'c1', name: 'Big', accountKey: 'acct' };
  checkDocSize(doc, who, 1_000_000, (_, k) => notes.push(k));
  assert.deepEqual(notes, [] as string[]); // typed: strict deepEqual narrows `notes` to never[] otherwise
  checkDocSize(doc, who, 1_000, (_, k) => notes.push(k));
  assert.deepEqual(notes, ['doc_size']);
  checkDocSize(doc, who, 0, (_, k) => notes.push(k));
  assert.deepEqual(notes, ['doc_size'], '0 turns the warning off');
});
