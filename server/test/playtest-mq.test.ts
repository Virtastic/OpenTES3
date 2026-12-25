// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-159: the plan of s996 (the agent-run playtest of the main quest's early stages and the Mages
// Guild's first contract, two mixed-progress parties), wasm-build/playtest-mq.mjs, without a
// browser:
//   - the layout has every role of the ticket (ahead, behind, never started, outside the faction);
//   - THE WHOLE SESSION'S WRITES REPLAYED THROUGH THE SERVER'S OWN Quests + HelperRewards (wired as
//     server.ts wires them, playtest.test.ts's way) agree with the scenario's expectation
//     (playtest.mjs expectWrite) write by write, and the per-role outcome matrix is pinned: m1's
//     behind member, in step with its leader, is CREDITED 14 (a Blade) and 18 (finding 471), takes A1_2 1
//     itself and is CREDITED 5; m2's behind member told Caius "No" (12), so 14 stays its OWN answer
//     and at 18 it is really behind: a GAP, paid and told to catch up; nobody who never started is
//     ever moved, only paid;
//   - every conversation's INFO is what Morrowind.esm says it is (topic, speaker, the journal stage
//     its result writes, what it hands the writer), when the retail data is on the box;
//   - the scenario's wiring: a handler for every beat, the PLAYTEST_ON skip, the GPU guard, its id.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HELPER_GOLD, HELPER_DAILY_CAP } from '../src/core/helperrewards';
import { buildEffectTables } from '../src/phase/effectcheck';
import { creditServer } from './creditserver';
import { infoOrder } from './infoorder';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const LIB = join(WB, 'playtest-mq.mjs');
const PT = join(WB, 'playtest.mjs');
const SCENARIO = join(WB, 'mp-scenarios', 's996-playtest-main-quest-parties.mjs');
const opts = existsSync(LIB) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const MWDATA = process.env.MWDATA_DIR ?? process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(pathToFileURL(LIB).href);
const pt = async (): Promise<Any> => import(pathToFileURL(PT).href);

test('s996 plan: two parties of four with every role of the ticket; the knobs clamp', opts, async () => {
  const { planMq, readMqConfig, mqRoleState, FIND, ANTABOLIS, SHROOMS, BLADES, MAGES, ITEMS } = await lib();
  const cfg = readMqConfig({});
  assert.deepEqual(cfg, { on: false, parties: 2, size: 4, sequential: false, timeoutMin: 60, out: '' });
  assert.equal(readMqConfig({ PLAYTEST_ON: '1' }).on, true);
  assert.equal(readMqConfig({ PLAYTEST_ON: 'yes' }).on, false, 'only PLAYTEST_ON=1 runs it');
  assert.deepEqual([readMqConfig({ S996_SIZE: '9' }).size, readMqConfig({ S996_SIZE: '1' }).size, readMqConfig({ PLAYTEST_PARTIES: '7' }).parties], [5, 2, 2]);
  assert.equal(readMqConfig({ PLAYTEST_SEQUENTIAL: '1' }).sequential, true);

  const plan = planMq(cfg);
  assert.deepEqual(plan.map((p: Any) => p.members.map((m: Any) => m.label)),
    [['m1-lead', 'm1-ahead', 'm1-behind', 'm1-outside'], ['m2-lead', 'm2-behind', 'm2-fresh', 'm2-outside']]);
  const roles = new Set(plan.flatMap((p: Any) => p.members.map((m: Any) => m.role)));
  for (const r of ['ahead', 'behind', 'fresh', 'outside']) assert.ok(roles.has(r), `the default run has no ${r} member`);
  assert.equal(new Set(planMq({ parties: 2, size: 5 }).flatMap((p: Any) => p.members.map((m: Any) => m.label))).size, 10, 'labels are unique');

  // Where each role stands on both lines before the party exists.
  assert.deepEqual(mqRoleState('m1', 'lead'), { journal: {}, factions: [], items: {} }, 'm1\'s leader takes the package from the captain itself');
  assert.deepEqual(mqRoleState('m2', 'lead'), { journal: { [FIND]: 1 }, factions: [], items: { [ITEMS.package]: 1 } });
  assert.deepEqual(mqRoleState('m1', 'ahead'), { journal: { [FIND]: 18, [ANTABOLIS]: 5, [SHROOMS]: 100 }, factions: [BLADES, MAGES], items: {} });
  assert.deepEqual(mqRoleState('m1', 'behind'), { journal: { [FIND]: 1, [SHROOMS]: 10 }, factions: [MAGES], items: { [ITEMS.package]: 1 } });
  assert.deepEqual(mqRoleState('m2', 'behind'), { journal: { [FIND]: 12, [SHROOMS]: 10 }, factions: [MAGES], items: {} }, 'at 12 the package is already Caius\'s');
  assert.deepEqual(mqRoleState('m2', 'fresh'), { journal: {}, factions: [MAGES], items: {} });
  assert.deepEqual(mqRoleState('m1', 'outside'), { journal: {}, factions: [], items: {} });
  assert.equal(plan[1].jobs.relog, 'm2-behind', 'the member with credited progress relogs');
});

