// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-159: the pure half of s995 (the agent-run playtest), wasm-build/playtest.mjs, without a
// browser. The party layout and knobs; the credit rules it restates REPLAYED THROUGH THE SERVER'S
// OWN Quests + HelperRewards (creditserver.ts: every table-backed field server.ts wires), and with the
// retail data over every quest and every stage a member can stand at, so a rule changed on the server
// without playtest.mjs changing fails here in a second instead of reading as a playtest finding two
// hours into a run; the kill, revive and fare rules; the GPU guard; the log classification; the
// verdict and the report.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PARTY_CREDIT_AFK_MS } from '../src/core/quests';
import { HELPER_GOLD, MENTOR_BONUS_GOLD, HELPER_DAILY_CAP, REVIVE_GOLD, REVIVE_CREDIT_MS } from '../src/core/helperrewards';
import { MENTOR_MIN_LEVEL, NOVICE_MAX_LEVEL } from '../src/core/chat';
import { cellsVisible as serverCellsVisible } from '../src/core/movement';
import { buildEffectTables } from '../src/phase/effectcheck';
import { creditServer, tableCtx } from './creditserver';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const LIB = join(WB, 'playtest.mjs');
const SCENARIO = join(WB, 'mp-scenarios', 's995-agent-playtest.mjs');
const opts = existsSync(LIB) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const MWDATA = process.env.MWDATA_DIR ?? process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(pathToFileURL(LIB).href);

test('playtest: the numbers it restates are the server\'s', opts, async () => {
  const { RULES } = await lib();
  assert.deepEqual(RULES, {
    HELPER_GOLD, MENTOR_BONUS_GOLD, HELPER_DAILY_CAP, REVIVE_GOLD, REVIVE_CREDIT_MS, MENTOR_MIN_LEVEL, NOVICE_MAX_LEVEL, PARTY_CREDIT_AFK_MS,
  });
  const { cellsVisible } = await lib();
  for (const [a, b] of [['-2,-9', '-2,-9'], ['-2,-9', '-1,-8'], ['-2,-9', '-2,-7'], ['-3,-3', '-3,-2'], ['balmora, guild of mages', 'balmora, guild of mages'],
    ['balmora, guild of mages', 'balmora, guild of fighters'], ['-3,-2', 'balmora, guild of mages'], ['-2,-9', '-4,-9']]) {
    assert.equal(cellsVisible(a, b), serverCellsVisible(a, b), `cellsVisible(${a}, ${b})`);
  }
});

test('playtest: the default layout has every role of the ticket, and the knobs clamp', opts, async () => {
  const { planParties, readConfig, playtestRules } = await lib();
  const cfg = readConfig({});
  assert.deepEqual({ on: cfg.on, parties: cfg.parties, size: cfg.size, sequential: cfg.sequential, downed: cfg.downed, timeoutMin: cfg.timeoutMin },
    { on: false, parties: 2, size: 3, sequential: false, downed: true, timeoutMin: 180 });
  assert.equal(readConfig({ PLAYTEST_ON: '1' }).on, true);
  assert.equal(readConfig({ PLAYTEST_ON: 'yes' }).on, false, 'only PLAYTEST_ON=1 runs it');
  assert.deepEqual([readConfig({ PLAYTEST_PARTIES: '9' }).parties, readConfig({ PLAYTEST_SIZE: '1' }).size, readConfig({ PLAYTEST_SIZE: '4' }).size], [2, 2, 4]);
  assert.equal(readConfig({ PLAYTEST_SEQUENTIAL: '1' }).sequential, true);
  assert.equal(readConfig({ PLAYTEST_DOWNED: '0' }).downed, false);

  const plan = planParties(cfg);
  assert.deepEqual(plan.map((p: Any) => p.members.map((m: Any) => m.label)), [['p1-lead', 'p1-ahead', 'p1-behind'], ['p2-lead', 'p2-outside', 'p2-fresh']]);
  const roles = new Set(plan.flatMap((p: Any) => p.members.map((m: Any) => m.role)));
  for (const r of ['ahead', 'behind', 'fresh', 'outside']) assert.ok(roles.has(r), `the default run has no ${r} member`);
  const p1 = plan[0], p2 = plan[1];
  assert.deepEqual(p1.members.map((m: Any) => [m.inFaction, m.stage ?? null]), [[false, null], [true, 105], [true, 10]]);
  assert.deepEqual(p2.members.map((m: Any) => [m.inFaction, m.stage ?? null]), [[false, null], [false, null], [true, null]]);
  assert.deepEqual(p1.jobs, { tradeWith: 'p1-ahead', downed: 'p1-ahead', striker: 'p1-behind', reviver: 'p1-lead', relog: 'p1-behind' });
  assert.equal(planParties({ parties: 1, size: 4 })[0].members.map((m: Any) => m.role).join(','), 'lead,ahead,behind,fresh');
  assert.equal(planParties({ parties: 2, size: 2 })[1].jobs.striker, 'p2-lead', 'a party of two: the leader strikes and revives');
  assert.equal(new Set(planParties({ parties: 2, size: 5 }).flatMap((p: Any) => p.members.map((m: Any) => m.label))).size, 10, 'labels are unique');

  srcMatch(playtestRules(cfg), /partyCredit = "adjacent"/);
  srcMatch(playtestRules(cfg), /downed = true/);
  srcNoMatch(playtestRules({ ...cfg, downed: false }), /downed/);
});

// ---------------------------------------------------------------- the credit rules, replayed
/** The two contracts and s198's ms_lookout, as rows of phase-quests.json. */
const rowsOf = async (): Promise<Any> => ({ ...(await lib()).QUESTS, ms_lookout: { stages: [10, 20, 30, 40, 100] } });
type World = ReturnType<typeof creditServer>;
const world = async (labels: string[], levels: Record<string, number> = {}): Promise<World> => creditServer(labels, buildEffectTables({ stages: {} }, await rowsOf()), { levels });

