// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The halves of s1993 (respawn after a relog), s1994 (Follow to a levitating leader) and s1995 (a wanted player
// Recalls away) that need no browser: each verdict gets the good record and the record of its defect, and the
// numbers and lines they rely on are looked up where they come from. Skips without wasm-build/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FOLLOW_TTL_MS } from '../src/core/social';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const opts = existsSync(join(DIR, '_downed.mjs')) && existsSync(join(ROOT, 'openmw')) ? {} : { skip: 'wasm-build/ or openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = async (f: string): Promise<any> => import(join(DIR, f));

test('s1993: staying at the respawn point passes; back at the place of the death, elsewhere or dead does not', opts, async () => {
  const s = await load('s1993-relog-while-dead-then-respawn.mjs');
  const ok = (at: number) => ({ at, cell: s.RESPAWN_CELL, pose: { ...s.RESPAWN }, hp: 30 });
  assert.equal(s.stayedAtRespawn([ok(0), ok(5_000), ok(12_000)]), null);
  assert.match(s.stayedAtRespawn([ok(0), { at: 70, cell: s.FAR_CELL, pose: s.FAR, hp: 30 }]), /finding 800/);
  assert.match(s.stayedAtRespawn([ok(0), { ...ok(200), hp: 0 }]), /was dead/);
  assert.match(s.stayedAtRespawn([{ ...ok(0), pose: { x: 0, y: 0, z: 0 } }]), /respawn point/);
  assert.match(s.stayedAtRespawn([]), /no sample/);
  const h = read('wasm-build', 'mp-harness.mjs');
  for (const line of [`respawnCellKey = "${s.RESPAWN_CELL}"`, `respawnX = ${s.RESPAWN.x}.0`, `respawnY = ${s.RESPAWN.y}.0`]) assert.ok(h.includes(line), `the harness sets ${line}`);
});

test('s1994: on the ground below the leader passes; a fall, still in the air, far away or hurt does not', opts, async () => {
  const s = await load('s1994-follow-a-levitating-leader.mjs');
  const up = { x: 100, y: 100, z: 900 }, at = (z: number, x = 150) => ({ x, y: 100, z });
  assert.equal(s.setDown(up, [at(40), at(32), at(32)], 40, 40), null);
  assert.match(s.setDown(up, [at(900), at(500), at(32)], 40, 40), /finding 803/);
  assert.match(s.setDown(up, [at(880), at(880)], 40, 40), /still in the air/);
  assert.match(s.setDown(up, [at(32, 5_000)], 40, 40), /beside A/);
  assert.match(s.setDown(up, [at(32)], 40, 12), /lost health/);
  assert.match(read('wasm-build', 'mp-scenarios', 's1994-follow-a-levitating-leader.mjs'), new RegExp(`FOLLOW_TTL_MS = ${FOLLOW_TTL_MS / 1000}_000`));
});

test('s1995: a guard who stays near its post passes; one who runs off or is lost from sight does not', opts, async () => {
  const s = await load('s1995-wanted-player-recalls-away.mjs');
  const run = (speed: number, secs = 75) => Array.from({ length: secs }, (_, i) => ({ at: i * 1_000, x: 0, y: i * speed }));
  assert.equal(s.gaveUp({ x: 0, y: 0 }, run(10)), null);
  assert.match(s.gaveUp({ x: 0, y: 0 }, run(250)), /finding 805/);
  assert.match(s.gaveUp({ x: 0, y: 0 }, run(10, 30)), /lost sight/);
  assert.match(s.gaveUp({ x: 0, y: 0 }, []), /never saw/);
  assert.ok(read('openmw', 'apps', 'openmw', 'mwmechanics', 'actors.cpp').includes('guard pursuing wanted avatar'), 'the peer still says when a guard goes after a player');
  assert.ok(read('openmw', 'apps', 'openmw', 'mwmp', 'puppets.cpp').includes('"[mp] witness " << witness.mIndex << " remembers a crime of avatar "'), 'and which guard (CHASER)');
  assert.equal(s.CHASER.exec('[17:52:35.281 I] [mp] witness 128966 remembers a crime of avatar 153 (1 criminal(s))')?.[1], '128966');
});