test('s996 plan: the beats, in order, and a party of two keeps only what its roles can play', opts, async () => {
  const { planMq } = await lib();
  const [m1, m2] = planMq({});
  assert.equal(m1.script.map((s: Any) => s.beat).join(' '),
    'setup party kill captain report orders orders2 catch-up hasphat mg-hall mg-join mg-take mg-hand mg-outside-takes');
  assert.equal(m2.script.map((s: Any) => s.beat).join(' '),
    'setup party mg-join mg-take mg-hand mg-fresh-takes mg-outside-takes relog report orders catch-up orders2 hasphat');
  const beats = new Set([...m1.script, ...m2.script].map((s: Any) => s.beat));
  for (const p of [m1, m2]) {
    for (const s of p.script) for (const n of s.needs ?? []) assert.ok(p.script.findIndex((x: Any) => x.beat === n) < p.script.indexOf(s), `${p.id} ${s.beat} needs ${n}, which comes later or never`);
  }
  assert.ok(beats.has('kill') && beats.has('relog'));
  const [two] = planMq({ parties: 1, size: 2 });
  assert.deepEqual(two.members.map((m: Any) => m.role), ['lead', 'ahead']);
  assert.ok(!two.script.some((s: Any) => s.write && !two.members.some((m: Any) => m.role === s.write.by)), 'no write by an absent role');
  assert.ok(!two.script.some((s: Any) => s.beat === 'catch-up'), 'no catch-up without a behind member');
});

// ---------------------------------------------------------------- the session, replayed
/** The kinds per write, by role: "beat quest@idx: writer=role, role:kind, ...". */
const matrix = (steps: Any[]) => steps.map((s: Any) => `${s.beat} ${s.quest}@${s.idx}: `
  + s.rows.map((r: Any) => `${r.label.split('-')[1]}:${r.kind}${r.gold ? `+${r.gold}` : ''}${r.told ? ' told' : ''}`).join(' '));

