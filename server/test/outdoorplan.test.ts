// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065: the before/after pictures of the outdoor looks (s2009, wasm-build/outdoor-looks.mjs): every
// look of the page's table has its pair, the ones that wait for the maintainer's yes come first, each switch
// writes the line the scenario reads back, and every scene is a sane pose in a region whose weather is forced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { bootPage, outdoorLooksOf } from './outdoorpage';

const ROOT = join(import.meta.dirname, '..', '..');
const FILE = join(ROOT, 'wasm-build', 'outdoor-looks.mjs');
const opts = existsSync(FILE) && existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'play/ and wasm-build/ are not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const plan = async (): Promise<Any> => import(FILE);

test('the outdoor looks have their pairs, and the ones waiting for a yes stand first and are off by default', opts, async () => {
  const m = await plan(), page = outdoorLooksOf();
  for (const name of ['seastate', 'grasstint', 'wind', 'shore', 'stars', 'distland', 'ownstage']) assert.ok(m.LOOKS[name], `${name} has a pair`);
  for (const name of Object.keys(m.LOOKS)) assert.ok(page[name], `${name} is a look of the page`); // the lamp and moon looks have pairs of their own
  const decides = Object.values(m.LOOKS).map((l: Any) => !!l.decides);
  assert.deepEqual(decides, [...decides].sort((a, b) => Number(b) - Number(a)), 'waiting ones first');
  for (const [name, l] of Object.entries<Any>(m.LOOKS)) if (l.decides) assert.equal(page[name]?.tiers, '', `${name} is off by default`);
});

test('each boot\'s switch writes the line the scenario reads back, and only the after has it', opts, async () => {
  const m = await plan();
  for (const b of m.outdoorPlan({ tiers: ['low', 'mid', 'high'] })) {
    const lines = bootPage(`?stream${b.query}`).text.split('\n');
    assert.equal(lines.includes(b.line), b.wants, `${b.look} ${b.tier} ${b.side}: ${b.line}`);
  }
});

test('the plan: two boots a look, each scene once in its hour and weather, a budget that covers it', opts, async () => {
  const m = await plan(), names = Object.keys(m.LOOKS), boots = m.outdoorPlan();
  assert.deepEqual(boots.map((b: Any) => `${b.look} ${b.side}`), names.flatMap((n) => [`${n} before`, `${n} after`]));
  assert.throws(() => m.outdoorPlan({ looks: ['nope'] }), /unknown look/);
  assert.equal(m.outdoorPlan({ looks: ['seastate'], tiers: ['high', 'low'] }).length, 4);
  const files = new Set<string>();
  for (const b of boots) for (const g of b.groups) for (const s of g.scenes) {
    assert.ok(m.REGIONS.includes(s.region), `${s.name}: region`);
    assert.ok(Math.abs(s.pitch) <= 60 && s.hour >= 0 && s.hour < 24 && s.what.length > 20, s.name);
    const f = m.shotName(b, s);
    assert.ok(!files.has(f), `${f} twice`);
    files.add(f);
  }
  assert.ok(m.outdoorMinutes(boots) > boots.length * 10);
});
