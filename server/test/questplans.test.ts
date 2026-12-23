// OT3-645: the quest-completability plans (tools/quest-plans.mjs) over synthetic TES3 files
// written here. No Bethesda data: every record below comes from the tiny writer in this file
// (the same one questscan.test.ts uses).

import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const TOOL = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'quest-plans.mjs');

type Sub = [string, Buffer];
const z = (s: string) => Buffer.from(s + '\0', 'latin1');
const raw = (s: string) => Buffer.from(s, 'latin1');
const i32 = (...v: number[]) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeInt32LE(x, i * 4)); return b; };
const u8 = (v: number) => Buffer.from([v]);
const f32 = (...v: number[]) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeFloatLE(x, i * 4)); return b; };

function record(type: string, subs: Sub[], flags = 0): Buffer {
  const body = Buffer.concat(subs.map(([n, d]) => { const h = Buffer.alloc(8); h.write(n, 0, 'latin1'); h.writeUInt32LE(d.length, 4); return Buffer.concat([h, d]); }));
  const h = Buffer.alloc(16);
  h.write(type, 0, 'latin1'); h.writeUInt32LE(body.length, 4); h.writeUInt32LE(flags, 12);
  return Buffer.concat([h, body]);
}
const header = () => record('TES3', [['HEDR', Buffer.alloc(300)]]);
function scpt(id: string, text: string): Buffer {
  const schd = Buffer.alloc(52); schd.write(id, 0, 'latin1');
  return record('SCPT', [['SCHD', schd], ['SCTX', raw(text)]]);
}
// Each INFO names the one before it in its dialogue (PNAM), as a real file does: the planner puts
// INFOs in the engine's order by it (OT3-882).
let lastInfo = '';
const dial = (id: string, type: number) => { lastInfo = ''; return record('DIAL', [['NAME', z(id)], ['DATA', u8(type)]]); };
function info(o: { id: string; prev?: string; index?: number; disposition?: number; result?: string; actor?: string; faction?: string; pcFaction?: string; pcRank?: number; name?: boolean; finished?: boolean; conds?: [string, number][] }): Buffer {
  const data = Buffer.alloc(12); data.writeInt32LE(o.index ?? o.disposition ?? 0, 4); data.writeInt8(-1, 8); data.writeInt8(-1, 9); data.writeInt8(o.pcRank ?? -1, 10);
  const subs: Sub[] = [['INAM', z(o.id)], ['PNAM', z(o.prev ?? lastInfo)], ['NNAM', z('')], ['DATA', data]];
  lastInfo = o.id;
  if (o.actor) subs.push(['ONAM', z(o.actor)]);
  if (o.faction) subs.push(['FNAM', z(o.faction)]);
  if (o.pcFaction) subs.push(['DNAM', z(o.pcFaction)]);
  subs.push(['NAME', raw('text')]);
  for (const [c, v] of o.conds ?? []) subs.push(['SCVR', raw(c)], ['INTV', i32(v)]);
  if (o.result) subs.push(['BNAM', raw(o.result)]);
  if (o.name) subs.push(['QSTN', u8(1)]);
  if (o.finished) subs.push(['QSTF', u8(1)]);
  return record('INFO', subs);
}
function npc(id: string, o: { faction?: string; rank?: number; script?: string; female?: boolean; race?: string; level?: number; health?: number } = {}): Buffer {
  let npdt = Buffer.alloc(12); npdt.writeInt16LE(o.level ?? 5, 0); npdt.writeUInt8(50, 2); npdt.writeUInt8(o.rank ?? 0, 4);
  if (o.health !== undefined) { npdt = Buffer.alloc(52); npdt.writeInt16LE(o.level ?? 5, 0); npdt.writeUInt16LE(o.health, 38); npdt.writeUInt8(50, 44); npdt.writeUInt8(o.rank ?? 0, 46); }
  const subs: Sub[] = [['NAME', z(id)], ['RNAM', z(o.race ?? 'Dark Elf')], ['CNAM', z('Guard')], ['NPDT', npdt], ['FLAG', i32(o.female ? 1 : 0)]];
  if (o.faction) subs.push(['ANAM', z(o.faction)]);
  if (o.script) subs.push(['SCRI', z(o.script)]);
  return record('NPC_', subs);
}
function fact(id: string, skills: number[], reactions: [string, number][] = []): Buffer {
  const d = Buffer.alloc(240);
  d.writeInt32LE(0, 0); d.writeInt32LE(5, 4); // Strength, Endurance
  for (let r = 0; r < 10; r++) { const o = 8 + r * 20; d.writeInt32LE(30 + r * 5, o); d.writeInt32LE(30 + r * 5, o + 4); d.writeInt32LE(10 + r * 10, o + 8); d.writeInt32LE(r * 5, o + 12); d.writeInt32LE(r * 5, o + 16); }
  for (let s = 0; s < 7; s++) d.writeInt32LE(skills[s] ?? -1, 208 + s * 4);
  return record('FACT', [['NAME', z(id)], ['FNAM', z(id)], ['RNAM', z('Associate')], ['RNAM', z('Apprentice')], ['FADT', d],
    ...reactions.flatMap(([f, n]): Sub[] => [['ANAM', z(f)], ['INTV', i32(n)]])]);
}
// A cell whose refs stand at given positions (refnums unique across the file, as in a real one).
let refNum = 0;
function cell(name: string, refs: [string, number, number, number][], interior = true, x = 0, y = 0): Buffer {
  const subs: Sub[] = [['NAME', z(name)], ['DATA', i32(interior ? 1 : 0, x, y)]];
  refs.forEach(([id, px, py, pz]) => subs.push(['FRMR', i32(++refNum)], ['NAME', z(id)], ['DATA', Buffer.concat([f32(px, py, pz), Buffer.alloc(12)])]));
  return record('CELL', subs);
}

