// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The fast quest matrix's pure parts (wasm-build/mp-scenarios/_qmfast.mjs): what plays first, which
// plans one character plays, who waits for whom, and what a result means.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpDir } from './tmpdirs';

const LIB = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', '_qmfast.mjs');
const skip = fs.existsSync(LIB) ? false : 'wasm-build/ is not in this build context';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const lib = async (): Promise<any> => import(pathToFileURL(LIB).href);
const plan = (id: string, n = 1, cell = 'hall', more: object = {}) => ({ id, kind: 'quest', class: 'talk', steps: Array.from({ length: n }, (_, i) => ({ act: 'talk', stage: (i + 1) * 10, npc: `npc-${id}`, cell })), ...more });
const foot = (over: Record<string, object> = {}, ids: string[] = []) => Object.fromEntries(ids.map((id) => [id, { clash: {}, needs: [`npc-${id}`], kills: [], ...over[id] }]));
const ok = { seams: [] }, stop = (why: string, at = 20) => ({ seams: [], blocked: true, blockedAt: at, why });

test('the excerpt of the server log keeps who the sim peer had switched off, whatever else was said (finding 1462)', { skip }, async () => {
  const { logExcerpt } = await lib();
  const text = ['actor hroldar came into -21,17 as a puppet: simulated here again', 'nobody', ...Array.from({ length: 80 }, (_, i) => `CombatHit hroldar ${i}`)].join('\n');
  const got = logExcerpt(text, { words: ['hroldar'] }) as string[];
  assert.deepEqual([got.length, got[0]!.includes('as a puppet'), got.at(-1)], [40, true, 'CombatHit hroldar 79']);
});

test('the audits say what changed, and what never ran comes first', { skip }, async () => {
  const m = await lib();
  const audit = m.parseAudit(['| Finding | House quests |\n| hh_a (100) | 1 kill | fixed 505, 497 | test |\n| b8_x | 1 | defect 470, fixed | matrix seams 11-27; unrun: s1706 |\n| 480 (engine) | x |']);
  assert.deepEqual([...audit.keys()], ['hh_a', 'b8_x']);
  assert.deepEqual(audit.get('hh_a').fixed, [505, 497]);
  assert.deepEqual([m.priorityOf(plan('hh_a'), audit, false).tier, m.priorityOf(plan('q_new'), audit, false).tier, m.priorityOf(plan('b8_x'), audit, true).tier, m.priorityOf(plan('q_old'), audit, true).tier], [1, 2, 3, 4]);
});

test('a bundle never puts a plan after one it would feel, and nothing after an escort', { skip }, async () => {
  const m = await lib();
  const ids = ['a', 'b', 'c', 'd', 'e'], plans = ids.map((i) => plan(i));
  const f = foot({ a: { clash: { b: 'x' } }, c: { last: 'an escort' }, d: { clash: { e: 'x' } }, e: { clash: { d: 'x' } } }, ids);
  const bundles = m.pack(plans, f, { size: 10 });
  assert.equal(bundles.flatMap((b: { plans: unknown[] }) => b.plans).length, 5);
  for (const b of bundles) for (const [i, p] of b.plans.entries()) for (const q of b.plans.slice(0, i)) assert.ok(m.mayFollow(f, q.id, p.id), `${p.id} after ${q.id}`);
  assert.equal(bundles.length, 2, 'd and e cannot share a character in any order');
  assert.ok(m.pack(plans, f, { size: 2 }).every((b: { plans: unknown[] }) => b.plans.length <= 2));
  assert.deepEqual(m.pack(plans, f, { size: 10, tierOf: (p: { id: string }) => (p.id === 'e' ? 1 : 2) })[0].plans.map((p: { id: string }) => p.id), ['e'], 'the first tier first');
});

test('no seat takes a quest whose victim or speaker another seat is using, nor one that lies dead', { skip }, async () => {
  const m = await lib();
  const b = (needs: string[], shared: string[] = []) => ({ needs: new Set(needs), shared: new Set(shared) });
  assert.equal(m.nextBundle([b(['wolf'])], [b(['wolf'], ['wolf'])], new Map(), 0).at, -1, 'he is being killed over there');
  assert.equal(m.nextBundle([b(['ann']), b(['bob'])], [b(['ann'])], new Map(), 0).at, 1, 'another speaker first');
  assert.equal(m.nextBundle([b(['ann'])], [b(['ann'])], new Map(), 0).at, 0, 'the same speaker when there is no other');
  assert.deepEqual(m.nextBundle([b(['wolf'])], [], new Map([['wolf', 500]]), 100), { at: -1, wakeAt: 500 });
  assert.equal(m.nextBundle([b(['wolf'])], [], new Map([['wolf', 500]]), 600).at, 0);
});

