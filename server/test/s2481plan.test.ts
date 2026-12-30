// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2481 (finding 2786 and section 7 of the fighting table) without a browser: its judges, the line it holds back, and the archer it strikes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

type Blow = { n: number; lost: number };
type Silence = { path: { t: number; x: number; y: number }[]; hp: number[]; bar: { page: number | null; sim: number }; arrows: { page: number[]; sim: (number | null)[] } };
interface Scen {
  judgeShare(first: Blow | null, later: Blow[]): [string, string]; judgePunch(s: { landed: number; took: number; hp: number[]; bounty: number }): string[]; judgeSilence(s: Silence): { bad: string[]; unseen: string[]; enough: boolean };
  heldLine(w: unknown, ms: number): string; arrowsIn(lines: string[]): number | null; WHO: string; CELL: string; GUARD: string; POST: { x: number; y: number };
}
const file = scenarioFile('s2481'), gone = skipWithout(file), skip = retailSkip(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2481: its parts, the first blow and the first punch', { skip: gone }, async () => {
  await checkParts('s2481');
  const { judgeShare, judgePunch } = await load(), later = [{ n: 21, lost: 0 }, { n: 20, lost: 7 }];
  assert.equal(judgeShare({ n: 20, lost: 8 }, later)[0], 'ok');
  assert.match(judgeShare({ n: 20, lost: 20 }, later).join(' '), /^bad the first blow went through the armour/);
  assert.match(judgeShare({ n: 20, lost: 0 }, later).join(' '), /^bad the first blow cost him nothing/);
  assert.match(judgeShare({ n: 30, lost: 3 }, later).join(' ') + judgeShare({ n: 20, lost: 2 }, [{ n: 20, lost: 10 }]).join(' '), /weakened twice/);
  for (const [f, l] of [[null, later], [{ n: 3, lost: 1 }, later], [{ n: 20, lost: 20 }, []], [{ n: 20, lost: 20 }, [{ n: 20, lost: 19 }]]] as [Blow | null, Blow[]][]) assert.equal(judgeShare(f, l)[0], 'skip');
  assert.deepEqual(judgePunch({ landed: 1, took: 6, hp: [90, 90], bounty: 40 }), []);
  assert.equal(judgePunch({ landed: 0, took: 0, hp: [90, 90], bounty: 40 }).length, 2);
  assert.match(judgePunch({ landed: 1, took: 6, hp: [90, 90], bounty: 80 })[0]!, /80, not 40/);
});

test('s2481: three seconds without a line', { skip: gone }, async () => {
  const { judgeSilence, heldLine, arrowsIn } = await load(), path = (stop: number) => Array.from({ length: 30 }, (_, i) => -1_200 + i * 150).map((t) => ({ t, x: Math.min(t, stop) * 0.3, y: 0 }));
  const good: Silence = { path: path(1_000), hp: [200, 180], bar: { page: 180, sim: 180 }, arrows: { page: [20, 20, 19], sim: [20, 20, 19] } };
  assert.deepEqual(judgeSilence(good), { bad: [], unseen: [], enough: true });
  assert.equal(judgeSilence({ ...good, hp: [200, 200] }).enough, true, 'nobody struck: said, and still a verdict');
  assert.equal(judgeSilence({ ...good, path: [] }).enough, false);
  assert.equal(judgeSilence({ ...good, arrows: { page: [20, 20, 19], sim: [20, 20, null] } }).enough, false);
  assert.match(judgeSilence({ ...good, path: path(9_000) }).bad[0]!, /went on for/);
  assert.match(judgeSilence({ ...good, bar: { page: 200, sim: 180 } }).bad[0]!, /the page's bar says 200/);
  assert.match(judgeSilence({ ...good, arrows: { page: [20, 20, 19], sim: [20, 19, 18] } }).bad[0]!, /left the simulator's bow/);
  assert.match(judgeSilence({ ...good, arrows: { page: [20, 20, 19], sim: [20, 20, 20] } }).bad[0]!, /took 0 arrows on the simulator/);
  assert.equal(judgeSilence({ ...good, path: [], hp: [200, 200], arrows: { page: [20, 20, 19], sim: [null, null, null] } }).unseen.length, 3);
  assert.equal(arrowsIn(['[mp] avatar use press: attacking=false body=1 weapon=long bow ammo=iron arrow x19 of 19 anim=x', 'other']), 19);
  assert.equal(arrowsIn(['other']), null);

  const log: string[] = [];
  let later = () => {};
  const sock = { readyState: 1, onmessage: (e: number) => { log.push(`in ${e}`); }, send: (d: Uint8Array) => { log.push(`out ${d.join()}`); } }, buf = new Uint8Array([1, 2]);
  assert.equal(heldLine({ __omwSock: sock, setTimeout: (f: () => void) => { later = f; } }, 3_000), 'ok');
  sock.send(buf); buf[0] = 9; sock.onmessage(5);
  assert.deepEqual(log, [], 'nothing goes out or comes in');
  later();
  sock.send(new Uint8Array([3])); sock.onmessage(6);
  assert.deepEqual(log, ['out 1,2', 'in 5', 'out 3', 'in 6'], 'all of it afterwards, in its order, as it was said');
  assert.match(heldLine({}, 1), /no open socket/);
});

test('s2481: he stands alone of his kind in the cells and wears armour, and guards stand around the post', { skip }, async () => {
  const { db, items } = await retail(), { WHO, CELL, GUARD, POST } = await load();
  assert.deepEqual(placesOf(db, WHO).map((p) => p.cell), [CELL.toLowerCase()]);
  assert.ok((items.get(WHO)?.items ?? []).filter((i) => /cuirass|greaves|boots|pauldron/.test(i)).length >= 5, JSON.stringify(items.get(WHO)?.items));
  assert.ok(placesOf(db, GUARD).some((p) => p.pos !== undefined && Math.hypot(p.pos[0]! - POST.x, p.pos[1]! - POST.y) < 2_500), 'a guard near the post');
});