function run(recs: Buffer[], args: string[] = []) {
  const dir = tmpDir('questplans-');
  const p = join(dir, 'Test.esm');
  writeFileSync(p, Buffer.concat([header(), ...recs]));
  const out = join(dir, 'out');
  const r = spawnSync(process.execPath, [TOOL, '--out-dir', out, '--endings', ...args, p], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const t = JSON.parse(readFileSync(join(out, 'plans.json'), 'utf8'));
  const byId = Object.fromEntries(t.plans.map((x: { id: string }) => [x.id, x]));
  return { ...t, byId, summary: JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8')), stdout: r.stdout };
}

// q_debt: stage 10 by asking the giver about "debt"; stage 20 (a refusal branch, needs another
// choice); stage 30 by the giver once the player carries the money, answering choice 1 of the
// opener; stage 50 (finished) by the debtor's OnDeath.
const world = (): Buffer[] => [
  dial('q_debt', 4),
  info({ id: 'qn', name: true }),
  info({ id: 'j10', index: 10 }), info({ id: 'j20', index: 20 }), info({ id: 'j30', index: 30 }), info({ id: 'j40', index: 40 }),
  info({ id: 'j50', index: 50, finished: true }),
  dial('debt', 0),
  info({ id: 'ask', actor: 'giver', conds: [['04JX0q_debt', 0]], result: 'Journal q_debt 10' }), // journal == 0 (unset)
  info({ id: 'open', actor: 'giver', conds: [['04JX0q_debt', 10]], result: 'Choice "Pay" 1 "Refuse" 2' }),
  info({ id: 'pay', actor: 'giver', conds: [['01500', 1], ['05IX3gold_001', 500]], result: 'Journal q_debt 30\nPlayer->RemoveItem gold_001 500' }),
  info({ id: 'refuse', actor: 'giver', conds: [['01500', 2], ['04JX0q_debt', 10]], result: 'Journal q_debt 20' }),
  info({ id: 'later', actor: 'giver', conds: [['04JX0q_debt', 20]], result: 'Journal q_debt 40' }),
  scpt('debtorscript', 'Begin DebtorScript\nif ( OnDeath == 1 )\n  if ( GetJournalIndex q_debt >= 30 )\n    Journal q_debt 50\n  endif\nendif\nEnd'),
  npc('giver'), npc('debtor', { script: 'DebtorScript' }),
  record('DOOR', [['NAME', z('hall_door')]]),
  cell('Test Hall', [['hall_door', 0, 0, 0], ['giver', 100, 200, 30]]),
  cell('', [['debtor', 9000, -8000, 400]], false, 1, -1),
  // A faction that ranks by skill, its advancement line, and its readmission.
  fact('test guild', [5, 6, 7, 8]),
  npc('master', { faction: 'test guild', rank: 5 }),
  cell('Guild Hall', [['master', 10, 20, 30]]),
  dial('advancement', 0),
  info({ id: 'adv3', faction: 'test guild', conds: [['01020', 3]], result: 'PCRaiseRank' }),
  dial('join the test guild', 0),
  info({ id: 'rejoin?', faction: 'test guild', conds: [['01390', 1]], result: 'Choice "Pay" 3 "No" 4' }),
  info({ id: 'rejoin', faction: 'test guild', conds: [['01500', 3]], result: 'PCClearExpelled' }),
];

test('a quest path in stage order: a topic, a refusal branch through its opener, a later stage, then a kill', () => {
  const t = run(world());
  const p = t.byId.q_debt;
  assert.equal(p.kind, 'quest');
  assert.equal(p.exp, 'test');
  assert.equal(p.complete, true);
  const s = p.steps;
  // 30 (pay) needs the journal at 10, so after the refusal it is another branch: 10, 20, 40, 50.
  assert.deepEqual(s.map((x: { act: string; stage: number }) => [x.act, x.stage]), [['talk', 10], ['talk', 20], ['talk', 40], ['kill', 50]]);
  assert.equal(s[0].npc, 'giver');
  assert.equal(s[0].topic, 'debt');
  assert.equal(s[0].expectInfo, 'ask');
  assert.equal(s[0].cell, 'test hall');
  assert.deepEqual(s[0].pos, [100, 200, 30]);
  assert.deepEqual(s[0].seams, []);
  // Stage 20 (the refusal) is played as a branch the path takes in order: open, choice 2.
  assert.equal(s[1].stage, 20);
  assert.equal(s[1].expectInfo, 'open');
  assert.deepEqual(s[1].choices, [{ n: 2, expectInfo: 'refuse' }]);
});

test('a choice INFO whose opener needs an earlier stage is reached through that opener, with the money as a seam', () => {
  // Without the refusal branch: stage 30 straight after 10.
  const recs = world().filter((b) => !b.includes(Buffer.from('refuse')) && !b.includes(Buffer.from('later')));
  const p = run(recs).byId.q_debt;
  const pay = p.steps.find((x: { stage: number }) => x.stage === 30);
  assert.ok(pay, JSON.stringify(p.steps));
  assert.equal(pay.expectInfo, 'open');
  assert.deepEqual(pay.choices, [{ n: 1, expectInfo: 'pay' }]);
  assert.deepEqual(pay.seams, [{ k: 'item', id: 'gold_001', n: 500 }]);
  const kill = p.steps.find((x: { stage: number }) => x.stage === 50);
  assert.equal(kill.act, 'kill');
  assert.equal(kill.npc, 'debtor');
  assert.equal(kill.cell, '1,-1');
  assert.equal(kill.script, 'debtorscript');
  assert.equal(p.class, 'seams');
  assert.deepEqual(p.skipped.map((x: { stage: number }) => x.stage), [20, 40]);
});

test('every cell a step stands in has a ref to run a script line on (a door first)', () => {
  const t = run(world());
  assert.equal(t.cells['test hall'].via, 'hall_door');
  assert.equal(t.cells['test hall'].interior, true);
  assert.equal(t.cells['test hall'].name, 'Test Hall');
  assert.equal(t.cells['1,-1'].interior, false);
  assert.equal(t.cells['1,-1'].via, 'debtor'); // the only ref there
});

test('OT3-891: a cell\'s via is never a hidden marker (Pelagiad: prisonmarker, a DOOR record no Lua object list holds)', () => {
  // The marker comes first in the cell and is a DOOR record like the real one, so it used to win.
  const recs = [...world(), record('DOOR', [['NAME', z('prisonmarker')]]), record('DOOR', [['NAME', z('pel_door')]]),
    cell('', [['prisonmarker', 9100, -8100, 400], ['pel_door', 9200, -8200, 400]], false, 1, -1)];
  const t = run(recs);
  assert.equal(t.cells['1,-1'].via, 'pel_door');
  // A cell holding nothing but a marker and an actor runs the line on the actor.
  const only = run([...world(), record('DOOR', [['NAME', z('divinemarker')]]), cell('', [['divinemarker', 9100, -8100, 400]], false, 1, -1)]);
  assert.equal(only.cells['1,-1'].via, 'debtor');
});

test('OT3-2599: a cell\'s via is something no script can switch off (Raven Rock: the mine door is off until the colony has a mine)', () => {
  const door = (id: string, script?: string) => record('DOOR', [['NAME', z(id)], ...(script ? [['SCRI', z(script)] as [string, Buffer]] : [])]);
  const base = [...world(), door('mine_door', 'minedoor'), door('broken_door'), record('CONT', [['NAME', z('barrel')]]), record('MISC', [['NAME', z('ring')]]),
    scpt('minedoor', 'Begin minedoor\nif ( ColonyState < 1 )\n Disable\nendif\nEnd'), scpt('fixer', 'Begin fixer\n"broken_door"->Disable\nEnd')];
  const at = (...ids: string[]) => run([...base, cell('', ids.map((id, i) => [id, 9100 + i, -8100, 400]), false, 1, -1)]).cells['1,-1'].via;
  assert.equal(at('mine_door', 'broken_door', 'ring', 'barrel'), 'barrel');
  assert.equal(at('mine_door', 'ring'), 'ring');
});

test('OT3-1035: the rank-up plays the advancement line a rank-1 member hears, not the first PCRaiseRank of the faction', () => {
  // The Mages Guild's shape: refusals for RankRequirement 0-2, then a high-rank raise (PC rank 6,
  // MG_Advancement >= 60), a dues menu and its choice answer (PC rank 3), and last the plain raise.
  const recs = world().filter((b) => !b.includes(Buffer.from('adv3')));
  const adv = recs.findIndex((b) => b.includes(Buffer.from('advancement')));
  recs.splice(adv + 1, 0,
    info({ id: 'refuse0', faction: 'test guild', conds: [['01020', 0]] }),
    info({ id: 'refuse2', faction: 'test guild', conds: [['01020', 2]] }),
    info({ id: 'high', faction: 'test guild', pcFaction: 'test guild', pcRank: 6, conds: [['01020', 3], ['34JX3q_adv', 60]], result: 'PCRaiseRank "test guild"' }),
    info({ id: 'dues', faction: 'test guild', pcFaction: 'test guild', pcRank: 3, conds: [['01020', 3]], result: 'Choice "Pay" 1 "No" 2' }),
    info({ id: 'paid', faction: 'test guild', conds: [['01500', 1]], result: 'PCRaiseRank "test guild"' }),
    info({ id: 'plain', faction: 'test guild', conds: [['01020', 3]], result: 'PCRaiseRank "test guild"' }));
  const st = run(recs).byId['rank:test guild'].steps[0];
  assert.equal(st.expectInfo, 'plain', 'a rank-1 member hears neither the PC-rank-6 line, the dues menu nor a choice answer');
  // A first answering line that does not raise the rank: no plan (it would never be promoted).
  const none = world().filter((b) => !b.includes(Buffer.from('adv3')));
  none.splice(none.findIndex((b) => b.includes(Buffer.from('advancement'))) + 1, 0,
    info({ id: 'note', faction: 'test guild', conds: [['01020', 3]], result: 'Journal q_adv 10' }),
    info({ id: 'later', faction: 'test guild', conds: [['01020', 3]], result: 'PCRaiseRank' }));
  assert.equal(run(none).byId['rank:test guild'], undefined);
});

test('a rank-up: the faction table says what the next rank needs; readmission after an expulsion', () => {
  const t = run(world());
  const r = t.byId['rank:test guild'];
  assert.ok(r, Object.keys(t.byId).join(', '));
  const st = r.steps[0];
  assert.equal(st.npc, 'master');
  assert.equal(st.topic, 'advancement');
  assert.equal(st.expectInfo, 'adv3');
  assert.equal(st.expectRank, 2);
  assert.deepEqual(st.seams, [
    { k: 'faction', id: 'test guild', rank: 1 },
    { k: 'attribute', id: 'strength', value: 35 }, { k: 'attribute', id: 'endurance', value: 35 },
    { k: 'skill', id: 'longblade', value: 20 }, { k: 'skill', id: 'axe', value: 5 }, { k: 'skill', id: 'spear', value: 5 },
    { k: 'reputation', faction: 'test guild', value: 5 },
  ]);
  const re = t.byId['readmit:test guild'];
  assert.ok(re);
  assert.equal(re.steps[0].expectInfo, 'rejoin?');
  assert.deepEqual(re.steps[0].choices, [{ n: 3, expectInfo: 'rejoin' }]);
  assert.deepEqual(re.steps[0].seams.slice(0, 2), [{ k: 'faction', id: 'test guild', rank: 1 }, { k: 'expel', faction: 'test guild' }]);
});

test('a stage nothing playable sets becomes a hook step; --quests narrows the plans; no text in the output', () => {
  const recs = [...world(), dial('q_odd', 4), info({ id: 'o10', index: 10 }), info({ id: 'o20', index: 20, finished: true }),
    dial('odd', 3), info({ id: 'persuade', actor: 'giver', result: 'Journal q_odd 10' }),
    dial('odd topic', 0), info({ id: 'odd20', actor: 'giver', conds: [['04JX0q_odd', 10]], result: 'Journal q_odd 20' })];
  const t = run(recs, ['--quests', '^q_odd$']);
  assert.deepEqual(Object.keys(t.byId), ['q_odd']);
  const p = t.byId.q_odd;
  assert.deepEqual(p.steps.map((x: { act: string; stage: number }) => [x.act, x.stage]), [['hook', 10], ['talk', 20]]);
  srcMatch(p.steps[0].why, /persuasion/);
  assert.equal(p.class, 'unplayable');
  assert.equal(t.summary.total, 1);
  assert.ok(!JSON.stringify(t).includes('"text"'), 'dialogue text leaked into the plans');
});

// OT3-865: B5_ArobarHort's shape. Stages 5 and 10 are the "you murdered a councilor" branch (a
// global seam each: 1, then 2); 20 is the Hortator line, which the murder lines (earlier in the
// topic) answer first once that global is set; 50 finishes. The greedy ascending path took 5 and
// 10 and its stage-20 step could never be answered (349d6da7: 4 councilors blocked@20).
const hortator = (): Buffer[] => [
  dial('q_hort', 4),
  info({ id: 'hn', name: true }),
  info({ id: 'h5', index: 5 }), info({ id: 'h10', index: 10 }), info({ id: 'h20', index: 20 }), info({ id: 'h50', index: 50, finished: true }),
  dial('hortator', 0),
  info({ id: 'murder1', actor: 'councilor', conds: [['02sX0gmurder', 1]], result: 'Journal q_hort 5' }),
  info({ id: 'murder2', actor: 'councilor', conds: [['02sX0gmurder', 2]], result: 'Journal q_hort 10' }),
  info({ id: 'vote', actor: 'councilor', conds: [['04JX3q_hort', 20]], result: 'Journal q_hort 50' }), // journal >= 20
  info({ id: 'ask', actor: 'councilor', result: 'Journal q_hort 20' }),
  scpt('cavescript', 'Begin CaveScript\nif ( OnActivate == 1 )\n  "ghost_one"->Enable\nendif\nEnd'),
  npc('councilor'), npc('ghost_one'),
  dial('q_ghost', 4), info({ id: 'gn', name: true }), info({ id: 'g10', index: 10, finished: true }),
  dial('my story', 0), info({ id: 'story', actor: 'ghost_one', result: 'Journal q_ghost 10' }),
  record('DOOR', [['NAME', z('hall_door')]]),
  cell('Council Hall', [['hall_door', 0, 0, 0], ['councilor', 10, 20, 30]]),
  cell('Cavern', [['ghost_one', 5, 5, 5]]),
];

test('OT3-865: a side branch whose seam makes an earlier INFO answer a later step is passed over', () => {
  const p = run(hortator()).byId.q_hort;
  assert.deepEqual(p.steps.map((x: { act: string; stage: number }) => [x.act, x.stage]), [['talk', 20], ['talk', 50]]);
  assert.equal(p.steps[0].expectInfo, 'ask');
  assert.equal(p.steps[0].mayAnswerFirst, undefined);
  assert.equal(p.complete, true);
  const why = Object.fromEntries(p.skipped.map((x: { stage: number; why: string }) => [x.stage, x.why]));
  srcMatch(why[10], /another branch \(its global gmurder makes INFO murder2 answer stage 20 first\)/);
  srcMatch(why[5], /another branch \(its global gmurder makes INFO murder1 answer stage 20 first\)/);
});

test('OT3-865: a speaker some script Enables is marked enableable; others are not', () => {
  const t = run(hortator());
  assert.equal(t.byId.q_ghost.steps[0].npc, 'ghost_one');
  assert.equal(t.byId.q_ghost.steps[0].enableable, true);
  assert.equal(t.byId.q_hort.steps[0].enableable, undefined);
});

// ---------------------------------------------------------------- OT3-871
// The 80f43aa0 matrix had 40 steps "answered by INFO N, the plan wants M". The planner's share of
// them, each in a synthetic shape of its retail case. The character the runner plays is the
// masters' `player`: a male Dark Elf with Personality 30 (DEFAULT_PC).
type Step = { act: string; stage: number; npc?: string; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: Record<string, unknown>[]; mayAnswerFirst?: string[] };
const stagesOf = (p: { steps: Step[] }) => p.steps.map((x) => [x.act, x.stage]);
const whyOf = (p: { skipped: { stage: number; why: string }[] }): Record<number, string> => Object.fromEntries(p.skipped.map((x) => [x.stage, x.why]));
const quest = (id: string, stages: number[], fin: number) => [dial(id, 4), info({ id: `${id}-n`, name: true }),
  ...stages.map((i) => info({ id: `${id}-${i}`, index: i, finished: i === fin }))];
const hall = (...ids: string[]) => [record('DOOR', [['NAME', z('hall_door')]]), cell('Hall', [['hall_door', 0, 0, 0], ...ids.map((id, k) => [id, 10 * k, 20, 30] as [string, number, number, number])])];

test('OT3-871: a stage whose own journal makes an earlier line answer a later step is another branch (B6_YnglingHort 10/20)', () => {
  const p = run([...quest('q_yng', [10, 20], 20),
    dial('hortator', 0),
    info({ id: 'still', actor: 'yngling', conds: [['04JX3q_yng', 10]] }), // journal >= 10: "you have my answer"
    info({ id: 'member', actor: 'yngling', conds: [['01500', 1]], result: 'Journal q_yng 10' }),
    info({ id: 'outsider', actor: 'yngling', conds: [['01500', 2]], result: 'Journal q_yng 20' }),
    info({ id: 'open', actor: 'yngling', result: 'Choice "a" 1 "b" 2' }),
    npc('yngling'), ...hall('yngling')]).byId.q_yng;
  assert.deepEqual(stagesOf(p), [['talk', 20]]);
  assert.equal(p.steps[0].mayAnswerFirst, undefined);
  assert.deepEqual(p.steps[0].choices, [{ n: 2, expectInfo: 'outsider' }]);
  srcMatch(whyOf(p)[10] ?? '', /another branch \(its journal q_yng makes INFO still answer stage 20 first\)/);
});

test('OT3-871: the character\'s sex decides SameSex; a choice line that answers first passes the stage over (B7_DrathaHort 5/10, B7_AryonHort 50/55)', () => {
  const recs = (female: boolean) => [...quest('q_sex', [5, 10], 10),
    dial('telvanni hortator', 0),
    info({ id: 'other-sex', actor: 'raven', conds: [['01500', 2], ['01440', 0]], result: 'Journal q_sex 10' }), // Choice 2, SameSex == 0
    info({ id: 'same-sex', actor: 'raven', conds: [['01500', 2]], result: 'Journal q_sex 5' }),
    info({ id: 'ask', actor: 'raven', result: 'Choice "a" 2' }),
    npc('raven', { female }), ...hall('raven')];
  const toWoman = run(recs(true)).byId.q_sex; // a man asks a woman: the other-sex line answers choice 2
  assert.deepEqual(stagesOf(toWoman), [['talk', 10]]);
  assert.deepEqual(toWoman.steps[0].choices, [{ n: 2, expectInfo: 'other-sex' }]);
  srcMatch(whyOf(toWoman)[5] ?? '', /INFO other-sex answers choice 2 first/);
  const toMan = run(recs(false)).byId.q_sex; // same sex: stage 5, and 10 is not this character's to hear
  assert.deepEqual(stagesOf(toMan)[0], ['talk', 5]);
  assert.deepEqual(toMan.steps[0].choices, [{ n: 2, expectInfo: 'same-sex' }]);
  assert.ok(!toMan.steps.some((x: Step) => x.act === 'talk' && x.stage === 10), JSON.stringify(toMan.steps));
});

test('OT3-871: a disposition filter at the NPC\'s base is above what a fresh character gets (Uupse Fyr, Miner Arobar: 45 of 50)', () => {
  const p = run([...quest('q_disp', [10, 20], 20),
    dial('corprus victims', 0),
    info({ id: 'warm', actor: 'uupse', disposition: 50, conds: [['04JX0q_disp', 0]], result: 'Journal q_disp 10' }),
    info({ id: 'cool', actor: 'uupse', disposition: 30, conds: [['04JX0q_disp', 0]] }),
    dial('drum', 0),
    info({ id: 'fine', actor: 'uupse', disposition: 40, conds: [['04JX0q_disp', 10]], result: 'Journal q_disp 20' }),
    npc('uupse', { female: true }), ...hall('uupse')]).byId.q_disp;
  assert.deepEqual(stagesOf(p), [['talk', 10], ['talk', 20]]);
  assert.deepEqual(p.steps[0].seams, [{ k: 'disposition', npc: 'uupse', value: 50 }]); // same race +5, Personality 30 -10
  assert.deepEqual(p.steps[1].seams, []); // 40 <= 45, and the seam above raised it anyway
  const foreign = run([...quest('q_disp2', [10], 10), dial('t2', 0),
    info({ id: 'ok45', actor: 'orc', disposition: 45, result: 'Journal q_disp2 10' }),
    npc('orc', { race: 'Orc' }), ...hall('orc')]).byId.q_disp2;
  assert.deepEqual(foreign.steps[0].seams, [{ k: 'disposition', npc: 'orc', value: 45 }]); // another race: 40
});

test('OT3-871: the speaker fits every line of the choice chain (A2_1_MeetSulMatuul 20: the opener was Zabamund\'s)', () => {
  const p = run([...quest('q_tribe', [20], 20),
    dial('prophecies', 0),
    info({ id: 'agree', faction: 'tribe', conds: [['01500', 1]], result: 'Journal q_tribe 20' }),
    info({ id: 'z-open', actor: 'zab', result: 'Choice "duel" 1' }),
    npc('aha', { faction: 'tribe' }), npc('zab', { faction: 'tribe' }), ...hall('aha', 'zab')]).byId.q_tribe;
  assert.equal(p.steps[0].npc, 'zab');
  assert.equal(p.steps[0].expectInfo, 'z-open');
  assert.deepEqual(p.steps[0].choices, [{ n: 1, expectInfo: 'agree' }]);
});

test('OT3-871: an earlier line wanting none of an item is stopped by giving one (A1_V_VivecInformants 50: no Progress of Truth)', () => {
  const p = run([...quest('q_book', [10], 10),
    dial('orders', 0),
    info({ id: 'nobook', actor: 'caius', conds: [['05IX0bk_truth', 0]] }), // item bk_truth == 0
    info({ id: 'reward', actor: 'caius', result: 'Journal q_book 10' }),
    npc('caius'), ...hall('caius')]).byId.q_book;
  assert.equal(p.steps[0].expectInfo, 'reward');
  assert.deepEqual(p.steps[0].seams, [{ k: 'item', id: 'bk_truth', n: 1 }]);
  assert.equal(p.steps[0].mayAnswerFirst, undefined);
});

test('OT3-871: of two openers, the one no earlier line answers first wins (A2_6_Incarnate 15: the relics, not "journal >= 5")', () => {
  const p = run([...quest('q_trial', [10, 15], 15),
    dial('begin', 0), info({ id: 'go', actor: 'sul', result: 'Journal q_trial 10' }),
    dial('third trial', 0),
    info({ id: 'c1', actor: 'sul', conds: [['01500', 1]], result: 'Journal q_trial 15' }), // the answers stand first, as in the game's files
    info({ id: 'relics', actor: 'sul', conds: [['05IX3relic', 1]], result: 'Choice "c" 1' }),
    info({ id: 'held', actor: 'sul', conds: [['04JX3q_trial', 10]] }),
    info({ id: 'plain', actor: 'sul', result: 'Choice "c" 1' }),
    npc('sul'), ...hall('sul')]).byId.q_trial;
  assert.deepEqual(stagesOf(p), [['talk', 10], ['talk', 15]]);
  assert.equal(p.steps[1].expectInfo, 'relics');
  assert.deepEqual(p.steps[1].seams, [{ k: 'item', id: 'relic', n: 1 }]);
  assert.equal(p.steps[1].mayAnswerFirst, undefined);
});

test('OT3-871: a dead seam names where a creature victim stands and how many must die (FG_RatHunt: three cave rats)', () => {
  const p = run([...quest('q_rats', [100], 100),
    dial('cave rat', 0), info({ id: 'paid', actor: 'drarayne', conds: [['06DX3rat_x', 3]], result: 'Journal q_rats 100' }), // dead rat_x >= 3
    npc('drarayne'), record('CREA', [['NAME', z('rat_x')]]), ...hall('drarayne'),
    cell('Cellar', [['rat_x', 1, 2, 3], ['rat_x', 4, 5, 6], ['rat_x', 7, 8, 9]])]).byId.q_rats;
  const dead = p.steps[0].seams.find((x: { k: string }) => x.k === 'dead');
  assert.equal(dead.npc, 'rat_x');
  assert.equal(dead.n, 3);
  assert.equal(dead.cell, 'cellar');
  assert.deepEqual(dead.pos, [1, 2, 3]);
});

test('OT3-888: a local the speaker\'s script sets from GameHour is an hour seam (A1_SleepersAwake: sleeperOn at night); a speaker with no such local never answers', () => {
  const sleeper = 'Begin sleeperScript\nshort sleeperOn\nshort doOnce\nif ( GetJournalIndex q_pre < 10 )\n  Set sleeperOn to 0\n  Return\nendif\nSet sleeperOn to 1\n'
    + 'if ( GameHour > 6 )\n  if ( GameHour < 18 )\n    Set sleeperOn to 0\n    Return\n  endif\nendif\nif ( GetDistance Player < 150 )\n  ForceGreeting\n  set doOnce to 1\nendif\nEnd';
  const p = run([...quest('q_sleep', [1], 1), ...quest('q_pre', [10], 10),
    dial('greeting 1', 2),
    info({ id: 'noscript', actor: 'drarayne', conds: [['03sX0sleeperon', 1]], result: 'Journal q_sleep 1' }),
    info({ id: 'night', actor: 'dralas', conds: [['04JX3q_pre', 10], ['03sX0sleeperon', 1], ['01630', 0]], result: 'Journal q_sleep 1' }),
    scpt('sleeperscript', sleeper),
    npc('drarayne'), npc('dralas', { script: 'sleeperScript' }), ...hall('drarayne', 'dralas')]).byId.q_sleep;
  assert.equal(p.steps[0].npc, 'dralas');
  assert.equal(p.steps[0].expectInfo, 'night');
  // The planner before OT3-888 wrote { k: 'unsupported', what: '... recomputes it from GameHour' }.
  assert.deepEqual(p.steps[0].seams, [{ k: 'journal', quest: 'q_pre', value: 10 }, { k: 'hour', value: 22, why: 'local sleeperon eq 1: sleeperscript sets it from GameHour' }]);
  assert.equal(p.steps[0].forced, true, 'sleeperScript ForceGreetings: its greeting may play before our Activate');
  assert.notEqual(p.class, 'unplayable');
});

test('OT3-888: the hour a script leaves a local at, and a local that follows its own last value stays a plain local (rolfScript\'s rolftime)', async () => {
  const { clockValueAt, clockHourFor, hourlyLocal } = await import(TOOL);
  const s = 'short on\nif ( GetJournalIndex x < 10 )\n  Set on to 0\n  Return\nendif\nSet on to 1\nif ( GameHour > 6 )\n  if ( GameHour < 18 )\n    Set on to 0\n    Return\n  endif\nendif\n';
  assert.equal(clockValueAt(s, 'on', 22), 1);
  assert.equal(clockValueAt(s, 'on', 3), 1);
  assert.equal(clockValueAt(s, 'on', 12), 0);
  assert.equal(clockHourFor(s, 'on', 'eq', 1), 22);
  assert.equal(clockHourFor(s, 'on', 'eq', 0), 7);
  assert.equal(clockHourFor(s, 'on', 'eq', 5), null);
  const els = 'if ( GameHour >= 21 )\n  set t to 1\nelseif ( GameHour <= 6 )\n  set t to 1\nelse\n  set t to 2\nendif\n';
  assert.deepEqual([22, 3, 12].map((h) => clockValueAt(els, 't', h)), [1, 1, 2]);
  const rolf = 'if ( rolftime == 0 )\n  if ( GameHour >= 21 )\n    set rolftime to 1\n  endif\nelseif ( rolftime == 1 )\n  if ( GameHour < 21 )\n    set rolftime to 0\n  endif\nendif\n';
  assert.equal(hourlyLocal(s, 'on'), true);
  assert.equal(hourlyLocal(rolf, 'rolftime'), false);
  // As a plain local: Rolf's "rolftime == 0" Goodbye greeting still answers a fresh character.
  const p = run([...quest('q_bear', [20], 20),
    dial('greeting 1', 2), info({ id: 'busy', actor: 'rolf', conds: [['03sX0rolftime', 0]], result: 'Goodbye' }),
    dial('ristaag', 0), info({ id: 'ask', actor: 'rolf', result: 'Journal q_bear 20' }),
    scpt('rolfscript', `Begin rolfScript\nshort rolftime\n${rolf}End`), npc('rolf', { script: 'rolfScript' }), ...hall('rolf')]).byId.q_bear;
  assert.ok(!(p.steps as Step[]).some((x) => (x.seams ?? []).some((m) => m.k === 'hour')), JSON.stringify(p.steps));
});

test('OT3-871: s710\'s dead seam waits for the victim and holds only on this client\'s GetDeadCount; speaker seams wait for the speaker', { skip: existsSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'mp-scenarios', 's710-quest-matrix.mjs')) ? false : 'wasm-build/ is not in this build context' }, () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'mp-scenarios', 's710-quest-matrix.mjs'), 'utf8');
  const dead = src.slice(src.indexOf("case 'dead': {"), src.indexOf("default: break; // unsupported"));
  srcMatch(dead, /waitFor\(standing\(s\.npc\)/);
  srcMatch(dead, /killThroughHolder\(ctx, c, s\.npc, k \+ 1,/); // OT3-881: through the peer, held on GetDeadCount (qm-runner.test.ts)
  srcNoMatch(dead, /deadOrGoneExpr/, 'a victim merely out of the probe is not a kill');
  const talk = src.slice(src.indexOf('const ordered = seamOrder(step.seams);'));
  assert.ok(talk.indexOf('bringNpc(') < talk.indexOf("seamWhen(s) === 'speaker'"), 'the speaker is brought before the seams on it');
});

