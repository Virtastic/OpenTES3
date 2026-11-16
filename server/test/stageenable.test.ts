// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-676: the enable a journal stage's own result script makes is the server's to write.
// Caius's "Orders" (Journal "A2_2_6thHouse" 5 ; "dagoth gares"->enable): the world's base holds
// Dagoth Gares disabled (Startup, OT3-541), and a returning character's engine holds him enabled
// (it never ran Startup), so its Enable changes nothing and reports nothing (s594). The stage was
// stored without the enabled fact and the main quest stopped there.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { buildEffectTables } from '../src/phase/effectcheck';
import { missedStageEnables, stageEnableRefs, takenAwaySince } from '../src/phase/stageenable';
import { TestClient, tmpDataDir } from './helpers';

const CAVE = "ilunibi, soul's rattle";
const GARES_SCAN = 'c:470765:0'; // as the scanner writes it (its content index)
const GARES = 'c:470765:1'; // as the wire and the facts name it
const GARES_REF = { __refnum: { index: 470765, contentFile: 1 } };
const ORDERS = 'info:orders:1457411711895630236';
const EFFECTS = {
  stages: {
    'a2_2_6thhouse:5': [
      { op: 'additem', cmd: 'additem', args: ['gold_001', '400'], source: ORDERS, site: `${ORDERS}:2`, target: 'player', character: true },
      { op: 'enable', cmd: 'enable', args: [], source: ORDERS, site: `${ORDERS}:3`, target: 'dagoth gares' },
    ],
    // Not the stage's own writer: a journal gate, a started script, the script's own object, a
    // target the scan could not place.
    'q:10': [
      { op: 'enable', source: 'script:s', site: 'script:s:4', when: [{ quest: 'q', cmp: 'ge', value: 10 }], target: 'gated' },
      { op: 'enable', source: 'info:t:1', via: ['shrine'], site: 'script:shrine:32', target: 'started' },
      { op: 'enable', source: 'script:own', site: 'script:own:3', implicit: true, target: 'self' },
      { op: 'enable', source: 'info:t:2', site: 'info:t:2:1', unresolved: 'not-placed', target: 'nowhere' },
      { op: 'enable', source: 'info:t:3', site: 'info:t:3:1', target: 'rat' },
      { op: 'enable', source: 'info:t:3', site: 'info:t:3:2', target: 'guest' },
    ],
    'q:40': [{ op: 'disable', source: 'info:t:4', site: 'info:t:4:1', target: 'guest' }],
    'other:20': [{ op: 'kill', source: 'info:u:1', site: 'info:u:1:1', target: 'dagoth gares' }],
  },
  unattributed: [{ op: 'disable', source: 'script:g', site: 'script:g:9', target: 'rat' }],
};
const REFS = {
  [CAVE]: { [GARES_SCAN]: { id: 'dagoth gares', ops: ['enable'], stages: ['a2_2_6thhouse:5'] } },
  'cell a': { 'c:1:0': { id: 'rat', ops: ['enable'], stages: ['q:10'] }, 'c:2:0': { id: 'rat', ops: ['enable'], stages: ['q:10'] },
    'c:3:0': { id: 'guest', ops: ['disable', 'enable'], stages: ['q:10', 'q:40'] } },
};
const refsById = (id: string) => Object.entries(REFS).flatMap(([cellKey, refs]) =>
  Object.entries(refs).filter(([, r]) => r.id === id).map(([refKey, r]) => ({ cellKey, refKey, stages: r.stages })));

test('stageEnables: only an explicit enable in the stage writer\'s own block', () => {
  const t = buildEffectTables(EFFECTS);
  assert.deepEqual([...t.stageEnables.keys()].sort(), ['a2_2_6thhouse:5', 'q:10']);
  assert.deepEqual(t.stageEnables.get('a2_2_6thhouse:5'), ['dagoth gares']);
  assert.deepEqual(t.stageEnables.get('q:10'), ['rat', 'guest'], 'no gated, started, self or unplaced enable');
  assert.equal(buildEffectTables({ stages: {} }).stageEnables.size, 0);
});

