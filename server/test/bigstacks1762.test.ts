// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1762 (OT3-1063): the simulator does not answer in time, so the first player to open a merchant or a barrel says
// what is in it. The game's own stacks of more than a hundred (arrows, Dwemer coins) are believed, and the purse with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { MW } from './esmfacts';

const VALUES: Record<string, number> = { gold_001: 1, 'bonemold arrow': 2, 'chitin arrow': 1, misc_dwrv_coin00: 50, daedric_helm: 12_000 };

test('finding 1762: Missun Akin\'s 200 arrows and purse, 500 arrows in a chest and 246 coins in a closet stand; a forged stack does not', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  server.world.itemValue = (id) => VALUES[id];
  const marks: string[] = [];
  (server.world as unknown as { moderationNote: (a: string, k: string) => void }).moderationNote = (_a, k) => { marks.push(k); };
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew('Opener');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
  let index = 300;
  const open = async (id: string, n: number, gold?: number): Promise<{ n?: number; gold?: number; marks: number }> => {
    const ref = { __refnum: { index: index++, contentFile: 0 } }, before = marks.length;
    const told = c.waitEvent('ContainerState', (v) => (v as { ref?: typeof ref }).ref?.__refnum.index === ref.__refnum.index);
    c.sendEvent('ContainerOpen', { ref, cellKey: '0,0', contents: [{ id, n }], ...(gold === undefined ? {} : { gold }) });
    const s = (await told).value as { items: { n: number }[]; gold?: number };
    return { n: s.items[0]?.n, gold: s.gold, marks: marks.length - before };
  };
  assert.deepEqual(await open('bonemold arrow', 200, 150), { n: 200, gold: 150, marks: 0 });
  assert.deepEqual(await open('chitin arrow', 500), { n: 500, gold: undefined, marks: 0 });
  assert.deepEqual(await open('misc_dwrv_coin00', 246), { n: 246, gold: undefined, marks: 0 });
  assert.deepEqual(await open('chitin arrow', 501), { n: 100, gold: undefined, marks: 1 });
  assert.deepEqual(await open('daedric_helm', 101), { n: 100, gold: undefined, marks: 1 });
  assert.deepEqual(await open('something new', 101), { n: 100, gold: undefined, marks: 1 }, 'no value known');
});

test('finding 1762, retail: no record holds a stack past those bounds', { skip: MW && existsSync(joinPath(MW, 'Bloodmoon.esm')) ? false : 'no retail ESMs' }, () => {
  const VALUE_AT: Record<string, [string, number, boolean]> = { WEAP: ['WPDT', 4, false], MISC: ['MCDT', 4, false], INGR: ['IRDT', 4, false], ALCH: ['ALDT', 4, false],
    CLOT: ['CTDT', 8, true], ARMO: ['AODT', 8, false], BOOK: ['BKDT', 4, false], LOCK: ['LKDT', 4, false], PROB: ['PBDT', 4, false], REPA: ['RIDT', 4, false], LIGH: ['LHDT', 4, false], APPA: ['AADT', 12, false] };
  const value = new Map<string, number>(), big: { by: string; id: string; n: number }[] = [];
  const str = (b: Buffer): string => b.toString('latin1').split('\0')[0]!.toLowerCase();
  for (const file of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    const b = readFileSync(joinPath(MW!, file));
    for (let at = 0, size = 0; at + 16 <= b.length; at += 16 + size) {
      const type = b.toString('latin1', at, at + 4);
      size = b.readUInt32LE(at + 4);
      const va = VALUE_AT[type];
      if (!va && type !== 'NPC_' && type !== 'CREA' && type !== 'CONT') continue;
      let id = '';
      for (let s = at + 16, n = 0; s + 8 <= at + 16 + size; s += 8 + n) {
        const sub = b.toString('latin1', s, s + 4);
        n = b.readUInt32LE(s + 4);
        const v = b.subarray(s + 8, s + 8 + n);
        if (sub === 'NAME' && id === '') id = str(v);
        else if (va && sub === va[0]) value.set(id, va[2] ? v.readUInt16LE(va[1]) : v.readInt32LE(va[1]));
        else if (!va && sub === 'NPCO' && Math.abs(v.readInt32LE(0)) > 100) big.push({ by: id, id: str(v.subarray(4)), n: Math.abs(v.readInt32LE(0)) });
      }
    }
  }
  const items = big.filter((x) => x.id !== 'gold_001' && value.has(x.id)); // the rest are levelled lists: many rolls, no stack
  assert.ok(items.length >= 15, `${items.length} found`);
  for (const x of items) assert.ok(x.n <= 500 && x.n * value.get(x.id)! <= 15_000, `${x.by}: ${x.n} ${x.id}`);
});
