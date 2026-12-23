// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The fast quest matrix's crew (wasm-build/mp-scenarios/_qmcrew.mjs) with toy characters: every plan
// is played and has its file, a run goes on where the last one stopped, a plan that blocks in
// company is played again alone, a lost browser gives its work back, and state that arrives with
// the wrong character is a leak. The whole matrix goes through it in server/bots/questmodel.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { tmpDir } from './tmpdirs';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios');
const skip = fs.existsSync(join(DIR, '_qmcrew.mjs')) ? false : 'wasm-build/ is not in this build context';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const load = async (f: string): Promise<Any> => import(pathToFileURL(join(DIR, f)).href);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.min(5, ms / 200)));

class Toy {
  journal: Record<string, number> = {};
  gold = 0;
  closed = false;
  played: string[] = [];
  constructor(readonly name: string) {}
  async eval(expr: string): Promise<unknown> {
    if (this.closed) throw new Error('Target closed');
    return runInNewContext(expr, { window: { __fps: 30, omw: { state: this.state() } } });
  }
  private countOf = '';
  killed = '';
  cell = '';
  state() { return { cell: this.cell, pose: '{"x":1,"y":2,"z":3}', killCountOf: this.killed, journalEngine: JSON.stringify(this.journal), countOf: this.countOf, uiMode: 'none' }; }
  async cmd(c: string) { if (c.startsWith('countof:')) this.countOf = `${c.slice(8)}=${this.gold}`; }
  async waitFor(expr: string) { if (!(await this.eval(expr))) throw new Error(`timeout: ${expr}`); }
  logMatches() { return []; }
  close() { this.closed = true; }
}
type Step = { act: string; stage: number; npc?: string };
type Plan = { id: string; steps: Step[] };
const plan = (id: string, n = 2, npc = `npc-${id}`) => ({ id, kind: 'quest', exp: 'mw', line: 'x', class: 'talk', steps: Array.from({ length: n }, (_, i) => ({ act: 'talk', stage: (i + 1) * 10, npc })) });
const footOf = (plans: Plan[]) => Object.fromEntries(plans.map((p) => [p.id, { clash: {}, needs: [p.steps[0]!.npc], kills: [], sets: [p.id] }]));

type Rule = (c: Toy, p: Plan, s: Step, all: Toy[]) => void;
async function crew(plans: Plan[], dir: string, opts: Record<string, unknown> = {}, rule: Rule = () => {}) {
  const m = await load('_qmcrew.mjs');
  const all: Toy[] = [], said: string[] = [];
  const out = await m.runCrew({ sleep, log: (s: string) => said.push(s) }, {
    plans, cells: {}, foot: footOf(plans), dir, seats: 3, minutes: 1, freeGB: -1000, log: (s: string) => said.push(s),
    launch: async (n: string) => { const c = new Toy(n); all.push(c); return c; },
    playOne: async (_: unknown, c: Toy, __: unknown, p: Plan, s: Step) => {
      await sleep(200);
      rule(c, p, s, all);
      c.journal[p.id] = s.stage;
      c.played.push(`${p.id}:${s.stage}`);
      return { seams: [] };
    },
    ...opts,
  });
  return { out, all, said, file: (id: string, mode = 'solo') => JSON.parse(fs.readFileSync(join(dir, mode, `${id}.json`), 'utf8')) };
}

test('every plan is played once and has its file; the next run plays only what is new', { skip }, async () => {
  const dir = tmpDir('qm-crew-'), plans = Array.from({ length: 25 }, (_, i) => plan(`q${i}`));
  const a = await crew(plans.slice(0, 20), dir);
  assert.deepEqual([a.out.played, a.out.leaks.length, a.out.failed.length], [20, 0, 0]);
  assert.ok(a.all.length < 20 && a.all.every((c) => c.closed), `${a.all.length} characters for 20 plans, all of them gone home`);
  const b = await crew(plans, dir);
  assert.equal(b.out.played, 5);
  assert.deepEqual([...new Set(b.all.flatMap((c) => c.played.map((x) => x.split(':')[0])))].sort(), ['q20', 'q21', 'q22', 'q23', 'q24']);
});

test('a plan that blocks after others is played again by a new character, and only that one counts', { skip }, async () => {
  const { Blocked } = await load('s710-quest-matrix.mjs');
  const { classOf } = await load('_qmfast.mjs');
  const dir = tmpDir('qm-crew-'), plans = [plan('a'), plan('b'), plan('z')];
  const r = await crew(plans, dir, { seats: 1 }, (c, p) => { if (p.id === 'z' && c.played.some((x) => !x.startsWith('z'))) throw new Blocked('"tired": topic "work" not offered'); });
  const z = r.file('z');
  assert.deepEqual(z.attempts.map((x: Any) => [x.before.length > 0, x.row.verdict]), [[true, 'blocked@10'], [false, 'played']]);
  assert.equal(classOf(plans[2], z.attempts).cls, 'company');
  assert.equal(r.file('a').attempts.length, 1);
});

test('a browser that dies gives back what it had not finished; the plan it died in is tried once more', { skip }, async () => {
  const dir = tmpDir('qm-crew-'), plans = ['a', 'b', 'c', 'd'].map((i) => plan(i));
  let died = false;
  const r = await crew(plans, dir, { seats: 1 }, (c, p) => { if (p.id === 'b' && !died) { died = true; c.closed = true; throw new Error('Protocol error: Target closed'); } });
  assert.deepEqual(plans.map((p) => r.file(p.id).attempts.at(-1).row.verdict), ['played', 'played', 'played', 'played']);
  assert.equal(r.file('b').attempts.length, 2);
  assert.match(r.file('b').attempts[0].row.why, /^runner/);
  assert.equal(r.file('a').attempts.length, 1, 'what was finished stays finished');
});

