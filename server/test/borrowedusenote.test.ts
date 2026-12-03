// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1479 (s1344 leg 6, 9e83068c): a use of an object only the anchor's world has is logged as
// quest.use_not_own_world. The line carried a field named `event`, which replaced the line's own event
// name (the line read "ObjectActivated"), so the scenario's srvEvents(...'quest.use_not_own_world') found
// nothing although the guard had fired (quest.use_journal_corrected followed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './crossleak319.test';
import { onLog } from '../src/log';

test('OT3-1479: a borrowed use is logged as quest.use_not_own_world, and says by which event', () => {
  const lines: Record<string, unknown>[] = [];
  const off = onLog((e) => { lines.push(e as unknown as Record<string, unknown>); });
  try {
    const h = harness({ extra: { ownWorldAgrees: () => false } });
    const b = h.add(2);
    h.quests.handleEvent(b, 'ObjectActivated', new Map(Object.entries({ ref: { __refnum: { index: 470785, contentFile: 1 } }, cellKey: '0,0' })) as never);
    const used = lines.filter((l) => l.event === 'quest.use_not_own_world');
    assert.equal(used.length, 1, `lines: ${lines.map((l) => String(l.event)).join(',')}`);
    assert.equal(used[0]!.from, 'P2');
    assert.equal(used[0]!.via, 'ObjectActivated');
  } finally { off(); }
});
