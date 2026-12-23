// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2111: s2225 answers an altar from another place. Holds that the altar and the innkeeper stand where it looks for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, factsOf, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2225-an-answer-given-elsewhere-still-counts.mjs');

test('s2225: one altar in the shrine, the innkeeper in the tradehouse', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) || !existsSync(FILE) }, async () => {
  const s = await import(FILE) as { SHRINE: string; ALTAR: string; AWAY: string; HOST: string };
  const there = (refs: { cell: string; id: string }[], cell: string, id: string) => refs.filter((r) => r.cell === cell && r.id.toLowerCase() === id).length;
  assert.equal(there((await factsOf(join(MW!, 'Bloodmoon.esm'))).refs, s.SHRINE, s.ALTAR), 1);
  const mw = await morrowind();
  assert.equal(there(mw.refs, s.AWAY, s.HOST), 1);
  assert.equal(mw.activators.get(s.ALTAR), 'shrineimperial');
});