test('a page that was stuck: its plan keeps what the page was doing, and the browser plays nothing more', { skip }, async () => {
  const dir = tmpDir('qm-crew-'), plans = ['a', 'b', 'c'].map((i) => plan(i));
  let stuck = false;
  const r = await crew(plans, dir, { seats: 1 }, (c, p) => {
    if (p.id !== 'a' || stuck) return;
    stuck = true;
    Object.assign(c, { stuck: 'threads over 1 s (cores): renderer/CrRendererMain 1.00\nits script was ended and it answered: {"sfs":{"reading":"x.bsa:0"}}' });
    throw new Error('Runtime.evaluate: no answer from the browser in 300s (page navigating or dead)');
  });
  const first = r.file('a').attempts[0];
  assert.match(first.clientLog, /CrRendererMain 1\.00[\s\S]*x\.bsa:0/);
  assert.equal(r.file('a').attempts.length, 2, 'the browser\'s fault: played again');
  assert.equal(r.all[0]!.played.filter((x) => x.startsWith('b') || x.startsWith('c')).length, 0, 'nobody plays on in a stuck browser');
});

test('OT3-2599: a character that cannot be moved plays nothing more, and its plan was not played', { skip }, async () => {
  const { classOf } = await load('_qmfast.mjs');
  const dir = tmpDir('qm-crew-'), plans = ['a', 'b', 'c'].map((i) => plan(i));
  const why = 'x could not be moved from "-19,23" to "solstheim, thirsk": no ref took the line (window none)';
  // bm_meadhall 100 stood at -19,23, and ht_odirniran 10 after it, with the same character.
  const r = await crew(plans, dir, { seats: 1 }, (c, p) => { if (p.id === 'b') throw new Error(why); });
  const stuck = r.all.filter((c) => c.played.at(-1)?.startsWith('a') || !c.played.length);
  assert.ok(stuck.every((c) => !c.played.some((x) => x.startsWith('c'))), 'nobody who stood stuck in b played c');
  assert.equal(r.file('c').attempts.at(-1).row.verdict, 'played');
  assert.equal(classOf(plans[1], r.file('b').attempts).cls, 'runner', 'twice at the same step is still no defect of the game');
  const old = (id: string) => ({ before: [], row: { id, blocked: true, blockedAt: 20, why: 'runner: [x] timeout (90000ms) waiting for: x moved from "-25,19" to "fort frostmoth, imperial cult shrine"' } });
  assert.equal(classOf(plans[1], [old('b'), old('b')]).cls, 'runner');
});

test('OT3-2599: a character whose seam or trip timed out is sent home, the row says what its page showed and its console without the renderer (co_3 30, qm-s132)', { skip }, async () => {
  const dir = tmpDir('qm-crew-'), plans = ['a', 'b', 'c'].map((i) => plan(i));
  let once = false;
  const r = await crew(plans, dir, { seats: 1 }, (c, p) => {
    if (p.id !== 'b' || once) return;
    once = true;
    c.logMatches = ((re: RegExp) => ['[log] [mp] no ref of note', ...Array.from({ length: 60 }, () => '[log] [gpu] perf frame')].filter((l) => re.test(l))) as never;
    throw new Error('[x] timeout (20000ms) waiting for: x: seam {"k":"journal","quest":"co_1","value":10}');
  });
  const [first, second] = r.file('b').attempts;
  assert.match(first.row.why, /seam .*; the page: window none, conversation none/);
  assert.equal(first.clientLog, '[log] [mp] no ref of note');
  assert.equal(second.row.verdict, 'played');
  assert.ok(!r.all.some((c) => c.played.some((x) => x.startsWith('c')) && c.name === first.names[0]), 'the next plan went to another character');
  assert.equal(r.file('c').attempts.at(-1).row.verdict, 'played');
});

test('a pair: both characters play every step, each leads, and nothing moves the other', { skip }, async () => {
  const dir = tmpDir('qm-crew-'), plans = ['a', 'b', 'c', 'd'].map((i) => plan(i));
  const r = await crew(plans, dir, { mode: 'pair', seats: 2 });
  assert.equal(r.out.leaks.length, 0);
  for (const p of plans) { const x = r.file(p.id, 'pair').attempts[0]; assert.deepEqual([x.row.verdict, x.row.b.verdict, x.names.length], ['played', 'played', 2]); }
  for (const c of r.all) assert.equal(c.played.length, 8);
  assert.equal(new Set(plans.map((p) => r.file(p.id, 'pair').attempts[0].row.name)).size, 2, 'each of the two led');
});

test('OT3-2186: a pair plan stopped while the other half of the pair was in the middle of its own is not "alone"', { skip }, async () => {
  const { Blocked } = await load('s710-quest-matrix.mjs');
  const { classOf } = await load('_qmfast.mjs');
  const dir = tmpDir('qm-crew-'), plans = [plan('a', 3), plan('b', 3)];
  // The last step of `a` stops for whoever has begun `b`: tr07_guard after the first step of tr09_journalist.
  const r = await crew(plans, dir, { mode: 'pair', seats: 2 }, (c, p, s) => { if (p.id === 'a' && s.stage === 30 && c.played.some((x) => x.startsWith('b'))) throw new Blocked('goodbye'); });
  const a = r.file('a', 'pair');
  assert.deepEqual(a.attempts[0].before, ['b']);
  assert.deepEqual(a.attempts[1]?.before, [], 'played again by a new pair');
  assert.equal(classOf(plans[0], a.attempts).cls, 'company');
});

