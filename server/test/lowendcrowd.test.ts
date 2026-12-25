// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The half of s470 (how many people a slow computer draws) that needs no browser: its sums, and that its crowd is dressed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { outfit } from '../bots/soak-plan';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's470-lowend-crowd.mjs');
const opts = existsSync(FILE) && existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'wasm-build/ or play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

// Frames that cost 10 ms, 0.4 for each person in the picture and 0.1 for each around.
const made = [10, 20, 30, 40].flatMap((avatars) => [0, 90, 180, 270].map((heading, k) => {
  const drawn = Math.round(avatars * [0.6, 0.2, 0.1, 0.1][k]!), ms = 10 + 0.4 * drawn + 0.1 * avatars;
  return { avatars, heading, drawn, p50: ms * 1.5, p95: ms * 2, mainMs: ms, gpuMs: null, vd: 8192 };
}));

test('s470: the worst heading decides, and the cost is found again', opts, async () => {
  const s: Any = await import(FILE);
  const bins = s.binsOf(made);
  assert.deepEqual(bins.map((b: Any) => [b.avatars, b.drawn, b.samples]), [[10, 6, 4], [20, 12, 4], [30, 18, 4], [40, 24, 4]]);
  assert.equal(s.recommend(bins, 30), 30); // 40: (10 + 9.6 + 4) * 1.5 = 35.4 ms
  assert.equal(s.recommend(bins.map((b: Any) => (b.avatars === 10 ? { ...b, p50: 40 } : b)), 30), 0); // a slow small step ends it
  assert.equal(s.recommend(bins.map((b: Any) => (b.avatars === 40 ? { ...b, p50: 1, samples: 3 } : b)), 30), 30); // too few samples: not counted
  const c = s.costOf(made);
  assert.ok(Math.abs(c.fixedMs - 10) < 1e-6 && Math.abs(c.perDrawnMs - 0.4) < 1e-6 && Math.abs(c.perAvatarMs - 0.1) < 1e-6, JSON.stringify(c));
  assert.equal(s.costOf(made.map((x) => ({ ...x, drawn: x.avatars }))), null); // everybody in the picture: the two cannot be told apart
});

test('s470: the low tier, a dressed crowd, and the names it reads', opts, () => {
  const src = readFileSync(FILE, 'utf8'), soak = readFileSync(join(ROOT, 'server', 'bots', 'soak.ts'), 'utf8');
  srcMatch(src, /process\.env\.MEASURE_TIER \|\| 'low'/);
  srcMatch(src, /'--dressed'/);
  srcMatch(soak, /const DRESSED = flag\('dressed'\);/);
  srcMatch(readFileSync(join(ROOT, 'play', 'index.html'), 'utf8'), /b\.actors|per\('actors'\)/);
  for (let i = 0; i < 6; i++) {
    const o = outfit(i), slots = o.worn.map(([k]) => k);
    assert.ok(o.worn.length >= 4 && new Set(slots).size === slots.length);
  }
  assert.equal(new Set([0, 1, 2, 3, 4, 5].map((i) => outfit(i).appearance.race + outfit(i).worn.length)).size, 6);
});

test('soak --dressed: whoever arrives is told the face and every piece of the outfit', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  const b = await TestClient.connect(server.port); t.after(() => b.close());
  const { playerId } = await a.joinAsNew('Dressed');
  const o = outfit(1); // full armour
  a.sendEvent('PlayerAppearance', { ...o.appearance, name: 'Dressed' });
  a.sendEvent('PlayerInventory', { items: o.worn.map(([, id]) => ({ id, n: 1 })) });
  a.sendEvent('PlayerEquipment', { slots: new Map<number, string>(o.worn) });
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  await b.joinAsNew('Viewer');
  b.sendCellChange('0,0', 0, 0, 0);
  const of = (v: unknown): boolean => (v as { id: number }).id === playerId;
  const look = (await b.waitEvent('PlayerAppearance', of)).value as { race: string; head: string };
  assert.deepEqual([look.race, look.head], [o.appearance.race, o.appearance.head]);
  const text = JSON.stringify((await b.waitEvent('PlayerEquipment', of)).value, (_k, v) => (v instanceof Map ? [...v] : v));
  for (const [, id] of o.worn) assert.ok(text.includes(JSON.stringify(id)), `${id} is worn for the viewer: ${text}`);
});
