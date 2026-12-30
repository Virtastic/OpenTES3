// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2452, people close up, without a browser: the clothes, the faces, the voice and the spot are the game's, and each verdict needs its control.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MW, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { landOf } from './landof';
import { srcMatch } from './srcassert';

type Page = { within: number; across: number; there?: boolean };
type Two = { silent: number | null; speaking: number | null };
type Said = { wrong?: string | null; unjudged?: string };
type S = { ORDER: number[]; CLAIMS: object; PAGES: Record<string, number>; LIMIT_MS: Record<string, number>; PARTS: object; LOOKS: object; timeoutMs: number; HOST: string; VOICE: string; TORCH: string; SPOT: { x: number; y: number };
  PIECES: Record<string, [string, number]>; RACES: { name: string; head?: string; hair?: string; wears: string[] }[]; mouthSays: (x: Two & { head: number; lips: Two; brow: Two }) => Said; spread: (a: number[], b: number[], apart: (x: number, y: number) => number) => Page; stateOf: (p: Page, least?: number) => string;
  ASIDE: { x: number; y: number }; pieceSays: (w: string, p: { own: Page; friend: Page }) => Said };
const file = scenarioFile('s2452'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async (): Promise<S> => await scenarioExports(file!) as unknown as S;

test('s2452: three parts, each with a claim, pages, a limit and a function', { skip: gone }, async () => {
  const s = await load();
  assert.deepEqual(s.ORDER, [2871, 3559, 3681]);
  for (const o of [s.CLAIMS, s.PAGES, s.LIMIT_MS, s.PARTS, s.LOOKS]) assert.deepEqual(Object.keys(o).map(Number), s.ORDER);
  assert.ok(Object.values(s.PAGES).every((n) => n <= 2));
  assert.ok(Object.values(s.LIMIT_MS).reduce((a, b) => a + b, 0) < s.timeoutMs);
  srcMatch(journeyText(), journeyRow('s2452'), 'JOURNEY.md has the row');
});

test('s2452: a mouth: wrong only when the face was still without a voice', { skip: gone }, async () => {
  const { mouthSays } = await load(), still = { silent: 1, speaking: 1.5 }, talks = { silent: 1, speaking: 20 }, good = { head: 0.7, ...talks, lips: talks, brow: still };
  assert.deepEqual(mouthSays(good), { wrong: null });
  assert.match(mouthSays({ ...good, ...still, lips: still }).wrong!, /stayed shut/);
  const sway = { silent: 8, speaking: 12 };
  assert.match(mouthSays({ ...good, ...sway, lips: sway, brow: sway }).wrong!, /stayed shut/, 'a sway is no speech');
  assert.match(mouthSays({ ...good, silent: 14, speaking: 60 }).unjudged!, /not still/);
  assert.match(mouthSays({ ...good, silent: null }).unjudged!, /too few/);
  assert.match(mouthSays({ ...good, head: 0.05, ...still, lips: still }).unjudged!, /head is not in/, 'a black or empty piece is still as well');
  assert.match(mouthSays({ ...good, brow: talks }).unjudged!, /not the mouth/, 'he nods or turns');
  assert.match(mouthSays({ ...good, lips: still }).unjudged!, /not where the mouth/);
});

test('s2452: a piece: on both pages, on one, on none', { skip: gone }, async () => {
  const { pieceSays } = await load(), yes = { within: 0.002, across: 0.1 }, no = { within: 0.002, across: 0.003 }, restless = { within: 0.08, across: 0.05 };
  assert.deepEqual(pieceSays('x', { own: yes, friend: yes }), { wrong: null });
  assert.match(pieceSays('x', { own: yes, friend: no }).wrong!, /on A's own page and not on the friend's/);
  assert.match(pieceSays('x', { own: no, friend: yes }).wrong!, /not on A's own/);
  assert.match(pieceSays('x', { own: no, friend: no }).unjudged!, /neither/);
  for (const pages of [{ own: yes, friend: restless }, { own: restless, friend: yes }, { own: restless, friend: no }]) assert.match(pieceSays('x', pages).unjudged!, /by itself/, 'one restless page is enough to say nothing');
  assert.match(pieceSays('x', { own: yes, friend: { ...yes, there: false } }).unjudged!, /does not show A at all/, 'a friend who vanished changes the picture as well');
});

test('s2452: a change is seen when the least across it is above the most within a side', { skip: gone }, async () => {
  const { spread, stateOf } = await load(), apart = (x: number, y: number) => Math.abs(x - y);
  assert.deepEqual(spread([0, 1, 2], [10, 11, 13], apart), { within: 3, across: 8 });
  assert.equal(stateOf(spread([0, 0.01, 0.02], [0.3, 0.31, 0.3], apart)), 'seen');
  assert.equal(stateOf(spread([0, 0.1, 0], [0.12, 0, 0.12], apart)), 'restless', 'a cloud that comes and goes');
  assert.equal(stateOf(spread([0, 0.001, 0], [0.002, 0.001, 0], apart)), 'unseen');
  assert.deepEqual([stateOf({ within: 0.02, across: 0.04 }), stateOf({ within: 0.02, across: 0.04 }, 0.05), stateOf({ within: 0.06, across: 0.04 }, 0.05)], ['seen', 'unseen', 'restless']);
});

test('s2452: where A waits is dry and about as high, out of the sight of B', { skip }, async () => {
  const { ASIDE } = await load(), { SHORE } = await scenarioExports(join(dirname(file!), '_shore.mjs')) as unknown as { SHORE: { x: number; y: number } }, land = landOf(join(MW!, 'Morrowind.esm'));
  const here = land.heightAt(SHORE.x, SHORE.y), there = land.heightAt(SHORE.x + ASIDE.x, SHORE.y + ASIDE.y);
  assert.ok(there > -60 && Math.abs(there - here) < 250, `${there} beside ${here}`);
});

test('s2452: the clothes, faces, voice and spot of the retail files', { skip }, async () => {
  const s = await load(), { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const things = new Map<string, { type: string; kind: number; ench: string }>(), bodies = new Set<string>();
  let host = '', near = Infinity;
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'ARMO') things.set(id, { type: r.type, kind: sub(r, 'AODT')!.readInt32LE(0), ench: zstr(sub(r, 'ENAM')) });
    if (r.type === 'CLOT') things.set(id, { type: r.type, kind: sub(r, 'CTDT')!.readInt32LE(0), ench: zstr(sub(r, 'ENAM')) });
    if (r.type === 'LIGH') things.set(id, { type: r.type, kind: 0, ench: '' });
    if (r.type === 'BODY') bodies.add(id);
    if (r.type === 'NPC_' && id === s.HOST) host = `${zstr(sub(r, 'RNAM')).toLowerCase()} ${sub(r, 'FLAG')!.readInt32LE(0) & 1 ? 'f' : 'm'}`;
    if (r.type === 'CELL' && id === "seyda neen, arrille's tradehouse") {
      let cur = '';
      for (const [k, v] of r.subs) if (k === 'NAME') cur = zstr(v).toLowerCase(); else if (k === 'DATA' && v.length >= 24 && cur === s.HOST) near = Math.hypot(v.readFloatLE(0) - s.SPOT.x, v.readFloatLE(4) - s.SPOT.y);
    }
  }
  // Armour kinds: 0 helmet, 1 cuirass, 3 right pauldron; clothing: 4 robe. Slots: types.Actor.EQUIPMENT_SLOT.
  const WANT: Record<string, [string, number, number]> = { bonemold: ['ARMO', 1, 1], helm: ['ARMO', 0, 0], robe: ['CLOT', 4, 11] };
  for (const [name, [type, kind, slot]] of Object.entries(WANT)) assert.deepEqual([things.get(s.PIECES[name]![0])?.type, things.get(s.PIECES[name]![0])?.kind, s.PIECES[name]![1]], [type, kind, slot], name);
  const [id, slot] = s.PIECES['shoulder']!, armour = things.get(id);
  assert.ok(armour?.type === 'ARMO' && [2, 3].includes(armour.kind), `a shoulder: ${JSON.stringify(armour)}`);
  assert.equal(slot, armour.kind === 2 ? 3 : 4, 'on its own side');
  assert.notEqual(things.get(s.PIECES['helm']![0])!.ench, '', 'the helm is enchanted');
  assert.equal(things.get(s.TORCH)?.type, 'LIGH');
  assert.equal(s.RACES[0]!.head, undefined, 'the first is as born');
  for (const r of s.RACES.slice(1)) { assert.ok(bodies.has(r.head!) && bodies.has(r.hair!), `${r.name}: ${[...bodies].filter((b) => b.startsWith(`b_n_${r.name}_m_h`)).slice(0, 8).join(', ')}`); assert.ok(!r.wears.includes('helm')); }
  for (const r of s.RACES) for (const w of r.wears) assert.ok(s.PIECES[w], w);
  assert.equal(host, 'high elf m', 'the voice is one of a high elf man');
  assert.ok(near > 120 && near < 220, `arm's length: ${near}`);
  assert.ok(existsSync(join(MW!, 'Sound', s.VOICE)), s.VOICE);
});
