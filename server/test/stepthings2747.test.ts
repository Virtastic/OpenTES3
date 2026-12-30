// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2747: A FRIEND CREDITED A STEP BEFORE 4 DECEMBER STILL LACKS WHAT ITS LINE HANDS OVER. Finding 095's mend helps from its own day on.
// At these steps of the three main quests the giver never says the line again, and what comes next asks for the thing. The login gives it, once, to
// whoever never heard the line; every refusal has its own record here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config';
import * as stuck from '../src/core/stuckrepair';
import { recentLogs } from '../src/log';
import { CellStore } from '../src/persist/cellstore';
import { PlayerStore, type PlayerDoc } from '../src/persist/playerstore';
import { startServer } from '../src/server';
import { MW } from './esmfacts';
import { TestClient, tmpDataDir } from './helpers';
// @ts-expect-error plain JS tool, no types
import * as esm from '../tools/esm-reader.mjs';

const { readRecords, sub, zstr } = esm as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
const LINES: Record<string, string[]> = {
  'a1_2_antabolisinformant:15': ['info:sixth house:24786265931023614933'], 'a1_4_muzgobinformant:20': ['info:nerevarine cult:2436419953283993854'],
  'a1_7huleeyainformant:50': ['info:nerevarine cult:678171652181916488'], 'b8_meetvivec:50': ['info:business:1389871372227023138', 'info:business:20571299903066227513'],
  'a2_3_corpruscure:40': ['info:dwemer boots:11310263561489620560'], 'a2_4_milogone:15': ['info:visit anyone:2435555341558612371', 'info:visit anyone:26889233861670824623'],
  'b3_zainabbride:40': ['info:something special:15517172812159024624', 'info:something special:204186042278416672'],
  'b8_meetvivec:30': ["info:temple's doctrine:14850115581371211982", "info:temple's doctrine:8324178951345231004"],
  'tr_blade:20': ['info:trueflame:160306841980319182'], 'tr_blade:45': ['info:compensation:21445224882320713163'], 'tr_blade:50': ['info:dwemer battle shield:1860927287954315624'],
  'tr_blade:65': ['info:forge the blade:579216669543731025'], 'tr_blade:80': ['info:pyroil tar:20800164032569316370'], 'tr_showpower:80': ['info:ashstorms in mournhold:16142421669897694'],
  'bm_cariusgone:20': ['info:nord village:2667819882822310011'], 'bm_cariusgone:25': ['info:nord village:31861149012312711138'],
};
/** `chest`: what lies in containers of theirs. */
const tables = (chest: string[] = [], lines: (k: string) => string[] | undefined = (k) => LINES[k]): stuck.StuckRepairTables => ({
  stageAsked: () => undefined, stageTopics: () => undefined, phaseRefId: () => undefined, killedOnce: new Set(), respawnQuestActors: new Set(), phaseRefsOf: () => [],
  stepThings: { writers: (q: string, i: number) => lines(`${q}:${i}`), keptBy: (ids: readonly string[]) => ids.some((id) => chest.includes(id)) } });
const ANY = { t: 'background', i: '1234567890', a: 'Somebody' };
const at = (quest: string, step: number, more: Partial<PlayerDoc> = {}, said = step): PlayerDoc => ({ huntsSeen: true, journal: { [quest]: step, ...more.journal }, journalLog: [{ q: quest, i: said, d: 1, m: 1, dm: 1 }],
  topicLog: [ANY], inventory: [{ id: 'gold_001', n: 7 }], ...Object.fromEntries(Object.entries(more).filter(([k]) => k !== 'journal')) }) as PlayerDoc;
