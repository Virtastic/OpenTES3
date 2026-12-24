// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278 (P16/C4): the isolation soak (bots/isolation.ts) against an in-process server with the
// synthetic quest table. A clean run passes; a crossover injected through a test-only path (a
// fact written onto the wrong character, a journal entry pushed to the wrong session) is caught
// and attributed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { startServer } from '../src/server';
import { MANIFEST, TestClient, tmpDataDir } from './helpers';
import { ISO_OPS, IsoSession, isoPlan, isoTableFromPhaseDir, ownFact, runIsoSoak, syntheticIsoTable, writeIsoTableDir, type IsoRef, type IsoReport, type IsoTable } from '../bots/isolation';

const CELL = '0,0';
const NAMES = MANIFEST.map((m) => m.name);
const TOKEN = 'iso-metrics';
const PEER_PASS = 'iso-peer-password';

const both = (t: IsoTable): IsoRef[] => t.refs.filter((x) => x.both);
const wire = (x: IsoRef) => { const [, index, contentFile] = x.refKey.split(':').map(Number); return { __refnum: { index: index!, contentFile: contentFile! } }; };
/** What a new world's start script does, as the sim peer reports it: the ref is hidden for everybody. */
const startHides = (peer: TestClient, x: IsoRef): void => peer.sendEvent('ObjectEnabled', { ref: wire(x), cellKey: x.cellKey, enabled: false, script: 'Startup' });
async function simPeer(t: test.TestContext, port: number): Promise<TestClient> {
  const peer = await TestClient.simPeer(port, PEER_PASS);
  peer.sendCellChange(CELL, 0, 0, 0);
  t.after(() => peer.close());
  return peer;
}

async function world(t: test.TestContext, withTable = true, table = syntheticIsoTable([CELL], NAMES)) {
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = withTable ? writeIsoTableDir(join(tmpDataDir(), 'phase-tables'), table) : join(tmpDataDir(), 'none');
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, metrics: { enabled: true, token: TOKEN }, sharing: { questEffectCheck: 'enforce' },
      limits: { maxConnsPerIp: 200, loginPerMinPerIp: 10_000 } },
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  return { server, table };
}

const opts = (port: number, table: ReturnType<typeof syntheticIsoTable>, prefix: string) => ({
  port, table, bots: 8, durationMs: 0, minRounds: 2, prefix, metricsToken: TOKEN, adminToken: 'auto', log: () => {},
});

const brief = (r: IsoReport) => JSON.stringify({ ...r, violations: r.violations.slice(0, 5) });

test('plan: 8 bots cover both quests at every cohort, stage 0 included', () => {
  const t = syntheticIsoTable([CELL], NAMES);
  const seen = new Set(Array.from({ length: 8 }, (_, i) => { const p = isoPlan(i, t); return `${p.quest}@${p.stage}`; }));
  assert.deepEqual([...seen].sort(), ['isoq_a@0', 'isoq_a@10', 'isoq_a@20', 'isoq_a@30', 'isoq_b@0', 'isoq_b@10', 'isoq_b@20', 'isoq_b@30']);
});

test('OT3-306: a disable on a ref the world already has disabled expects no fact (the server writes none)', () => {
  const t = syntheticIsoTable([CELL], NAMES);
  const p = isoPlan(3, t); // a cohort past stage 0
  const r = { cellKey: CELL, scanKey: 'c:1:0', refKey: 'c:1:1', id: 'scaffold', op: 'disable' as const, quest: p.quest, stage: 10 };
  assert.deepEqual(ownFact(p, r, { hidden: false, dead: false, lock: null, inv: 0 }), { t: 'disabled' });
  assert.equal(ownFact(p, r, { hidden: true, dead: false, lock: null, inv: 0 }), undefined);
  assert.deepEqual(ownFact(p, { ...r, op: 'kill' }, { hidden: true, dead: false, lock: null, inv: 0 }), { t: 'dead' });
  assert.deepEqual(ownFact(p, { ...r, op: 'kill' }, { hidden: false, dead: false, lock: null, inv: 0 }), { t: 'dead', lies: {} }, 'finding 1490: the body lies there');
  assert.equal(ownFact(p, { ...r, quest: 'other' }, { hidden: false, dead: false, lock: null, inv: 0 }), undefined);
});