test('s996 plan: every write of both parties is credited, paid and refused as the server does', opts, async () => {
  const { planMq, simulate, MQ_QUESTS, MAGES } = await lib();
  const { createLedger, expectWrite, judgeWrite } = await pt();
  const plan = planMq({});
  const sim = simulate(plan);
  for (const p of plan) {
    const L = p.members.map((m: Any) => m.label);
    const w = creditServer(L, buildEffectTables({ stages: {} }, MQ_QUESTS), { cell: "balmora, caius cosades' house" });
    for (const m of p.members) {
      for (const [q, idx] of Object.entries(m.journal)) w.setJournal(m.label, q, idx as number);
      for (const f of m.factions) w.join(m.label, f);
    }
    const ledger = createLedger();
    for (const s of p.script.filter((x: Any) => x.write || x.joinsLead)) {
      if (s.joinsLead) { w.join(L[0], MAGES); continue; }
      const writer = p.members.find((m: Any) => m.role === s.write.by).label;
      if (s.joinFirst) w.join(writer, s.joinFirst);
      const { quest, idx } = s.write;
      const members = L.map((l: string) => ({ label: l, cell: "balmora, caius cosades' house", stage: w.stageOf(l, quest), factions: w.factionsOf(l), level: 1 }));
      const rows = expectWrite({ quest, idx, row: MQ_QUESTS[quest], writer: members.find((m: Any) => m.label === writer), members, ledger });
      const observed = w.write(writer, quest, idx);
      for (const c of judgeWrite(quest, idx, rows, observed)) assert.ok(c.ok, `${p.id} ${s.beat}: ${c.id}: ${c.why}`);
      // What the credit brings, and that nobody else gets anything from it (the scenario's faction, reputation and pack checks).
      for (const r of rows.filter((x: Any) => x.label !== writer)) {
        const o = observed[r.label]!, was = members.find((m: Any) => m.label === r.label)!.factions;
        assert.deepEqual([o.items, o.factions.filter((f) => !was.includes(f)), o.rep], [r.gives?.items ?? {}, r.gives?.join ?? [], r.gives?.rep ?? {}], `${p.id} ${s.beat} ${r.label}: items, factions joined, reputation`);
      }
      if (s.joins) w.join(writer, s.joins);
      const simStep = sim.steps.find((x: Any) => x.party === p.id && x.beat === s.beat && x.quest === quest && x.idx === idx);
      assert.deepEqual(simStep.rows.map((r: Any) => [r.label, r.kind, r.gold]), rows.map((r: Any) => [r.label, r.kind, r.gold]), `${p.id} ${s.beat}: simulate() is the scenario's expectation`);
    }
    for (const m of p.members) {
      for (const q of Object.keys(MQ_QUESTS)) assert.equal(w.stageOf(m.label, q), sim.journal[m.label][q], `${m.label}: the server ends ${q} at ${w.stageOf(m.label, q)}`);
      assert.equal(w.gold[m.label], sim.gold[m.label], `${m.label}: the server paid ${w.gold[m.label]} helper gold`);
      assert.ok(w.gold[m.label]! <= HELPER_DAILY_CAP, `${m.label} stays under the daily cap: the session never tests the cap by accident`);
    }
  }

  assert.deepEqual(matrix(sim.steps.filter((s: Any) => s.party === 'm1')), [
    'captain a1_1_findspymaster@1: lead:writer ahead:helper+40 behind:helper+40 outside:helper+40',
    'report a1_1_findspymaster@14: lead:writer ahead:helper+40 behind:credit outside:helper+40',
    'orders a1_1_findspymaster@18: lead:writer ahead:helper+40 behind:credit outside:helper+40',
    'orders2 a1_2_antabolisinformant@1: lead:writer ahead:helper+40 behind:helper+40 outside:helper+40',
    'catch-up a1_2_antabolisinformant@1: behind:writer lead:helper+40 ahead:helper+40 outside:helper+40',
    'hasphat a1_2_antabolisinformant@5: lead:writer ahead:helper+40 behind:credit outside:helper+40',
    'mg-take mg_bcshrooms@10: lead:writer ahead:helper+40 behind:helper+40 outside:helper+40',
    'mg-hand mg_bcshrooms@100: lead:writer ahead:helper+40 behind:credit outside:helper+40',
    'mg-outside-takes mg_bcshrooms@10: outside:writer lead:helper+40 ahead:helper+40 behind:helper+40',
  ]);
  assert.deepEqual(matrix(sim.steps.filter((s: Any) => s.party === 'm2')), [
    'mg-take mg_bcshrooms@10: lead:writer behind:helper+40 fresh:helper+40 outside:helper+40',
    'mg-hand mg_bcshrooms@100: lead:writer behind:credit fresh:helper+40 outside:helper+40',
    'mg-fresh-takes mg_bcshrooms@10: fresh:writer lead:helper+40 behind:helper+40 outside:helper+40',
    'mg-outside-takes mg_bcshrooms@10: outside:writer lead:helper+40 behind:helper+40 fresh:helper+40',
    'report a1_1_findspymaster@14: lead:writer behind:own+40 fresh:helper+40 outside:helper+40',
    'orders a1_1_findspymaster@18: lead:writer behind:gap+40 told fresh:helper+40 outside:helper+40',
    'catch-up a1_1_findspymaster@14: behind:writer lead:helper+40 fresh:helper+40 outside:helper+40',
    'orders2 a1_2_antabolisinformant@1: lead:writer behind:helper+40 fresh:helper+40 outside:helper+40',
    'hasphat a1_2_antabolisinformant@5: lead:writer behind:helper+40 fresh:helper+40 outside:helper+40',
  ]);
  const gaps = sim.steps.flatMap((s: Any) => s.rows.filter((r: Any) => r.kind === 'gap').map((r: Any) => [s.beat, r.label, r.stageAfter, r.told, r.gold]));
  assert.deepEqual(gaps, [['orders', 'm2-behind', 12, true, HELPER_GOLD]], 'one member really is behind: told to catch up and paid, not moved');

  // Where everyone ends: nobody who never started a line is on it, and only a writer of 14 is a Blade.
  assert.deepEqual(sim.journal['m1-outside'], { mg_bcshrooms: 10 }, 'the outside member is on the contract it took itself, never on the main quest');
  assert.deepEqual(sim.journal['m2-fresh'], { mg_bcshrooms: 10 });
  assert.deepEqual(sim.journal['m1-behind'], { a1_1_findspymaster: 18, a1_2_antabolisinformant: 5, mg_bcshrooms: 100 });
  assert.deepEqual(sim.journal['m2-behind'], { a1_1_findspymaster: 14, mg_bcshrooms: 100 }, 'its own "Yes", never on A1_2');
  assert.deepEqual(Object.entries(sim.factions).filter(([, f]: Any) => f.includes('blades')).map(([l]) => l).sort(),
    ['m1-ahead', 'm1-behind', 'm1-lead', 'm2-behind', 'm2-lead'], 'a Blade: everyone at Caius\'s 14, by their own word or credited (finding 088)');
});

