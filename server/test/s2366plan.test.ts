// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2366 (findings 2551, 2096, 2549, 2332, 2553) without a browser: the people, the lines B still needs and the way out are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, dist, holdersOf, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

interface Needed { who: string; cell: string; out?: string; from?: { cell: string; via: string }; hands?: string; walks?: boolean; at: { x: number; y: number; z: number }; via: string; away?: string; needs: [string, number]; a: [string, number][]; b: [string, number][];
  talk: { topic?: string; choice?: number; expectInfo?: string }[]; brings?: [string, number]; faction?: string }
const file = scenarioFile('s2366'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => Object.values((await scenarioExports(file!) as unknown as { NEEDED: Record<string, Needed> }).NEEDED);

test('s2366: which parts are played, and for how long', { skip: gone }, async () => {
  await checkParts('s2366');
  for (const W of await load()) assert.ok(W.b.some(([q, i]) => q === W.needs[0] && i === W.needs[1]), `${W.who}: B is on the quest that needs them`);
});

test('s2366: they stand where it looks for them, beside something to jump from', { skip }, async () => {
  const { db } = await retail();
  for (const W of await load()) {
    const [home, more] = placesOf(db, W.who), cell = (W.out ?? W.cell).toLowerCase();
    assert.ok(home && !more && home.cell === cell && dist(home.pos!, W.at) < 90, `${W.who} at ${home?.cell} ${home?.pos}`);
    assert.ok(placesOf(db, W.via).some((p) => p.cell === W.cell.toLowerCase()), W.via);
    if (W.from) assert.ok(placesOf(db, W.from.via).some((p) => p.cell === W.from!.cell.toLowerCase()), W.from.via);
    if (W.away) assert.ok(placesOf(db, W.away).some((p) => p.cell === cell), W.away);
  }
});

test("s2366: B's quest needs a line of theirs", { skip }, async () => {
  const { db } = await retail(), all = [...db.dials.values()].flatMap((d) => [...d.infos]);
  for (const W of await load()) for (const s of W.talk) {
    if (!s.expectInfo) continue;
    const i = all.find(([id]) => id === s.expectInfo)?.[1];
    assert.ok(i && i.actor?.toLowerCase() === W.who, `${W.who}: ${s.expectInfo}`);
  }
  const T = (await load()).find((W) => W.hands)!, gives = code(all.find(([id]) => id === T.talk.at(-1)!.expectInfo)![1].result);
  assert.match(gives, new RegExp(`Journal,?\\s*"?${T.brings![0]}"?,?\\s*${T.brings![1]}\\b`, 'i'));
  assert.match(gives, new RegExp(`Player\\s*->\\s*AddItem,?\\s*"?${T.hands}"?,?\\s*1\\b`, 'i'), 'he hands it over by that line');
  assert.ok(holdersOf((await retail()).items, T.hands!).includes(T.who), 'and carries one');
  // Finding 2551, the rest: her line at that stage moves nothing on; it only has her walk.
  const M = (await load()).find((W) => W.walks)!, walk = all.find(([id]) => id === M.talk.at(-1)!.expectInfo)![1];
  assert.match(code(walk.result), /AiFollow,?\s*"?Player/i);
  assert.doesNotMatch(code(walk.result), /Journal/i);
  assert.ok(walk.conds.some((c) => c.name.toLowerCase() === M.needs[0] && c.cmp === '0' && c.value === M.needs[1]), 'at that stage alone');
  assert.ok(!all.some(([, i]) => i.actor?.toLowerCase() === M.who && /Journal/i.test(code(i.result)) && i.conds.some((c) => c.name.toLowerCase() === M.needs[0] && c.cmp === '0' && c.value === M.needs[1])), 'and no other line of hers there moves it on');
  const lines = all.map(([, i]) => i), last = (await load())[0]!.talk.at(-1)!.expectInfo;
  assert.match(code(all.find(([id]) => id === last)![1].result), /Journal HH_IndEsp3 50/i, 'the letter given to her is the step');
  assert.ok(lines.some((i) => i.actor?.toLowerCase() === 'vedam dren' && /Journal HH_WinCamonna 110/i.test(code(i.result))), 'he alone ends it');
});

test('s2366: whoever a line of theirs asks to be a member is one', { skip }, async () => {
  const { db } = await retail(), all = [...db.dials.values()].flatMap((d) => [...d.infos]);
  const asked: string[] = [];
  for (const W of await load()) for (const s of W.talk) {
    // a step without an expected line: any line of that topic which is this one's own
    const of = s.expectInfo ? all.filter(([id]) => id === s.expectInfo) : [...(db.dials.get(s.topic ?? '')?.infos ?? [])].filter(([, i]) => i.actor?.toLowerCase() === W.who);
    for (const [id, i] of of) if (i.pcFaction) { asked.push(W.who); assert.equal(W.faction, i.pcFaction.toLowerCase(), `${W.who}: ${id} is for members of ${i.pcFaction}`); }
  }
  assert.ok(asked.includes('bivale teneran') && asked.includes('lette'), `asked by ${asked.join(', ')}`);
});
