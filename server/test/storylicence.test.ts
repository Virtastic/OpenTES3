// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-525: a cell change re-derives only the mover's StoryLicense row; the licence sent equals the
// full one whenever only the mover's journal could have changed since the last full licence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StoryLicenceRows, type LicenceHuman } from '../src/core/storylicence';

const ACTORS = ['a1', 'a2', 'a3'];
let calls = 0;
const licence = (humans: LicenceHuman[]) => {
  calls += humans.length;
  const players: Record<number, string[]> = {};
  for (const h of humans) players[h.id] = ACTORS.filter((_, i) => (h.journal[`q${i}`] ?? 0) > 0);
  return { actors: ACTORS, players };
};

test('StoryLicenceRows: the mover\'s row is re-derived, the rest kept, the departed dropped', () => {
  const journals = new Map<number, Record<string, number>>();
  const live = new Set<number>();
  for (let id = 1; id <= 20; id++) { journals.set(id, { [`q${id % 3}`]: id % 2 }); live.add(id); }
  const humans = () => [...live].map((id) => ({ id, journal: journals.get(id)! }));
  const rows = new StoryLicenceRows({ licence, live: (id) => live.has(id) });
  rows.full(humans());
  let seed = 5;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let step = 0; step < 200; step++) {
    const id = 1 + rnd(25);
    if (step % 40 === 39) { live.delete(id); continue; }
    if (!live.has(id)) { live.add(id); journals.set(id, {}); } // a joiner: its first cell change
    journals.set(id, { ...journals.get(id), [`q${rnd(3)}`]: rnd(3) }); // the mover's own journal moved
    calls = 0;
    const got = rows.moved({ id, journal: journals.get(id)! });
    assert.equal(calls, 1, 'one row derived');
    assert.equal(JSON.stringify(got), JSON.stringify(licence(humans())), `step ${step}`);
  }
  assert.deepEqual(rows.moved(undefined).actors, ACTORS, 'a bot\'s move sends the kept licence');
});
