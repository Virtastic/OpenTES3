// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2435 (OT3-2968, finding 1840; OT3-3097, finding 1845) without a browser: how it makes a body older, its judge, that both ages are on the right side of the server's
// limits, and that Kaushad carries the only belt of its kind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, arrivalsInto, dist, holdersOf, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { WorldState } from '../src/core/worldstate';

type Row = { at: number; since?: Record<string, number>; items: { id: string; n: number }[] };
interface Scen {
  YURT: string; DOOR: { x: number; y: number; z: number }; WHO: { rec: string; refnum: number; only: string; plain: string }; HOURS: Record<string, number>;
  older(doc: { forkCorpses?: Record<string, Row> }, refnum: number, item: string, hours: number): number;
  judgeBody(x: { lies: boolean; took: string; twice: string; has: number }): string | null;
}
const file = scenarioFile('s2435'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2435: only his body grows older, for each of its killers', { skip: gone }, async () => {
  await checkParts('s2435');
  const { older } = await load(), H = 3_600_000;
  const doc = { forkCorpses: { 'c:7:0': { at: 100 * H, since: { a: 90 * H }, items: [{ id: 'The_Belt', n: 1 }] }, 'c:8:0': { at: 100 * H, items: [{ id: 'the_belt', n: 1 }] } } };
  assert.equal(older(doc, 7, 'the_belt', 8), 1);
  assert.deepEqual([doc.forkCorpses['c:7:0'].at, doc.forkCorpses['c:7:0'].since.a, doc.forkCorpses['c:8:0'].at], [92 * H, 82 * H, 100 * H]);
  assert.equal(older(doc, 7, 'another', 8), 0, 'a body without the thing proves nothing');
  assert.equal(older({}, 7, 'the_belt', 8), 0);
});

test('s2435: what is right and what is not', { skip: gone }, async () => {
  const { judgeBody: j } = await load();
  assert.equal(j({ lies: true, took: 'moved:1', twice: 'moved:0', has: 1 }), null);
  assert.match(j({ lies: false, took: '', twice: '', has: 0 })!, /is gone/, 'without the mends');
  assert.match(j({ lies: true, took: 'moved:0', twice: 'moved:0', has: 0 })!, /not on him/);
  assert.match(j({ lies: true, took: 'moved:1', twice: 'moved:1', has: 2 })!, /2 belts/);
  assert.match(j({ lies: true, took: 'moved:1', twice: 'moved:0', has: 0 })!, /0 belts/, 'the server took it back');
});

test('s2435: eight hours are past an ordinary body, fifteen days past everything ordinary on a kept one', { skip: gone }, async () => {
  const { HOURS } = await load(), ms = (n: number) => HOURS[n]! * 3_600_000;
  assert.ok(ms(184001) > WorldState.FORK_CORPSE_TTL_MS && ms(184001) < WorldState.KEPT_CORPSE_TTL_MS);
  assert.ok(ms(184501) > WorldState.KEPT_CORPSE_TTL_MS);
});

test('s2435: he stands in the yurt alone with the only belt, near its door', { skip }, async () => {
  const { WHO, YURT, DOOR } = await load(), { db, doors, items } = await retail(), at = placesOf(db, WHO.rec);
  assert.equal(at.length, 1);
  assert.equal(at[0]!.cell, YURT.toLowerCase());
  assert.deepEqual([...db.placed.values()].filter((p) => p.cell === at[0]!.cell && ['NPC_', 'CREA'].includes(items.get(p.id)?.type ?? '')).map((p) => p.id), [WHO.rec], 'nobody else is there');
  assert.ok(dist(at[0]!.pos!, DOOR) < 400, `${at[0]!.pos}`);
  assert.ok(arrivalsInto(doors, YURT).some((p) => dist(p, DOOR) < 10), 'where the door sets one down');
  assert.ok([WHO.only, WHO.plain].every((i) => items.get(WHO.rec)!.items.includes(i)));
  assert.deepEqual(holdersOf(items, WHO.only), [WHO.rec]);
  assert.equal(placesOf(db, WHO.only).length, 0);
  assert.ok([...db.placed.keys()].some((k) => String(k).includes(String(WHO.refnum))), 'his number in the master file');
});