/** The playtest's expectation for one write, from the same world's state, judged against it. */
async function sameAsServer(w: World, ledger: Any, writer: string, q: string, idx: number, labels: string[], tag: string, levels: Record<string, number> = {}) {
  const { expectWrite, judgeWrite } = await lib();
  const members = labels.map((l) => ({ label: l, cell: w.by(l).cellKey, stage: w.stageOf(l, q), factions: w.factionsOf(l), level: levels[l] ?? 1, inWorld: (w.by(l) as Any).inWorld !== false,
    present: Date.now() - Number((w.by(l) as Any).lastInputAt) <= PARTY_CREDIT_AFK_MS }));
  const rows = expectWrite({ quest: q, idx, row: (await rowsOf())[q], writer: members.find((m) => m.label === writer), members, ledger });
  const observed = w.write(writer, q, idx);
  const checks = judgeWrite(q, idx, rows, observed);
  for (const c of checks) assert.ok(c.ok, `${tag}: ${c.id}: ${c.why}`);
  for (const r of rows.filter((x: Any) => x.label !== writer)) {
    assert.deepEqual([observed[r.label]!.items, observed[r.label]!.rep], [r.gives?.items ?? {}, r.gives?.rep ?? {}], `${tag} ${r.label}: the items and the reputation the credit brings`);
  }
  return rows;
}

test('playtest: p1\'s Fighters Guild run (lead from 0, ahead at 105, behind at 10, fresh) is what the server credits', opts, async () => {
  const { createLedger } = await lib();
  const L = ['p1-lead', 'p1-ahead', 'p1-behind', 'p1-fresh'];
  const w = await world(L);
  w.setJournal('p1-ahead', 'fg_rathunt', 105);
  w.setJournal('p1-behind', 'fg_rathunt', 10);
  for (const l of L) w.join(l, 'fighters guild');
  const ledger = createLedger();
  const kinds: string[][] = [];
  for (const idx of [10, 50, 100, 105]) kinds.push((await sameAsServer(w, ledger, 'p1-lead', 'fg_rathunt', idx, L, `fg ${idx}`)).map((r: Any) => r.kind));
  assert.deepEqual(kinds, [
    ['writer', 'helper', 'helper', 'helper'], // the take: behind is AT 10, so a helper
    ['writer', 'helper', 'credit', 'helper'], // 50: behind at the stage right before
    ['writer', 'helper', 'credit', 'helper'],
    ['writer', 'helper', 'credit', 'helper'],
  ]);
  assert.equal(w.stageOf('p1-behind', 'fg_rathunt'), 105, 'behind followed the party to 105, one stage at a time');
  assert.equal(w.stageOf('p1-fresh', 'fg_rathunt'), undefined, 'helper gold never writes a journal');
  assert.equal(w.gold['p1-ahead'], 4 * HELPER_GOLD);
  // fresh takes it afterwards (the not-blocked beat): the others are at/past 10, so helpers.
  const after = await sameAsServer(w, ledger, 'p1-fresh', 'fg_rathunt', 10, L, 'fresh takes');
  assert.deepEqual(after.map((r: Any) => r.kind), ['writer', 'helper', 'helper', 'helper'], 'everyone else is at or past 10');
  assert.equal(w.stageOf('p1-fresh', 'fg_rathunt'), 10);
});

test('playtest: a member with a gap, one in another cell, one away from the keyboard, and a repeat stage', opts, async () => {
  const { createLedger } = await lib();
  const L = ['a', 'gap', 'far', 'afk', 'next'];
  const w = await world(L);
  w.setJournal('gap', 'fg_rathunt', 10);
  w.setJournal('far', 'fg_rathunt', 50);
  w.setJournal('afk', 'fg_rathunt', 50);
  w.setJournal('next', 'fg_rathunt', 50);
  w.setJournal('a', 'fg_rathunt', 50);
  (w.by('far') as Any).cellKey = "balmora, drarayne thelas' storage";
  (w.by('afk') as Any).lastInputAt = Date.now() - PARTY_CREDIT_AFK_MS - 60_000;
  const ledger = createLedger();
  const rows = await sameAsServer(w, ledger, 'a', 'fg_rathunt', 100, L, 'gap/far/afk');
  assert.deepEqual(rows.map((r: Any) => r.kind), ['writer', 'gap', 'absent', 'absent', 'credit']);
  assert.equal(rows[1].gold, HELPER_GOLD, 'a gap is paid as a helper');
  assert.equal(rows[1].told, true, 'and told to catch up');
  // The same stage again (an echo, a second client report): nothing more for anyone.
  w.setJournal('a', 'fg_rathunt', 50);
  const again = await sameAsServer(w, ledger, 'a', 'fg_rathunt', 100, L, 'repeat');
  assert.deepEqual([again[1].kind, again[1].gold], ['gap', 0], 'the gap member is not paid twice for one stage');
  assert.deepEqual([again[4].kind, again[4].gold], ['helper', HELPER_GOLD], 'the member credited to 100 is now at it: a helper');
});

test('playtest: a stage the quest does not have is credited to nobody; mentors and the daily cap', opts, async () => {
  const { createLedger, expectWrite } = await lib();
  const L = ['a', 'b'];
  const w = await world(L, { b: 12 });
  const ledger = createLedger();
  const unreal = await sameAsServer(w, ledger, 'a', 'ms_lookout', 50, L, 'unreal');
  assert.equal(unreal[1].kind, 'unreal');
  const w2 = await world(L, { b: 12 });
  const mentor = await sameAsServer(w2, createLedger(), 'a', 'ms_lookout', 10, L, 'mentor', { b: 12 });
  assert.deepEqual([mentor[1].kind, mentor[1].gold], ['helper-mentor', HELPER_GOLD + MENTOR_BONUS_GOLD], 'a level 12 helping a level 1');
  // The cap, on the pure side: 15 stages at 40 is 600; the 16th pays nothing.
  const cap = createLedger();
  let paid = 0;
  for (let i = 1; i <= 16; i++) {
    const r = expectWrite({ quest: 'x', idx: i, row: {}, writer: { label: 'w', cell: 'c' }, members: [{ label: 'w', cell: 'c' }, { label: 'h', cell: 'c' }], ledger: cap });
    paid += r[1].gold;
    if (i === 16) assert.equal(r[1].kind, 'helper-capped');
  }
  assert.equal(paid, HELPER_DAILY_CAP);
  const m = expectWrite({ quest: 'x', idx: 1, row: {}, writer: { label: 'w', cell: 'c', level: 1 }, members: [{ label: 'w', cell: 'c' }, { label: 'h', cell: 'c', level: 10 }], ledger: createLedger() });
  assert.deepEqual([m[1].kind, m[1].gold], ['helper-mentor', HELPER_GOLD + MENTOR_BONUS_GOLD]);
});

