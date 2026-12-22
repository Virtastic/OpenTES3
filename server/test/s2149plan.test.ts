// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2149 judges findings 427, 686 and 881 from what it saw. Good facts pass; each fault put back in a small model, and each
// "it never happened", fails under its own finding. The quest's lines and the people of the manor are the retail ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2149-blows-that-count.mjs');
const opts = { skip: !existsSync(FILE) };
type Sample = [number, number, number, number];
interface Plan {
  JUDGE: Record<string, (seen: any) => void>; CLAIMS: Record<string, string>; GIFT: string[]; SAMPLE: string; HOME: string; CREEPER: string; DUMA: string;
  feet(quiet: Sample[], struck: Sample[]): { calm: number; blows: number[] }; giftIn(docs: object[], key: string): object | null;
}
const plan = async () => await import(FILE) as Plan;

/** A player strafing at 150 u/s, a blow every 1.7 s; after each the feet are held for `heldMs`. */
function strafe(ms: number, blowEvery = 0, heldMs = 0, speed = 150): Sample[] {
  const out: Sample[] = [];
  let x = 0, hp = 100, held = 0, pose = 0;
  for (let t = 0; t <= ms; t += 40) {
    if (blowEvery && t > 0 && Math.floor(t / blowEvery) > Math.floor((t - 40) / blowEvery)) { hp--; held = t + heldMs; }
    if (t >= held) x += speed * 0.04 * (Math.floor(t / 700) % 2 ? 1 : -1);
    if (t % 120 === 0) pose = x; // the pose is written ten times a second or so
    out.push([t, pose, 0, hp]);
  }
  return out;
}

test('s2149: each finding passes on a good run and fails on its own fault', opts, async () => {
  const p = await plan();
  const good: Record<string, object> = {
    881: { reached: 1, refused: 1, casts: 2, moved: 0, ai: 'active=Wander followTargets=0 pkg:Wander' },
    427: p.feet(strafe(5_000), strafe(30_000, 1_700)),
    686: { gift: { t: 'invDelta', items: { gold_001: 2000 } }, landed: 1, forked: true, lost: 12 },
  };
  assert.deepEqual(Object.keys(good).sort(), Object.keys(p.CLAIMS).sort(), 'every claim is judged');
  for (const [n, seen] of Object.entries(good)) p.JUDGE[n]!(seen);
  const bad = (n: number, change: object, says: RegExp) => assert.throws(() => p.JUDGE[n]!({ ...good[n], ...change }), says, `${n} ${JSON.stringify(change)}`);
  bad(881, { refused: 0, moved: 640 }, /Creeper went 640 u after A/);
  bad(881, { ai: 'active=Follow followTargets=1' }, /follows A/);
  bad(881, { refused: 0 }, /1 reached Creeper and 0 were refused/);
  bad(427, p.feet(strafe(5_000), strafe(30_000, 1_700, 700)), /the feet stood after a blow/);
  bad(686, { forked: false, lost: 0, landed: 4 }, /4 blow\(s\) connected and no fight started/);
  bad(686, { lost: 0 }, /lost no health/);
  // nothing was tested
  bad(881, { reached: 0, refused: 0 }, /nothing was tested/);
  bad(427, p.feet(strafe(5_000), strafe(6_000, 1_700)), /nothing was tested/);
  bad(427, p.feet(strafe(5_000, 0, 0, 5), strafe(30_000, 1_700)), /nothing was tested/);
  bad(686, { gift: null }, /nothing was tested/);
  bad(686, { landed: 0, forked: false }, /nothing was tested/);
});

test('s2149: the samples and the stored gift are read as the game and the server write them', opts, async () => {
  const p = await plan();
  let tick = () => {};
  const box: Record<string, any> = { window: { omw: { state: { pose: JSON.stringify({ x: 5, y: 6, z: 7 }), selfStats: '39/160' } } }, performance: { now: () => 41.6 }, JSON, Math, parseFloat,
    setInterval: (f: () => void) => { tick = f; return 1; }, clearInterval: () => {} };
  vm.runInNewContext(p.SAMPLE, box);
  tick();
  assert.equal(JSON.stringify(box['window'].__s2149), '[[42,5,6,39]]');
  const fact = { t: 'invDelta', items: { gold_001: 2000 } };
  assert.equal(p.giftIn([{}, { facts: { 'caldera, ghorak manor': { 'c:1:1': fact } } }], 'c:1:1'), fact);
  assert.equal(p.giftIn([{ facts: { x: { 'c:1:1': { t: 'dead' }, 'c:2:1': fact } } }], 'c:1:1'), null);
});

test('s2149: the retail game has these people and these lines', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  for (const id of [p.CREEPER, p.DUMA]) assert.equal(f.refs.filter((r) => r.id === id && r.cell.toLowerCase() === p.HOME.toLowerCase()).length, 1, id);
  const said = f.infos.filter((i) => i.actor === p.DUMA).map((i) => i.result.split(/\r?\n/).map((l) => l.trim()));
  assert.ok(said.some((lines) => p.GIFT.every((g) => lines.includes(g))), 'one answer of Duma has all three lines');
});