test('OT3-871: a played line or a journal-gated script that PositionCells an NPC sends the later steps there (Mehra Milo, Bolvyn Venim)', () => {
  const t = run([...quest('q_move', [10, 20, 30], 30),
    dial('orders', 0),
    info({ id: 'send', actor: 'caius', conds: [['04JX0q_move', 0]], result: 'Journal q_move 10\n"Mehra"->PositionCell, -680, -363, 88, 270, "Holding Cells"' }),
    dial('cult', 0), info({ id: 'jail', actor: 'mehra', conds: [['04JX0q_move', 10]], result: 'Journal q_move 20' }),
    dial('duel', 0), info({ id: 'arena', actor: 'bolvyn', conds: [['04JX0q_move', 20]], result: 'Journal q_move 30' }),
    scpt('arenascript', 'Begin arenaScript\nif ( CellChanged == 0 )\n  return\nendif\nif ( GetJournalIndex q_move == 20 )\n  if ( GetDeadCount "bolvyn" == 0 )\n    "bolvyn"->PositionCell 1 1 -325 270 "Arena Pit"\n  endif\nelse\n  "caius"->PositionCell 9 9 9 0 "Arena Pit"\nendif\nEnd'),
    record('MISC', [['NAME', z('arena_ring')], ['SCRI', z('arenaScript')]]),
    npc('caius'), npc('mehra'), npc('bolvyn'), ...hall('caius', 'mehra', 'bolvyn'), cell('Holding Cells', []), cell('Arena Pit', [['arena_ring', 0, 0, 0]])]);
  const p = t.byId.q_move;
  assert.deepEqual(p.steps.map((x: Step & { cell: string }) => [x.stage, x.npc, x.cell]), [[10, 'caius', 'hall'], [20, 'mehra', 'holding cells'], [30, 'bolvyn', 'arena pit']]);
  assert.deepEqual(p.steps[1].pos, [-680, -363, 88]);
  assert.deepEqual(p.steps[2].pos, [1, 1, -325]);
  assert.equal(t.cells['holding cells'].interior, true);
});

test('OT3-871: a kill step names the follower and the player\'s cell its stage script also tests (FG_Vas 70, B5_VenimHort 50)', () => {
  const t = run([...quest('q_vas', [70], 70), ...quest('q_duel', [50], 50),
    scpt('ulynefollow', 'Begin ulyneFollow\nif ( GetCurrentAiPackage == 3 )\n  if ( GetDeadCount "daris" > 0 )\n    Journal q_vas 70\n  endif\nendif\nEnd'),
    scpt('bolvynscript', 'Begin bolvynScript\nif ( GetPCCell "Vivec, Arena" == 0 )\n  if ( OnDeath == 1 )\n    Set murdered to 1\n  endif\n  return\nendif\nif ( OnDeath == 1 )\n  Journal q_duel 50\nendif\nEnd'),
    npc('ulyne', { script: 'ulyneFollow' }), npc('daris'), npc('bolvyn', { script: 'bolvynScript' }),
    ...hall('ulyne', 'daris', 'bolvyn')]);
  const vas = t.byId.q_vas.steps[0];
  assert.deepEqual([vas.act, vas.npc, vas.follower, vas.pcCell], ['kill', 'daris', 'ulyne', undefined]);
  const duel = t.byId.q_duel.steps[0];
  assert.deepEqual([duel.act, duel.npc, duel.follower, duel.pcCell], ['kill', 'bolvyn', undefined, 'vivec, arena']);
  const src = existsSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'mp-scenarios', 's710-quest-matrix.mjs'))
    ? readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'mp-scenarios', 's710-quest-matrix.mjs'), 'utf8') : null;
  if (src) { srcMatch(src, /step\.pcCell && !\(await cellNow\(c\)\)\.startsWith\(step\.pcCell\)/); srcMatch(src, /fetchLine\(step\.follower/); }
});