test('a bot starts on a quest it can act on in its cell, and every such cell has every cohort', () => {
  const t = syntheticIsoTable(['0,0', '1,0', '9,9'], NAMES);
  t.refs = t.refs.filter((r) => (r.cellKey === '0,0' && r.quest === t.quests[0]!.id) || (r.cellKey === '1,0' && r.quest === t.quests[1]!.id));
  for (const [cellKey, q] of [['0,0', t.quests[0]!], ['1,0', t.quests[1]!]] as const) {
    const plans = Array.from({ length: q.stages.length + 1 }, (_, nth) => isoPlan(50 + 2 * nth, t, { cellKey, nth }));
    assert.deepEqual([...new Set(plans.map((p) => p.quest))], [q.id], cellKey);
    assert.deepEqual(plans.map((p) => p.cohort), [0, ...q.stages.map((_, k) => k + 1)], cellKey);
    assert.equal(plans[1]!.globalValue, 10052, 'the value still names the bot');
  }
  assert.deepEqual(isoPlan(7, t, { cellKey: '9,9', nth: 0 }), isoPlan(7, t), 'no quest ref in the cell: by bot number, as before');
});

// s100 of 2026-12-24: six of the 19 quests without things had no bot past the start, and the clean step was red for it.
test('every quest without things is played, with 100 bots in two towns and with all of them in one cell that has quests of its own', () => {
  const base = syntheticIsoTable(['0,0'], NAMES);
  const paper = Array.from({ length: 19 }, (_, k) => ({ id: `paper${k}`, stages: [1, 5, 10, 15] }));
  const t = { ...base, quests: [...base.quests, ...paper] };
  for (const [town, own] of [[35, 65], [0, 100]] as const) {
    const bots: { plan: ReturnType<typeof isoPlan> }[] = [];
    const s = new IsoSession({ port: 1, table: t, log: () => {} });
    const quiet = { ws: { on: () => {} } } as unknown as TestClient;
    for (let i = 0; i < own + town; i++) bots.push({ plan: s.add(i, `b${i}`, quiet, () => (i < own ? '0,0' : '7,7')).plan });
    const of = (q: string) => bots.filter((b) => b.plan.quest === q).map((b) => b.plan.stage);
    for (const q of paper) assert.ok(of(q.id).includes(15), `${q.id} at its last stage with ${town} bots elsewhere: ${of(q.id)}`);
    for (const q of base.quests) for (const stage of [0, 10, 20, 30]) assert.ok(of(q.id).filter((x) => x === stage).length >= 4, `${q.id}@${stage}: ${of(q.id)}`);
  }
});

// The step o100: 100 bots, all in Seyda Neen, which has quests of its own. Until 2026-12-24 nobody there got any other quest.
test('everybody in one cell with quests of its own: a clean run passes, a quest nobody plays turns it red', async (t) => {
  const paper = Array.from({ length: 3 }, (_, k) => ({ id: `paper${k}`, stages: [1, 5] }));
  const run = async (bots: number, prefix: string) => {
    const { server, table } = await world(t);
    return runIsoSoak({ ...opts(server.port, { ...table, quests: [...table.quests, ...paper] }, prefix), bots, everyQuest: true });
  };
  const r = await run(40, 'isoo');
  assert.deepEqual([r.crossovers, r.persistence, r.failures], [0, 0, []], brief(r));
  assert.ok(r.quests.every((q) => q.readBack > 0), JSON.stringify(r.quests));
  const few = await run(36, 'isof');
  assert.deepEqual(few.failures, ['--isolation: quest paper2 was not looked at: no bot played it'], 'too few bots for the third');
});

