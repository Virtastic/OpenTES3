// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2365 (findings 2540, 2545, 2282, 2469, 1377, 2541, 2542) without a browser: the scripts, lines and places it stands on are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { srcMatch } from './srcassert';
import { DIR, MW, code, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts, lineWrites } from './partsplan';

interface Heard { at: number; id: string }
interface Scen {
  SHRINE: string; CARNIUS: string;
  HUNT: { cell: string; who: string; quest: string; sent: number; spoken: number; script: string; local: string; told: number };
  FIGHT: { quest: string; at: number; by: { x: number; y: number; z: number }; floor: number }; CURSE: { cell: string; who: string; spell: string; quest: string; paid: number };
  CHEST: { cell: string; rec: string; ore: string; n: number; quest: string; asked: number; taken: number; local: string };
  STONE: { cell: string; at: { x: number; y: number; z: number }; stone: string; rec: string; key: string; quest: string; done: number; local: string; sound: string };
  hearStarts(w: unknown): number; soundOf(heard: Heard[], spans: [number, number][]): string | null; ringsOf(heard: Heard[], id: string, since?: number): number;
  SIEGE: { quest: string; over: number; cell: string; at: { x: number; y: number; z: number }; wolves: string[] };
}
const file = scenarioFile('s2365'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2365: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2365'); });

test('s2365: everybody and the chest are where it looks for them', { skip }, async () => {
  const { SHRINE, CARNIUS, HUNT, CHEST, SIEGE, CURSE } = await load(), { db } = await retail();
  if (!db.scripts.get(HUNT.script)) return; // without Bloodmoon
  for (const [rec, cell] of [[CARNIUS, SHRINE], [HUNT.who, HUNT.cell], [CHEST.rec, CHEST.cell], [CURSE.who, CURSE.cell], ...SIEGE.wolves.map((w) => [w, SIEGE.cell])] as [string, string][])
    assert.ok(placesOf(db, rec).some((p) => p.cell === cell.toLowerCase()), `${rec} in ${cell}`);
  for (const w of SIEGE.wolves) { const p = placesOf(db, w)[0]!.pos!; assert.ok(Math.hypot(p[0]! - SIEGE.at.x, p[1]! - SIEGE.at.y) < 1_500, `${w} is in sight of where A stands`); }
});

test('s2365: A waits for Carnius in his own room, not a floor below him', { skip }, async () => {
  const { CARNIUS, FIGHT: { by, floor } } = await load(), { db } = await retail(), p = placesOf(db, CARNIUS)[0]?.pos;
  if (!p) return; // without Bloodmoon
  assert.ok(Math.hypot(p[0]! - by.x, p[1]! - by.y) < 100 && Math.abs(p[2]! - by.z) < floor, `he stands at ${p}`);
});

test('s2365: the scripts remember what it says they remember', { skip }, async () => {
  const { HUNT: H, CHEST: C } = await load(), { db } = await retail(), hunt = code(String(db.scripts.get(H.script) ?? ''));
  if (!hunt) return;
  srcMatch(hunt, new RegExp(`Journal BM_Wildhunt ${H.sent}[\\s\\S]*set bm_hircine\\.speech to 1\\s*set ${H.local} to ${H.told}\\s*endif\\s*if \\( ${H.local} == ${H.told} \\)\\s*if \\( GetJournalIndex BM_WildHunt == 85`, 'i'));
  const his = code(scriptOn(db, H.who).text);
  srcMatch(his, /if \( speech == 0 \)\s*return/i);
  srcMatch(his, new RegExp(`Journal BM_WildHunt ${H.spoken}`, 'i'));
  const chest = code(scriptOn(db, C.rec).text);
  srcMatch(chest, new RegExp(`if \\( ${C.local} == 0 \\)\\s*additem "${C.ore}" ${C.n}\\s*set ${C.local} to 1\\s*elseif \\( ${C.local} == 1 \\)\\s*if \\( "${C.rec}"->GetItemCount "${C.ore}" == 0 \\)\\s*Journal ${C.quest} ${C.taken}`, 'i'));
});

test('s2365: the lines that began the fight and lifted the curse', { skip }, async () => {
  const { CARNIUS, FIGHT: F, CURSE: C } = await load(), { db } = await retail();
  if (db.dials.get('skaal attack')) lineWrites(db, 'skaal attack', '999522272564318481', CARNIUS, F.quest, F.at);
  const by = [...db.dials.values()].flatMap((d) => [...d.infos.values()]).filter((i) => code(i.result).toLowerCase().includes(`"${C.who}"->removespell "${C.spell}"`));
  assert.ok(by.some((i) => new RegExp(`Journal "${C.quest}" ${C.paid}\\b`, 'i').test(code(i.result))), 'a line of that stage takes it off him');
});

test('s2365: the stone rings once by its script, and nothing else there rings with it', { skip }, async () => {
  const { STONE: S, CHEST: C } = await load(), { db } = await retail();
  if (!placesOf(db, S.stone).length) return; // without Bloodmoon
  for (const rec of [S.stone, S.rec]) {
    const [p, more] = placesOf(db, rec);
    assert.ok(p && !more && p.cell === S.cell, `${rec} in ${S.cell}`);
    assert.ok(Math.hypot(p.pos![0]! - S.at.x, p.pos![1]! - S.at.y) < 400, `${rec} is beside where A stands`);
  }
  srcMatch(code(scriptOn(db, S.rec).text), new RegExp(`GetJournalIndex ${S.quest} == ${S.done} \\)\\s*if \\( ${S.local} == 0 \\)\\s*PlaySound "?${S.sound}"?\\s*set ${S.local} to 1`, 'i'));
  srcMatch(code(scriptOn(db, C.rec).text), new RegExp(`Journal ${C.quest} ${C.taken}\\s*set ${C.local} to 2`, 'i'));
});

test('s2365: the page notes each sound as it begins, and the ring is told from the others', { skip: gone }, async () => {
  const m = await load(), played: unknown[] = [];
  class Node { buffer: unknown; start(...a: unknown[]): void { played.push(a); } }
  const w = { AudioBufferSourceNode: Node, WeakMap } as unknown as { __s2365heard: Heard[] };
  assert.equal(m.hearStarts(w), 1);
  assert.equal(m.hearStarts(w), 0, 'once a page');
  const buffer = (...d: number[]) => ({ numberOfChannels: 1, length: d.length, sampleRate: 22_050, getChannelData: () => Float32Array.from(d) });
  const play = (b: unknown, offset?: number) => { const n = new Node(); n.buffer = b; n.start(0, offset); };
  play(buffer(0.1, 0.5)); play(buffer(0.1, 0.5)); play(buffer(0.1, 0.4)); play(buffer(0.1, 0.5), 3); play(undefined);
  assert.equal(played.length, 5, 'every sound is played');
  const ids = w.__s2365heard.map((h) => h.id);
  assert.equal(ids.length, 3, 'neither one that goes on nor an empty one is a new sound');
  assert.ok(ids[0] === ids[1] && ids[0] !== ids[2], 'told by its samples');
  const h = [[10, 'wind'], [100, 'ring'], [120, 'step'], [200, 'ring'], [300, 'ring'], [310, 'wind']].map(([at, id]) => ({ at, id }) as Heard);
  assert.equal(m.soundOf(h, [[95, 130], [195, 230], [295, 330]]), 'ring');
  assert.equal(m.soundOf(h, [[0, 400]]), null, 'more than one could be it');
  assert.equal(m.soundOf([...h, { at: 500, id: 'ring' }], [[95, 130], [195, 230], [295, 330]]), null, 'it began by itself as well');
  const r = [1_000, 1_500, 9_000].map((at) => ({ at, id: 'ring' }));
  assert.deepEqual([m.ringsOf(r, 'ring'), m.ringsOf(r, 'ring', 5_000), m.ringsOf(r, 'wind')], [2, 1, 0]);
});

test('a run says which parts it left out, as a line the harness counts as SKIPPED', { skip: gone }, async () => {
  const m = await import(pathToFileURL(join(DIR, '_parts.mjs')).href) as { leftOut(ctx: { log(s: string): void }, extra: number[], needs?: Record<string, [string, string]>): void };
  const said: string[] = [], ctx = { log: (s: string) => { said.push(s); } };
  m.leftOut(ctx, []);
  assert.deepEqual(said, [], 'nothing left out, nothing said');
  m.leftOut(ctx, [7, 8], { 7: ['a/b.ts', 'theMend'] });
  assert.deepEqual(said, ['SKIP: not played, for the mend is not in this tree: 7 (no "theMend" in a/b.ts); 8 (played only when named)']);
});