const login = (d: PlayerDoc, t = tables(), mode: 'apply' | 'report' = 'apply'): number[] => stuck.stuckRepairAtLogin(mode, t, 'x', d, 1, (fn) => fn(d), () => {}).map((r) => r.finding);
const STEPS = [['A1_2_AntabolisInformant', 15, 'bk_a1_2_antabolistocosades'], ['A1_4_MuzgobInformant', 20, 'bk_a1_4_sharnsnotes'], ['A1_7HuleeyaInformant', 50, 'bk_a1_7_huleeyainformant'], ['B8_MeetVivec', 50, 'wraithguard'],
  ['A2_3_CorprusCure', 40, 'dwemer_boots of flying'], ['A2_4_MiloGone', 15, 'key_ministry_ext'], ['B3_ZainabBride', 40, 'key_savilecagekey'], ['B8_MeetVivec', 30, 'key_vivec_secret'],
  ['TR_Blade', 20, 'bladepiece_02'], ['TR_Blade', 45, 'dwemer_shield_battle_unique'], ['TR_Blade', 50, 'bladepiece_03'], ['TR_Blade', 65, 'nerevarblade_01'], ['TR_Blade', 80, 'nerevarblade_01_flame'],
  ['TR_ShowPower', 80, 'misc_dwrv_weather'], ['BM_CariusGone', 20, 'misc_skull_skaal'], ['BM_CariusGone', 25, 'misc_skull_skaal']] as const;

test('finding 2747: whoever was credited the step and never heard the line gets the thing, once', () => {
  for (const [quest, step, item] of STEPS) {
    const d = at(quest, step);
    assert.deepEqual(login(d), [2747], quest);
    assert.deepEqual(d.inventory, [{ id: 'gold_001', n: 7 }, { id: item, n: 1 }]);
    assert.deepEqual(d.gives?.map((g) => [g.id, g.n, typeof g.k]), [[item, 1, 'string']], 'a page that comes back with its own pack is told of it');
    assert.deepEqual(d.creditedItems, (quest === 'BM_CariusGone' ? [20, 25] : [step]).flatMap((n) => LINES[`${quest.toLowerCase()}:${n}`]!).map((w) => `${w}|${item}`), 'on the ledger every build since 4 December keeps and asks');
    assert.equal(d.journal![quest], step, 'the journal is left alone');
    // Declared, handed on, sold, lost; or the old image wrote the record in between: that keeps the ledger too.
    d.inventory = [{ id: 'gold_001', n: 7 }];
    delete d.gives;
    assert.deepEqual([login(d), d.inventory], [[], [{ id: 'gold_001', n: 7 }]], `${quest}: never a second one`);
  }
  const oath = at('B8_MeetVivec', 55, {}, 50);
  assert.deepEqual(login(oath), [2747], 'told of Red Mountain already');
  assert.deepEqual(login(at('B8_MeetVivec', 50, { journal: { C3_DestroyDagoth: 10 } })), [2747], 'Dagoth Ur met, the Heart not struck');
  assert.deepEqual([login(at('BM_CariusGone', 30, {}, 20)), login(at('BM_CariusGone', 100, {}, 25))], [[2747], [2747]], 'the village found, Tharsten asked about the attack: he still has no skull');
  const told = at('A1_4_MuzgobInformant', 20);
  assert.deepEqual([login(told, tables(), 'report'), told.inventory!.length], [[2747], 1], 'report writes nothing');
});

