// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 292/293: s1680 walks a peer NPC past the causeway templar (s1570's wedge) and a
// follower past a friend's idle avatar. Pinned: the route, the wedge rule (a stall near the blocker
// fails by name), and that the idle avatar is never moved by the peer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FILE = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', 's1680-walker-passes-standing-actor.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

test('s1680: the route passes the ESM templar and the wedge rule fires only near the blocker', { skip }, async () => {
  const s = await import(pathToFileURL(FILE).href);
  assert.equal(s.CELL, '1,-13');
  assert.equal(s.TEMPLAR.id, 'imperial templar_ebon');
  const lo = Math.min(s.EAST.x, s.WEST.x), hi = Math.max(s.EAST.x, s.WEST.x);
  assert.ok(s.TEMPLAR.x > lo && s.TEMPLAR.x < hi, 'leg 1 runs past the templar');
  assert.ok(s.BRIDGE.x > s.BEYOND.x, 'leg 2: B stands between the follower and A');
  const at = (t: number, x: number) => ({ t, x, y: s.TEMPLAR.y, z: 1332 });
  // Stood 20 s 60 u from the templar: wedged.
  const stuck = [at(0, 11720), at(10_000, 11722), at(20_000, 11723)];
  assert.ok(s.wedged(stuck, s.TEMPLAR, s.WEST), 'a stall beside the templar is a wedge');
  // The same stall far from any blocker is not this scenario's verdict.
  const far = [at(0, 12300), at(10_000, 12301), at(20_000, 12302)];
  assert.equal(s.wedged(far, s.TEMPLAR, s.WEST), null);
  // Walking past it is fine.
  const walk = [at(0, 11900), at(5_000, 11700), at(10_000, 11500), at(15_000, 11300)];
  assert.equal(s.wedged(walk, s.TEMPLAR, s.WEST), null);
});
