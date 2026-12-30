// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2427 (OT3-2275, finding 709, the rest) without a browser: his place, his script and the sale's line in the retail files, and what is read out of the record and the server's lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, arrivalsInto, code, dist, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, standsAt } from './partsplan';

interface Scen { PIT: string; SLAVE: string; OTHER: string; SELLER: string; PAID: string[]; AT: { slave: { stands: number[] }; door: { cell: string; at: number[] }; market: { cell: string; at: number[] } };
  paidIn(d: unknown): string[]; handed(e: { stage: string; actor: string; outcome: string }[]): { came: number; tried: string[]; others: string[] } }
const file = scenarioFile('s2427'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;
const near = (p: number[], q: number[]) => dist(p, { x: q[0]!, y: q[1]!, z: q[2]! });

test('s2427: paid for is both locals, and a hand-over is one that reached him', { skip: gone }, async () => {
  await checkParts('s2427');
  const { paidIn, handed, SLAVE, OTHER } = await load();
  assert.deepEqual(paidIn({ memberVars: { pit: { 'c:1:1': { slaveStatus: 2, doOnce: 1 }, 'c:2:1': { slaveStatus: 2, doOnce: 0 }, 'c:3:1': { slaveStatus: 1 } } } }), ['c:1:1']);
  assert.deepEqual(paidIn({}), []);
  const e = (actor: string, outcome: string, stage = 'bought') => ({ stage, actor, outcome });
  assert.deepEqual(handed([e(SLAVE, 'not_relevant'), e(SLAVE, 'forked')]), { came: 1, tried: ['not_relevant', 'forked'], others: [] });
  assert.equal(handed([e(SLAVE, 'forked'), e(SLAVE, 'already')]).came, 2, 'twice is red');
  assert.deepEqual(handed([e(OTHER, 'forked'), e(SLAVE, 'forked', 'mv_slavemule:30')]), { came: 0, tried: [], others: [OTHER] });
});

test('s2427: he stands there, his script says "follow" once, and the sale writes what the scenario writes', { skip }, async () => {
  const { db, doors } = await retail(), { PIT, SLAVE, OTHER, SELLER, PAID, AT } = await load();
  standsAt(db, SLAVE, PIT, AT.slave.stands);
  assert.equal(placesOf(db, OTHER)[0]?.cell, PIT.toLowerCase());
  assert.ok(near(placesOf(db, SELLER)[0]!.pos!, AT.market.at) < 200, 'beside the seller');
  assert.ok(arrivalsInto(doors, PIT).some((p) => near(p, AT.door.at) < 50), 'the way in');
  for (const who of [SLAVE, OTHER]) {
    const s = code(scriptOn(db, who).text);
    assert.match(s, /slaveStatus == 2[\s\S]*doOnce == 0[\s\S]*AIFollow Player[\s\S]*Set doOnce to 1/i, who);
  }
  const sale = [...db.dials.values()].flatMap((d) => [...d.infos.values()]).filter((i) => i.actor?.toLowerCase() === SELLER && new RegExp(`Set "${SLAVE}"\\.slaveStatus to 2`, 'i').test(code(i.result)));
  assert.ok(sale.length > 0);
  assert.match(PAID.at(-1)!, /slaveStatus to 2$/, 'doOnce goes first');
  assert.match(PAID[0]!, /doOnce to 1$/);
});