test('retail-shaped tables: single-stage refs with one supported op, re-keyed into the world list', () => {
  const dir = join(tmpDataDir(), 'pt');
  mkdirSync(dir, { recursive: true });
  const w = (f: string, b: unknown) => writeFileSync(join(dir, f), JSON.stringify(b));
  w('phase-refs.json', { '-2,-9': {
    'c:100:0': { id: 'npc_a', stages: ['q1:10'] }, 'c:101:0': { id: 'door_a', stages: ['q1:20'] },
    'c:102:0': { id: 'npc_b', stages: ['q1:10', 'q2:5'] }, 'c:103:0': { id: 'npc_c', stages: ['q2:5'] } },
    '0,0': { 'c:200:0': { id: 'npc_far', stages: ['q1:10'] } } });
  w('phase-ref-effects.json', { stages: { 'q1:10': [{ op: 'Kill', target: 'npc_a' }, { op: 'kill', target: 'npc_far' }],
    'q1:20': [{ op: 'lock', target: 'door_a' }], 'q2:5': [{ op: 'move', target: 'npc_c' }] } });
  w('phase-load-order.json', ['Morrowind.esm']);
  const t = isoTableFromPhaseDir(dir, ['-2,-9'], ['builtin.omwscripts', 'Morrowind.esm'])!;
  assert.deepEqual(t.quests, [{ id: 'q1', stages: [10, 20] }]);
  assert.deepEqual(t.refs.map((r) => `${r.refKey} ${r.op} ${r.quest}:${r.stage}`).sort(), ['c:100:1 kill q1:10', 'c:101:1 lock q1:20']);
  // A room: the tables have it in small letters, the bot goes there by its own name, as a player does.
  w('phase-refs.json', { 'skaal village, the greathall': { 'c:100:0': { id: 'npc_a', stages: ['q1:10'] } } });
  const hall = isoTableFromPhaseDir(dir, ['Skaal Village, The Greathall'], ['builtin.omwscripts', 'Morrowind.esm'])!;
  assert.deepEqual(hall.refs.map((r) => `${r.cellKey} ${r.op}`), ['Skaal Village, The Greathall kill']);
  assert.equal(isoTableFromPhaseDir(join(dir, 'nope'), ['-2,-9'], NAMES), null);
  assert.throws(() => isoTableFromPhaseDir(dir, ['-2,-9'], undefined), /content list is unknown/);
});

test('key spaces: the synthetic table is scanner-keyed on disk and wire-keyed for the bots; a mismatch is refused', () => {
  const t = syntheticIsoTable([CELL], NAMES);
  assert.ok(t.refs.every((r) => r.scanKey.endsWith(':0') && r.refKey.endsWith(':1')), 'Morrowind.esm is scan 0, wire 1');
  const dir = writeIsoTableDir(join(tmpDataDir(), 'pt'), t);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'phase-load-order.json'), 'utf8')), ['Morrowind.esm']);
  assert.ok(Object.keys(JSON.parse(readFileSync(join(dir, 'phase-refs.json'), 'utf8'))[CELL]).every((k) => k.endsWith(':0')));
  assert.throws(() => syntheticIsoTable([CELL], undefined), /content list is unknown/);
  assert.throws(() => syntheticIsoTable([CELL], ['mp.omwscripts']), /no Morrowind.esm/);
  const other = [{ name: 'Morrowind.esm', size: 1, idx: 0 }];
  assert.throws(() => new IsoSession({ port: 1, table: t, manifest: other }), /keyed for content/);
});

