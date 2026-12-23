// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2202 judges finding 1555: only stage 50 with a count of zero is an end; the hunters' script and the placing one are the retail ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, factsOf } from './esmfacts';

const NAME = 's2202-the-hunter-nobody-counted.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };

test('s2202: the judge', opts, async () => {
  const p = await import(FILE);
  assert.equal(p.huntLeft({ stage: 50, count: 0, dead: 13, living: 0 }), '');
  assert.match(p.huntLeft({ stage: 10, count: 1, dead: 12, living: 0 }), /huntercount 1, 0 hunter/);
  assert.match(p.huntLeft({ stage: 50, count: -1, dead: 13, living: 0 }), /huntercount -1/);
  assert.match(p.huntLeft({ stage: 105, count: 0, dead: 12, living: 0 }), /got out with the totem/);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2202-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2202 | ${NAME} |`), 'a row in JOURNEY.md');
});

test('s2202: at the seam the script still places hunters, and only a count of zero ends the hunt', { skip: opts.skip || !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, async () => {
  const p = await import(FILE), f = await factsOf(join(MW!, 'Bloodmoon.esm'));
  const text = (id: string) => ([...f.scripts].find(([k]) => k.toLowerCase() === id)?.[1] ?? '').toLowerCase().replace(/\s+/g, ' ');
  const places = text('hunterscript'), hunter = text('hunter2script');
  assert.ok(places.includes('if ( huntersdead >= 12 ) return') && places.includes('if ( huntersdead < 4 ) return'), 'placing');
  assert.ok(p.NEAR_THE_END >= 4 && p.NEAR_THE_END < 12);
  assert.ok(hunter.includes('if ( huntersdead >= 12 ) if ( huntercount == 0 )') && hunter.includes('set huntercount to ( huntercount - 1 )'), 'counting');
});
