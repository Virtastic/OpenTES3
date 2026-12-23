// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Which quest plans may share one character (tools/quest-foot.mjs), first on hand-made records,
// then on the retail masters: the plans the one-character run of 349d6da7 broke for each other
// (Caius gone after a2_4_milogone, Lorbumol dead after fg_killcronies, a vow of silence) must clash,
// and most of the game must not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error a plain .mjs tool
import { askedKey, canHold, effectKey, footprints, statements } from '../tools/quest-foot.mjs';
// @ts-expect-error a plain .mjs tool
import { buildPlans } from '../tools/quest-plans.mjs';

type Foot = Record<string, { clash: Record<string, string>; needs: string[]; kills: { npc: string; shared: boolean }[]; last?: string; sets: string[] }>;
const J = (name: string, cmp: number, value: number) => ({ type: '4', fn: 'JX', cmp: String(cmp), name, value }); // cmp: 0 eq, 3 ge, 4 lt
const info = (id: string, o: object = {}) => ({ id, conds: [], result: '', text: '', ...o });

/** Two speakers, a greeting each, one topic each; `more` replaces parts. */
function world(more: { greet?: object[]; scripts?: [string, string][]; attached?: [string, string[]][]; alpha?: object[] } = {}) {
  const dial = (id: string, type: number, infos: { id: string }[]) => [id, { id, type, infos: new Map(infos.map((i) => [i.id, i])) }] as const;
  const db = {
    globals: new Map([['fuse', 0]]), scripts: new Map(more.scripts ?? []), attached: new Map(more.attached ?? []),
    placed: new Map([['c:1', { id: 'ann', cell: 'hall' }], ['c:2', { id: 'bob', cell: 'yard' }], ['c:3', { id: 'lever', cell: 'hall' }]]),
    dials: new Map([
      dial('greeting 0', 2, (more.greet ?? []) as { id: string }[]),
      dial('greeting 9', 2, [info('900')]),
      dial('alpha', 0, (more.alpha ?? [info('11', { actor: 'ann', result: 'Journal qa 10' })]) as { id: string }[]),
      dial('beta', 0, [info('21', { actor: 'bob', result: 'Journal qb 10' })]),
    ]),
  };
  const npc = (id: string) => [id, { id, race: 'imperial', cls: 'smith', faction: undefined, rank: 0, female: false, disposition: 50 }] as const;
  const ex = { infos: new Map(), order: new Map(), reactions: new Map(), gmst: {}, npcs: new Map([npc('ann'), npc('bob')]) };
  return { db, ex, fights: new Map([['wolf', 90], ['bob', 30]]) };
}
const talk = (npc: string, topic: string, expectInfo: string, stage: number, o: object = {}) => ({ act: 'talk', npc, cell: npc === 'ann' ? 'hall' : 'yard', topic, expectInfo, stage, choices: [], seams: [], ...o });
const plan = (id: string, steps: object[]) => ({ kind: 'quest', id, steps });
const QA = plan('qa', [talk('ann', 'alpha', '11', 10)]), QB = plan('qb', [talk('bob', 'beta', '21', 10)]);

test('two quests of different people that read nothing of each other share a character', () => {
  const f = footprints([QA, QB], world()) as Foot;
  assert.deepEqual([f.qa!.clash, f.qb!.clash], [{}, {}]);
  assert.deepEqual([f.qa!.needs, f.qa!.sets], [['ann'], ['qa']]);
});

