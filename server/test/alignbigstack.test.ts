// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1444: alignToRecord (OT3-1024) paired a record's units one by one, quadratic in the units.
// s431 on 2cdbf4ea gave a character 25,000 gold and 1,000 arrows; each avatar report then blocked
// the server's event loop for 18-29 s (server.loop_stalled) and the sim peer reconnected. A record
// with no state on either side is now its sizes, in linear time.

import test from 'node:test';
import assert from 'node:assert/strict';
import { alignToRecord } from '../src/core/stalestates';

const take = (theirs: object, mine: object): object => ({ ...mine, ...theirs });

test('OT3-1444: a 25,000-gold purse aligns in well under a second', { timeout: 5000 }, () => {
  const t0 = performance.now();
  const out = alignToRecord([{ n: 25_000 }], [{ n: 20_000 }, { n: 5_000 }], 25_000, take as never);
  const ms = performance.now() - t0;
  assert.deepEqual(out, [{ n: 20_000 }, { n: 5_000 }]);
  assert.ok(ms < 250, `alignToRecord took ${ms.toFixed(0)} ms for 25,000 plain units`);
});

test('OT3-1444: plain records keep the record\'s stack sizes and list the units past them', () => {
  assert.deepEqual(alignToRecord([{ n: 6 }], [{ n: 3 }, { n: 2 }], 7, take as never), [{ n: 3 }, { n: 2 }, { n: 2 }]);
  assert.deepEqual(alignToRecord([{ n: 2 }], [], 2, take as never), [{ n: 2 }]);
  assert.deepEqual(alignToRecord([{ n: 1 }], [{}], 1, take as never), [{ n: 1 }]);
});

test('OT3-1444: a stateful stack still takes the unit-by-unit pairing', () => {
  assert.deepEqual(alignToRecord([{ n: 1 }, { n: 1, soul: 'scamp' }], [{ n: 1, soul: 'scamp' }, { n: 1 }], 2, take as never),
    [{ n: 1, soul: 'scamp' }, { n: 1 }]);
});
