// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: RANDOM STORIES: things taken, put, dropped, picked up and given while the line or the server dies (everyplace.ts). A tool to play the same
// stories on two trees and compare them: some come out wrong on every tree so far, so nothing is played unless OMW_RUNS says how many.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settle } from './partygroup';
import { CHESTS, GOLD, HOUSE, RING, SHIELD, everywhere, kill, start, sum, type Mover } from './everyplace';
import { GROUP_CELL } from './partygroup';

const IDS = [RING, GOLD, SHIELD], NO = process.env.OMW_NO !== '0';
const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
const dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const RULES = { warmMoves: true, opFirst: true };

/** One thing done at random, among those the page sees as possible. */
async function act(m: Mover, rnd: () => number, st: { quest: boolean }): Promise<string> {
  const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)]!;
  const here = CHESTS.filter(([, c]) => c === m.cell).map(([i]) => i), some = (n: number): number => Math.min(n, 1 + Math.floor(rnd() * 3));
  const can: [string, () => Promise<void>][] = [];
  for (const id of IDS) {
    if (m.have(id) > 0) { const n = some(m.have(id)); can.push([`drop ${n} ${id}`, () => m.drop(id, n)]); for (const i of here) can.push([`put ${n} ${id} into ${i}`, () => m.put(i, id, n)]); }
    for (const i of here) { const b = m.chests.get(i)!.get(id) ?? 0; if (b > 0) { const n = some(b), o = Math.floor(rnd() * 3); can.push([`take ${n} ${id} from ${i} (${o})`, () => m.take(i, id, n, o)], [`take ${n} ${id} from ${i} (${o})`, () => m.take(i, id, n, o)]); } }
  }
  for (const [net, [id, n, cell]] of m.floor) if (cell === m.cell) can.push([`pick up ${n} ${id}`, () => m.pick({ net })], [`pick up ${n} ${id}`, () => m.pick({ net })]);
  for (const i of m.loose) if ((i === 4711) === (m.cell === GROUP_CELL)) can.push([`pick up the loose ${i}`, () => m.pick({ loose: i })]);
  can.push(['go through the door', () => m.go(m.cell === GROUP_CELL ? HOUSE : GROUP_CELL)]);
  if (process.env.OMW_GIFTS) for (const id of [RING, GOLD]) can.push([`a gift: ${id}`, () => m.gift(id, 1)]); // (would move every seed)
  if (!st.quest) can.push(['quest', async () => { st.quest = true; await m.quest(); }]);
  const [what, f] = pick(can);
  if (NO && /^(drop|put)/.test(what) && rnd() < 0.3) { m.slowNo = rnd() < 0.5; await m.refused(f); return `${what} (refused${m.slowNo ? ', late' : ''})`; }
  await f();
  return what;
}

// Seeds and length by hand: OMW_SEED, OMW_RUNS (none without it), OMW_STEPS, OMW_GIFTS (the server gives things too), OMW_NO=0 (it refuses nothing).
const RUNS = Number(process.env.OMW_RUNS ?? 0), SEED = Number(process.env.OMW_SEED ?? 1), STEPS = Number(process.env.OMW_STEPS ?? 6);
for (let run = 0; run < RUNS; run++) test(`a line that dies anywhere, story ${SEED + run}`, async (t) => {
  const rnd = dice((SEED + run) * 7919), st = { quest: false };
  const m = await start(t, `Mover${run}`, RULES, BEFORE);
  const given = (id: string): number => m.gifts.get(id) ?? 0;
  const want = async (): Promise<Record<string, number>> => ({ [RING]: 6 + (await m.taken()).length + (st.quest ? 1 : 0) + given(RING), [GOLD]: 200 + (st.quest ? 20 : 0) + given(GOLD), [SHIELD]: 1 });
  const wrong: string[] = [], said: string[] = [];
  for (let i = 0; i < STEPS && !wrong.length; i++) {
    const from = said.length;
    for (let k = Math.floor(rnd() * 3); k > 0; k--) said.push(await act(m, rnd, st));
    m.left = Math.floor(rnd() * 5); // so many more messages get through
    for (let k = 1 + Math.floor(rnd() * 3); k > 0; k--) said.push(`~${m.left <= 0 ? 'unheard' : m.left}~ ${await act(m, rnd, st)}`);
    const how = process.env.OMW_HOW ? Number(process.env.OMW_HOW) : Math.floor(rnd() * 5);
    if (how === 3) { await kill(t, m); m.token = undefined; } else await m.lose();
    await m.back(how === 2 || (how === 3 && rnd() < 0.5), how !== 1);
    said.push(`== back: ${['on the token', 'signed in anew', 'a new page', 'the server was killed', 'on the token'][how]}`);
    if (rnd() < 0.3) { await m.lose(); await m.back(rnd() < 0.5); said.push('== and once more'); }
    m.declare(); await m.answers(); await settle(20); await m.answers();
    const at = await everywhere(m, IDS);
    for (const [c] of CHESTS) { const b = m.chests.get(c)!; b.clear(); for (const id of IDS) if (at[id]![`chest ${c}`]) b.set(id, at[id]![`chest ${c}`]!); }
    for (const id of IDS) {
      const have = sum(at[id]!), should = (await want())[id]!;
      if (have !== should) wrong.push(`${id}: ${have} of ${should} (${JSON.stringify(at[id])}, the page ${m.have(id)}) after\n    ${said.slice(from).join('\n    ')}\n    ${m.log.slice(-4).join('; ')}`);
      else if (m.have(id) !== at[id]!['pack']) wrong.push(`${id}: the page has ${m.have(id)}, the record ${at[id]!['pack']} after ${said.slice(from).join(' | ')}`);
    }
  }
  m.c.close();
  assert.deepEqual(wrong, []);
});
