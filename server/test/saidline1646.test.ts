// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1646: THE ASSASSINS ONLY THE LEADER COULD CALL. Athyn Sarethi's greeting stands the two assassins of
// HR_GuardSarethi up, by a line that writes no stage. Friends beside each other see the leader's world; said to the friend who
// is not the leader, the line stood them up in that friend's own world only, and nobody saw them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEffectTables, sharedEffect } from '../src/phase/effectcheck';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
// @ts-expect-error a plain script without types
import { scan } from '../tools/scan-quests.mjs';

const X = 'c:50:1';
const line = (op: string, target: string) => ({ op, cmd: op, args: [], source: 'info:greeting 5:7', site: 'info:greeting 5:7:1', target,
  said: [{ quest: 'guard', cmp: 'ge', value: 10 }, { quest: 'guard', cmp: 'lt', value: 100 }] });
const REFS = { [CELL]: { 'c:50:0': { id: 'arsyn', ops: ['disable', 'enable'], stages: ['guard:100'] } } };
const TABLES = {
  'phase-ref-effects.json': { stages: {}, unattributed: [line('enable', 'arsyn'), line('disable', 'arsyn')], writers: {} },
  'phase-quests.json': { guard: { name: 'g', kind: 'faction', stages: [10, 50, 100] } },
};
const fact = (w: GroupWorld, f: Friend) => w.server.world.viewerFacts?.(f.charId, CELL)?.[X]?.t;
const journal = async (f: Friend, index: number) => { f.c.sendEvent('JournalEntry', { questId: 'guard', index }); await settle(150); };
const toggle = async (f: Friend, on: boolean) => { f.c.sendEvent('ObjectEnabled', { ref: contentRef(50), cellKey: CELL, enabled: on, script: '@dialogue:athyn' }); await settle(250); };

test('finding 1646: said to a friend, the line stands them up for the leader too, whose journal has it said as well', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const lead = await w.join('Avis'), friend = await w.join('Brannoc'), stranger = await w.join('Cyra'), done = await w.join('Dralas');
  await journal(done, 100);
  await journal(lead, 10);
  await journal(friend, 10);
  w.party(lead, friend, stranger, done);
  await toggle(friend, true);
  assert.equal(fact(w, friend), 'enabled');
  assert.equal(fact(w, lead), 'enabled', 'they are seen by both: both look at the leader\'s world');
  assert.equal(fact(w, stranger), undefined, 'not for who never began the quest (OT3-1479)');
  assert.equal(fact(w, done), undefined, 'nor for who has it behind them (finding 1182)');
});

test('finding 1646: what such a line takes away stays with who heard it (finding 1183)', () => {
  const t = buildEffectTables(TABLES['phase-ref-effects.json'], TABLES['phase-quests.json']);
  assert.equal(sharedEffect(t, 'enable', 'arsyn', { guard: 10 }, { guard: 10 }), true);
  assert.equal(sharedEffect(t, 'disable', 'arsyn', { guard: 10 }, { guard: 10 }), false);
});

const D = process.env.OMW_MWDATA ?? join(fileURLToPath(new URL('../../', import.meta.url)), 'play', 'mwdata');
const ESM = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(D, f));
test('finding 1646, retail: both assassins, for a friend from 10 to below 100', { skip: !ESM.every((f) => existsSync(f)) && 'retail masters absent' }, () => {
  const s = scan(ESM);
  const t = buildEffectTables(s.refEffects, s.quests);
  const at = (n: number | undefined) => ['arsyn salas', 'gragus lleran'].map((x) => sharedEffect(t, 'enable', x, n === undefined ? {} : { hr_guardsarethi: n }, { hr_guardsarethi: 10 }));
  assert.deepEqual([at(undefined), at(10), at(50), at(100)], [[false, false], [true, true], [true, true], [false, false]]);
  const said = (s.refEffects.unattributed as { op: string; target: string; said?: unknown[] }[]).filter((e) => e.said).map((e) => `${e.op} ${e.target}`);
  assert.deepEqual([...new Set(said)].sort(), ['enable almalexia', 'enable arsyn salas', 'enable gragus lleran', 'enable rat_telvanni_unique']);
});