test('playtest: p2\'s Mages Guild run (outside, fresh; then both take it themselves)', opts, async () => {
  const { createLedger } = await lib();
  const L = ['p2-lead', 'p2-outside', 'p2-fresh'];
  const w = await world(L);
  const ledger = createLedger();
  for (const idx of [10, 100]) {
    const rows = await sameAsServer(w, ledger, 'p2-lead', 'mg_bcshrooms', idx, L, `mg ${idx}`);
    assert.deepEqual(rows.map((r: Any) => r.kind), ['writer', 'helper', 'helper']);
  }
  const o = await sameAsServer(w, ledger, 'p2-outside', 'mg_bcshrooms', 10, L, 'outside takes');
  assert.deepEqual(o.map((r: Any) => r.kind), ['writer', 'helper', 'helper'], 'the leader (at 100) and fresh (never on it) are helpers when outside takes it');
  const f = await sameAsServer(w, ledger, 'p2-fresh', 'mg_bcshrooms', 10, L, 'fresh takes');
  assert.deepEqual(f.map((r: Any) => r.kind), ['writer', 'helper', 'helper'], 'and when fresh takes it, the leader and outside (at 10) are helpers');
  assert.equal(w.stageOf('p2-outside', 'mg_bcshrooms'), 10);
  assert.equal(w.stageOf('p2-fresh', 'mg_bcshrooms'), 10);
});

test('playtest: in step with the writer is credited, really behind is a gap, the other answer is the member\'s own (471, 503, 094)', opts, async () => {
  const { creditRule, creditGives } = await lib();
  const row = { stages: [1, 2, 5, 12, 14, 18, 20, 22], branches: [18, 20, 22], unwritten: [20], choices: [[12, 14]], chains: { 18: [22], 20: [22] }, items: { 14: { a: 1, gold_001: 200 } }, standing: { 14: { join: ['blades'] }, 18: { rep: { blades: 5 } } } };
  const at = (have: number, idx: number, was?: number): string => { const r = creditRule(row, have, idx, was); return [r.kind, ...r.skipped].join(' '); };
  assert.equal(at(1, 14, 1), 'credit', 'stood where the writer stood: the optional talks between are skipped by neither');
  assert.equal(at(5, 14, 1), 'credit', 'past where the writer stood');
  assert.equal(at(1, 14, 5), 'gap 2 5 12', 'the writer had gone on');
  assert.equal(at(1, 14), 'gap 2 5 12', 'a writer who never had the quest proves nothing');
  assert.equal(at(12, 14, 1), 'own', 'the other answer of the same choice');
  assert.equal(at(12, 18, 14), 'gap 14');
  assert.equal(at(18, 22, 18), 'credit', 'an ending that goes on; nothing in the game writes 20');
  assert.equal(at(18, 20, 18), 'own', 'one ending is never turned into another');
  assert.deepEqual(creditGives(row, 14, []), { items: { a: 1 }, join: ['blades'], rep: {} }, 'never gold');
  assert.deepEqual([creditGives(row, 14, ['blades']).join, creditGives(row, 18, []).rep, creditGives(row, 18, ['blades']).rep], [[], { blades: 5 }, { blades: 5 }], 'reputation for a member or not (finding 1801)');
});

test('playtest: the test server wires every quest-table field of server.ts\'s Quests', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'src', 'server.ts'), 'utf8').split('\n');
  const from = src.findIndex((l) => /new Quests\(\{/.test(l)), end = src.findIndex((l, i) => i > from && /^ {2}\}\);/.test(l));
  assert.ok(from > 0 && end > from, 'server.ts builds its Quests');
  const used = new Set<string>();
  let field = '';
  for (const l of src.slice(from + 1, end)) {
    field = /^ {4}(\w+)[:(,]/.exec(l)?.[1] ?? field;
    if (l.includes('contentTable.effectTables')) used.add(field);
  }
  // Not party credit: the refs a stage enables in the world, and whom its lines sent away (1560).
  for (const f of ['stageReached', 'scriptsStarted', 'journalJoined', 'stepsCaughtUp']) used.delete(f);
  assert.ok(used.has('choiceBetween') && used.has('unwrittenStage') && used.size >= 20, `the fields read off server.ts: ${[...used].join(' ')}`);
  const wired = new Set(Object.keys(tableCtx(buildEffectTables({ stages: {} }, {}))));
  assert.deepEqual([...used].filter((f) => !wired.has(f)), [], 'add these to creditserver.ts tableCtx, and their rule to playtest.mjs creditRule');
});

// ---------------------------------------------------------------- the retail quests
const ESMS = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MWDATA, f));
const retail = existsSync(LIB) && ESMS.every((f) => existsSync(f)) ? {} : { skip: 'no retail data (play/mwdata or MWDATA_DIR)' };
let scanned: Promise<Any> | undefined;
const tablesOf = (): Promise<Any> => (scanned ??= import('../tools/scan-quests.mjs' as string).then((m: Any) => { const t = m.scan(ESMS); return { quests: t.quests, tables: buildEffectTables(t.refEffects, t.quests) }; }));
/** What a write of `idx` by A (at `was`) did to B (at `have`), as the kind the model names. */
const kindOf = (w: World, q: string, was: number | undefined, have: number, idx: number): { kind: string; seen: Any } => {
  w.setJournal('A', q, was); w.setJournal('B', q, have);
  const seen = w.write('A', q, idx).B!;
  return { kind: seen.stage === idx ? 'credit' : seen.told ? 'gap' : 'own', seen };
};
/** `fn` with the server's log lines kept off stdout (one per write). */
const quiet = <T>(fn: () => T): T => { const write = process.stdout.write; process.stdout.write = (() => true) as never; try { return fn(); } finally { process.stdout.write = write; } };

