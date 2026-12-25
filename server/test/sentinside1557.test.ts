// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1557: SENT TO THE CLOCKWORK CITY ON A DEAD LINE, AND BACK IN MOURNHOLD AFTER THE RELOAD.
// The page keeps an unsent step for the next page (TR_SothaSil 20), but where the player stands is what the server
// last heard: outside. Almalexia offers the trip at 10 only and no door leads in (finding 692), so the quest was over.
// The same with Hircine's maze. Whoever died in there before finding 692 was mended is outside in the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { missingKey, QuestPlaceReturn, sentButOutside } from '../src/core/questplace';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CITY = 'Sotha Sil, Outer Flooded Halls', GLACIER = 'Solstheim, Mortrag Glacier: Entry';

test('finding 1557: who was sent in, is not done and stands outside', () => {
  const to = (cell: string | undefined, journal: Record<string, number>, ...log: number[]) =>
    sentButOutside(cell, { journal, journalLog: log.map((i) => ({ q: Object.keys(journal)[0] ?? 'none', i })) })?.cellKey;
  assert.equal(to('Mournhold Temple: High Chapel', { TR_SothaSil: 20 }), CITY);
  assert.equal(to('-20,23', { bm_wildhunt: 25 }), GLACIER, 'a werewolf\'s dream');
  assert.equal(to('-25,26', { BM_WildHunt: 93 }, 20, 85, 93), GLACIER, 'out by the last gate, and its 100 never came');
  assert.equal(to('Mournhold Temple: High Chapel', { TR_SothaSil: 10 }, 10), undefined);
  assert.equal(to('-20,23', { BM_WildHunt: 15 }, 10, 15), undefined);
  assert.equal(to('-25,26', { BM_WildHunt: 92 }, 92), undefined, 'a friend\'s credit: never in there, and no key to get out');
  for (const [cell, journal] of [
    ['Mournhold Temple: High Chapel', { TR_SothaSil: 100 }], ['0,0', {}],
    ['Sotha Sil, Dome of Udok', { TR_SothaSil: 50 }], ['Sotha Sil, Dome of Udok', { TR_SothaSil: 50, BM_WildHunt: 40 }], ['Magas Volar', { TR_SothaSil: 20 }], [undefined, { TR_SothaSil: 20 }],
  ] as [string | undefined, Record<string, number>][]) assert.equal(to(cell, journal, 20), undefined, `${cell} ${JSON.stringify(journal)}`);
});

test('finding 1557: nobody is locked into the maze: who took a key of its gates and has it no more stays outside', () => {
  const lacks = (at: number, pack: string[], took: string[] = [], owed: string[] = []) => missingKey(GLACIER, { journal: { BM_WildHunt: at },
    inventory: pack.map((id) => ({ id, n: 1 })), questLoot: took.map((k) => `cell|c:1:2|${k}`), questLootOwed: [{ items: owed }] });
  const K = (n: number) => `key_hircine${n}`;
  assert.equal(lacks(20, []), undefined, 'just sent: every key is still in there');
  assert.equal(lacks(50, ['Key_Hircine1'], [K(1)]), undefined);
  assert.equal(lacks(50, [], [K(1)]), K(1), 'put away at home');
  assert.equal(lacks(70, [K(1)]), K(2), 'Heart-Fang is dead, and his key is not in the pack');
  assert.equal(lacks(93, [K(1), K(2)]), K(3));
  assert.equal(lacks(93, [K(1), K(2)], [], [K(3)]), undefined, 'still owed: it is paid when they are in the world');
  assert.equal(lacks(93, [K(1), K(2), K(3)], [K(1), K(2), K(3)]), undefined);
  assert.equal(missingKey(CITY, { journal: { TR_SothaSil: 70 } }), undefined, 'the City asks for none');
  const moved: string[] = [], p = { id: 1, charId: 'c', cellKey: '0,0', inWorld: true } as unknown as Player;
  new QuestPlaceReturn({ same: () => true, doc: () => ({ journal: { BM_WildHunt: 20 }, questLoot: ['x|c:1:2|key_hircine1'] }), busy: () => false,
    move: (_p, at) => { moved.push(at.cellKey); }, after: (fn) => { fn(); } }).watch(p);
  assert.deepEqual(moved, []);
});

test('finding 1557: not while they are talking or down, not if they are inside by then, and once', () => {
  const p = { id: 1, charId: 'c', cellKey: '0,0', inWorld: true } as unknown as Player;
  let journal: Record<string, number> = { TR_SothaSil: 20 }, busy = true, here = true;
  const moved: string[] = [], due: (() => void)[] = [];
  const back = new QuestPlaceReturn({ same: () => here, doc: () => ({ journal }), busy: () => busy, move: (_p, at) => { moved.push(at.cellKey); }, after: (fn) => { due.push(fn); } });
  const tick = () => { for (const fn of due.splice(0)) fn(); };
  back.watch(p); back.watch(p);
  assert.equal(due.length, 1, 'one look for one player');
  tick(); assert.deepEqual(moved, [], 'talking');
  busy = false; tick(); assert.deepEqual(moved, [CITY]);
  tick(); assert.equal(due.length, 0);
  p.cellKey = CITY; back.watch(p); tick(); assert.equal(moved.length, 1, 'their own page brought them');
  p.cellKey = '0,0'; back.watch(p); journal = { TR_SothaSil: 100 }; tick(); assert.equal(moved.length, 1, 'the rest of the closed page\'s steps: done');
  journal = { TR_SothaSil: 20 }; back.watch(p); here = false; tick(); assert.equal(moved.length, 1, 'gone again');
  assert.equal(due.length, 0);
});

for (const late of [true, false]) test(`finding 1557: ${late ? 'the step of the closed page comes after the login' : 'the step was on record at the login'}: they are brought in`, async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  let c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Ann');
  const arrive = async () => { c.sendCellChange('0,0', 0, 0, 0); await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Ann' && p.cellKey === '0,0'), 'arrived'); };
  await arrive();
  const step = (stored: boolean) => c.sendEvent('JournalEntry', { questId: 'TR_SothaSil', index: 20, ...(stored ? { stored: true } : {}) });
  if (!late) {
    step(false);
    const charId = server.roster.inWorld()[0]!.charId;
    await c.waitUntil(() => server.playerStore.getCached(charId)?.journal?.['TR_SothaSil'] === 20, 'the step');
    c.close();
    for (let i = 0; i < 100 && server.roster.inWorld().length > 0; i++) await new Promise((r) => setTimeout(r, 50));
    c = await TestClient.connect(server.port);
    await c.joinExisting('Ann');
    await arrive();
  } else step(true);
  const m = await c.waitEvent('AdminTeleport', undefined, 15_000) as { value: { cellKey: string } };
  assert.equal(m.value.cellKey, CITY);
});
