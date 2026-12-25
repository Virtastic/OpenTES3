// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-287 (S7): a client's quest effect on a phase-relevant ref is checked against the build-time
// stage tables: known and reachable -> accepted; unknown -> counted (observe) or refused (enforce).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildEffectTables, judgeEffect, EffectCheck, type EffectCheckMode } from '../src/phase/effectcheck';
import type { CaptureEvent } from '../src/phase/capture';
import { metrics } from '../src/metrics';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const EFFECTS = {
  stages: {
    'ms_whiteguar:20': [{ op: 'enable', cmd: 'enable', target: 'Ashamanu', args: [], source: 's', site: 's:1' }],
    'ms_whiteguar:70': [{ op: 'disable', cmd: 'disable', target: 'ashamanu', args: [], source: 's', site: 's:2' }],
    'mg_stolenreport:1': [{ op: 'additem', cmd: 'additem', target: 'chest_x', args: ['bk_ajira1', 1], source: 's', site: 's:3' }],
  },
  unattributed: [{ op: 'startcombat', cmd: 'startcombat', target: 'seen-rei', args: [], source: 's', site: 's:4' },
    { op: 'kill', cmd: 'sethealth', target: 'seen-rei', args: [], source: 's', site: 's:5' }],
};
const QUESTS = { ms_whiteguar: { stages: [10, 20, 60, 70, 100] }, mg_stolenreport: { stages: [1, 50] } };

test('pure: staged, one step from, ungated and unexpected', () => {
  const t = buildEffectTables(EFFECTS, QUESTS);
  assert.equal(judgeEffect(t, 'disable', 'ashamanu', { ms_whiteguar: 70 }), 'staged');
  assert.equal(judgeEffect(t, 'disable', 'ashamanu', { MS_WhiteGuar: 100 }), 'staged', 'quest ids case-insensitive');
  assert.equal(judgeEffect(t, 'disable', 'ashamanu', { ms_whiteguar: 60 }), 'near', 'the dialogue result runs before its JournalEntry lands');
  assert.equal(judgeEffect(t, 'disable', 'ashamanu', { ms_whiteguar: 20 }), 'unexpected', 'two stages short');
  assert.equal(judgeEffect(t, 'disable', 'ashamanu', {}), 'unexpected');
  assert.equal(judgeEffect(t, 'additem', 'chest_x', {}), 'near', 'the first stage of an unstarted quest');
  assert.equal(judgeEffect(t, 'kill', 'seen-rei', undefined), 'ungated');
  assert.equal(judgeEffect(t, 'enable', 'ashamanu', { ms_whiteguar: 20 }), 'staged', 'target ids case-insensitive');
  assert.equal(judgeEffect(t, 'kill', 'ashamanu', { ms_whiteguar: 100 }), 'unexpected', 'op not listed for the target');
  assert.equal(judgeEffect(t, 'setdelete', 'ashamanu', { ms_whiteguar: 70 }), 'staged', 'SetDelete may be listed as a disable');
  // Without phase-quests.json the stages seen in the effects table stand in.
  const bare = buildEffectTables(EFFECTS);
  assert.equal(judgeEffect(bare, 'disable', 'ashamanu', { ms_whiteguar: 20 }), 'near');
});

function checker(mode: EffectCheckMode, opts: { allow?: string[]; tables?: boolean; journal?: Record<string, number> } = {}) {
  const t = opts.tables === false ? undefined : buildEffectTables(EFFECTS, QUESTS);
  return new EffectCheck({
    mode, allow: opts.allow ?? [], tables: () => t,
    refId: (_c, r) => (r === 'c:1:0' ? 'ashamanu' : r === 'c:2:0' ? 'Mod_NPC' : undefined),
    journal: () => opts.journal,
  });
}
const ev = (kind: CaptureEvent['kind'], refKey = 'c:1:0', system = false): CaptureEvent =>
  ({ kind, origin: 'effect', cellKey: 'x', refKey, args: {}, fromId: 1, system, causerCharId: 'A' });
const n = (kind: string, result: string) => metrics.questEffectChecks.get({ kind, result }) ?? 0;

test('modes: off checks nothing; observe counts and accepts; enforce refuses', () => {
  let b = n('disable', 'unexpected_observed');
  assert.equal(checker('off').check(ev('disable'), 'A'), 'ok');
  assert.equal(n('disable', 'unexpected_observed'), b);
  assert.equal(checker('observe').check(ev('disable'), 'A'), 'ok');
  assert.equal(n('disable', 'unexpected_observed'), b + 1);
  b = n('disable', 'unexpected_refused');
  assert.equal(checker('enforce').check(ev('disable'), 'A'), 'refuse');
  assert.equal(n('disable', 'unexpected_refused'), b + 1);
  // accepted when the journal is there, in enforce too
  const s = n('disable', 'staged');
  assert.equal(checker('enforce', { journal: { ms_whiteguar: 70 } }).check(ev('disable'), 'A'), 'ok');
  assert.equal(n('disable', 'staged'), s + 1);
  // the peer is never checked (world scripts are its job); ai/combat are no facts
  assert.equal(checker('enforce').check(ev('disable', 'c:1:0', true), 'A'), 'ok');
  assert.equal(checker('enforce').check(ev('combat'), 'A'), 'ok');
});

