// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-295: `/quest set <who> <Q> <n> effects` applies the world changes of Q's stages <= n as that
// character's facts (opt-in; the plain form only moves the journal), clears facts of later
// stages, reports and audits both, and leaves out what the tables cannot say safely.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { AdminAudit } from '../src/core/admin-audit';
import { buildEffectTables } from '../src/phase/effectcheck';
import { planQuestEffects, type PhaseRefRow } from '../src/core/quest-effects';
import type { CellFacts } from '../src/phase/facts';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const CELL = '0,0';
// Wire keys (Morrowind.esm = content file 1, helpers.ts MANIFEST): the table as the server holds
// it after the re-key. SCAN_REFS is what the scanner writes to disk (Morrowind.esm = 0).
const REFS: Record<string, Record<string, { id: string; ops: string[]; stages: string[] }>> = {
  [CELL]: {
    'c:10:1': { id: 'npc_a', ops: ['kill'], stages: ['q_a:20'] },
    'c:11:1': { id: 'npc_b', ops: ['disable', 'enable'], stages: ['q_a:30', 'q_a:40'] },
    'c:12:1': { id: 'door_a', ops: ['unlock'], stages: ['q_a:10'] },
    'c:13:1': { id: 'guard', ops: ['kill'], stages: ['q_a:10'] },
    'c:14:1': { id: 'guard', ops: ['kill'], stages: ['q_a:10'] },
  },
};
const SCAN_REFS = Object.fromEntries(Object.entries(REFS).map(([cell, rs]) =>
  [cell, Object.fromEntries(Object.entries(rs).map(([k, v]) => [k.replace(/:1$/, ':0'), v]))]));
const EFFECTS = {
  stages: {
    'q_a:10': [{ op: 'unlock', target: 'door_a' }, { op: 'kill', target: 'guard' }, { op: 'additem', target: 'gold_001' },
      { op: 'lock', target: 'door_a' }, { op: 'move', target: 'npc_a' }],
    'q_a:20': [{ op: 'kill', target: 'npc_a' }],
    'q_a:30': [{ op: 'disable', target: 'npc_b' }],
    'q_a:40': [{ op: 'enable', target: 'npc_b' }, { op: 'enable', target: 'npc_a' }],
  },
  unattributed: [{ op: 'kill', target: 'npc_b' }],
};
const QUESTS = { q_a: { name: 'Quest A', stages: [10, 20, 30, 40] } };
const refsById = (id: string): PhaseRefRow[] => Object.entries(REFS).flatMap(([cellKey, rs]) =>
  Object.entries(rs).filter(([, r]) => r.id === id).map(([refKey, r]) => ({ cellKey, refKey, stages: r.stages })));

test('pure: stages up to n, one fact per ref in rank order; ambiguous, unknown and contradicting effects are skipped', () => {
  const t = buildEffectTables(EFFECTS, QUESTS);
  let p = planQuestEffects(t, refsById, undefined, 'q_a', 30);
  assert.deepEqual(p.changes.map((c) => [c.refKey, c.fact]), [
    ['c:12:1', { t: 'lock', level: 0 }], ['c:10:1', { t: 'dead' }], ['c:11:1', { t: 'disabled' }]]);
  const why = Object.fromEntries(p.skipped.map((s) => [`${s.op} ${s.target}`, s.why]));
  assert.match(why['kill guard']!, /ambiguous: 2 refs/);
  assert.match(why['additem gold_001']!, /not a world fact/);
  assert.match(why['lock door_a']!, /lock level/);
  assert.match(why['move npc_a']!, /destination/);
  assert.ok(!p.skipped.some((s) => s.target === 'npc_b' && s.op === 'kill'), 'unattributed effects are never considered');

  // Stage 40: enabling npc_b undoes the disable (no fact left); enabling the dead npc_a contradicts.
  p = planQuestEffects(t, refsById, undefined, 'q_a', 40);
  assert.deepEqual(p.changes.map((c) => c.refKey).sort(), ['c:10:1', 'c:12:1']);
  assert.match(p.skipped.find((s) => s.op === 'enable' && s.target === 'npc_a')!.why, /no phase-relevant ref|contradicts/);

  // A fact the character already has that outranks the effect stays (capture.ts rule).
  const facts: Record<string, CellFacts> = { [CELL]: { 'c:12:1': { t: 'dead' } } };
  p = planQuestEffects(t, refsById, facts, 'q_a', 10);
  assert.deepEqual(p.changes, []);
  assert.match(p.skipped.find((s) => s.op === 'unlock')!.why, /dead fact outranks/);
  // Nothing at or below the first stage: nothing to do.
  assert.deepEqual(planQuestEffects(t, refsById, undefined, 'q_a', 5).changes, []);
});

