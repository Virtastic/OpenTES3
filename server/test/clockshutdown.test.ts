// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 409: the free-running clock is saved only on its 60 s heartbeat, so a
// graceful restart (a deploy) threw away up to a minute of game time: every player came back
// to a clock that had stepped backwards (up to half a game hour at timescale 30).
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { WorldClock } from '../src/core/worldtime';

test('finding 409: stop() saves the time the clock ran since its last heartbeat', () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  try {
    const state = { gameHour: 9, day: 16, month: 8, year: 427, timeScale: 30 };
    const saved: number[] = [];
    const clock = new WorldClock({ state: state as never, save: () => saved.push(state.gameHour), broadcast: () => {} });
    clock.start();
    mock.timers.tick(61_000); // the heartbeat at 60 s saves once
    const atHeartbeat = saved.length;
    mock.timers.tick(40_000); // 40 s more run (20 game minutes), not yet saved
    clock.stop(); // server close(): before the stores flush
    assert.ok(saved.length > atHeartbeat, `no save at stop (saves ${saved.length})`);
    assert.ok(Math.abs(saved[saved.length - 1]! - state.gameHour) < 1e-9, 'the save carries the final hour');
    const n = saved.length;
    clock.stop(); // idempotent
    assert.equal(saved.length, n);
  } finally { mock.timers.reset(); }
});
