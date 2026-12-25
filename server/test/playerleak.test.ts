// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 350: WorldState's per-player rate buckets (actor spawns, placements, lock-less
// position and travel claims, confiscations) were keyed by session player id and never dropped
// when the player left, so every session that touched them stayed in memory until the 16-bit id
// wrapped (65535 sessions), and a recycled id inherited a stranger's rate window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { CellStore } from '../src/persist/cellstore';
import { Roster, type Player } from '../src/core/players';
import { tmpDataDir } from './helpers';

const MAPS = ['actorSpawnsBy', 'placesBy', 'positionClaimsBy', 'travelClaimsBy', 'crimeClaimsBy', 'confiscations'] as const;

test('finding 350: a leaving player takes its rate buckets with it', async () => {
  const cells = new CellStore(tmpDataDir());
  await cells.ready();
  const world = new WorldState(new Roster(), cells);
  const w = world as unknown as Record<string, Map<number, unknown>> & { claimWithinRate: (...a: unknown[]) => boolean };
  const N = 200;
  for (let id = 1; id <= N; id++) {
    const p = { id, name: `P${id}`, accountKey: `a${id}` } as unknown as Player;
    w.claimWithinRate(p, 'npc', '0,0', 'position_claim');
    w.travelClaimsBy!.set(id, [Date.now()]);
    w.crimeClaimsBy!.set(id, [Date.now()]);
    w.actorSpawnsBy!.set(id, [Date.now()]);
    w.placesBy!.set(id, [Date.now()]);
    w.confiscations!.set(id, { from: Date.now(), n: 1 });
  }
  for (const m of MAPS) assert.equal(w[m]!.size, N, `${m} filled`);
  for (let id = 1; id <= N; id++) world.authorityReleaseEverything(id, undefined, false);
  for (const m of MAPS) assert.equal(w[m]!.size, 0, `${m} pruned on leave (had ${w[m]!.size})`);
  await new Promise((r) => setTimeout(r, 50));
  await cells.close();
});

test('finding 350: duel death marks do not pile up, and a recycled number inherits none (by character since 1708)', async () => {
  const { PvpConsent } = await import('../src/core/pvp-consent');
  let now = 1_000;
  const mk = (id: number) => ({ id, name: `P${id}`, charId: `c${id}`, cellKey: '0,0', inWorld: true }) as unknown as Player;
  const c = new PvpConsent({ findByName: () => undefined, byId: (id: number) => mk(id), tell: () => {}, now: () => now, blocked: () => false, busy: () => false } as never);
  const deaths = (c as unknown as { duelDeaths: Map<string, number>; duels: Map<number, unknown> });
  for (let id = 1; id <= 200; id += 2) {
    deaths.duels.set(id, { with: id + 1, until: now + 9_999 });
    deaths.duels.set(id + 1, { with: id, until: now + 9_999 });
    assert.equal(c.diedInDuel(id), true);
    c.end(mk(id));
    now += 60_000;
  }
  assert.ok(deaths.duelDeaths.size <= 3, `${deaths.duelDeaths.size} marks kept`);
});