const staff = { id: -5, name: 'Staff', accountKey: 'staff', rank: 2 } as Player;

test('/quest set with and without effects, offline: facts set, later stages cleared, reported and audited', async (t) => {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  writeFileSync(join(tables, 'phase-refs.json'), JSON.stringify(SCAN_REFS));
  writeFileSync(join(tables, 'phase-ref-effects.json'), JSON.stringify(EFFECTS));
  writeFileSync(join(tables, 'phase-quests.json'), JSON.stringify(QUESTS));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true } } }); // OT3-322 M5: the peerless test host
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Avis');
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Avis'), 'joined');
  const charId = server.roster.inWorld().find((p) => p.name === 'Avis')!.charId;
  c.close();
  await c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Avis'), 'gone').catch(() => undefined);
  await new Promise((r) => setTimeout(r, 200));
  // Offline, the label is the character's stored name (a fresh test character keeps its chargen placeholder).
  const label = server.accounts.characterOwner(charId)?.name ?? 'Avis';
  const facts = () => (readPlayerDoc(dataDir, charId)?.facts ?? {}) as Record<string, CellFacts>;

  // Default OFF: today's behaviour, the journal moves and no fact appears.
  let out = await server.admin.exec(staff, 'quest', ['set', 'Avis', 'q_a', '30']);
  assert.ok(out.startsWith(`Set ${label}'s q_a to 30`), out);
  assert.doesNotMatch(out, /World changes/);
  assert.deepEqual(facts(), {});

  out = await server.admin.exec(staff, 'quest', ['set', 'Avis', 'q_a', '30', 'effects']);
  assert.match(out, /World changes applied for .*, on disk for their next login: 3 set, 0 cleared/);
  assert.match(out, /set 0,0 c:10:1 \(npc_a\): dead \[q_a:20 kill\]/);
  assert.match(out, /Skipped .*ambiguous/);
  assert.deepEqual(facts()[CELL], { 'c:10:1': { t: 'dead' }, 'c:11:1': { t: 'disabled' }, 'c:12:1': { t: 'lock', level: 0 } });
  assert.equal((readPlayerDoc(dataDir, charId)?.journal as Record<string, number>).q_a, 30);

  // Back to 20 with effects: the stage-30 fact is cleared (factadmin's quest clear), the rest stays.
  out = await server.admin.exec(staff, 'quest', ['set', 'Avis', 'q_a', '20', 'effects']);
  assert.match(out, /Cleared 1 fact \(quest q_a\)/);
  assert.deepEqual(facts()[CELL], { 'c:10:1': { t: 'dead' }, 'c:12:1': { t: 'lock', level: 0 } });

  assert.match(await server.admin.exec(staff, 'quest', ['set', 'Avis', 'q_a', '20', 'bogus']), /usage: \/quest set/);
  const rows = new AdminAudit(dataDir).recent(10).filter((r) => r.cmd === 'quest');
  assert.deepEqual(rows.map((r) => r.outcome), ['error', 'ok', 'ok', 'ok']);
  const withEffects = rows[2]!;
  assert.equal(withEffects.fields?.effects, true);
  assert.equal((withEffects.fields?.factsSet as unknown[]).length, 3);
  assert.ok((withEffects.fields?.effectsSkipped as unknown[]).length > 0);
  assert.equal(rows[3]!.fields?.effects, false);
  assert.equal(withEffects.targetKey, charId);
  assert.equal(withEffects.targetName, label);
});
