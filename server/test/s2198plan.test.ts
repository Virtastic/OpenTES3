// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2198 films the first thirty seconds and four doors: its tiers, its films and its row; the doors stand where it says; the page has what it waits for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';

const NAME = 's2198-the-first-thirty-seconds.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };

test('s2198: low, then high; five films each; a row; one file', opts, async () => {
  const p = await import(FILE);
  assert.deepEqual(p.TIERS, ['low', 'high']);
  assert.deepEqual(Object.keys(p.FILMS), ['entry', 'shop-in', 'shop-out', 'cave-in', 'storm-out']);
  assert.equal(p.FILMS.entry.ms, 30_000);
  assert.deepEqual(p.TIERS.map((t: string) => p.STORM(t).id), [6, 4], 'ash on low, rain on high: only mid and high have wet ground');
  for (const [id, f] of Object.entries<{ ms: number; least: number }>(p.FILMS)) assert.ok(f.least <= f.ms / 200, `${id}: more pictures asked for than a film can hold`);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2198-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2198 | ${NAME} |`), 'a row in JOURNEY.md');
  const html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  assert.ok(/id="loading"/.test(html) && html.includes('omw-tour'), 'the loading screen and the first-join card go by these names');
});

test('s2198: the shop\'s door and the cave\'s door are the load doors beside the places outside', { skip: opts.skip || !MW }, async () => {
  const p = await import(FILE), { CAVE } = await import(join(SCEN_DIR, '_journey.mjs'));
  const { readRecords, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const near = new Map<string, number>([[p.SHOP.cell, Infinity], [CAVE.cell, Infinity]]);
  const places = [p.SHOP, CAVE] as { cell: string; outside: { x: number; y: number } }[];
  for (const r of readRecords(join(MW!, 'Morrowind.esm')) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
    if (r.type !== 'CELL') continue;
    let to = '';
    for (const [n, b] of r.subs) {
      if (n === 'FRMR') to = '';
      if (n === 'DNAM') to = zstr(b);
      if (n === 'DATA' && b.length === 24) for (const at of places) if (to === at.cell)
        near.set(to, Math.min(near.get(to)!, Math.hypot(b.readFloatLE(0) - at.outside.x, b.readFloatLE(4) - at.outside.y)));
    }
  }
  for (const [cell, d] of near) assert.ok(d < 400, `${cell}: its door is ${Math.round(d)} units from where the player is put`);
});