test('a pair: the follower plays each step after the leader, and two plans are under way at once', { skip }, async () => {
  const m = await lib();
  let now = 0;
  const s = new m.SeatPlay([plan('p', 2), plan('q', 1)], foot({}, ['p', 'q']), { pair: true, now: () => now });
  const a = s.turn(0), b = s.turn(1);
  assert.deepEqual([a.row.plan.id, a.leader, b.row.plan.id, b.leader], ['p', true, 'q', true]);
  assert.equal(s.turn(0), null, 'B is still busy with q');
  s.finish(b, 1);
  const a2 = s.turn(1);
  assert.equal(a2, null, 'p is A\'s until its first step is done');
  s.finish(a, 0, { readyAt: 100 });
  assert.equal(s.turn(1), null, 'the shared body must stand again first');
  assert.equal(s.turn(0).row.plan.id, 'q', 'A follows B through q meanwhile');
  now = 100;
  const b2 = s.turn(1);
  assert.deepEqual([b2.row.plan.id, b2.step.stage, b2.leader], ['p', 10, false]);
});
test('a pair: one blocked character does not stop the other, and the end is the end of both', { skip }, async () => {
  const m = await lib();
  const s = new m.SeatPlay([plan('p', 3)], foot({}, ['p']), { pair: true });
  s.finish(s.turn(0), 0, { blocked: true });
  const seen = [];
  for (let t; (t = s.turn(1));) { seen.push(t.step.stage); s.finish(t, 1); }
  assert.deepEqual([seen, s.over], [[10, 20, 30], true]);
});
test('two friends: the one who leads the party begins a plan that is given another quest, that begins with a death, or whose people must be shown first', { skip }, async () => {
  const m = await lib(), base = plan('p', 1), of = (step: object) => ({ ...base, steps: [{ ...base.steps[0], ...step }] });
  for (const p of [of({ seams: [{ k: 'journal', quest: 'x', value: 10 }] }), of({ act: 'kill', seams: [] }), of({ act: 'talk', seams: [], enableable: true })]) {
    const s = new m.SeatPlay([p], foot({}, ['p']), { pair: true, together: true });
    assert.equal(s.turn(1), null, 'the friend waits');
    const t = s.turn(0);
    assert.equal(t.leader, true);
    s.finish(t, 0);
    assert.ok(s.turn(1), 'and plays it after');
    assert.ok(new m.SeatPlay([p], foot({}, ['p']), { pair: true }).turn(1), 'strangers: either begins');
  }
  assert.ok(new m.SeatPlay([of({ act: 'talk', seams: [] })], foot({}, ['p']), { pair: true, together: true }).turn(1), 'any other plan: either begins');
});

test('alone: one plan after the other, in the bundle\'s order', { skip }, async () => {
  const m = await lib();
  const s = new m.SeatPlay([plan('p', 2), plan('q', 1)], foot({}, ['p', 'q']));
  const seen = [];
  for (let t; (t = s.turn(0));) { seen.push(`${t.row.plan.id}${t.step.stage}`); s.finish(t, 0); }
  assert.deepEqual([seen, s.over], [['p10', 'p20', 'q10'], true]);
});

