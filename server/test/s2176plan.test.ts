// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2176 judges by the simulator's own lines and by the retail lairs: every vampire of the clan is on its list, the spots are
// the doors' own, and the lines it looks for are the ones the engine and the peer's Lua write.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2176-a-vampire-comes-home.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
interface At { x: number; y: number; z: number }
interface Home { clan: string; leader: string; lair: string; outside: At & { cell: string }; beside: At; clansmen: string[]; foes?: string; steps?: number }
const plan = async () => await import(FILE) as { HOMES: Home[]; fightsOf: (who: string[], lines: string[]) => string[]; timeoutMs: number };

test('s2176: a clansman who picks a fight or strikes is seen, others are not; one row in JOURNEY.md', opts, async () => {
  const p = await plan(), berne = p.HOMES.find((h) => h.clan === 'berne')!.clansmen;
  const bad = ['[01:32:00.631 I] [mp] aggro target: raxle berne ref=1:196911 -> pid=197 (10) over pid=197 (10) [pid=197:10.0*]',
    'L@0x4ba4[scripts/mp/companion.lua]:\t[mp] hit on peer: Generated:0x11fe by raxle berne ok=true health=10.8 fatigue=nil type=melee'];
  const fine = ['[mp] aggro target: centurion_steam ref=1:1 -> pid=1 (10) over pid=1 (10) [pid=1:10.0*]', '[mp] dialogue hold ON on raxle berne: active=Wander held=false',
    '[mp] revive fresh: raxle berne fight=30 locals=9', '[mp] aggro drop: raxle berne ref=1:196911 pid=75 (death)'];
  assert.deepEqual(p.fightsOf(berne, [...fine, ...bad]), bad);
  assert.ok(p.timeoutMs <= 20 * 60_000);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2176-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2176 | ${NAME} |`), 'a row in JOURNEY.md');
});

const THREAT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'threat.cpp');
test('s2176 reads the lines the simulator writes', { skip: opts.skip || !existsSync(THREAT) }, () => {
  assert.ok(readFileSync(THREAT, 'utf8').includes('"[mp] aggro target: " << nameOf(actor)'));
  assert.ok(readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'companion.lua'), 'utf8').includes('[mp] hit on peer: '));
});

test('s2176 on the retail master: the leaders, the spots and the whole clan', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  assert.deepEqual(p.HOMES.map((h) => h.clan), ['aundae', 'berne', 'quarra']);
  for (const h of p.HOMES) {
    const inside = f.refs.filter((r) => r.cell.toLowerCase() === h.lair.toLowerCase());
    const him = inside.find((r) => r.id === h.leader);
    assert.ok(him, h.leader);
    const d = Math.hypot(him.pos[0]! - h.beside.x, him.pos[1]! - h.beside.y);
    assert.ok(d > 60 && d < 150 && Math.abs(him.pos[2]! - h.beside.z) < 20, `${h.leader}: ${Math.round(d)} units away`);
    if (h.foes || /^-?\d+,/.test(h.outside.cell)) assert.ok((h.steps ?? 0) >= 2, `${h.clan}: more health for the sun or the centurions`);
    if (h.foes) assert.ok(inside.some((r) => r.id === h.foes), h.foes);
    for (const n of h.clansmen) {
      assert.ok(f.refs.some((r) => r.id === n && [h.lair, h.outside.cell].some((c) => r.cell.toLowerCase() === c.toLowerCase())), `${n} stands in the lair`);
    }
    if (!/^-?\d+,/.test(h.outside.cell)) assert.ok(f.refs.some((r) => r.cell.toLowerCase() === h.outside.cell.toLowerCase()), h.outside.cell);
    else assert.equal(`${Math.floor(h.outside.x / 8192)},${Math.floor(h.outside.y / 8192)}`, h.outside.cell);
    assert.ok(f.scripts.has(`vampire_${h.clan}`) || [...f.scripts.keys()].some((k) => k.toLowerCase() === `vampire_${h.clan}`), `Vampire_${h.clan}`);
  }
});
