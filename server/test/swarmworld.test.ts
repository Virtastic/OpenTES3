// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: the bench's `--place world`: a third of the players in the three towns, four in ten in pairs, the rest alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { worldGroups } from '../bots/swarm';
import { GROUP_PRESETS } from '../bots/soak-plan';

test('200 and 256 players over the world: every pair and loner somewhere else, none in a town square', () => {
  const land = Array.from({ length: 900 }, (_, i) => `${(i % 30) - 15},${Math.floor(i / 30) - 15}`);
  for (const bots of [200, 256]) {
    const g = Object.fromEntries(worldGroups(bots, land).map((x) => [x.name, x]));
    assert.equal(Object.values(g).reduce((a, x) => a + x.count, 0), bots);
    const towns = g['seyda']!.count + g['balmora']!.count + g['vivecfq']!.count;
    assert.ok(Math.abs(towns - bots / 3) <= 2, `${towns} in the towns`);
    assert.equal(g['pairs']!.keys.length * 2, g['pairs']!.count);
    assert.equal(g['alone']!.keys.length, g['alone']!.count);
    const places = [...g['pairs']!.keys, ...g['alone']!.keys];
    assert.equal(new Set(places).size, places.length);
    for (const t of ['seyda', 'balmora', 'vivecfq']) assert.ok(!places.includes(GROUP_PRESETS[t]![0]!));
  }
  assert.throws(() => worldGroups(200, land.slice(0, 20)), /only/);
});
