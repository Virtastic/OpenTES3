// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 808: A RECALL OUT OF HIRCINE'S MAZE ENDED THE HUNT FOR GOOD. Bloodmoon turns
// teleporting off in the Mortrag Glacier once, on the way in; Tribunal's own script turns it on again
// every frame anywhere but in Sotha Sil. With both installed, as online, Recall and the Interventions
// worked in there, and nothing leads back in (finding 692). A single-player game has a save for that.
// mwmp/onewayroom.hpp is compiled with the host c++ and run against a model of the two scripts; the
// scripts themselves are read from the masters. Skips without openmw/, a host compiler or the masters.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Stuck, type StuckDeps } from '../src/core/stuck';
import { questPlaceEntry } from '../src/core/questplace';
import type { Player } from '../src/core/players';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const src = existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' };

test('808: no teleport out of the maze, whichever script runs last, also after a relog (host c++)',
  !existsSync(APP) ? src : haveCxx ? {} : { skip: `no host C++ compiler (${CXX})` }, () => {
    assert.ok(existsSync(join(MWMP, 'onewayroom.hpp')), 'mwmp/onewayroom.hpp is missing: TribunalMain turns teleporting on in the maze');
    const out = tmpDir('omw-oneway-');
    try {
      const exe = join(out, 'onewayroom_test');
      const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe,
        join(MWMP, 'test', 'onewayroom_test.cpp')], { encoding: 'utf8' });
      assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
      const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
      assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
      srcMatch(run.stdout, /\d+ checks, 0 failed/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

test('808: the engine asks it wherever it asks whether teleporting is on, online only', src, () => {
  srcMatch(readFileSync(join(APP, 'mwworld', 'worldimp.cpp'), 'utf8'),
    /bool World::isTeleportingEnabled\(\) const\s*\{[^{}]*const MWWorld::ConstPtr player = getPlayerConstPtr\(\);\s*if \(MWMP::isClient\(\) && player\.isInCell\(\)\s*&& MWMP::teleportStaysOff\(player\.getCell\(\)->getCell\(\)->getNameId\(\), !player\.getCell\(\)->isExterior\(\)\)\)\s*return false;\s*return mTeleportEnabled;/);
});

test('808: the two scripts are as the model has them (retail)',
  { skip: MW === undefined || !existsSync(join(MW, 'Tribunal.esm')) || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
    const { readRecords } = await import(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')) as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }> };
    const script = (file: string, id: string): string => {
      for (const r of readRecords(join(MW!, file))) {
        if (r.type !== 'SCPT' || r.subs.find(([k]) => k === 'SCHD')![1].subarray(0, 32).toString('latin1').replace(/\0.*$/s, '').toLowerCase() !== id) continue;
        return r.subs.find(([k]) => k === 'SCTX')![1].toString('latin1').replace(/;.*/g, '').replace(/\s+/g, ' ').toLowerCase();
      }
      return '';
    };
    srcMatch(script('Tribunal.esm', 'tribunalmain'), /if \( getpccell "sotha sil," == 1 \) disableteleporting else enableteleporting endif/, 'on again every frame');
    srcMatch(script('Bloodmoon.esm', 'bloodmoonmain'), /if \( disablestate != newstate \) if \( newstate == 1 \) disableteleporting/, 'off once');
  });

// A friend who came by invite has no hunt, and the maze's last gate opens only for the hunter: /stuck and a death
// (questplace692.test.ts "everybody else still goes home") are their ways out now that Recall is not.
test('finding 808: /stuck takes a visitor out of the maze, and keeps the hunter in', () => {
  const MAZE = 'solstheim, mortrag glacier: inner ring', street = { cellKey: '-22,17', x: -175000, y: 140000, z: 400 };
  const at = (journal: Record<string, number>, arrival?: { x: number; y: number; z: number }) => {
    const stuck = new Stuck({ enabled: true, channelMs: 0, cooldownMs: 0 }, {
      questPlace: () => questPlaceEntry(MAZE, journal), fallbacks: () => [{ via: 'town', at: street }],
    } as unknown as StuckDeps);
    const pose = { x: 100, y: 100, z: 0 };
    return stuck.destination({ cellKey: MAZE, pose, lastDoor: street, ...(arrival ? { arrival: { cellKey: MAZE, ...arrival } } : {}) } as unknown as Player);
  };
  assert.deepEqual(at({})?.to, street, 'the last street they stood in');
  assert.equal(at({}, { x: 3000, y: 0, z: 0 })?.via, 'arrival', 'far from where they came in: there first...');
  assert.deepEqual(at({}, { x: 100, y: 100, z: 0 })?.to, street, '...and from there out');
  assert.equal(at({ BM_WildHunt: 30 })?.via, 'quest_place');
});