test('OT3-882: Journal only raises the index -- a line writing 50 then 49 leaves the character at 50 (A2_4_MiloGone)', () => {
  const p = run([...quest('q_milo', [10, 49, 50], 50),
    dial('lost prophecies', 0),
    info({ id: 'done', actor: 'gilvas', conds: [['04JX3q_milo', 50]] }), // journal >= 50: the after-the-quest line
    info({ id: 'start', actor: 'gilvas', conds: [['04JX0q_milo', 0]], result: 'Journal q_milo 10' }),
    info({ id: 'copies', actor: 'gilvas', conds: [['04JX3q_milo', 10]], result: 'Journal q_milo 50\nJournal q_milo 49' }),
    npc('gilvas'), ...hall('gilvas')]).byId.q_milo;
  // The old planner kept the LAST write (49) and planned stage 50 as a step of its own, where the
  // ">= 50" line answers instead.
  assert.deepEqual(stagesOf(p), [['talk', 10], ['talk', 49]]);
  assert.equal(p.complete, true);
});

test('OT3-882: disposition counts the faction term and what played lines did to it (A2_6_Incarnate 20: PCRaiseRank, Sakiran +9; MS_EstateSale: ModDisposition -50)', () => {
  const p = run([...quest('q_needle', [10, 20, 30], 30), fact('tribe', [5, 6, 7], [['tribe', 3]]),
    dial('third trial', 0), info({ id: 'belt', actor: 'sul', conds: [['04JX0q_needle', 0]], result: 'PCRaiseRank\nJournal q_needle 10' }),
    dial('eye of the needle', 0),
    info({ id: 'warm', faction: 'tribe', disposition: 50, conds: [['04JX3q_needle', 10]], result: 'Journal q_needle 20\nModDisposition -50' }),
    info({ id: 'cool', faction: 'tribe', disposition: 30, conds: [['04JX3q_needle', 10]], result: 'Journal q_needle 20' }),
    dial('teeth of the wind', 0),
    info({ id: 'teeth', actor: 'sak', disposition: 60, conds: [['04JX3q_needle', 20]], result: 'Journal q_needle 30' }),
    npc('sul', { faction: 'tribe', rank: 5 }), npc('sak', { faction: 'tribe' }), ...hall('sul', 'sak')]).byId.q_needle;
  // Joined at the first rank by the speaker's PCRaiseRank: 45 + (0.5 * 0 + 1) * 3 * 3 = 54 >= 50,
  // so the disposition-50 line answers (the old planner wanted the 30 one: 45 < 50).
  assert.equal(p.steps[1].npc, 'sak');
  assert.equal(p.steps[1].expectInfo, 'warm');
  assert.deepEqual(p.steps[1].seams, []);
  // Its ModDisposition -50 leaves her at 4: the next line needs its seam again (+60).
  assert.deepEqual(p.steps[2].seams, [{ k: 'disposition', npc: 'sak', value: 60 }]);
  const low = run([...quest('q_low', [10, 20], 20),
    dial('husband', 0), info({ id: 'rude', actor: 'arnsa', result: 'ModDisposition -50\nJournal q_low 10' }),
    dial('item', 0), info({ id: 'sell', actor: 'arnsa', disposition: 70, conds: [['04JX3q_low', 10]], result: 'Journal q_low 20' }),
    npc('arnsa', { female: true }), ...hall('arnsa')]).byId.q_low;
  assert.deepEqual(low.steps[1].seams, [{ k: 'disposition', npc: 'arnsa', value: 75 }]); // 45 - 50 = -5: +75 reaches 70
});

test('OT3-882: the greeting answers before a topic is asked, and its result runs (B7_DrathaHort 30: ModDisposition -25; A2_3_CorprusCure 15: it opens a choice)', () => {
  // Dratha's first greeting to a man lowers her by 25: 45 - 25 = 20, so of her two Hortator lines
  // the disposition-0 one answers (the old planner wanted the disposition-40 one: 45 >= 40).
  const dra = run([...quest('q_dra', [30], 30),
    dial('greeting 5', 2),
    info({ id: 'g-first', actor: 'dratha', conds: [['01440', 0], ['01630', 0]], result: 'ModDisposition -25' }), // SameSex == 0, TalkedToPC == 0
    info({ id: 'g-again', actor: 'dratha', conds: [['01440', 0]], result: 'ModDisposition -10' }),
    dial('telvanni hortator', 0),
    info({ id: 'warm', actor: 'dratha', disposition: 40, conds: [['01440', 0]], result: 'Journal q_dra 30\nGoodbye' }),
    info({ id: 'cold', actor: 'dratha', conds: [['01440', 0]], result: 'Journal q_dra 30\nGoodbye' }),
    npc('dratha', { female: true }), ...hall('dratha')]).byId.q_dra;
  assert.equal(dra.steps[0].expectInfo, 'cold');
  assert.equal(dra.steps[0].mayAnswerFirst, undefined);
  // Divayth Fyr: holding the piece, his greeting opens a choice, so the topic cannot be asked;
  // stage 15 is that greeting's choice 1.
  const fyr = run([...quest('q_piece', [15], 15),
    dial('greeting 1', 2),
    info({ id: 'g-gift', actor: 'fyr', conds: [['01500', 1], ['05IX3piece', 1]], result: 'Journal q_piece 15' }),
    info({ id: 'g-open', actor: 'fyr', conds: [['04JX1q_piece', 10], ['05IX3piece', 1]], result: 'Choice "Gift" 1 "Show" 2' }), // journal != 10, item >= 1
    info({ id: 'g-plain', actor: 'fyr' }),
    dial('dwemer piece', 0),
    info({ id: 't-gift', actor: 'fyr', conds: [['01500', 1]], result: 'Journal q_piece 15' }),
    info({ id: 't-open', actor: 'fyr', conds: [['05IX0piece', 1]], result: 'Choice "Gift" 1 "Show" 2' }),
    npc('fyr'), ...hall('fyr')]).byId.q_piece;
  assert.equal(fyr.steps[0].topic, null);
  assert.equal(fyr.steps[0].expectInfo, 'g-open');
  assert.deepEqual(fyr.steps[0].choices, [{ n: 1, expectInfo: 'g-gift' }]);
  assert.deepEqual(fyr.steps[0].seams, [{ k: 'item', id: 'piece', n: 1 }]);
});

test('OT3-882: a greeting that ends the talk is stopped by a seam -- another quest\'s later stage fails its filter, or an earlier line is made to answer (MS_Warlords, Tienius Delitian)', () => {
  const p = run([...quest('q_ask', [10], 10), ...quest('q_war', [10, 50], 50), ...quest('q_hunt', [50, 100], 100),
    dial('greeting 1', 2),
    info({ id: 'g-busy', actor: 'felvan', conds: [['04JX4q_war', 50]], result: 'Goodbye' }), // journal q_war < 50
    info({ id: 'g-known', actor: 'tien', conds: [['04JX3q_hunt', 100]] }), // journal q_hunt >= 100: he talks
    info({ id: 'g-excuse', actor: 'tien', result: 'Goodbye' }),
    dial('scared', 0), info({ id: 'f-ask', actor: 'felvan', conds: [['04JX0q_ask', 0]], result: 'Journal q_ask 10' }),
    npc('felvan'), npc('tien'), ...hall('felvan', 'tien'),
  ]).byId.q_ask;
  assert.deepEqual(p.steps[0].seams, [{ k: 'journal', quest: 'q_war', value: 50 }]);
  const t = run([...quest('q_tien', [1], 1), ...quest('q_hunt', [50, 100], 100),
    dial('greeting 1', 2),
    info({ id: 'g-known', actor: 'tien', conds: [['04JX3q_hunt', 100]] }),
    info({ id: 'g-excuse', actor: 'tien', result: 'Goodbye' }),
    dial('official matter', 0), info({ id: 'm', actor: 'tien', result: 'Journal q_tien 1' }),
    npc('tien'), ...hall('tien')]).byId.q_tien;
  assert.deepEqual(stagesOf(t), [['talk', 1]]);
  assert.deepEqual(t.steps[0].seams, [{ k: 'journal', quest: 'q_hunt', value: 100 }]);
});

test('OT3-882: a line an earlier one always answers before is never planned (A2_4_MiloPrisonSafe: Duldrar Saren\'s low-rank Temple greetings come first)', () => {
  const p = run([...quest('q_prison', [100], 100),
    dial('greeting 1', 2),
    info({ id: 'low-first', actor: 'duldrar', pcFaction: 'temple', pcRank: 4, conds: [['01630', 0]], result: 'ModDisposition -10' }),
    info({ id: 'low', actor: 'duldrar', pcFaction: 'temple', pcRank: 4, result: 'ModDisposition -10' }),
    info({ id: 'high-first', actor: 'duldrar', pcFaction: 'temple', pcRank: 9, conds: [['01630', 0]], result: 'Journal q_prison 100' }),
    info({ id: 'high', actor: 'duldrar', pcFaction: 'temple', pcRank: 9 }),
    npc('duldrar'), ...hall('duldrar')]).byId.q_prison;
  // The old planner asked for Temple rank 10 and the high-rank line; any rank that passes it passes
  // the low-rank line (PC rank >= 4, the same TalkedToPC filter) before it.
  assert.equal(p.class, 'unplayable');
  assert.ok(!p.steps.some((x: Step) => x.act === 'talk'), JSON.stringify(p.steps));
  srcMatch(p.steps.find((x: Step) => x.act === 'hook')?.why ?? '', /INFO low-first always answers before INFO high-first/);
  // ... unless another speaker fits the line and has no such earlier line of its own.
  const guards = run([...quest('q_booze', [30], 30),
    dial('booze', 0),
    info({ id: 'falx-any', actor: 'falx' }),
    info({ id: 'guard-ask', faction: 'legion', result: 'Journal q_booze 30' }),
    npc('falx', { faction: 'legion' }), npc('gaea', { faction: 'legion' }), ...hall('falx', 'gaea')]).byId.q_booze;
  assert.equal(guards.steps[0].npc, 'gaea');
});