test('stageEnableRefs: the one placed ref that lists the stage; several refs of a record are left alone', () => {
  const t = buildEffectTables(EFFECTS);
  assert.deepEqual(stageEnableRefs(t, refsById, 'A2_2_6thHouse', 5), [{ cellKey: CAVE, refKey: GARES_SCAN, target: 'dagoth gares', stage: 'a2_2_6thhouse:5' }]);
  assert.deepEqual(stageEnableRefs(t, refsById, 'q', 10).map((r) => r.target), ['guest'], 'two rats: which one is not known');
  assert.deepEqual(stageEnableRefs(t, refsById, 'a2_2_6thhouse', 7), []);
  assert.deepEqual(stageEnableRefs(undefined, refsById, 'a2_2_6thhouse', 5), []);
});

test('missedStageEnables: a stage the journal log holds, no fact on the ref, nothing listed that took it away since', () => {
  const t = buildEffectTables(EFFECTS);
  const gares = [{ cellKey: CAVE, refKey: GARES_SCAN, target: 'dagoth gares', stage: 'a2_2_6thhouse:5' }];
  // Past the stage (the log remembers it), mixed-case ids as a client writes them.
  assert.deepEqual(missedStageEnables(t, refsById, { journal: { A2_2_6thHouse: 12 }, journalLog: [{ q: 'A2_2_6thHouse', i: 5 }, { q: 'A2_2_6thHouse', i: 12 }] }), gares);
  assert.deepEqual(missedStageEnables(t, refsById, { journal: { a2_2_6thhouse: 5 } }), gares, 'no log: the stage the journal is at');
  // Never took the orders (stage 1 is the other "Orders" line), or skipped past them.
  assert.deepEqual(missedStageEnables(t, refsById, { journal: { a2_2_6thhouse: 1 }, journalLog: [{ q: 'a2_2_6thhouse', i: 1 }] }), []);
  assert.deepEqual(missedStageEnables(t, refsById, { journal: { a2_2_6thhouse: 12 }, journalLog: [{ q: 'a2_2_6thhouse', i: 12 }] }), []);
  // Any fact of theirs on the ref (enabled already, or dead: they killed him) leaves it alone.
  for (const fact of [{ t: 'enabled' }, { t: 'dead' }, { t: 'disabled' }] as const) {
    assert.deepEqual(missedStageEnables(t, refsById, { journal: { a2_2_6thhouse: 5 }, facts: { [CAVE]: { [GARES_SCAN]: fact } } }), [], fact.t);
  }
  // Another quest's stage they reached lists his death: not brought back.
  assert.deepEqual(missedStageEnables(t, refsById, { journal: { a2_2_6thhouse: 5, other: 20 } }), []);
  assert.deepEqual(missedStageEnables(t, refsById, { journal: { a2_2_6thhouse: 5, other: 10 } }), gares);
  // The guest: enabled at q 10, disabled again at q 40.
  assert.deepEqual(missedStageEnables(t, refsById, { journal: { q: 10 } }).map((r) => r.target), ['guest']);
  assert.deepEqual(missedStageEnables(t, refsById, { journal: { q: 40 }, journalLog: [{ q: 'q', i: 10 }, { q: 'q', i: 40 }] }), []);
  assert.equal(takenAwaySince(t, 'rat', 'q', 10, { q: 10 }), true, 'a listing with no stage cannot be judged');
  assert.deepEqual(missedStageEnables(undefined, refsById, { journal: { a2_2_6thhouse: 5 } }), []);
});

// ------------------------------------------------------------------ wired

const PEER_PASS = 'peer-secret-676';
const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));
type Srv = Awaited<ReturnType<typeof startServer>>;
/** The shared cell doc's row for Gares (undefined = the content default: he stands). */
const baseRow = (server: Srv): boolean | undefined =>
  (server.world as unknown as { cells: { getCached(k: string): { enabled?: Record<string, boolean> } | undefined } }).cells.getCached(CAVE)?.enabled?.[GARES];

