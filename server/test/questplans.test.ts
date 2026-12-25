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
function info(o: { id: string; prev?: string; index?: number; disposition?: number; result?: string; actor?: string; faction?: string; pcFaction?: string; pcRank?: number; name?: boolean; text?: string; finished?: boolean; conds?: [string, number][] }): Buffer {
  const data = Buffer.alloc(12); data.writeInt32LE(o.index ?? o.disposition ?? 0, 4); data.writeInt8(-1, 8); data.writeInt8(-1, 9); data.writeInt8(o.pcRank ?? -1, 10);
  const subs: Sub[] = [['INAM', z(o.id)], ['PNAM', z(o.prev ?? lastInfo)], ['NNAM', z('')], ['DATA', data]];
  lastInfo = o.id;
  if (o.actor) subs.push(['ONAM', z(o.actor)]);
  if (o.faction) subs.push(['FNAM', z(o.faction)]);
  if (o.pcFaction) subs.push(['DNAM', z(o.pcFaction)]);
  subs.push(['NAME', raw(o.text ?? 'text')]);
  for (const [c, v] of o.conds ?? []) subs.push(['SCVR', raw(c)], ['INTV', i32(v)]);
  if (o.result) subs.push(['BNAM', raw(o.result)]);
  if (o.name) subs.push(['QSTN', u8(1)]);
  if (o.finished) subs.push(['QSTF', u8(1)]);
  return record('INFO', subs);
}
function npc(id: string, o: { faction?: string; rank?: number; script?: string; female?: boolean; race?: string; level?: number; health?: number; fight?: number } = {}): Buffer {
  let npdt = Buffer.alloc(12); npdt.writeInt16LE(o.level ?? 5, 0); npdt.writeUInt8(50, 2); npdt.writeUInt8(o.rank ?? 0, 4);
  if (o.health !== undefined) { npdt = Buffer.alloc(52); npdt.writeInt16LE(o.level ?? 5, 0); npdt.writeUInt16LE(o.health, 38); npdt.writeUInt8(50, 44); npdt.writeUInt8(o.rank ?? 0, 46); }
  const subs: Sub[] = [['NAME', z(id)], ['RNAM', z(o.race ?? 'Dark Elf')], ['CNAM', z('Guard')], ['NPDT', npdt], ['FLAG', i32(o.female ? 1 : 0)]];
  if (o.faction) subs.push(['ANAM', z(o.faction)]);
  if (o.script) subs.push(['SCRI', z(o.script)]);
  if (o.fight !== undefined) subs.push(['AIDT', Buffer.from([0, 0, o.fight, 0, 0, 0, 0, 0, 0, 0, 0, 0])]);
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
  srcMatch(dead, /waitFor\([^\n]*\(\$\{standing\(s\.npc\)\}\)[^\n]*: standing\(s\.npc\), 60_000/); // or the stage its script wrote meanwhile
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

test('OT3-2308: --branches also plays the answer nobody had to give (ic8_bedraflod 10 or 20; MV_ParalyzedBarbarian 40, the potion instead of the spell); --endings alone says "another branch"', () => {
  const recs = [...quest('q_alms', [10, 20], 20), dial('alms', 0), info({ id: 'gave', actor: 'nord', conds: [['04JX3q_alms', 10]] }), info({ id: 'five', actor: 'nord', conds: [['01500', 1]], result: 'Journal q_alms 10' }),
    info({ id: 'ten', actor: 'nord', conds: [['01500', 2]], result: 'Journal q_alms 20' }), info({ id: 'ask', actor: 'nord', result: 'Choice "Five" 1 "Ten" 2' }), npc('nord'), ...hall('nord')];
  const one = run(recs).byId, all = run(recs, ['--branches']).byId;
  assert.match(one.q_alms.skipped.find((x: { stage: number }) => x.stage === 10).why, /^another branch/);
  assert.deepEqual([one['q_alms+10'], stepsOf(all['q_alms+10']), stepsOf(all.q_alms)], [undefined, [['talk', 10]], [['talk', 20]]]);
  // Past its stage such a plan ends where the game answers otherwise from there on (tr09_journalist 50, then 60 on a menu that is gone).
  const gone = run([...quest('q_eye', [50, 60, 70], 70), dial('eye', 0), info({ id: 'shut', actor: 'varis', conds: [['04JX0q_eye', 50]], result: 'Goodbye' }),
    info({ id: 'e50', actor: 'varis', conds: [['01500', 3]], result: 'Journal q_eye 50' }), info({ id: 'e60', actor: 'varis', conds: [['01500', 1]], result: 'Journal q_eye 60' }), info({ id: 'menu', actor: 'varis', result: 'Choice "Stop" 1 "The Eye" 3' }),
    dial('after', 0), info({ id: 'e70', actor: 'varis', conds: [['04JX0q_eye', 60]], result: 'Journal q_eye 70' }), npc('varis'), ...hall('varis')], ['--branches']).byId;
  assert.deepEqual([stepsOf(gone.q_eye), stepsOf(gone['q_eye+50'])], [[['talk', 60], ['talk', 70]], [['talk', 50]]], JSON.stringify(gone, null, 0).slice(0, 1500));
});

test('OT3-2599: somebody who attacks once the talk is over is asked everything in one talk (a2_2_6thhouse 40 to 49: Dagoth Gares, Fight 90, on 1152f3dc "busy_combat" at 42); whoever a script calms is asked as before', () => {
  const recs = (calm = '') => [...quest('q_base', [40, 42, 44], 44), scpt('greets', `begin greets\nshort once\nif ( once == 0 )\nforcegreeting\nset once to 1\n${calm}\nendif\nend`),
    dial('ur', 0), info({ id: 'a', actor: 'gares', result: 'Journal q_base 40' }), dial('sixth', 0), info({ id: 'b', actor: 'gares', result: 'Journal q_base 42' }),
    dial('foe', 0), info({ id: 'c', actor: 'gares', result: 'Journal q_base 44' }), npc('gares', { script: 'greets', fight: 90 }), ...hall('gares')];
  const p = run(recs()).byId.q_base;
  assert.deepEqual(stepsOf(p), [['talk', 44]]);
  assert.deepEqual(p.steps[0].before.map((x: { stage: number; topic: string }) => [x.stage, x.topic]), [[40, 'ur'], [42, 'sixth']]);
  assert.deepEqual(stepsOf(run(recs('setfight 30')).byId.q_base), [['talk', 40], ['talk', 42], ['talk', 44]]);
});

test('a topic asked in the talk that begins the quest is not reached by another quest\'s stage set by hook (ic18_silver_staff 2: Kaye asks for the staff at every later talk)', () => {
  const p = run([...quest('q_staff', [1, 2, 50], 50), ...quest('q_not', [1], 1), dial('greeting 5', 2),
    info({ id: 'no', actor: 'kaye', conds: [['04JX3q_staff', 1], ['01500', 2]], result: 'Journal q_not 1\nGoodbye' }), info({ id: 'yes', actor: 'kaye', conds: [['04JX3q_staff', 1], ['01500', 1]], result: 'Journal q_staff 50\nGoodbye' }),
    info({ id: 'later', actor: 'kaye', conds: [['04JX0q_not', 1]] }),
    info({ id: 'menu', actor: 'kaye', conds: [['04JX3q_staff', 1], ['04JX4q_staff', 50], ['04JX1q_not', 1]], result: 'Choice "Here" 1 "I cannot" 2' }),
    info({ id: 'begin', actor: 'kaye', conds: [['04JX4q_staff', 1]], result: 'Journal q_staff 1' }),
    dial('silver staff', 0), info({ id: 'where', actor: 'kaye', result: 'Journal q_staff 2' }), npc('kaye'), ...hall('kaye')]).byId.q_staff;
  assert.deepEqual(stepsOf(p), [['talk', 2], ['talk', 50]]);
  assert.deepEqual([p.steps[0].topic, p.steps[0].before[0].stage, p.steps[0].seams], ['silver staff', 1, []]);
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
    scpt('glovescript', 'begin glovescript\nshort onpcequip\nif ( onpcequip == 1 )\nset wears to 1\nelse\nset wears to 0\nendif\nend'), record('GLOB', [['NAME', z('wears')], ['FNAM', raw('s')], ['FLTV', f32(0)]]), record('CLOT', [['NAME', z('a glove')], ['SCRI', z('glovescript')]]),
    dial('fools', 0), info({ id: 'elsewhere', actor: 'hul', conds: [['0BXX0Hall', 1]] }), info({ id: 'here', actor: 'hul', result: 'Journal q_hul 2' }),
    dial('locket', 0), info({ id: 'no glove', actor: 'stacey', conds: [['02fX0wears', 0]] }), info({ id: 'glove', actor: 'stacey', result: 'Journal q_glove 10' }),
    dial('rats', 0), info({ id: 'some', actor: 'aud', conds: [['06DX4vermin', 10]] }), info({ id: 'all', actor: 'aud', conds: [['06DX3vermin', 10]], result: 'Journal q_rat 40' }),
    npc('hul'), npc('stacey'), npc('aud'), npc('vermin'), ...hall('hul', 'stacey', 'aud', 'vermin')]).byId;
  assert.deepEqual([p.q_hul.steps[0].expectInfo, p.q_hul.steps[0].mayAnswerFirst, p.q_hul.steps[0].seams], ['here', undefined, []]);
  assert.deepEqual([p.q_glove.steps[0].mayAnswerFirst, p.q_glove.steps[0].seams], [undefined, [{ k: 'worn', id: 'a glove', name: 'wears' }]]);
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

const why = (p: { skipped: { stage: number; why: string }[] }, stage: number) => p.skipped.find((x) => x.stage === stage)?.why ?? '';
const item = (type: string, id: string, script?: string) => record(type, [['NAME', z(id)], ...(script ? [['SCRI', z(script)] as Sub] : [])]);
const glob = (id: string) => record('GLOB', [['NAME', z(id)], ['FNAM', raw('s')], ['FLTV', f32(0)]]);

test('two people for one writ: both die for real, and the stage is what the last death writes (mt_writvendu 110, mt_writnavil 100)', () => {
  const writ = (q: string, other: string, extra = '') => `begin ${q}\n${extra}if ( OnDeath == 1 )\nif ( GetJournalIndex ${q} > 0 )\nif ( seen == 1 )\nif ( GetDeadCount "${other}" == 0 )\nJournal ${q} 75\nelse\nJournal ${q} 80\nendif\nelse\nif ( GetDeadCount "${other}" == 0 )\nJournal ${q} 85\nelse\nJournal ${q} 90\nendif\nendif\nendif\nendif\nend`;
  const p = run([...quest('q_pair', [10, 75, 80, 85, 90, 110], 110), ...quest('q_call', [10, 75, 80, 85, 90, 100], 100),
    scpt('pairone', writ('q_pair', 'two')), scpt('pairtwo', writ('q_pair', 'one')), scpt('callone', writ('q_call', 'called', 'if ( OnPCHitMe == 1 )\nPlaceAtPC "called" 1 128 1\nendif\n')), scpt('calltwo', writ('q_call', 'caller')),
    dial('writ', 0), info({ id: 'a', actor: 'eno', conds: [['04JX0q_pair', 0]], result: 'Journal q_pair 10' }), info({ id: 'b', actor: 'eno', conds: [['04JX3q_pair', 80]], result: 'Journal q_pair 110' }),
    dial('call', 0), info({ id: 'c', actor: 'eno', conds: [['04JX0q_call', 0]], result: 'Journal q_call 10' }), info({ id: 'd', actor: 'eno', conds: [['04JX3q_call', 80]], result: 'Journal q_call 100' }),
    npc('eno'), npc('one', { script: 'pairone' }), npc('two', { script: 'pairtwo' }), npc('caller', { script: 'callone' }), npc('called', { script: 'calltwo' }), ...hall('eno', 'one', 'two', 'caller')]).byId;
  assert.deepEqual(stepsOf(p.q_pair), [['talk', 10], ['kill', 80], ['talk', 110]]);
  const both = p.q_pair.steps[1];
  assert.deepEqual([both.oneOf, both.seams.map((x: P['seams'][0]) => [x.k, x.npc])], [[80, 90], [['dead', both.npc === 'one' ? 'two' : 'one']]]);
  const one = p['q_pair+75'].steps[1]; // one alone is an ending of its own
  assert.deepEqual([one.act, one.stage, one.oneOf, one.seams], ['kill', 75, undefined, []]);
  // Nobody finds the second in the data: the first calls them in.
  const call = p.q_call.steps[1];
  assert.deepEqual([call.npc, call.then, call.oneOf, call.seams], ['caller', 'called', [80, 90], []]);
});

test('after a kill that ends at 80 or at 90 the line for either is the step (mt_writnavil 100, mt_writvendu 100)', () => {
  const p = run([...quest('q_writ', [80, 90, 100], 100), scpt('navilscript', 'begin navilscript\nshort cl1\nshort cl2\nif ( OnDeath == 1 )\nif ( cl2 > cl1 )\nif ( GetDeadCount "ranes" == 0 )\nJournal q_writ 75\nelse\nJournal q_writ 80\nendif\nelse\nif ( GetDeadCount "ranes" == 0 )\nJournal q_writ 85\nelse\nJournal q_writ 90\nendif\nendif\nendif\nend'),
    dial('writ', 0), info({ id: 'w9', actor: 'dun', conds: [['04JX0q_writ', 90]], result: 'Journal q_writ 100\nPlayer->AddItem gold_001 2000' }), info({ id: 'w8', actor: 'dun', conds: [['04JX0q_writ', 80]], result: 'Journal q_writ 100' }),
    npc('dun'), npc('navil', { script: 'navilscript' }), npc('ranes', { script: 'navilscript' }), ...hall('dun', 'navil', 'ranes')]).byId;
  const two = run([...quest('q_two', [80, 90, 100, 110], 110), scpt('ethalscript', 'begin ethalscript\nshort cl1\nif ( OnDeath == 1 )\nif ( cl1 > 0 )\nif ( GetDeadCount "ethal" == 0 )\nJournal q_two 75\nelse\nJournal q_two 80\nendif\nelse\nif ( GetDeadCount "ethal" == 0 )\nJournal q_two 85\nelse\nJournal q_two 90\nendif\nendif\nendif\nend'),
    dial('writ', 0), info({ id: 'v9', actor: 'dun', conds: [['04JX0q_two', 90]], result: 'Journal q_two 110' }), info({ id: 'v8', actor: 'dun', conds: [['04JX0q_two', 80]], result: 'Journal q_two 100' }), npc('dun'), npc('idroso', { script: 'ethalscript' }), npc('ethal'), ...hall('dun', 'idroso', 'ethal')]).byId.q_two.steps.at(-1);
  assert.deepEqual([[two.expectInfo, ...(two.sameInfo ?? [])].sort(), two.oneOf], [['v8', 'v9'], [100, 110]], JSON.stringify(two));
  const last = p.q_writ.steps.at(-1);
  assert.deepEqual([last.act, last.stage, [last.expectInfo, ...(last.sameInfo ?? [])].sort()], ['talk', 100, ['w8', 'w9']], JSON.stringify(p.q_writ.steps));
});

test('a quest whose only written stage has no journal entry is played all the same (ic12_dinner_not, ms_bouncer_galms)', () => {
  const p = run([...quest('q_not', [0], 0), dial('shells', 0), info({ id: 'g', actor: 'galms', result: 'Journal q_not 50' }), npc('galms'), ...hall('galms')]).byId;
  assert.deepEqual([stepsOf(p.q_not), p.q_not.orphan], [[['talk', 50]], undefined]);
});

test('a speaker who wants to see a weapon drawn gets it drawn, not the local (co_5 60: Elberoth\'s saber)', () => {
  const p = run([...quest('q_sab', [60], 60), scpt('barosc', 'begin barosc\nshort saberout\nif ( GetDistance Player < 512 )\nif ( player->GetWeaponDrawn == 1 )\nif ( player->HasItemEquipped "steel saber_e" == 1 )\nset saberout to 1\nendif\nelse\nset saberout to 0\nendif\nendif\nend'),
    dial('his saber', 0), info({ id: 's', actor: 'baro', conds: [['03sX0saberout', 1]], result: 'Journal q_sab 60' }), npc('baro', { script: 'barosc' }), ...hall('baro')]).byId;
  assert.deepEqual(p.q_sab.steps.map((s: { seams?: unknown }) => s.seams), [[{ k: 'worn', id: 'steel saber_e', npc: 'baro', name: 'saberout', drawn: true }]], JSON.stringify(p.q_sab.steps));
});

test('a script that counts days says how many, and what it sets with the stage (hr_stronghold 70: Stronghold 1 brings Bugdul)', () => {
  const p = run([...quest('q_house', [50, 55, 70], 70), glob('stronghold'), glob('day'), scpt('housescript', 'begin housescript\nshort myday\nshort passed\nif ( GetJournalIndex q_house == 50 )\nif ( myday != Day )\nset passed to ( passed + 1 )\nset myday to Day\nendif\nif ( passed > 5 )\nset stronghold to 1\nJournal q_house 55\nendif\nendif\nend'),
    dial('house', 0), info({ id: 'a', actor: 'lord', conds: [['04JX0q_house', 0]], result: 'Journal q_house 50' }), info({ id: 'b', actor: 'lord', conds: [['04JX3q_house', 55]], result: 'Journal q_house 70' }), npc('lord'), ...hall('lord')]).byId;
  assert.deepEqual([p.q_house.steps[1].act, p.q_house.steps[1].days, p.q_house.steps[1].also], ['script', 6, [{ name: 'stronghold', value: 1 }]]);
});

test('what a script reads off a worn thing is worn, not written: a global, somebody\'s local; a ring that sets one by a menu is no such thing (hh_disguisedarmor 50, ht_theranaclothes 70, bm_wolfgiver 10)', () => {
  const p = run([...quest('q_helm', [50], 50), ...quest('q_skirt', [70], 70), ...quest('q_ring', [10], 10), glob('wearinghelm'), glob('iswolf'),
    scpt('helmscript', 'begin helmscript\nshort OnPCEquip\nif ( OnPCEquip == 1 )\nset wearinghelm to 1\nelse\nset wearinghelm to 0\nendif\nend'),
    scpt('skirtscript', 'begin skirtscript\nshort OnPCEquip\nif ( OnPCEquip == 1 )\nset "lady".wearing to 1\nelse\nset "lady".wearing to 0\nendif\nend'),
    scpt('ringscript', 'begin ringscript\nshort OnPCEquip\nshort using\nif ( using == 9 )\nset iswolf to 1\nendif\nend'), scpt('ladyscript', 'begin ladyscript\nshort wearing\nend'),
    item('ARMO', 'a helm', 'helmscript'), item('CLOT', 'a skirt', 'skirtscript'), item('CLOT', 'a ring', 'ringscript'),
    dial('greeting 1', 2), info({ id: 'mine', actor: 'lady', conds: [['03sX0wearing', 1]], result: 'Journal q_skirt 70\nSetFight 100' }),
    dial('secret', 0), info({ id: 's', actor: 'spy', conds: [['02sX0wearinghelm', 1]], result: 'Journal q_helm 50' }), info({ id: 'w', actor: 'spy', conds: [['02sX0iswolf', 1]], result: 'Journal q_ring 10' }),
    npc('lady', { script: 'ladyscript' }), npc('spy'), ...hall('lady', 'spy')]).byId;
  assert.deepEqual(p.q_helm.steps[0].seams, [{ k: 'worn', id: 'a helm', name: 'wearinghelm' }]);
  assert.deepEqual(p.q_skirt.steps[0].seams, [{ k: 'worn', id: 'a skirt', npc: 'lady', name: 'wearing' }]);
  assert.deepEqual(p.q_ring.steps[0].seams, [{ k: 'global', name: 'iswolf', value: 1 }]);
});

test('an item\'s own script writes the stage on the item itself: carried, used, or in hand at a death (c0_act_c 10, bm_brodirgrove 30, da_sheogorath 60)', () => {
  const p = run([...quest('q_blade', [10], 10), ...quest('q_book', [30], 30), ...quest('q_fork', [55, 60], 60),
    scpt('bladescript', 'begin bladescript\nshort OnPCEquip\nshort once\nif ( once == 1 )\nreturn\nendif\nJournal q_blade 10\nset once to 1\nend'),
    scpt('bookscript', 'begin bookscript\nshort OnPCEquip\nif ( OnPCEquip == 1 )\nJournal q_book 30\nendif\nend'),
    scpt('forkscript', 'begin forkscript\nshort OnPCEquip\nif ( "bull"->OnDeath == 1 )\nif ( OnPCEquip == 1 )\nJournal q_fork 60\nelseif ( OnPCEquip != 1 )\nJournal q_fork 55\nendif\nendif\nend'),
    item('WEAP', 'blade', 'bladescript'), item('BOOK', 'book', 'bookscript'), item('WEAP', 'fork', 'forkscript'), record('CREA', [['NAME', z('bull')], ['NPDT', Buffer.alloc(96)]]), npc('x'), ...hall('x', 'bull')]).byId;
  assert.deepEqual([p.q_blade.steps[0].item, p.q_blade.steps[0].use], ['blade', undefined]);
  assert.deepEqual([p.q_book.steps[0].item, p.q_book.steps[0].use], ['book', true]);
  const f = p.q_fork.steps;
  assert.deepEqual([f.length, f[0].act, f[0].npc, f[0].stage, f[0].seams], [1, 'kill', 'bull', 60, [{ k: 'worn', id: 'fork' }]]);
  const bare = p['q_fork+55'].steps[0];
  assert.deepEqual([bare.act, bare.npc, bare.seams], ['kill', 'bull', [{ k: 'item', id: 'fork', n: 1 }]]);
});

test('what a script reads out of a chest is put there by hand (mg_sabotage 100: Galbedir\'s desk; tg_ss_enamor 100: Stacey\'s own script)', () => {
  const p = run([...quest('q_gem', [100], 100), ...quest('q_love', [100], 100), item('MISC', 'fake gem'), item('WEAP', 'dagger'), item('BOOK', 'note'), item('CONT', 'desk', 'deskscript'), item('CONT', 'box'),
    scpt('deskscript', 'begin deskscript\nif ( GetItemCount "fake gem" > 0 )\nset "cat".gemin to 1\nelse\nset "cat".gemin to 0\nendif\nend'), scpt('catscript', 'begin catscript\nshort gemin\nend'),
    scpt('jimscript', 'begin jimscript\nshort inbox\nif ( "box"->GetItemCount "dagger" >= 1 )\nif ( "box"->GetItemCount "note" >= 1 )\nset inbox to 1\nendif\nendif\nend'),
    dial('gem', 0), info({ id: 'g', actor: 'cat', conds: [['03sX0gemin', 1]], result: 'Journal q_gem 100' }), dial('love', 0), info({ id: 'l', actor: 'jim', conds: [['03sX0inbox', 1]], result: 'Journal q_love 100' }),
    npc('cat', { script: 'catscript' }), npc('jim', { script: 'jimscript' }), ...hall('cat', 'jim', 'desk', 'box')]).byId;
  const put = (x: { steps: P[] }) => { const { k, container, items, cell: at, npc: who, name } = x.steps[0]!.seams[0] as unknown as Record<string, unknown>; return [k, container, items, at, who, name]; };
  assert.deepEqual(put(p.q_gem), ['put', 'desk', ['fake gem'], 'hall', 'cat', 'gemin']);
  assert.deepEqual(put(p.q_love), ['put', 'box', ['dagger', 'note'], 'hall', 'jim', 'inbox']);
});

test('somebody who attacks on sight is talked to only beside whom their script wants near; a choice another person took from us is another branch (bm_smugglers 90, 65)', () => {
  const p = run([...quest('q_smug', [30, 65, 90], 90), glob('luschosen'), glob('artchosen'),
    scpt('spurscript', 'begin spurscript\nif ( GetJournalIndex q_smug >= 30 )\nif ( GetDistance "lus" <= 512 )\nif ( luschosen >= 1 )\nForceGreeting\nStopCombat Player\nSetFight 30\nendif\nendif\nendif\nend'),
    dial('assist', 0), info({ id: 'l', actor: 'lus', result: 'Journal q_smug 30\nset luschosen to 1\n"art"->Disable\nAiFollow Player 0 0 0 0 0 0' }), info({ id: 'a', actor: 'art', result: 'set artchosen to 1\n"lus"->Disable\nAiFollow Player 0 0 0 0 0 0' }),
    dial('weapons', 0), info({ id: 'w', actor: 'zeno', conds: [['02sX0artchosen', 1]], result: 'Journal q_smug 65' }), dial('deal', 0), info({ id: 'd', actor: 'spur', conds: [['04JX3q_smug', 30]], result: 'Journal q_smug 90' }),
    npc('lus'), npc('art'), npc('zeno'), npc('spur', { script: 'spurscript', fight: 90 }), ...hall('lus', 'art', 'zeno', 'spur')]).byId;
  assert.deepEqual(stepsOf(p.q_smug), [['talk', 30], ['talk', 90]]);
  assert.deepEqual([p.q_smug.steps[1].beside, p.q_smug.steps[1].within], ['lus', 512]);
  const alone = run([...quest('q_deal', [90], 90), glob('luschosen'), scpt('spurscript', 'begin spurscript\nif ( GetDistance "lus" <= 512 )\nSetFight 30\nendif\nend'), dial('deal', 0), info({ id: 'd', actor: 'spur', result: 'Journal q_deal 90' }),
    npc('lus'), npc('spur', { script: 'spurscript', fight: 90 }), ...hall('lus', 'spur')]).byId;
  assert.deepEqual([alone.q_deal.steps.map((x: P & { why?: string }) => [x.act, x.why])], [[['hook', 'spur attacks on sight and is calmed only beside lus (INFO d)']]]);
});

test('the rank of a House quest is the one its giver offers it at, and what the script it starts asks for (ht_odirniran 10, ht_shishi 10)', () => {
  const recs = (gated: boolean) => [fact('telv', [1]), ...quest('q_odir', [10], 10), scpt('fights', 'begin fights\nif ( GetPCRank "Telv" > 0 )\n"milyn"->SetFight 30\nelse\n"milyn"->SetFight 90\nendif\nstopscript fights\nend'),
    dial('odir', 0), info({ id: 'o', actor: 'aryon', ...(gated ? { pcFaction: 'telv' } : {}), result: 'Journal q_odir 10\nStartScript fights' }),
    dial('chores', 0), info({ id: 'c5', actor: 'aryon', pcFaction: 'telv', pcRank: 5, text: 'Go back to Odir.' }), info({ id: 'c4', actor: 'aryon', pcFaction: 'telv', pcRank: 4, text: 'He is assaulted at Odir.' }), info({ id: 'other', actor: 'aryon', pcFaction: 'telv', pcRank: 1, text: 'Nothing for you.' }),
    npc('aryon', { faction: 'telv', rank: 8 }), npc('milyn'), ...hall('aryon', 'milyn')];
  for (const gated of [true, false]) assert.deepEqual(run(recs(gated)).byId.q_odir.steps[0].seams, [{ k: 'faction', id: 'telv', rank: 5 }], `gated ${gated}`);
});

test('a line with the very same result is the same step (mg_paydues 100, tr09_journalist 95); one of another person\'s is not named', () => {
  const p = run([...quest('q_dues', [100], 100), dial('dues', 0), info({ id: 'other', actor: 'bob', result: 'Journal q_dues 100' }), info({ id: 'plain', actor: 'ranis', conds: [['01500', 1], ['04JX3q_x', 5]], result: 'Journal "q_dues" 100 ; paid\nGoodbye' }), info({ id: 'warm', actor: 'ranis', conds: [['01500', 1]], result: 'journal q_dues, 100' }),
    info({ id: 'ask', actor: 'ranis', result: 'Choice "Pay" 1' }), npc('ranis'), npc('bob'), ...hall('ranis')]).byId;
  assert.deepEqual([p.q_dues.steps[0].choices[0].expectInfo, p.q_dues.steps[0].choices[0].sameInfo], ['warm', ['plain']]);
});

test('OT3-2599: the same menu with one answer more is the same step (ic9_argonian_not 1 and b6_curiohort 60, for whoever carries gold); one that writes a stage, or has the answer under another number, is not; and a step says how much its lines want the speaker to like the character (b8_meetvivec 25)', () => {
  const p = run([...quest('q_alms', [1], 1), dial('alms', 0),
    info({ id: 'rich', actor: 'iulus', conds: [['05IX2gold_001', 100]], result: 'Choice "Here is 100." 1 "I have none." 2' }), info({ id: 'other', actor: 'iulus', conds: [['05IX2gold_001', 500]], result: 'Choice "I have none." 3 "Bye." 2' }),
    info({ id: 'writes', actor: 'iulus', conds: [['05IX2gold_001', 900]], result: 'Journal q_alms 90\nChoice "I have none." 2' }), info({ id: 'poor', actor: 'iulus', result: 'Choice "I have none." 2' }), info({ id: 'no', actor: 'iulus', disposition: 70, conds: [['01500', 2]], result: 'Journal q_alms 1' }), npc('iulus'), ...hall('iulus')]).byId;
  const s = p.q_alms.steps[0];
  assert.deepEqual([s.expectInfo, s.sameInfo, s.choices.map((x: { n: number }) => x.n), s.mood], ['poor', ['rich'], [2], 70], JSON.stringify(s));
});

test('whoever a line sends along follows; whoever its script lays dead is found; whoever its own script takes away ends the plan (mv_recoverwidowmaker, ms_thief 60, romance_ahnassi 33)', () => {
  const p = run([...quest('q_axe', [10, 50], 50), ...quest('q_thief', [40, 60], 60), ...quest('q_love', [30, 33, 37], 37),
    scpt('sadri', 'begin sadri\n"alvan"->PositionCell 1 2 3 0 "Hall"\n"tadera"->SetHealth 0\nstopscript sadri\nend'), scpt('taderascript', 'begin taderascript\nif ( GetDeadCount "tadera" > 0 )\nif ( GetJournalIndex q_thief >= 40 )\nif ( OnActivate == 1 )\nJournal q_thief 60\nendif\nendif\nendif\nend'),
    scpt('ahnassiscript', 'begin ahnassiscript\nif ( GetJournalIndex q_love == 33 )\nDisable\nendif\nend'),
    dial('axe', 0), info({ id: 'a', actor: 'botrir', conds: [['04JX0q_axe', 0]], result: 'Journal q_axe 10\nAiFollow Player 0 0 0 0' }), info({ id: 'b', actor: 'botrir', conds: [['04JX0q_axe', 10]], result: 'Journal q_axe 50' }),
    dial('thief', 0), info({ id: 't', actor: 'botrir', result: 'Journal q_thief 40\nStartScript sadri' }),
    dial('friend', 0), info({ id: 'f3', actor: 'ahnassi', conds: [['04JX0q_love', 0]], result: 'Journal q_love 30' }), info({ id: 'f7', actor: 'ahnassi', conds: [['01500', 1]], result: 'Journal q_love 37' }), info({ id: 'no', actor: 'ahnassi', conds: [['01500', 2]], result: 'Journal q_love 33' }), info({ id: 'q', actor: 'ahnassi', conds: [['04JX3q_love', 30]], result: 'Choice "Yes" 1 "No" 2' }),
    npc('botrir'), npc('alvan'), npc('tadera', { script: 'taderascript' }), npc('ahnassi', { script: 'ahnassiscript' }), ...hall('botrir', 'alvan', 'tadera', 'ahnassi')]).byId;
  assert.equal(p.q_axe.steps[1].follows, true);
  assert.deepEqual([p.q_thief.steps[1].act, p.q_thief.steps[1].laid, p.q_thief.steps[1].activate], ['kill', true, true]);
  assert.deepEqual(stepsOf(p.q_love), [['talk', 30], ['talk', 37]]);
});

test('a death its script never sees in OpenMW is not asked for, and not called impossible in the original (mv_runawayslave 90)', () => {
  const p = run([...quest('q_slave', [10, 90, 100], 100), scpt('slavescript', 'begin slavescript\nif ( GetCurrentAiPackage != 3 )\nreturn\nendif\nif ( OnDeath == 1 )\nJournal q_slave 90\nendif\nend'),
    dial('slave', 0), info({ id: 'a', actor: 'reeh', conds: [['04JX0q_slave', 0]], result: 'Journal q_slave 10' }), info({ id: 'b', actor: 'im', conds: [['04JX3q_slave', 10]], result: 'Journal q_slave 100' }), npc('reeh', { script: 'slavescript' }), npc('im'), ...hall('reeh', 'im')]).byId;
  assert.deepEqual(stepsOf(p.q_slave), [['talk', 10], ['talk', 100]]);
  assert.match(why(p.q_slave, 90), /^not reachable in OpenMW either/);
});

const alive = Buffer.alloc(96); alive.writeInt32LE(50, 40);
const creature = (id: string, script?: string) => record('CREA', [['NAME', z(id)], ['NPDT', alive], ...(script ? [['SCRI', z(script)] as Sub] : [])]);

test('a speaker or victim whose own script shows them only at a value gets that value first (co_11 40, hh_stronghold 70, ms_natural 40, ms_summoner 1)', () => {
  const p = run([...quest('q_guard', [40], 40), ...quest('q_camp', [70], 70), ...quest('q_nat', [10, 40], 40), ...quest('q_summ', [1], 1), ...quest('q_port', [70], 70), glob('state'),
    scpt('gratianscript', 'begin gratianscript\nshort guard\nif ( guard == 0 )\nif ( GetJournalIndex q_port < 70 )\nDisable\nendif\nif ( GetJournalIndex q_port >= 70 )\nEnable\nendif\nendif\nend'),
    scpt('foreman', 'begin foreman\nif ( state <= 0 )\nDisable\nendif\nif ( state == 3 )\nEnable\nendif\nend'),
    scpt('gaenorb', 'begin gaenorb\nif ( GetJournalIndex q_nat < 25 )\nDisable\nendif\nif ( GetJournalIndex q_nat == 25 )\nEnable\nendif\nif ( OnDeath == 1 )\nJournal q_nat 40\nendif\nend'),
    scpt('gaenortimer', 'begin gaenortimer\nshort myday\nshort gone\nif ( myday != Day )\nset gone to gone + 1\nset myday to Day\nendif\nif ( gone > 2 )\nJournal q_nat 25\nendif\nend'),
    scpt('ovisscript', 'begin ovisscript\nif ( "drathas".change != 1 )\nDisable\nelseif ( "drathas".change == 1 )\nEnable\nendif\nif ( OnDeath == 1 )\nJournal q_summ 1\nendif\nend'),
    scpt('cellcheck', 'begin cellcheck\nif ( CellChanged == 1 )\nset "drathas".change to 1\nendif\nend'), scpt('drathasscript', 'begin drathasscript\nshort change\nend'),
    dial('hire', 0), info({ id: 'h', actor: 'gratian', result: 'Journal q_guard 40' }), dial('camp', 0), info({ id: 'c', actor: 'durbul', result: 'Journal q_camp 70' }),
    dial('favor', 0), info({ id: 'f', actor: 'zeno', result: 'Journal q_nat 10\nStartScript gaenortimer' }), dial('rumors', 0), info({ id: 'r', actor: 'drathas', result: 'StartScript cellcheck' }),
    npc('gratian', { script: 'gratianscript' }), npc('durbul', { script: 'foreman' }), npc('gaenor_b', { script: 'gaenorb' }), npc('zeno'), npc('drathas', { script: 'drathasscript' }), npc('ovis', { script: 'ovisscript' }),
    ...hall('gratian', 'durbul', 'gaenor_b', 'zeno', 'drathas', 'ovis')]).byId;
  assert.deepEqual(p.q_guard.steps[0].seams, [{ k: 'journal', quest: 'q_port', value: 70 }]);
  assert.deepEqual(p.q_camp.steps[0].seams, [{ k: 'global', name: 'state', value: 3 }]);
  assert.deepEqual(p.q_nat.steps.map((s: P & { days?: number }) => [s.act, s.stage, s.days]), [['talk', 10, undefined], ['script', 25, 3], ['kill', 40, undefined]]);
  const met = p.q_summ.steps[0].seams[0] as unknown as Record<string, unknown>;
  assert.deepEqual([met['k'], met['npc'], met['expectInfo'], met['leave']], ['talk', 'drathas', 'r', true]);
});

test('a script\'s own "done so far" does not hide where it puts its owner (tg_ss_greedyslaver 30: Brallion in Fara\'s Hole from 10, outside again from 50)', () => {
  const p = run([...quest('q_ring', [10, 30, 60], 60), scpt('brallionscript', 'begin brallionscript\nshort doonce\nif ( doonce == -1 )\nreturn\nendif\nif ( doonce == 0 )\nif ( GetJournalIndex q_ring >= 10 )\nbrallion->PositionCell 80,100,140,0 "Tavern"\nset doonce to 1\nendif\nendif\nif ( doonce == 1 )\nif ( GetJournalIndex q_ring >= 50 )\nPositionCell 1 2 3 0 "Hall"\nset doonce to -1\nendif\nendif\nend'),
    dial('ring', 0), info({ id: 's', actor: 'stacey', conds: [['04JX0q_ring', 0]], result: 'Journal q_ring 10' }), info({ id: 'b', actor: 'brallion', conds: [['04JX0q_ring', 10]], result: 'Journal q_ring 30' }), info({ id: 'c', actor: 'stacey', conds: [['04JX3q_ring', 30]], result: 'Journal q_ring 60' }),
    npc('stacey'), npc('brallion', { script: 'brallionscript' }), ...hall('stacey', 'brallion'), cell('Tavern', [['x', 1, 2, 3]])]).byId;
  assert.deepEqual([p.q_ring.steps[1].npc, p.q_ring.steps[1].cell, p.q_ring.steps[1].pos], ['brallion', 'tavern', [80, 100, 140]]);
});

test('who comes out at an hour is waited for on the character\'s own clock (co_13a 20: Toralf between 20 and 22)', () => {
  const p = run([...quest('q_night', [10, 20], 20), glob('gamehour'),
    scpt('toralfscript', 'begin toralfscript\nif ( GetJournalIndex q_night < 10 )\nDisable\nendif\nif ( GetJournalIndex q_night == 10 )\nif ( GameHour > 20 )\nif ( GameHour < 22 )\nEnable\nendif\nendif\nendif\nend'),
    dial('camp', 0), info({ id: 'a', actor: 'zeno', result: 'Journal q_night 10' }), info({ id: 'b', actor: 'toralf', result: 'Journal q_night 20' }), npc('zeno'), npc('toralf', { script: 'toralfscript' }), ...hall('zeno', 'toralf')]).byId;
  const s = p.q_night.steps[1].seams[0] as unknown as Record<string, unknown>;
  assert.deepEqual([s['k'], s['value'], s['shows']], ['hour', 21, 'toralf']);
});

test('a spell the speaker\'s script asks for every frame is given, not the local it sets (bm_skaalattack 50)', () => {
  const p = run([...quest('q_ill', [50], 50), scpt('korstscript', 'begin korstscript\nshort ill\nif ( Player->GetSpell "wolf blood" == 1 )\nset ill to 1\nelse\nset ill to 0\nendif\nend'),
    dial('infected', 0), info({ id: 'k', actor: 'korst', conds: [['03sX0ill', 1]], result: 'Journal q_ill 50' }), npc('korst', { script: 'korstscript' }), ...hall('korst')]).byId;
  assert.deepEqual(p.q_ill.steps[0].seams, [{ k: 'spell', id: 'wolf blood', npc: 'korst', name: 'ill' }]);
});

test('a stage that waits for the death of creatures is a fight, all of them, not a hook (tr_shrinedead 50: five Profane; tr_mhattack 30: four and four; tr_killgoblins 50: the other chief first)', () => {
  const p = run([...quest('q_shrine', [50], 50), ...quest('q_plaza', [30], 30), ...quest('q_chiefs', [50], 50), glob('fabattack'),
    scpt('profane', 'begin profane\nif ( OnDeath == 1 )\nif ( GetDeadCount lich_p >= 5 )\nJournal q_shrine 50\nendif\nendif\nend'),
    scpt('check', 'begin check\nif ( fabattack == 1 )\nif ( GetDeadCount "hulkin" >= 2 )\nif ( GetDeadCount "verm" >= 2 )\nJournal q_plaza 30\nendif\nendif\nendif\nend'),
    scpt('chief', 'begin chief\nif ( OnDeath == 1 )\nif ( GetDeadCount chief2 > 0 )\nJournal q_chiefs 50\nendif\nendif\nend'),
    creature('lich_p', 'profane'), creature('hulkin'), creature('verm'), creature('chief1', 'chief'), creature('chief2'), npc('x'), ...hall('x', 'lich_p', 'lich_p', 'lich_p', 'lich_p', 'lich_p', 'hulkin', 'hulkin', 'verm', 'verm', 'chief1', 'chief2')]).byId;
  const seen = (id: string) => p[id].steps.map((s: { act: string; stage: number; npc: string; seams: Record<string, unknown>[] }) => [s.act, s.stage, s.npc, s.seams.filter((x) => x['k'] === 'dead').map((x) => `${x['npc']} ${x['n'] ?? 1}`)]);
  assert.deepEqual(seen('q_shrine'), [['kill', 50, 'lich_p', ['lich_p 4']]]);
  assert.deepEqual(seen('q_plaza'), [['kill', 30, 'hulkin', ['hulkin 1', 'verm 2']]]);
  assert.deepEqual(seen('q_chiefs'), [['kill', 50, 'chief1', ['chief2 1']]]);
});

test('a count of deaths a line asks for is fought, by all whose script adds to it, and only its reading is looked at (bm_frostgiant1 80, co_13 20, ms_battlebots2 20)', () => {
  const p = run([...quest('q_trolls', [80], 80), ...quest('q_nords', [20], 20), ...quest('q_bots', [20], 20), ...quest('q_few', [30], 30), glob('trollsdead'), glob('nord'), glob('state'), glob('few'),
    scpt('trollscript', 'begin trollscript\nif ( OnDeath == 1 )\nset trollsdead to ( trollsdead + 1 )\nendif\nend'),
    scpt('nordscript', 'begin nordscript\nif ( GetDisabled == 1 )\nif ( state >= 22 )\nEnable\nendif\nendif\nif ( OnDeath == 1 )\nset nord to ( nord + 1 )\nendif\nend'),
    scpt('fewscript', 'begin fewscript\nif ( OnDeath == 1 )\nset few to ( few + 1 )\nendif\nend'),
    scpt('botscript', 'begin botscript\nshort off\nif ( GetDeadCount bot1 == 1 )\nif ( GetDeadCount bot2 == 1 )\nset off to 1\nendif\nendif\nend'),
    dial('trolls', 0), info({ id: 't', actor: 'krish', conds: [['02fX0trollsdead', 3]], result: 'Journal q_trolls 80' }), dial('nords', 0), info({ id: 'n', actor: 'falco', conds: [['02fX0nord', 2]], result: 'Journal q_nords 20' }),
    dial('bots', 0), info({ id: 'b', actor: 'ignatius', conds: [['03sX0off', 1]], result: 'Journal q_bots 20' }), dial('few', 0), info({ id: 'f', actor: 'falco', conds: [['02fX0few', 5]], result: 'Journal q_few 30' }),
    creature('troll', 'trollscript'), creature('bot1'), creature('bot2'), creature('one', 'fewscript'), npc('krish'), npc('falco'), npc('ignatius', { script: 'botscript' }), npc('nord_a', { script: 'nordscript' }), npc('nord_b', { script: 'nordscript' }),
    ...hall('krish', 'falco', 'ignatius', 'troll', 'troll', 'troll', 'bot1', 'bot2', 'one', 'nord_a', 'nord_b')]).byId;
  const seen = (id: string) => p[id].steps[0].seams.map((x: Record<string, unknown>) => [x['k'], x['npc'] ?? x['name'], x['n'] ?? x['value'] ?? 1, ...(x['counts'] ? [x['counts']] : [])]);
  assert.deepEqual(seen('q_trolls'), [['dead', 'troll', 3, { name: 'trollsdead', value: 3 }]]);
  assert.deepEqual(seen('q_nords'), [['global', 'state', 22], ['dead', 'nord_a', 1], ['dead', 'nord_b', 1, { name: 'nord', value: 2 }]]);
  assert.deepEqual(seen('q_bots'), [['dead', 'bot1', 1], ['dead', 'bot2', 1, { npc: 'ignatius', name: 'off', value: 1 }]]);
  assert.deepEqual(seen('q_few'), [['global', 'few', 5]], 'not that many stand anywhere');
});

test('OT3-2308: a death is counted where the quest stands, and a speaker\'s variable another line wrote is known (va_vamphunter 100: the twelve are not her own clan, nor she herself; ms_battlebots1 70: WinLose is 2 since 20)', () => {
  const add = (q: string, id: string) => scpt(id, `begin ${id}\nif ( OnDeath == 1 )\nif ( GetJournalIndex "${q}" == 10 )\nset vkills to ( vkills + 1 )\nendif\nendif\nend`);
  const p = run([...quest('q_hunt', [10, 20], 20), ...quest('q_other', [10], 10), ...quest('q_bots', [20, 70], 70), glob('vkills'), add('q_other', 'ours'), add('q_hunt', 'theirs'),
    scpt('botscript', 'begin botscript\nshort winlose\nend'),
    dial('hunt', 0), info({ id: 'h2', actor: 'dame', conds: [['02fX3vkills', 2], ['04JX0q_hunt', 10]], result: 'Journal q_hunt 20' }), info({ id: 'h1', actor: 'dame', conds: [['04JX4q_hunt', 10]], result: 'Journal q_hunt 10' }),
    dial('repair', 0), info({ id: 'won', actor: 'ignatius', conds: [['03sX0winlose', 0], ['04JX3q_bots', 20]], result: 'Journal q_bots 70' }), info({ id: 'fix', actor: 'ignatius', conds: [['04JX4q_bots', 20]], result: 'Journal q_bots 20\nset ignatius.WinLose to 2' }),
    npc('dame', { script: 'ours' }), npc('v1', { script: 'theirs' }), npc('v2', { script: 'theirs' }), npc('ignatius', { script: 'botscript' }), ...hall('dame', 'v1', 'v2', 'ignatius')]).byId;
  const seams = (id: string) => p[id].steps[1].seams.map((x: Record<string, unknown>) => [x['k'], x['npc'], x['name'] ?? '', x['value'] ?? 1]);
  assert.deepEqual(seams('q_hunt'), [['dead', 'v1', '', 1], ['dead', 'v2', '', 1]], JSON.stringify(p.q_hunt.steps));
  assert.deepEqual(seams('q_bots'), [['local', 'ignatius', 'winlose', 0]], JSON.stringify(p.q_bots.steps));
});

test('OT3-2308: a follower fetched to a kill who stops following there is looked for there (fg_vas 105: Ulyne Henim in the tower, not at home)', () => {
  const p = run([...quest('q_vas', [10, 20, 30, 40], 40), dial('vas', 0), info({ id: 'v4', actor: 'boss', conds: [['06DX2ulyne', 0]], result: 'Journal q_vas 40' }), dial('fight', 0), info({ id: 'f', actor: 'ulyne', conds: [['04JX4q_vas', 10]], result: 'Journal q_vas 10\nAiFollow Player 0 0 0 0' }),
    dial('done', 0), info({ id: 'd', actor: 'ulyne', conds: [['04JX0q_vas', 20]], result: 'Journal q_vas 30\nAiWander 128 6 0' }), scpt('ulynefollow', 'begin ulynefollow\nif ( GetCurrentAiPackage == 3 )\nif ( GetDeadCount "daris" > 0 )\nJournal q_vas 20\nendif\nendif\nend'),
    npc('boss'), npc('ulyne', { script: 'ulynefollow' }), npc('daris'), ...hall('ulyne', 'boss'), cell('tower', [['hall_door', 0, 0, 0], ['daris', 10, 20, 30]])]).byId.q_vas;
  assert.deepEqual(p.steps.map((s: { stage: number }) => s.stage), [10, 20, 30, 40], JSON.stringify(p.steps));
  assert.equal(p.steps[3].seams.find((x: { k: string }) => x.k === 'dead').cell, 'tower');
});

test('what somebody felled earlier had on them is asked for in all, not on top of what the body paid (BM_MeadHall 50: one heart, not two)', () => {
  const beast = record('CREA', [['NAME', z('beast')], ['NPDT', alive], ['SCRI', z('beastdead')], ['NPCO', Buffer.concat([i32(1), Buffer.from('heart'.padEnd(32, '\0'))])]]);
  const p = run([...quest('q_hall', [40, 50, 60], 60), scpt('beastdead', 'begin beastdead\nif ( OnDeath == 1 )\nJournal q_hall 40\nendif\nend'), beast, npc('svenja'),
    dial('the beast', 0), info({ id: 'h', actor: 'svenja', conds: [['04JX0q_hall', 40], ['05IX0heart', 1]], result: 'Journal q_hall 50' }),
    dial('one pick', 0), info({ id: 'k', actor: 'svenja', conds: [['04JX0q_hall', 50], ['05IX0pick', 1]], result: 'Journal q_hall 60' }), ...hall('svenja', 'beast')]).byId;
  assert.deepEqual(p['q_hall'].steps.map((s: { act: string; seams: unknown[] }) => [s.act, s.seams]), [['kill', []], ['talk', [{ k: 'item', id: 'heart', n: 1, total: 1 }]], ['talk', [{ k: 'item', id: 'pick', n: 1 }]]]);
});

test('a death a script has read once is not there for its next read in the same run (va_vamphunter: 70 by day, never 60 by night)', () => {
  const block = (hour: string, stage: number) => `if ( GetJournalIndex q_ano >= 20 )\nif ( OnDeath == 1 )\nif ( ${hour} )\nJournal q_ano ${stage}\nendif\nendif\nendif\n`;
  const p = run([...quest('q_ano', [20, 60, 70], 70), ...quest('q_two', [30, 40], 40), glob('gamehour'), glob('state'),
    scpt('anoscript', `begin anoscript\n${block('GameHour >= 9', 70)}${block('GameHour < 9', 60)}end`),
    // Blocks of which only one runs: each reads the death for itself.
    scpt('twoscript', 'begin twoscript\nif ( state == 1 )\nif ( OnDeath == 1 )\nJournal q_two 40\nendif\nendif\nif ( state == 0 )\nif ( OnDeath == 1 )\nJournal q_two 30\nendif\nendif\nend'),
    npc('ano', { script: 'anoscript' }), npc('two', { script: 'twoscript' }), npc('x'), dial('hunter', 0), info({ id: 'h', actor: 'x', result: 'Journal q_ano 20' }), ...hall('ano', 'two', 'x')]).byId;
  assert.deepEqual(p['q_ano'].steps.map((s: { stage: number }) => s.stage), [20, 70]);
  assert.deepEqual(p['q_ano'].steps[1].seams, [{ k: 'hour', value: 22 }]);
  assert.match(p['q_ano'].skipped.find((s: { stage: number }) => s.stage === 60).why, /not reachable in OpenMW either: anoscript reads OnDeath earlier/);
  assert.equal(p['q_two'].steps[0].stage, 30);
});

test('a stage that asks for poison and blindness gets both, not blows (co_12a 40: Carnius\' arrows)', () => {
  const p = run([...quest('q_arrow', [40], 40), scpt('falco', 'begin falco\nif ( GetEffect sEffectPoison == 1 )\nif ( GetEffect sEffectBlind == 1 )\nsethealth 0\nJournal q_arrow 40\nendif\nendif\nend'), npc('falco g', { script: 'falco' }), ...hall('falco g')]).byId;
  assert.deepEqual([p['q_arrow'].steps[0].act, p['q_arrow'].steps[0].means], ['kill', ['kwama_poison', "alad's caliginy"]]);
});

test('a speaker whose own script measures how near a thing stands is led to it: a value from outside lasts one frame (co_estate 40)', () => {
  const p = run([...quest('q_estate', [40], 40), scpt('aldamscript', 'begin aldamscript\nshort torch\nif ( GetDistance "torch_1" <= 1000 )\nset torch to 1\nelseif ( GetDistance "torch_3" <= 1000 )\nset torch to 3\nelse\nset torch to 0\nendif\nend'),
    npc('aldam', { script: 'aldamscript' }), dial('estate', 0), info({ id: 'e', actor: 'aldam', conds: [['03sX0torch', 3]], result: 'Journal q_estate 40' }),
    record('STAT', [['NAME', z('torch_1')]]), record('STAT', [['NAME', z('torch_3')]]), ...hall('aldam'), cell('Yard', [['torch_1', 1, 2, 3], ['torch_3', 500, 600, 7]])]).byId;
  const s = p['q_estate'].steps[0];
  assert.deepEqual(s.seams, [{ k: 'led', npc: 'aldam', name: 'torch', value: 3, cell: 'yard', pos: [500, 600, 7] }]);
  assert.deepEqual([s.cell, s.pos], ['yard', [500, 600, 7]]);
});

test('somebody their own script hides below a stage waits for that stage, though another line lets them out (tr_missinghand_02 1: Almalexia, TR_MazedBand 90)', () => {
  const p = run([...quest('q_hand', [1], 1), ...quest('q_band', [90], 90), scpt('almascript', 'begin almascript\nif ( GetDisabled == 0 )\nif ( GetJournalIndex q_band < 90 )\nDisable\nendif\nendif\nend'),
    npc('alma', { script: 'almascript' }), npc('gavas'), dial('hand', 0), info({ id: 'h', actor: 'alma', result: 'Journal q_hand 1' }), dial('speak', 0), info({ id: 'g', actor: 'gavas', result: 'almalexia->enable\nalma->enable\nJournal q_band 90' }), ...hall('alma', 'gavas')]).byId;
  assert.deepEqual(p['q_hand'].steps[0].seams, [{ k: 'journal', quest: 'q_band', value: 90 }]);
});

test('a script nobody has started moves nobody: a stage given by a seam starts none (co_13 40: Carnius Magius is in Fort Frostmoth)', () => {
  const p = run([...quest('q_nine', [10], 10), ...quest('q_late', [40], 40), scpt('timerscript', 'begin timerscript\nif ( GetJournalIndex q_nine >= 10 )\n"carnius"->PositionCell 100 200 300 0 "Yard"\nendif\nend'),
    npc('carnius'), npc('falco'), dial('nine', 0), info({ id: 'n', actor: 'falco', result: 'Journal q_nine 10\nStartScript timerscript' }),
    dial('late', 0), info({ id: 'l', actor: 'carnius', conds: [['04JX0q_nine', 10]], result: 'Journal q_late 40' }), ...hall('carnius', 'falco'), cell('Yard', [])]).byId;
  assert.deepEqual([p['q_late'].steps[0].cell, p['q_late'].steps[0].seams], ['hall', [{ k: 'journal', quest: 'q_nine', value: 10 }]]);
});

test('Position takes nobody out of the cell they are in: the line that sent them outdoors is heard first (bm_skaalattack 50: Korst Wind-Eye)', () => {
  const p = run([...quest('q_siege', [30, 50], 50), scpt('wolfscript', 'begin wolfscript\nif ( OnDeath == 1 )\nJournal q_siege 30\n"korst"->Position 100 200 300 0\nendif\nend'),
    npc('korst'), npc('tharsten'), npc('wolf', { script: 'wolfscript' }), dial('cure', 0), info({ id: 'c', actor: 'korst', conds: [['04JX0q_siege', 30]], result: 'Journal q_siege 50' }),
    dial('prove', 0), info({ id: 'p', actor: 'tharsten', result: 'Journal q_draugr 20\n"korst"->PositionCell 100 200 300 0 "Lake Fjalding"' }), ...quest('q_draugr', [10, 20], 20), dial('greeting 1', 2), info({ id: 'gd', actor: 'tharsten', conds: [['04JX0q_draugr', 0]], result: 'Journal q_draugr 10' }), ...hall('korst', 'tharsten', 'wolf'), cell('', [], false, 0, 0)]).byId['q_siege'];
  const t = p.steps[0].seams[0];
  assert.deepEqual([t?.k, t?.npc, t?.topic, t?.expectInfo, t?.stands], ['talk', 'tharsten', 'prove', 'p', { k: 'journal', quest: 'q_draugr', value: 10 }]);
  assert.equal(p.steps.at(-1).cell, '0,0');
});

test('a line only for somebody without a price on their head is asked with none, after the deaths it wants (town_balmora 35)', () => {
  const p = (conds: [string, number][]) => run([...quest('q_town', [35], 35), npc('larrius'), npc('thug'), dial('work', 0), info({ id: 'w', actor: 'larrius', conds: [['06DX0thug', 1], ...conds], result: 'Journal q_town 35' }), ...hall('larrius', 'thug')]).byId['q_town'].steps[0];
  assert.equal(p([['01430', 0]]).noBounty, true);
  assert.equal(p([]).noBounty, undefined);
});

test('a script hides the last victim when the quest has not begun: it is begun first (ms_barbarianbookc 1: Thrud)', () => {
  const p = run([...quest('q_book', [100], 100), ...quest('q_bookc', [1], 1), npc('thrud'), npc('dilborn', { script: 'dilbornscript' }), npc('thug'),
    scpt('dilbornscript', 'begin dilbornscript\nshort control\nif ( GetJournalIndex q_book == 110 )\nreturn\nendif\nif ( GetDeadCount "thug" == 1 )\nif ( control < 2 )\nset control to 2\nendif\nendif\nif ( control == 2 )\nif ( GetJournalIndex q_book < 1 )\n"thrud"->disable\nset control to 3\nendif\nendif\nif ( control == 2 )\nif ( GetDeadCount "thrud" == 1 )\nif ( GetDeadCount "dilborn" == 1 )\nJournal q_bookc 1\nset control to 3\nendif\nendif\nendif\nend'),
    dial('book', 0), info({ id: 'b', actor: 'thrud', result: 'Journal q_book 100' }), ...hall('thrud', 'dilborn', 'thug')]).byId['q_bookc'];
  assert.ok(p.steps[0].seams.some((x: { k: string; quest?: string; value?: number }) => x.k === 'journal' && x.quest === 'q_book' && x.value === 1), JSON.stringify(p.steps[0].seams));
  assert.equal(p.steps[0].npc, 'thug', 'the latch reads Thrud and Dilborn once: the thug falls last');
});

test('a thing that works only for some is used by such a one (bm_lycanthropycure 20: the scroll returns unless PCWerewolf is 1)', () => {
  const p = run([...quest('q_cure', [20], 20), record('GLOB', [['NAME', z('pcwolf')], ['FNAM', raw('s')], ['FLTV', f32(0)]]), record('BOOK', [['NAME', z('scroll')], ['SCRI', z('scrollscript')]]),
    scpt('scrollscript', 'begin scrollscript\nshort OnPCEquip\nif ( pcwolf != 1 )\nreturn\nendif\nif ( OnPCEquip == 1 )\nJournal q_cure 20\nset pcwolf to -1\nendif\nend')]).byId['q_cure'].steps[0];
  assert.deepEqual([p.act, p.item, p.use, p.seams], ['script', 'scroll', true, [{ k: 'global', name: 'pcwolf', value: 1 }]]);
});

test('health is asked in points: raised to what the line wants, and a line for the weak does not shut it (cx_backpath 50 to 60: Yagrum Bagarn)', () => {
  const p = run([...quest('q_back', [25, 50, 60, 65], 65), npc('yagrum'), dial('enchant', 0),
    info({ id: 'weak', actor: 'yagrum', conds: [['04JX3q_back', 25], ['01644', 200]] }),
    info({ id: 'strong', actor: 'yagrum', conds: [['04JX3q_back', 25], ['01643', 230]], result: 'Journal q_back 50' }),
    info({ id: 'fair', actor: 'yagrum', conds: [['04JX3q_back', 25], ['01643', 200]], result: 'Journal q_back 60' }),
    info({ id: 'late', actor: 'yagrum', conds: [['04JX3q_back', 25], ['01644', 200]], result: 'Journal q_back 65' }),
    info({ id: 'begin', actor: 'yagrum', conds: [['04JX4q_back', 25]], result: 'Journal q_back 25' }), ...hall('yagrum')]).plans.filter((x: { id: string; quest?: string }) => x.id.startsWith('q_back'));
  const step = (n: number) => p.flatMap((x: { steps: { stage: number; seams: unknown }[] }) => x.steps).find((x: { stage: number }) => x.stage === n);
  assert.deepEqual([step(50)?.seams, step(60)?.seams, step(65)?.act], [[{ k: 'health', value: 230 }], [{ k: 'health', value: 200 }], 'hook'], JSON.stringify(p));
});

test('OT3-2308: the character goes where a script runs on them: to a body, to a note it activates, to a fight down to 50 points, to a chest that wants the bone; what asks for more stays with the hook', () => {
  const at = (body: string) => `begin s\nshort once\n${body}\nend\n`;
  const t = run([...quest('q_a', [10, 20, 30, 40, 50], 50), record('BOOK', [['NAME', z('note')], ['SCRI', z('notescript')]]), record('CONT', [['NAME', z('chest')]]), record('MISC', [['NAME', z('bone')]]), record('MISC', [['NAME', z('key')]]),
    scpt('bearscript', at('if ( GetJournalIndex q_a < 10 )\nif ( once == 0 )\nif ( GetDistance Player <= 512 )\nJournal q_a 10\nendif\nendif\nendif')), npc('bear', { script: 'bearscript' }),
    scpt('notescript', at('if ( OnActivate == 1 )\nif ( player->GetItemCount "key" > 0 )\nJournal q_a 20\nendif\nendif')),
    scpt('ulfscript', at('if ( GetJournalIndex q_a >= 20 )\nif ( GetHealth <= 50 )\nif ( once == 0 )\nJournal q_a 30\nendif\nendif\nendif')), npc('ulf', { script: 'ulfscript' }),
    scpt('bonescript', at('if ( "chest"->GetItemCount "bone" > 0 )\nJournal q_a 40\nendif')),
    scpt('walkscript', at('if ( GetDistance "ulf" < 200 )\nJournal q_a 50\nendif')), npc('walker', { script: 'walkscript' }),
    ...hall('bear', 'note', 'ulf', 'chest', 'walker')]), p = t.byId['q_a'];
  const by = (n: number) => p.steps.find((x: { stage: number }) => x.stage === n);
  assert.ok(t.cells['hall']?.via, 'the way out of a cell only such a step goes to');
  assert.deepEqual([by(10).reach?.npc, by(10).reach?.cell, by(10).reach?.touch], ['bear', 'hall', undefined]);
  assert.deepEqual([by(20).reach?.npc, by(20).reach?.touch, by(20).seams], ['note', true, [{ k: 'item', id: 'key', n: 1 }]]);
  assert.deepEqual([by(30).reach?.npc, by(30).reach?.strike], ['ulf', { below: 50 }]);
  assert.deepEqual([by(40).reach, by(40).seams.map((x: { k: string; container: string; items: string[] }) => [x.k, x.container, x.items])], [undefined, [['put', 'chest', ['bone']]]]);
  assert.equal(by(50).reach, undefined);
});

test('OT3-2308: a script that returns until it is activated is activated, and what was picked up lies in the pack for the next talk (ms_piernette 1)', () => {
  const p = run([...quest('q_bowl', [1, 90], 90), record('MISC', [['NAME', z('bowl')], ['SCRI', z('bowlscript')]]), npc('piernette'),
    scpt('bowlscript', 'begin bowlscript\nshort once\nif ( OnActivate == 0 )\nReturn\nendif\nif ( once == 0 )\nJournal q_bowl 1\nset once to 1\nendif\nActivate\nend\n'),
    dial('bowl', 0), info({ id: 'thanks', actor: 'piernette', conds: [['04JX3q_bowl', 1], ['05IX3bowl', 1]], result: 'Journal q_bowl 90' }), ...hall('bowl', 'piernette')]).byId['q_bowl'];
  assert.deepEqual([p.steps[0].reach?.npc, p.steps[0].reach?.touch, p.steps[0].reach?.takes, p.steps[0].item, p.steps[1].seams], ['bowl', true, true, undefined, []]);
});

test('OT3-2308: a stage its script writes only while the quest stands elsewhere is not hooked there; the way that comes to it is taken when more is played on it (da_azura 30, eb_bone 50)', () => {
  const s30 = scpt('starscript', 'begin s\nif ( GetJournalIndex q_star == 20 )\nif ( GetDistance Player < 300 )\nJournal q_star 30\nendif\nendif\nend\n');
  const says = (id: string, was: number, now: number) => info({ id, actor: 'x', conds: [['04JX0q_star', was]], result: `Journal q_star ${now}` });
  const p = run([...quest('q_star', [20, 25, 30], 30), s30, npc('star', { script: 'starscript' }), npc('x'), dial('ring', 0), says('a', 0, 20), says('b', 20, 25), ...hall('star', 'x')]).byId['q_star'];
  assert.deepEqual(p.steps.map((x: { act: string; stage: number }) => `${x.act} ${x.stage}`), ['talk 20', 'script 30']);
  // A day later a script writes an index the journal has no page for: on the way, no other branch (ms_warlords_a 40).
  const w = run([...quest('q_war', [30, 40], 40), npc('oren', { script: 'orenscript' }), npc('x'), scpt('dayscript', 'begin dayscript\nif ( once == 0 )\nJournal q_war 35\nendif\nend\n'),
    scpt('orenscript', 'begin orenscript\nif ( GetJournalIndex q_war == 35 )\nif ( OnActivate == 1 )\nJournal q_war 40\nendif\nendif\nend\n'), dial('war', 0), info({ id: 'a', actor: 'x', result: 'Journal q_war 30\nStartScript dayscript' }), ...hall('oren', 'x')]).byId['q_war'];
  assert.deepEqual(w.steps.map((x: { act: string; stage: number }) => `${x.act} ${x.stage}`), ['talk 30', 'script 40'], JSON.stringify(w));
  assert.equal(w.steps[1].reach, undefined, 'nobody writes 40 before the day has passed');
});

test('what is said after the end of a quest has a way of its own, past the finished stage (tt_mountkand 110 is asked at 100)', () => {
  const p = run([...quest('q_kand', [100, 110], 100), npc('tharer'), dial('kand', 0), info({ id: 'more', actor: 'tharer', conds: [['04JX0q_kand', 100]], result: 'Journal q_kand 110' }),
    info({ id: 'end', actor: 'tharer', conds: [['04JX0q_kand', 0]], result: 'Journal q_kand 100' }), ...hall('tharer')]).byId;
  assert.deepEqual([p['q_kand'].steps.map((x: { stage: number }) => x.stage), p['q_kand+110']?.steps.map((x: { stage: number }) => x.stage)], [[100], [100, 110]], JSON.stringify(p['q_kand'].skipped));
});

test('creatures that rise again are felled as often as the script waits for (co_10 30: four spriggans, three deaths each)', () => {
  const rises = (wait: string) => `short deathvar\nif ( deathvar == 3 )\n${wait}\nendif\nif ( deathvar == 1 )\nResurrect\nendif`;
  const p = run([...quest('q_sprig', [30], 30), scpt('sprig1', `begin sprig1\n${rises('')}\nend`), scpt('sprig4', `begin sprig4\n${rises('if ( "s1".deathvar >= 3 )\nJournal q_sprig 30\nendif')}\nend`),
    creature('s1', 'sprig1'), creature('s4', 'sprig4'), npc('x'), ...hall('x', 's1', 's4')]).byId;
  assert.deepEqual(p.q_sprig.steps[0].falls.map((v: { npc: string; n: number }) => [v.npc, v.n]), [['s1', 3], ['s4', 3]]);
});

test('a creature that a line names is talked to like anybody (Vivec, Yagrum Bagarn), and one whose line attacks is not asked twice (ms_umbra 40)', () => {
  const p = run([...quest('q_god', [10], 10), ...quest('q_umbra', [40, 50], 50), dial('fate', 0), info({ id: 'v', actor: 'vivec', result: 'Journal q_god 10' }),
    dial('challenge', 0), info({ id: 'u5', actor: 'umbra', conds: [['01500', 2]], result: 'Journal q_umbra 50' }), info({ id: 'u4', actor: 'umbra', conds: [['01500', 1]], result: 'Journal q_umbra 40\nStartCombat Player' }), info({ id: 'u', actor: 'umbra', result: 'Choice "Die" 1 "Wait" 2' }),
    creature('vivec'), npc('umbra'), ...hall('vivec', 'umbra')]).byId;
  assert.deepEqual([p.q_god.steps[0].act, p.q_god.steps[0].npc], ['talk', 'vivec']);
  assert.deepEqual(stepsOf(p.q_umbra), [['talk', 50]]);
  assert.deepEqual(stepsOf(p['q_umbra+40']), [['talk', 40]], 'a plan of its own');
});

test('of two who could say a line, nobody picks the one in a cell without a door, or the one who attacks on sight (bm_rumors 10)', () => {
  const door = (to: string) => record('CELL', [['NAME', z('street')], ['DATA', i32(1, 0, 0)], ['FRMR', i32(900001)], ['NAME', z('adoor')], ['DODT', Buffer.alloc(24)], ['DNAM', z(to)], ['DATA', Buffer.alloc(24)]]);
  const recs = (fight?: number) => [...quest('q_rum', [10], 10), dial('rumors', 0), info({ id: 'r', result: 'Journal q_rum 10' }), npc('a smuggler'), npc('b local', fight === undefined ? {} : { fight }), npc('c local'), cell('nowhere', [['a smuggler', 1, 2, 3]]), cell('inn', [['b local', 1, 2, 3], ['c local', 9, 2, 3]]), door('inn')];
  assert.equal(run(recs()).byId.q_rum.steps[0].npc, 'b local');
  assert.equal(run(recs(90)).byId.q_rum.steps[0].npc, 'c local');
});

test('nobody is picked who lies dead by then through the script that wrote an earlier stage, or is switched off by it, while somebody else can say the line (bm_skaalattack 25 and 40)', () => {
  const recs = (gone: string, second = true) => [...quest('q_raid', [20, 25], 25), scpt('wolf_fell', `begin wolf_fell\nif ( OnDeath == 1 )\nJournal q_raid 20\n${gone}\nendif\nend`), creature('wolf', 'wolf_fell'),
    dial('raid', 0), info({ id: 'r', conds: [['04JX0q_raid', 20]], result: 'Journal q_raid 25' }), npc('a guard'), ...(second ? [npc('b villager')] : []), ...hall('wolf', 'a guard', ...(second ? ['b villager'] : []))];
  const last = (r: unknown[]) => { const x = run(r as never).byId.q_raid.steps.find((y: { stage: number }) => y.stage === 25); return x?.npc ?? `${x?.act}: ${x?.why}`; };
  assert.equal(last(recs('')), 'a guard');
  assert.equal(last(recs('"a guard"->SetHealth 0')), 'b villager');
  assert.equal(last(recs('"a guard"->Disable')), 'b villager');
  assert.match(last(recs('"a guard"->SetHealth 0', false)), /^hook: the speaker a guard is dead on this path/, 'nobody else: the step says why');
});

test('of a fight a script counts, whoever another\'s script keeps away until a value of an earlier quest is said to be away, the others are not (ms_battlebots2 20: two of the eight centurions wait for BotFix)', () => {
  const p = run([...quest('q_bots', [20], 20), scpt('tally', 'begin tally\nshort off\nif ( GetDeadCount bot1 == 1 )\nif ( GetDeadCount bot2 == 1 )\nset off to 1\nendif\nendif\nend'),
    scpt('keeper', 'begin keeper\nshort fixed\nshort once\nif ( old_ignatius.fixed == 0 )\nif ( once = 0 )\nbot2->disable\nset once to 1\nendif\nelse\nbot2->enable\nendif\nend'),
    dial('bots', 0), info({ id: 'b', actor: 'ignatius', conds: [['03sX0off', 1]], result: 'Journal q_bots 20' }), creature('bot1'), creature('bot2'), npc('ignatius', { script: 'tally' }), npc('old_ignatius', { script: 'keeper' }), ...hall('ignatius', 'old_ignatius', 'bot1', 'bot2')]).byId;
  assert.deepEqual(p.q_bots.steps[0].seams.map((x: { npc: string; hidden?: boolean }) => [x.npc, x.hidden ?? false]), [['bot1', false], ['bot2', true]]);
});
