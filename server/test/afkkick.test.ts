// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: [limits] afkKickMin frees the slot of a player who has done nothing for that long.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('an idle player is disconnected after afkKickMin; off by default', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { afkKickMin: 0.002 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Sleeper');
  await c.waitEvent('PlayerList');
  await Promise.race([c.closed, new Promise((_, rej) => setTimeout(() => rej(new Error('not kicked')), 6000))]);
  assert.equal(server.api.players().some((p) => p.name === 'Sleeper'), false);
});

// integration (OT3-278 social x presence): one AFK rule. A player sitting in a window is AFK by
// the presence rule (busy.ts isAfk) even though the client keeps sending idle input frames and
// renewing its claim; the kick's idle clock follows that, not the raw frame clock.
import { BusyFlags } from '../src/core/busy';
import { readFileSync } from 'node:fs';
import type { Player } from '../src/core/players';

test('the kick clock of a player AFK in a window starts at the quiet stretch, not at their last frame', () => {
  let now = 1_000_000;
  const busy = new BusyFlags({ now: () => now, notify: () => {}, config: { afkMs: 60_000, renewMs: 45_000 } });
  const p = { id: 7, name: 'Menu' } as unknown as Player;
  busy.set(p, true); // opens a window at t0
  const t0 = now;
  for (let i = 0; i < 20; i++) { now += 20_000; busy.set(p, true); busy.input(p, false); } // renewals + idle frames
  assert.equal(busy.isAfk(7), true);
  assert.equal(busy.idleFrom(7, now), t0, 'idle since the window opened, although a frame just arrived');
  busy.set(p, false); // closes it: a person did that
  assert.equal(busy.idleFrom(7, now), now, 'not AFK: the raw clock stands');
  assert.equal(busy.idleFrom(99, 5), 5, 'an unknown player: the raw clock');
  const srv = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  srcMatch(srv, /last = busy\.idleFrom\(p\.id, last\);/);
});
