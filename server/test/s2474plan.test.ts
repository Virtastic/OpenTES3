// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2474 (OT3-3658, OT3-3677) without a browser: its parts, its two judges, the function it runs in the page, and where everybody stands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { landOf } from './landof';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

interface P { x: number; y: number; z: number }
interface Person extends P { who: string; index: number; side: number[] }
interface Scen {
  HOUNDS: { who: string; cell: string; next: string; line: number; placed: (P & { index: number })[]; inside: P; over: P; b: P }; PEOPLE: Person[]; REACH: number; FAR_IN: number; NEAR_IN: number;
  fromMiddle(at: P, p: P): number; cornerSpot(w: Person, inward: number): P; stepsTo(p: P, to: P): P[];
  judgeBites(s: { control: { a: number; b: number }; over: { a: number; b: number } }): { skip?: string; fail?: string } | null;
  moment(s: { up: number; down: number | null; died: number }): string | null; strikeWhenUp(w: unknown, key: string, cmd: string): number;
}
const file = scenarioFile('s2474'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;
const cellOf = (p: P): string => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;

test('s2474: its parts and its judges', { skip: gone }, async () => {
  await checkParts('s2474');
  const { judgeBites, moment } = await load(), n = (a: number, b: number) => ({ a, b });
  assert.equal(judgeBites({ control: n(12, 12), over: n(11, 12) }), null);
  assert.ok(judgeBites({ control: n(12, 12), over: n(4, 12) })?.fail);
  assert.ok(judgeBites({ control: n(5, 12), over: n(4, 12) })?.skip, "A's page draws fewer everywhere");
  assert.ok(judgeBites({ control: n(12, 12), over: n(2, 5) })?.skip && judgeBites({ control: n(3, 3), over: n(12, 12) })?.skip, 'too few');
  assert.equal(moment({ up: 1_000, down: null, died: 1_200 }), null, 'without the mend the arm stays up');
  assert.equal(moment({ up: 1_000, down: 1_700, died: 1_200 }), null, 'with it half a second longer');
  for (const no of [{ up: 0, down: null, died: 1_200 }, { up: 1_000, down: 1_150, died: 1_200 }, { up: 1_000, down: null, died: 0 }, { up: 1_300, down: null, died: 1_200 }]) assert.ok(moment(no), JSON.stringify(no));
});

test('s2474: the page strikes once, when an arm goes up, and notes when it comes down', { skip: gone }, async () => {
  const { strikeWhenUp } = await load(), sent: string[] = [];
  let tick = (): void => {}, ended = false;
  const last: Record<string, { fl: number; t: number }> = { k: { fl: 8, t: 1 } };
  const w = { __omwActorTap: { last }, omw: { send: (c: string) => sent.push(c) }, setInterval: (f: () => void) => { tick = f; return 7; }, clearInterval: () => { ended = true; }, __s2474: undefined as unknown };
  strikeWhenUp(w, 'k', 'hitn:x:400');
  const at = (fl: number, t: number): void => { last.k = { fl, t }; tick(); };
  tick();
  assert.deepEqual(sent, [], 'an arm that is up already is not going up');
  at(0, 2); at(8, 3); at(12, 4);
  assert.deepEqual([sent, w.__s2474], [['hitn:x:400'], { up: 3, down: null }]);
  at(4, 5);
  assert.deepEqual([sent.length, w.__s2474, ended], [1, { up: 3, down: 5 }, true]);
});

test('s2474: who stands where, and how far the poses reach', { skip: gone }, async () => {
  const { HOUNDS: H, PEOPLE, REACH, FAR_IN, NEAR_IN, fromMiddle, cornerSpot, stepsTo } = await load();
  srcMatch(readFileSync(join(ROOT, 'server', 'src', 'config.ts'), 'utf8'), new RegExp(`'actorCullRadius', ${REACH}\\)`));
  for (const p of [...H.placed, H.inside, H.b]) assert.equal(cellOf(p), H.cell);
  assert.equal(cellOf(H.over), H.next);
  assert.ok(H.over.x < H.line && Math.hypot(H.over.x - H.inside.x, H.over.y - H.inside.y) < 256, 'a step, no jump');
  for (const w of PEOPLE) {
    const far = cornerSpot(w, FAR_IN), near = cornerSpot(w, NEAR_IN), [x, y] = cellOf(w).split(',').map(Number) as [number, number];
    assert.equal(cellOf(far), `${x + w.side[0]!},${y + w.side[1]!}`, w.who);
    assert.equal(cellOf(near), cellOf(far), 'no border on the way');
    assert.ok(fromMiddle(w, far) > REACH + 500 && fromMiddle(w, near) < REACH - 500, w.who);
    let was: P = far;
    for (const p of stepsTo(far, near)) { assert.ok(Math.hypot(p.x - was.x, p.y - was.y) <= 200.001); was = p; }
  }
});

test('s2474: they are placed there and attack whoever comes', { skip: retailSkip(file) }, async () => {
  const { db } = await retail(), { HOUNDS: H, PEOPLE, FAR_IN, NEAR_IN, cornerSpot, stepsTo } = await load();
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string }>; sub: (r: unknown, t: string) => Buffer; zstr: (b: Buffer) => string };
  const fights = new Map([...readRecords(join(MW!, 'Morrowind.esm'))].filter((r) => r.type === 'NPC_' || r.type === 'CREA').map((r) => [zstr(sub(r, 'NAME')).toLowerCase(), sub(r, 'AIDT')?.readUInt8(2)]));
  for (const [who, at] of [...H.placed.map((p) => [H.who, p] as const), ...PEOPLE.map((p) => [p.who, p] as const)]) {
    const row = db.placed.get(`c:${at.index}:0`);
    assert.equal(row?.id, who, String(at.index));
    assert.ok(Math.hypot(row!.pos![0]! - at.x, row!.pos![1]! - at.y, row!.pos![2]! - at.z) < 5, who);
    assert.ok(fights.get(who)! >= 80, `${who}: ${fights.get(who)}`);
  }
  const land = landOf(join(MW!, 'Morrowind.esm')), ways = PEOPLE.flatMap((w) => stepsTo(cornerSpot(w, FAR_IN), cornerSpot(w, NEAR_IN))); // snapto: lifts to the ground, so only water matters
  for (const p of [H.inside, H.over, H.b, ...PEOPLE.map((w) => ({ ...w, x: w.x + 110 })), ...ways]) assert.ok(land.heightAt(p.x, p.y) > 8, `${Math.round(p.x)},${Math.round(p.y)}: ground ${land.heightAt(p.x, p.y)}`);
});
