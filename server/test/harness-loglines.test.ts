// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-773: after a FAIL the harness prints, from the WHOLE server log, the lines that say where a
// player went (a death and its respawn, a down, a refused move, a private corpse hidden).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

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

test('an engine that refused or did not find the mesh fix list is named, client and sim peer, and the scenario fails on it', opts, async () => {
  const m = await import(MOD) as any;
  const why = 'Mesh fix list meshfixes/meshfixes.yaml ignored, error: meshes/x/a.nif: patch step "uv 1 x 0": not a number';
  const forwarded = `{"level":"warn","event":"simpeer.output","key":"vvardenfell","text":"[23:10:00.001 E] ${why.replace(/"/g, '\\"')}"}`;
  assert.deepEqual(m.meshListErrors([`[log] [23:10:00.000 E] ${why}`, `[log] [23:11:00.000 E] ${why}`, '[log] [23:10:00.000 I] Mesh fix list: 358 meshes', 'Mesh fixes meshes/x/a.nif: 3 applied']), [why]);
  assert.equal(m.meshListErrors([forwarded]).length, 1);
  assert.deepEqual(m.meshListErrors(undefined), []);
  const root = join(import.meta.dirname, '..', '..'), read = (p: string) => readFileSync(join(root, p), 'utf8');
  srcMatch(read('wasm-build/mp-harness.mjs'), /if \(!err && listErrs\.length\) err = new Error\(/);
  // Both lines of the engine carry the word that makes the server pass a sim peer's line on.
  const engine = 'openmw/components/resource/niffilemanager.cpp';
  if (existsSync(join(root, engine))) assert.equal(read(engine).match(/sMeshFixesPath << " ignored, error: /g)?.length, 2);
  srcMatch(read('server/src/core/simpeer.ts'), /const bad = \/fatal\|error\|/);
});

test('finding 1398: a value the engine refused is told in the run log, also when the scenario passes', opts, async () => {
  const { tellRefused } = await import(MOD) as { tellRefused: (logs: string[], say: (l: string) => void, cap?: number) => void };
  const logs: string[] = ['[log] before'], said: string[] = [];
  tellRefused(logs, (l) => said.push(l), 2);
  logs.push('[log] [21:57:44.912 E] Refused, not a number: the camera at (nan nan nan), mode 1');
  logs.push('[log] an ordinary line', '[error] Refused, not a number: a rotation (nan 0 0)');
  logs.push('[log] Refused, not a number: a third one');
  assert.equal(logs.length, 5, 'every line is still kept');
  assert.equal(said.length, 2, 'the first two are told, an ordinary line is not');
  assert.match(said[0]!, /the camera at/);
  assert.match(said[1]!, /a rotation/);
});

test('finding 1398: the harness tells them for every client', opts, () => {
  assert.match(readFileSync(join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-harness.mjs'), 'utf8'), /const logs = \[\];\n\s*tellRefused\(logs, /);
});