test('playtest: the restated rule is the server\'s for every quest and every stage a member and the writer can stand at', retail, async () => {
  const { creditRule, creditGives } = await lib();
  const { quests, tables } = await tablesOf();
  const bad: string[] = [], kinds: Record<string, number> = {};
  let n = 0;
  quiet(() => {
    for (const [q, row] of Object.entries(quests) as Array<[string, Any]>) {
      for (const idx of row.stages) for (const have of row.stages.filter((s: number) => s < idx)) for (const was of [undefined, ...row.stages.filter((s: number) => s < idx)]) {
        const w = creditServer(['A', 'B'], tables);
        const want = creditRule({ ...row, stages: tables.questStages.get(q) }, have, idx, was, {}, q), { kind, seen } = kindOf(w, q, was, have, idx);
        const gives = want.kind === 'credit' ? creditGives(row, idx, []) : { items: {}, join: [], rep: {} };
        n++; kinds[want.kind] = (kinds[want.kind] ?? 0) + 1;
        if (kind !== want.kind) bad.push(`${q} B ${have}, A ${was ?? '-'} -> ${idx}: the server ${kind}, the model ${want.kind}`);
        else if (JSON.stringify([seen.items, [...seen.factions]]) !== JSON.stringify([gives.items, [...gives.join].sort()])) bad.push(`${q} ${idx}: gives ${JSON.stringify([seen.items, seen.factions])}, the model ${JSON.stringify([gives.items, gives.join])}`);
      }
    }
  });
  assert.equal(bad.length, 0, `${bad.length} of ${n}: ${bad.slice(0, 6).join('; ')}`);
  assert.ok(n > 10_000 && kinds.credit! > 0 && kinds.gap! > 0 && kinds.own! > 0, `${n} writes judged: ${JSON.stringify(kinds)}`);
});

test('playtest: every party scenario expects the credit the server gives', retail, async () => {
  const { tables } = await tablesOf();
  // scenario, quest, where A stood (null: never on it), where B stands, what A writes, what the scenario waits for.
  const rows: Array<[string, string, number | null, number, number, string]> = [
    ['s198', 'ms_lookout', 20, 30, 40, 'credit'], ['s406', 'ms_lookout', 30, 10, 40, 'gap'], ['s406', 'ms_lookout', 40, 40, 100, 'credit'],
    ['s437', 'ms_lookout', 10, 10, 20, 'credit'], ['s437', 'fg_rathunt', 50, 10, 100, 'gap'],
    ['s1162', 'mt_writsaren', 10, 10, 80, 'credit'], ['s1162', 'mt_writsaren', 10, 10, 90, 'credit'],
    ['s1421', 'mt_writsaren', 80, 10, 100, 'gap'], ['s1421', 'mt_writsaren', 90, 10, 110, 'gap'],
    ['s1702', 'tr_sothasil', 20, 20, 50, 'credit'], ['s1941', 'tr_sothasil', 50, 50, 70, 'credit'],
    ['s1747', 'bm_stones', 50, 50, 60, 'credit'], ['s1747', 'bm_water', 70, 70, 100, 'credit'], ['s1749', 'tr_killgoblins', 10, 10, 20, 'credit'],
  ];
  const bad = quiet(() => rows.map(([s, q, was, have, idx, want]) => {
    assert.ok(tables.questStages.get(q)?.includes(idx), `${s}: ${q} has no stage ${idx}`);
    const { kind } = kindOf(creditServer(['A', 'B'], tables), q, was ?? undefined, have, idx);
    return kind === want ? '' : `${s} ${q} B ${have}, A ${was ?? '-'} -> ${idx}: the server ${kind}, the scenario waits for ${want}`;
  }).filter(Boolean));
  assert.equal(bad.length, 0, bad.join('; '));
});

test('playtest: the fallback rows of s995 and s996 are the scanner\'s, field by field', retail, async () => {
  const { QUESTS, CREDIT_FIELDS, questRows } = await lib();
  const { MQ_QUESTS } = await import(pathToFileURL(join(WB, 'playtest-mq.mjs')).href) as Any;
  const { quests } = await tablesOf();
  assert.deepEqual([...questRows(QUESTS, quests).notes, ...questRows(MQ_QUESTS, quests).notes], []);
  assert.deepEqual(questRows(QUESTS, null).rows.fg_rathunt, QUESTS.fg_rathunt, 'no tables: the restatement');
  const live = questRows(QUESTS, { ...quests, fg_rathunt: { ...quests.fg_rathunt, stages: [10, 60], chains: undefined } });
  assert.deepEqual([live.rows.fg_rathunt.stages, live.rows.fg_rathunt.chains, live.notes.length], [[10, 60], undefined, 2], 'the tables win, and it is said');
  assert.ok(CREDIT_FIELDS.includes('clock') && !Object.keys(QUESTS).concat(Object.keys(MQ_QUESTS)).some((q) => quests[q].clock || quests[q].unlisted), 'no playtest quest has what the model leaves out: a day timer\'s stage (468), an unlisted one');
});

