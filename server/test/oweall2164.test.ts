// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2164: THE TABLE A CHANGE TO WHAT THE SERVER OWES A PACK HAS TO PASS. The server gives a thing, a quest's own line
// gives another like it, things are picked up and dropped, and the line dies in between: what is missing afterwards? Several rows
// are wrong today (docs/sp-with-friends/2164-*.md has them), so this runs only when asked for. Run it on the tree with the change
// and on the one without, and compare row by row: no row may get worse. (Finding 1500's second step mended 12 and broke 28.)
//   OMW_TABLE=1 npx tsx --test test/oweall2164.test.ts | grep '^ROW'                                    a ring
//   OMW_TABLE=1 OMW_THING=key_archcanon_private ... (or bk_nerevarinenotice, misc_dwrv_ark_cube00)      a key, a book, a quest thing
import test from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, LOOSE, RING as X, SHIELD, everywhere, play, start, sum } from './everyplace';

type Row = { group: string; acts: string; has: number; want: number };
const rows: Row[] = [];
const ends = (back: string): string => (back === 'kill' ? 'kill; back new; declare' : `lose; ${back}; declare`);
const BACKS = ['back new', 'back token', 'back login', 'kill'];

// None of it in the pack: one from the server, one from the quest's own line.
for (const [head, want] of [
  ...[2, 3, 4, 5].map((k): [string, number] => [`left ${k}; gift ${X} 1; quest`, 2]),
  [`left 4; quest; gift ${X} 1`, 2], [`left 5; quest; gift ${X} 1`, 2], [`gift ${X} 1; left 4; quest`, 2], [`gift ${X} 1; left 2; quest`, 2],
  [`left 5; gift ${X} 1; quest; put ${X} 1`, 2], [`left 6; gift ${X} 1; quest; put ${X} 1`, 2], [`left 6; gift ${X} 1; quest; drop ${X} 1`, 2],
  [`left 9; gift ${X} 1; quest; declare`, 2], [`left 4; gift ${X} 1; settle`, 1], ['left 4; quest', 1],
] as [string, number][]) for (const back of BACKS) rows.push({ group: 'once', acts: `${head}; ${ends(back)}`, has: 0, want });

if (X === 'ring_test_a') {
  // Two of it in the pack, and the same with gold.
  for (const back of BACKS) {
    for (const [id, n] of [[GOLD, 1], [GOLD, 7], [GOLD, 20], [GOLD, 40], [X, 1], [X, 2]] as const) for (const k of [3, 4]) rows.push({ group: 'more', acts: `left ${k}; gift ${id} ${n}; quest; ${ends(back)}`, has: 2, want: 0 });
    for (const a of [`left 4; quest; gift ${GOLD} 7`, `left 4; quest; gift ${X} 1`, `gift ${GOLD} 7; left 1; quest`, `gift ${GOLD} 40; left 2; quest`, `gift ${X} 1; left 1; quest`,
      `left 0; gift ${GOLD} 7; quest`, `left 0; gift ${X} 1; quest`, `quest; gift ${GOLD} 7`, `gift ${GOLD} 7; quest`]) rows.push({ group: 'more', acts: `${a}; ${ends(back)}`, has: 2, want: 0 });
  }
  // Picked up, and one like it dropped or put away in the same moment.
  for (const b of ['rush; ', '']) for (const mid of [`drop ${X} 1; `, `put ${X} 1; `, ''])
    for (const end of ['lose; back token', 'lose; back token; lose; back token', 'lose; back token; lose; back new', 'lose; back new; lose; back token'])
      rows.push({ group: 'pickup', acts: `${b}loose 4711; ${mid}${end}; declare`, has: 2, want: 0 });
  // Dropped, and back in the pack at once.
  for (const thing of [X, SHIELD, GOLD]) for (const end of ['lose; back new', 'lose; back token', 'stop; back new', 'stop; back token', 'settle'])
    rows.push({ group: 'native', acts: `native ${thing}; ${end}; declare`, has: 2, want: 0 });
  // In one bunch, or cut off, and the server stopped or killed.
  for (const acts of [
    ...['token', 'new'].flatMap((b) => [`rush; loose 4711; gift ${X} 1; stop; back ${b}`, `rush; gift ${X} 1; loose 4711; stop; back ${b}`, `rush; loose 4711; gift ${X} 1; lose; back ${b}`,
      `left 1; loose 4711; gift ${X} 1; lose; stop; back ${b}`, `rush; loose 4711; stop; back ${b}`, `rush; drop ${X} 1; quest; lose; back ${b}`]),
    'left 1; loose 4711; lose; back new; lose; stop; back new', 'left 1; loose 4711; lose; back new; loose 4711; lose; stop; back new',
    'left 1; loose 4711; lose; back new; loose 4711; declare; lose; stop; back new', 'left 1; loose 4711; lose; stop; back new; quest',
    `left 1; loose 4711; lose; stop; back new; take ${X} 1`, 'left 1; loose 4711; lose; kill; back new', 'loose 4711; left 0; loose 4712; lose; stop; back token',
    `rush; drop ${X} 2; quest; take ${X} 1; lose; back new`, `rush; drop ${GOLD} 5; quest; stop; back new`, `rush; put ${X} 2; quest; drop ${X} 1; lose; back new`,
    `rush; drop ${X} 1; gift ${X} 1; rush off; declare`, `rush; drop ${X} 1; quest; rush off; declare`, `rush; drop ${X} 1; quest; drop ${X} 1; lose; back new`,
    `put ${X} 2; rush; take ${X} 1; drop ${X} 1; quest; take ${X} 1; lose; back new`,
  ]) rows.push({ group: 'bunch', acts: `${acts}; declare`, has: 2, want: 0 });
}

for (const { group, acts, has, want } of rows) test(`finding 2164: ${group}: ${acts}`, { skip: process.env.OMW_TABLE !== '1' && 'only with OMW_TABLE=1' }, async (t) => {
  const own = has ? [{ id: X, n: has }] : [];
  const m = await start(t, 'Mover', { warmMoves: true, opFirst: true }, { pack: [{ id: GOLD, n: 100 }, ...own, { id: SHIELD, n: 1 }], chest: [{ id: GOLD, n: 50 }, ...own] });
  await play(t, m, acts);
  const at = await everywhere(m, [X, GOLD, SHIELD]), quest = acts.includes('quest') ? 1 : 0;
  if (has) at[X]!['loose'] = LOOSE.length - (await m.taken()).length;
  m.c.close();
  const off: string[] = [];
  for (const [id, n] of [[X, has ? 8 + quest + (m.gifts.get(X) ?? 0) : want], [GOLD, 200 + 20 * quest + (m.gifts.get(GOLD) ?? 0)], [SHIELD, 1]] as const) {
    const d = sum(at[id]!) - n;
    if (d !== 0) off.push(`${id} ${d > 0 ? '+' : ''}${d}${sum(at[id]!) === 0 ? ' (none left)' : ''}`);
    if (m.have(id) !== at[id]!['pack']) off.push(`${id}: the page has ${m.have(id)}, the record ${at[id]!['pack']}`);
  }
  console.log(`ROW|${X}|${group}|${acts}|${off.join(', ') || 'right'}`);
  assert.deepEqual(off, []);
});