test('finding 2747: nobody else gets anything', () => {
  const [Q, S, ITEM] = ['A1_4_MuzgobInformant', 20, 'bk_a1_4_sharnsnotes'] as const, LINE = LINES['a1_4_muzgobinformant:20']![0]!;
  const no = (why: string, d: PlayerDoc, t = tables()): void => { const was = structuredClone(d); assert.deepEqual([login(d, t), d], [[], was], why); };
  no('heard the line and lost the notes since', at(Q, S, { topicLog: [ANY, { t: 'nerevarine cult', i: '2436419953283993854', a: 'Sharn' }] }));
  no('credited with the notes by a later build', at(Q, S, { creditedItems: [`${LINE}|${ITEM}`] }));
  no('has them', at(Q, S, { inventory: [{ id: 'bk_A1_4_SharnsNotes', n: 1 }] }));
  no('they are on the way', at(Q, S, { gives: [{ k: 'k', id: ITEM, n: 1 }] }));
  no('a companion carries them', at(Q, S, { followerPacks: { 'c:1:0': { id: 'x', home: '1,1', items: [{ id: ITEM, n: 1 }] } } } as never));
  no('they lie in a chest of theirs', at(Q, S), tables([ITEM]));
  no('handed in', at(Q, 25, {}, 20));
  no('not there yet', at(Q, 15));
  no('the story went on without them', at(Q, S, { journal: { A1_V_VivecInformants: 1 } }));
  no('the first act is over', at(Q, S, { journal: { A2_1_MeetSulMatuul: 1 } }));
  no('the step is not in the log: nobody knows how they came there', at(Q, S, { journalLog: [] }));
  no('no line on record at all: that proves nothing', at(Q, S, { topicLog: [] }));
  no('a log of another kind', at(Q, S, { topicLog: [{ t: 'balmora', i: 'i1', a: 'caius' }] }));
  no('a full log has dropped its oldest lines', at(Q, S, { topicLog: Array.from({ length: 2000 }, (_, i) => ({ t: 'x', i: String(1_000_000 + i), a: '' })) }));
  no('tables without the line', at(Q, S), tables([], () => undefined));
  no('a script can write the step', at(Q, S), tables([], () => [LINE, 'script:x']));
  no('[rules] oldStepThings = false', at(Q, S), { ...tables(), stepThings: undefined });
  no('the notes are asked for already', at('A1_2_AntabolisInformant', 15, { journal: { A1_4_MuzgobInformant: 1 } }));
  no('Caius has taken the report from Vivec', at('A1_7HuleeyaInformant', 50, { journal: { A1_V_VivecInformants: 50 } }));
  assert.deepEqual(login(at('A1_7HuleeyaInformant', 50, { journal: { A1_V_VivecInformants: 1 } })), [2747], '... and at 1 he still waits for the notes');
  const oath = (more: Partial<PlayerDoc>): PlayerDoc => at('B8_MeetVivec', 50, more);
  no('begun with Yagrum', oath({ journal: { CX_BackPath: 1 } }));
  no('Yagrum has made the other one', oath({ inventory: [{ id: 'Wraithguard_jury_rig', n: 1 }] }));
  no('has the one off Vivec\'s body', oath({ inventory: [{ id: 'misc_wraithguard_no_equip', n: 1 }] }));
  no('one of them is in a chest', oath({}), tables(['wraithguard_jury_rig']));
  no('the Heart is destroyed', oath({ journal: { C3_DestroyDagoth: 20 } }));
  no('the potion is offered or drunk', at('A2_3_CorprusCure', 46, {}, 40));
  no('... and the journal went back since', at('A2_3_CorprusCure', 40, { journalLog: [40, 50].map((i) => ({ q: 'A2_3_CorprusCure', i, d: 1, m: 1, dm: 1 })) }));
  no('Fyr has the boots, and the page went before the answer', at('A2_3_CorprusCure', 40, { topicLog: [ANY, { t: 'potion', i: '15308224362369325059', a: 'Divayth Fyr' }] }));
  no('cured, and looking for Mehra Milo', at('A2_3_CorprusCure', 40, { journal: { A2_4_MiloGone: 1 } }));
  no('Mehra Milo is free', at('A2_4_MiloGone', 20, {}, 15));
  no('Falura has her clothes', at('B3_ZainabBride', 45, {}, 40));
  no('Vivec has been spoken to', at('B8_MeetVivec', 34, {}, 30));
  no('the machine has the piece', at('TR_ShowPower', 90, {}, 80));
  no('Tharsten has the skull', at('BM_CariusGone', 30, { journal: { BM_Stones: 10 } }, 20));
  no('... and the page went before his word was written', at('BM_CariusGone', 30, { topicLog: [ANY, { t: 'your business here', i: '2053125750103547972', a: 'Tharsten Heart-Fang' }] }, 20));
  no('heard it from Saenus, credited with Gaea\'s step', at('BM_CariusGone', 25, { topicLog: [ANY, { t: 'nord village', i: '31861149012312711138', a: 'Saenus Lusius' }] }, 20));
  no('one skull, not one for each of the two', at('BM_CariusGone', 25, { creditedItems: ['info:nord village:2667819882822310011|misc_skull_skaal'] }));
  no('asked how Dagoth Ur is beaten before taking the oath: no friend\'s credit', at('B8_MeetVivec', 55));
});