test('s996 plan: the writer\'s own rewards are judged exactly, and nobody else\'s pack may move', opts, async () => {
  const { judgeRewards, planMq, ITEMS } = await lib();
  const [m1] = planMq({});
  const captain = m1.script.find((s: Any) => s.beat === 'captain');
  const L = m1.members.map((m: Any) => m.label);
  const zero = Object.fromEntries(L.map((l: string) => [l, { [ITEMS.gold]: 50, [ITEMS.package]: 0, [ITEMS.directions]: 0 }]));
  const good = { ...zero, 'm1-lead': { [ITEMS.gold]: 137, [ITEMS.package]: 1, [ITEMS.directions]: 1 }, 'm1-ahead': { ...zero['m1-ahead'], [ITEMS.gold]: 90 } };
  const ok = judgeRewards(captain, 'm1-lead', L, zero, good);
  assert.ok(ok.every((c: Any) => c.ok), ok.filter((c: Any) => !c.ok).map((c: Any) => c.why).join('; '));
  assert.ok(!ok.some((c: Any) => c.label === 'm1-ahead' && c.id.includes(ITEMS.gold)), 'a helper\'s gold is judgeWrite\'s, not this');
  const leaked = judgeRewards(captain, 'm1-lead', L, zero, { ...good, 'm1-behind': { ...zero['m1-behind'], [ITEMS.package]: 1 } });
  assert.deepEqual(leaked.filter((c: Any) => !c.ok).map((c: Any) => c.id), [`reward captain ${ITEMS.package} m1-behind`], 'a package for someone who did not talk to the captain fails');
  const greedy = judgeRewards(captain, 'm1-lead', L, zero, { ...good, 'm1-lead': { ...good['m1-lead'], [ITEMS.gold]: 177 } });
  assert.deepEqual(greedy.filter((c: Any) => !c.ok).map((c: Any) => c.id), [`reward captain ${ITEMS.gold} m1-lead`], 'the writer\'s gold is its reward exactly');
  const report = m1.script.find((s: Any) => s.beat === 'report');
  const before = { 'm1-lead': { [ITEMS.package]: 1, [ITEMS.gold]: 0 }, 'm1-behind': { [ITEMS.package]: 1, [ITEMS.gold]: 0 } };
  const after = { 'm1-lead': { [ITEMS.package]: 0, [ITEMS.gold]: 0 }, 'm1-behind': { [ITEMS.package]: 0, [ITEMS.gold]: 0 } };
  const r = judgeRewards(report, 'm1-lead', ['m1-lead', 'm1-behind'], before, after);
  assert.deepEqual(r.filter((c: Any) => !c.ok).map((c: Any) => c.id), [`reward report ${ITEMS.package} m1-behind`], 'Caius takes the speaker\'s package, never a party member\'s');
  // A credited member gets the line's items (never what it takes), and exactly those.
  const hand = m1.script.find((s: Any) => s.beat === 'mg-hand');
  const pot = (lead: number, behind: number) => ({ 'm1-lead': { [ITEMS.potion]: lead }, 'm1-behind': { [ITEMS.potion]: behind } });
  const credited = [{ label: 'm1-behind', kind: 'credit', gives: { items: { [ITEMS.potion]: 4 } } }];
  const bad = (after: Any) => judgeRewards({ ...hand, takes: {} }, 'm1-lead', ['m1-lead', 'm1-behind'], pot(0, 0), after, credited).filter((c: Any) => !c.ok).map((c: Any) => c.id);
  assert.deepEqual([bad(pot(4, 4)), bad(pot(4, 0)), bad(pot(4, 8))], [[], [`reward mg-hand ${ITEMS.potion} m1-behind`], [`reward mg-hand ${ITEMS.potion} m1-behind`]]);
  const { inFaction } = await lib();
  assert.equal(inFaction({ Blades: '0|0|false' }, 'blades'), true);
  assert.equal(inFaction({ Blades: '' }, 'blades'), false);
  assert.equal(inFaction({}, 'blades'), false);
});