test('clean: bots at different stages share a cell, act, and nothing crosses (S7 enforce)', async (t) => {
  const { server, table } = await world(t);
  const peer = await simPeer(t, server.port);
  for (const x of both(table)) startHides(peer, x);
  const r = await runIsoSoak({ ...opts(server.port, table, 'isoc'), settleMs: 300 });
  assert.equal(r.crossovers, 0, brief(r));
  assert.equal(r.persistence, 0, brief(r));
  assert.deepEqual(r.failures, [], brief(r));
  assert.ok(r.actions.effects > 0 && r.checks.snapshots > 0 && r.checks.readbacks === 8 && r.checks.adminListings === 8, brief(r));
  assert.ok((r.metrics.captured ?? 0) > 0, 'the effects became facts');
  assert.ok(ISO_OPS.every((op) => r.actions.kinds[op] > 0), `every kind of effect was made: ${brief(r)}`);
  assert.ok(!r.limits.some((l) => l.includes('of the kind')), brief(r));
  assert.equal(r.metrics.effectUnexpected, 0);
  // Counted quest by quest: 8 bots over two quests, one in four not started, all the others read back at their own stage.
  assert.deepEqual(r.quests.map((q) => [q.bots, q.notStarted, q.played, q.atLast, q.readBack, q.crossovers]), [[4, 1, 3, 1, 3, 0], [4, 1, 3, 1, 3, 0]], brief(r));
});

test('a quest nobody played fails the run when every quest is asked for', async (t) => {
  const { server, table } = await world(t);
  const more = { ...table, quests: [...table.quests, { id: 'zz_nobody', stages: [10, 20] }] };
  const r = await runIsoSoak({ ...opts(server.port, more, 'isoq'), bots: 4, everyQuest: true });
  assert.ok(r.failures.some((f) => /zz_nobody was not looked at: no bot played it/.test(f)), brief(r));
  assert.equal(r.quests.find((q) => q.quest === 'zz_nobody')!.bots, 0);
});

// What is planted is what the server wrote for the one who really did it, not a shape typed in here: when a fact changes its
// shape (finding 1490: a script's kill leaves a body instead of hiding him) this fails if the soak no longer sees it cross.
test('injected: every kind of effect on the wrong character and a foreign journal entry are caught and attributed', async (t) => {
  const { server, table } = await world(t);
  const peer = await simPeer(t, server.port);
  for (const x of both(table)) startHides(peer, x);
  const refs = table.refs.filter((x) => x.quest === 'isoq_a');
  const r = await runIsoSoak({
    ...opts(server.port, table, 'isox'), settleMs: 300,
    minRounds: 3,
    afterRound: async (round) => {
      if (round !== 1) return;
      assert.deepEqual(refs.map((x) => x.op).sort(), [...ISO_OPS].sort(), 'one of each kind: one shown at the start and hidden, one hidden and shown');
      // isox0 is on isoq_a and has NOT started it; isox3 (isoq_a@30) is the one who does it all.
      const of = (name: string) => server.roster.inWorld().find((p) => p.name === name)!;
      const theirs = server.playerStore.getCached(of('isox3').charId)?.facts?.[CELL] ?? {};
      for (const x of refs) {
        assert.ok(theirs[x.refKey], `isox3 has a fact of its own for ${x.op}`);
        server.world.writeFact!(of('isox0').charId, CELL, x.refKey, structuredClone(theirs[x.refKey]!));
      }
      // isox4 is on isoq_b: isoq_a's journal must never reach it.
      of('isox4').peer.sendEvent('JournalEntry', { questId: 'isoq_a', index: 20 });
    },
  });
  for (const x of refs) {
    const seen = r.violations.filter((v) => v.kind === 'crossover' && v.seer === 'isox0' && v.key === `${CELL}|${x.refKey}`);
    const from = seen.map((v) => v.source);
    assert.ok(from.includes('snapshot'), `${x.op}: seen in the cell: ${JSON.stringify(seen)}`);
    assert.ok(from.includes('admin'), `${x.op}: seen in the staff listing: ${JSON.stringify(seen)}`);
    assert.ok(from.includes('readback'), `${x.op}: seen after relog: ${JSON.stringify(seen)}`);
    assert.ok(seen.every((v) => v.causers.includes('isox3')), `${x.op}: attributed to the bot whose plan does it: ${JSON.stringify(seen)}`);
  }
  const j = r.violations.find((v) => v.seer === 'isox4' && v.key === 'journal isoq_a');
  assert.ok(j && j.source === 'live' && j.causers.includes('isox2'), brief(r));
  assert.ok(r.crossovers >= 4);
});