test('override list and no tables accept', () => {
  const o = n('disable', 'override');
  assert.equal(checker('enforce', { allow: ['mod_npc'] }).check(ev('disable', 'c:2:0'), 'A'), 'ok');
  assert.equal(n('disable', 'override'), o + 1);
  assert.equal(checker('enforce').check(ev('disable', 'c:2:0'), 'A'), 'refuse', 'not on the list: unknown');
  const nt = n('disable', 'no_table');
  assert.equal(checker('enforce', { tables: false }).check(ev('disable'), 'A'), 'ok');
  assert.equal(n('disable', 'no_table'), nt + 1);
});

// ------------------------------------------------------------------ wired

const CELL = '0,0';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });

async function world(t: test.TestContext, mode: EffectCheckMode) {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify({ [CELL]: { 'c:100:0': { id: 'ashamanu', ops: ['disable'], stages: [] } } }));
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify(EFFECTS));
  writeFileSync(join(dir, 'phase-quests.json'), JSON.stringify(QUESTS));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { sharing: { questEffectCheck: mode }, limits: { harness: true } }, // OT3-322 M5: the peerless test host
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Avis');
  c.sendCellChange(CELL, 0, 0, 0);
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis' && p.cellKey === CELL), 'arrived');
  await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
  const charId = server.roster.inWorld().find((p) => p.name === 'Avis')!.charId;
  return { server, c, charId };
}
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));

test('wired observe: an unexpected client effect is counted and still becomes the fact', async (t) => {
  const { server, c, charId } = await world(t, 'observe');
  const b = n('disable', 'unexpected_observed');
  c.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: false, script: '@dialogue:x' });
  await settle();
  assert.deepEqual(server.world.viewerFacts?.(charId, CELL), { 'c:100:1': { t: 'disabled' } });
  assert.equal(n('disable', 'unexpected_observed'), b + 1);
});

test('wired enforce: refused -- no fact, and the client is put back', async (t) => {
  const { server, c, charId } = await world(t, 'enforce');
  c.inbox.events.length = 0;
  c.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: false, script: '@dialogue:x' });
  const back = await c.waitEvent('ObjectEnabled');
  assert.deepEqual(back.value, { ref: R(100), cellKey: CELL, byId: 0, enabled: true });
  assert.equal(server.world.viewerFacts?.(charId, CELL), undefined);
  // with the journal at the stage, the same effect is accepted
  c.sendEvent('JournalEntry', { questId: 'ms_whiteguar', index: 70 });
  await settle();
  c.sendEvent('ObjectEnabled', { ref: R(100), cellKey: CELL, enabled: false, script: '@dialogue:x' });
  await settle();
  assert.deepEqual(server.world.viewerFacts?.(charId, CELL), { 'c:100:1': { t: 'disabled' } });
});

// OT3-1479 (s1344 leg 6, b09703b0 x2): Caius's "orders" (A2_4_MiloGone 1) enables the Note to Amaya.
// The first stage of a quest is "near" for any journal (the causer's dialogue result lands before
// its JournalEntry), but party sharing (applies) wrote the enable into B's world too, B never having
// had A2_4: both worlds then agreed on the note, finding 067's borrowed-use guard stayed silent and
// B's read wrote A2_4 10 into B's journal (and party-credited A).
test('applies: a quest\'s first-stage effect is shared only with a member who holds the quest', () => {
  const t = buildEffectTables({ stages: { 'a2_4_milogone:1': [{ op: 'enable', target: 'bk_notetoamaya', source: 's', site: 's:9' }] } },
    { a2_4_milogone: { stages: [1, 10, 20] } });
  const journals: Record<string, Record<string, number> | undefined> = { A: { a2_4_milogone: 1 }, B: { a2_3_corpruscure: 50 }, C: { A2_4_MiloGone: 1 } };
  const ec = new EffectCheck({ mode: 'observe', allow: [], tables: () => t, refId: () => 'bk_notetoamaya', journal: (c) => journals[c] });
  const e = { ...ev('enable', 'c:470785:1'), causerCharId: 'A' };
  assert.equal(ec.applies(e, 'A', 'A'), true, 'the causer, staged');
  assert.equal(ec.applies(e, 'B', 'A'), false, 'B never started A2_4: not in B\'s world');
  assert.equal(ec.applies(e, 'C', 'A'), true, 'a member party credit gave the stage');
  // The causer's own check still accepts it before its JournalEntry lands.
  journals.A = {};
  assert.equal(ec.check(e, 'A'), 'ok');
  assert.equal(judgeEffect(t, 'enable', 'bk_notetoamaya', {}), 'near');
});
