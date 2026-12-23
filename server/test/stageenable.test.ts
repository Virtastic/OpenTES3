// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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
import { gatedEnableRefs, journalHolds, missedGatedEnables, missedStageActs, missedStageEnables, SERVES, stageActRefs, stageEnableRefs, startedGatedEnables, takenAwaySince } from '../src/phase/stageenable';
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

async function world(t: test.TestContext, stageEnables = true, tables: { refs?: unknown; effects?: unknown; classes?: unknown } = {}) {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify(tables.refs ?? REFS));
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify(tables.effects ?? EFFECTS));
  if (tables.classes) writeFileSync(join(dir, 'script-classes.json'), JSON.stringify(tables.classes));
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

// ------------------------------------------------------------------ OT3-681: journal-gated enables
// A LOCAL script's enable under a journal-only gate (bonescript-style: "if GetJournalIndex EB_Bone
// >= 60 : "dwarven ghost_jeanne_u"->Enable", often run once). A returning character's engine holds
// the ref at the content default until its cell loads, so that Enable changes nothing there and is
// never reported; a one-shot script never heals it. The server writes it once the gate holds.
const GHOST_CELL = 'vivec, jeanne: trader';
const GHOST_SCAN = 'c:440484:0';
const GHOST = 'c:440484:1';
const GHOST_REF = { __refnum: { index: 440484, contentFile: 1 } };
const EFFECTS_G = {
  stages: {
    'eb_bone:60': [
      { op: 'enable', source: 'script:bonescript', site: 'script:bonescript:20', when: [{ quest: 'eb_bone', cmp: 'ge', value: 60 }], target: 'dwarven ghost_jeanne_u' },
      // A global script (not attached to anything): it runs only once started. Left out.
      { op: 'enable', source: 'script:globalctl', site: 'script:globalctl:5', when: [{ quest: 'eb_bone', cmp: 'ge', value: 60 }], target: 'lamp_g' },
      // A gate that reads more than the journal (a global): left out.
      { op: 'enable', source: 'script:bonescript', site: 'script:bonescript:22', when: [{ quest: 'eb_bone', cmp: 'ge', value: 60 }, { global: 'bone', cmp: 'eq', value: 1 }], target: 'lamp_x' },
      // Reached through a StartScript: left out.
      { op: 'enable', source: 'info:x:1', via: ['bonescript'], site: 'script:bonescript:24', when: [{ quest: 'eb_bone', cmp: 'ge', value: 60 }], target: 'lamp_v' },
    ],
    'eb_bone:10': [
      // Only "below a stage" (no reached stage in the gate): left out.
      { op: 'enable', source: 'script:bonescript', site: 'script:bonescript:8', when: [{ quest: 'eb_bone', cmp: 'lt', value: 10 }], target: 'lamp_lt' },
    ],
    'eb_bone:80': [
      { op: 'kill', source: 'script:bonescript', site: 'script:bonescript:30', when: [{ quest: 'eb_bone', cmp: 'eq', value: 80 }], target: 'dwarven ghost_jeanne_u' },
    ],
    // A two-quest gate: listed under both quests, holds only when both do.
    'q2:20': [
      { op: 'enable', source: 'script:twoq', site: 'script:twoq:3', when: [{ quest: 'q1', cmp: 'ge', value: 5 }, { quest: 'q2', cmp: 'ge', value: 20 }], target: 'both_npc' },
    ],
  },
};
const REFS_G = {
  [GHOST_CELL]: { [GHOST_SCAN]: { id: 'dwarven ghost_jeanne_u', ops: ['enable', 'kill'], stages: ['eb_bone:60', 'eb_bone:80'] },
    'c:7:0': { id: 'lamp_g', ops: ['enable'], stages: ['eb_bone:60'] } },
  'cell b': { 'c:9:0': { id: 'both_npc', ops: ['enable'], stages: ['q2:20'] } },
};
const CLASSES_G = {
  bonescript: { run: 'client', attachedTo: ['active_bone_marker'] },
  twoq: { run: 'client', attachedTo: ['twoq_marker'] },
  globalctl: { run: 'client', attachedTo: [], classes: ['global'] },
};
const refsByIdG = (id: string) => Object.entries(REFS_G).flatMap(([cellKey, refs]) =>
  Object.entries(refs).filter(([, r]) => r.id === id).map(([refKey, r]) => ({ cellKey, refKey, stages: r.stages })));