test('finding 2747: the blade of Nerevar: one form of it at each step, and never a second blade', () => {
  const ALL = ['bladepiece_01', 'bladepiece_02', 'bladepiece_03', 'dwemer_shield_battle_unique', 'nerevarblade_01', 'nerevarblade_01_flame'];
  /** Every step up to `now` was credited, none heard; `has`: what they own. */
  const gets = (now: number, has: string[] = [], more: Partial<PlayerDoc> = {}, chest: string[] = []): string[] => {
    const d = at('TR_Blade', now, { journalLog: [10, 15, 20, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 77, 80, 100].filter((i) => i <= now).map((i) => ({ q: 'TR_Blade', i, d: 1, m: 1, dm: 1 })), inventory: has.map((id) => ({ id, n: 1 })), ...more });
    login(d, tables(chest));
    login(d, tables(chest));
    return d.inventory!.map((x) => x.id).slice(has.length);
  };
  assert.deepEqual([10, 20, 35, 40, 45, 50, 55, 60, 65, 77, 80, 100].map((n) => [n, gets(n)]), [
    [10, []], [20, ['bladepiece_02']], [35, ['bladepiece_02']], [40, ['bladepiece_02']], [45, ['bladepiece_02', 'dwemer_shield_battle_unique']], [50, ['bladepiece_02', 'bladepiece_03']], [55, ['bladepiece_02', 'bladepiece_03']],
    [60, []], [65, ['nerevarblade_01']], [77, ['nerevarblade_01']], [80, ['nerevarblade_01_flame']], [100, []]], 'nothing of an earlier step');
  // A later form in the pack or a chest: nothing earlier. The plain blade at 80: staff change it for the other.
  const forms = ['nerevarblade_01', 'nerevarblade_01_flame'];
  for (const n of [20, 45, 50, 65, 80]) for (const f of forms) assert.deepEqual([gets(n, [f]), gets(n, [], {}, [f])], [[], []], `${n} with ${f}`);
  assert.deepEqual(gets(45, ['bladepiece_03']), ['bladepiece_02'], 'the shield is a piece already');
  // Handed in, and the page went before the step was written.
  const gave = (i: string): Partial<PlayerDoc> => ({ topicLog: [ANY, { t: 'x', i, a: 'x' }] });
  assert.deepEqual([gets(55, [], gave('223891965526824559')), gets(45, ['bladepiece_02'], gave('1860927287954315624')), gets(77, [], gave('20800164032569316370'))], [[], [], []], 'the smith, the smith, the ghost');
  for (const n of [20, 45, 50, 65, 80]) assert.ok(gets(n, ALL).length === 0 && [...gets(n)].filter((x) => forms.includes(x)).length <= 1, `${n}: whoever has all gets nothing; nobody gets two blades`);
});

test('finding 2747: the chests: the character\'s own copy, loaded or on disk, and nobody else\'s', async () => {
  const dir = tmpDataDir();
  const put = async (s: CellStore, cell: string, who: string, id: string): Promise<void> => {
    (await s.get(cell)).containers['c:9:0'] = { items: [], stateSeq: 1, stash: true, views: { [who]: { items: [{ id, n: 1 }], stateSeq: 1 } } };
    s.markDirty(cell);
  };
  const a = new CellStore(dir);
  await put(a, 'balmora, council club', 'me', 'Wraithguard');
  await put(a, 'vivec, black shalk cornerclub', 'you', 'bk_a1_4_sharnsnotes');
  const look = (s: CellStore): boolean[] => [s.keptBy('me', ['wraithguard']), s.keptBy('me', ['x', 'wraithguard']), s.keptBy('you', ['wraithguard']), s.keptBy('me', ['bk_a1_4_sharnsnotes'])];
  assert.deepEqual(look(a), [true, true, false, false], 'loaded');
  await a.close();
  const b = new CellStore(dir);
  assert.deepEqual(look(b), [true, true, false, false], 'on disk');
  await b.close();
});

