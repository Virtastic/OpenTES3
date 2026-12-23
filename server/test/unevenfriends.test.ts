// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// AN EVENING OF THREE FRIENDS WHO ARE NOT AT THE SAME POINT (partydrops.ts uneven): one has played for weeks (the main quest half done, in
// two guilds, or late in the expansions), one has just left the ship, one is back after ten days in the middle of things. They play each other's quests in any order.
// UNEVEN_SEEDS=1,2,.. (seed % 3 picks who they are), UNEVEN_TURNS, UNEVEN_SAY=1 tells the evening; UNEVEN=solo plays each line alone (UNEVEN_LINES).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openTable, skip, type Uneven } from './partydrops';
import { LINE } from './storylines';

const ONLY = process.env.UNEVEN;
test('each line alone', { skip: skip || (ONLY !== 'solo' ? 'UNEVEN=solo' : false), timeout: 3_600_000 }, async (t) => {
  const ids = new Set(Object.values(LINE).flat().map((l) => l.id));
  const table = await openTable(new RegExp(`^(${[...ids].join('|')})$`, 'i'), undefined, true);
  const bad: string[] = [];
  try { await Promise.all(Object.entries(LINE).filter(([name]) => new RegExp(process.env.UNEVEN_LINES ?? '.').test(name)).map(async ([name, line]) => { for (const why of await table.lineAlone(line)) bad.push(`${name}: ${why}`); })); for (const w of table.withheld) t.diagnostic(`not handed over: ${w}`); assert.deepEqual(bad, []); } finally { await table.world.close(); }
});
const SEEDS = (process.env.UNEVEN_SEEDS ?? '3').split(',').map(Number), TURNS = Number(process.env.UNEVEN_TURNS ?? 40);
test('three friends at different points of their stories', { skip: skip || (ONLY === 'solo' ? 'solo' : false), timeout: 3_600_000 }, async (t) => {
  const ids = new Set(Object.values(LINE).flat().map((l) => l.id));
  const table = await openTable(new RegExp(`^(${[...ids].join('|')})$`, 'i'), undefined, true);
  const L = (name: string, at: number, steps = 0) => ({ line: LINE[name]!, at, steps });
  const isles: Uneven[] = [{ name: 'olda', lines: [L('tribunal', 8), L('bloodmoon', 13), L('thieves', 4)] }, { name: 'newt', lines: [L('town', 0), L('tribunal', 0), L('bloodmoon', 0), L('thieves', 0)] },
    { name: 'rina', lines: [L('tribunal', 3), L('bloodmoon', 7, 1), L('fighters', 3)] }];
  const houses: Uneven[] = [{ name: 'olda', lines: [L('redoran', 11), L('temple', 11), L('tong', 8)] }, { name: 'newt', lines: [L('town', 0), L('temple', 0), L('legion', 0), L('tong', 0), L('hlaalu', 0)] },
    { name: 'rina', lines: [L('hlaalu', 5, 1), L('legion', 7, 1), L('temple', 6)] }];
  const whom: Uneven[] = [{ name: 'olda', lines: [L('main', 11), L('mages', 10), L('fighters', 14)] }, { name: 'newt', lines: [L('town', 0), L('main', 0), L('fighters', 0), L('mages', 0)] },
    { name: 'rina', lines: [L('main', 5), L('mages', 7, 1), L('fighters', 6)] }];
  try {
    const bad: string[] = [];
    await Promise.all(SEEDS.map(async (seed) => {
      const said: string[] = [];
      const why = await table.uneven(seed, [houses, whom, isles][seed % 3]!, TURNS, (l) => said.push(l)).catch((e: Error) => [`threw ${e.stack?.slice(0, 400)}`]);
      if (process.env.UNEVEN_SAY) for (const l of said) t.diagnostic(`${seed}: ${l}`);
      bad.push(...why.map((w) => `seed ${seed}: ${w}`));
    }));
    for (const w of table.withheld) t.diagnostic(`not handed over: ${w}`);
    assert.deepEqual(bad, []);
  } finally { await table.world.close(); }
});