const isLocalG = (s: string) => s === 'bonescript' || s === 'twoq';

test('OT3-681 pure: gatedEnables lists a script\'s journal-only-gated enable under every quest its gate names', () => {
  const t = buildEffectTables(EFFECTS_G);
  const bone = t.gatedEnables.get('eb_bone') ?? [];
  assert.deepEqual(bone.map((g) => `${g.script}>${g.target}@${g.stage}`).sort(),
    ['bonescript>dwarven ghost_jeanne_u@eb_bone:60', 'globalctl>lamp_g@eb_bone:60'],
    'no global-read gate, no StartScript, no "below a stage" gate, no kill');
  assert.equal(t.gatedEnables.get('q1')?.[0]?.target, 'both_npc');
  assert.equal(t.gatedEnables.get('q2')?.[0]?.target, 'both_npc');
  // the stage writers' own enables are untouched by it (a gated one was never one of them)
  assert.equal(t.stageEnables.size, 0);
  assert.equal(journalHolds([{ quest: 'q', cmp: 'lt', value: 10 }], {}), true, 'GetJournalIndex of an unstarted quest reads 0');
  assert.equal(journalHolds([{ quest: 'q', cmp: 'ge', value: 10 }], { q: 10 }), true);
  assert.equal(journalHolds([{ quest: 'q', cmp: 'eq', value: 10 }], { q: 20 }), false);
});

test('OT3-681 pure: gatedEnableRefs on a journal write: a local script\'s, when its whole gate holds, one placed ref', () => {
  const t = buildEffectTables(EFFECTS_G);
  assert.deepEqual(gatedEnableRefs(t, refsByIdG, isLocalG, 'EB_Bone', { eb_bone: 50 }), [], 'below the gate');
  assert.deepEqual(gatedEnableRefs(t, refsByIdG, isLocalG, 'EB_Bone', { eb_bone: 60 }),
    [{ cellKey: GHOST_CELL, refKey: GHOST_SCAN, target: 'dwarven ghost_jeanne_u', stage: 'eb_bone:60' }], 'the global script\'s lamp is not');
  assert.deepEqual(gatedEnableRefs(t, refsByIdG, isLocalG, 'q2', { q2: 20 }), [], 'the other quest of the gate is not there yet');
  assert.equal(gatedEnableRefs(t, refsByIdG, isLocalG, 'q1', { q1: 5, q2: 20 }).length, 1, 'either write completes it');
  assert.deepEqual(gatedEnableRefs(undefined, refsByIdG, isLocalG, 'eb_bone', { eb_bone: 60 }), []);
});

test('OT3-681 pure: missedGatedEnables at join: the gate holds, no fact of theirs, nothing listed took it away since', () => {
  const t = buildEffectTables(EFFECTS_G);
  assert.deepEqual(missedGatedEnables(t, refsByIdG, isLocalG, { journal: { EB_Bone: 70 } }).map((r) => r.refKey), [GHOST_SCAN]);
  assert.deepEqual(missedGatedEnables(t, refsByIdG, isLocalG, { journal: { eb_bone: 80 } }), [], 'killed at 80 (listed): not stood up again');
  assert.deepEqual(missedGatedEnables(t, refsByIdG, isLocalG, { journal: { eb_bone: 70 }, facts: { [GHOST_CELL]: { [GHOST_SCAN]: { t: 'disabled' } } } }), [],
    'their world already has a say on it');
  assert.deepEqual(missedGatedEnables(t, refsByIdG, isLocalG, { journal: { eb_bone: 20 } }), []);
});

test('OT3-681 wired: the journal write that opens a local script\'s gate gives the character the enabled fact over a Startup-disabled base', async (t) => {
  const { server, join1 } = await world(t, true, { refs: REFS_G, effects: EFFECTS_G, classes: CLASSES_G });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-681');
  t.after(() => peer.close());
  const baseOf = () => (server.world as unknown as { cells: { getCached(k: string): { enabled?: Record<string, boolean> } | undefined } })
    .cells.getCached(GHOST_CELL)?.enabled?.[GHOST];
  peer.sendEvent('ObjectEnabled', { ref: GHOST_REF, cellKey: GHOST_CELL, enabled: false, script: 'Startup' });
  await peer.waitUntil(() => baseOf() === false, 'Startup disabled the ghost in the base');
  const ann = await join1('Ann');
  const bob = await join1('Bob');
  ann.c.sendEvent('JournalEntry', { questId: 'EB_Bone', index: 20 });
  await settle();
  assert.equal(server.world.viewerFacts?.(ann.charId, GHOST_CELL), undefined, 'the gate is not open at 20');
  // 60, and NO ObjectEnabled: her engine holds the ghost at the content default, so the script's
  // Enable changed nothing there.
  ann.c.sendEvent('JournalEntry', { questId: 'EB_Bone', index: 60 });
  await ann.c.waitUntil(() => server.world.viewerFacts?.(ann.charId, GHOST_CELL)?.[GHOST] !== undefined, 'the gated enable is Ann\'s fact');
  assert.deepEqual(server.world.viewerFacts?.(ann.charId, GHOST_CELL), { [GHOST]: { t: 'enabled' } });
  assert.equal(server.world.viewerFacts?.(bob.charId, GHOST_CELL), undefined, 'Bob is not on the quest');
  assert.equal(baseOf(), false, 'the base still holds it disabled');
});