test('what a result means, and what it still needs', { skip }, async () => {
  const m = await lib();
  const p = plan('p', 3);
  const cls = (...attempts: object[]) => m.classOf(p, attempts).cls;
  assert.equal(m.classOf(p, undefined).cls, 'open');
  assert.equal(cls({ row: ok }), 'pass');
  assert.equal(cls({ row: stop('INFO 5 answered') }), 'defect');
  assert.equal(cls({ row: { seams: [], b: stop('INFO 5 answered') } }), 'defect', 'the second character counts');
  const company = { row: stop('INFO 5 answered'), before: ['x'] };
  assert.deepEqual([m.needs([company]), cls(company), cls(company, { row: ok }), cls(company, { row: stop('INFO 5') })], ['alone', 'open', 'company', 'defect']);
  const fault = { row: stop('runner: Target closed') };
  assert.deepEqual([m.needs([fault]), cls(fault), m.needs([fault, fault]), cls(fault, fault), cls(fault, { row: ok })], ['retry', 'open', null, 'runner', 'pass']);
  const slow = { row: stop('runner: timeout: seam wolf: GetDeadCount wolf reached 0') };
  assert.equal(cls(slow, slow), 'defect', 'the same words at the same step twice is not the machine');
  assert.equal(m.classOf(plan('none', 0, '', { orphan: true }), undefined).cls, 'original');
});
test('a fault of the plan: only when the game\'s own rules stop at the same step with the same line', { skip }, async () => {
  const m = await lib();
  const why = 'topic was answered by INFO 77, the plan wants 88', got = [{ row: stop(why) }];
  assert.equal(m.classOf(plan('p', 3), got, stop('greeting was answered by INFO 77, the plan wants 88')).cls, 'plan');
  assert.equal(m.classOf(plan('p', 3), got, stop('was answered by INFO 99, the plan wants 88')).cls, 'defect');
  assert.equal(m.classOf(plan('p', 3), got, stop(why, 30)).cls, 'defect');
  assert.equal(m.classOf(plan('p', 3), got, { seams: [] }).cls, 'defect', 'the data has a way');
  const teach = (n: string, d: number) => stop(`${n} does not offer "hire guards" even once taught (offered []; greeting INFO 6; disposition ${d})`);
  assert.equal(m.classOf(plan('p', 3), [{ row: teach('falco', 40) }], teach('falco', 45)).cls, 'plan', 'a topic the speaker does not have');
  assert.equal(m.classOf(plan('p', 3), [{ row: stop('the death of x did not set 70') }], stop('the death of x did not set 70')).cls, 'defect', 'a fight the model does not play excuses nothing');
});

test('a stopped run goes on: one file per plan, a half-written one counts as none', { skip }, async () => {
  const m = await lib();
  const io = { ...fs, join }, dir = tmpDir('qm-fast-');
  m.saveAttempt(dir, 'solo', plan('rank:mages guild'), { row: ok }, io);
  m.saveAttempt(dir, 'solo', plan('q_a'), { row: stop('runner: x') }, io);
  m.saveAttempt(dir, 'solo', plan('q_a'), { row: ok }, io);
  fs.writeFileSync(join(dir, 'solo', 'q_b.json'), '{"id":"q_b","att');
  const r = m.readResults(dir, 'solo', io);
  assert.deepEqual([...r.keys()].sort(), ['q_a', 'rank:mages guild']);
  assert.equal(r.get('q_a').attempts.length, 2);
  assert.equal(m.readResults(dir, 'pair', io).size, 0);
});

test('deaths are counted from the new text only, a line cut in two included', { skip }, async () => {
  const m = await lib();
  const t = new m.DeathTally();
  t.feed('{"event":"player.death","name":"qm-a-1"}\n{"event":"player.dea');
  t.feed('th","name":"qm-a-1"}\n{"event":"player.death","name":"qm-b"}\n');
  assert.deepEqual([t.of('qm-a-1'), t.of('qm-b'), t.of('qm-c')], [2, 1, 0]);
});
test('a journal nobody of this seat plays: a leak when another character just set it', { skip }, async () => {
  const m = await lib();
  const got = m.strays({ A_One: 5 }, { A_One: 5, a_two: 10, a_three: 1, mine: 9 }, new Set(['mine']), new Map([['a_two', 'qm-c']]));
  assert.deepEqual(got, [{ quest: 'a_two', from: null, to: 10, leakFrom: 'qm-c' }, { quest: 'a_three', from: null, to: 1, leakFrom: null }]);
});
test('the report names each kind apart and shows the server\'s lines under a defect', { skip }, async () => {
  const m = await lib();
  const plans = [plan('good'), plan('bad'), plan('left')];
  const r = m.report(plans, new Map([['good', { attempts: [{ row: ok }] }], ['bad', { attempts: [{ row: stop('no way'), serverLog: ['{"event":"quest.refused"}'], leaks: ['gold moved'] }] }]]), { mode: 'solo' });
  assert.deepEqual([r.totals.pass, r.totals.defect, r.totals.open, r.leaks.length], [1, 1, 1, 1]);
  assert.match(r.text, /\*\*bad\*\* at 20 \(A\): no way\n {2}- `\{"event":"quest.refused"\}`/);
  assert.match(r.text, /1 plans not played yet/);
});