test('control: a server WITHOUT the table shares the refs, and the soak says so instead of passing', async (t) => {
  const { server, table } = await world(t, false);
  const r = await runIsoSoak(opts(server.port, table, 'ison'));
  assert.ok(r.crossovers > 0, brief(r));
  assert.ok(r.failures.some((f) => f.includes('no quest effect was captured')), brief(r));
  const live = r.violations.find((v) => v.source === 'live' && v.seer === 'ison0');
  assert.ok(live && ['ison1', 'ison2', 'ison3'].includes(live.causers[0]!), `the relay's byId names the causer first: ${brief(r)}`);
});

// The crowd run of 2026-12-23: the sim peer reports what the start scripts hide at 20 a second, the first look fell in the middle
// of it, and each later "hidden", right for everybody, was a crossover: 2,856 of them.
test('a start the peer reports late: one early look calls it a leak, the settled look does not', async (t) => {
  for (const [settleMs, prefix] of [[0, 'isoe'], [1500, 'isol']] as const) {
    const { server, table } = await world(t);
    const peer = await simPeer(t, server.port);
    const s = runIsoSoak({ ...opts(server.port, table, prefix), minRounds: 4, settleMs, log: (l) => {
      if (settleMs === 0 && l.includes('start of')) for (const x of both(table)) startHides(peer, x);
    } });
    if (settleMs) { await new Promise((r) => setTimeout(r, 800)); for (const x of both(table)) startHides(peer, x); }
    const r = await s;
    if (settleMs === 0) { assert.ok(r.crossovers > 0, brief(r)); continue; }
    assert.deepEqual([r.crossovers, r.persistence, r.failures], [0, 0, []], brief(r));
    assert.ok(r.actions.kinds.enable > 0 && r.actions.kinds.disable > 0, brief(r));
  }
});

// Not one character's fact on another, but a quest effect in the SHARED world: everybody sees it, whoever did it.
test('injected: somebody hidden for all, and somebody shown to all, are both red', async (t) => {
  for (const [op, enabled] of [['disable', false], ['enable', true]] as const) {
    const { server, table } = await world(t);
    const peer = await simPeer(t, server.port);
    for (const x of both(table)) startHides(peer, x);
    let ref: IsoRef | undefined;
    const r = await runIsoSoak({ ...opts(server.port, table, `isos${enabled ? 1 : 0}`), settleMs: 300, minRounds: 3, afterRound: async (round) => {
      if (round !== 1) return;
      ref = table.refs.find((x) => x.op === op)!;
      // No script name: nothing says whose quest it was. The peer's own word on a phase ref is held back, so the row is written.
      const doc = await server.world['cells'].get(CELL);
      (doc.enabled ??= {})[ref.refKey] = enabled;
    } });
    const seen = r.violations.filter((v) => v.kind === 'crossover' && v.key === `${CELL}|${ref!.refKey}`);
    assert.ok(seen.some((v) => v.seer.endsWith('0') && v.seerPlan.includes('not started')), `${op}: whoever has not started sees it: ${brief(r)}`);
  }
});

test('a cell whose start does not come to rest, or that no peer takes, fails the run by name', async (t) => {
  const { server, table } = await world(t);
  const none = await runIsoSoak({ ...opts(server.port, table, 'ison'), bots: 2, settleMs: 200, settleMaxMs: 1000 });
  assert.ok(none.failures.some((f) => f.includes(`the start of ${CELL} is not known`) && f.includes('no sim peer took the cell')), brief(none));
});
