// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1030: every two seconds the server looked through every fact of everybody online for fights and walks
// that are over, twice. At 256 players far into the game that alone stood the server still for some 0.4 s each time. The
// store keeps a list of those few facts; it must say what the walk through all of them says, whatever was written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerStore } from '../src/persist/playerstore';
import { PhaseForks } from '../src/phase/fork';
import { EscortForks } from '../src/phase/escort';
import { clearFact, namedIn, setFact, type CellFacts, type Fact } from '../src/phase/facts';
import { tmpDataDir } from './helpers';

const CH = 'c00112233445566778899aabb';
const sorted = (l: [string, string][]): string => JSON.stringify([...l].sort((a, b) => (a.join() < b.join() ? -1 : 1)));
const moved = (id?: string): Fact => ({ t: 'moved', cell: '3,3', pos: [1, 2, 3], rot: [0, 0, 0], ...(id ? { id } : {}) }) as Fact;

test('1030: the kept list says what a walk through all facts says, over 4,000 random changes and a reload', async () => {
  const dir = tmpDataDir();
  let store = new PlayerStore(dir);
  store.update(CH, (d) => (d.stats = { level: 3 }), 'now');
  let seed = 7;
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  let named = 0;
  for (let i = 0; i < 4000; i++) {
    const cell = `${rnd(12)},0`, ref = `c:${rnd(6)}:1`;
    const what = rnd(7);
    if (what < 2) clearFact(store, CH, cell, ref);
    else assert.equal(setFact(store, CH, cell, ref, [{ t: 'dead' }, { t: 'disabled' }, { t: 'forked', id: `f${i}` }, moved(`e${i}`), moved()][what - 2] as Fact), true);
    if (rnd(3) > 0) continue; // several changes between two looks
    if (rnd(200) === 0) store.update(CH, (d) => { d.facts = structuredClone(d.facts ?? {}); }, 'soon'); // replaced as a whole
    const want = namedIn(store.getCached(CH)?.facts);
    named = Math.max(named, want.length);
    assert.equal(sorted(store.namedFactsOf(CH)), sorted(want), `after change ${i}`);
  }
  assert.ok(named > 5, 'the test had some to find');
  await store.flushAll();
  const want = sorted(namedIn(store.getCached(CH)?.facts));
  store = new PlayerStore(dir);
  assert.deepEqual(store.namedFactsOf(CH), [], 'not loaded');
  await store.get(CH);
  assert.equal(sorted(store.namedFactsOf(CH)), want, 'after a restart');
});

test('1030: with 256 players online a pass looks only into the cells its facts are about', () => {
  const store = new PlayerStore(tmpDataDir());
  const ids = Array.from({ length: 256 }, (_, i) => `c${i.toString(16).padStart(24, '0')}`);
  let looked = 0;
  for (const id of ids) {
    store.update(id, (d) => { // 60 cells their quests changed, as the store holds them
      d.facts = Object.fromEntries(Array.from({ length: 60 }, (_, c) => [`${c},0`, { 'c:1:1': { t: 'dead' } as Fact }]));
    }, 'sweep');
    const facts = store.getCached(id)!.facts!;
    for (const cell of Object.keys(facts)) { // from here on, every look into a cell is counted
      const refs = facts[cell]!;
      Object.defineProperty(facts, cell, { enumerable: true, configurable: true, get: () => { looked++; return refs; } });
    }
  }
  const deps = { online: () => ids.map((charId, i) => ({ id: i + 2, charId })), player: () => undefined, facts: (c: string, k: string) => store.getCached(c)?.facts?.[k],
    allFacts: (c: string) => store.getCached(c)?.facts as Record<string, CellFacts> | undefined, namedFacts: (c: string) => store.namedFactsOf(c),
    writeFacts: (cs: string[], cell: string, ref: string, f: Fact | undefined) => cs.every((c) => (f ? setFact(store, c, cell, ref, f) : clearFact(store, c, cell, ref))) };
  const forks = new PhaseForks(deps as never), escorts = new EscortForks(deps as never);
  forks.sweep(); escorts.sweep();
  assert.equal(looked, 256 * 60, 'the first pass looks at everything, once');
  looked = 0;
  for (let i = 0; i < 20; i++) { forks.sweep(); escorts.sweep(); }
  assert.equal(looked, 0, 'twenty more passes look into no cell');
  setFact(store, ids[7]!, '3,0', 'c:1:1', { t: 'forked', id: 'gone' } as Fact); // a fight that is over
  looked = 0;
  assert.equal(forks.sweep(), 1, 'it is found');
  assert.ok(looked > 0 && looked <= 12, `and only that cell was looked into: ${looked}`);
  assert.equal(store.getCached(ids[7]!)!.facts!['3,0'], undefined, 'and forgotten');
});
