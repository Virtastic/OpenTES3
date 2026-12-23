// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2188 judges findings 1398 and 1511 from A's page: a good run passes and each fault fails by name (the line of s131 on
// fa9f1157 is one), the places lie on the right sides of the distance at which bodies are hidden, and Darvame stands there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2188-a-friend-hurt-out-of-sight.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type At = { x: number; y: number; z: number };
interface Plan { spraysIn: (l: string[]) => number[][]; bloodInTheWorld: (s: number[][]) => void; pageLives: (k: object) => void;
  HIDDEN: number; SHORE: At; TOWN: At; NPC: string; NPC_AT: At; timeoutMs: number }
const plan = async () => await import(FILE) as Plan;
const LINE = '[log] [02:11:22.591 I] L@0xa6[scripts/mp/puppet.lua]:\t[mp] OT3-1220 spray ';

test('s2188: passes on a good run, fails on each fault', opts, async () => {
  const p = await plan();
  p.bloodInTheWorld(p.spraysIn([`${LINE}-19264,-72128,-1080`, 'another line']));
  assert.throws(() => p.bloodInTheWorld(p.spraysIn([`${LINE}-19264,-72128,-1080`, `${LINE}0,0,-136112938655411543924681673393806770176`])),
    /1 of 2 sprays of blood at a place that is none, the first at 0\.00, 0\.00, -1\.36e\+38/);
  assert.throws(() => p.bloodInTheWorld(p.spraysIn([`${LINE}nan,0,-inf`])), /at a place that is none/);
  p.pageLives({ fps: 12, nan: 0, s: 3 });
  assert.throws(() => p.pageLives({ fps: undefined, nan: 300, s: 1 }), /no answer any more/);
  assert.throws(() => p.pageLives({ fps: 12, nan: 1, s: 1 }), /not a number/);
  assert.throws(() => p.pageLives({ fps: 0, nan: 0, s: 1 }), /draws no frame/);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2188-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2188 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2188: near is near and far is far, in cells A has loaded', opts, async () => {
  const p = await plan(), { SEABED } = await import(join(SCEN_DIR, '_death.mjs')) as { SEABED: At };
  const off = (a: At, b: At) => Math.hypot(a.x - b.x, a.y - b.y), cell = (n: number) => Math.floor(n / 8192);
  assert.ok(off(p.SHORE, SEABED) < p.HIDDEN * 0.9, 'the control: not even faded');
  for (const [a, b] of [[p.TOWN, SEABED], [p.SHORE, p.NPC_AT]] as const) {
    assert.ok(off(a, b) > p.HIDDEN + 200 && off(a, b) < 7_900, String(off(a, b)));
    assert.ok(Math.abs(cell(a.x) - cell(b.x)) <= 1 && Math.abs(cell(a.y) - cell(b.y)) <= 1);
  }
  assert.deepEqual([cell(p.SHORE.x), cell(p.SHORE.y)], [cell(p.NPC_AT.x), cell(p.NPC_AT.y)], 'A\'s probe lists its own cell only');
});

const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'puppet.lua');
test('s2188 reads the line the page writes', { skip: opts.skip || !existsSync(LUA) }, () => {
  assert.ok(readFileSync(LUA, 'utf8').includes("'[mp] OT3-1220 spray %.0f,%.0f,%.0f'"));
});

test('s2188 on the retail master', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), all = (await morrowind()).refs.filter((r) => r.id === p.NPC);
  assert.equal(all.length, 1);
  assert.ok(Math.hypot(all[0]!.pos[0]! - p.NPC_AT.x, all[0]!.pos[1]! - p.NPC_AT.y) < 5, String(all[0]!.pos));
});