test('s996 plan: each write beat plays a conversation whose INFO writes that stage and hands the writer that reward', opts, async () => {
  const { planMq, talkOf, TALK } = await lib();
  for (const p of planMq({ size: 5 })) {
    for (const s of p.script.filter((x: Any) => x.write)) {
      const t = talkOf(s.beat, s.write.quest);
      assert.ok(t, `${p.id} ${s.beat}: no conversation`);
      assert.deepEqual(t.writes, [s.write.quest, s.write.idx], `${p.id} ${s.beat}: the conversation writes ${t.writes}, the script ${s.write.quest} ${s.write.idx}`);
      const gets = Object.entries(s.gets ?? {}).sort();
      assert.deepEqual(gets, Object.entries(t.adds ?? {}).sort(), `${p.id} ${s.beat}: the step's rewards are the INFO's`);
      assert.equal(s.joins ?? null, t.joins ?? null, `${p.id} ${s.beat}: the faction the INFO joins`);
      assert.deepEqual(s.rep ?? null, t.rep ?? null, `${p.id} ${s.beat}: the reputation the INFO moves`);
    }
  }
  assert.ok(TALK.join.steps.length === 2);
});

test('s996 plan: the INFOs are Morrowind.esm\'s', existsSync(join(MWDATA, 'Morrowind.esm')) && existsSync(LIB) ? {} : { skip: 'no retail data (play/mwdata or MWDATA_DIR)' }, async () => {
  const { TALK, MQ_QUESTS, ITEMS } = await lib();
  const scan = await import('../tools/scan-quests.mjs' as string) as {
    loadOrderFrom(dir: string): string[];
    load(files: string[]): { dials: Map<string, { id: string; type: number; infos: Map<string, { id: string; index: number; isName?: boolean; actor?: string; result: string }> }> };
  };
  const db = scan.load(scan.loadOrderFrom(MWDATA));
  for (const [q, def] of Object.entries(MQ_QUESTS) as Array<[string, { stages: number[] }]>) {
    const dial = [...db.dials.values()].find((d) => d.type === 4 && d.id === q);
    assert.ok(dial, `no journal record ${q} in the retail data`);
    const have = [...new Set([...dial.infos.values()].filter((i) => !i.isName).map((i) => i.index))].sort((x, y) => x - y);
    assert.equal(have.join(' '), def.stages.join(' '), `${q}: the retail stages`);
  }
  const flat = (s: string) => s.replace(/[",]/g, ' ').replace(/\s+/g, ' ').toLowerCase();
  for (const [name, t] of Object.entries(TALK) as Array<[string, Any]>) {
    if (!t.info) continue;
    const dial = db.dials.get(t.topic);
    assert.ok(dial, `${name}: no topic "${t.topic}"`);
    const info = dial.infos.get(t.info);
    assert.ok(info, `${name}: no INFO ${t.info} under "${t.topic}"`);
    assert.equal(info.actor, t.npc, `${name}: INFO ${t.info} is spoken by ${info.actor}`);
    const res = flat(info.result);
    srcMatch(res, new RegExp(`journal ${t.writes[0]} ${t.writes[1]}( |$)`), `${name}: INFO ${t.info} does not write ${t.writes.join(' ')}: ${info.result}`);
    for (const [item, n] of Object.entries(t.adds ?? {})) srcMatch(res, new RegExp(`additem ${String(item).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ${n}( |$)`), `${name}: INFO ${t.info} does not add ${n} ${item}: ${info.result}`);
    if (t.joins) srcMatch(res, new RegExp(`pcjoinfaction ${t.joins}`), `${name}: INFO ${t.info} does not join ${t.joins}`);
    if (t.rep) srcMatch(res, new RegExp(`modpcfacrep ${t.rep.by} ${t.rep.faction}`), `${name}: INFO ${t.info} does not move ${t.rep.faction} by ${t.rep.by}`);
    for (const s of t.steps) if (s.expectInfo) assert.ok(db.dials.get(s.topic ?? t.topic)?.infos.has(s.expectInfo), `${name}: the step INFO ${s.expectInfo} is not under "${s.topic ?? t.topic}"`);
  }
  // Caius takes the package in the choice-1 INFO, before the join (the leader's pack loses it).
  const take = db.dials.get('report to caius cosades')!.infos.get(TALK.report.removedBefore.info)!;
  srcMatch(flat(take.result), new RegExp(`removeitem ${ITEMS.package} 1`));
});

test('s996 plan: Caius answers each catch-up as its beat clicks it (the first INFO whose filters hold)', existsSync(join(MWDATA, 'Morrowind.esm')) && existsSync(LIB) ? {} : { skip: 'no retail data (play/mwdata or MWDATA_DIR)' }, async () => {
  const { simulate, planMq, TALK, FIND, ANTABOLIS } = await lib();
  const { first } = await infoOrder(MWDATA);
  const sim = simulate(planMq({}));
  const journalAt = (party: string, label: string): Record<string, number> => { // the member's journal as the catch-up beat finds it
    const j: Record<string, number> = { ...planMq({}).find((p: Any) => p.id === party).members.find((m: Any) => m.label === label).journal };
    for (const s of sim.steps.filter((x: Any) => x.party === party)) {
      if (s.beat === 'catch-up') break;
      const r = s.rows.find((x: Any) => x.label === label);
      if (typeof r.stageAfter === 'number') j[s.quest] = r.stageAfter;
    }
    return j;
  };
  const asks = (t: Any, journal: Record<string, number>, member: Record<string, number>): Any[] => t.steps.map((s: Any) =>
    first(t.topic, { npc: t.npc, cell: "balmora, caius cosades' house", member, journal, disposition: 50, ...(s.choice ? { choice: s.choice } : {}) })?.id);
  const m2 = journalAt('m2', 'm2-behind'), m1 = journalAt('m1', 'm1-behind');
  assert.deepEqual([m2[FIND], m2[ANTABOLIS], m1[FIND], m1[ANTABOLIS]], [12, undefined, 18, undefined]);
  assert.deepEqual(asks(TALK.agree, m2, { 'mages guild': 0 }), TALK.agree.steps.map((s: Any) => s.expectInfo), 'm2-behind, who said No, is asked again and may say Yes');
  assert.deepEqual(asks(TALK.orders2, m1, { 'mages guild': 0, blades: 0 }), TALK.orders2.steps.map((s: Any) => s.expectInfo), 'm1-behind, credited 14 and 18, gets its own orders');
});

test('s996: skips without PLAYTEST_ON, retail world, its own ceiling, a handler for every beat; the id is unique', existsSync(SCENARIO) ? {} : { skip: 'wasm-build/ is not part of the server image' }, async () => {
  const src = readFileSync(SCENARIO, 'utf8');
  assert.ok(/if \(!CFG\.on\) \{ ctx\.log\('SKIP:/.test(src), 'the playtest skips unless PLAYTEST_ON=1');
  assert.ok(/^export const retailWorld = true;/m.test(src), 'retailWorld');
  assert.ok(/^export const managedPeer = true;/m.test(src), 'managedPeer');
  assert.ok(/^export const timeoutMs = CFG\.timeoutMin \* 60_000;/m.test(src), 'its own ceiling (S996_TIMEOUT_MIN)');
  assert.ok(/gpuModeVerdict\(process\.env\.SMOKE_GL\)/.test(src), 'it refuses a run without the GPU');
  assert.ok(/playtestRules\(\{ downed: false \}\)/.test(src), 'the shipped rules: downed off, as live');
  // playParty dispatches on the step's fields: every step of the plan must have one of them.
  for (const key of ["step.beat === 'setup'", "step.beat === 'party'", 'step.kill', 'step.relog', 'step.joinsLead', 'step.write', 'step.place']) {
    assert.ok(src.includes(key), `playParty handles ${key}`);
  }
  const { planMq } = await lib();
  for (const p of planMq({ size: 5 })) {
    for (const s of p.script) assert.ok(['setup', 'party'].includes(s.beat) || s.kill || s.relog || s.joinsLead || s.write || s.place, `${p.id} ${s.beat}: no handler`);
  }
  const ids = readdirSync(join(WB, 'mp-scenarios')).filter((f) => /^s996-/.test(f));
  assert.deepEqual(ids, ['s996-playtest-main-quest-parties.mjs'], 'the id s996 is unique');
  const journey = readFileSync(join(WB, 'mp-scenarios', 'JOURNEY.md'), 'utf8');
  assert.ok(/^\| s996 \| s996-playtest-main-quest-parties\.mjs \|/m.test(journey), 'JOURNEY.md documents it');
  const sh = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  assert.ok(/PLAYTEST_\[A-Z0-9_\]\+/.test(sh), 'run-harness.sh passes every PLAYTEST_* into the container');
  assert.ok(/S\[0-9\]\+_\[A-Z0-9_\]\+/.test(sh), 'and every S<id>_* (S996_SIZE, S996_TIMEOUT_MIN)');
});

test('s996 plan: the shared report names s996, shows every quest of a party and its role texts', opts, async () => {
  const { planMq, ROLE_TEXT } = await lib();
  const { reportHtml, verdict } = await pt();
  const layout = planMq({ parties: 1, size: 3 }).map((p: Any) => ({ ...p, members: p.members.map((m: Any) => ({ ...m, text: ROLE_TEXT[m.role] })) }));
  const report = {
    scenario: 's996', title: 's996 agent playtest', runId: 'r1', layout, config: { parties: 1, size: 3 }, rules: 'partyCredit = "adjacent"',
    renderers: {}, gpu: { ok: true, why: 'angle-gpu' }, checks: [{ id: 'credit a1_1_findspymaster@14 m1-behind', ok: true, why: 'gap' }], blocks: [], anomalies: [], soft: [],
    beats: [{ party: 'm1', beat: 'report', ok: true, ms: 1000, members: { 'm1-behind': { shot: 'm1-behind-report.png', cell: "balmora, caius cosades' house", gold: 90,
      journal: { A1_1_FindSpymaster: 1, MG_BCShrooms: 10 }, factions: ['mages guild'] } } }],
  };
  assert.equal(verdict(report).pass, true);
  const html = reportHtml(report);
  assert.ok(html.includes('<title>s996 playtest</title>'), 'its own title');
  assert.ok(html.includes('a1_1_findspymaster 1 · a1_2_antabolisinformant - · mg_bcshrooms 10'), 'every quest of the party on the contact sheet');
  assert.ok(html.includes('mages guild'), 'the member\'s factions');
  assert.ok(html.includes('behind on both lines'), 'the role text');
});