test('OT3-882: INFOs follow the engine order across files -- a plugin\'s INFO goes where its PNAM puts it, not at the end', () => {
  const dir = tmpDir('questplans-order-');
  const master = [...quest('q_order', [10], 10), dial('topic', 0), info({ id: 'plain', actor: 'npc1' }), npc('npc1'), ...hall('npc1')];
  const plugin = [dial('topic', 0), info({ id: 'first', actor: 'npc1', prev: '', result: 'Journal q_order 10' })]; // PNAM '': first
  writeFileSync(join(dir, 'Master.esm'), Buffer.concat([header(), ...master]));
  writeFileSync(join(dir, 'Plugin.esp'), Buffer.concat([header(), ...plugin]));
  const out = join(dir, 'out');
  const r = spawnSync(process.execPath, [TOOL, '--out-dir', out, join(dir, 'Master.esm'), join(dir, 'Plugin.esp')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const p = JSON.parse(readFileSync(join(out, 'plans.json'), 'utf8')).plans.find((x: { id: string }) => x.id === 'q_order');
  // In file order 'plain' (no filter) came first and would answer instead.
  assert.equal(p.steps[0].expectInfo, 'first');
  assert.equal(p.steps[0].mayAnswerFirst, undefined);
});

test('OT3-884: a kill step whose script ForceGreetings marks the greeting it plays as forced (FG_Vas 70, then Ulyne\'s 80)', () => {
  const p = run([...quest('q_vas', [50, 70, 80], 80),
    dial('fight together', 0), info({ id: 'follow', actor: 'ulyne', conds: [['04JX0q_vas', 0]], result: 'Journal q_vas 50\nAiFollow Player 0 0 0 0 0 0 0 0 0' }),
    dial('greeting 5', 2), info({ id: 'done', actor: 'ulyne', conds: [['04JX4q_vas', 80], ['06DX3daris', 1]], result: 'Journal q_vas 80' }), // journal < 80, dead daris >= 1
    scpt('ulynefollow', 'Begin ulyneFollow\nif ( GetJournalIndex q_vas >= 80 )\n  return\nendif\nif ( GetCurrentAiPackage == 3 )\n  if ( GetDeadCount "daris" > 0 )\n    Journal q_vas 70\n    AiWander 256 0 0 40 20 20 0 0 0 0 0 0\n    ForceGreeting\n  endif\nendif\nEnd'),
    npc('ulyne', { script: 'ulyneFollow' }), npc('daris'), ...hall('ulyne', 'daris')]).byId.q_vas;
  assert.deepEqual(stagesOf(p), [['talk', 50], ['kill', 70], ['talk', 80]]);
  assert.equal(p.steps[1].forceGreets, 'ulyne');
  assert.equal(p.steps[2].forced, true);
  assert.equal(p.steps[0].forced, undefined);
});

test('OT3-884: a stage whose seam kills a later step\'s speaker is another branch (FG_AlofsFarm 15: "Alof is dead", then Alof\'s 30)', () => {
  const p = run([...quest('q_alof', [10, 15, 30, 100], 100),
    dial('orcs', 0),
    info({ id: 'dead', actor: 'eydis', conds: [['06DX2alof', 0]], result: 'Journal q_alof 15' }), // dead alof > 0
    info({ id: 'go', actor: 'eydis', conds: [['04JX0q_alof', 0]], result: 'Journal q_alof 10' }),
    info({ id: 'where', actor: 'alof', conds: [['04JX3q_alof', 10]], result: 'Journal q_alof 30' }),
    dial('reward', 0), info({ id: 'paid', actor: 'eydis', conds: [['04JX3q_alof', 15]], result: 'Journal q_alof 100' }),
    npc('eydis'), npc('alof'), ...hall('eydis', 'alof')]).byId.q_alof;
  assert.deepEqual(stagesOf(p), [['talk', 10], ['talk', 30], ['talk', 100]]);
  srcMatch(whyOf(p)[15] ?? '', /alof's death leaves stage 30 no speaker/);
  for (const s of p.steps as Step[]) assert.ok(!(s.seams ?? []).some((x) => x.k === 'dead' && x.npc === 'alof'), 'no step kills the speaker of a later one');
});

test('OT3-884: a dead seam that must kill n bodies names every spot they stand at, across cells (FG_RatHunt: house and storage)', () => {
  const t = run([...quest('q_rats', [100], 100),
    dial('cave rat', 0), info({ id: 'paid', actor: 'drarayne', conds: [['06DX3rat_x', 3]], result: 'Journal q_rats 100' }),
    npc('drarayne'), record('CREA', [['NAME', z('rat_x')]]), ...hall('drarayne'),
    cell('House', [['rat_x', 1, 2, 3]]), cell('Storage', [['rat_x', 4, 5, 6], ['rat_x', 7, 8, 9]]), record('DOOR', [['NAME', z('st_door')]])]);
  const dead = t.byId.q_rats.steps[0].seams.find((x: { k: string }) => x.k === 'dead');
  assert.equal(dead.n, 3);
  assert.equal(dead.cell, 'house');
  assert.deepEqual(dead.spots.map((x: { cell: string; pos: number[] }) => [x.cell, x.pos]), [['house', [1, 2, 3]], ['storage', [4, 5, 6]], ['storage', [7, 8, 9]]]);
  assert.ok(t.cells.storage, 'the other spot\'s cell is in the cell table (the runner travels there)');
  // One body needs no spots.
  const one = run([...quest('q_one', [100], 100),
    dial('cave rat', 0), info({ id: 'paid', actor: 'drarayne', conds: [['06DX3rat_y', 1]], result: 'Journal q_one 100' }),
    npc('drarayne'), record('CREA', [['NAME', z('rat_y')]]), ...hall('drarayne'), cell('House', [['rat_y', 1, 2, 3]]), cell('Storage', [['rat_y', 4, 5, 6]])]);
  assert.equal(one.byId.q_one.steps[0].seams.find((x: { k: string }) => x.k === 'dead').spots, undefined);
});

test('OT3-888: a stage the path takes instead that casts the same shadow is another branch too (B4_KillWarLovers: 35, then 40, before Han-Ammu\'s 41)', () => {
  // Han-Ammu's "want to be ashkhan": "journal >= 35" answers first; then the choice lines. Without
  // 35 (show the robe) the path took 40 (give it, below disposition 90), which is >= 35 as well.
  const p = run([...quest('q_war', [5, 35, 40, 41, 50], 50), ...quest('q_robe', [1], 1),
    dial('war', 0), info({ id: 'start', actor: 'han', conds: [['04JX0q_war', 0]], result: 'Journal q_war 5' }),
    dial('ashkhan', 0),
    info({ id: 'done', actor: 'han', conds: [['04JX3q_war', 35]] }),
    // Showing it (disposition 50) pleases him by 40: at 90, his "give" line at disposition 90 answers
    // choice 1 first, so the first path skips 40; without 35 he stays at 45 and 40 is the path.
    info({ id: 'show', actor: 'han', disposition: 50, conds: [['04JX3q_war', 5], ['01500', 2]], result: 'Journal q_war 35\nModDisposition 40' }),
    info({ id: 'give90', actor: 'han', disposition: 90, conds: [['04JX3q_war', 5], ['01500', 1], ['04JX3q_robe', 1]], result: 'Journal q_war 41' }),
    info({ id: 'give', actor: 'han', conds: [['04JX3q_war', 5], ['01500', 1], ['04JX3q_robe', 1]], result: 'Journal q_war 40' }),
    info({ id: 'open', actor: 'han', conds: [['04JX3q_war', 5]], result: 'Choice "Give" 1 "Show" 2' }),
    dial('nerevarine', 0), info({ id: 'name', actor: 'han', conds: [['04JX3q_war', 41]], result: 'Journal q_war 50' }),
    npc('han'), ...hall('han')]).byId.q_war;
  // The planner before OT3-888 kept 35 and asked 41 with "done" as mayAnswerFirst (its retry
  // without 35 took 40, still shadowed, and gave up).
  assert.deepEqual(stagesOf(p), [['talk', 5], ['talk', 41], ['talk', 50]]);
  assert.equal(p.steps[1].expectInfo, 'open');
  assert.deepEqual(p.steps[1].choices, [{ n: 1, expectInfo: 'give90' }]);
  assert.equal(p.steps[1].mayAnswerFirst, undefined);
  srcMatch(whyOf(p)[35] ?? '', /another branch .* INFO done answer stage 41 first/);
  srcMatch(whyOf(p)[40] ?? '', /another branch .* INFO done answer stage 41 first/);
});

test('OT3-888: a topic only the first conversation can ask is firstTalk (A2_4_MiloPrisonSafe: the Grand Inquisitor\'s later greetings are SetFight and Goodbye)', () => {
  const p = run([...quest('q_auth', [100], 100),
    dial('greeting 1', 2),
    info({ id: 'first', actor: 'inq', conds: [['01630', 0]] }), // TalkedToPC == 0
    info({ id: 'later', actor: 'inq', result: 'SetFight 100\nGoodbye' }),
    dial('authorization', 0), info({ id: 'ok', actor: 'inq', result: 'Journal q_auth 100' }),
    npc('inq'), ...hall('inq')]).byId.q_auth;
  assert.deepEqual(stagesOf(p), [['talk', 100]]);
  assert.equal(p.steps[0].firstTalk, true);
  // A speaker whose later greetings let the talk go on is not.
  const q = run([...quest('q_auth', [100], 100),
    dial('greeting 1', 2), info({ id: 'first', actor: 'inq', conds: [['01630', 0]] }), info({ id: 'later', actor: 'inq' }),
    dial('authorization', 0), info({ id: 'ok', actor: 'inq', result: 'Journal q_auth 100' }),
    npc('inq'), ...hall('inq')]).byId.q_auth;
  assert.equal(q.steps[0].firstTalk, undefined);
});

test('OT3-888: a journal nothing in the load order writes is orphan, not a lost path (FG_Sanit)', () => {
  const t = run([...quest('q_cut', [10, 100], 100), ...world()]);
  assert.equal(t.byId.q_cut.orphan, true);
  assert.deepEqual(t.byId.q_cut.steps, []);
  assert.equal(t.byId.q_debt.orphan, undefined);
});

test('OT3-896: a speaker whose Hello voice line ForceGreets on the first meeting is helloGreets (the Grand Inquisitor, Hlireni Indavel)', () => {
  const recs = (helloActor: string, extra: Buffer[] = []) => [...quest('q_auth', [50, 100], 100),
    dial('hello', 1),
    info({ id: 'hl_force', actor: helloActor, conds: [['01630', 0]], result: ';first meeting\nForceGreeting' }), // TalkedToPC == 0
    info({ id: 'hl_plain', actor: helloActor }),
    dial('greeting 1', 2), info({ id: 'gr', actor: 'inq', conds: [['04JX0q_auth', 0]], result: 'Journal q_auth 50' }),
    dial('authorization', 0), info({ id: 'ok', actor: 'inq', conds: [['04JX3q_auth', 50]], result: 'Journal q_auth 100' }),
    npc('inq'), npc('other'), ...extra, ...hall('inq', 'other')];
  const p = run(recs('inq')).byId.q_auth;
  assert.deepEqual(stagesOf(p), [['talk', 50], ['talk', 100]]);
  // The first talk with him: the greeting step is the one his Hello plays (forced, as a script's
  // ForceGreeting); the second talk is after TalkedToPC, when the line no longer answers.
  assert.equal(p.steps[0].helloGreets, 'hl_force');
  assert.equal(p.steps[0].forced, true);
  assert.equal(p.steps[1].helloGreets, undefined);
  // Another speaker's line, or a commented-out ForceGreeting (Je Tee's), is not his.
  const q = run(recs('other')).byId.q_auth;
  assert.equal(q.steps[0].helloGreets, undefined);
  assert.equal(q.steps[0].forced, undefined);
  const r = run([...quest('q_auth', [50, 100], 100),
    dial('hello', 1), info({ id: 'hl_off', actor: 'inq', conds: [['01630', 0]], result: ';ForceGreeting' }),
    dial('greeting 1', 2), info({ id: 'gr', actor: 'inq', conds: [['04JX0q_auth', 0]], result: 'Journal q_auth 50' }),
    dial('authorization', 0), info({ id: 'ok', actor: 'inq', conds: [['04JX3q_auth', 50]], result: 'Journal q_auth 100' }),
    npc('inq'), ...hall('inq')]).byId.q_auth;
  assert.equal(r.steps[0].helloGreets, undefined);
});

test('OT3-2308: another quest\'s line that answers first is stopped by a stage of that quest, for a topic and for a greeting (EB_Pest 10 "latest rumors" behind BM_Rumors, the Imperial Cult greetings)', () => {
  const p = run([...quest('q_pest', [10], 10), ...quest('q_rum', [10, 50], 50),
    dial('latest rumors', 0),
    info({ id: 'r-fort', conds: [['04JX4q_rum', 50]], result: 'Journal q_rum 10' }), // journal q_rum < 50, anybody
    info({ id: 'r-rats', actor: 'aud', conds: [['04JX0q_pest', 0]], result: 'Journal q_pest 10' }),
    npc('aud'), ...hall('aud')]).byId.q_pest;
  assert.deepEqual([p.steps[0].expectInfo, p.steps[0].seams, p.steps[0].mayAnswerFirst], ['r-rats', [{ k: 'journal', quest: 'q_rum', value: 50 }], undefined]);
  const g = run([...quest('q_two', [1], 1), ...quest('q_one', [1, 50], 50),
    dial('greeting 5', 2),
    info({ id: 'g-one', actor: 'syn', conds: [['04JX4q_one', 1]], result: 'Choice "Ready" 1' }),
    info({ id: 'g-two', actor: 'syn', conds: [['04JX4q_two', 1]], result: 'Journal q_two 1' }),
    npc('syn'), ...hall('syn')]).byId.q_two;
  assert.deepEqual([g.steps[0].expectInfo, g.steps[0].seams, g.steps[0].mayAnswerFirst], ['g-two', [{ k: 'journal', quest: 'q_one', value: 1 }], undefined]);
  // The plan's own quest is never moved to make room: the hint stays and the run decides.
  const own = run([...quest('q_own', [10, 20], 20),
    dial('work', 0),
    info({ id: 'w-late', actor: 'syn', conds: [['04JX5q_own', 15]], result: 'Journal q_own 10' }), // journal q_own <= 15
    info({ id: 'w-next', actor: 'syn', conds: [['04JX0q_own', 10]], result: 'Journal q_own 20' }),
    npc('syn'), ...hall('syn')]).byId.q_own;
  assert.ok(own.steps.every((x: { seams?: { k: string }[] }) => !(x.seams ?? []).some((s) => s.k === 'journal')), JSON.stringify(own.steps));
});

test('OT3-2308: a legionary who sends us away for being out of uniform gets the uniform\'s own global first (Imperial Legion: every order)', () => {
  const p = run([...quest('q_orders', [10], 10),
    dial('greeting 1', 2),
    info({ id: 'g-uniform', faction: 'legion', pcFaction: 'legion', conds: [['01475', 1], ['02fX0wearinglegionuni', 0]], result: 'ModDisposition -5\nGoodbye' }), // rank difference <= 1
    info({ id: 'g-plain', actor: 'darius' }),
    dial('orders', 0), info({ id: 'o', actor: 'darius', pcFaction: 'legion', result: 'Journal q_orders 10' }),
    fact('legion', [0]), npc('darius', { faction: 'legion', rank: 3 }), ...hall('darius')]).byId.q_orders;
  assert.deepEqual(p.steps[0].seams, [{ k: 'faction', id: 'legion', rank: 1 }, { k: 'global', name: 'wearinglegionuni', value: 1 }]);
});

test('OT3-2308: a readmission is asked of a speaker of that faction whose greeting lets us ask, through that faction\'s own opener (Morag Tong, Imperial Cult)', () => {
  const p = run([
    dial('greeting 5', 2), info({ id: 'g-bye', actor: 'adu', result: 'Goodbye' }), info({ id: 'g-any' }),
    dial('make amends', 0),
    info({ id: 'thief-ask', faction: 'thieves', conds: [['01390', 1]], result: 'Choice "Pay" 1' }),
    info({ id: 'thief-paid', faction: 'thieves', conds: [['01500', 1]], result: 'PCClearExpelled' }),
    info({ id: 'cult-paid', faction: 'cult', conds: [['01500', 1]], result: 'PCClearExpelled' }),
    info({ id: 'cult-ask', faction: 'cult', conds: [['01390', 1]], result: 'Choice "Pay" 1' }),
    fact('thieves', [0]), fact('cult', [0]), npc('jim', { faction: 'thieves' }), npc('adu', { faction: 'cult' }), npc('crito', { faction: 'cult' }), ...hall('jim', 'adu', 'crito')]).byId;
  const cult = p['readmit:cult'].steps[0];
  assert.deepEqual([cult.npc, cult.expectInfo, cult.choices], ['crito', 'cult-ask', [{ n: 1, expectInfo: 'cult-paid' }]]);
  assert.equal(p['readmit:thieves'].steps[0].expectInfo, 'thief-ask');
});

test('OT3-2378: a line only a vampire hears makes the character one, of the clan the line or its speaker names (VA_VampChild, VA_VampDust)', () => {
  const p = run([...quest('q_clan', [10, 20], 20), ...quest('q_any', [1], 1), ...quest('q_own', [1], 1),
    dial('greeting 5', 2), info({ id: 'g-dead', actor: 'raxle', conds: [['01601', 1]], result: 'Goodbye' }), info({ id: 'g-any' }), // PcVampire != 1
    dial('errand', 0),
    info({ id: 'e-one', actor: 'raxle', conds: [['04JX0q_clan', 0], ['01600', 1], ['02sX0vampclan', 2]], result: 'Journal q_clan 10' }),
    info({ id: 'e-two', actor: 'raxle', conds: [['04JX0q_clan', 10], ['01600', 1]], result: 'Journal q_clan 20' }),
    dial('dust', 0), info({ id: 'd', actor: 'siri', conds: [['01600', 1]], result: 'Journal q_any 1' }),
    dial('blood', 0), info({ id: 'b', actor: 'dhau', conds: [['01600', 1]], result: 'Journal q_own 1' }),
    fact('clan quarra', [0]), npc('raxle'), npc('siri'), npc('dhau', { faction: 'clan quarra' }), ...hall('raxle', 'siri', 'dhau')]).byId;
  assert.deepEqual(p.q_clan.steps.map((s: { seams: object[] }) => s.seams), [[{ k: 'vampire', clan: 'berne' }], []], 'once is enough, and it opens the greeting');
  assert.deepEqual([p.q_any.steps[0].seams, p.q_own.steps[0].seams], [[{ k: 'vampire', clan: 'aundae' }], [{ k: 'vampire', clan: 'quarra' }]]);
  assert.equal(p.q_clan.class, 'seams');
});

test('OT3-2308: a speaker whose own script hides them until another quest\'s stage is met at that stage (CO_13a 60: Constans Atrius is not in the shrine before CO_9 10)', () => {
  const recs = (q: string) => [...quest('q_end', [60], 60), ...quest('q_nine', [10, 50], 50),
    scpt('constans', `begin constans\nshort enabled\nif ( enabled == 0 )\nif ( GetDisabled == 0 )\nif ( GetJournalIndex "${q}" < 10 )\nDisable\nendif\nendif\nendif\nif ( enabled == 0 )\nif ( GetDisabled == 1 )\nif ( GetJournalIndex "${q}" >= 10 )\nEnable\nset enabled to 1\nendif\nendif\nendif\nend`),
    dial('greeting 1', 2), info({ id: 'g', actor: 'con', conds: [['04JX4q_end', 60]], result: 'Journal q_end 60' }),
    npc('con', { script: 'constans' }), ...hall('con')];
  assert.deepEqual(run(recs('q_nine')).byId.q_end.steps[0].seams, [{ k: 'journal', quest: 'q_nine', value: 10 }]);
  assert.deepEqual(run(recs('q_end')).byId.q_end.steps[0].seams, [], 'the plan\'s own quest is not moved for it');
});

// ---- the planner against the engine's own rules (the quest matrix of 2026-12-22: 46 plans stopped where the game's rules stop them)
type P = { act: string; stage: number; npc: string; topic: string | null; expectInfo: string; choices: { n: number; expectInfo: string }[]; seams: { k: string; [x: string]: unknown }[]; mayAnswerFirst?: string[]; [x: string]: unknown };
const stepsOf = (p: { steps: P[] }) => p.steps.map((s) => [s.act, s.stage]);

test('"Not ID x" means "not x" whatever it is compared with (filter.cpp Type_Inverted): rules_telvanni was asked of the one Telvanni who never answers it', () => {
  const p = run([...quest('q_rules', [1], 1), dial('rules', 0), info({ id: 'r', faction: 'telv', conds: [['07XX0aqueen', 0]], result: 'Journal q_rules 1' }),
    fact('telv', [0]), npc('aqueen', { faction: 'telv' }), npc('mage', { faction: 'telv' }), ...hall('aqueen', 'mage')]).byId;
  assert.equal(p.q_rules.steps[0].npc, 'mage');
});

test('an earlier line with no Choice filter answers a choice too (ht_odirniran 60: Milyn Faram says goodbye once his first line wrote 50)', () => {
  const p = run([...quest('q_od', [50, 60], 60), dial('od', 0),
    info({ id: 'late', actor: 'milyn', conds: [['04JX3q_od', 50]], result: 'Goodbye' }),
    info({ id: 'open', actor: 'milyn', result: 'Journal q_od 50\nChoice "Listen" 2' }),
    info({ id: 'told', actor: 'milyn', conds: [['01500', 2]], result: 'Journal q_od 60' }),
    npc('milyn'), ...hall('milyn')]).byId.q_od;
  assert.ok(!p.steps.some((s: P) => s.choices?.some((c) => c.expectInfo === 'told') && !s.mayAnswerFirst?.includes('late')), JSON.stringify(p.steps));
});

test('a greeting that turns a vampire away by the speaker\'s level sends the plan to a speaker below it (va_vampmarara 10: Berwen)', () => {
  const p = run([...quest('q_vamp', [10], 10), dial('greeting 2', 2), info({ id: 'hiss', conds: [['01603', 1], ['01613', 10]], result: 'Goodbye' }), dial('greeting 9', 2), info({ id: 'hi' }),
    dial('rumors', 0), info({ id: 'v', conds: [['01600', 1]], result: 'Journal q_vamp 10' }), npc('berwen', { level: 12 }), npc('young', { level: 4 }), ...hall('berwen', 'young')]).byId.q_vamp;
  assert.equal(p.steps[0].npc, 'young');
});

test('a disposition seam lifts no further than the line wants when a warmer line comes first, and lowers it when only the cold line will do (ic9_argonian_alms 10, town_tel_vos_ashur)', () => {
  const p = run([...quest('q_alms', [10, 20], 20), ...quest('q_ash', [1], 1),
    dial('alms', 0), info({ id: 'warm', actor: 'kilaya', disposition: 80, conds: [['04JX0q_alms', 10]], result: 'Journal q_alms 20' }), info({ id: 'warm0', actor: 'kilaya', disposition: 80 }),
    info({ id: 'cool', actor: 'kilaya', disposition: 50, conds: [['04JX0q_alms', 0]], result: 'Journal q_alms 10' }),
    dial('goods', 0), info({ id: 'camp', disposition: 30 }), info({ id: 'own', actor: 'ashur', result: 'Journal q_ash 1' }),
    npc('kilaya'), npc('ashur'), ...hall('kilaya', 'ashur')]).byId;
  const first = p.q_alms.steps[0] as P, lift = first.seams.find((x) => x.k === 'disposition')!;
  assert.ok(lift && 45 + Number(lift.value) >= 50 && 45 + Number(lift.value) < 80, JSON.stringify(first.seams));
  assert.equal(first.mayAnswerFirst, undefined);
  const low = (p.q_ash.steps[0] as P).seams.find((x) => x.k === 'disposition')!;
  assert.ok(low && 45 + Number(low.value) < 30, JSON.stringify(p.q_ash.steps[0].seams));
});

test('a line for outsiders is passed by joining, a line about the living by the death (mg_dwarves 10, tg_ss_generosity1, hh_odirniran 50)', () => {
  const p = run([...quest('q_dwarf', [10], 10), ...quest('q_trip', [50], 50),
    dial('duties', 0), info({ id: 'outsider', faction: 'mages', conds: [['01460', 0]] }), info({ id: 'd', actor: 'treb', result: 'Journal q_dwarf 10' }),
    dial('travel', 0), info({ id: 'not yet', actor: 'ved', conds: [['06DX0milyn', 0]] }), info({ id: 't', actor: 'ved', result: 'Journal q_trip 50' }),
    fact('mages', [0]), npc('treb', { faction: 'mages', rank: 5 }), npc('ved'), npc('milyn'), ...hall('treb', 'ved', 'milyn')]).byId;
  assert.deepEqual(p.q_dwarf.steps[0].seams, [{ k: 'faction', id: 'mages', rank: 1 }]);
  assert.deepEqual([p.q_trip.steps[0].seams.map((x: P['seams'][0]) => [x.k, x.npc]), p.q_trip.steps[0].mayAnswerFirst], [[['dead', 'milyn']], undefined]);
});

test('RankRequirement 3 is met with the faction\'s own table for the next rank (mg_advancement 10), and a readmission with the gold it costs (readmit:thieves guild)', () => {
  const p = run([...quest('q_adv', [10], 10),
    dial('advancement', 0), info({ id: 'not ready', faction: 'mages', conds: [['01020', 0]] }), info({ id: 'up', faction: 'mages', pcFaction: 'mages', conds: [['01020', 3]], result: 'Journal q_adv 10' }),
    dial('amends', 0), info({ id: 'poor', faction: 'mages', conds: [['01390', 1], ['05IX4gold_001', 1000], ['02sX2expmages', 2]] }), info({ id: 'ask', faction: 'mages', conds: [['01390', 1], ['02sX2expmages', 2]], result: 'Choice "Pay" 1' }),
    info({ id: 'paid', faction: 'mages', conds: [['01500', 1]], result: 'Player->RemoveItem gold_001 1000\nPCClearExpelled' }),
    fact('mages', [5, 6, 7, 8]), npc('edwinna', { faction: 'mages', rank: 5 }), ...hall('edwinna')]).byId;
  const s = p.q_adv.steps[0] as P;
  assert.equal(s.mayAnswerFirst, undefined);
  assert.ok(!s.seams.some((x) => x.k === 'unsupported'), JSON.stringify(s.seams));
  assert.deepEqual([...new Set(s.seams.map((x) => x.k))].sort(), ['attribute', 'faction', 'reputation', 'skill']);
  assert.ok(p['readmit:mages'].steps[0].seams.some((x: P['seams'][0]) => x.k === 'item' && x.id === 'gold_001' && Number(x.n) >= 1000), JSON.stringify(p['readmit:mages'].steps[0].seams));
});

test('what the plan\'s own lines did counts: a local they set, a speaker they took away, a stage their greeting wrote (merc_calvus 11, hh_ebonydelivery 100, mv_cultistvictim 50)', () => {
  const p = run([...quest('q_hire', [1, 11], 11), ...quest('q_cult', [40, 50], 50), scpt('merc', 'begin merc\nshort companion\nend'),
    dial('hire', 0), info({ id: 'busy', actor: 'calvus', conds: [['03LX0companion', 1]] }), info({ id: 'again', actor: 'calvus', conds: [['04JX0q_hire', 1]], result: 'Journal q_hire 11' }),
    info({ id: 'first', actor: 'calvus', conds: [['04JX0q_hire', 0]], result: 'Set companion to 1\nJournal q_hire 1' }),
    dial('greeting 5', 2), info({ id: 'freed', actor: 'malexa', conds: [['04JX0q_cult', 40]], result: 'Journal q_cult 50' }),
    dial('escape', 0), info({ id: 'e', actor: 'malexa', conds: [['04JX0q_cult', 40]], result: 'Journal q_cult 50' }), dial('cult', 0), info({ id: 'c', actor: 'malexa', conds: [['04JX0q_cult', 0]], result: 'Journal q_cult 40' }),
    npc('calvus', { script: 'merc' }), npc('malexa'), ...hall('calvus', 'malexa')]).byId;
  assert.deepEqual((p.q_hire.steps[1] as P).seams, [{ k: 'local', npc: 'calvus', name: 'companion', value: 0 }]);
  assert.deepEqual([p.q_cult.steps[1].topic, p.q_cult.steps[1].expectInfo], [null, 'freed'], 'the greeting is what writes 50');
});

test('a line that waits for a local below zero, or for a character with no clothes or costly ones, has a hook (merc_calvus_quit, hh_crassius 100, hh_disguisedarmor 50)', () => {
  const p = run([...quest('q_quit', [1], 1), ...quest('q_bare', [100], 100), ...quest('q_rich', [50], 50), scpt('merc', 'begin merc\nfloat minimumprofit\nend'),
    dial('greeting 1', 2), info({ id: 'quit', actor: 'calvus', conds: [['03LX4minimumprofit', 0]], result: 'Journal q_quit 1' }),
    info({ id: 'bare', actor: 'curio', conds: [['01425', 0]], result: 'Journal q_bare 100' }),
    info({ id: 'shabby', actor: 'nem', conds: [['01425', 167]], result: 'Goodbye' }),
    dial('orphan', 0), info({ id: 'o', actor: 'nem', result: 'Journal q_rich 50' }),
    npc('calvus', { script: 'merc' }), npc('curio'), npc('nem'), ...hall('calvus', 'curio', 'nem')]).byId;
  assert.deepEqual(p.q_quit.steps[0].seams, [{ k: 'local', npc: 'calvus', name: 'minimumprofit', value: -1 }]);
  assert.deepEqual(p.q_bare.steps[0].seams, [{ k: 'clothes', value: 0 }]);
  assert.deepEqual(p.q_rich.steps[0].seams, [{ k: 'clothes', value: 168 }]);
});

// ---- the other way through a quest
test('a stage only a character who took the other way can reach gets a plan of its own, played from the start with no hook on its journal (hh_bankfraud 100/110, il_courtesy 100/110)', () => {
  const p = run([...quest('q_fraud', [10, 50, 60, 65, 100, 110], 110), dial('orders', 0),
    info({ id: 'told all', actor: 'odral', conds: [['04JX3q_fraud', 60]], result: 'Journal q_fraud 110' }),
    info({ id: 'told some', actor: 'odral', conds: [['04JX3q_fraud', 50]], result: 'Journal q_fraud 100' }),
    info({ id: 'job', actor: 'odral', conds: [['04JX0q_fraud', 0]], result: 'Journal q_fraud 10' }),
    dial('vault', 0), info({ id: 'more', actor: 'baren', conds: [['04JX0q_fraud', 50]], result: 'Journal q_fraud 60' }), info({ id: 'most', actor: 'baren', conds: [['04JX0q_fraud', 60]], result: 'Journal q_fraud 65' }), info({ id: 'some', actor: 'baren', conds: [['04JX0q_fraud', 10]], result: 'Journal q_fraud 50' }),
    npc('odral'), npc('baren'), ...hall('odral', 'baren')]).byId;
  assert.deepEqual(stepsOf(p.q_fraud), [['talk', 10], ['talk', 50], ['talk', 60], ['talk', 65], ['talk', 110]]);
  const other = p['q_fraud+100'];
  assert.ok(other, Object.keys(p).join());
  assert.deepEqual([other.kind, other.quest, stepsOf(other)], ['quest', 'q_fraud', [['talk', 10], ['talk', 50], ['talk', 100]]]);
  assert.ok(![...p.q_fraud.steps, ...other.steps].some((s: P) => s.mayAnswerFirst || s.seams.length), 'nothing of it is a hook');
  assert.match(p.q_fraud.skipped.find((x: { stage: number }) => x.stage === 100).why, /q_fraud\+100/);
});

test('a stage no way reaches in the game\'s own rules is said to be so, and is not asked for (ht_odirniran 60)', () => {
  const p = run([...quest('q_od', [50, 60, 100], 100), dial('od', 0),
    info({ id: 'late', actor: 'milyn', conds: [['04JX3q_od', 50]], result: 'Goodbye' }),
    info({ id: 'told', actor: 'milyn', conds: [['01500', 2]], result: 'Journal q_od 60' }),
    info({ id: 'open', actor: 'milyn', result: 'Journal q_od 50\nChoice "Listen" 2' }),
    dial('end', 0), info({ id: 'e', actor: 'aryon', conds: [['04JX3q_od', 50]], result: 'Journal q_od 100' }),
    npc('milyn'), npc('aryon'), ...hall('milyn', 'aryon')]).byId;
  assert.deepEqual(stepsOf(p.q_od), [['talk', 50], ['talk', 100]]);
  assert.match(p.q_od.skipped.find((x: { stage: number }) => x.stage === 60).why, /no way.*late/);
  assert.equal(p['q_od+60'], undefined);
});

// ---- what the runner is asked to do beyond one line in one talk
test('a line behind a random one is asked for again, a line that writes the same stage counts as it (hospitality_papers, town_balmora 5; bm_morale 55)', () => {
  const p = run([...quest('q_rnd', [1], 1), ...quest('q_mor', [55], 55),
    dial('advice', 0), info({ id: 'dice', actor: 'dahni', conds: [['02fX4random100', 50]] }), info({ id: 'adv', actor: 'dahni', conds: [['02fX4random100', 70]], result: 'Journal q_rnd 1' }),
    dial('booze', 0), info({ id: 'thanks', actor: 'guard', result: 'Journal q_mor 55' }), info({ id: 'fine', actor: 'guard', result: 'Journal q_mor 55' }),
    npc('dahni'), npc('guard'), ...hall('dahni', 'guard')]).byId;
  const r = p.q_rnd.steps[0] as P, m = p.q_mor.steps[0] as P;
  assert.deepEqual([r.again, r.mayAnswerFirst, r.seams], [true, undefined, []]);
  const said = [m.expectInfo, ...((m.sameInfo as string[] | undefined) ?? [])].sort();
  assert.ok(said.includes('thanks'), said.join());
  assert.equal(m.mayAnswerFirst, undefined);
});

test('a topic whose speaker turns the character away at the next talk is asked in the same one (va_vampcurse 30: Mastrius at exactly 20)', () => {
  const p = run([...quest('q_curse', [10, 20, 30], 30), dial('greeting 2', 2),
    info({ id: 'g1', actor: 'mast', conds: [['04JX4q_curse', 20]], result: 'Journal q_curse 10' }), info({ id: 'g2', actor: 'mast', conds: [['04JX2q_curse', 20]] }), info({ id: 'die', result: 'StartCombat Player\nGoodbye' }),
    dial('prison', 0), info({ id: 'a', actor: 'mast', conds: [['04JX0q_curse', 10]], result: 'Journal q_curse 20' }),
    dial('escape', 0), info({ id: 'b', actor: 'mast', conds: [['04JX4q_curse', 30]], result: 'Journal q_curse 30' }), npc('mast'), ...hall('mast')]).byId.q_curse;
  assert.deepEqual(stepsOf(p), [['talk', 10], ['talk', 30]]);
  assert.deepEqual([p.steps[1].topic, p.steps[1].before], ['escape', [{ stage: 20, topic: 'prison', expectInfo: 'a', choices: [] }]]);
});

test('a speaker a script puts at one of several places has them all, a victim a script brings has the place and the order (co_9 50: Carnius Magius; tg_killienith 100: Ranes Ienith; ms_badpets 150)', () => {
  const p = run([...quest('q_nine', [10, 50], 50), ...quest('q_kill', [100], 100), ...quest('q_rats', [150], 150),
    scpt('timer', 'begin timer\nshort initialized\nshort loc\nif ( initialized == 0 )\nif ( GetJournalIndex "q_nine" >= 10 )\nset loc to Random 2\nif ( loc == 0 )\n"carnius"->PositionCell 9000 100 5 0 "Woods"\nelseif ( loc == 1 )\n"carnius"->PositionCell 17000 100 5 0 "Plain"\nendif\nset initialized to 1\nendif\nendif\nend'),
    scpt('navilscript', 'begin navilscript\nif ( OnDeath == 1 )\nPlaceAtPC "ranes" 1 128 1\nendif\nend'),
    dial('report', 0), info({ id: 'r10', actor: 'carnius', conds: [['04JX0q_nine', 0]], result: 'Journal q_nine 10' }), info({ id: 'r50', actor: 'carnius', conds: [['04JX0q_nine', 10]], result: 'Journal q_nine 50' }),
    dial('ienith', 0), info({ id: 'both', actor: 'stacey', conds: [['06DX3ranes', 1], ['06DX3navil', 1]], result: 'Journal q_kill 100' }),
    dial('sale', 0), info({ id: 'buy', actor: 'rerlas', conds: [['01501', 9]], result: 'PlaceAtPC, rat, 1, 256, 0' }), info({ id: 'six', actor: 'rerlas', conds: [['06DX3rat', 6]], result: 'Journal q_rats 150' }),
    npc('carnius'), npc('stacey'), npc('rerlas'), npc('navil', { script: 'navilscript' }), npc('ranes'), npc('rat'), ...hall('carnius', 'stacey', 'rerlas'), cell('Villa', [['navil', 1, 2, 3]])]).byId;
  assert.deepEqual((p.q_nine.steps[1].spots as { cell: string }[]).map((x) => x.cell), ['1,0', '2,0']);
  assert.deepEqual(p.q_kill.steps[0].seams.map((x: P['seams'][0]) => [x.npc, x.cell]), [['navil', 'villa'], ['ranes', 'villa']]);
  assert.deepEqual(p.q_rats.steps[0].seams, [{ k: 'dead', npc: 'rat', n: 6, bring: true }]);
});

test('a line for every place but this one, for a bare hand, or for fewer dead does not come first (a1_7huleeyainformant 2, tg_ss_generosity1 10, eb_pest 40)', () => {
  const p = run([...quest('q_hul', [2], 2), ...quest('q_glove', [10], 10), ...quest('q_rat', [40], 40),
    scpt('glovescript', 'begin glovescript\nshort onpcequip\nif ( onpcequip == 1 )\nset wears to 1\nelse\nset wears to 0\nendif\nend'), record('GLOB', [['NAME', z('wears')], ['FNAM', raw('s')], ['FLTV', f32(0)]]),
    dial('fools', 0), info({ id: 'elsewhere', actor: 'hul', conds: [['0BXX0Hall', 1]] }), info({ id: 'here', actor: 'hul', result: 'Journal q_hul 2' }),
    dial('locket', 0), info({ id: 'no glove', actor: 'stacey', conds: [['02fX0wears', 0]] }), info({ id: 'glove', actor: 'stacey', result: 'Journal q_glove 10' }),
    dial('rats', 0), info({ id: 'some', actor: 'aud', conds: [['06DX4vermin', 10]] }), info({ id: 'all', actor: 'aud', conds: [['06DX3vermin', 10]], result: 'Journal q_rat 40' }),
    npc('hul'), npc('stacey'), npc('aud'), npc('vermin'), ...hall('hul', 'stacey', 'aud', 'vermin')]).byId;
  assert.deepEqual([p.q_hul.steps[0].expectInfo, p.q_hul.steps[0].mayAnswerFirst, p.q_hul.steps[0].seams], ['here', undefined, []]);
  assert.deepEqual([p.q_glove.steps[0].mayAnswerFirst, p.q_glove.steps[0].seams], [undefined, [{ k: 'global', name: 'wears', value: 1 }]]);
  assert.deepEqual([p.q_rat.steps[0].mayAnswerFirst, p.q_rat.steps[0].seams[0].n], [undefined, 10]);
});

test('a menu whose every answer matters is answered before the speaker is asked anything else; one with a "not now" is left with it (mv_thieftrader 15, finding 436)', () => {
  const p = run([...quest('q_menu', [10, 15, 20], 20), ...quest('q_shy', [10, 15], 15),
    dial('favor', 0), info({ id: 'yes', actor: 'lucan', conds: [['01500', 1]], result: 'Journal q_menu 20' }), info({ id: 'no', actor: 'lucan', conds: [['01500', 2]], result: 'StartCombat Player' }),
    info({ id: 'ask', actor: 'lucan', conds: [['04JX0q_menu', 0]], result: 'Journal q_menu 10\nChoice "Yes" 1 "No" 2' }),
    dial('brother', 0), info({ id: 'b', actor: 'lucan', conds: [['04JX0q_menu', 10]], result: 'Journal q_menu 15' }),
    dial('job', 0), info({ id: 'later', actor: 'shy', conds: [['01500', 2]], result: 'Goodbye' }), info({ id: 'go', actor: 'shy', conds: [['01500', 1]], result: 'Journal q_shy 99' }),
    info({ id: 'offer', actor: 'shy', conds: [['04JX0q_shy', 0]], result: 'Journal q_shy 10\nChoice "Yes" 1 "Later" 2' }),
    dial('gossip', 0), info({ id: 'g', actor: 'shy', conds: [['04JX0q_shy', 10]], result: 'Journal q_shy 15' }),
    npc('lucan'), npc('shy'), ...hall('lucan', 'shy')]).byId;
  // His first question is over once the journal reads 10, so only the open menu leads on to 20.
  assert.deepEqual(stepsOf(p.q_menu), [['talk', 10], ['talk', 20]]);
  assert.deepEqual([p.q_menu.steps[1].expectInfo, p.q_menu.steps[1].choices.map((c: { n: number }) => c.n), p.q_menu.steps[0].leave], ['ask', [1], undefined]);
  assert.match(p.q_menu.skipped.find((x: { stage: number }) => x.stage === 15).why, /menu of INFO ask is answered before/);
  assert.deepEqual([stepsOf(p.q_shy), p.q_shy.steps[0].leave], [[['talk', 10], ['talk', 15]], 2]);
});

test('the bribe that keeps the journal under the kill leads to the line the kill shuts (tr09_journalist 100)', () => {
  const p = run([...quest('q_news', [40, 60, 70, 80, 100, 130], 130), dial('greeting 1', 2),
    info({ id: 'bye', actor: 'trels', conds: [['04JX3q_news', 60]], result: 'Goodbye' }), info({ id: 'pay', actor: 'trels', conds: [['01500', 1]], result: 'Journal q_news 60\nGoodbye' }), info({ id: 'threat', actor: 'trels', conds: [['01500', 2]], result: 'Journal q_news 70\nGoodbye' }),
    info({ id: 'what', actor: 'trels', conds: [['04JX0q_news', 40]], result: 'Choice "Pay" 1 "Threaten" 2' }),
    dial('writer', 0), info({ id: 'well done', actor: 'tien', conds: [['04JX3q_news', 80]], result: 'Journal q_news 130' }), info({ id: 'spent', actor: 'tien', conds: [['04JX3q_news', 60]], result: 'Journal q_news 100' }), info({ id: 'find', actor: 'tien', conds: [['04JX0q_news', 0]], result: 'Journal q_news 40' }),
    dial('fight', 0), info({ id: 'f', actor: 'ten', conds: [['04JX3q_news', 40], ['04JX4q_news', 80]], result: 'Journal q_news 80' }),
    npc('trels'), npc('tien'), npc('ten'), ...hall('trels', 'tien', 'ten')]).byId;
  const all = new Set((Object.values(p) as { id: string; quest?: string; steps: unknown }[]).filter((x) => x.id === 'q_news' || x.quest === 'q_news').flatMap((x) => (x.steps as P[]).filter((s) => !s.mayAnswerFirst && s.act === 'talk').map((s) => s.stage)));
  assert.ok(all.has(60) && all.has(100) && all.has(130), [...all].join());
});

test('a stage the main path went past on another branch gets a way of its own (mv_strayedpilgrim 100, bm_trial 200)', () => {
  const p = run([...quest('q_lost', [10, 20, 30, 40, 100], 100), dial('friend', 0),
    info({ id: 'left', actor: 'pil', conds: [['01500', 1]], result: 'Journal q_lost 20\nGoodbye' }), info({ id: 'came', actor: 'pil', conds: [['01500', 2]], result: 'Journal q_lost 30\nGoodbye' }),
    info({ id: 'ask', actor: 'pil', conds: [['04JX0q_lost', 10]], result: 'Choice "Go" 1 "Come" 2' }), info({ id: 'hi', actor: 'pil', conds: [['04JX0q_lost', 0]], result: 'Journal q_lost 10' }),
    dial('home', 0), info({ id: 'h', actor: 'hem', conds: [['04JX0q_lost', 30]], result: 'Journal q_lost 40' }), info({ id: 'thanks', actor: 'hem', conds: [['04JX0q_lost', 40]], result: 'Journal q_lost 100' }),
    npc('pil'), npc('hem'), ...hall('pil', 'hem')]).byId;
  const all = (Object.values(p) as { id: string; quest?: string; steps: unknown }[]).filter((x) => x.id === 'q_lost' || x.quest === 'q_lost').map((x) => (x.steps as P[]).map((s) => s.stage).join(' '));
  assert.ok(all.some((x) => x.endsWith('30 40 100')) && all.some((x) => x.startsWith('10 20')), all.join(' | '));
});

test('a journal never goes back: a stage that wants another quest at an earlier stage than the plan put it gets a character of its own (co_11 20: Falco wants CO_10 at 100, Carnius at 110)', () => {
  const p = run([...quest('q_side', [10, 20, 60], 60), ...quest('q_vote', [100, 110], 110), dial('guards', 0),
    info({ id: 'carnius', actor: 'car', conds: [['04JX0q_vote', 110]], result: 'Journal q_side 10' }), info({ id: 'falco', actor: 'fal', conds: [['04JX0q_vote', 100]], result: 'Journal q_side 20' }),
    dial('done', 0), info({ id: 'end', actor: 'car', conds: [['04JX3q_side', 10]], result: 'Journal q_side 60' }),
    npc('car'), npc('fal'), ...hall('car', 'fal')]).byId;
  const plans = (Object.values(p) as { id: string; quest?: string; steps: unknown }[]).filter((x) => x.id === 'q_side' || x.quest === 'q_side');
  for (const x of plans) {
    let at = 0;
    for (const s of x.steps as P[]) for (const g of s.seams) if (g.k === 'journal' && g.quest === 'q_vote') { assert.ok(Number(g.value) >= at, `${x.id}@${s.stage}: q_vote ${at} -> ${g.value}`); at = Number(g.value); }
  }
  assert.ok(plans.some((x) => (x.steps as P[]).some((s) => s.stage === 10)) && plans.some((x) => (x.steps as P[]).some((s) => s.stage === 20)), plans.map((x) => `${x.id}: ${(x.steps as P[]).map((s) => s.stage).join(' ')}`).join(' | '));
});

// ---- what the first solo browser run of the fast matrix showed (fa9f1157, 2026-12-22): plans the model
// played and the game could not, because the planner did not read the records to the end.

test('nobody whose record has no health left speaks for a step (hh_retaliation 60: Ralen Hlaalo, the murder victim)', () => {
  const p = run([...quest('q_murder', [60], 60), ...quest('q_named', [10], 10), dial('murderer', 0),
    info({ id: 'anybody', result: 'Journal q_murder 60' }), dial('ghost', 0), info({ id: 'his', actor: 'aa victim', result: 'Journal q_named 10' }),
    npc('aa victim', { health: 0 }), npc('bystander', { health: 40 }), ...hall('aa victim', 'bystander')]).byId;
  assert.equal(p.q_murder.steps[0].npc, 'bystander');
  assert.deepEqual(stepsOf(p.q_named).filter(([act]) => act === 'talk'), []);
});

test('a speaker whose script declares NoLore says no line marked "Not Local NoLore" (town_balmora 1: Ajira has no rumours)', () => {
  const p = run([...quest('q_rumour', [1], 1), scpt('quietscript', 'begin quietscript\nshort NoLore\nend'), scpt('chattyscript', 'begin chattyscript\nshort other\nend'),
    dial('latest rumors', 0), info({ id: 'r', conds: [['0CsX0nolore', 0]], result: 'Journal q_rumour 1' }),
    npc('aa quiet', { script: 'quietscript' }), npc('chatty', { script: 'chattyscript' }), ...hall('aa quiet', 'chatty')]).byId;
  assert.equal(p.q_rumour.steps[0].npc, 'chatty');
});

test('a death that writes a stage only under conditions gets them first (tr08_hlaalu_alen_a 1, co_13a 40, bm_skaalattack 30, ms_thief 60)', () => {
  const p = run([...quest('q_writ', [1, 5], 5), ...quest('q_order', [70], 70), ...quest('q_gang', [40], 40), ...quest('q_pack', [30], 30), ...quest('q_body', [30, 60], 60),
    scpt('writscript', 'begin writscript\nshort cl1\nshort cl2\nif ( MenuMode == 1 )\nreturn\nendif\nif ( OnDeath == 1 )\nif ( GetJournalIndex q_order >= 70 )\nif ( cl2 > cl1 )\nJournal q_writ 1\nelse\nJournal q_writ 5\nendif\nendif\nendif\nend'),
    scpt('gangscript', 'begin gangscript\nif ( OnDeath == 1 )\nif ( GetDeadCount "helper" == 1 )\nJournal q_gang 40\nendif\nendif\nend'),
    scpt('packscript', 'begin packscript\nif ( OnDeath == 1 )\nif ( GetDeadCount "wolf" >= 2 )\nJournal q_pack 30\nendif\nendif\nend'),
    scpt('bodyscript', 'begin bodyscript\nif ( GetDeadCount "corpse" > 0 )\nif ( GetJournalIndex q_body >= 30 )\nif ( OnActivate == 1 )\nJournal q_body 60\nendif\nendif\nendif\nend'),
    dial('order', 0), info({ id: 'o', actor: 'giver', result: 'Journal q_order 70' }), info({ id: 'b', actor: 'giver', result: 'Journal q_body 30' }),
    npc('giver'), npc('target', { script: 'writscript' }), npc('boss', { script: 'gangscript' }), npc('helper'), npc('wolf', { script: 'packscript' }), npc('corpse', { script: 'bodyscript' }),
    ...hall('giver', 'target', 'boss', 'helper', 'wolf', 'wolf', 'corpse')]).byId;
  assert.deepEqual(p.q_writ.steps[0].seams, [{ k: 'journal', quest: 'q_order', value: 70 }]);
  assert.deepEqual(p.q_writ.steps[1].seams, []); // once is enough
  assert.deepEqual(p.q_gang.steps[0].seams.map((x: P['seams'][0]) => [x.k, x.npc]), [['dead', 'helper']]);
  assert.deepEqual(p.q_pack.steps[0].seams.map((x: P['seams'][0]) => [x.k, x.npc, x.n]), [['dead', 'wolf', undefined]]);
  assert.deepEqual([p.q_body.steps[1].act, p.q_body.steps[1].activate, p.q_pack.steps[0].activate], ['kill', true, undefined]);
});

test('a victim the game hides from the start is brought out by the line that does it, before the kill (hr_guardsarethi 50: Arsyn Salas and Gragus Lleran)', () => {
  const p = run([...quest('q_guard', [10, 50], 50), ...quest('q_mark', [50], 50), scpt('startup', 'begin startup\n"thug"->Disable\n"stray"->Disable\nstopscript startup\nend'),
    dial('greeting 1', 2), info({ id: 'thanks', actor: 'lord', conds: [['04JX3q_guard', 10], ['06DX3thug', 1]], result: 'Journal q_guard 50' }),
    info({ id: 'help', actor: 'lord', conds: [['04JX3q_guard', 10]], result: '"thug"->Enable\n"thug"->StartCombat Player\nGoodbye' }),
    dial('duty', 0), info({ id: 'd', actor: 'captain', result: 'Journal q_guard 10' }), dial('mark', 0), info({ id: 'm', actor: 'captain', conds: [['06DX3stray', 1]], result: 'Journal q_mark 50' }),
    npc('lord'), npc('captain'), npc('thug'), npc('stray'), ...hall('lord', 'captain', 'thug', 'stray')]).byId;
  const [meet, dead] = p.q_guard.steps[1].seams;
  assert.deepEqual([meet.k, meet.npc, meet.topic, meet.expectInfo, meet.cell], ['talk', 'lord', null, 'help', 'hall']);
  assert.deepEqual([dead.k, dead.npc, dead.hidden], ['dead', 'thug', undefined]);
  assert.deepEqual(p.q_mark.steps[0].seams.map((x: P['seams'][0]) => [x.k, x.npc, x.hidden]), [['dead', 'stray', true]]); // no line brings it: the runner does
});

test('a local the speaker\'s own line counts from soul gems wants the gems (ht_stronghold 50: StrongSoulCheck; mg_soulgem2 100)', () => {
  const p = run([...quest('q_strong', [50], 50), record('CREA', [['NAME', z('golden saint')], ['NPDT', Buffer.alloc(96)]]),
    scpt('soulcheck', 'begin soulcheck\nshort counter\nset "lord".hassoul to 0\nif ( Player->HasSoulGem "golden saint" > 1 )\nset counter to ( counter + 2 )\nelseif ( Player->HasSoulGem "golden saint" > 0 )\nset counter to ( counter + 1 )\nendif\nif ( counter > 1 )\nset "lord".hassoul to 1\nendif\nstopscript soulcheck\nend'),
    scpt('lordscript', 'begin lordscript\nshort hassoul\nend'), dial('greeting 5', 2), info({ id: 'hi', actor: 'lord', result: 'StartScript SoulCheck' }),
    dial('stronghold', 0), info({ id: 's', actor: 'lord', conds: [['03sX0hassoul', 1]], result: 'Journal q_strong 50' }), npc('lord', { script: 'lordscript' }), ...hall('lord')]).byId;
  assert.deepEqual(p.q_strong.steps[0].seams, [{ k: 'soul', id: 'golden saint', n: 2, npc: 'lord', name: 'hassoul', value: 1 }]);
});

test('a death that sets somebody else\'s local shuts the line that wants it unset (ms_bouncer 110: Denegor dead makes Hession say 130)', () => {
  const p = run([...quest('q_brawl', [20, 40, 110, 130], 130), scpt('drunkscript', 'begin drunkscript\nshort death\nif ( OnDeath == 1 )\nif ( death == 0 )\nJournal q_brawl 40\nset death to 1\nset host.hostdeath to 1\nendif\nendif\nend'),
    scpt('hostscript', 'begin hostscript\nshort hostdeath\nend'), dial('job', 0), info({ id: 'ask', actor: 'host', conds: [['04JX0q_brawl', 0]], result: 'Journal q_brawl 20' }),
    dial('done', 0), info({ id: 'angry', actor: 'host', conds: [['01500', 1], ['03sX0hostdeath', 1]], result: 'Journal q_brawl 130' }), info({ id: 'paid', actor: 'host', conds: [['01500', 1]], result: 'Journal q_brawl 110' }),
    info({ id: 'so', actor: 'host', conds: [['04JX3q_brawl', 20]], result: 'Choice "Done" 1' }),
    npc('host', { script: 'hostscript' }), npc('drunk', { script: 'drunkscript' }), ...hall('host', 'drunk')]).byId;
  const ways = (Object.values(p) as { id: string; quest?: string; steps: unknown }[]).filter((x) => x.id === 'q_brawl' || x.quest === 'q_brawl').map((x) => (x.steps as P[]).map((s) => s.stage).join(' '));
  assert.ok(!ways.some((x) => /40 110/.test(x)), ways.join(' | '));
  assert.ok(ways.some((x) => /20 110/.test(x)) && ways.some((x) => /40 130/.test(x)), ways.join(' | '));
});