test('a step that moves the other character\'s journal, or pays one of the two, is a leak', { skip }, async () => {
  const plans = [plan('a', 1)];
  const j = await crew(plans, tmpDir('qm-crew-'), { mode: 'pair', seats: 2 }, (c, p, s, all) => { for (const o of all) if (o !== c && !c.journal[p.id]) o.journal[p.id] = s.stage; });
  assert.ok(j.out.leaks.some((l: string) => /moved .*'s journal/.test(l)), JSON.stringify(j.out.leaks));
  let paid = 0;
  const g = await crew(plans, tmpDir('qm-crew-'), { mode: 'pair', seats: 2 }, (c) => { if (!paid++) c.gold += 100; });
  assert.ok(g.out.leaks.some((l: string) => /one purse by 100 and the other by 0/.test(l)), JSON.stringify(g.out.leaks));
});

// What a pair does to each other only because of the runner (OT3-2809).
type Trip = { who: string; cell: string };
const logged = () => { let text = ''; return { say: (o: object) => { text += JSON.stringify(o) + '\n'; }, ctx: { serverLogSince: (m: number) => ({ mark: text.length, text: text.slice(Math.min(m, text.length)) }) } }; };
async function pairOf(plans: Any[], foot: Record<string, Any>, rule: Rule, opts: Record<string, unknown> = {}, ctx: object = {}) {
  const m = await load('_qmcrew.mjs');
  const trips: Trip[] = [], order: string[] = [], all: Toy[] = [], dir = tmpDir('qm-crew-');
  const t0 = Date.now();
  const out = await m.runCrew({ sleep, log: () => {}, ...ctx }, { plans, cells: {}, foot: { ...footOf(plans), ...foot }, dir, mode: 'pair', seats: 2, minutes: 1, freeGB: -1000, log: () => {},
    travel: async (_: unknown, c: Toy, __: unknown, cell: string) => { trips.push({ who: c.name, cell }); },
    launch: async (n: string) => { const c = new Toy(n); all.push(c); return c; },
    playOne: async (_: unknown, c: Toy, __: unknown, p: Plan, s: Step) => { order.push(`${c.name}:${p.id}:${s.stage}`); await new Promise((r) => setTimeout(r, 20)); rule(c, p, s, all); c.journal[p.id] = Math.max(s.stage, c.journal[p.id] ?? 0); return { seams: (s as Any).says ?? [] }; },
    ...opts });
  return { out, trips, order, ms: Date.now() - t0, file: (id: string, mode = 'pair') => JSON.parse(fs.readFileSync(join(dir, mode, `${id}.json`), 'utf8')).attempts[0] };
}
const at = (cell: string, more: object = {}) => ({ act: 'talk', stage: 0, npc: 'x', cell, pos: [1, 2, 3], topic: 't', seams: [], ...more });
const three = (id: string, ...steps: Any[]) => ({ id, kind: 'quest', exp: 'mw', line: 'x', class: 'talk', steps: steps.map((s, i) => ({ ...s, stage: (i + 1) * 10 })) });

test('OT3-2809: who waits goes ahead only where arriving begins nothing; before a fight, a greeting of its own or a stage it lacks it waits at home', { skip }, async () => {
  for (const [next, goes] of [[at('b'), ['b']], [at('b', { helloGreets: 1 }), ['-2,-9']], [at('b', { forced: true }), ['-2,-9']], [at('b', { seams: [{ k: 'journal', quest: 'q', value: 5 }] }), ['-2,-9']], [at('b', { act: 'kill' }), ['-2,-9']], [at('a'), []], [at('b', { act: 'script' }), []], [at('b', { escort: true }), ['b']], [at('b', { escort: true, forced: true }), []]] as [Any, string[]][]) {
    const r = await pairOf([three('p', at('a'), next)], {}, () => {});
    assert.deepEqual(r.trips.map((t) => t.cell), goes, JSON.stringify(next));
  }
});

test('OT3-2809: a shared body is waited for, out of its room; one that died as the character\'s own is not', { skip }, async () => {
  const p = three('p', at('lair', { act: 'kill', npc: 'boss' }), at('lair', { npc: 'boss2' })), foot = { p: { clash: {}, needs: ['boss'], kills: [{ npc: 'boss', shared: true }], sets: ['p'] } };
  const l = logged();
  const shared = await pairOf([p], foot, (c, _p, s) => { if (s.act === 'kill') l.say({ event: 'world.kill', refId: 'boss', by: c.name }); }, { standsAgainMs: 400 }, l.ctx);
  assert.ok(shared.ms >= 400, `${shared.ms} ms`);
  assert.deepEqual(shared.trips.map((t) => t.cell), ['-2,-9'], 'the one who killed does not stand minutes in the lair');
  const own = logged();
  const priv = await pairOf([p], foot, (c, _p, s) => { if (s.act === 'kill') own.say({ event: 'phase.phase_copy_death', recordId: 'Boss', names: [c.name] }); }, { standsAgainMs: 5_000 }, own.ctx);
  assert.ok(priv.ms < 4_000, `${priv.ms} ms`);
  // co_10: the spriggans a script step fells three times each are everybody's too.
  const f = three('f', at('wood', { act: 'script', falls: [{ npc: 'boss', n: 3 }] }));
  const fell = await pairOf([f], { f: foot.p }, () => {}, { standsAgainMs: 400 });
  assert.ok(fell.ms >= 400, `${fell.ms} ms`);
});

test('OT3-2809: the second goes to the body as soon as finding 1470 lets it stand up, and its row says that it did; a death that begins the quest is waited for in full', { skip }, async () => {
  const kill = at('lair', { act: 'kill', npc: 'boss' }), foot = { p: { clash: {}, needs: ['boss'], kills: [{ npc: 'boss', shared: true }], sets: ['p'] } };
  const m = await load('_qmcrew.mjs');
  assert.ok(m.RISES_MS >= 6_000 && m.RISES_MS < 15_000, 'the 4 s and the 2 s pass of world.wanted_rises');
  const l = logged();
  let n = 0;
  const first = await pairOf([three('p', kill)], foot, () => { if (n++) l.say({ event: 'world.wanted_rises', refId: 'Boss' }); }, { standsAgainMs: 9_000 }, l.ctx);
  assert.ok(first.ms >= 9_000, `${first.ms} ms: nothing before it asked for the death`);
  assert.match(first.file('p').row.b.seams.join(), /ROSE boss/);
  const later = await pairOf([three('p', at('town'), kill)], foot, () => {}, { standsAgainMs: 60_000 });
  assert.ok(later.ms >= 8_000 && later.ms < 20_000, `${later.ms} ms`);
});

test('OT3-2809: what is no leak: a purse after another line, a step an earlier line did, a stray entry each hears for itself, a late script of one\'s own', { skip }, async () => {
  let n = 0;
  const other = await pairOf([three('p', at('a', { says: ['OTHER LINE, same result: INFO 1 answered for 2'] }))], {}, (c) => { if (!n++) c.gold += 100; });
  assert.deepEqual(other.out.leaks, []);
  const both = await pairOf([three('p', at('a'), at('a'))], {}, (c, p, s) => { if (s.stage === 10 && !n--) { c.journal[p.id] = 20; } else if (s.stage === 20 && (c.journal[p.id] ?? 0) < 20) c.gold += 50; });
  assert.deepEqual(both.out.leaks, []);
  const stray = await pairOf([three('p', at('a'), at('a'))], {}, (c, _p, s) => { if (s.stage === 20) c.journal['aside'] = 5; });
  assert.deepEqual(stray.out.leaks, []);
  assert.equal(stray.file('p').notes.length, 2);
  let once = false;
  const late = await pairOf([three('p', at('a'), at('a'), at('a'))], {}, (c, p, s, all) => { if (s.stage === 30 && !once) { once = true; for (const o of all) if (o !== c) o.journal[p.id] = 25; } });
  assert.deepEqual(late.out.leaks, []);
  assert.match(late.file('p').notes[0], /20 -> 25, while .* a script of .*'s that came late\?/);
});

test('OT3-2809: a leak that is one is still said, with the server\'s lines beside it', { skip }, async () => {
  const l = logged();
  const r = await pairOf([three('p', at('a'))], {}, (c, _p, _s, all) => { l.say({ event: 'x', name: c.name }); for (const o of all) o.journal['aside'] = 5; }, {}, l.ctx);
  assert.ok(r.out.leaks.some((x: string) => /moved aside to 5 in .*'s journal too/.test(x)), JSON.stringify(r.out.leaks));
  assert.ok(r.file('p').serverLog.length > 0);
});

test('OT3-2809: one answer writes two stages and the friend is credited with the first: no leak; without the server\'s line it is one', { skip }, async () => {
  for (const credited of [true, false]) {
    const l = logged();
    const r = await pairOf([three('p', at('a'), at('b'), at('c'))], {}, (c, q, s, all) => {
      const o = all.find((x) => x !== c)!;
      if (s.stage !== 20 || (o.journal[q.id] ?? 0) >= 20) return;
      o.journal[q.id] = 20;
      if (credited) l.say({ event: 'quest.party_credit', questId: q.id, index: 20, from: c.name, to: o.name });
      queueMicrotask(() => { c.journal[q.id] = 25; });
    }, { mode: 'party', together: async () => {} }, l.ctx);
    assert.equal(r.out.leaks.length, credited ? 0 : 1, JSON.stringify(r.out.leaks));
  }
});

test('OT3-2809: a party: they go to a step together, a credited stage is the friend\'s and is not played again, what was not credited is', { skip }, async () => {
  const made: string[][] = [], p = three('p', at('a'), at('b'), at('c', { helloGreets: 1 }));
  const r = await pairOf([p], {}, (c, q, s, all) => { if (s.stage === 20) for (const o of all) if (o !== c && (o.journal[q.id] ?? 0) < 20) o.journal[q.id] = 20; }, { mode: 'party', together: async (cs: Toy[]) => { made.push(cs.map((c) => c.name)); } });
  assert.deepEqual([made.length, made[0]!.length, r.out.leaks.length], [1, 2, 0]);
  const x = r.file('p', 'party');
  assert.deepEqual([x.row.verdict, x.credits, x.row.b.seams.filter((s: string) => s.startsWith('CREDITED')).length], ['played', 1, 1]);
  assert.equal(r.order.filter((o) => o.endsWith(':20')).length, 1, r.order.join());
  assert.equal(r.order.filter((o) => o.endsWith(':30')).length, 2);
  assert.ok(r.trips.some((t) => t.who === made[0]![1] && t.cell === 'b'), 'the friend goes along');
  assert.ok(!r.trips.some((t) => t.who === made[0]![1] && t.cell === 'c'), '... not into a greeting that is said once');
});

test('OT3-2809: a party: with one plan parked for a body, who comes along to the next plan stays there and is not sent home at every turn', { skip }, async () => {
  // The friend ends the first plan, so begins the second and kills first; the third is given another quest, so the leader begins it.
  const o = three('o', at('abbey')), p = three('p', at('town'), at('lair', { act: 'kill', npc: 'boss' }));
  const q = three('q', at('yonder', { seams: [{ k: 'journal', quest: 'x', value: 5 }] }), at('yonder'), at('yonder'));
  const foot = { p: { clash: {}, needs: ['boss'], kills: [{ npc: 'boss', shared: true }], sets: ['p'] } }, l = logged();
  const r = await pairOf([o, p, q], foot, (c, _p, s) => { if (s.act === 'kill') l.say({ event: 'world.kill', refId: 'boss', by: c.name }); }, { mode: 'party', together: async () => {}, standsAgainMs: 1_500 }, l.ctx);
  const line = r.order.map((x) => x.split(':').slice(-2).join('')).join(' '), friend = r.order.find((x) => x.includes(':p:'))!.split(':')[0]!;
  assert.match(line, /^o10 o10 p10 p10 p20 q10/, 'q is played while p waits for its body');
  const n = (cell: string) => r.trips.filter((t) => t.who === friend && t.cell === cell).length;
  assert.ok(n('-2,-9') <= 5 && n('yonder') <= 6, `the friend went home ${n('-2,-9')} times and along ${n('yonder')} times`);
});

test('OT3-2872: a party: both kill counts are said after a step that wants several of a kind, and a friend counted short is a defect, one who was not there is not', { skip }, async () => {
  const { severalOf } = await load('_qmfast.mjs');
  assert.deepEqual(severalOf({ act: 'kill', npc: 'Lich', seams: [{ k: 'dead', npc: 'lich', n: 4 }] }), [['lich', 5]]);
  assert.deepEqual([severalOf({ act: 'kill', npc: 'lich', seams: [] }), severalOf({ act: 'script', falls: [{ npc: 'spriggan', n: 3 }] })], [[], [['spriggan', 3]]]);
  for (const [b, says, verdict] of [[3, /^KILLS p rat A 3 B 3 of 3$/, false], [1, /^KILLS p rat A 3 B 1 of 3: .* COUNTED SHORT$/, true], [0, /^KILLS p rat A 3 B 0 of 3: not shared$/, false]] as [number, RegExp, boolean][]) {
    const said: string[] = [];
    const r = await pairOf([three('p', at('a'), at('a', { act: 'script', falls: [{ npc: 'rat', n: 3 }] }))], {}, (c, p, s, all) => {
      if (s.act !== 'script' || c.killed) return;
      for (const o of all) { o.killed = `rat=${o === c ? 3 : b}`; o.journal[p.id] = 20; }
    }, { mode: 'party', together: async () => {}, log: (x: string) => said.push(x) });
    const x = r.file('p', 'party');
    assert.ok(said.some((l) => says.test(l)), said.join(' | '));
    assert.equal(!!x.row.b.blocked, verdict, `${b} of 3`);
    if (verdict) assert.match(x.row.b.why, /counts 1 of the 3 rat/);
  }
});

test('OT3-2809: a party: the leader neither strikes nor speaks in the next room before the friend has come after them (fg_rathunt: 2 of 3 rats)', { skip }, async () => {
  const seen: string[] = [];
  const p = three('p', at('hall'), at('hall', { act: 'script' }));
  const go = async (_: unknown, c: Toy, __: unknown, cell: string) => { await new Promise((r) => setTimeout(r, 30)); c.cell = cell; };
  const play = async (_: unknown, c: Toy, __: unknown, q: Plan, s: Step, all: Toy[]) => {
    if (s.stage === 20 && seen.length === 0) {
      for (const line of ['hitn:rat:1000', 'castspellat:spark:rat', 'activate:her', 'bot:talk:her']) { c.cell = 'cellar'; await c.cmd(line); seen.push(`${line.replace(/:[^:]*$/, '')} ${all.filter((o) => o.cell === 'cellar').length}`); }
    }
    c.journal[q.id] = s.stage;
    return { seams: [] };
  };
  const run = async () => {
    const all: Toy[] = [];
    seen.length = 0;
    const r = await pairOf([p], {}, () => {}, { mode: 'party', together: async (cs: Toy[]) => { all.push(...cs); }, travel: go, playOne: (...a: Any[]) => play(a[0], a[1], a[2], a[3], a[4], all) });
    return { r, all };
  };
  const { all } = await run();
  assert.deepEqual(seen.slice(0, 4), ['hitn:rat 2', 'castspellat:spark 2', 'activate 2', 'bot:talk 2'], 'both were there');
  assert.ok(all.every((c) => !Object.hasOwn(c, 'cmd')), 'and the page is as it was');
  const { waitsFor } = await load('_qmcrew.mjs');
  const [a, b] = [new Toy('a'), new Toy('b')], said: string[] = [];
  a.cell = 'cellar';
  const back = waitsFor(a, b, sleep, { ms: 50, say: (x: string) => said.push(x) });
  await a.cmd('hitn:rat:1000'); await a.cmd('hitn:rat:1000'); await a.cmd('topics');
  back();
  assert.equal(said.length, 1, 'one who never comes is waited for once, and it is said');
  // On the way out the page still names the room they leave (bm_skaalattack 30): that is not "there".
  b.cell = 'cellar'; (b as Any).qmGoing = true;
  setTimeout(() => { b.cell = 'home'; }, 10); setTimeout(() => { b.cell = 'cellar'; (b as Any).qmGoing = false; }, 30);
  const t0 = Date.now(), again = waitsFor(a, b, sleep, { ms: 2_000 });
  await a.cmd('hitn:wolf:1000');
  again();
  assert.ok(Date.now() - t0 >= 28 && b.cell === 'cellar', `the blow waits for the friend who is just leaving (${Date.now() - t0} ms)`);
});

test('OT3-2809: a party of which nobody is ever credited stops after ten plans, and the server\'s line is waited for', { skip }, async () => {
  const together = async () => {}, ten = Array.from({ length: 12 }, (_, i) => plan(`q${i}`));
  const r = await crew(ten, tmpDir('qm-crew-'), { mode: 'party', together });
  assert.match(String(r.out.halt), /not one stage of the first 10 plans was credited/);
  const { creditedIn } = await load('_qmfast.mjs');
  const line = JSON.stringify({ level: 'info', event: 'quest.party_credit', questId: 'EB_Pest', index: 30, from: 'a', to: 'b' });
  assert.deepEqual([creditedIn(line, 'b', 'eb_pest', 30), creditedIn(line, 'a', 'eb_pest', 30), creditedIn(line, 'b', 'eb_pest', 3)], [true, false, false]);
});

test('OT3-2809: a death that begins the quest is each one\'s own: the friend does not come along, and the first is gone when the friend kills', { skip }, async () => {
  const { comesAlong } = await load('_qmfast.mjs');
  const kill = { act: 'kill', stage: 1, npc: 'x', cell: 'c', pos: [0, 0, 0] };
  assert.deepEqual([comesAlong(kill), comesAlong(kill, true), comesAlong({ ...kill, act: 'talk' }, true), comesAlong({ ...kill, act: 'talk', firstTalk: true })], [true, false, true, false]);
  // A script step has no place of its own (since 609236ef6): eb_pest 35 is where its rats are, co_10 30 where its spriggans are,
  // a1_2 7 where the cube lies. Before, the leader killed eb_pest's ten rats 20 ms after the line, with the friend still upstairs.
  const at = { cell: 'c', pos: [0, 0, 0] }, script = (x: object) => ({ act: 'script', stage: 35, script: 's', seams: [], ...x });
  const steps = [script({ seams: [{ k: 'dead', npc: 'rat', n: 10, ...at }], reach: { npc: 'y', ...at } }), script({ falls: [{ npc: 'z', n: 3, ...at }] }), script({ reach: { npc: 'cube', touch: true, ...at } }),
    script({ reach: { npc: 'w', strike: { dead: true }, ...at } })];
  assert.deepEqual(steps.map((s) => comesAlong(s)), [true, true, true, true]);
  assert.deepEqual(steps.map((s) => comesAlong(s, true)), [false, false, true, false], 'a death that begins the quest stays each one\'s own');
  assert.equal(comesAlong(script({ reach: { npc: 'v', ...at } })), false, 'a script that runs on whoever comes near: the friend would set it off');
  assert.equal(comesAlong(script({})), false);
});

test('another character\'s quest in this journal is named with who was playing it', { skip }, async () => {
  const plans = [plan('a', 4), plan('b', 4)];
  const r = await crew(plans, tmpDir('qm-crew-'), { seats: 2, size: 1 }, (c, p, s, all) => { if (p.id === 'a' && s.stage === 20) for (const o of all) if (o !== c) o.journal['a'] = 20; });
  assert.ok(r.out.leaks.some((l: string) => /^b: .* journal a moved null -> 20, a quest .* was playing/.test(l)), JSON.stringify(r.out.leaks));
});

test('when the time is up nothing new begins, and a browser that never comes up stops the run', { skip }, async () => {
  const dir = tmpDir('qm-crew-'), plans = Array.from({ length: 12 }, (_, i) => plan(`q${i}`));
  const none = await crew(plans, dir, { minutes: 0 });
  assert.equal(none.out.played, 0);
  const r = await crew(plans, dir, { seats: 1, launch: async () => { throw new Error('no display'); } });
  assert.equal(r.out.played, 0);
  assert.match(r.out.failed.join(), /did not come up/);
});

test('a software renderer stops the run at once, a browser that changed renderer gives its plan back, slow browsers get fewer', { skip }, async () => {
  const plans = Array.from({ length: 60 }, (_, i) => plan(`q${i}`, 1));
  let tries = 0;
  const soft = await crew(plans, tmpDir('qm-crew-'), { launch: async () => { tries++; throw new Error('[a] before the engine: webgpu-gpu: the client is on a software adapter (llvmpipe), not the box\'s GPU'); } });
  assert.match(soft.out.halt, /software adapter/);
  assert.equal(soft.out.played, 0);
  assert.ok(tries <= 3, `${tries} browsers tried: one per team at most`);
  let n = 0;
  const fb = await crew(plans, tmpDir('qm-crew-'), { seats: 1, launch: async () => { if (n++ === 0) throw new Error('webgpu-gpu: the client fell back to webgl2 (no-adapter)'); return new Toy('late'); } });
  assert.match(fb.out.halt, /fell back/);

  const seen: string[] = [];
  const lost = await crew(plans.slice(0, 4), tmpDir('qm-crew-'), { seats: 1, check: async (c: Toy) => { if (c.played.length === 2 && !seen.includes(c.name) && !seen.length) { seen.push(c.name); return 'the client fell back to webgl2 (device-lost)'; } return null; } });
  assert.equal(lost.out.halt, null);
  assert.equal(lost.all.length, 3, 'one for that plan alone, one for what was left');
  for (const p of plans.slice(0, 4)) assert.equal(lost.file(p.id).attempts.at(-1).row.verdict, 'played');

  // Every browser leaves the renderer after its first step (?noshadow=1 on 2026-12-22: 755 plans "blocked@10").
  const fell = 'webgpu-gpu: the client fell back to webgl2 (failed-this-tab:wgsl-miss)', dir = tmpDir('qm-crew-');
  const all = await crew(plans, dir, { check: async () => fell });
  assert.match(all.out.halt, /^3 plans in a row in which a browser left the renderer this run is for .*wgsl-miss/);
  assert.equal(all.out.played, 0, 'no plan is judged by it');
  assert.ok(all.all.length <= 6, `${all.all.length} browsers for a run that is void`);
  assert.equal((await crew(plans, dir)).out.played, 60, 'the same folder plays them all afterwards');
  // One plan that does it every time is a finding about that plan, and the rest is played.
  const one = await crew(plans.slice(0, 9), tmpDir('qm-crew-'), { seats: 1, check: async (c: Toy) => (c.played.at(-1)?.startsWith('q4:') ? fell : null) });
  assert.equal(one.out.halt, null);
  assert.deepEqual(one.file('q4').attempts.map((a: Any) => a.row.verdict), ['webgpu', 'webgpu'], 'twice, then it is left alone');
  assert.match(one.file('q4').attempts.at(-1).row.why, /wgsl-miss/);
  for (const i of [0, 3, 5, 8]) assert.equal(one.file(`q${i}`).attempts.at(-1).row.verdict, 'played');

  class Slow extends Toy { override async eval(e: string) { return e.startsWith('window.__fps') ? 4 : super.eval(e); } }
  const slow = await crew(plans, tmpDir('qm-crew-'), { launch: async (name: string) => Object.assign(new Slow(name), { renderer: { tag: 'webgpu adapter=intel/gen-12hp' } }) });
  assert.ok(slow.said.some((l) => /4 fps with \d browsers.*: 1 team/.test(l)), slow.said.filter((l) => /fps/.test(l)).slice(0, 3).join('\n'));
  assert.equal(slow.out.played, 60, 'the last team plays on');
  const { report } = await load('_qmfast.mjs');
  const text = report(plans, slow.out.results, { mode: 'solo' }).text;
  assert.match(text, /Renderer: \*\*webgpu adapter=intel\/gen-12hp\*\* \(60 plans\)/);
  assert.match(text, /lowest 4, middle 4/);
});

test('OT3-2655: a browser that fell back to WebGL2 leaves what its page said: the shader, the errors, the place, the last 40 lines; never a quest fault', { skip }, async () => {
  // ms_blackdart on 2026-12-23: a shader missing in Old Mournhold's sewers; the page had reloaded, and the row said "wgsl-miss" only.
  class Page extends Toy {
    lines: string[] = Array.from({ length: 80 }, (_, i) => `[log] before ${i}`);
    fell = false;
    override state() { return { ...super.state(), cell: this.fell ? '' : 'old mournhold: temple sewers west', pose: '{"x":-6524.4,"y":-1050,"z":-871}' }; }
    override logMatches(re?: RegExp) { return this.lines.filter((l) => re!.test(l)) as never[]; }
    fall() {
      this.fell = true;
      this.lines.push('[log] [gpu] error type=2: Invalid BindGroup', '[log] [gpu] wgsl miss: compatibility/objects.frag 0123456789abcdef', '[log] [gpu] wgsl miss: compatibility/objects.frag 0123456789abcdef',
        '[log] [renderer] webgpu failed: wgsl-miss (compatibility/objects.frag 0123456789abcdef) -- reloading on webgl2', ...Array.from({ length: 60 }, (_, i) => `[log] the new page ${i}`));
    }
  }
  const { classOf, report } = await load('_qmfast.mjs');
  const plans = [plan('a'), plan('sewers'), plan('z')], dir = tmpDir('qm-crew-');
  let falls = 1;
  // The page is gone in the middle of a step: the step stops with words of its own.
  const rule: Rule = (c, p, s) => { if (p.id === 'sewers' && s.stage === 20 && falls-- > 0) { (c as Page).fall(); throw new Error('timeout: the speaker is here'); } };
  const r = await crew(plans, dir, { seats: 1, launch: async (n: string) => new Page(n) }, rule);
  const [first, second] = r.file('sewers').attempts, g = first.row.webgpu;
  assert.deepEqual([first.row.verdict, first.row.blocked ?? null, first.row.blockedAt, second.row.verdict], ['webgpu', null, 20, 'played']);
  assert.deepEqual(g.misses, ['compatibility/objects.frag 0123456789abcdef (x2)']);
  assert.match(g.errors.join(), /Invalid BindGroup/);
  assert.match(g.failed.join(), /webgpu failed: wgsl-miss \(compatibility/);
  assert.deepEqual(g.at, { cell: 'old mournhold: temple sewers west', pos: [-6524, -1050, -871] });
  assert.equal(g.tail.length, 40);
  assert.ok(g.tail.some((l: string) => /before 79/.test(l)) && g.tail.some((l: string) => /webgpu failed/.test(l)), 'the lines before the failure, not those of the page after it');
  assert.ok(r.said.some((l) => /^WEBGPU sewers@20 .*temple sewers west" at -6524, -1050, -871: .*wgsl-miss.*missing: compatibility/.test(l)) && r.said.some((l) => /\| .*before 79/.test(l)));
  assert.equal(r.out.played, 3, 'it is not counted as an attempt at the quest');
  assert.equal(classOf(plans[1], r.file('sewers').attempts).cls, 'pass');
  const rep = report(plans, r.out.results, { mode: 'solo' });
  assert.equal(rep.webgpu.length, 1);
  assert.match(rep.text, /## The browser left WebGPU[^]*sewers@20/);
  assert.deepEqual([rep.totals.pass, rep.totals.defect, rep.totals.webgpu], [3, 0, 0]);
  // Every time: a class of its own.
  falls = 9;
  const again = await crew([plan('sewers')], tmpDir('qm-crew-'), { seats: 1, launch: async (n: string) => new Page(n) }, rule);
  const last = report([plan('sewers')], again.out.results, { mode: 'solo' });
  assert.deepEqual([last.totals.webgpu, last.totals.defect, last.totals.runner, last.webgpu.length], [1, 0, 0, 2]);
  // A row of the run of 2026-12-22, in words only, is listed too.
  const old = { ...first, row: { id: 'sewers', blocked: true, blockedAt: 100, why: 'runner: webgpu-gpu: the client fell back to webgl2 (failed-this-tab:wgsl-miss) -- ...', name: 'x' } };
  assert.equal(classOf(plans[1], [old]).cls, 'open');
  assert.equal(classOf(plans[1], [old, old]).cls, 'webgpu');
});

test('the scenario: the tiers and filters choose the plans, off without QUEST_MATRIX', { skip }, async () => {
  const s = await load('s2073-quest-matrix-fast.mjs');
  const plans = [plan('fg_vas'), plan('hh_new'), { ...plan('r1'), kind: 'rank' }, { ...plan('hh_far') }];
  const audit = new Map([['hh_new', { fixed: [700] }]]);
  const ids = (env: object) => s.choose(plans, env, audit).plans.map((p: Plan) => p.id);
  assert.equal(ids({}).length, 4);
  assert.deepEqual(ids({ S2073_TIERS: '1' }), ['hh_new']);
  assert.deepEqual(ids({ QUEST_KINDS: 'rank' }), ['r1']);
  assert.deepEqual(ids({ QUEST_FILTER: '^hh_', QUEST_LIMIT: '1' }), ['hh_new']);
  const said: string[] = [];
  await s.default({ log: (x: string) => said.push(x) });
  assert.match(said.join(), /^SKIP/);
});

test('a speaker who walks away from every approach is followed (Stentus Tullius, 180 units between the warp and the look)', { skip }, async () => {
  const { moveNear } = await load('_dialogue.mjs');
  // The page draws him where he was: he walks 200 units between one look and the next, away from every side we come from.
  const scene = (stride: number, high = 0) => {
    const npc = { x: 1000, y: 0, z: 0 }, me = { x: 0, y: 0, z: 0 };
    let warps = 0;
    const c = {
      name: 'a',
      eval: async (e: string) => runInNewContext(e, { window: { omw: { state: { clientAuthority: 'true', pose: JSON.stringify(me), actorProbe: JSON.stringify({ npc: { ...npc, z: npc.z + high, dead: false } }) } } } }),
      cmd: async (s: string) => { const m = /^snapto:(-?\d+),(-?\d+),(-?\d+)/.exec(s); if (!m) return; warps++; Object.assign(me, { x: Number(m[1]), y: Number(m[2]), z: 0 }); npc.x += stride; },
      waitFor: async () => true,
    };
    return { c, warps: () => warps };
  };
  const ctx = { log: () => {}, sleep: async () => {} };
  const walks = scene(-200);
  assert.ok(await moveNear(ctx, walks.c, 'npc') <= 160);
  // One who stands where nobody can come near is still a failure, and soon.
  const perched = scene(0, 140);
  await assert.rejects(moveNear(ctx, perched.c, 'npc', { reach: 100 }), /could not get within 100 u/);
  assert.ok(perched.warps() <= 6, `${perched.warps()} warps`);
});

test('OT3-2188: one line says early what became of the first ten plans', { skip }, async () => {
  const { Blocked } = await load('s710-quest-matrix.mjs');
  const r = await crew(Array.from({ length: 10 }, (_, i) => plan(`q${i}`)), tmpDir('qm-crew-'), { seats: 1 }, (_c, p) => { if (p.id === 'q2') throw new Blocked('no topic'); });
  const line = r.said.filter((l) => l.startsWith('FIRST'));
  assert.equal(line.length, 1);
  assert.match(line[0]!, /^FIRST 10 PLANS: \d played to the end, [12] stopped: q2 blocked@10: no topic/);
});

test('OT3-2659: a shader drawn with the nearest baked one, or none, is a verdict of its own beside the quest: kept in the row of the plan whose step met it, counted in the report', { skip }, async () => {
  const { keepGpu, report } = await load('_qmfast.mjs');
  const near = '[log] [gpu] wgsl fallback: compatibility/objects.frag 0123456789abcdef -> fedcba9876543210 (nearest; asked: a=1; drawn: a=0)';
  class Page extends Toy {
    lines = ['[log] [gpu] adapter: some card', '[log] something else'];
    override logMatches(re?: RegExp) { return this.lines.filter((l) => re!.test(l)) as never[]; }
  }
  const plans = [plan('a'), plan('sewers'), plan('z')];
  const rule: Rule = (c, p, s) => { if (p.id === 'sewers' && s.stage === 20) (c as Page).lines.push(near, near, ...Array.from({ length: 30 }, (_, i) => `[log] [gpu] note ${i}`)); };
  const r = await crew(plans, tmpDir('qm-crew-'), { seats: 1, launch: async (n: string) => new Page(n) }, rule);
  const kept = r.file('sewers').attempts[0].row.gpu;
  assert.equal(r.file('sewers').attempts[0].row.verdict, 'played');
  assert.deepEqual([kept.lines.length, kept.lines[0]], [20, near.replace('[log] ', '')], 'each line once, the gap first, at most 20');
  assert.ok(kept.more >= 11);
  const rep = report(plans, r.out.results, { mode: 'solo' });
  assert.deepEqual([rep.gaps.map((g: { id: string }) => g.id), rep.totals.pass], [['sewers'], 3]);
  assert.match(rep.text, /## Shader gap: 1 plans\n\n- \*\*sewers\*\*\n  - `\[gpu\] wgsl fallback: .*\(nearest;/);
  assert.deepEqual(keepGpu(null, ['[log] [gpu] wgsl fallback: x 1 -> 2 (asked: a; drawn: b)']).lines, ['[gpu] wgsl fallback: x 1 -> 2 (asked: a; drawn: b)']);
  const mild = report([plan('q')], new Map([['q', { attempts: [{ renderer: 'webgpu', row: { gpu: { lines: ['[gpu] wgsl fallback: x 1 -> 2 (asked: a; drawn: b)'] } }, before: [] }] }]]), { mode: 'solo' });
  assert.deepEqual([mild.gaps.length, mild.maps.length], [0, 1], 'a dropped map (OT3-1801) is counted by itself');
  assert.match(mild.text, /Drawn without a map: 1 plans\n\n- q\n/);
});

test('a stage nobody reaches in OpenMW either has words of its own: neither passed nor called blocked in the original game (mv_runawayslave 90)', { skip }, async () => {
  const { classOf, report } = await load('_qmfast.mjs');
  const skipped = [{ stage: 90, why: 'not reachable in OpenMW either: the script returns first' }];
  const main = { ...plan('slave'), skipped }, only = { ...plan('slave+90'), quest: 'slave', steps: [], skipped };
  assert.equal(classOf(only, []).cls, 'openmw');
  const rep = report([main, only], new Map(), { mode: 'solo' });
  assert.deepEqual([rep.totals.openmw, rep.totals.original], [1, 0]);
  assert.equal(rep.text.match(/^- \*\*slave 90\*\*: not reachable in OpenMW either/gm)?.length, 1);
});

test('OT3-2599: a step in which the server\'s event loop stood still is the runner\'s fault, not the plan\'s (tt_rilmsshoes 100: 13 s)', { skip }, async () => {
  const { stalledMs } = await load('_qmcrew.mjs');
  const line = (ms: number) => `{"ts":"x","level":"warn","event":"server.loop_stalled","lateMs":${ms},"note":"blocked"}`;
  assert.equal(stalledMs([line(700), line(13271), line(2100)].join('\n')), 13271);
  assert.deepEqual([stalledMs(line(1900)), stalledMs('')], [0, 0]);
});

test('OT3-2599: a character that has played another plan starts the next without a bounty (tt_compassion 10 after b8_meetvivec)', { skip }, async () => {
  const sent: string[] = [];
  const r = await crew([plan('a'), plan('b')], tmpDir('qmcrew-'), { seats: 1, launch: async (n: string) => { const c = new Toy(n), cmd = c.cmd.bind(c); c.cmd = async (x: string) => { sent.push(`${c.played.length} ${x}`); await cmd(x); }; return c; } });
  assert.equal(r.file('b').attempts.length, 1);
  assert.deepEqual(sent.filter((x) => x.endsWith('bounty:0')).length, 1, 'once, before the second plan\'s first step');
});

test('OT3-2809: a credit that comes while the friend has begun the step is a credit, not a stop (bm_skaalattack 50)', { skip }, async () => {
  const { Blocked } = await load('s710-quest-matrix.mjs'), l = logged(), p = three('p', at('hall'), at('hall'));
  const run = (late: boolean, led = '') => pairOf([p], {}, () => {}, { mode: 'party', together: async () => {}, travel: async (_: unknown, c: Toy, __: unknown, cell: string) => { c.cell = cell; },
    playOne: async (_: unknown, c: Toy, __: unknown, q: Plan, s: Step) => {
      if (s.stage === 20) led ||= c.name; // the leader is there first
      if (s.stage === 20 && c.name !== led) {
        if (late) l.say({ level: 'info', event: 'quest.party_credit', questId: q.id, index: 20, from: 'x', to: c.name });
        c.journal[q.id] = 20;
        throw new Blocked('"been infected" was answered by INFO 1, the plan wants 2');
      }
      c.journal[q.id] = s.stage;
      return { seams: [] };
    } }, l.ctx);
  const friend = async (late: boolean) => (await run(late)).file('p', 'party').row.b;
  const with_ = await friend(true);
  assert.ok(!with_.blocked && with_.seams.some((x: string) => /^CREDITED 20 .* while it was being played$/.test(x)), JSON.stringify(with_));
  assert.equal((await friend(false)).blockedAt, 20, 'without the server\'s line it stays a stop');
});