test('finding 2747: in the game\'s files: every line of the step hands the thing over, nobody else does, something asks for it, and every line that takes it is known', { skip: MW ? false : 'no retail Data Files' }, (t) => {
  const infos = new Map<string, { id: string; text: string; asks: string[] }>(), scripts = new Map<string, string>(), locks = new Set<string>();
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].filter((f) => existsSync(join(MW!, f)));
  for (const f of files) for (const r of readRecords(join(MW!, f))) {
    if (r.type === 'SCPT') scripts.set((sub(r, 'SCHD')?.toString('latin1', 0, 32) ?? '').replace(/\0.*$/s, '').toLowerCase(), (sub(r, 'SCTX')?.toString('latin1') ?? '').toLowerCase());
    if (r.type === 'CELL') for (const [n, b] of r.subs) if (n === 'KNAM') locks.add(zstr(b).toLowerCase());
    if (r.type !== 'INFO') continue;
    const id = zstr(sub(r, 'INAM')); // a later file's own version of a line stands
    infos.set(id, { id, text: (sub(r, 'BNAM')?.toString('latin1') ?? '').replace(/;.*/g, '').toLowerCase(),
      asks: r.subs.filter(([n, b]) => n === 'SCVR' && b.toString('latin1', 1, 2) === '5').map(([, b]) => b.toString('latin1', 5).replace(/\0.*$/s, '').toLowerCase()) });
  }
  if (files.length < 3) t.diagnostic(`only ${files.join(', ')}`);
  for (const s of stuck.STEP_THINGS) {
    if ((s.quest.startsWith('tr_') && !files.includes('Tribunal.esm')) || (s.quest.startsWith('bm_') && !files.includes('Bloodmoon.esm'))) continue;
    const writes = (text: string, i: number): boolean => new RegExp(`journal[\\s,]+"?${s.quest}"?[\\s,]+${i}\\b`).test(text), any = (text: string): boolean => s.steps.some((i) => writes(text, i));
    const hands = (verb: string, item = s.item) => (text: string): boolean => new RegExp(`player"?\\s*->\\s*${verb}item[\\s,]+"?${item}"?([\\s,]|$)`, 'm').test(text), gives = hands('add'), takes = hands('remove');
    const all = [...infos.values()], lines = all.filter((i) => any(i.text)), what = `${s.quest} ${s.steps.join()} ${s.item}`;
    for (const i of s.steps) assert.ok(LINES[`${s.quest}:${i}`]!.every((w) => lines.some((l) => writes(l.text, i) && w.endsWith(`:${l.id}`))), `${what}: the numbers used in this test`);
    assert.ok(lines.every((l) => gives(l.text)), what);
    assert.deepEqual(all.filter((i) => gives(i.text) && !any(i.text)).map((i) => i.id), [], `${what}: no other line gives it`);
    assert.ok(![...scripts.values()].some((x) => gives(x) || any(x)), `${what}: and no script`);
    assert.ok(all.some((i) => i.asks.includes(s.item)) || locks.has(s.item) || [...scripts.values()].some((x) => x.includes(`getitemcount ${s.item}`) || x.includes(`getitemcount "${s.item}"`)), `${what}: a line, a lock or a script asks for it`);
    assert.deepEqual(all.filter((i) => takes(i.text) && !s.taken?.includes(i.id)).map((i) => i.id), [], `${what}: every line that takes it is known`);
    // ... and nothing else is listed: it takes the thing, or what the thing was made into (the shield is the third piece when the smith takes it).
    for (const id of s.taken ?? []) assert.ok([s.item, ...s.or ?? []].some((item) => hands('remove', item)(infos.get(id)?.text ?? '')), `${what}: ${id} takes it`);
  }
});