test('OT3-681 wired: a character whose journal already opens the gate gets the enable at the next join', async (t) => {
  const { server } = await world(t, true, { refs: REFS_G, effects: EFFECTS_G, classes: CLASSES_G });
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Cid');
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Cid'), 'Cid in the world');
  const charId = server.roster.inWorld().find((p) => p.name === 'Cid')!.charId;
  c.sendEvent('JournalEntry', { questId: 'eb_bone', index: 60 }); // the base still had it standing: nothing to write
  await c.waitUntil(() => server.playerStore.getCached(charId)?.journal?.eb_bone === 60, 'journal stored');
  await settle();
  assert.equal(server.world.viewerFacts?.(charId, GHOST_CELL), undefined);
  c.close();
  await c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Cid'), 'left');
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-681b');
  t.after(() => peer.close());
  peer.sendEvent('ObjectEnabled', { ref: GHOST_REF, cellKey: GHOST_CELL, enabled: false, script: 'Startup' });
  await settle(500);
  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  await back.joinExisting('Cid');
  await back.waitUntil(() => server.world.viewerFacts?.(server.roster.inWorld().find((p) => p.name === 'Cid')?.charId ?? '', GHOST_CELL)?.[GHOST]?.t === 'enabled',
    'the join brought the gated enable');
});