// ---------------------------------------------------------------- kills, revives, fares
test('playtest: kill credit, revive gold and fares', opts, async () => {
  const { expectKill, judgeKill, expectRevive, createLedger, judgeFares } = await lib();
  const rows = expectKill({ killer: 'a', killCell: '-2,-7', party: ['a', 'b', 'c'], clients: [
    { label: 'a', cell: '-2,-7' }, { label: 'b', cell: '-1,-7' }, { label: 'c', cell: '-2,-9' }, { label: 'x', cell: '-2,-7' }, { label: 'y', cell: 'balmora, guild of mages' }] });
  assert.deepEqual(rows.map((r: Any) => r.delta), [1, 1, 0, null, 0]);
  const checks = judgeKill('mudcrab', rows, { a: 1, b: 0, c: 0, x: 1, y: 0 });
  assert.deepEqual(checks.map((c: Any) => [c.label, c.ok]), [['a', true], ['b', false], ['c', true], ['y', true]], 'x (outside the party, beside it) is not judged');
  const ledger = createLedger();
  const t = 1_000_000;
  assert.equal(expectRevive(ledger, 'r', 'v', t), REVIVE_GOLD);
  assert.equal(expectRevive(ledger, 'r', 'v', t + REVIVE_CREDIT_MS - 1), 0, 'once per pair per 10 min');
  assert.equal(expectRevive(ledger, 'r', 'w', t + 1), REVIVE_GOLD, 'another rescued player is another pair');
  assert.equal(expectRevive(ledger, 'r', 'v', t + REVIVE_CREDIT_MS + 1), REVIVE_GOLD);
  assert.deepEqual(judgeFares(12, { a: 12, b: 0 }).map((c: Any) => c.ok), [true, false]);
});

// OT3-159 (2026-11-28 run): p2's fight took the first net id every member's relay named -- a
// mudcrab a cell away, with no row in the leader's own-cell probe -- and swung at nothing for 240 s
// (0 swings) while a kwama forager of -2,-7 bit the leader; hitn: then killed six mudcrabs of the
// next cells and the probe never showed one dead. The mark is a creature of the leader's probe.
test('playtest: the wild fight\'s mark stands in the leader\'s own cell (the probe), not a relay neighbour', opts, async () => {
  const { pickWildMark } = await lib();
  const me = { x: -12500, y: -53100 };
  // The run's shape: net 5 a mudcrab (a neighbour cell), net 7 the forager (here), a slaughterfish here.
  const nets = { 5: 'mudcrab', 7: 'kwama forager', 9: 'slaughterfish_small', 11: 'scrib' };
  const probe = {
    'kwama forager': { id: '@0xa7', x: -12400, y: -53000, hp: 20, n: 1 },
    slaughterfish_small: { id: '@0xb1', x: -12450, y: -53050, hp: 5, n: 1 },
    scrib: { id: '@0xc0', x: -12000, y: -52000, hp: 10, n: 2 },
  };
  const m = pickWildMark([nets, nets, nets], probe, me);
  assert.equal(m?.rec, 'kwama forager', 'never the relay\'s first agreed net id (a mudcrab with no probe row)');
  assert.equal(m.id, '@0xa7', 'the body pinned');
  // Every member must name it; a dead row is no mark; nothing in the probe = null (the beat waits).
  assert.equal(pickWildMark([nets, { 5: 'mudcrab', 11: 'scrib' }, nets], probe, me)?.rec, 'scrib', 'a record one member\'s relay lacks is skipped');
  assert.equal(pickWildMark([nets], { ...probe, 'kwama forager': { ...probe['kwama forager'], dead: true } }, me)?.rec, 'scrib');
  assert.equal(pickWildMark([nets], { slaughterfish_small: probe.slaughterfish_small }, me), null, 'a slaughterfish is never the mark');
  assert.equal(pickWildMark([nets, nets], {}, me), null);
});

// ---------------------------------------------------------------- the rats and the revive (833e1eaf)
const REALFIGHT = join(WB, 'mp-scenarios', '_realfight.mjs');
const rf = async (): Promise<Any> => import(pathToFileURL(REALFIGHT).href);

test('playtest: the third rat is aimed at alive while the probe row is the second one\'s corpse', opts, async () => {
  const { livingFromTap, tapKeyOf } = await rf();
  const now = 1_000_000;
  const SPAWNS = [{ x: 123, y: -170, z: 73 }, { x: 245, y: -119, z: 73 }];
  // The run's shape: rat 2 (0x1074924) died at the leader's feet and stays the nearest body, so the
  // probe row is its corpse; rat 3 (0x1074925) bites the leader from beside, 150 u off its placement.
  const leader = { x: 110, y: -60 };
  const corpseRow = { id: '0x1074924', x: 118, y: -75, z: 70, dead: true, n: 2 };
  assert.equal(tapKeyOf(corpseRow), '1:477476', 'the page\'s tapKey');
  assert.equal(tapKeyOf({ id: '@0x99' }), null);
  assert.equal(tapKeyOf({ id: '0x1', net: 7 }), 'n7');
  const last = {
    '1:477476': { t: now - 50, x: 118, y: -75, z: 70 }, // the corpse: the holder streams the dead too
    '1:477477': { t: now - 80, x: 100, y: -48, z: 70 }, // rat 3, alive, 16 u from the leader
    '1:477475': { t: now - 9_000, x: 700, y: 0, z: 27 }, // rat 1's, stale (the house)
    '1:999999': { t: now - 40, x: 4_000, y: 4_000, z: 0 }, // far from every placement
  };
  const live = livingFromTap(last, { now, corpses: [tapKeyOf(corpseRow)], homes: SPAWNS, me: leader });
  assert.equal(live?.key, '1:477477');
  assert.ok(Math.hypot(live.x - leader.x, live.y - leader.y) < 20, 'the rat that bites, not a placement');
  // What the beat aimed at before: the placement farthest from the corpse, 100+ u from the rat.
  const old = SPAWNS.reduce((b, p) => (Math.hypot(p.x - corpseRow.x, p.y - corpseRow.y) > Math.hypot(b.x - corpseRow.x, b.y - corpseRow.y) ? p : b));
  assert.ok(Math.hypot(old.x - 100, old.y + 48) > 100, 'the old aim was nowhere near it');
  // Nothing living = null (the beat falls back to a placement and says so).
  assert.equal(livingFromTap({ '1:477476': last['1:477476'] }, { now, corpses: ['1:477476'], homes: SPAWNS, me: leader }), null);
  assert.equal(livingFromTap({}, { now, homes: SPAWNS }), null);
});

