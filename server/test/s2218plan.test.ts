// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// What s2218 (finding 2001) and s2220 (finding 1476) take for granted: the server's own words, and that a Fargoth who was stood
// up at home and walks to the wall from there is told from one who goes on from where he was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), SCEN = join(ROOT, 'wasm-build', 'mp-scenarios');
const opts = existsSync(SCEN) ? {} : { skip: 'wasm-build is not here (the image build of server/ alone)' };
type At = { x: number; y: number };
/** From place to place at a walk, read twice a second. */
const way = (...places: At[]): At[] => places.slice(1).flatMap((to, i) => {
  const from = places[i]!, n = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 80);
  return Array.from({ length: n + 1 }, (_, k) => ({ x: from.x + (to.x - from.x) * k / n, y: from.y + (to.y - from.y) * k / n }));
});

test('s2218 and s2220 load, and wait for lines the server writes', opts, async () => {
  assert.equal(typeof ((await import(join(SCEN, 's2218-fargoth-walks-on-after-a-peer-restart.mjs'))) as { default: unknown }).default, 'function');
  const src = (f: string) => readFileSync(join(ROOT, 'server', 'src', 'core', f), 'utf8');
  assert.ok(src('worldstate.ts').includes("log('info', 'world.script_order_again', { from: p.name, kind: o.kind"));
  const other = join(SCEN, 's2220-fargoth-walks-on-after-a-server-restart.mjs');
  if (!existsSync(other)) return; // it comes with finding 1476
  assert.equal(typeof ((await import(other)) as { default: unknown }).default, 'function');
  assert.ok(src('walkorders.ts').includes("log('info', 'quest.walk_again'"));
});

test('a Fargoth who comes from home is found out, one who walks on is not', opts, async () => {
  const l = await import(join(SCEN, '_lookout.mjs')) as { HOME: At; LEGS: [string, At][]; cameFromHome(seen: At[]): At | undefined };
  const legs = l.LEGS.map(([, p]) => p), mid = { x: (legs[0]!.x + legs[1]!.x) / 2, y: (legs[0]!.y + legs[1]!.y) / 2 };
  assert.equal(l.cameFromHome(way(...legs)), undefined, 'his whole way');
  assert.equal(l.cameFromHome([mid, mid, l.HOME, l.HOME, mid, ...way(mid, legs[1]!, legs[2]!)]), undefined, "everybody's Fargoth is seen for a moment");
  for (const to of legs) assert.ok(l.cameFromHome([mid, ...way(l.HOME, to)]), 'stood up at home');
});

test('a place he passes while his way is looked at counts, in order only', opts, async () => {
  const l = await import(join(SCEN, '_lookout.mjs')) as { HOME: At; LEGS: [string, At][]; passed(seen: At[], been: number): number };
  const legs = l.LEGS.map(([, p]) => p), mid = { x: (legs[0]!.x + legs[1]!.x) / 2, y: (legs[0]!.y + legs[1]!.y) / 2 };
  // the readings of s2218 on 65b8c54f (24 December, 06:42), after the order was given again: he passed the wall and came to the shore
  const real = [[-11395, -71511], [-11434, -71865], [-11462, -71999], [-11450, -72069], [-11476, -72283], [-11577, -72596], [-11687, -72774], [-11771, -72893]].map(([x, y]) => ({ x: x!, y: y! }));
  assert.equal(l.passed(real, 1), 3);
  assert.equal(l.passed([mid], 1), 1, 'on his way');
  assert.equal(l.passed([], 1), 1);
  assert.equal(l.passed(way(mid, legs[2]!), 1), 3, 'the wall and the shore');
  assert.equal(l.passed([legs[4]!, legs[5]!], 1), 1, 'a place left out is not made good by a later one');
  assert.equal(l.passed(way(...legs), 0), legs.length);
});
