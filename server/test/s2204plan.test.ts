// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2204 judges the fight with the ten Skaal trackers: the retail scripts still place, count and end the hunt as it assumes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, factsOf } from './esmfacts';

const NAME = 's2204-the-ten-trackers.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };

test('s2204: only stage 30 with ten dead and a count of zero is an end', opts, async () => {
  const p = await import(FILE);
  assert.equal(p.huntLeft({ stage: 30, count: 0, dead: 10 }), '');
  assert.match(p.huntLeft({ stage: 10, count: 1, dead: 10 }), /trackercount 1/);
  assert.match(p.huntLeft({ stage: 10, count: 0, dead: 9 }), /trackersdead 9/);
  assert.match(p.huntLeft({ stage: 30, count: -1, dead: 11 }), /trackercount -1/);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2204-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2204 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2204: the marker counts three once, places for a werewolf only, and a tracker ends the hunt at ten dead and none left', { skip: opts.skip || !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  const p = await import(FILE), f = await factsOf(join(MW!, 'Bloodmoon.esm'));
  const text = (id: string) => ([...f.scripts].find(([k]) => k.toLowerCase() === id)?.[1] ?? '').toLowerCase().replace(/;.*$/gm, '').replace(/\s+/g, ' ');
  const places = text('weretrackerscript'), one = text('weretrackerstatscript');
  for (const s of [`if ( getjournalindex bm_bearhunt2 < 10 ) return`, `if ( doonce == 0 ) set trackercount to ${p.FIRST}`, 'if ( player->iswerewolf != 1 ) return', `if ( trackersdead >= ${p.NEEDED} ) return`, 'if ( trackercount >= 3 ) return', 'if ( timer <= 25 ) return']) assert.ok(places.includes(s), s);
  for (const r of p.TRACKERS) assert.ok(places.includes(`placeatme ${r} 1 1 1`), r);
  for (const s of [`if ( trackersdead >= ${p.NEEDED} ) if ( trackercount == 0 )`, 'journal bm_bearhunt2 30', 'set trackercount to ( trackercount - 1 )', `aitravel ${p.AT.x}`]) assert.ok(one.includes(s), s);
});
