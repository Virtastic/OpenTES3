// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// What s2126 (finding 1280, the Mages Guild takes you back) stands on, read from the game files and from the scenario:
// a wrong id or a wrong order fails here in a second, not after a bake and a run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2126-mages-guild-takes-you-back.mjs');
const src = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '';
const noScen = src ? false : 'wasm-build/ is not in this build context';
const one = (re: RegExp): string => { const m = re.exec(src); assert.ok(m, `${re} is not in the scenario`); return m[1]!; };

test('s2126: the ring and the two doors are where the scenario looks for them, and the count passes 30', { skip: noScen || (MW ? false : 'no retail Data Files') }, async () => {
  const f = await morrowind();
  const hall = one(/HALL = \{ name: '([^']+)'/), away = one(/AWAY = \{ name: '([^']+)'/);
  const here = (cell: string, id: string) => f.refs.filter((r) => r.cell.toLowerCase() === cell.toLowerCase() && r.id.toLowerCase() === id).length;
  assert.equal(here(hall, one(/RING = '([^']+)'/)), 1, 'one ring in the hall');
  assert.ok(here(hall, one(/HALL = .*via: '([^']+)'/)) > 0, 'the way out of the hall');
  assert.ok(here(away, one(/AWAY = .*via: '([^']+)'/)) > 0, 'the way out of the Fighters Guild');
  const ring = f.scripts.get('expelledmg') ?? '';
  assert.match(ring, /set temp to \( temp \+ 2 \)/i);
  assert.match(ring, /if \( ExpMagesGuild > 30 \)/i);
  assert.ok(Number(one(/globalByHook\(ctx, a, COUNT, (\d+)/)) + 1 + 2 > 30, 'one day away is enough');
});

test('s2126: A is thrown out before the first visit, starts and logs in outside the hall, with script classes off', { skip: noScen }, () => {
  const at = (s: string): number => { const i = src.indexOf(s); assert.ok(i > 0, `${s} is not in the scenario`); return i; };
  assert.ok(at('factionexpel:') < at('HALL.name, HALL.at'), 'the ring must set the day on its first frame, or the build before the fix files it too');
  assert.ok(at('startCell: AWAY.name') > 0);
  assert.doesNotMatch(src, /SCRIPT_CLASSES_RULES/);
});