// ------------------------------------------------------------------ OT3-717
// A stage two writers share, only one making the enable (vanilla HH_GuardMerchant 50: Ralen
// Tilvur's greeting enables Drarel Andus; ringDrarelSummoning PlaceAtPCs a Drarel of its own).
const RING = 'script:ordersring';
// Polls a condition (TestClient.waitUntil only wakes on its own socket's traffic).
async function until(pred: () => boolean, what: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!pred()) {
    if (Date.now() > deadline) assert.fail(`timeout waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const EFFECTS_W = { ...EFFECTS, writers: { 'a2_2_6thhouse:5': [ORDERS, RING], 'q:10': ['info:t:3'] } };

test('OT3-717 pure: a stage enable is derived only for the writers that make it', () => {
  const t = buildEffectTables(EFFECTS_W);
  assert.deepEqual(t.stageWriters.get('a2_2_6thhouse:5'), [ORDERS, RING]);
  assert.deepEqual([...(t.stageEnableSources.get('a2_2_6thhouse:5')?.get('dagoth gares') ?? [])], [ORDERS]);
  const gares = (kind?: 'dialogue' | 'script') => stageEnableRefs(t, refsById, 'a2_2_6thhouse', 5, kind).map((r) => r.target);
  assert.deepEqual(gares('dialogue'), ['dagoth gares'], 'a write while talking: the greeting\'s, which enables him');
  assert.deepEqual(gares('script'), [], 'a script\'s write: the ring\'s, which does not');
  assert.deepEqual(gares(), [], 'writer not known (the join): not every writer makes it, so not derived');
  assert.deepEqual(stageEnableRefs(t, refsById, 'q', 10, 'script').map((r) => r.target), ['guest'],
    'no script writer listed for the stage: the old rule');
  assert.deepEqual(stageEnableRefs(buildEffectTables(EFFECTS), refsById, 'a2_2_6thhouse', 5, 'script').map((r) => r.target), ['dagoth gares'],
    'a table with no writers: the old rule');
  assert.deepEqual(missedStageEnables(t, refsById, { journal: { a2_2_6thhouse: 5 } }), [], 'join: the writer is not known');
});

test('OT3-717 wired: the shared stage enables him for a write made in dialogue, not for a script\'s', async (t) => {
  const { server, join1, startup } = await world(t, true, { effects: EFFECTS_W });
  await startup();
  const ann = await join1('Ann');
  const bob = await join1('Bob');
  ann.c.sendEvent('DialogueLock', { ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: '0,0', want: true });
  assert.equal(((await ann.c.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true, 'Ann is talking');
  ann.c.sendEvent('JournalEntry', { questId: 'A2_2_6thHouse', index: 5 });
  bob.c.sendEvent('JournalEntry', { questId: 'A2_2_6thHouse', index: 5 }); // the ring's write: no conversation
  await until(() => server.world.viewerFacts?.(ann.charId, CAVE)?.[GARES] !== undefined, 'the greeting\'s enable is Ann\'s fact');
  await until(() => server.playerStore.getCached(bob.charId)?.journal?.A2_2_6thHouse === 5, 'Bob\'s stage stored');
  await settle();
  assert.equal(server.world.viewerFacts?.(bob.charId, CAVE), undefined, 'the ring summoned its own: the placed one stays disabled for Bob');
});

const LAMP = 'c:7:1';
test('OT3-717 pure: a running global script\'s gated enable, on the gate\'s write and on the script\'s start', () => {
  const t = buildEffectTables(EFFECTS_G);
  const runs = (s: string) => isLocalG(s) || s === 'globalctl';
  assert.deepEqual(gatedEnableRefs(t, refsByIdG, runs, 'EB_Bone', { eb_bone: 60 }).map((r) => r.target).sort(),
    ['dwarven ghost_jeanne_u', 'lamp_g'], 'globalctl runs for this character');
  assert.deepEqual(startedGatedEnables(t, refsByIdG, ['GlobalCtl'], { eb_bone: 60 }).map((r) => r.refKey), ['c:7:0'], 'started while the gate holds');
  assert.deepEqual(startedGatedEnables(t, refsByIdG, ['globalctl'], { eb_bone: 50 }), [], 'the gate does not hold yet');
  assert.deepEqual(startedGatedEnables(t, refsByIdG, ['other'], { eb_bone: 60 }), []);
  assert.deepEqual(missedGatedEnables(t, refsByIdG, runs, { journal: { eb_bone: 60 } }).map((r) => r.target).sort(),
    ['dwarven ghost_jeanne_u', 'lamp_g'], 'at join, with the script in their running list');
});

test('OT3-717 wired: starting a global script whose gate holds, and a stage while it runs, give the character its enable', async (t) => {
  const { server, join1 } = await world(t, true, { refs: REFS_G, effects: EFFECTS_G, classes: CLASSES_G });
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-717');
  t.after(() => peer.close());
  const baseOf = () => (server.world as unknown as { cells: { getCached(k: string): { enabled?: Record<string, boolean> } | undefined } })
    .cells.getCached(GHOST_CELL)?.enabled?.[LAMP];
  peer.sendEvent('ObjectEnabled', { ref: { __refnum: { index: 7, contentFile: 1 } }, cellKey: GHOST_CELL, enabled: false, script: 'Startup' });
  await peer.waitUntil(() => baseOf() === false, 'Startup disabled the lamp in the base');
  const ann = await join1('Ann');
  const bob = await join1('Bob');
  // Ann: the gate first, then the script starts.
  ann.c.sendEvent('JournalEntry', { questId: 'EB_Bone', index: 60 });
  await until(() => server.playerStore.getCached(ann.charId)?.journal?.EB_Bone === 60, 'Ann at 60');
  await settle();
  assert.equal(server.world.viewerFacts?.(ann.charId, GHOST_CELL)?.[LAMP], undefined, 'the global script is not running for her yet');
  ann.c.sendEvent('GlobalScriptsUpdate', { started: ['globalctl'], stopped: [] });
  await until(() => server.world.viewerFacts?.(ann.charId, GHOST_CELL)?.[LAMP] !== undefined, 'the started script\'s enable is Ann\'s');
  assert.deepEqual(server.world.viewerFacts?.(ann.charId, GHOST_CELL)?.[LAMP], { t: 'enabled' });
  // Bob: the script first, then the stage.
  bob.c.sendEvent('GlobalScriptsUpdate', { started: ['globalctl'], stopped: [] });
  await until(() => server.playerStore.getCached(bob.charId)?.scripts?.includes('globalctl') === true, 'running for Bob');
  bob.c.sendEvent('JournalEntry', { questId: 'EB_Bone', index: 60 });
  await until(() => server.world.viewerFacts?.(bob.charId, GHOST_CELL)?.[LAMP] !== undefined, 'the stage opens the running script\'s gate for Bob');
  assert.equal(baseOf(), false, 'the base still holds it disabled');
});

// ------------------------------------------------------------------ finding 1556: where the line puts somebody
const LIBRARY = 'vivec, library of vivec', PRISON = 'ministry of truth, holding cells';
const MEHRA_SCAN = 'c:294923:0', MEHRA = 'c:294923:1';
const LINE = 'info:orders:256041812384511341';
const EFFECTS_M = {
  stages: {
    'a2_4_milogone:1': [{ op: 'move', cmd: 'positioncell', args: ['-680', '-363', '88', '270', PRISON], source: LINE, site: `${LINE}:5`, target: 'mehra milo' }],
    'a2_4_milogone:20': [{ op: 'move', cmd: 'positioncell', args: ['1', '2', '3', '0', 'holamayan monastery'], source: 'info:d:1', via: ['movemehra'], site: 'script:movemehra:5', target: 'mehra milo' }],
    'q:5': [
      { op: 'disable', cmd: 'disable', args: [], source: 'info:a:1', site: 'info:a:1:2', implicit: true, target: 'tanar' },
      { op: 'disable', cmd: 'disable', args: [], source: 'info:a:1', site: 'info:a:1:3', when: [{ quest: 'q', cmp: 'ge', value: 5 }], target: 'gated' },
    ],
    'q:9': [{ op: 'disable', cmd: 'disable', args: [], source: 'info:b:1', site: 'info:b:1:1', target: 'tanar' }],
    'tg_lootaldruhnmg:10': [
      { op: 'additem', cmd: 'additem', args: ['devil_tanto_tgamg', '1'], source: 'info:c:1', site: 'info:c:1:2', target: 'chest_anararen' },
      { op: 'additem', cmd: 'additem', args: ['gold_001', '5'], source: 'info:c:1', site: 'info:c:1:3', implicit: true, target: 'speaker' },
    ],
  },
  writers: { 'a2_4_milogone:1': [LINE], 'a2_4_milogone:20': ['info:d:1'], 'q:5': ['info:a:1'], 'q:9': ['info:b:1', 'script:other'], 'tg_lootaldruhnmg:10': ['info:c:1'] },
};
const REFS_M: Record<string, Record<string, { id: string; ops: string[]; stages: string[]; home?: string }>> = {
  [LIBRARY]: { [MEHRA_SCAN]: { id: 'mehra milo', ops: ['move'], stages: ['a2_4_milogone:1', 'a2_4_milogone:20'] } },
  [PRISON]: { [MEHRA_SCAN]: { id: 'mehra milo', ops: ['move'], stages: ['a2_4_milogone:1'], home: LIBRARY } },
  'cell a': { 'c:7:0': { id: 'tanar', ops: ['disable'], stages: ['q:5', 'q:9'] }, 'c:8:0': { id: 'gated', ops: ['disable'], stages: ['q:5'] } },
  'ald-ruhn, guild of mages': { 'c:29078:0': { id: 'chest_anararen', ops: ['additem'], stages: ['tg_lootaldruhnmg:10'] }, 'c:29079:0': { id: 'speaker', ops: ['additem'], stages: ['tg_lootaldruhnmg:10'] } },
};
const refsM = (id: string) => Object.entries(REFS_M).flatMap(([cellKey, refs]) => Object.entries(refs).filter(([, r]) => r.id === id)
  .map(([refKey, r]) => ({ cellKey, refKey, stages: r.stages, ...(r.home ? { home: r.home } : {}) })));
type Moved = { t: string; cell?: string; pos?: number[]; rot?: number[] };

test('finding 1556: what the line itself does, the same in every line that writes the stage, and nothing under a condition', () => {
  const t = buildEffectTables(EFFECTS_M);
  assert.deepEqual(stageActRefs(t, refsM, 'A2_4_MiloGone', 1).map((r) => [r.op, r.cellKey, r.refKey, (r.to as { destCellKey?: string } | undefined)?.destCellKey]), [['move', LIBRARY, MEHRA_SCAN, PRISON]]);
  assert.deepEqual(stageActRefs(t, refsM, 'a2_4_milogone', 20), [], 'a started script is kept with its stage');
  assert.deepEqual(stageActRefs(t, refsM, 'q', 5).map((r) => [r.op, r.target]), [['disable', 'tanar']]);
  assert.deepEqual(stageActRefs(t, refsM, 'q', 9), [], 'another writer of the stage does not do it');
  assert.deepEqual(missedStageActs(t, refsM, { journal: { A2_4_MiloGone: 1 } }).map((r) => r.target), ['mehra milo']);
  assert.deepEqual(missedStageActs(t, refsM, { journal: { a2_4_milogone: 1 }, facts: { [LIBRARY]: { [MEHRA_SCAN]: { t: 'dead' } } } }), [], 'their world has a say already');
  assert.deepEqual(missedStageActs(t, refsM, { journal: { a2_4_milogone: 20 }, journalLog: [{ q: 'a2_4_milogone', i: 1 }] }), [], 'she has gone on from there');
  assert.deepEqual(missedStageActs(t, refsM, { journal: { a2_4_milogone: 5 }, journalLog: [{ q: 'a2_4_milogone', i: 1 }] }), [], 'the quest went on: wherever she is now is right');
  const trainer = [...SERVES][0]!, t2 = buildEffectTables(JSON.parse(JSON.stringify(EFFECTS_M).replaceAll('tanar', trainer)));
  const refs2 = (id: string) => refsM(id === trainer ? 'tanar' : id);
  assert.deepEqual(stageActRefs(t2, refs2, 'q', 5).map((r) => r.target), [trainer], 'with the closed page\'s step');
  assert.deepEqual(missedStageActs(t2, refs2, { journal: { q: 5 } }), [], 'at a login nobody who sells or trains goes');
});

for (const stored of [true, false]) test(`finding 1556: ${stored ? 'the stage comes from the closed page' : 'the page closed between the two reports'}: Mehra Milo is in the prison all the same, for this character`, async (t) => {
  const { server, join1 } = await world(t, true, { refs: REFS_M, effects: EFFECTS_M });
  const bob = await join1('Bob'), ann = await join1('Ann');
  ann.c.sendEvent('JournalEntry', { questId: 'A2_4_MiloGone', index: 1, ...(stored ? { stored: true } : {}) });
  await ann.c.waitUntil(() => server.playerStore.getCached(ann.charId)?.journal?.['A2_4_MiloGone'] === 1, 'the stage');
  await settle();
  const fact = () => server.world.viewerFacts?.(ann.charId, LIBRARY)?.[MEHRA] as Moved | undefined;
  if (!stored) {
    assert.equal(fact(), undefined, 'their own page says where she went');
    ann.c.close();
    await bob.c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Ann'), 'left');
    const back = await TestClient.connect(server.port);
    t.after(() => back.close());
    await back.joinExisting('Ann');
    await settle(600);
  }
  assert.deepEqual([fact()?.t, fact()?.cell, fact()?.pos], ['moved', PRISON, [-680, -363, 88]]);
  assert.ok(Math.abs((fact()?.rot?.[2] ?? 0) - (4.5 * Math.PI) / 180) < 1e-6, '270 minutes of arc');
  assert.equal(server.world.viewerFacts?.(bob.charId, LIBRARY), undefined, 'nobody else');
});

test('finding 1558: the thing an errand sends them for is in the chest, though the page closed on the line that put it there', async (t) => {
  const { server, join1 } = await world(t, true, { refs: REFS_M, effects: EFFECTS_M });
  const bob = await join1('Bob'), ann = await join1('Ann');
  const facts = (id: string) => server.world.viewerFacts?.(id, 'ald-ruhn, guild of mages') ?? {};
  bob.c.sendEvent('JournalEntry', { questId: 'TG_LootAldruhnMG', index: 10 });
  ann.c.sendEvent('JournalEntry', { questId: 'TG_LootAldruhnMG', index: 10, stored: true });
  await ann.c.waitUntil(() => server.playerStore.getCached(ann.charId)?.journal?.['TG_LootAldruhnMG'] === 10, 'the step');
  await settle(600);
  assert.deepEqual(Object.values(facts(ann.charId)), [{ t: 'invDelta', items: { devil_tanto_tgamg: 1 } }], 'one, in the chest, and nothing for the speaker');
  assert.deepEqual(facts(bob.charId), {}, 'a page that is there says it itself');
  assert.deepEqual(missedStageActs(buildEffectTables(EFFECTS_M), refsM, { journal: { tg_lootaldruhnmg: 10 } }), [], 'and not at a login');
});
