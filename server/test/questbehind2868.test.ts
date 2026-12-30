// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2868: a friend who is behind on a quest was told its name in the data files: "(MS_Performers)".
import test from 'node:test';
import assert from 'node:assert/strict';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';

const tables = buildEffectTables({ stages: {} } as never, { ms_performers: { stages: [10, 20, 30], branches: [30], choices: [] }, ms_nameless: { stages: [10, 20, 30], branches: [30], choices: [] } } as never);

test('2868: who is behind on a quest reads its title, and no inner name when it has none', () => {
  const s = creditServer(['w', 'f'], tables, { names: { ms_performers: 'A Star is Born' } });
  for (const q of ['MS_Performers', 'MS_Nameless']) {
    s.setJournal('w', q, 20); s.setJournal('f', q, 10); // 20 is still theirs to take
    assert.equal(s.write('w', q, 30).f!.told, true, q);
  }
  assert.deepEqual(s.said, [
    'Your party moved further along a quest you are behind on (A Star is Born). Catch up on your own to share the next step.',
    'Your party moved further along a quest you are behind on. Catch up on your own to share the next step.',
  ]);
});
