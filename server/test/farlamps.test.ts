// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1406: the lamp posts and lanterns of a town are drawn from afar like its houses ([Terrain] object paging lamps,
// ?farlamps=1). What must hold: near the player a lamp stays a live object (a paged one gives no light), what can be
// carried off is not drawn (it would hang there after it was taken), and a stronghold's lamps follow its stage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { srcMatch } from './srcassert';
// @ts-expect-error -- plain .mjs without a d.ts
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const engine = existsSync(join(root, 'openmw', 'apps')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(root, 'openmw', ...p), 'utf8');
const esm = join(process.env.OMW_MWDATA ?? join(root, 'play', 'mwdata'), 'Morrowind.esm');

test('a far lamp: never near the player, never one that can be carried, its script asked like a building\'s', engine, () => {
  const cpp = read('apps', 'openmw', 'mwrender', 'objectpaging.cpp');
  srcMatch(cpp, /case ESM::REC_LIGH:[^\n]*\n\s+return Settings::terrain\(\)\.mObjectPagingLamps;/);
  srcMatch(cpp, /if \(activeGrid && type == ESM::REC_LIGH\)\n\s+continue;/);
  srcMatch(cpp, /if \(light->mData\.mFlags & ESM::Light::Carry\)\n\s+return \{\};/);
  srcMatch(cpp, /if \(type == ESM::REC_LIGH\)\n\s+return store\.get<ESM::Light>\(\)\.searchStatic\(id\)->mScript;/);
  srcMatch(read('apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /if \(Settings::terrain\(\)\.mObjectPagingLamps\)\n\s+add\(cell\.getReadOnlyLights\(\)\);/, 'the stage a left cell was in');
  srcMatch(read('apps', 'openmw', 'mwworld', 'scene.cpp'), /ESM::Light::sRecordId && Settings::terrain\(\)\.mObjectPagingLamps/, 'their files are fetched ahead with the far cell');
});

test('the retail lamps outdoors: hundreds stay in place, the stronghold ones carry a stage script', existsSync(esm) ? {} : { skip: 'no Morrowind.esm' }, () => {
  const lamps = new Map<string, { carry: boolean; script: string }>();
  let fixed = 0, carried = 0; const stages = new Set<string>();
  for (const r of readRecords(esm)) {
    if (r.type === 'LIGH' && sub(r, 'MODL')) {
      const script = sub(r, 'SCRI');
      lamps.set(zstr(sub(r, 'NAME')!).toLowerCase(), { carry: (sub(r, 'LHDT')!.readUInt32LE(20) & 2) !== 0, script: script ? zstr(script) : '' });
    }
    if (r.type !== 'CELL') continue;
    let ref = false, cell = true;
    for (const [tag, data] of r.subs) {
      if (tag === 'DATA' && !ref) cell = (data.readUInt32LE(0) & 1) === 0; // exterior
      else if (tag === 'FRMR') ref = true;
      else if (tag === 'NAME' && ref && cell) {
        const l = lamps.get(zstr(data).toLowerCase());
        if (l?.carry) carried++; else if (l) { fixed++; if (/^Strong/.test(l.script)) stages.add(l.script); }
      }
    }
  }
  assert.ok(fixed > 400 && carried > 50, `${fixed} fixed, ${carried} that can be carried`);
  assert.ok(stages.size > 0, 'the strongholds\' lamps have their stage\'s script');
});
