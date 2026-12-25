// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 498 (OT3-1882): A SCRIPT THAT COUNTS A CHEST IN ANOTHER CELL, AFTER A RELOG.
// A character's own copy of a chest reaches their engine with that cell's state only. boneScript
// (a dialogue-started global) counts Jeanne's chest wherever the player stands: with its locals
// restored at join and the chest at its content default, it wrote EB_Bone 100 at once. The chests
// of container-reads.json that a character has a copy of are sent at join, before the scripts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import type { CellDoc } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const SHOP = 'vivec, jeanne: trader';
const SKEY = 'c:338697:0', KEY = 'c:338697:1'; // the scanner's key, and the world's
type Far = { c: { cellKey: string; ref: string; items: { id: string; n: number }[] }[] };

test('finding 498 wired: at join a character gets their own copy of each chest a script counts from afar, before the scripts start', async (t) => {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  for (const f of ['phase-refs.json', 'phase-ref-effects.json', 'phase-quests.json']) writeFileSync(join(dir, f), '{}');
  writeFileSync(join(dir, 'container-reads.json'), JSON.stringify({ [SHOP]: { [SKEY]: ['misc_dwarfbone_unique'] } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-secret-498' }, time: { scale: 0 }, limits: { harness: true } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const enter = async (name: string, existing: boolean) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
    c.sendCellChange('balmora', 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === 'balmora');
    return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId };
  };
  const ann = await enter('Ann', false), bob = await enter('Bob', false);
  assert.equal(ann.c.inbox.events.some((e) => e.name === 'FarContainers'), false, 'nothing of their own: nothing sent');
  // Ann has put the bone in the chest and the haunting has begun; Bob never touched the chest.
  const cells = (server.world as unknown as { cells: { get(k: string): Promise<CellDoc>; markDirty(k: string): void } }).cells;
  const doc = await cells.get(SHOP);
  doc.containers[KEY] = { items: [{ id: 'gold_001', n: 5 }], stateSeq: 2,
    views: { [ann.charId]: { items: [{ id: 'gold_001', n: 5 }, { id: 'misc_dwarfbone_unique', n: 1 }], stateSeq: 3 } } };
  cells.markDirty(SHOP);
  for (const id of [ann.charId, bob.charId]) server.playerStore.update(id, (d) => { d.scripts = ['bonescript']; d.scriptVars = { bonescript: { summon: 1 } }; });
  for (const [who, name] of [[ann, 'Ann'], [bob, 'Bob']] as const) {
    who.c.close();
    for (let i = 0; i < 200 && server.roster.inWorld().some((p) => p.name === name); i++) await new Promise((r) => setTimeout(r, 25));
  }
  const back = await enter('Ann', true);
  const names = back.c.inbox.events.map((e) => e.name);
  const far = back.c.inbox.events.find((e) => e.name === 'FarContainers')?.value as Far | undefined;
  assert.deepEqual(far?.c, [{ cellKey: SHOP, ref: KEY, items: [{ id: 'gold_001', n: 5 }, { id: 'misc_dwarfbone_unique', n: 1 }] }]);
  assert.ok(names.indexOf('GlobalScriptsSync') > names.indexOf('FarContainers'), 'before the scripts: ' + names.filter((n) => /Sync|Far/.test(n)).join(' '));
  const bobBack = await enter('Bob', true);
  assert.equal(bobBack.c.inbox.events.some((e) => e.name === 'FarContainers'), false, 'never another character\'s copy');
});
