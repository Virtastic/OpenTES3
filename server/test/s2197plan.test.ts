// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2197 films what it says: the retail spells and the potion are what the scenario takes them for, the two stand within sight, its row is there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';

const NAME = 's2197-a-friends-magic-is-seen.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };

test('s2197: one file, a row, four findings, under 16 minutes, the two within 300 units', opts, async () => {
  const p = await import(FILE), s = await import(join(SCEN_DIR, 's2187-the-dead-lie-the-door-stands.mjs'));
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2197-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2197 | ${NAME} |`), 'a row in JOURNEY.md');
  assert.deepEqual(Object.keys(p.CLAIMS), ['2680', '2681', '2684', '2751']);
  assert.ok(p.timeoutMs <= 16 * 60_000);
  const far = Math.hypot(s.AT_DOOR.x - s.PASSAGE.x, s.AT_DOOR.y - s.PASSAGE.y);
  assert.ok(far > 150 && far < 300, `${far} units`);
});

test('s2197: Summon Scamp lasts 60 s on oneself, the healing and the potion restore health', { skip: opts.skip || !MW }, async () => {
  const p = await import(FILE);
  const { readRecords, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const found: Record<string, number[][]> = {};
  for (const r of readRecords(join(MW!, 'Morrowind.esm')) as Iterable<{ type: string; subs: [string, Buffer][] }>) if (r.type === 'SPEL' || r.type === 'ALCH')
    found[zstr(r.subs.find((s) => s[0] === 'NAME')![1]).toLowerCase()] = r.subs.filter((s) => s[0] === 'ENAM').map((s) => [s[1].readInt16LE(0), s[1].readInt32LE(4), s[1].readInt32LE(12)]);
  assert.deepEqual(found['summon scamp'], [[102, 0, p.SCAMP_S]]);
  assert.deepEqual(found[p.HEAL], [[75, 0, 1]]);
  assert.equal(found[p.POTION]![0]![0], 75);
});
