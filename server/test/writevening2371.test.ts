// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2371, on the real server: AN EVENING WITH A WRIT. Three friends on one writ and a stranger beside them; the killer is
// seen. The simulator's crime, the death and the three pages' own stages in the order they come over the wire, then the guard, the writ
// that clears the bounty, and the report. Whose crime it was stays each one's own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, type Friend } from './partygroup';

const Q = 'mt_writsaren', GUARD = 300;
const TABLES = {
  'story-kills.json': { 'toris saren': [{ quest: Q, index: 80, source: 't' }, { quest: Q, index: 90, source: 't' }] }, 'story-talk.json': {},
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { [Q]: { name: 'w', kind: 'faction', stages: [10, 80, 90, 100, 110], branches: [100, 110], alternatives: [[80, 90]] } },
};

for (const first of ['the killer', 'a friend']) {
  test(`2371: three friends, one writ, one killer who was seen; ${first}'s page speaks first`, async (t) => {
    const w = await groupWorld(t, {}, undefined, TABLES);
    const k = await w.join('Killer'), f = await w.join('Friend'), g = await w.join('Third'), s = await w.join('Stranger');
    w.party(f, k, g); // the killer does not lead
    const doc = (x: Friend) => w.server.playerStore.getCached(x.charId) as unknown as { journal?: Record<string, number>; bounty?: number } | undefined;
    const at = (x: Friend) => doc(x)?.journal?.[Q];
    const says = async (x: Friend, index: number): Promise<void> => { for (const y of [k, f, g, s]) w.awake(y); x.c.sendEvent('JournalEntry', { questId: Q, index }); await settle(150); };
    for (const x of [k, f, g]) await says(x, 10);
    assert.deepEqual([k, f, g, s].map(at), [10, 10, 10, undefined]);

    // The simulator: the murder was seen, then he is dead (finding 398).
    w.peer.sendEvent('PlayerCrime', { id: k.id, bounty: 1000, kind: 'murder' });
    await until(() => k.me.bounty === 1000, 'the killer is wanted');
    for (const [x, n] of (first === 'the killer' ? [[k, 80], [f, 90], [g, 90]] : [[f, 90], [g, 90], [k, 80]]) as [Friend, number][]) await says(x, n);
    assert.deepEqual([k, f, g, s].map(at), [80, 90, 90, undefined], 'each at the stage of their own deed');
    assert.deepEqual([f, g, s].map((x) => x.me.bounty ?? 0), [0, 0, 0], 'nobody else is wanted');

    // The guard comes for the killer alone; the writ is honoured at 80 and the page reports the bounty gone.
    w.peer.sendEvent('PlayerArrest', { id: k.id, guard: contentRef(GUARD) });
    await k.c.waitEvent('PlayerArrest');
    k.c.sendEvent('CrimeUpdate', { bounty: 0, base: 1000, oseq: 1 });
    await until(() => (k.me.bounty ?? 0) === 0, 'cleared');
    for (const x of [f, g, s]) assert.equal(eventsOf(x.c, 'PlayerArrest').length, 0, `${x.name} is left alone`);

    await says(f, 110);
    assert.deepEqual([k, f, g].map(at), [80, 110, 110], 'the friends are paid; the killer still has their own report to make');
    await says(k, 100);
    assert.deepEqual([k, f, g, s].map(at), [100, 110, 110, undefined]);
  });
}
