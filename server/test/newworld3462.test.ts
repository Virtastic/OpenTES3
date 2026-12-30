// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3462: a world started from nothing began on 16 Sun's Height (month 7), a month before the day DaysPassed counts from
// (16 Last Seed, month 8). DaysPassed is never under 1, so it stood at 1 for the first 31 game days, about 25 real hours:
// whoever a script lets wait a day (Karrod, TR_Champion) never came back, and the once-a-day clocks stood.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { daysPassed } from '../src/core/worldtime';
import { tmpDataDir } from './helpers';

test('OT3-3462: a new world begins on the first day of the game, and the next day is the second', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { time: { scale: 0 } },
  });
  t.after(() => server.close());
  const first = server.api.world.time();
  assert.deepEqual({ day: first.day, month: first.month, year: first.year }, { day: 16, month: 8, year: 427 }, '16 Last Seed, 3E 427');
  assert.equal(daysPassed(first), 1);
  server.api.world.advanceTime(24);
  assert.equal(daysPassed(server.api.world.time()), 2, 'a day of waiting is a day');
  server.api.world.advanceTime(24 * 30);
  assert.equal(daysPassed(server.api.world.time()), 32, 'over the end of the month too');
});