test('a greeting that ends the talk once another quest is done keeps that quest after this one', () => {
  const greet = [info('100', { actor: 'bob', conds: [J('qa', 3, 10)], result: 'Goodbye' })];
  const f = footprints([QA, QB], world({ greet })) as Foot;
  assert.match(f.qb!.clash.qa ?? '', /line 100 answers first/);
  assert.deepEqual(f.qa!.clash, {}, 'the other way round is fine');
});
test('a greeting that only says something else is passed on the way to the topic', () => {
  const greet = [info('100', { actor: 'bob', conds: [J('qa', 3, 10)] })];
  assert.deepEqual((footprints([QA, QB], world({ greet })) as Foot).qb!.clash, {});
});
test('a line needs every one of its filters: a second one nobody meets keeps it silent', () => {
  const greet = [info('100', { actor: 'bob', conds: [J('qa', 3, 10), J('elsewhere', 3, 5)], result: 'Goodbye' })];
  assert.deepEqual((footprints([QA, QB], world({ greet })) as Foot).qb!.clash, {});
});
test('a filter of the expected line that the other quest breaks', () => {
  const w = world();
  const line = w.db.dials.get('beta')!.infos.get('21') as unknown as { conds: object[] };
  line.conds = [J('qa', 4, 5)];
  assert.match((footprints([QA, QB], w) as Foot).qb!.clash.qa ?? '', /line 21: j:qa lt 5/);
  line.conds = [J('qa', 3, 5)];
  assert.deepEqual((footprints([QA, QB], w) as Foot).qb!.clash, {}, 'at least 5 only holds better with 10');
});
test('OT3-2186: two plans that both need the one greeting a seam brings out (tr07_guard, tr09_journalist: "attacked by assassins", once) do not share a character', () => {
  const once = info('100', { actor: 'bob', conds: [{ type: '2', fn: 'sX', cmp: '0', name: 'fuse', value: 1 }, J('attack', 4, 30)], result: 'Journal attack 30' });
  const seams = [{ k: 'global', name: 'fuse', value: 1 }];
  const f = footprints([plan('qa', [talk('bob', 'alpha', '11', 10, { seams })]), plan('qb', [talk('bob', 'beta', '21', 10, { seams })])], world({ greet: [once], alpha: [info('11', { actor: 'bob', result: 'Journal qa 10' })] })) as Foot;
  assert.match(f.qa!.clash.qb ?? '', /line 100: j:attack lt 30/);
  assert.match(f.qb!.clash.qa ?? '', /line 100: j:attack lt 30/);
});
test('a killed speaker, and a shared death told from a private one', () => {
  const K = plan('qk', [{ act: 'kill', stage: 5, npc: 'bob', cell: 'yard', seams: [{ k: 'dead', npc: 'wolf', cell: 'yard' }] }]);
  const f = footprints([K, QB], world()) as Foot;
  assert.match(f.qb!.clash.qk ?? '', /bob is not where the data puts it/);
  assert.deepEqual(f.qk!.kills.sort((a, b) => a.npc.localeCompare(b.npc)), [{ npc: 'bob', shared: false }, { npc: 'wolf', shared: true }]);
});
test('a script that hides the speaker on another quest\'s stage, and one that journals it on in a cell this plan visits', () => {
  const hides = 'begin bobScript\nif ( GetJournalIndex qa >= 10 )\n Disable\nendif\nend';
  assert.match((footprints([QA, QB], world({ scripts: [['bobscript', hides]], attached: [['bobscript', ['bob']]] })) as Foot).qb!.clash.qa ?? '', /a script moves bob/);
  const lever = 'begin lever\nif ( GetJournalIndex qa >= 10 )\n Journal qb 5\nendif\nend';
  assert.match((footprints([QA, QB], world({ scripts: [['lever', lever]], attached: [['lever', ['lever']]] })) as Foot).qb!.clash.qa ?? '', /journal qb/);
});
test('nothing follows an escort or a moved clock', () => {
  const E = plan('qe', [talk('bob', 'beta', '21', 10, { escort: true })]);
  const H = plan('qh', [talk('bob', 'beta', '21', 10, { seams: [{ k: 'hour', value: 22 }] })]);
  const f = footprints([E, H], world()) as Foot;
  assert.match(f.qe!.last ?? '', /bob follows/);
  assert.match(f.qh!.last ?? '', /clock/);
});
test('the parts: an effect as key and value, a script test as key, comparison and value', () => {
  assert.deepEqual(effectKey({ op: 'additem', ref: 'player', args: ['gold_001', '50'] }), ['i:gold_001', 50]);
  assert.equal(effectKey({ op: 'additem', ref: 'chest', args: ['gold_001', '50'] }), null);
  assert.deepEqual(effectKey({ op: 'positioncell', ref: 'mehra milo', args: [] }), ['n:mehra milo', 1]);
  assert.deepEqual(askedKey('( GetDeadCount "wolf" >= 3 )'), ['d:wolf', 'ge', 3]);
  assert.deepEqual(askedKey('( GetPCRank "Mages Guild" > 1 )'), ['f:mages guild', 'gt', 2]);
  assert.equal(askedKey('( OnActivate == 1 )'), null);
  const st = statements('if ( GetJournalIndex q >= 10 )\n bob->ModDisposition 5\nelseif ( OnActivate == 1 )\nelse\n set fuse to 2 ; why\nendif\nDisable');
  assert.deepEqual(st, [{ op: 'moddisposition', ref: 'bob', args: ['5'], asked: [['j:q', 'ge', 10]] }, { op: 'set', ref: null, args: ['fuse', '2'], asked: [['j:q', 'lt', 10]], unsure: ['not onactivate == 1'] }, { op: 'disable', ref: null, args: [], asked: [] }]);
  // dreamer_talkerEnable (a1_sleeperdreamer02's victim): a local that is a journal index is asked as one.
  assert.deepEqual(statements('short test\nset test to GetJournalIndex "A2"\nif ( test == 50 )\nEnable\nendif').at(-1).asked, [['j:a2', 'eq', 50]]);
  assert.deepEqual(canHold(['j:q', 'ge', 10], [new Map([['j:q', new Set([5, 20])]])], new Map()), { yes: true, no: true });
});