async function world(t: test.TestContext, stageEnables = true) {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify(REFS));
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify(EFFECTS));
  writeFileSync(join(dir, 'phase-quests.json'), JSON.stringify({ a2_2_6thhouse: { stages: [1, 5, 7, 50] } }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, sharing: { stageEnables } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const join1 = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange('0,0', 0, 0, 0); // Caius's house is far from the cave
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === '0,0'), `${name} arrived`);
    return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId };
  };
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  // The world's Startup (OT3-541): the base holds him disabled, for everyone.
  const startup = async () => {
    peer.sendEvent('ObjectEnabled', { ref: GARES_REF, cellKey: CAVE, enabled: false, script: 'Startup' });
    await peer.waitUntil(() => baseRow(server) === false, 'Startup disabled him in the base');
  };
  return { server, join1, startup };
}

test('wired: the orders\' stage alone (a client that reports no enable) gives the character the enabled fact, nobody else', async (t) => {
  const { server, join1, startup } = await world(t);
  await startup();
  const ann = await join1('Ann');
  const bob = await join1('Bob');
  // The other "Orders" line (stage 1) enables nothing.
  ann.c.sendEvent('JournalEntry', { questId: 'A2_2_6thHouse', index: 1 });
  await settle();
  assert.equal(server.world.viewerFacts?.(ann.charId, CAVE), undefined);
  // Stage 5, and NO ObjectEnabled: her engine never ran Startup, so its Enable changed nothing.
  ann.c.sendEvent('JournalEntry', { questId: 'A2_2_6thHouse', index: 5 });
  await ann.c.waitUntil(() => server.world.viewerFacts?.(ann.charId, CAVE)?.[GARES] !== undefined, 'the stage\'s enable is Ann\'s fact');
  assert.deepEqual(server.world.viewerFacts?.(ann.charId, CAVE), { [GARES]: { t: 'enabled' } });
  assert.equal(server.world.viewerFacts?.(bob.charId, CAVE), undefined, 'Bob never took the orders');
  assert.equal(baseRow(server), false, 'the base still holds him disabled');
  // A client that does report it (it played chargen this session) says the same thing again.
  ann.c.sendEvent('ObjectEnabled', { ref: GARES_REF, cellKey: CAVE, enabled: true, script: '@dialogue:caius cosades' });
  await settle();
  assert.deepEqual(server.world.viewerFacts?.(ann.charId, CAVE), { [GARES]: { t: 'enabled' } });
  assert.equal(baseRow(server), false);
});

test('wired: the stage writes nothing over a base that has him standing, and nothing with [sharing] stageEnables off', async (t) => {
  const a = await world(t);
  const ann = await a.join1('Ann');
  ann.c.sendEvent('JournalEntry', { questId: 'a2_2_6thhouse', index: 5 }); // no Startup ran: he stands for everyone
  await settle();
  assert.equal(a.server.world.viewerFacts?.(ann.charId, CAVE), undefined, 'an enabled fact on a ref that stands anyway is a wrong fact');

  const b = await world(t, false);
  await b.startup();
  const bea = await b.join1('Bea');
  bea.c.sendEvent('JournalEntry', { questId: 'a2_2_6thhouse', index: 5 });
  await settle();
  assert.equal(b.server.world.viewerFacts?.(bea.charId, CAVE), undefined, 'off: the client\'s report only, as before');
});

test('wired: a character whose journal already holds the stage gets the enable at the next join', async (t) => {
  const { server, startup } = await world(t);
  // Cid took the orders while the base still had him standing (a world before its Startup ran).
  const dataName = 'Cid';
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew(dataName);
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === dataName), 'Cid in the world');
  const charId = server.roster.inWorld().find((p) => p.name === dataName)!.charId;
  c.sendEvent('JournalEntry', { questId: 'a2_2_6thhouse', index: 5 });
  c.sendEvent('JournalEntry', { questId: 'a2_2_6thhouse', index: 7 });
  await c.waitUntil(() => server.playerStore.getCached(charId)?.journal?.a2_2_6thhouse === 7, 'journal stored');
  assert.equal(server.world.viewerFacts?.(charId, CAVE), undefined);
  c.close();
  await c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === dataName), 'left');
  await startup();
  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  await back.joinExisting(dataName);
  await back.waitUntil(() => server.world.viewerFacts?.(server.roster.inWorld().find((p) => p.name === dataName)?.charId ?? '', CAVE)?.[GARES]?.t === 'enabled', 'the join brought the enable');
});
