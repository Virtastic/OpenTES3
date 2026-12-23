// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// What s2218 (finding 2001) takes for granted: the server's own word for an order given again, and Fargoth's places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios', 's2218-fargoth-walks-on-after-a-peer-restart.mjs');
const opts = existsSync(SCEN) ? {} : { skip: 'wasm-build is not here (the image build of server/ alone)' };
type At = { x: number; y: number };

test('s2218: the log line it waits for is the one the server writes, and his own door is far from where the walk is cut', opts, async () => {
  const s = await import(SCEN) as { NEAR: number; default: unknown };
  const l = await import(join(ROOT, 'wasm-build', 'mp-scenarios', '_lookout.mjs')) as { LEGS: [string, At][] };
  assert.equal(typeof s.default, 'function');
  assert.ok(readFileSync(join(ROOT, 'server', 'src', 'core', 'worldstate.ts'), 'utf8').includes("log('info', 'world.script_order_again', { from: p.name, kind: o.kind"));
  const d = (p: At, q: At) => Math.hypot(p.x - q.x, p.y - q.y), [tree, wall] = l.LEGS, home = l.LEGS.at(-1)!;
  assert.equal(tree![0], 'tree'); assert.equal(wall![0], 'wall'); assert.equal(home[0], 'his door');
  assert.ok(d(tree![1], wall![1]) > 500, 'he is still on his way 2 s after he set out');
  for (const p of [tree![1], wall![1]]) assert.ok(d(p, home[1]) > s.NEAR + 200, 'stood up at home he is found out');
});