test('playtest: a client read that never answers (a tab closed for a relog) is left out in time, not waited on', opts, async () => {
  const { readEach } = await lib();
  const t0 = Date.now();
  const r = await readEach(['p1-lead', 'p2-fresh', 'p2-lead', 'p1-ahead'], (label: string) => {
    if (label === 'p2-fresh') return new Promise(() => { /* the closed tab: no answer, ever */ });
    if (label === 'p1-ahead') throw new Error('eval failed');
    return Promise.resolve(label === 'p1-lead' ? 2 : 0);
  }, 150);
  assert.ok(Date.now() - t0 < 1_000, `answered in ${Date.now() - t0} ms (the harness's own cap is 300 s)`);
  assert.deepEqual(r.got, { 'p1-lead': 2, 'p2-lead': 0 });
  assert.deepEqual(r.missed.sort(), ['p1-ahead', 'p2-fresh']);
  assert.deepEqual((await readEach([], () => 1, 10)), { got: {}, missed: [] });
});

test('playtest: the s995 kill judges and the relog leave a closed tab out; a beat after a failure regroups', opts, async () => {
  const src = readFileSync(SCENARIO, 'utf8');
  srcNoMatch(src, /for \(const label of all\) (before|observed)\[label\] = await settledTallyOf/, 'no sequential uncapped tally read of every client');
  srcMatch(src, /S\.away\.add\(label\);[^\n]*\n\s*const c2 = await relogFresh/, 'the relogging tab is marked away before it closes');
  srcMatch(src, /S\.away\.delete\(label\)/);
  for (const b of ['tradeBeat', 'downedBeat', 'relogBeat']) {
    const body = src.slice(src.indexOf(`async function ${b}(`), src.indexOf(`async function ${b}(`) + 600);
    srcMatch(body, /await regroup\(S, P, '/, `${b} regroups after a failed beat`);
  }
  srcMatch(src, /P\.dirty = name;/, 'a beat that ran and failed marks the party for a regroup');
  srcMatch(src, /livingFromTap\(v\.last/, 'the rat fight aims at the tap\'s living rat while the probe row is a corpse');
});

test('playtest: the duel\'s down is a down, not a straight respawn (downs in the window)', opts, async () => {
  const { downsWait } = await lib();
  const min = 60_000, now = 100 * min;
  // The run: p1-ahead down at -7:20, -4:06, -0:46 before the duel; the oldest is out of 5 min.
  assert.equal(downsWait([now - 7.3 * min, now - 4.1 * min, now - 0.8 * min], now), 0);
  // Three inside the window: wait until the oldest leaves it.
  assert.equal(downsWait([now - 4 * min, now - 2 * min, now - 1 * min], now), 1 * min);
  assert.equal(downsWait([now - 4.5 * min, now - 4 * min, now - 2 * min, now - 1 * min], now), 1 * min, 'four: until two have left');
  assert.equal(downsWait([], now), 0);
});

// OT3-159, playtest 5 on 644b6c49: the third rat downed p1-behind (downed.down #4 16:01:58, bleed
// 180 s), the rats beat passed with its reading saying downed: true, and only a failed beat made the
// next beat regroup -- so the downed beat's duel had p1-behind as a downed striker: the server
// dropped its blow ("combat.dropped ... attacker is downed") and p1-ahead was never downed.
test('playtest: a down left by a beat that passed regroups the next beat, and the duel never starts with a member down', opts, async () => {
  const { leftDown, regroupWhy } = await lib();
  const rats = { 'p1-lead': { downed: false }, 'p1-ahead': { downed: false }, 'p1-behind': { downed: true } };
  assert.deepEqual(leftDown(rats), ['p1-behind']);
  assert.deepEqual(leftDown({ 'p1-lead': { error: 'eval failed' }, 'p1-ahead': { downed: false } }), [], 'an unread member is not called down');
  assert.deepEqual(leftDown(undefined), []);
  // The old regroup returned unless a beat had FAILED: with the rats beat passed, no wait.
  assert.equal(regroupWhy(null, []), null, 'nothing failed and nobody down: no regroup');
  srcMatch(regroupWhy(null, ['p1-behind']), /p1-behind is down/, 'a member down after a passed beat regroups');
  assert.equal(regroupWhy('rats', []), 'after the failed rats beat');
  srcMatch(regroupWhy('rats', ['p1-ahead', 'p1-behind']), /^after the failed rats beat \(p1-ahead, p1-behind are down\)$/);

  const src = readFileSync(SCENARIO, 'utf8');
  const body = (name: string) => src.slice(src.indexOf(`async function ${name}(`), src.indexOf('\n}\n', src.indexOf(`async function ${name}(`)));
  const rg = body('regroup');
  srcNoMatch(rg, /if \(!P\.dirty\) return;/, 'regroup does not stop at "no beat failed"');
  srcMatch(rg, /regroupWhy\(P\.dirty, down\)/, 'regroup asks who is down now');
  const db = body('downedBeat');
  assert.ok(db.indexOf('downNow(S, P)') > 0 && db.indexOf('downNow(S, P)') < db.indexOf('await duel('), 'the downed beat checks for a member down before the duel');
  srcMatch(src, /const down = leftDown\(members\);\n\s*if \(ok && down\.length\) S\.soft\(P, name, 'down'/, 'a beat that passed with a member down says so');
});

test('playtest: the duel blow\'s server lines come before the client log tail (the block keeps 14 lines)', existsSync(join(WB, 'mp-scenarios', '_downed.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' }, async () => {
  const { blowMessage } = await import(pathToFileURL(join(WB, 'mp-scenarios', '_downed.mjs')).href) as { blowMessage: (m: string, l: string[]) => string };
  const tail = Array.from({ length: 11 }, (_, i) => `[log] [16:02:1${i % 10}.000 I] client line ${i}`);
  const msg = ['[p1-ahead-x] timeout (60000ms) waiting for: A is DOWNED (overlay state), not respawned', '--- last logs ---', ...tail].join('\n');
  const drop = '{"ts":"2026-11-28T16:02:36.654Z","level":"warn","event":"combat.dropped","from":"p1-behind-mx0leool","name":"CombatHit","why":"attacker is downed"}';
  const out = blowMessage(msg, [drop]).split('\n');
  assert.equal(out[0], '[p1-ahead-x] timeout (60000ms) waiting for: A is DOWNED (overlay state), not respawned');
  assert.ok(out.slice(0, 14).includes(drop), 'the drop is inside the first 14 lines the block keeps');
  assert.ok(out.includes('[log] [16:02:10.000 I] client line 10'), 'the client tail is kept after it');
  srcMatch(blowMessage('timeout', []), /no hit line, veto, drop or down/);
});

// ---------------------------------------------------------------- the GPU guard
test('playtest: a software or unknown renderer fails; the Arc through ANGLE passes', opts, async () => {
  const { rendererVerdict, gpuModeVerdict } = await lib();
  assert.equal(rendererVerdict('ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)').ok, true);
  for (const bad of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)',
    'Google SwiftShader', 'Microsoft Basic Render Driver', 'Mesa softpipe', '', '   ']) assert.equal(rendererVerdict(bad).ok, false, `"${bad}" passed as a GPU`);
  assert.equal(gpuModeVerdict('angle-gpu').ok, true);
  for (const m of [undefined, '', 'angle-swiftshader', 'swiftshader', 'webgpu-swiftshader']) assert.equal(gpuModeVerdict(m).ok, false, `SMOKE_GL=${m}`);
});

// ---------------------------------------------------------------- the log lines
test('playtest: server lines: kicks and refusals are hard, the expected ones and rubber bands are not', opts, async () => {
  const { classifyServer, classifyClient, terrainVerdict, sceneVerdict, namesIn } = await lib();
  const k = (e: Any) => { const r = classifyServer(e); return r ? `${r.cls}:${r.hard ? 'hard' : 'soft'}` : null; };
  assert.equal(k({ level: 'info', event: 'conn.disconnect', code: 'KICKED', detail: 'x' }), 'kick:hard');
  assert.equal(k({ level: 'info', event: 'conn.afk_kick' }), 'kick:hard');
  assert.equal(k({ level: 'info', event: 'conn.disconnect', code: 'SUPERSEDED' }), 'expected:soft', 'a relog supersedes the old socket');
  // OT3-159 (2026-11-28 run): a relog on a fresh browser climbs the harness's password ladder,
  // register (refused: the account exists) then login. Not a kick; any other AUTH_FAILED is.
  assert.equal(k({ level: 'info', event: 'conn.disconnect', ip: '127.0.0.1', code: 'AUTH_FAILED', detail: 'account already exists' }), 'expected:soft');
  assert.equal(k({ level: 'warn', event: 'conn.auth_failed', ip: '127.0.0.1', op: 'register', result: 'AUTH_FAILED', detail: 'account already exists' }), 'expected:soft');
  assert.equal(k({ level: 'info', event: 'conn.disconnect', code: 'AUTH_FAILED', detail: 'unknown account or wrong password' }), 'kick:hard');
  assert.equal(k({ level: 'info', event: 'conn.disconnect', code: 'AUTH_FAILED', detail: 'account already exists, and more' }), 'kick:hard', 'the detail matched whole');
  assert.equal(k({ level: 'warn', event: 'conn.auth_failed', op: 'login', detail: 'unknown account or wrong password' }), 'warn:soft');
  assert.equal(k({ level: 'info', event: 'trade.refused', why: 'busy' }), 'expected:soft');
  assert.equal(k({ level: 'info', event: 'trade.refused', why: 'not_held:gold_001' }), 'refusal:hard');
  assert.equal(k({ level: 'warn', event: 'contain.drop_refused' }), 'refusal:hard');
  assert.equal(k({ level: 'warn', event: 'state.implausible_gain' }), 'anomaly:hard');
  assert.equal(k({ level: 'warn', event: 'quest.dropped' }), 'anomaly:hard');
  assert.equal(k({ level: 'info', event: 'quest.party_credit_unreal' }), 'anomaly:hard');
  assert.equal(k({ level: 'info', event: 'quest.party_credit_gap' }), 'expected:soft', 'judged by the credit checks');
  assert.equal(k({ level: 'warn', event: 'conn.move_refused' }), 'rubber:soft');
  assert.equal(k({ level: 'warn', event: 'conn.cell_change_refused' }), 'rubber:soft');
  assert.equal(k({ level: 'error', event: 'records.dropped' }), 'error:hard');
  assert.equal(k({ level: 'warn', event: 'weather.dropped' }), 'anomaly:soft');
  assert.equal(k({ level: 'warn', event: 'something.else' }), 'warn:soft');
  assert.equal(k({ level: 'debug', event: 'actor.dropped' }), null, 'debug lines are not anomalies');
  assert.equal(k({ level: 'info', event: 'quest.party_credit' }), null, 'an ordinary line');
  assert.equal(k({ level: 'warn', event: 'combat.dropped', why: 'target is downed or protected' }), 'expected:soft');
  assert.equal(classifyClient('[error] Lua error: x')?.hard, true);
  assert.equal(classifyClient('EXC: TypeError: y')?.cls, 'js');
  assert.equal(classifyClient('[log] [mp] rubber: d=80 me=1,2,3')?.hard, false);
  assert.equal(classifyClient('[log] [mp] SELF SNAP 900 units -> (1,2,3) seq=4')?.cls, 'rubber');
  assert.equal(classifyClient('[warning] [terrain] land -3,-9 from "Morrowind.esm"@123 not read: short')?.hard, true);
  assert.equal(classifyClient('[log] hello'), null);
  assert.deepEqual(namesIn('{"to":"p1-ahead-abc12","from":"p1-lead-abc12"}', ['p1-lead', 'p1-ahead', 'p1-behind'], 'abc12'), ['p1-lead', 'p1-ahead']);

  assert.deepEqual(pickT(terrainVerdict(['[log] [terrain] off worldspace sys::default (quadtree)', '[log] [terrain] on worldspace sys::default (quadtree)'])), { ok: true, state: 'on', soft: null });
  assert.deepEqual(pickT(terrainVerdict(['[log] [terrain] on worldspace x', '[log] [terrain] off worldspace x'])), { ok: false, state: 'off', soft: null });
  assert.equal(terrainVerdict(['[log] [terrain] on worldspace x', '[error] [terrain] land 1,2 from "a"@3 not read: z']).ok, false);
  const none = terrainVerdict([]);
  assert.equal(none.ok, true);
  srcMatch(String(none.soft), /no "\[terrain\] on" line/);
  assert.equal(sceneVerdict({ colours: 900, dominant: 0.1, meanLum: 90, dominantRgb: [1, 2, 3] }).ok, true);
  assert.equal(sceneVerdict({ colours: 3, dominant: 0.99, meanLum: 250, dominantRgb: [255, 255, 255] }).ok, false);
  assert.equal(sceneVerdict(null).ok, false);
});
const pickT = (v: Any) => ({ ok: v.ok, state: v.state, soft: v.soft });

// ---------------------------------------------------------------- verdict and report
test('playtest: the verdict fails on a check, a block, a hard line or a software renderer; the report shows them', opts, async () => {
  const { verdict, reportHtml, planParties, globalsDelta, invDelta } = await lib();
  const base = {
    runId: 'r1', layout: planParties({ parties: 1, size: 3 }), config: { parties: 1, size: 3 }, rules: 'partyCredit = "adjacent"',
    renderers: { 'p1-lead': { renderer: 'ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)', ok: true, why: 'gpu' } },
    gpu: { ok: true, why: 'angle-gpu' },
    checks: [{ id: 'credit fg_rathunt@50 p1-behind', ok: true, why: 'credit' }], blocks: [], anomalies: [{ hard: false, cls: 'rubber', text: 'r', why: 'w' }], soft: [],
    beats: [{ party: 'p1', beat: 'take', ok: true, ms: 1000, members: { 'p1-lead': { shot: 'p1-lead-take.png', cell: 'balmora, guild of fighters', gold: 5, journal: { FG_RatHunt: 10 } } } }],
  };
  assert.deepEqual(verdict(base), { pass: true, reasons: [] });
  assert.equal(verdict({ ...base, checks: [] }).pass, false, 'no check at all is not a pass');
  assert.equal(verdict({ ...base, checks: [{ id: 'x', ok: false, why: 'gold +0, want +40' }] }).pass, false);
  assert.equal(verdict({ ...base, blocks: [{ party: 'p1', beat: 'rats', who: 'p1-lead', why: 'died' }] }).pass, false);
  assert.equal(verdict({ ...base, anomalies: [{ hard: true, cls: 'kick', text: 'KICKED', why: 'k' }] }).pass, false);
  assert.equal(verdict({ ...base, renderers: { a: { ok: false, why: 'a software renderer: SwiftShader' } } }).pass, false);
  assert.equal(verdict({ ...base, gpu: { ok: false, why: 'none' } }).pass, false);
  const html = reportHtml({ ...base, blocks: [{ party: 'p1', beat: 'rats', who: 'p1-lead', why: '<script>alert(1)</script>' }] });
  srcMatch(html, /<img src="p1-lead-take\.png"/);
  srcMatch(html, /Arc\(tm\) A750/);
  srcMatch(html, /FAIL/);
  srcMatch(html, /fg_rathunt 10/, 'the member\'s stage on the contact sheet');
  srcNoMatch(html, /<script>alert/, 'the report escapes what it shows');
  assert.deepEqual(globalsDelta({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 }), { b: 3, c: 4 });
  assert.deepEqual(invDelta({ gold_001: 10, x: 1 }, { gold_001: 40 }), { gold_001: 30, x: -1 });
});

// ---------------------------------------------------------------- the scenario and its plumbing
test('s995: skips without PLAYTEST_ON, retail world, its own ceiling; run-harness.sh passes PLAYTEST_*', existsSync(SCENARIO) ? {} : { skip: 'wasm-build/ is not part of the server image' }, async () => {
  const src = readFileSync(SCENARIO, 'utf8');
  srcMatch(src, /if \(!CFG\.on\) \{ ctx\.log\('SKIP:/, 'the playtest skips unless PLAYTEST_ON=1');
  srcMatch(src, /^export const retailWorld = true;/m);
  srcMatch(src, /^export const timeoutMs = CFG\.timeoutMin \* 60_000;/m);
  srcMatch(src, /gpuModeVerdict\(process\.env\.SMOKE_GL\)/, 'it refuses a run without the GPU');
  const ids = (await import('node:fs')).readdirSync(join(WB, 'mp-scenarios')).filter((f) => /^s995-/.test(f));
  assert.deepEqual(ids, ['s995-agent-playtest.mjs'], 'the id s995 is unique');
  const sh = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  srcMatch(sh, /PLAYTEST_\[A-Z0-9_\]\+/, 'run-harness.sh passes every PLAYTEST_* into the container');
});

test('playtest: the contract stage lists are the retail journal records',
  existsSync(join(MWDATA, 'Morrowind.esm')) && existsSync(LIB) ? {} : { skip: 'no retail data (play/mwdata or MWDATA_DIR)' }, async () => {
  const { QUESTS } = await lib();
  const scan = await import('../tools/scan-quests.mjs' as string) as {
    loadOrderFrom(dir: string): string[];
    load(files: string[]): { dials: Map<string, { id: string; type: number; infos: Map<string, { isName?: boolean; index: number }> }> };
  };
  const db = scan.load(scan.loadOrderFrom(MWDATA));
  for (const [q, def] of Object.entries(QUESTS) as Array<[string, { stages: number[] }]>) {
    const dial = [...db.dials.values()].find((d) => d.type === 4 && d.id === q);
    assert.ok(dial, `no journal record ${q} in the retail data`);
    const have = [...new Set([...dial.infos.values()].filter((i) => !i.isName).map((i) => i.index))].sort((x, y) => x - y);
    assert.equal(have.join(' '), def.stages.join(' '), `${q}: the retail stages`);
  }
});
