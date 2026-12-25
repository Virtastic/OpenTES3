// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-277 (P15): staff view and reset of a character's world facts: the list, each clear online
// (live delta to that player only) and offline (on disk for the next login), audit rows, the
// quest reset bringing back that quest's NPC for that character only (keeping a fact another
// reached quest shares), restore carrying facts, and a party follower's OWN facts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, join as pathJoin } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from '../src/server';
import { AdminAudit } from '../src/core/admin-audit';
import { FactAdmin, type FactAdminDeps } from '../src/phase/factadmin';
import { buildEffectTables } from '../src/phase/effectcheck';
import { MAX_FACTS_PER_CELL, MAX_FACT_CELLS, peerKeyOf, type CellFacts } from '../src/phase/facts';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const CELL = '0,0';
// Wire keys (Morrowind.esm = content file 1, helpers.ts MANIFEST). REFS is the table as the
// server holds it after the re-key; SCAN_REFS what the scanner writes (Morrowind.esm = 0).
const NPC_A = 'c:10:1'; // killed by q_a:20
const NPC_B = 'c:11:1'; // disabled by q_a:30 AND by q_b:10 (shared)
const CHEST = 'c:12:1'; // locked by q_b:5
const NPC_C = 'c:13:1'; // ordered to follow the player by q_c:40 (finding 415)
const REFS = {
  [CELL]: {
    [NPC_A]: { id: 'npc_a', ops: ['kill'], stages: ['q_a:20'] },
    [NPC_B]: { id: 'npc_b', ops: ['disable'], stages: ['q_a:30', 'q_b:10'] },
    [CHEST]: { id: 'chest_b', ops: ['lock'], stages: ['q_b:5'] },
    [NPC_C]: { id: 'npc_c', ops: ['aifollow'], stages: ['q_c:40'] },
  },
};
const SCAN_REFS = { [CELL]: Object.fromEntries(Object.entries(REFS[CELL]).map(([k, v]) => [k.replace(/:1$/, ':0'), v])) };
const EFFECTS = { stages: {
  'q_a:20': [{ op: 'kill', target: 'npc_a' }],
  'q_a:30': [{ op: 'disable', target: 'npc_b' }],
  'q_b:5': [{ op: 'lock', target: 'chest_b' }],
  'q_b:10': [{ op: 'disable', target: 'npc_b' }],
  'q_c:40': [{ op: 'aifollow', target: 'npc_c', args: ['player', '0'] }],
} };
const QUESTS = { q_a: { name: 'Quest A', stages: [10, 20, 30] }, q_b: { name: 'Quest B', stages: [5, 10] }, q_c: { name: 'Quest C', stages: [10, 40, 50] } };
const TOKEN = 'ot3-277-token';
const staff = { id: -5, name: 'Staff', accountKey: 'staff', rank: 2 } as Player;

type Body = { enabled: string[]; disabled: string[]; locks: Record<string, unknown> };