test('wired, finding 2747: found in the pack at the login, once; a healthy friend is left alone; [rules] oldStepThings turns it off', async (t) => {
  const phase = join(tmpDataDir(), 'phase-tables'), dataDir = tmpDataDir();
  mkdirSync(phase, { recursive: true });
  const w = (f: string, v: unknown) => writeFileSync(join(phase, f), JSON.stringify(v));
  w('phase-refs.json', { '0,0': { 'c:1:0': { id: 'x', ops: ['disable'], stages: [] } } });
  w('phase-ref-effects.json', { writers: LINES });
  w('phase-quests.json', { a1_4_muzgobinformant: { name: 'X', stages: [1, 20, 25], items: { 20: { bk_a1_4_sharnsnotes: 1 } } } });
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = phase;
  t.after(() => { if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev; });
  assert.equal(loadConfig(tmpDataDir()).rules.oldStepThings, true, 'on by default');
  const start = async (rules?: object) => {
    const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true }, ...(rules ? { rules } : {}) } as never });
    let open = true;
    const stop = async () => { if (open) { open = false; await server.close(); } };
    t.after(stop);
    return { server, stop };
  };
  const look = { race: 'dark elf', isMale: true, head: 'h', hair: 'h', class: 'warrior', name: 'Known Name' } as unknown as NonNullable<PlayerDoc['appearance']>;
  const ids: Record<string, string> = {};
  const first = await start();
  for (const name of ['Friendy', 'Leader']) {
    const c = await TestClient.connect(first.server.port);
    ids[name] = first.server.roster.get((await c.joinAsNew(name)).playerId)!.charId;
    c.close();
  }
  await first.stop();
  const store = async <R>(fn: (s: PlayerStore) => Promise<R>): Promise<R> => { const s = new PlayerStore(dataDir); try { return await fn(s); } finally { await s.close(); } };
  await store(async (s) => {
    for (const name of ['Friendy', 'Leader']) {
      await s.get(ids[name]!);
      s.update(ids[name]!, (d) => Object.assign(d, at('A1_4_MuzgobInformant', 20, name === 'Leader' ? { topicLog: [ANY, { t: 'nerevarine cult', i: '2436419953283993854', a: 'Sharn' }] } : {}), { appearance: look }), 'now');
    }
  });
  const notes = async (port: number, name: string): Promise<number> => {
    const c = await TestClient.connect(port);
    try {
      const { playerRecord } = (await c.joinExisting(name)) as unknown as { playerRecord: PlayerDoc };
      return (playerRecord.inventory ?? []).reduce((n, i) => n + (i.id === 'bk_a1_4_sharnsnotes' ? i.n : 0), 0);
    } finally { c.close(); }
  };
  const lines = () => recentLogs(5000, 'players.stuck_repair').length, seen = lines();
  const off = await start({ oldStepThings: false });
  assert.deepEqual([await notes(off.server.port, 'Friendy'), lines() - seen], [0, 0], 'off: only staff help');
  await off.stop();
  const on = await start();
  assert.deepEqual([await notes(on.server.port, 'Friendy'), await notes(on.server.port, 'Leader')], [1, 0]);
  assert.equal(await notes(on.server.port, 'Friendy'), 1, 'one, not two');
  assert.equal(lines() - seen, 1, 'one line in the log');
  assert.doesNotMatch(JSON.stringify(recentLogs(5000, 'players.stuck_repair').at(-1)), /Friendy|Known Name/, 'and no name in it');
  await on.stop();
  assert.deepEqual(await store(async (s) => (await s.get(ids['Friendy']!))!.creditedItems), [`${LINES['a1_4_muzgobinformant:20']![0]}|bk_a1_4_sharnsnotes`], 'it is on disk');
});
