// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-773: after a FAIL the harness prints, from the WHOLE server log, the lines that say where a
// player went (a death and its respawn, a down, a refused move, a private corpse hidden).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const MOD = join(import.meta.dirname, '..', '..', 'wasm-build', 'harness-loglines.mjs');
const opts = existsSync(MOD) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const line = (event: string, extra = ''): string => `{"ts":"2026-11-18T00:00:00Z","level":"info","event":"${event}"${extra}}`;

test('moveLines keeps deaths, respawns, downs, refused moves and private corpses, in order', opts, async () => {
  const m: Any = await import(MOD);
  const log = [
    'testhost: listening on 1234',
    line('actor.relay_stats'),
    line('player.death', ',"name":"gs-a"'),
    line('simpeer.output', ',"text":"player.death is not an event here"'),
    line('respawn.sent', ',"cellKey":"-2,-9","via":"configured"'),
    line('downed.start'),
    line('downed.end', ',"why":"giveup"'),
    line('conn.move_refused'),
    line('conn.cell_change_refused'),
    line('stuck.moved'),
    line('phase.private_corpse_hidden', ',"viewers":["gs-a"]'),
    line('quest.corpse_loot'),
    '{"event":"respawn.sent', // torn
    line('player.deathx'),
  ].join('\n');
  const got = m.moveLines(log).map((l: string) => /"event":"([^"]+)"/.exec(l)![1]);
  assert.deepEqual(got, ['player.death', 'respawn.sent', 'downed.start', 'downed.end', 'conn.move_refused',
    'conn.cell_change_refused', 'stuck.moved', 'phase.private_corpse_hidden', 'quest.corpse_loot']);
});

test('moveLines keeps only the newest `cap`, and tolerates an empty log', opts, async () => {
  const m: Any = await import(MOD);
  const log = Array.from({ length: 100 }, (_, i) => line('player.death', `,"n":${i}`)).join('\n');
  const got = m.moveLines(log, 40);
  assert.equal(got.length, 40);
  assert.ok(got[0].includes('"n":60') && got[39].includes('"n":99'), 'the last 40, oldest first');
  assert.deepEqual(m.moveLines(''), []);
  assert.deepEqual(m.moveLines(undefined), []);
});