test('OT3-2187: a speaker left with a question open asks it again before any topic (finding 436): two plans that need that speaker are not under way at once, and the one that leaves it for good comes last', () => {
  const alpha = [info('12', { actor: 'ann', conds: [{ type: '1', fn: '50', cmp: '0', name: '', value: 1 }], result: 'Journal qa 20' }), info('11', { actor: 'ann', result: 'Journal qa 10\nChoice "Yes" 1 "No" 2' })];
  const w = () => { const x = world({ alpha }); x.db.dials.set('gamma', { id: 'gamma', type: 0, infos: new Map([['31', info('31', { actor: 'ann', result: 'Journal qc 10' })]]) } as never); return x; };
  const yes = { choices: [{ n: 1, expectInfo: '12' }] };
  const other = plan('qc', [talk('ann', 'gamma', '31', 10)]);
  const clashes = (asks: ReturnType<typeof plan>) => { const f = footprints([asks, other, QB], w()) as Foot; assert.deepEqual([f.qb!.clash, asks.id in f.qb!.clash], [{}, false], 'who talks to somebody else is free'); return [f.qa!.clash.qc, f.qc!.clash.qa]; };
  const [mid, after] = clashes(plan('qa', [talk('ann', 'alpha', '11', 10), talk('ann', 'alpha', '11', 20, yes)]));
  assert.match(mid ?? '', /ann .*question/, 'never at once');
  assert.equal(after, undefined, 'answered in the end: the other may follow');
  assert.match(clashes(plan('qa', [talk('ann', 'alpha', '11', 10)]))[1] ?? '', /ann .*question/, 'left open: nobody who needs this speaker may follow');
  assert.deepEqual(clashes(plan('qa', [talk('ann', 'alpha', '11', 20, yes)])), [undefined, undefined], 'answered in the same step');
});

const MW = [process.env.OMW_MWDATA, join(import.meta.dirname, '..', '..', 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Bloodmoon.esm')));
test('the retail game: the known spoilers clash, and most pairs do not', { skip: MW ? false : 'no retail masters under play/mwdata' }, () => {
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f));
  const { plans } = buildPlans(files) as { plans: { id: string; steps: unknown[] }[] };
  const known = ['a1_1_findspymaster', 'a2_4_milogone', 'fg_silencemagistrate', 'fg_killcronies', 'tt_sanctusshrine'];
  const some = plans.filter((p, i) => i % 4 === 0 || known.includes(p.id));
  const f = footprints(some, files) as Foot;
  assert.ok(f.a1_1_findspymaster!.clash.a2_4_milogone, 'Caius has gone home');
  assert.ok(f.fg_silencemagistrate!.clash.fg_killcronies, 'Lorbumol is dead');
  const withSteps = some.filter((p) => p.steps.length);
  assert.ok(withSteps.filter((p) => f[p.id]!.clash.tt_sanctusshrine).length > 0.8 * withSteps.length, 'a vow of silence ends every talk');
  const pairs = withSteps.reduce((n, p) => n + Object.keys(f[p.id]!.clash).length, 0);
  assert.ok(pairs < 0.06 * withSteps.length * withSteps.length, `${pairs} clashes`);
});

test('OT3-2186: a line for people the speaker likes is not reached by what that same line gives (ic10_aengoth: "alms for the poor" at 30 gives 10; after a Redoran quest he stood at 24)', () => {
  const w = world({ alpha: [info('11', { actor: 'ann', result: 'Journal qa 10\nModDisposition 10' })] });
  Object.assign(w.ex.npcs.get('ann')!, { faction: 'thieves', disposition: 50 });
  w.ex.infos.set('11', { disposition: 30 } as never);
  w.ex.reactions.set('thieves' as never, new Map([['redoran', -1]]) as never);
  const guest = plan('qr', [talk('bob', 'beta', '21', 10, { seams: [{ k: 'faction', id: 'redoran', rank: 10 }] })]);
  const f = footprints([QA, guest], w) as Foot;
  assert.match(f.qa!.clash.qr ?? '', /line 11: disposition 30/);
  const lifted = plan('qa', [talk('ann', 'alpha', '11', 10, { seams: [{ k: 'disposition', npc: 'ann', value: 30 }] })]);
  assert.equal((footprints([lifted, guest], w) as Foot).qa!.clash.qr, undefined, 'a lift before the line still counts');
});

test('OT3-2186: an answer that another rank takes over clashes with the plan that left the rank, even when this plan asks for the rank later (b5_morvaynhort 20 after b5_llethrihort)', () => {
  const choice = (n: number) => ({ type: '1', fn: '50', cmp: '0', name: '', value: n });
  const w = world({ alpha: [info('13', { actor: 'ann', pcFaction: 'redoran', conds: [choice(2)] as never, result: 'Journal qa 60' }), info('12', { actor: 'ann', conds: [choice(2)] as never, result: 'Journal qa 20' }), info('11', { actor: 'ann', result: 'Choice "Yes" 2' })] });
  const me = plan('qa', [talk('ann', 'alpha', '11', 20, { choices: [{ n: 2, expectInfo: '12' }] }), talk('ann', 'alpha', '11', 60, { choices: [{ n: 2, expectInfo: '13' }], seams: [{ k: 'faction', id: 'redoran', rank: 5 }] })]);
  const member = plan('qr', [talk('bob', 'beta', '21', 10, { seams: [{ k: 'faction', id: 'redoran', rank: 5 }] })]);
  assert.match((footprints([me, member], w) as Foot).qa!.clash.qr ?? '', /line 13 answers first/);
});