async function world(t: test.TestContext) {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  writeFileSync(join(tables, 'phase-refs.json'), JSON.stringify(SCAN_REFS));
  writeFileSync(join(tables, 'phase-ref-effects.json'), JSON.stringify(EFFECTS));
  writeFileSync(join(tables, 'phase-quests.json'), JSON.stringify(QUESTS));
  writeFileSync(join(tables, 'phase-cells.json'), JSON.stringify({ [CELL]: { name: 'Test Field' } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const dataDir = tmpDataDir();
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { admin: { dashboardToken: TOKEN }, limits: { harness: true } }, // OT3-322 M5: the peerless test host
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const enter = async (c: TestClient, name: string) => {
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, me, charId: me.charId };
  };
  const join_ = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendEvent('ChargenComplete', {}); // as every page past creation does (finding 1586)
    return enter(c, name);
  };
  const rejoin = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinExisting(name);
    return enter(c, name);
  };
  const leave = async (c: TestClient, name: string) => {
    c.close();
    await c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === name), 'gone').catch(() => undefined);
    await settle(200);
  };
  const http = (path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}) =>
    fetch(`http://127.0.0.1:${server.port}/admin/api${path}`, {
      method: init.method ?? 'GET',
      headers: { ...(init.auth === false ? {} : { authorization: `Bearer ${TOKEN}` }), ...(init.body ? { 'content-type': 'application/json' } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  const audit = () => new AdminAudit(dataDir).recent();
  return { server, dataDir, join: join_, rejoin, leave, http, audit };
}

const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
async function cellBody(c: TestClient): Promise<Body> {
  c.inbox.events.length = 0;
  c.sendEvent('ResyncRequest', { cellKey: CELL });
  return (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as Body;
}
const objEvents = (c: TestClient) => c.inbox.events.filter((e) => /^Object(Enabled|Move|Lock|Delete)$/.test(e.name));
const journal = async (c: TestClient, questId: string, index: number) => { c.sendEvent('JournalEntry', { questId, index }); await settle(150); };

// ------------------------------------------------------------------ pure: the shared-ref rule
test('pure: a quest\'s facts are picked; one another reached quest also produces is kept', async () => {
  const facts: Record<string, Record<string, CellFacts>> = {
    a: { [CELL]: { [NPC_A]: { t: 'dead' }, [NPC_B]: { t: 'disabled' }, [CHEST]: { t: 'lock', level: 50 } } },
  };
  const j: Record<string, Record<string, number>> = { a: { q_a: 30, q_b: 10 } };
  const t = buildEffectTables(EFFECTS, QUESTS);
  const d: FactAdminDeps = {
    facts: (c) => facts[c], load: async () => true, persist: async () => {}, clear: () => true,
    online: () => undefined, worldOf: () => undefined, charName: () => undefined, journal: (c) => j[c],
    refId: (cell, ref) => (REFS as Record<string, Record<string, { id: string }>>)[cell]?.[ref]?.id,
    refStages: (cell, ref) => (REFS as Record<string, Record<string, { stages: string[] }>>)[cell]?.[ref]?.stages ?? [],
    effectTables: () => t, limits: { perCell: 256, cells: 512 },
  };
  const fa = new FactAdmin(d);
  const keys = (rs: { refKey: string }[]) => rs.map((r) => r.refKey);
  let s = fa.select('a', { scope: 'quest', questId: 'q_a' });
  assert.deepEqual(keys(s.pick), [NPC_A], 'q_a killed npc_a: cleared');
  assert.deepEqual(keys(s.kept), [NPC_B], 'q_b (reached) also disables npc_b: kept');
  j.a = { q_a: 30 };
  s = fa.select('a', { scope: 'quest', questId: 'q_a' });
  assert.deepEqual(keys(s.pick), [NPC_A, NPC_B], 'without q_b both go');
  s = fa.select('a', { scope: 'quest', questId: 'q_a', indexAfter: 20 });
  assert.deepEqual(keys(s.pick), [NPC_B], 'set back to 20: the stage-20 kill stays, the stage-30 disable goes');
  assert.deepEqual(keys(s.kept), [NPC_A]);
  assert.deepEqual(fa.stagesFor(CELL, NPC_B, { t: 'disabled' }), ['q_a:30', 'q_b:10']);
  assert.deepEqual(fa.stagesFor(CELL, NPC_B, { t: 'enabled' }), ['q_a:30', 'q_b:10'], 'no enable effect listed: the ref\'s stages stand in');
});

// ------------------------------------------------------------------ wired
test('list: authorised, grouped by cell with ids, stages, names, totals, caps and online state', async (t) => {
  const { server, join, http } = await world(t);
  const A = await join('Avis');
  server.phaseFacts.set(A.charId, CELL, NPC_A, { t: 'dead' });
  server.phaseFacts.set(A.charId, CELL, CHEST, { t: 'lock', level: 50 });
  assert.equal((await http('/facts?who=Avis', { auth: false })).status, 401, 'unauthenticated');
  assert.equal((await http('/facts', { method: 'POST', auth: false, body: { who: 'Avis', scope: 'all', reason: 'x' } })).status, 401);
  assert.equal((await http('/facts?who=Nobody')).status, 404);
  const l = await (await http('/facts?who=Avis')).json() as {
    charId: string; name: string; online: boolean; total: number; cellCount: number; maxInCell: number;
    limits: { perCell: number; cells: number }; viewing?: unknown;
    cells: { cellKey: string; cellName: string; facts: { refKey: string; id: string; name: string; fact: unknown; stages: string[] }[] }[];
    quests: { id: string; name: string }[];
  };
  assert.equal(l.charId, A.charId);
  assert.equal(l.name, 'Avis');
  assert.equal(l.online, true);
  assert.equal(l.viewing, undefined);
  assert.equal(l.total, 2);
  assert.equal(l.cellCount, 1);
  assert.equal(l.maxInCell, 2);
  assert.deepEqual(l.limits, { perCell: MAX_FACTS_PER_CELL, cells: MAX_FACT_CELLS });
  assert.equal(l.cells[0]!.cellName, 'Test Field');
  assert.deepEqual(l.cells[0]!.facts, [
    { refKey: NPC_A, id: 'npc_a', name: 'npc_a', fact: { t: 'dead' }, stages: ['q_a:20'] },
    { refKey: CHEST, id: 'chest_b', name: 'chest_b', fact: { t: 'lock', level: 50 }, stages: ['q_b:5'] },
  ]);
  assert.deepEqual(l.quests, [{ id: 'q_a', name: 'Quest A' }, { id: 'q_b', name: 'Quest B' }]);
  // The console form of the same read.
  srcMatch(await server.admin.exec(staff, 'facts', ['Avis']), /Avis: 2 facts in 1 cell[\s\S]*c:10:1 \(npc_a\): dead \[q_a:20\]/);
});

test('rank and outrank: a player cannot, a moderator cannot act on an admin, a reason is required', async (t) => {
  const { server, join, audit } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  server.phaseFacts.set(B.charId, CELL, NPC_A, { t: 'dead' });
  const player = { ...staff, name: 'Pleb', accountKey: 'pleb', rank: 0 } as Player;
  srcMatch(await server.admin.exec(player, 'facts', ['Brannoc', 'clearall', '--', 'x']), /requires rank 1/);
  server.accounts.setRank('Brannoc', 2);
  B.me.rank = 2;
  const helper = { ...staff, name: 'Helper', accountKey: 'helper', rank: 1 } as Player;
  srcMatch(await server.admin.exec(helper, 'facts', ['Brannoc', 'clearall', '--', 'x']), /not below your rank/);
  srcMatch(await server.admin.exec(staff, 'facts', ['Brannoc', 'clearall', '--', 'x']), /not below your rank/, 'equal rank is refused too');
  srcMatch(await server.admin.exec(staff, 'facts', ['Avis', 'clearall']), /A reason is required/);
  assert.deepEqual(server.world.viewerFacts?.(B.charId, CELL), { [NPC_A]: { t: 'dead' } }, 'nothing was cleared');
  const rows = audit().filter((r) => r.cmd === 'facts');
  // OT3-295: the outrank refusals are `refused` and the missing reason an `error` (they were 'ok').
  assert.deepEqual(rows.map((r) => r.outcome).sort(), ['error', 'refused', 'refused', 'refused']);
  void A;
});

test('clear one (HTTP), a cell and all, online: live delta to that player only, back in the next cell state; audited', async (t) => {
  const { server, join, http, audit } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  server.phaseFacts.set(A.charId, CELL, NPC_A, { t: 'dead' });
  server.phaseFacts.set(A.charId, CELL, NPC_B, { t: 'disabled' });
  server.phaseFacts.set(A.charId, 'Balmora', 'c:99:0', { t: 'disabled' });
  server.phaseFacts.set(B.charId, CELL, NPC_A, { t: 'dead' });
  await settle();
  assert.ok((await cellBody(A.c)).disabled.includes(NPC_A));
  A.c.inbox.events.length = B.c.inbox.events.length = 0;

  const bad = await http('/facts', { method: 'POST', body: { who: 'Avis', scope: 'one', cellKey: CELL, refKey: NPC_A } });
  assert.equal(bad.status, 400, 'no reason');
  const r = await (await http('/facts', { method: 'POST', body: { who: 'Avis', scope: 'one', cellKey: CELL, refKey: NPC_A, reason: 'never killed him' } })).json() as { ok: boolean; message: string };
  srcMatch(r.message, /Cleared 1 fact .* for Avis, live on their screen/);
  srcMatch(r.message, /undo: \[\["0,0","c:10:1",\{"t":"dead"\}\]\]/);
  const back = await A.c.waitEvent('ObjectEnabled');
  assert.equal((back.value as { enabled: boolean }).enabled, true);
  assert.equal((back.value as { revive?: boolean }).revive, true, 'OT3-277: a cleared death also stands a local corpse back up');
  await settle();
  assert.deepEqual(objEvents(B.c), [], 'another player receives nothing');
  assert.ok(!(await cellBody(A.c)).disabled.includes(NPC_A), 'the NPC is back in A\'s next WorldCellState');
  assert.ok((await cellBody(B.c)).disabled.includes(NPC_A), 'B\'s world is untouched');

  srcMatch(await server.admin.exec(staff, 'facts', ['Avis', 'clearcell', CELL, '--', 'stuck', 'cell']), /Cleared 1 fact \(cell 0,0\)/);
  assert.ok(!(await cellBody(A.c)).disabled.includes(NPC_B));
  srcMatch(await server.admin.exec(staff, 'facts', ['Avis', 'clearall', '--', 'full', 'reset']), /Cleared 1 fact \(all cells\)/);
  assert.equal(server.world.viewerFacts?.(A.charId, 'Balmora'), undefined);
  assert.equal(server.phases.wantedKeyOf(A.charId, CELL), undefined, 'the phase index follows');
  assert.deepEqual(server.world.viewerFacts?.(B.charId, CELL), { [NPC_A]: { t: 'dead' } });

  const rows = audit().filter((x) => x.cmd === 'facts' && x.outcome === 'ok');
  assert.equal(rows.length, 3);
  const one = rows.find((x) => /never killed him/.test(x.reason))!;
  assert.equal(one.actorName, '(shared-token)');
  assert.equal(one.target, 'Avis');
  srcMatch(one.result, /c:10:1/, 'the row keeps what was removed');
  assert.ok(rows.some((x) => /full reset/.test(x.reason) && /Balmora/.test(x.result)));
});

// OT3-323 drill (docs/PLAYTEST-OPS.md row 2, "one quest's facts"): the clearquest sub-command of
// /facts, online. Only the quest's own fact goes, live and to that player only; a fact another
// reached quest also produces is kept; a reason is required; audited.
test('clearquest: one quest\'s facts, online and live; a fact a reached quest shares is kept; audited', async (t) => {
  const { server, join, audit } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  await journal(A.c, 'q_b', 10);
  await journal(A.c, 'q_a', 30);
  server.phaseFacts.set(A.charId, CELL, NPC_A, { t: 'dead' });
  server.phaseFacts.set(A.charId, CELL, NPC_B, { t: 'disabled' });
  server.phaseFacts.set(B.charId, CELL, NPC_A, { t: 'dead' });
  await settle();
  A.c.inbox.events.length = B.c.inbox.events.length = 0;

  srcMatch(await server.admin.exec(staff, 'facts', ['Avis', 'clearquest', 'q_a']), /A reason is required/);
  const r = await server.admin.exec(staff, 'facts', ['Avis', 'clearquest', 'Q_A', '--', 'quest', 'reset']);
  srcMatch(r, /Cleared 1 fact \(quest q_a\) for Avis, live on their screen/);
  srcMatch(r, /c:10:1: dead/);
  srcMatch(r, /Kept 1 another reached quest also produces: 0,0 c:11:1/);
  const back = await A.c.waitEvent('ObjectEnabled');
  assert.equal((back.value as { enabled: boolean }).enabled, true);
  await settle();
  assert.deepEqual(objEvents(B.c), [], 'another player receives nothing');
  const ab = await cellBody(A.c);
  assert.ok(!ab.disabled.includes(NPC_A) && ab.disabled.includes(NPC_B), 'q_a\'s kill is undone, q_b\'s shared disable stays');
  assert.deepEqual(server.world.viewerFacts?.(B.charId, CELL), { [NPC_A]: { t: 'dead' } }, 'B\'s world is untouched');
  const row = audit().find((x) => x.cmd === 'facts' && x.outcome === 'ok' && /quest reset/.test(x.reason));
  assert.ok(row, 'the clear is audited');
  srcMatch(row.result, /c:10:1/);
});

test('offline: clear lands on disk and is right on the next login', async (t) => {
  const { server, dataDir, join, rejoin, leave, audit } = await world(t);
  const A = await join('Avis');
  server.phaseFacts.set(A.charId, CELL, NPC_A, { t: 'dead' });
  server.phaseFacts.set(A.charId, CELL, CHEST, { t: 'lock', level: 50 });
  await settle();
  await leave(A.c, 'Avis');
  const l = await server.admin.exec(staff, 'facts', ['Avis']);
  srcMatch(l, /offline/);
  const r = await server.admin.exec(staff, 'facts', ['Avis', 'clear', CELL, NPC_A, '--', 'support', 'ticket']);
  srcMatch(r, /Cleared 1 fact .* on disk for their next login/);
  const doc = readPlayerDoc(dataDir, A.charId) as { facts?: Record<string, CellFacts> };
  assert.deepEqual(doc.facts, { [CELL]: { [CHEST]: { t: 'lock', level: 50 } } }, 'written now');
  const A2 = await rejoin('Avis');
  const body = await cellBody(A2.c);
  assert.ok(!body.disabled.includes(NPC_A), 'the NPC is back after login');
  assert.deepEqual(body.locks[CHEST], { lockLevel: 50 }, 'the other fact is still there');
  assert.equal(audit().filter((x) => x.cmd === 'facts' && x.outcome === 'ok').length, 2);
});

test('acceptance: resetting a quest brings back the NPC it killed for that character only; a fact a reached quest shares stays', async (t) => {
  const { server, join, rejoin, audit } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  await journal(A.c, 'q_b', 10);
  await journal(A.c, 'q_a', 30);
  await journal(B.c, 'q_a', 30);
  for (const x of [A, B]) {
    server.phaseFacts.set(x.charId, CELL, NPC_A, { t: 'dead' });
    server.phaseFacts.set(x.charId, CELL, NPC_B, { t: 'disabled' });
  }
  await settle();
  const r = await server.admin.exec(staff, 'quest', ['clear', 'Avis', 'q_a']);
  srcMatch(r, /Cleared Avis's q_a/);
  srcMatch(r, /Cleared 1 fact \(quest q_a\)[\s\S]*c:10:1: dead/);
  srcMatch(r, /Kept 1 another reached quest also produces: 0,0 c:11:1/);
  const row = audit().find((x) => x.cmd === 'quest')!;
  assert.equal(row.outcome, 'ok');
  srcMatch(row.result, /undo: .*c:10:1/);
  // A (kicked by the quest tool, as before) logs back in: npc_a is back, npc_b stays gone.
  await settle(300);
  const A2 = await rejoin('Avis');
  const ab = await cellBody(A2.c);
  assert.ok(!ab.disabled.includes(NPC_A), 'the NPC q_a killed is back for Avis');
  assert.ok(ab.disabled.includes(NPC_B), 'q_b (completed) also removes npc_b: kept');
  // B, on the same quest, is untouched.
  assert.ok((await cellBody(B.c)).disabled.includes(NPC_A), 'for that character only');
  assert.deepEqual(server.world.viewerFacts?.(B.charId, CELL), { [NPC_A]: { t: 'dead' }, [NPC_B]: { t: 'disabled' } });
  // /quest set back to 20 on B: the stage-20 kill stays, the stage-30 disable goes.
  srcMatch(await server.admin.exec(staff, 'quest', ['set', 'Brannoc', 'q_a', '20']), /Cleared 1 fact \(quest q_a\)[\s\S]*c:11:1/);
  await settle(300);
  const B2 = await rejoin('Brannoc');
  const bb = await cellBody(B2.c);
  assert.ok(bb.disabled.includes(NPC_A) && !bb.disabled.includes(NPC_B));
});

// OT3-1063 finding 415: an escorted NPC left waiting in its HOME cell has no fact on the character
// (escort.ts THE WAIT), so a staff quest reset found nothing to clear and it followed them again.
test('finding 415: a quest reset drops the wait of an escort that quest started, offline and online', async (t) => {
  const { server, dataDir, join, leave } = await world(t);
  const A = await join('Avis');
  const wait = { home: CELL };
  const put = (ref: string) => server.playerStore.update(A.charId, (doc) => { (doc.escortWaits ??= {})[ref] = wait; }, 'soon');
  const waits = () => Object.keys(server.playerStore.getCached(A.charId)?.escortWaits ?? {}).sort();
  // Online: q_c:40 is the stage that orders npc_c to follow; q_b only touches chest_b.
  await journal(A.c, 'q_c', 40);
  put(NPC_C); put(NPC_A);
  await server.admin.exec(staff, 'facts', ['Avis', 'clearquest', 'q_b', '--', 'other', 'quest']);
  assert.deepEqual(waits(), [NPC_A, NPC_C], 'another quest leaves them waiting');
  const r = await server.admin.exec(staff, 'facts', ['Avis', 'clearquest', 'q_c', '--', 'quest', 'reset']);
  assert.deepEqual(waits(), [NPC_A], 'the escort q_c ordered no longer waits');
  srcMatch(r, /no longer follow[\s\S]*c:13:1/, 'staff are told');
  // One ref, a cell and everything.
  await server.admin.exec(staff, 'facts', ['Avis', 'clear', CELL, NPC_A, '--', 'one']);
  assert.deepEqual(waits(), []);
  put(NPC_C);
  await server.admin.exec(staff, 'facts', ['Avis', 'clearcell', CELL, '--', 'cell']);
  assert.deepEqual(waits(), []);
  put(NPC_C);
  await server.admin.exec(staff, 'facts', ['Avis', 'clearall', '--', 'all']);
  assert.deepEqual(waits(), []);
  // `/quest set` to a stage at or past the order keeps it; below it, or a clear, drops it (offline).
  put(NPC_C);
  await settle();
  await leave(A.c, 'Avis');
  const stored = () => (readPlayerDoc(dataDir, A.charId) as { escortWaits?: Record<string, unknown> }).escortWaits;
  await server.admin.exec(staff, 'quest', ['set', 'Avis', 'q_c', '50']);
  assert.deepEqual(stored(), { [NPC_C]: wait }, 'moved on past the order: it still follows');
  await server.admin.exec(staff, 'quest', ['set', 'Avis', 'q_c', '10']);
  assert.equal(stored(), undefined, 'set back before the order: the wait is gone, on disk');
});

test('restore: the snapshot\'s facts come back, the phase index re-derives at once, the rejoin sees them', async (t) => {
  const { server, dataDir, join, rejoin, audit } = await world(t);
  const A = await join('Avis');
  server.phaseFacts.set(A.charId, CELL, NPC_A, { t: 'dead' });
  await server.flush();
  // A snapshot two hours old holding a DIFFERENT fact set (snapshots are whole docs).
  const db = new DatabaseSync(pathJoin(dataDir, 'players.db'));
  const cur = JSON.parse((db.prepare('SELECT doc FROM players WHERE key = ?').get(A.charId) as { doc: string }).doc) as { facts?: unknown };
  const old: Record<string, CellFacts> = { [CELL]: { [NPC_B]: { t: 'disabled' } } };
  cur.facts = old;
  db.prepare('INSERT OR REPLACE INTO snapshots (key, ts, doc) VALUES (?, ?, ?)').run(A.charId, Date.now() - 2 * 3_600_000, JSON.stringify(cur));
  db.close();
  assert.equal(server.phases.wantedKeyOf(A.charId, CELL), peerKeyOf({ [NPC_A]: { t: 'dead' } }, CELL));
  srcMatch(await server.admin.exec(staff, 'restore', ['Avis', '60', 'rollback']), /Restored Avis/);
  assert.deepEqual(server.world.viewerFacts?.(A.charId, CELL), old[CELL], 'the doc carries the snapshot\'s facts');
  assert.equal(server.phases.wantedKeyOf(A.charId, CELL), peerKeyOf(old[CELL], CELL), 'derived entries dropped and recomputed');
  await settle(300);
  const A2 = await rejoin('Avis');
  const body = await cellBody(A2.c);
  assert.ok(body.disabled.includes(NPC_B) && !body.disabled.includes(NPC_A), 'the rejoined player sees the restored world');
  assert.ok(audit().some((x) => x.cmd === 'restore' && x.outcome === 'ok'));
});

test('party: staff see and edit a follower\'s OWN facts, and are told whose world they see', async (t) => {
  const { server, join, http } = await world(t);
  const A = await join('Avis');
  const B = await join('Brannoc');
  server.phaseFacts.set(B.charId, CELL, CHEST, { t: 'lock', level: 50 });
  server.phaseFacts.set(A.charId, CELL, NPC_A, { t: 'dead' });
  await settle();
  assert.equal(server.social.partyInvite(A.me, B.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(B.me, A.me.accountKey), 'ok');
  await B.c.waitEvent('PhaseShift');
  assert.equal(server.partyPhase.worldOf(B.me, CELL), A.charId);
  const l = await (await http('/facts?who=Brannoc')).json() as { charId: string; viewing?: { charId: string; name: string }; cells: { facts: { refKey: string }[] }[] };
  assert.equal(l.charId, B.charId);
  assert.deepEqual(l.viewing && { charId: l.viewing.charId, name: l.viewing.name }, { charId: A.charId, name: 'Avis' });
  assert.deepEqual(l.cells.flatMap((c) => c.facts.map((f) => f.refKey)), [CHEST], 'B\'s own facts, not the anchor\'s');
  A.c.inbox.events.length = B.c.inbox.events.length = 0;
  const r = await server.admin.exec(staff, 'facts', ['Brannoc', 'clear', CELL, CHEST, '--', 'stuck', 'chest']);
  srcMatch(r, /Cleared 1 fact/);
  srcMatch(r, /Brannoc is viewing Avis's world in 0,0/);
  await settle();
  assert.deepEqual(objEvents(B.c), [], 'B sees A\'s world: their own change waits for their own world');
  assert.deepEqual(objEvents(A.c), [], 'the anchor gets nothing');
  assert.equal(server.world.viewerFacts?.(B.charId, CELL), undefined);
  assert.deepEqual(server.world.viewerFacts?.(A.charId, CELL), { [NPC_A]: { t: 'dead' } }, 'the anchor\'s facts are untouched');
  assert.equal(server.social.partyLeave(B.me.accountKey), 'ok');
  await settle();
  const bb = await cellBody(B.c);
  assert.ok(!bb.disabled.includes(NPC_A) && bb.locks[CHEST] === undefined, 'own world again, without the cleared lock');
});

// ------------------------------------------------------------------ the dashboard panel
test('dashboard: the World facts panel on the Players page lists, filters and clears with a reason', () => {
  const app = readFileSync(join(process.cwd(), 'web', 'app.js'), 'utf8');
  const console_ = /async function pageConsole\(\) \{[\s\S]*?\n\}/.exec(app)![0];
  srcMatch(console_, /factsPanel\(\)/);
  srcMatch(console_, /wireFacts\(\)/);
  const panel = /function factsPanel\(\) \{[\s\S]*?\n\}/.exec(app)![0];
  srcMatch(panel, /World facts/);
  srcMatch(panel, /<form[^>]*id="factsForm"/, 'a form: Enter looks up (keyboard)');
  srcMatch(panel, /aria-live="polite"/);
  const render = /function renderFacts\([\s\S]*?\n\}/.exec(app)![0];
  srcMatch(render, /id="factsCell"/);
  srcMatch(render, /id="factsQuest"/);
  srcMatch(render, /l\.viewing/, 'says whose world they see');
  for (const scope of ['one', 'cell', 'quest', 'all']) srcMatch(render, new RegExp(`data-fclear="${scope}"`));
  const wire = /function wireFacts\(\) \{[\s\S]*?\n\}/.exec(app)![0];
  srcMatch(wire, /worldApi\(`\/facts\?who=/);
  srcMatch(wire, /worldApi\('\/facts', \{ method: 'POST'/);
  srcMatch(wire, /confirmAction\(/);
  srcMatch(wire, /factReason/);
  srcMatch(wire, /A reason is required/);
});
